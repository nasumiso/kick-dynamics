// キック 1 回分の一括計算（docs/04-architecture.md §5・§6 の simulateKick、tasks T1.5-01）。
//
// ParameterSet の値から各段階のパラメータを組み立て、入力・物性値・設定を入口でまとめて検証してから、
// buildImpactSetup → solveImpact → simulateFlight → computeMetrics の順に呼ぶ。
// - 時刻 0 が衝突の瞬間（有限時間の接触では接触の開始）。軌道のサンプル 0 は衝突直後のボールの状態（solveImpact の ballAfter）。
//   有限時間の接触（05 §6.14）では、接触の終わりのボールの状態で、軌道の時刻は t_c から始まる（VER-K14）。
// - 空力係数は ParameterSet の値（P-12・P-22 は定数、P-13 は定数か S の折れ線、05 §7.4）を使う。関数の係数は、
//   境界にコールバックを置かない方針（04 §9）のため、この API では扱わない（段階 API の simulateFlight では使える）。
// - Core は既定値を持たない。計算に使うパラメータの値が未決定（null）なら、その ID をまとめて invalid-parameter で返す。
import { boxInertia } from '../bodies/dynamics';
import type { BallParams, FootParams } from '../bodies/types';
import { buildCurvedImpactSetup, buildFootPartImpactSetup, buildImpactSetup } from '../contact/setup';
import { solveImpact } from '../contact/solver';
import {
  footSurfaceRadiusLowerBounds, solveAreaContact, solveCompliantContact, type ContactResult, type ContactWarning, type FootSurface, type LegParameters,
} from '../contact/compliant';
import type { ImpactResult, ImpactWarning, KickInput } from '../contact/types';
import { simulateFlight, type Trajectory } from '../flight/trajectory';
import type { FlightEnvironment, FlightForceSettings, FlightSimulationSettings, GroundContactHandler } from '../flight/types';
import { coefficientTableError } from '../flight/forces';
import type { CoefficientModel } from '../flight/types';
import { terminateOnGroundContact } from '../flight/ground-events';
import { groundHandler } from '../ground/bounce';
import { length, type Vec3 } from '../math/vec3';
import { computeFlightMetrics, type FlightMetrics } from '../metrics/flight-metrics';
import type { ParameterEntry, ParameterId, ParameterSet } from '../params/parameter-set';
import { fail, ok, type SimErrorCode, type SimResult } from '../result';
import { ACCEPTED_RANGES, describeRange, inRange, type AcceptedRange } from './ranges';

// 版の付け方は ADR-0008。結果が変わりうる変更では MINOR を上げる。
// 0.3.0（P2-D2、2026-12-12）：有限時間の接触（05 §6.14）と脚のモデル（05 §6.15）を加えた。contactModel・legModel を渡すと 0.2.0 と結果が変わる。
// 省略したとき（瞬間衝突）の結果は 0.2.0 と同じ。
// 0.4.0（P3-D2、2026-12-28、ADR-0015）：面接触（05 §6.16、contactModel 'area'・footSurface）を加えた。'area' を渡すと 0.3.0 と結果が変わる。
// 'impulse'・'compliant' の結果は 0.3.0 と同じ。
// 実測にもとづく足の形（05 §6.17、footSurface 'foot'）は、既存の設定の結果を変えないので、加えた時点（FB-B2）では上げない。Lab で選べるようにするときに上げる（04 §6）。
export const MODEL_VERSION = '0.4.0';

/** 回転減衰のモデルの選択（05 §7.5）。'linear' は P-14、'torque-coefficient' は P-22 の定数を使う。 */
export type SpinDecaySelection = 'none' | 'linear' | 'torque-coefficient';

/**
 * 接地の扱い。
 * - stop-at-first-contact：最初の接地で終了する（地面の係数を使わない）。
 * - bounce-and-roll：バウンド・転がり・停止（05 §8、P-15〜P-17・P-19 を使う）。
 * 地面の係数が未決定の間も計算できるよう、設定で切り替える（決定、2026-10-19）。
 */
export type GroundMode = 'stop-at-first-contact' | 'bounce-and-roll';

/** 計算の設定（04 §6）。Δt は ParameterSet の P-18 を使う。 */
export interface SimulationSettings {
  /** 最大シミュレーション時間 s */
  readonly maxTime: number;
  /** δ_t：接地時刻を求める二分法の打ち切り幅 s（05 §7.7） */
  readonly eventTimeTolerance: number;
  /** 各力項の ON/OFF（AC-11） */
  readonly forces: {
    readonly gravity: boolean;
    readonly drag: boolean;
    readonly magnus: boolean;
    readonly spinDecay: SpinDecaySelection;
  };
  readonly ground: GroundMode;
  /** 足–ボールの接触のモデル（省略時は 'impulse'）。'compliant' は有限時間の点接触（05 §6.14）、'area' は面接触（05 §6.16） */
  readonly contactModel?: ContactModel;
  /** T_c：有限時間の接触の最大時間 s（05 §6.14.5・§10.3）。'compliant'・'area' のときに要求する */
  readonly contactMaxTime?: number;
  /** 脚のモデル（05 §6.15、省略時は 'none'）。'none' 以外は 'compliant'・'area' と有限質量の足のときだけ */
  readonly legModel?: LegModelSelection;
  /** 面接触の足の面の形（05 §6.16.1 の 3、省略時は 'flat'）。'sphere'（R_f は P-45）と 'foot'（05 §6.17、input.footPart が要る）は 'area' のときだけ */
  readonly footSurface?: FootSurface;
}

/** 脚のモデルの選び方（05 §6.15）。'free-knee' は膝が自由、'driven-knee' は膝の点を一定の速度で動かす（比較用）。 */
export type LegModelSelection = 'none' | 'free-knee' | 'driven-knee';

/** 足–ボールの接触のモデル。'impulse' は瞬間衝突（05 §6.1〜6.13）、'compliant' は有限時間の点接触（05 §6.14）、'area' は面接触（05 §6.16）。 */
export type ContactModel = 'impulse' | 'compliant' | 'area';

/** 測定値（05 §9）。 */
export type KickMetrics = FlightMetrics;

/** 結果に添える警告。補正はせず、結果とともに返す。 */
export type KickWarning =
  | { readonly stage: 'impact'; readonly code: ImpactWarning }
  | { readonly stage: 'contact'; readonly code: ContactWarning };

export interface KickSimulationResult {
  readonly modelVersion: string;
  readonly input: KickInput;
  /** 値とメタデータ（単位・出典・確からしさ）をそのまま含める（05 §10） */
  readonly parameters: ParameterSet;
  readonly settings: SimulationSettings;
  readonly contactModel: ContactModel;
  /** 瞬間衝突の結果（'compliant'・'area' では null） */
  readonly impact: ImpactResult | null;
  /** 有限時間の接触・面接触の結果（'impulse' では null） */
  readonly contact: ContactResult | null;
  readonly trajectory: Trajectory;
  readonly metrics: KickMetrics;
  readonly warnings: readonly KickWarning[];
}

/** 空気の密度と相対速度を使う力項（抗力・マグヌス力・§7.5 (c) の回転減衰）があるか。 */
function usesAero(settings: SimulationSettings): boolean {
  const f = settings.forces;
  return f.drag || f.magnus || f.spinDecay === 'torque-coefficient';
}

/**
 * 使わない縮退判定の閾値（対応する力項が OFF）の代わりに渡す値。どの力項の計算にも使われないため、値は結果に影響しない
 * （飛翔の入口の検証を通す正の有限値）。
 */
const UNUSED_THRESHOLD = 1;

/** 無限質量の足（kinematic-wall）で、未使用の足の質量の代わりに渡す値 kg。衝突の計算には使われない。 */
const UNUSED_FOOT_MASS = 1;

/** 計算に使うパラメータ（入力と設定によって変わる）。 */
function requiredEntries(parameters: ParameterSet, input: KickInput, settings: SimulationSettings): ParameterEntry<unknown>[] {
  const p = parameters;
  const entries: ParameterEntry<unknown>[] = [
    p.ballMass, p.ballRadius, p.ballInertiaCoefficient,
    // 接触幾何（足の配置）には P-06 だけを使う。P-04・P-05 は有限質量の足の衝突だけに使う（PR #12 のレビュー）。
    p.footDimensions,
    ...(input.footModel === 'finite-mass' ? [p.footMass, p.footInertiaBody] : []),
    ...(contactModelOf(settings) === 'impulse'
      ? [p.restitution]
      : [p.ballGaugePressure, p.ballDamping, p.frictionRegularizationSpeed, contactTimeStepEntry(p, settings)]),
    ...(legModelOf(settings) === 'none'
      ? []
      : [
        p.shankMass, p.shankLength, p.shankCenterOfMassRatio, p.shankGyrationRatios, p.ankleInFoot, p.anklePlantarflexion,
        p.ankleRotationalStiffness, p.ankleRotationalDamping, p.jointPenaltyStiffness, p.jointPenaltyDamping, p.jointGapThreshold,
      ]),
    ...(settings.footSurface === 'sphere' ? [p.footSurfaceRadius] : []),
    ...(settings.footSurface === 'foot' ? [p.footShapeVertices, p.footShapeRounding, p.bootThickness, p.overlapAzimuths, p.footPartAngles] : []),
    p.friction, p.gravity, p.timeStep, p.wind,
    p.rollReferenceThreshold,
  ];
  // P-25・P-28 は瞬間衝突（足とボール、地面）だけに使う。有限時間の接触で最初の接地で終わるなら要求しない（05 §10.3、PR #34 のレビュー）
  if (contactModelOf(settings) === 'impulse' || settings.ground === 'bounce-and-roll') entries.push(p.tangentialSpeedThreshold, p.diagnosticRelativeTolerance);
  // 縮退判定の閾値は、対応する力項を使うときだけ要求する（PR #12 のレビュー）。
  // P-27 は要求しない：未決定ならスピン成分を定義不能（null）とする（computeMetrics）。
  const f = settings.forces;
  // ε_v（P-23）は転がりでも使う（低速で転がり抵抗・抗力を 0 とし、静止とする。05 §8.2）。
  if (usesAero(settings) || settings.ground === 'bounce-and-roll') entries.push(p.zeroSpeedThreshold);
  if (usesAero(settings)) entries.push(p.airDensity);
  if (f.drag) entries.push(p.dragCoefficient);
  if (f.magnus) entries.push(p.liftCoefficient, p.magnusThreshold);
  // η（P-11）は、(Re, S) の表の係数を使う力項があるときだけ要求する（05 §10.3）。
  if ((f.drag && isReynoldsTable(p.dragCoefficient.value)) || (f.magnus && isReynoldsTable(p.liftCoefficient.value))) entries.push(p.airViscosity);
  if (f.spinDecay === 'linear') entries.push(p.spinDecayLinear);
  if (f.spinDecay === 'torque-coefficient') entries.push(p.torqueCoefficient, p.zeroSpinThreshold);
  if (settings.ground === 'bounce-and-roll') entries.push(p.groundRestitution, p.groundFriction, p.rollingResistance, p.restThresholds, p.spinFrictionLength);
  return entries;
}

function contactModelOf(settings: SimulationSettings): ContactModel {
  return settings.contactModel ?? 'impulse';
}

/** 接触の時間刻み Δt_c：足の形（'foot'）は 1 ステップの計算が重いので P-53、それ以外は P-33（05 §6.17.7）。 */
function contactTimeStepEntry(p: ParameterSet, settings: SimulationSettings): ParameterEntry<number> {
  return settings.footSurface === 'foot' ? p.footShapeTimeStep : p.contactTimeStep;
}

function legModelOf(settings: SimulationSettings): LegModelSelection {
  return settings.legModel ?? 'none';
}

/** P-12・P-13 の値が (Re, S) の表か。 */
function isReynoldsTable(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'reynolds-spin-table';
}

/** P-12・P-13 の値を係数モデルにする（定数・S の折れ線・(Re, S) の表）。 */
function coefficientModel(value: number | CoefficientModel): CoefficientModel {
  return typeof value === 'number' ? { kind: 'constant', value } : value;
}

/** 係数の値（定数なら 1 つ、表なら全ての値）。05 §10.3 の範囲を表の各値に当てる。 */
function coefficientValues(value: number | CoefficientModel): readonly number[] {
  if (typeof value === 'number') return [value];
  if (value.kind === 'spin-table') return value.points.map(([, c]) => c);
  if (value.kind === 'reynolds-spin-table') return value.values.flat();
  return [];
}

/** 値が決まっている（null でない）ことを型で表す。requiredEntries で確認した後に使う。 */
function v<T>(entry: ParameterEntry<T>): T {
  if (entry.value === null) throw new Error(`parameter ${entry.id} is undetermined`); // requiredEntries の確認漏れ（プログラムの誤り）
  return entry.value;
}

interface RangeCheck {
  readonly name: string;
  readonly value: number;
  readonly range: AcceptedRange;
  readonly code: SimErrorCode;
  readonly id?: ParameterId;
}

function checkRanges(checks: readonly RangeCheck[]): SimResult<void> {
  for (const c of checks) {
    if (!inRange(c.value, c.range)) {
      const where = c.id ? ` (${c.id})` : '';
      return fail(c.code, `${c.name}${where} must be in ${describeRange(c.range)} (${c.value})`, { accepted: c.range });
    }
  }
  return ok(undefined);
}

/** 05 §10.3 の範囲（仮置き）の検証。 */
function validateRanges(input: KickInput, parameters: ParameterSet, settings: SimulationSettings): SimResult<void> {
  const r = ACCEPTED_RANGES;
  const p = parameters;
  const dims: Vec3 = v(p.footDimensions);
  const dt = v(p.timeStep);
  const checks: RangeCheck[] = [
    ...(input.footModel === 'finite-mass'
      ? [{ name: 'foot mass', value: v(p.footMass), range: r.footMass, code: 'invalid-parameter', id: 'P-04' } satisfies RangeCheck]
      : []),
    { name: 'foot contact point speed |v_A^p|', value: length(input.footContactPointVelocity), range: r.footContactPointSpeed, code: 'invalid-input' },
    { name: 'foot angular speed |ω_A|', value: length(input.footAngularVelocity), range: r.footAngularSpeed, code: 'invalid-input' },
    { name: 'ball mass', value: v(p.ballMass), range: r.ballMass, code: 'invalid-parameter', id: 'P-01' },
    { name: 'ball radius', value: v(p.ballRadius), range: r.ballRadius, code: 'invalid-parameter', id: 'P-02' },
    { name: 'ball inertia coefficient κ', value: v(p.ballInertiaCoefficient), range: r.ballInertiaCoefficient, code: 'invalid-parameter', id: 'P-03' },
    ...dims.map((value, i): RangeCheck => ({ name: `foot dimension L_${'xyz'[i]}`, value, range: r.footDimension, code: 'invalid-parameter', id: 'P-06' })),
    { name: 'friction μ', value: v(p.friction), range: r.friction, code: 'invalid-parameter', id: 'P-08' },
    { name: 'gravity g', value: v(p.gravity), range: r.gravity, code: 'invalid-parameter', id: 'P-09' },
    { name: 'wind speed |w|', value: length(v(p.wind)), range: r.windSpeed, code: 'invalid-parameter', id: 'P-20' },
    { name: 'time step Δt', value: dt, range: r.timeStep, code: 'invalid-parameter', id: 'P-18' },
    { name: 'max time', value: settings.maxTime, range: r.maxTime, code: 'invalid-setting' },
    { name: 'step count maxTime / Δt', value: settings.maxTime / dt, range: r.stepCount, code: 'invalid-setting' },
  ];
  if (contactModelOf(settings) === 'impulse') {
    checks.push({ name: 'restitution e', value: v(p.restitution), range: r.restitution, code: 'invalid-parameter', id: 'P-07' });
  } else {
    const maxTime = settings.contactMaxTime ?? Number.NaN;
    checks.push(
      { name: 'ball gauge pressure ΔP', value: v(p.ballGaugePressure), range: r.ballGaugePressure, code: 'invalid-parameter', id: 'P-30' },
      { name: 'ball damping c', value: v(p.ballDamping), range: r.ballDamping, code: 'invalid-parameter', id: 'P-31' },
      { name: 'friction regularization speed v_s', value: v(p.frictionRegularizationSpeed), range: r.frictionRegularizationSpeed, code: 'invalid-parameter', id: 'P-32' },
      { name: 'contact time step Δt_c', value: v(contactTimeStepEntry(p, settings)), range: r.contactTimeStep, code: 'invalid-parameter', id: contactTimeStepEntry(p, settings).id },
      { name: 'contact max time T_c', value: maxTime, range: r.contactMaxTime, code: 'invalid-setting' },
      { name: 'contact step count T_c / Δt_c', value: maxTime / v(contactTimeStepEntry(p, settings)), range: r.contactStepCount, code: 'invalid-setting' },
    );
  }
  if (legModelOf(settings) !== 'none') {
    checks.push(
      { name: 'shank mass m_S', value: v(p.shankMass), range: r.shankMass, code: 'invalid-parameter', id: 'P-34' },
      { name: 'shank length l_S', value: v(p.shankLength), range: r.shankLength, code: 'invalid-parameter', id: 'P-35' },
      { name: 'shank center of mass λ_S', value: v(p.shankCenterOfMassRatio), range: r.shankCenterOfMassRatio, code: 'invalid-parameter', id: 'P-36' },
      ...v(p.shankGyrationRatios).map((value, i): RangeCheck => ({ name: `shank gyration ratio ρ_${'xyz'[i]}`, value, range: r.shankGyrationRatio, code: 'invalid-parameter', id: 'P-37' })),
      ...v(p.ankleInFoot).map((value, i): RangeCheck => ({ name: `ankle position ${'xyz'[i]}`, value, range: r.ankleInFootComponent, code: 'invalid-parameter', id: 'P-38' })),
      { name: 'ankle plantarflexion θ_p', value: v(p.anklePlantarflexion), range: r.anklePlantarflexion, code: 'invalid-parameter', id: 'P-39' },
      { name: 'ankle rotational stiffness k_θ', value: v(p.ankleRotationalStiffness), range: r.ankleRotationalStiffness, code: 'invalid-parameter', id: 'P-40' },
      { name: 'ankle rotational damping c_θ', value: v(p.ankleRotationalDamping), range: r.ankleRotationalDamping, code: 'invalid-parameter', id: 'P-41' },
      { name: 'joint penalty stiffness k_J', value: v(p.jointPenaltyStiffness), range: r.jointPenaltyStiffness, code: 'invalid-parameter', id: 'P-42' },
      { name: 'joint penalty damping c_J', value: v(p.jointPenaltyDamping), range: r.jointPenaltyDamping, code: 'invalid-parameter', id: 'P-43' },
      { name: 'joint gap threshold ε_J', value: v(p.jointGapThreshold), range: r.jointGapThreshold, code: 'invalid-parameter', id: 'P-44' },
    );
  }
  if (settings.footSurface === 'foot') {
    const angles = v(p.footPartAngles);
    checks.push(
      ...v(p.footShapeVertices).flat().map((value): RangeCheck => ({ name: 'foot shape vertex component', value, range: r.footShapeVertexComponent, code: 'invalid-parameter', id: 'P-46' })),
      { name: 'foot shape rounding r_0', value: v(p.footShapeRounding), range: r.footShapeRounding, code: 'invalid-parameter', id: 'P-47' },
      { name: 'boot thickness t_s', value: v(p.bootThickness), range: r.bootThickness, code: 'invalid-parameter', id: 'P-48' },
      { name: 'overlap azimuth count N_ψ', value: v(p.overlapAzimuths), range: r.overlapAzimuths, code: 'invalid-parameter', id: 'P-51' },
      ...[angles.instep, angles.inside, angles.outside].map((value): RangeCheck => ({ name: 'foot part angle β_0', value, range: r.footPartAngle, code: 'invalid-parameter', id: 'P-52' })),
      { name: 'foot part offset β', value: input.footPart?.around ?? Number.NaN, range: r.footPartAngle, code: 'invalid-input' },
    );
  }
  const f = settings.forces;
  if (usesAero(settings)) {
    checks.push({ name: 'air density ρ', value: v(p.airDensity), range: r.airDensity, code: 'invalid-parameter', id: 'P-10' });
  }
  if (f.drag) {
    checks.push(...coefficientValues(v(p.dragCoefficient)).map((value): RangeCheck => ({ name: 'drag coefficient C_D', value, range: r.dragCoefficient, code: 'invalid-parameter', id: 'P-12' })));
  }
  if (f.magnus) {
    checks.push(...coefficientValues(v(p.liftCoefficient)).map((value): RangeCheck => ({ name: 'lift coefficient C_L', value, range: r.liftCoefficient, code: 'invalid-parameter', id: 'P-13' })));
  }
  if (f.spinDecay === 'linear') {
    checks.push({ name: 'linear spin decay c_ω', value: v(p.spinDecayLinear), range: r.spinDecayLinear, code: 'invalid-parameter', id: 'P-14' });
  }
  if (f.spinDecay === 'torque-coefficient') {
    checks.push({ name: 'torque coefficient C_M', value: v(p.torqueCoefficient), range: r.torqueCoefficient, code: 'invalid-parameter', id: 'P-22' });
  }
  if (settings.ground === 'bounce-and-roll') {
    checks.push(
      { name: 'ground restitution e_g', value: v(p.groundRestitution), range: r.restitution, code: 'invalid-parameter', id: 'P-15' },
      { name: 'ground friction μ_g', value: v(p.groundFriction), range: r.friction, code: 'invalid-parameter', id: 'P-16' },
      { name: 'rolling resistance μ_r', value: v(p.rollingResistance), range: r.rollingResistance, code: 'invalid-parameter', id: 'P-17' },
    );
  }
  return checkRanges(checks);
}

function flightForces(parameters: ParameterSet, settings: SimulationSettings): FlightForceSettings {
  const f = settings.forces;
  const p = parameters;
  return {
    gravity: f.gravity,
    drag: { enabled: f.drag, coefficient: coefficientModel(f.drag ? v(p.dragCoefficient) : 0) },
    magnus: { enabled: f.magnus, coefficient: coefficientModel(f.magnus ? v(p.liftCoefficient) : 0) },
    spinDecay: f.spinDecay === 'linear'
      ? { kind: 'linear', coefficient: v(p.spinDecayLinear) }
      : f.spinDecay === 'torque-coefficient'
        ? { kind: 'torque-coefficient', coefficient: { kind: 'constant', value: v(p.torqueCoefficient) } }
        : { kind: 'none' },
  };
}

/** キック 1 回分を、衝突から終了条件まで一括で計算する（04 §6）。 */
export function simulateKick(input: KickInput, parameters: ParameterSet, settings: SimulationSettings): SimResult<KickSimulationResult> {
  // 脚のモデルは有限時間の接触（面接触を含む）・有限質量の足とだけ組み合わせる（05 §6.15.1・§6.16.1、04 §6）
  if (legModelOf(settings) !== 'none' && (contactModelOf(settings) === 'impulse' || input.footModel !== 'finite-mass')) {
    return fail('invalid-setting', `the leg model '${legModelOf(settings)}' requires contactModel 'compliant' or 'area' and the finite-mass foot`);
  }
  // 足の面の形は面接触だけで選ぶ（04 §6）。'sphere'・'foot' は 'area' のときだけ
  const surface = settings.footSurface ?? 'flat';
  if (surface !== 'flat' && surface !== 'sphere' && surface !== 'foot') return fail('invalid-setting', `unknown foot surface '${String(surface)}'`);
  if (surface !== 'flat' && contactModelOf(settings) !== 'area') {
    return fail('invalid-setting', `the foot surface '${surface}' requires contactModel 'area'`);
  }
  if (surface === 'foot') {
    const side: unknown = input.footPart?.side;
    if (side !== 'instep' && side !== 'inside' && side !== 'outside') {
      return fail('invalid-input', `the foot surface 'foot' requires input.footPart with a side of 'instep', 'inside' or 'outside' (${String(side)})`);
    }
  }
  const missing = requiredEntries(parameters, input, settings).filter((e) => e.value === null).map((e) => e.id);
  if (missing.length > 0) {
    return fail('invalid-parameter', `parameters used by this simulation are undetermined: ${missing.join(', ')}`, { missing });
  }
  // 表の構造（有限性・格子・単調性・C_D の非負）は、各値の範囲より先に確かめる。非有限の値の表は、
  // 範囲外（invalid-parameter）ではなく無効な係数（invalid-coefficient、05 §7.4・§7.9）として返すため（IV-03-C2 の D01）。
  const tables: Array<[string, boolean, boolean, number | CoefficientModel | null]> = [
    ['C_D (P-12)', settings.forces.drag, true, parameters.dragCoefficient.value],
    ['C_L (P-13)', settings.forces.magnus, false, parameters.liftCoefficient.value],
  ];
  for (const [name, enabled, nonNegative, value] of tables) {
    if (!enabled || value === null || typeof value === 'number') continue;
    const error = coefficientTableError(value, nonNegative);
    if (error !== null) return fail('invalid-coefficient', `${name}: ${error}`);
  }
  // P-27 は値があれば正の有限値に限る（NaN では鉛直に近い打ち出しのスピン成分が NaN になる。PR #12 のレビュー）。
  const vertical = parameters.verticalLaunchThreshold.value;
  if (vertical !== null && !(Number.isFinite(vertical) && vertical > 0)) {
    return fail('invalid-parameter', `vertical launch threshold ε_vert (P-27) must be finite and positive (${vertical})`);
  }
  const ranges = validateRanges(input, parameters, settings);
  if (!ranges.ok) return ranges;

  const p = parameters;
  const ball: BallParams = { mass: v(p.ballMass), radius: v(p.ballRadius), inertiaCoefficient: v(p.ballInertiaCoefficient) };
  const dimensions = v(p.footDimensions);
  // 無限質量の足では質量と慣性を使わない。接触幾何の入力検証（validateFoot）を通すためだけの値を渡す。
  const foot: FootParams = input.footModel === 'finite-mass'
    ? { mass: v(p.footMass), inertiaBody: v(p.footInertiaBody), shape: { kind: 'box', dimensions } }
    : { mass: UNUSED_FOOT_MASS, inertiaBody: boxInertia(UNUSED_FOOT_MASS, dimensions), shape: { kind: 'box', dimensions } };

  const sphere = settings.footSurface === 'sphere';
  if (sphere) {
    // R_f の範囲（05 §10.3）：衝突直前の状態を作る前に確かめる
    const rf = v(p.footSurfaceRadius);
    const bounds = footSurfaceRadiusLowerBounds(ball.radius, dimensions);
    if (!(Number.isFinite(rf) && rf > bounds.exclusive && rf >= bounds.inclusive)) {
      return fail('invalid-parameter', `foot surface radius R_f (P-45) is out of range (${rf}; needs R_f > ${bounds.exclusive} and R_f ≥ ${bounds.inclusive}, 05 §10.3)`, { id: 'P-45' });
    }
  }
  const geometry = { ball, foot, rollReferenceThreshold: v(p.rollReferenceThreshold) };
  const footShape = surface === 'foot' ? { vertices: v(p.footShapeVertices), radius: v(p.footShapeRounding) + v(p.bootThickness) } : null;
  const setup = footShape !== null
    ? buildFootPartImpactSetup(input, geometry, footShape, {
      partAngle: v(p.footPartAngles)[input.footPart!.side], along: input.footPart!.along, around: input.footPart!.around,
    })
    : sphere ? buildCurvedImpactSetup(input, geometry, v(p.footSurfaceRadius)) : buildImpactSetup(input, geometry);
  if (!setup.ok) return setup;
  const gravity = v(p.gravity);
  const contactModel = contactModelOf(settings);
  let impact: ImpactResult | null = null;
  let contact: ContactResult | null = null;
  if (contactModel === 'impulse') {
    const solved = solveImpact(
      setup.value,
      {
        ball, foot, restitution: v(p.restitution), friction: v(p.friction),
        tangentialSpeedThreshold: v(p.tangentialSpeedThreshold), diagnosticRelativeTolerance: v(p.diagnosticRelativeTolerance),
      },
      input.footModel,
    );
    if (!solved.ok) return solved;
    impact = solved.value;
  } else {
    // 接触中の重力は、飛翔の重力の ON/OFF に従う（05 §6.14.1 の仮定 4 は ON の場合）。
    const contactParams = {
      ball, foot, gaugePressure: v(p.ballGaugePressure), damping: v(p.ballDamping), friction: v(p.friction),
      regularizationSpeed: v(p.frictionRegularizationSpeed), timeStep: v(contactTimeStepEntry(p, settings)),
      gravity: settings.forces.gravity ? gravity : 0,
      maxTime: settings.contactMaxTime ?? Number.NaN, eventTimeTolerance: settings.eventTimeTolerance,
      ...(legModelOf(settings) === 'none' ? {} : { leg: legParameters(p, legModelOf(settings)) }),
    };
    const solved = contactModel === 'area'
      ? solveAreaContact(setup.value, {
        ...contactParams, surface,
        ...(sphere ? { footSurfaceRadius: v(p.footSurfaceRadius) } : {}),
        ...(footShape !== null ? { footShape, overlapAzimuths: v(p.overlapAzimuths) } : {}),
      }, input.footModel)
      : solveCompliantContact(setup.value, contactParams, input.footModel);
    if (!solved.ok) return solved;
    contact = solved.value;
  }
  const ballAfter = impact !== null ? impact.ballAfter : contact!.ballAfter;
  const launchTime = contact !== null ? contact.duration : 0;

  const environment: FlightEnvironment = {
    gravity,
    airDensity: p.airDensity.value ?? 0,
    // η は、(Re, S) の表の係数を使うときの Re の計算にだけ使う（そのときは requiredEntries で要求済み）。使わないときは NaN を渡す。
    airViscosity: p.airViscosity.value ?? Number.NaN,
    wind: v(p.wind),
  };
  const flightSettings: FlightSimulationSettings = {
    timeStep: v(p.timeStep),
    maxTime: settings.maxTime,
    eventTimeTolerance: settings.eventTimeTolerance,
    forces: flightForces(p, settings),
    thresholds: {
      magnus: settings.forces.magnus ? v(p.magnusThreshold) : UNUSED_THRESHOLD,
      zeroSpeed: usesAero(settings) ? v(p.zeroSpeedThreshold) : UNUSED_THRESHOLD,
      zeroSpin: settings.forces.spinDecay === 'torque-coefficient' ? v(p.zeroSpinThreshold) : UNUSED_THRESHOLD,
    },
  };
  let onGround: GroundContactHandler = terminateOnGroundContact;
  if (settings.ground === 'bounce-and-roll') {
    const rest = v(p.restThresholds);
    const handler = groundHandler(ball, {
      restitution: v(p.groundRestitution), friction: v(p.groundFriction), tangentialSpeedThreshold: v(p.tangentialSpeedThreshold),
      diagnosticRelativeTolerance: v(p.diagnosticRelativeTolerance),
      gravity, rollingResistance: v(p.rollingResistance), restSpeed: rest.rest, stopSpeed: rest.stopSpeed, stopSpin: rest.stopSpin,
      zeroSpeed: v(p.zeroSpeedThreshold),
      spinFrictionLength: v(p.spinFrictionLength),
      // 転がりの間も抗力の設定に従う（05 §8.2、2026-11-14）。係数のモデルは飛翔と同じ。
      drag: settings.forces.drag
        ? { coefficient: flightSettings.forces.drag.coefficient, airDensity: environment.airDensity, airViscosity: environment.airViscosity }
        : null,
    });
    if (!handler.ok) return handler;
    onGround = handler.value;
  }
  const flight = simulateFlight(ballAfter, ball, environment, flightSettings, onGround);
  if (!flight.ok) return flight;
  const trajectory = launchTime === 0 ? flight.value : shiftTrajectory(flight.value, launchTime);

  const warnings: KickWarning[] = impact !== null
    ? impact.diagnostics.warnings.map((code) => ({ stage: 'impact', code }))
    : contact!.warnings.map((code) => ({ stage: 'contact', code }));
  return ok({
    modelVersion: MODEL_VERSION,
    input,
    parameters,
    settings,
    contactModel,
    impact,
    contact,
    trajectory,
    metrics: computeMetrics(impact, trajectory, parameters),
    warnings,
  });
}

/** 脚のモデルの係数（05 §6.15.2、P-34〜P-44）。下腿の慣性は m_S l_S² diag(ρ²)。 */
function legParameters(p: ParameterSet, selection: LegModelSelection): LegParameters {
  const mass = v(p.shankMass);
  const length = v(p.shankLength);
  const [rx, ry, rz] = v(p.shankGyrationRatios);
  const scaleInertia = mass * length * length;
  return {
    shank: {
      mass, length, centerOfMassFromKnee: v(p.shankCenterOfMassRatio),
      inertiaBody: [scaleInertia * rx * rx, 0, 0, 0, scaleInertia * ry * ry, 0, 0, 0, scaleInertia * rz * rz],
    },
    ankleInFoot: v(p.ankleInFoot),
    plantarflexion: v(p.anklePlantarflexion),
    rotationalStiffness: v(p.ankleRotationalStiffness),
    rotationalDamping: v(p.ankleRotationalDamping),
    jointStiffness: v(p.jointPenaltyStiffness),
    jointDamping: v(p.jointPenaltyDamping),
    gapThreshold: v(p.jointGapThreshold),
    knee: selection === 'driven-knee' ? 'driven' : 'free',
  };
}

/** 軌道の時刻（サンプルとイベント）を t0 だけずらす（有限時間の接触で、飛翔が t_c から始まるため。VER-K14）。 */
function shiftTrajectory(trajectory: Trajectory, t0: number): Trajectory {
  return {
    ...trajectory,
    time: trajectory.time.map((t) => t + t0),
    events: trajectory.events.map((e) => ({ ...e, time: e.time + t0 })),
  };
}

/**
 * 測定値（05 §9、04 §6 の computeMetrics）。軌道のサンプル 0 は impact.ballAfter（VER-S02）なので、
 * 打ち出しの値は軌道から求める。P-27 が未決定ならスピン成分は定義不能（null）として扱う。
 */
export function computeMetrics(_impact: ImpactResult | null, trajectory: Trajectory, parameters: ParameterSet): KickMetrics {
  return computeFlightMetrics(trajectory, { verticalLaunchThreshold: parameters.verticalLaunchThreshold.value ?? Number.POSITIVE_INFINITY });
}
