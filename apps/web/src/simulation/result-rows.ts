// 測定値（05 §9、AC-09）と衝突診断（AC-12）の表示行。値の計算は Core が行い、ここでは表示単位への変換と表示名だけを決める。
// 各行は表示単位の値（km/h・度・rpm など）と、Core の内部単位（SI）の値を併記する（FR-18、AGENTS.md ルール 4）。
import type {
  ContactEndReason, ContactResult, ContactWarning, ImpactResult, ImpactWarning, KickMetrics, KickWarning, Vec3,
} from '@kick-dynamics/physics-core';
import { formatNumber } from '../ui/dom';
import { msToKmh, radPerSecToRpm, radToDeg } from '../units/units';

export interface ResultRow {
  readonly key: string;
  readonly label: string;
  /** 表示単位の値 */
  readonly display: string;
  /** Core の内部単位（SI）の値。表示単位が SI と同じ場合も併記する */
  readonly si: string;
}

const NOT_AVAILABLE = 'なし';

function norm(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function vector(v: Vec3, digits: number): string {
  return `(${v.map((x) => formatNumber(x, digits)).join(', ')})`;
}

function row(key: string, label: string, display: string, si: string): ResultRow {
  return { key, label, display, si };
}

/** 測定値の行（05 §9 の定義どおりに Core が計算した値を、表示単位に変換する）。 */
export function metricsRows(m: KickMetrics): ResultRow[] {
  const rows: ResultRow[] = [
    row('launchSpeed', '初速', `${formatNumber(msToKmh(m.launchSpeed), 1)} km/h`, `${formatNumber(m.launchSpeed, 3)} m/s`),
    row('launchAngle', '打ち出し角（垂直）', `${formatNumber(radToDeg(m.launchAngle), 1)}°`, `${formatNumber(m.launchAngle, 4)} rad`),
    row('launchDirection', '打ち出し方向（水平、右が正）', `${formatNumber(radToDeg(m.launchDirection), 1)}°`, `${formatNumber(m.launchDirection, 4)} rad`),
    row('spinRate', 'スピン量', `${formatNumber(radPerSecToRpm(m.spinRate), 0)} rpm`, `${formatNumber(m.spinRate, 2)} rad/s`),
  ];
  const spin = m.spinComponents;
  const components: Array<[string, string, number | undefined]> = [
    ['spinBack', 'バックスピン（正）／トップスピン（負）', spin?.back],
    ['spinSide', 'サイドスピン（正：マグヌス力が進行方向の左向き）', spin?.side],
    ['spinGyro', 'ジャイロ回転（進行方向の軸まわり）', spin?.gyro],
  ];
  for (const [key, label, value] of components) {
    rows.push(value === undefined
      ? row(key, label, '定義不能（打ち出しが鉛直に近い）', '—')
      : row(key, label, `${formatNumber(radPerSecToRpm(value), 0)} rpm`, `${formatNumber(value, 2)} rad/s`));
  }
  const meters = (key: string, label: string, value: number | null, missing = '接地なし'): ResultRow =>
    value === null ? row(key, label, `${NOT_AVAILABLE}（${missing}）`, '—') : row(key, label, `${formatNumber(value, 2)} m`, `${formatNumber(value, 4)} m`);
  rows.push(
    meters('maxHeight', '最高到達点（ボール中心の高さ）', m.maxHeight),
    m.flightTime === null
      ? row('flightTime', '飛行時間', `${NOT_AVAILABLE}（接地なし）`, '—')
      : row('flightTime', '飛行時間', `${formatNumber(m.flightTime, 2)} s`, `${formatNumber(m.flightTime, 4)} s`),
    meters('carry', 'キャリー', m.carry),
    m.landingPoint === null
      ? row('landingPoint', '着地点 (x, z)', `${NOT_AVAILABLE}（接地なし）`, '—')
      : row('landingPoint', '着地点 (x, z)', `(${formatNumber(m.landingPoint[0], 2)}, ${formatNumber(m.landingPoint[1], 2)}) m`,
        `(${formatNumber(m.landingPoint[0], 4)}, ${formatNumber(m.landingPoint[1], 4)}) m`),
    meters('lateralDeviation', '横ずれ（右が正）', m.lateralDeviation),
    meters('totalDistance', '総距離（停止位置まで）', m.totalDistance, '停止しなかった'),
  );
  return rows;
}

const REGIME_LABELS: Record<ImpactResult['regime'], string> = { stick: '固着', slide: '滑り', separating: '離反（衝撃なし）' };

/** 衝突の警告の表示名（05 §6.8、§6.11）。結果は補正されていない。 */
export const WARNING_LABELS: Record<ImpactWarning | ContactWarning, string> = {
  'tangent-direction-approximated': '滑り方向を近似した（接線速度がほぼ 0 で固着解が摩擦円錐の外）',
  'ground-push': '接触力がボールを地面へ押す向きの成分を持った（地面の反力は計算していない、05 §6.14.6）',
  'energy-increase': '衝突で運動エネルギーが増えた（ΔT > 0）',
  'slip-reversal': '衝突後に滑りの向きが反転した',
  'ankle-gap': '足首の並進の食い違いが閾値を超えた（ペナルティの拘束の誤差、05 §6.15.6）',
  'ankle-large-rotation': '足首の回転のずれが 90° を超えた（05 §6.15.6）',
  'contact-area-exceeds-face': '接触域が足の面からはみ出した（力は面を切らずに計算している、05 §6.16.6）',
};

/**
 * ΔT = ½ J·(u⁻ + u⁺) の表示名。意味は足のモデルで変わる（05 §6.11）。
 * - 有限質量の足：足とボールの運動エネルギーの合計の変化。
 * - 無限質量の足で ω_A = 0：足とともに並進する系から見たボールの運動エネルギーの変化。
 * - 無限質量の足で ω_A ≠ 0：足に固定した系が慣性系でないため、エネルギー変化としての解釈を与えない（Core と同じく |ω_A| = 0 で判定）。
 */
function energyChangeLabel(impact: ImpactResult): string {
  if (impact.diagnostics.systemMomentum !== null) return '運動エネルギーの変化 ΔT（足とボールの合計、05 §6.11）';
  if (norm(impact.footAfter.angularVelocity) === 0) return 'ΔT（足とともに並進する系から見たボールの運動エネルギーの変化、05 §6.11）';
  return 'ΔT = ½J·(u⁻ + u⁺)（回転する無限質量の足では、エネルギー変化としての解釈はない、05 §6.11）';
}

/** 衝突診断の行（AC-12、spec §5）。 */
export function diagnosticsRows(impact: ImpactResult, warnings: readonly KickWarning[]): ResultRow[] {
  const d = impact.diagnostics;
  const rows: ResultRow[] = [
    row('impulse', '衝撃量 |J|（ボールに加わる）', `${formatNumber(norm(impact.impulse), 3)} N·s`, `${vector(impact.impulse, 3)} N·s`),
    row('regime', '接触の状態', REGIME_LABELS[impact.regime], impact.regime),
    row('ballEnergy', 'ボールの運動エネルギー（衝突前 → 後）',
      `${formatNumber(d.ballKineticEnergyBefore, 2)} → ${formatNumber(d.ballKineticEnergyAfter, 2)} J`,
      `${formatNumber(d.ballKineticEnergyBefore, 4)} → ${formatNumber(d.ballKineticEnergyAfter, 4)} J`),
    row('energyChange', energyChangeLabel(impact), `${formatNumber(d.kineticEnergyChange, 2)} J`, `${formatNumber(d.kineticEnergyChange, 4)} J`),
  ];
  if (d.systemMomentum && d.systemAngularMomentum) {
    rows.push(
      row('momentum', '全運動量 |p|（衝突前 → 後）',
        `${formatNumber(norm(d.systemMomentum.before), 3)} → ${formatNumber(norm(d.systemMomentum.after), 3)} kg·m/s`,
        `${vector(d.systemMomentum.before, 4)} → ${vector(d.systemMomentum.after, 4)} kg·m/s`),
      row('angularMomentum', '接触点まわりの全角運動量 |L|（衝突前 → 後）',
        `${formatNumber(norm(d.systemAngularMomentum.before), 4)} → ${formatNumber(norm(d.systemAngularMomentum.after), 4)} kg·m²/s`,
        `${vector(d.systemAngularMomentum.before, 5)} → ${vector(d.systemAngularMomentum.after, 5)} kg·m²/s`),
    );
  } else {
    rows.push(row('momentum', '全運動量・角運動量', '無限質量の足では定義しない', '—'));
  }
  const footV = impact.footAfter.linearVelocity;
  const footW = impact.footAfter.angularVelocity;
  rows.push(
    row('footVelocity', '衝突後の足の重心速度', `${formatNumber(msToKmh(norm(footV)), 1)} km/h`, `${vector(footV, 3)} m/s`),
    row('footSpin', '衝突後の足の角速度', `${formatNumber(radPerSecToRpm(norm(footW)), 0)} rpm`, `${vector(footW, 3)} rad/s`),
    warningsRow(warnings),
  );
  return rows;
}

const END_REASON_LABELS: Record<ContactEndReason, string> = {
  'force-zero': '法線力が 0 になった',
  separation: '足の面とボールが離れた（δ = 0）',
};

function warningsRow(warnings: readonly KickWarning[]): ResultRow {
  return row('warnings', '警告（結果は補正していない）',
    warnings.length === 0 ? NOT_AVAILABLE : warnings.map((w) => WARNING_LABELS[w.code]).join('／'),
    warnings.length === 0 ? '—' : warnings.map((w) => w.code).join(', '));
}

function joules(key: string, label: string, value: number): ResultRow {
  return row(key, label, `${formatNumber(value, 2)} J`, `${formatNumber(value, 4)} J`);
}

/**
 * 有限時間の接触の診断の行（05 §6.14.7・§6.15.7、P2-D1）。接近量 δ は足の面とボールの中心の接近で、
 * ボールの変形として表示しない（AC-P2-06）。e* は減衰から決まる出力で、入力の e（P-07）ではない（spec 005 §7 の 11）。
 */
export function contactRows(contact: ContactResult, warnings: readonly KickWarning[]): ResultRow[] {
  const ms = (t: number, digits = 2): string => `${formatNumber(t * 1000, digits)} ms`;
  const rows: ResultRow[] = [
    row('contactDuration', '接触時間 t_c', ms(contact.duration), `${formatNumber(contact.duration, 7)} s`),
    row('endReason', '接触の終わり', END_REASON_LABELS[contact.endReason], contact.endReason),
    row('maxApproach', `最大の接近量 ${contact.area ? 'h_max' : 'δ_max'}（ボールの変形ではない）`,
      `${formatNumber(contact.maxApproach * 1000, 1)} mm（${ms(contact.maxApproachTime)}）`,
      `${formatNumber(contact.maxApproach, 5)} m（${formatNumber(contact.maxApproachTime, 7)} s）`),
    row('peakNormalForce', '法線力の最大',
      `${formatNumber(contact.peakNormalForce, 0)} N（${ms(contact.peakNormalForceTime)}）`,
      `${formatNumber(contact.peakNormalForce, 2)} N（${formatNumber(contact.peakNormalForceTime, 7)} s）`),
    row('contactImpulse', '力積 |∫F dt|（ボールに働く）', `${formatNumber(norm(contact.impulse), 3)} N·s`, `${vector(contact.impulse, 4)} N·s`),
    row('effectiveRestitution', '実効の反発係数 e*（出力、05 §6.14.7）', formatNumber(contact.effectiveRestitution, 3), formatNumber(contact.effectiveRestitution, 5)),
  ];
  const area = contact.area;
  if (area) {
    const a = area.maxContactRadius;
    rows.push(
      row('footSurface', '足の面の形（05 §6.16.1）',
        area.footSurfaceRadius === null ? '平らな面' : `丸い面（半径 ${formatNumber(area.footSurfaceRadius, 2)} m、仮置き）`,
        area.footSurfaceRadius === null ? area.surface : `${area.surface}, R_f = ${formatNumber(area.footSurfaceRadius, 4)} m`),
      row('maxContactRadius', '接触域の半径の最大 a_max',
        `${formatNumber(a * 1000, 1)} mm（${ms(area.maxContactRadiusTime)}）`,
        `${formatNumber(a, 5)} m（${formatNumber(area.maxContactRadiusTime, 7)} s）`),
      row('maxContactArea', '接触域の面積の最大 πa²', `${formatNumber(Math.PI * a * a * 1e4, 0)} cm²`, `${formatNumber(Math.PI * a * a, 5)} m²`),
      row('maxFaceOverhang', '接触域の足の面からのはみ出しの最大（力は面を切らずに計算、05 §6.16.6）',
        area.maxFaceOverhang > 0 ? `${formatNumber(area.maxFaceOverhang * 1000, 1)} mm` : NOT_AVAILABLE, `${formatNumber(area.maxFaceOverhang, 5)} m`),
    );
  }
  const e = contact.energy;
  if (e) {
    rows.push(
      row('kineticEnergy', `運動エネルギーの合計（開始 → 終わり${contact.leg ? '、下腿を含む' : ''}）`,
        `${formatNumber(e.kineticBefore, 2)} → ${formatNumber(e.kineticAfter, 2)} J`,
        `${formatNumber(e.kineticBefore, 4)} → ${formatNumber(e.kineticAfter, 4)} J`),
      joules('dampingWork', 'ボールの減衰の仕事', e.dampingWork),
      joules('frictionWork', '摩擦の仕事', e.frictionWork),
      joules('residualSpringEnergy', '終わりに残ったばねのエネルギー', e.residualSpringEnergy),
      joules('gravityWork', '重力の仕事', e.gravityWork),
    );
  } else {
    rows.push(row('kineticEnergy', 'エネルギーの収支', '回転する無限質量の足では定義しない（05 §6.14.7）', '—'));
  }
  rows.push(row('minVerticalForce', '接触力の鉛直成分の最小（負は地面へ押す向き）',
    `${formatNumber(contact.minVerticalForce, 0)} N`, `${formatNumber(contact.minVerticalForce, 2)} N`));
  const footV = contact.footAfter.linearVelocity;
  rows.push(row('footVelocity', '接触の終わりの足の重心速度', `${formatNumber(msToKmh(norm(footV)), 1)} km/h`, `${vector(footV, 3)} m/s`));
  const leg = contact.leg;
  if (leg) {
    const shankV = leg.shankAfter.linearVelocity;
    rows.push(
      row('shankVelocity', '接触の終わりの下腿の重心速度', `${formatNumber(msToKmh(norm(shankV)), 1)} km/h`, `${vector(shankV, 3)} m/s`),
      row('maxAnkleRotation', '足首の回転のずれの最大 |θ_e|', `${formatNumber(radToDeg(leg.maxAnkleRotation), 1)}°`, `${formatNumber(leg.maxAnkleRotation, 4)} rad`),
      ...(leg.maxStopRotation === null ? [] : [
        row('maxStopRotation', '足首の止まりを超えた角度の最大（0 なら止まりに届いていない、05 §6.15.9）',
          `${formatNumber(radToDeg(leg.maxStopRotation), 2)}°`, `${formatNumber(leg.maxStopRotation, 5)} rad`),
      ]),
      row('ankleRotationAfter', '接触の終わりの足首の回転のずれ θ_e（下腿の物体座標）',
        `${formatNumber(radToDeg(norm(leg.ankleRotationAfter)), 1)}°`, `${vector(leg.ankleRotationAfter, 4)} rad`),
      row('maxJointGap', '足首（膝を動かすときは膝を含む）の食い違いの最大（拘束の誤差、05 §6.15.7）', `${formatNumber(leg.maxJointGap * 1000, 3)} mm`, `${leg.maxJointGap.toExponential(3)} m`),
      joules('ankleSpringEnergy', '終わりの足首の回転のばねのエネルギー', leg.energy.ankleSpringEnergy),
      ...(leg.maxStopRotation === null ? [] : [joules('ankleStopEnergy', '終わりの足首の止まりのばねのエネルギー', leg.energy.ankleStopEnergy)]),
      joules('jointSpringEnergy', '終わりの足首・膝の並進のばねのエネルギー', leg.energy.jointSpringEnergy),
      joules('ankleDampingWork', '足首の回転の減衰の仕事', leg.energy.ankleDampingWork),
      joules('jointDampingWork', '足首・膝の並進の減衰の仕事', leg.energy.jointDampingWork),
      joules('kneeDriveWork', '膝を動かす仕事（膝が自由なら 0）', leg.energy.kneeDriveWork),
    );
  }
  rows.push(warningsRow(warnings));
  return rows;
}
