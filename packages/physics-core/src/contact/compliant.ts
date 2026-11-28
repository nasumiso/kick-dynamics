// 有限時間の点接触（docs/05-physics-model.md §6.14、Phase 2a、ADR-0011）。
//
// 足の +z_b 面とボールの点接触を、線形のばね＋減衰（法線）と正則化した Coulomb 摩擦（接線）の力で時間積分する。
// - 時刻 0 が接触の開始（buildImpactSetup の衝突直前状態、δ = 0）。
// - 固定刻み Δt_c（P-33）の古典的 4 次ルンゲ＝クッタ法。各段で力を評価し、四元数は各ステップの後に正規化する。
// - 力積・法線の力の仕事・摩擦の仕事・重力の仕事は、状態と同じ RK4 で積分する（運動量の収支が丸め誤差の水準で閉じる）。
//   減衰の仕事は ∫(−F_n u_n) dt − ½kδ(t_c)²（厳密には ∫ c u_n² dt と等しい。終わりで被積分関数が不連続にならない、05 §6.14.7）。
// - 終わりは「δ ≤ 0 または F_n^raw ≤ 0」になった最初の時刻 t > 0。ステップの終わりで判定し、05 §7.7 と同じ二分法で求める。
import { inertiaWorld, kineticEnergy, type MassProperties } from '../bodies/dynamics';
import type { BallParams, FootParams, RigidBodyState } from '../bodies/types';
import { validateBall, validateFoot } from '../bodies/validate';
import { inverse, mulVec, type Mat3 } from '../math/mat3';
import {
  conjugate, derivative as quatDerivative, norm as quatNorm, normalize as normalizeQuat, rotate, type Quat,
} from '../math/quat';
import { add, addScaled, cross, dot, length, scale, sub, UNIT_Z, ZERO, type Vec3 } from '../math/vec3';
import { fail, ok, type SimResult } from '../result';
import type { FootModel, ImpactSetup } from './types';
import { isFiniteSetup, pointVelocity } from './solver';

/** 有限時間の接触の物性・係数・設定（05 §6.14、§10.2 の P-01〜P-06・P-08・P-09・P-30〜P-33）。 */
export interface CompliantContactParameters {
  readonly ball: BallParams;
  readonly foot: FootParams;
  /** ΔP：ボールの内圧（ゲージ圧）Pa（P-30）。k = 2πRΔP */
  readonly gaugePressure: number;
  /** c：ボールの減衰係数 N·s/m（P-31） */
  readonly damping: number;
  /** μ（P-08） */
  readonly friction: number;
  /** v_s：摩擦の正則化の速さ m/s（P-32）。正 */
  readonly regularizationSpeed: number;
  /** Δt_c：接触の時間刻み s（P-33）。正 */
  readonly timeStep: number;
  /** g：重力加速度の大きさ m/s²（P-09）。向きは −y。検証のため 0 も受け付ける */
  readonly gravity: number;
  /** T_c：接触の最大時間 s（設定）。これまでに終わらなければ contact-did-not-end */
  readonly maxTime: number;
  /** δ_t：終わりの時刻を求める二分法の打ち切り幅 s（05 §7.7） */
  readonly eventTimeTolerance: number;
}

/** 接触の終わりの理由（05 §6.14.5）。 */
export type ContactEndReason = 'force-zero' | 'separation';

/** 有限時間の接触の警告（05 §6.14.6）。 */
export type ContactWarning = 'ground-push';

/** 時間履歴（配列の構造体、05 §6.14.7）。サンプルは時刻 0、各ステップの終わり、終わりの時刻。 */
export interface ContactHistory {
  readonly time: Float64Array;
  /** F_n N（ボールに働く法線力、打ち切り後） */
  readonly normalForce: Float64Array;
  /** F_t N、3N */
  readonly tangentialForce: Float64Array;
  /** δ m（接近量。ボールの形の変化ではない） */
  readonly approach: Float64Array;
  /** 作用点 p m、3N */
  readonly contactPoint: Float64Array;
  readonly ballPosition: Float64Array;
  readonly ballLinearVelocity: Float64Array;
  readonly ballOrientation: Float64Array;
  readonly ballAngularVelocity: Float64Array;
  readonly footPosition: Float64Array;
  readonly footLinearVelocity: Float64Array;
  readonly footOrientation: Float64Array;
  readonly footAngularVelocity: Float64Array;
}

/** エネルギーの収支（05 §6.14.7）。J。 */
export interface ContactEnergyBalance {
  /** 有限質量の足：足とボールの運動エネルギーの和。無限質量の足（ω_A = 0）：足とともに並進する系のボールの運動エネルギー */
  readonly kineticBefore: number;
  readonly kineticAfter: number;
  /** ∫ c u_n² dt。∫(−F_n u_n) dt − ½kδ(t_c)² として求める（05 §6.14.7）。非負 */
  readonly dampingWork: number;
  /** ∫ |F_t · u_t| dt。非負 */
  readonly frictionWork: number;
  /** ½ k δ(t_c)²（終わりにばねに残ったエネルギー。失われる） */
  readonly residualSpringEnergy: number;
  /** 重力の仕事（同じ系で） */
  readonly gravityWork: number;
}

export interface ContactResult {
  /** t_c s */
  readonly duration: number;
  readonly endReason: ContactEndReason;
  /** δ_max m とその時刻 s（サンプルの最大値） */
  readonly maxApproach: number;
  readonly maxApproachTime: number;
  /** F_n の最大値 N とその時刻 s（サンプルの最大値） */
  readonly peakNormalForce: number;
  readonly peakNormalForceTime: number;
  /** ∫ F dt N·s（ボールに働く力の力積） */
  readonly impulse: Vec3;
  /** e* = u_n(t_c) / (−u_n(0)) */
  readonly effectiveRestitution: number;
  readonly ballAfter: RigidBodyState;
  readonly footAfter: RigidBodyState;
  /** 有限質量の足、または無限質量の足で ω_A = 0 のとき。それ以外は null */
  readonly energy: ContactEnergyBalance | null;
  /** ボールに働く接触力の y 成分の最小値 N（サンプルの最小値）。負なら ground-push の警告 */
  readonly minVerticalForce: number;
  readonly warnings: readonly ContactWarning[];
  readonly history: ContactHistory;
}

/** 積分する状態（2 つの剛体と、力から積分する量）。 */
interface State {
  readonly ball: RigidBodyState;
  readonly foot: RigidBodyState;
  /** ∫ F dt */
  readonly impulse: Vec3;
  /** ∫ (−F_n u_n) dt：法線の力が吸収した仕事 */
  readonly normalWork: number;
  readonly frictionWork: number;
  /** 重力の仕事（有限質量の足：ボールと足、無限質量の足：足とともに並進する系のボール） */
  readonly gravityWork: number;
}

interface Derivative {
  readonly ball: BodyDerivative;
  readonly foot: BodyDerivative;
  readonly impulse: Vec3;
  readonly normalPower: number;
  readonly frictionPower: number;
  readonly gravityPower: number;
}

interface BodyDerivative {
  readonly position: Vec3;
  readonly linearVelocity: Vec3;
  readonly orientation: Quat;
  readonly angularVelocity: Vec3;
}

/** ある時刻の接触の幾何と力（05 §6.14.2・§6.14.3）。 */
interface ContactEvaluation {
  readonly normal: Vec3;
  /** 接触面の中心 c */
  readonly faceCenter: Vec3;
  readonly approach: number;
  readonly point: Vec3;
  readonly ballArm: Vec3;
  readonly footArm: Vec3;
  readonly relativeNormalSpeed: number;
  readonly relativeTangentialVelocity: Vec3;
  /** F_n^raw = k δ − c u_n */
  readonly rawNormalForce: number;
  readonly normalForce: number;
  readonly tangentialForce: Vec3;
  /** ボールに働く力 F = F_n n + F_t */
  readonly force: Vec3;
}

interface Model {
  readonly ball: BallParams;
  readonly foot: FootParams;
  readonly kinematic: boolean;
  readonly stiffness: number;
  readonly damping: number;
  readonly friction: number;
  readonly regularizationSpeed: number;
  readonly gravity: Vec3;
  readonly footInverseInertiaBody: Mat3;
}

function evaluateContact(model: Model, ball: RigidBodyState, foot: RigidBodyState): ContactEvaluation {
  const q = normalizeQuat(foot.orientation);
  const normal = rotate(q, UNIT_Z);
  const faceCenter = add(foot.position, rotate(q, [0, 0, model.foot.shape.dimensions[2] / 2]));
  const s = dot(sub(ball.position, faceCenter), normal);
  const approach = model.ball.radius - s;
  const point = addScaled(ball.position, normal, -s);
  const ballArm = sub(point, ball.position);
  const footArm = sub(point, foot.position);
  const u = sub(pointVelocity(ball, ballArm), pointVelocity(foot, footArm));
  const un = dot(u, normal);
  const ut = addScaled(u, normal, -un);
  // 接触の間は δ の符号によらず F_n = max(k δ − c u_n, 0)。δ は終わりの判定だけに使う（05 §6.14.3、時刻 0 の δ = 0 でも減衰の力が働く）。
  const rawNormalForce = model.stiffness * approach - model.damping * un;
  const normalForce = Math.max(rawNormalForce, 0);
  const tangentialForce = scale(ut, -model.friction * normalForce / Math.max(length(ut), model.regularizationSpeed));
  const force = addScaled(tangentialForce, normal, normalForce);
  return {
    normal, faceCenter, approach, point, ballArm, footArm, relativeNormalSpeed: un, relativeTangentialVelocity: ut,
    rawNormalForce, normalForce, tangentialForce, force,
  };
}

/** 物体座標の Euler の式から、ワールド座標の角加速度を求める（05 §6.14.4）。 */
function footAngularAcceleration(model: Model, orientation: Quat, angularVelocity: Vec3, torqueWorld: Vec3): Vec3 {
  const q = normalizeQuat(orientation);
  const qInv = conjugate(q);
  const wBody = rotate(qInv, angularVelocity);
  const tauBody = rotate(qInv, torqueWorld);
  const inertiaBody = model.foot.inertiaBody;
  const gyroscopic = cross(wBody, mulVec(inertiaBody, wBody));
  const alphaBody = mulVec(model.footInverseInertiaBody, sub(tauBody, gyroscopic));
  // d(R ω_b)/dt = R ω̇_b + Ṙ ω_b = R ω̇_b + ω × (R ω_b) = R ω̇_b（ω × ω = 0）
  return rotate(q, alphaBody);
}

function derivative(model: Model, state: State): Derivative {
  const { ball, foot } = state;
  const c = evaluateContact(model, ball, foot);
  const ballInertia = model.ball.inertiaCoefficient * model.ball.mass * model.ball.radius * model.ball.radius;
  const ballDerivative: BodyDerivative = {
    position: ball.linearVelocity,
    linearVelocity: addScaled(model.gravity, c.force, 1 / model.ball.mass),
    orientation: quatDerivative(ball.orientation, ball.angularVelocity),
    angularVelocity: scale(cross(c.ballArm, c.force), 1 / ballInertia),
  };
  let footDerivative: BodyDerivative;
  let gravityPower: number;
  if (model.kinematic) {
    footDerivative = {
      position: foot.linearVelocity, linearVelocity: ZERO,
      orientation: quatDerivative(foot.orientation, foot.angularVelocity), angularVelocity: ZERO,
    };
    // 足とともに並進する系でのボールへの重力の仕事率
    gravityPower = model.ball.mass * dot(model.gravity, sub(ball.linearVelocity, foot.linearVelocity));
  } else {
    const footForce = scale(c.force, -1);
    footDerivative = {
      position: foot.linearVelocity,
      linearVelocity: addScaled(model.gravity, footForce, 1 / model.foot.mass),
      orientation: quatDerivative(foot.orientation, foot.angularVelocity),
      angularVelocity: footAngularAcceleration(model, foot.orientation, foot.angularVelocity, cross(c.footArm, footForce)),
    };
    gravityPower = dot(model.gravity, add(scale(ball.linearVelocity, model.ball.mass), scale(foot.linearVelocity, model.foot.mass)));
  }
  return {
    ball: ballDerivative,
    foot: footDerivative,
    impulse: c.force,
    normalPower: -c.normalForce * c.relativeNormalSpeed,
    frictionPower: -dot(c.tangentialForce, c.relativeTangentialVelocity),
    gravityPower,
  };
}

function advanceBody(s: RigidBodyState, d: BodyDerivative, h: number): RigidBodyState {
  const q = s.orientation;
  const dq = d.orientation;
  return {
    position: addScaled(s.position, d.position, h),
    linearVelocity: addScaled(s.linearVelocity, d.linearVelocity, h),
    orientation: [q[0] + dq[0] * h, q[1] + dq[1] * h, q[2] + dq[2] * h, q[3] + dq[3] * h],
    angularVelocity: addScaled(s.angularVelocity, d.angularVelocity, h),
  };
}

function advance(s: State, d: Derivative, h: number): State {
  return {
    ball: advanceBody(s.ball, d.ball, h),
    foot: advanceBody(s.foot, d.foot, h),
    impulse: addScaled(s.impulse, d.impulse, h),
    normalWork: s.normalWork + d.normalPower * h,
    frictionWork: s.frictionWork + d.frictionPower * h,
    gravityWork: s.gravityWork + d.gravityPower * h,
  };
}

function combineBody(k1: BodyDerivative, k2: BodyDerivative, k3: BodyDerivative, k4: BodyDerivative): BodyDerivative {
  const v = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 => [0, 1, 2].map((i) => (a[i]! + 2 * b[i]! + 2 * c[i]! + d[i]!) / 6) as unknown as Vec3;
  const q = (a: Quat, b: Quat, c: Quat, d: Quat): Quat => [0, 1, 2, 3].map((i) => (a[i]! + 2 * b[i]! + 2 * c[i]! + d[i]!) / 6) as unknown as Quat;
  return {
    position: v(k1.position, k2.position, k3.position, k4.position),
    linearVelocity: v(k1.linearVelocity, k2.linearVelocity, k3.linearVelocity, k4.linearVelocity),
    orientation: q(k1.orientation, k2.orientation, k3.orientation, k4.orientation),
    angularVelocity: v(k1.angularVelocity, k2.angularVelocity, k3.angularVelocity, k4.angularVelocity),
  };
}

function rk4(model: Model, s: State, h: number): State {
  const k1 = derivative(model, s);
  const k2 = derivative(model, advance(s, k1, h / 2));
  const k3 = derivative(model, advance(s, k2, h / 2));
  const k4 = derivative(model, advance(s, k3, h));
  const w = (a: number, b: number, c: number, d: number) => (a + 2 * b + 2 * c + d) / 6;
  const slope: Derivative = {
    ball: combineBody(k1.ball, k2.ball, k3.ball, k4.ball),
    foot: combineBody(k1.foot, k2.foot, k3.foot, k4.foot),
    impulse: [0, 1, 2].map((i) => w(k1.impulse[i]!, k2.impulse[i]!, k3.impulse[i]!, k4.impulse[i]!)) as unknown as Vec3,
    normalPower: w(k1.normalPower, k2.normalPower, k3.normalPower, k4.normalPower),
    frictionPower: w(k1.frictionPower, k2.frictionPower, k3.frictionPower, k4.frictionPower),
    gravityPower: w(k1.gravityPower, k2.gravityPower, k3.gravityPower, k4.gravityPower),
  };
  const next = advance(s, slope, h);
  return {
    ...next,
    ball: { ...next.ball, orientation: normalizeQuat(next.ball.orientation) },
    foot: { ...next.foot, orientation: normalizeQuat(next.foot.orientation) },
  };
}

/** 終わりの条件（05 §6.14.5）：δ ≤ 0 または F_n^raw ≤ 0。 */
function hasEnded(c: ContactEvaluation): boolean {
  return !(c.approach > 0) || !(c.rawNormalForce > 0);
}

/** 作用点が足の接触面（+z_b 面）の中にあるか（05 §6.14.6）。 */
function onFace(model: Model, foot: RigidBodyState, c: ContactEvaluation): boolean {
  const local = rotate(conjugate(normalizeQuat(foot.orientation)), sub(c.point, c.faceCenter));
  const [lx, ly] = model.foot.shape.dimensions;
  return Math.abs(local[0]) <= lx / 2 && Math.abs(local[1]) <= ly / 2;
}

function validate(params: CompliantContactParameters): SimResult<void> {
  const ball = validateBall(params.ball);
  if (!ball.ok) return ball;
  const checks: Array<[string, number, (x: number) => boolean]> = [
    ['gauge pressure ΔP (P-30)', params.gaugePressure, (x) => x > 0],
    ['damping c (P-31)', params.damping, (x) => x >= 0],
    ['friction μ (P-08)', params.friction, (x) => x >= 0],
    ['regularization speed v_s (P-32)', params.regularizationSpeed, (x) => x > 0],
    ['contact time step Δt_c (P-33)', params.timeStep, (x) => x > 0],
    ['gravity g (P-09)', params.gravity, (x) => x >= 0],
  ];
  for (const [name, value, accept] of checks) {
    if (!(Number.isFinite(value) && accept(value))) return fail('invalid-parameter', `${name} is out of range (${value})`);
  }
  if (!(Number.isFinite(params.maxTime) && params.maxTime > 0)) return fail('invalid-setting', `contact max time T_c must be finite and positive (${params.maxTime})`);
  const tol = params.eventTimeTolerance;
  if (!(Number.isFinite(tol) && tol > 0)) return fail('invalid-setting', `event time tolerance must be finite and positive (${tol})`);
  return ok(undefined);
}

class HistoryBuilder {
  private readonly columns: Record<keyof ContactHistory, number[]> = {
    time: [], normalForce: [], tangentialForce: [], approach: [], contactPoint: [],
    ballPosition: [], ballLinearVelocity: [], ballOrientation: [], ballAngularVelocity: [],
    footPosition: [], footLinearVelocity: [], footOrientation: [], footAngularVelocity: [],
  };

  push(time: number, s: State, c: ContactEvaluation): void {
    const col = this.columns;
    col.time.push(time);
    col.normalForce.push(c.normalForce);
    col.tangentialForce.push(...c.tangentialForce);
    col.approach.push(c.approach);
    col.contactPoint.push(...c.point);
    col.ballPosition.push(...s.ball.position);
    col.ballLinearVelocity.push(...s.ball.linearVelocity);
    col.ballOrientation.push(...s.ball.orientation);
    col.ballAngularVelocity.push(...s.ball.angularVelocity);
    col.footPosition.push(...s.foot.position);
    col.footLinearVelocity.push(...s.foot.linearVelocity);
    col.footOrientation.push(...s.foot.orientation);
    col.footAngularVelocity.push(...s.foot.angularVelocity);
  }

  build(): ContactHistory {
    const entries = Object.entries(this.columns).map(([key, values]) => [key, Float64Array.from(values)]);
    return Object.fromEntries(entries) as unknown as ContactHistory;
  }
}

/** エネルギーの収支の運動エネルギー（05 §6.14.7）。無限質量の足で ω_A ≠ 0 なら null。 */
function kineticForBalance(model: Model, s: State): number | null {
  const ballProps: MassProperties = { mass: model.ball.mass, inertiaWorld: scaleInertia(model.ball) };
  if (model.kinematic) {
    if (length(s.foot.angularVelocity) !== 0) return null;
    return kineticEnergy(ballProps, { ...s.ball, linearVelocity: sub(s.ball.linearVelocity, s.foot.linearVelocity) });
  }
  const footProps: MassProperties = { mass: model.foot.mass, inertiaWorld: inertiaWorld(model.foot.inertiaBody, normalizeQuat(s.foot.orientation)) };
  return kineticEnergy(ballProps, s.ball) + kineticEnergy(footProps, s.foot);
}

function scaleInertia(ball: BallParams): Mat3 {
  const i = ball.inertiaCoefficient * ball.mass * ball.radius * ball.radius;
  return [i, 0, 0, 0, i, 0, 0, 0, i];
}

/**
 * 衝突直前の状態から、有限時間の点接触を時間積分する（05 §6.14）。
 * 想定内の失敗（係数・設定の範囲外、離れる向きの入力、作用点が面の外、T_c までに終わらない）は SimResult のエラーで返す。
 */
export function solveCompliantContact(setup: ImpactSetup, params: CompliantContactParameters, footModel: FootModel): SimResult<ContactResult> {
  const valid = validate(params);
  if (!valid.ok) return valid;
  const kinematic = footModel === 'kinematic-wall';
  if (!kinematic) {
    const foot = validateFoot(params.foot);
    if (!foot.ok) return foot;
  }
  if (!isFiniteSetup(setup)) return fail('invalid-input', 'the impact setup contains a non-finite value');
  const orientationNorm = quatNorm(setup.foot.orientation);
  if (!(Number.isFinite(orientationNorm) && orientationNorm > 0)) {
    return fail('invalid-input', `foot orientation must be a finite non-zero quaternion (norm ${orientationNorm})`);
  }

  const model: Model = {
    ball: params.ball,
    foot: params.foot,
    kinematic,
    stiffness: 2 * Math.PI * params.ball.radius * params.gaugePressure,
    damping: params.damping,
    friction: params.friction,
    regularizationSpeed: params.regularizationSpeed,
    gravity: [0, -params.gravity, 0],
    footInverseInertiaBody: kinematic ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : inverse(params.foot.inertiaBody),
  };

  let state: State = {
    ball: setup.ball, foot: { ...setup.foot, orientation: normalizeQuat(setup.foot.orientation) },
    impulse: ZERO, normalWork: 0, frictionWork: 0, gravityWork: 0,
  };
  const initial = evaluateContact(model, state.ball, state.foot);
  const approachSpeed = -initial.relativeNormalSpeed;
  if (!(approachSpeed > 0)) {
    return fail('separating-input', `the contact point is not approaching (u_n = ${initial.relativeNormalSpeed})`);
  }
  if (!onFace(model, state.foot, initial)) return fail('contact-off-face', 'the contact point is outside the foot contact face at t = 0', { time: 0 });

  const kineticBefore = kineticForBalance(model, state);
  const history = new HistoryBuilder();
  history.push(0, state, initial);
  let peak = { force: initial.normalForce, time: 0 };
  let deepest = { approach: initial.approach, time: 0 };
  let minVerticalForce = initial.force[1];

  const dt = params.timeStep;
  const maxSteps = Math.ceil(params.maxTime / dt);
  let time = 0;
  for (let step = 1; step <= maxSteps; step++) {
    const next = rk4(model, state, dt);
    const c = evaluateContact(model, next.ball, next.foot);
    if (hasEnded(c)) {
      // 二分法（05 §7.7 と同じ。区間の右端を採る）
      let lo = 0;
      let hi = dt;
      let end = next;
      let endEval = c;
      const maxIterations = Math.ceil(Math.log2(dt / params.eventTimeTolerance));
      for (let i = 0; i < maxIterations && hi - lo > params.eventTimeTolerance; i++) {
        const mid = (lo + hi) / 2;
        const trial = rk4(model, state, mid);
        const trialEval = evaluateContact(model, trial.ball, trial.foot);
        if (hasEnded(trialEval)) {
          hi = mid;
          end = trial;
          endEval = trialEval;
        } else {
          lo = mid;
        }
      }
      const endTime = time + hi;
      // 最後の刻みは T_c を越えうるので、終わりの時刻で上限を確かめる（IV-08-C の D01）
      if (endTime > params.maxTime) break;
      if (!onFace(model, end.foot, endEval)) return fail('contact-off-face', 'the contact point left the foot contact face', { time: endTime });
      history.push(endTime, end, endEval);
      // 終わりのサンプルも最大値の集計に含める（IV-08-C の D02）
      if (endEval.normalForce > peak.force) peak = { force: endEval.normalForce, time: endTime };
      if (endEval.approach > deepest.approach) deepest = { approach: endEval.approach, time: endTime };
      minVerticalForce = Math.min(minVerticalForce, endEval.force[1]);
      return ok(finish(model, end, endEval, endTime, kineticBefore, approachSpeed, peak, deepest, minVerticalForce, history));
    }
    if (!onFace(model, next.foot, c)) return fail('contact-off-face', 'the contact point left the foot contact face', { time: time + dt });
    state = next;
    time = step * dt;
    history.push(time, state, c);
    if (c.normalForce > peak.force) peak = { force: c.normalForce, time };
    if (c.approach > deepest.approach) deepest = { approach: c.approach, time };
    minVerticalForce = Math.min(minVerticalForce, c.force[1]);
  }
  return fail('contact-did-not-end', `the contact did not end within T_c = ${params.maxTime} s`, { maxTime: params.maxTime });
}

function finish(
  model: Model, end: State, endEval: ContactEvaluation, endTime: number, kineticBefore: number | null, approachSpeed: number,
  peak: { force: number; time: number }, deepest: { approach: number; time: number }, minVerticalForce: number, history: HistoryBuilder,
): ContactResult {
  const kineticAfter = kineticForBalance(model, end);
  const residualApproach = Math.max(endEval.approach, 0);
  const residualSpringEnergy = 0.5 * model.stiffness * residualApproach * residualApproach;
  const energy: ContactEnergyBalance | null = kineticBefore === null || kineticAfter === null
    ? null
    : {
      kineticBefore,
      kineticAfter,
      dampingWork: end.normalWork - residualSpringEnergy,
      frictionWork: end.frictionWork,
      residualSpringEnergy,
      gravityWork: end.gravityWork,
    };
  return {
    duration: endTime,
    endReason: endEval.approach > 0 ? 'force-zero' : 'separation',
    maxApproach: deepest.approach,
    maxApproachTime: deepest.time,
    peakNormalForce: peak.force,
    peakNormalForceTime: peak.time,
    impulse: end.impulse,
    effectiveRestitution: endEval.relativeNormalSpeed / approachSpeed,
    ballAfter: end.ball,
    footAfter: end.foot,
    energy,
    minVerticalForce,
    warnings: minVerticalForce < 0 ? ['ground-push'] : [],
    history: history.build(),
  };
}
