// 有限時間の点接触（docs/05-physics-model.md §6.14、Phase 2a、ADR-0011）。
//
// 足の +z_b 面とボールの点接触を、線形のばね＋減衰（法線）と正則化した Coulomb 摩擦（接線）の力で時間積分する。
// - 時刻 0 が接触の開始（buildImpactSetup の衝突直前状態、δ = 0）。
// - 固定刻み Δt_c（P-33）の古典的 4 次ルンゲ＝クッタ法。各段で力を評価し、四元数は各ステップの後に正規化する。
// - 力積・法線の力の仕事・摩擦の仕事・重力の仕事は、状態と同じ RK4 で積分する（運動量の収支が丸め誤差の水準で閉じる）。
//   減衰の仕事は ∫(−F_n u_n) dt − ½kδ(t_c)²（厳密には ∫ c u_n² dt と等しい。終わりで被積分関数が不連続にならない、05 §6.14.7）。
// - 終わりは「δ ≤ 0 または F_n^raw ≤ 0」になった最初の時刻 t > 0。ステップの終わりで判定し、05 §7.7 と同じ二分法で求める。
// - 発散の判定（05 §6.14.5）：結果を返す前（成功・面の外・T_c 超過）に、状態が有限で、系のエネルギーが外から入れた仕事より
//   増えていないことを確かめる。満たさなければ contact-unstable（PR #34 のレビュー）。
// - 脚のモデル（05 §6.15、Phase 2b、ADR-0012）：params.leg があれば、下腿を足首（ペナルティの並進＋等方的な回転のばね）でつなぐ。
//   脚がなければ、2a の計算は変えない（VER-L13）。
// - 面接触（05 §6.16、Phase 3、ADR-0014）：solveAreaContact。法線の弾性の力を ΔP π a²（重なりの体積 V の勾配）に置き換え、
//   はみ出し・接触域の大きさを記録する。積分・終わり・摩擦は同じ。solveCompliantContact の計算は変えない（VER-P16）。
//   足の面は 'flat'（3a）と 'sphere'（3b、半径 R_f の球面の一部。衝突直前の状態は buildCurvedImpactSetup、05 §6.16.3）。
// - 実測にもとづく足の形（05 §6.17、ADR-0018）：surface 'foot'。重なりの体積 V の勾配を足の形から求め（foot-shape.ts）、V は状態と一緒に
//   積分する。衝突直前の状態は buildFootPartImpactSetup。
import { inertiaWorld, kineticEnergy, type MassProperties } from '../bodies/dynamics';
import type { BallParams, FootParams, RigidBodyState } from '../bodies/types';
import { isSymmetricPositiveDefinite, validateBall, validateFoot, validateFootDimensions } from '../bodies/validate';
import { inverse, mulVec, type Mat3 } from '../math/mat3';
import {
  conjugate, derivative as quatDerivative, fromAxisAngle, multiply as quatMultiply, norm as quatNorm, normalize as normalizeQuat,
  rotate, type Quat,
} from '../math/quat';
import { add, addScaled, cross, dot, length, scale, sub, UNIT_Y, UNIT_Z, ZERO, type Vec3 } from '../math/vec3';
import { fail, ok, type SimResult } from '../result';
import { footOverlap, overlapVolume, prepareFootShape, type FootShapeModel, type FootShapeParams } from './foot-shape';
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
  /** 脚のモデル（05 §6.15）。省略すると脚なし（2a）。有限質量の足とだけ組み合わせる */
  readonly leg?: LegParameters;
}

/** 面接触の足の面の形。'flat'（05 §6.16、3a）、'sphere'（3b、半径 R_f、P-45）、'foot'（実測にもとづく足の形、05 §6.17）。 */
export type FootSurface = 'flat' | 'sphere' | 'foot';

/** 面接触の係数（05 §6.16）。有限時間の接触と同じ係数に、足の面の形を加える。 */
export interface AreaContactParameters extends CompliantContactParameters {
  readonly surface: FootSurface;
  /** R_f m（P-45）。'sphere' のときに要求する。範囲は minimumFootSurfaceRadius（05 §10.3） */
  readonly footSurfaceRadius?: number;
  /** 足の形の寸法（P-46〜P-48）。'foot' のときに要求する */
  readonly footShape?: FootShapeParams;
  /** N_ψ：重なりの積分の分割数（P-51、05 §6.17.3）。'foot' のときに要求する。MIN_OVERLAP_AZIMUTHS〜MAX_OVERLAP_AZIMUTHS の偶数 */
  readonly overlapAzimuths?: number;
}

/** N_ψ（P-51）の範囲（05 §10.3、仮置き）。 */
export const MIN_OVERLAP_AZIMUTHS = 8;
export const MAX_OVERLAP_AZIMUTHS = 4096;

/**
 * R_f の下限（05 §10.3）：R_f > R かつ R_f ≥ (h_d² + L_z²)/(2L_z)（h_d は足の面の対角線の半分。球面が面の角で厚さ L_z より下がらない）。
 * 前者は厳密な不等号なので、受け付けるのは R_f > R かつ R_f ≥ 後者。
 */
export function footSurfaceRadiusLowerBounds(ballRadius: number, footDimensions: readonly [number, number, number]): { exclusive: number; inclusive: number } {
  const [lx, ly, lz] = footDimensions;
  const halfDiagonalSquared = (lx * lx + ly * ly) / 4;
  return { exclusive: ballRadius, inclusive: (halfDiagonalSquared + lz * lz) / (2 * lz) };
}

/** 下腿の物性（05 §6.15.2、P-34〜P-37）。 */
export interface ShankParams {
  /** m_S kg（P-34） */
  readonly mass: number;
  /** l_S m（膝 → 外果、P-35） */
  readonly length: number;
  /** λ_S：重心の位置（膝からの長さの比、P-36）。0 < λ_S < 1 */
  readonly centerOfMassFromKnee: number;
  /** 物体座標の慣性テンソル kg·m²（重心まわり。P-37 の回転半径の比から m_S l_S² diag(ρ²)） */
  readonly inertiaBody: Mat3;
}

/** 脚のモデルの係数（05 §6.15、P-34〜P-44）。 */
export interface LegParameters {
  readonly shank: ShankParams;
  /** 足首の点（足の物体座標）m（P-38） */
  readonly ankleInFoot: Vec3;
  /** θ_p：既定の姿勢の底屈の角度 rad（P-39） */
  readonly plantarflexion: number;
  /** k_θ N·m/rad（P-40） */
  readonly rotationalStiffness: number;
  /** c_θ N·m·s/rad（P-41） */
  readonly rotationalDamping: number;
  /** k_J N/m（P-42） */
  readonly jointStiffness: number;
  /** c_J N·s/m（P-43） */
  readonly jointDamping: number;
  /** ε_J m（P-44）。足首（と膝）の食い違いの警告の閾値 */
  readonly gapThreshold: number;
  /** 膝：自由（既定）か、膝の点を一定の速度で動かす（比較用） */
  readonly knee: 'free' | 'driven';
}

/** 接触の終わりの理由（05 §6.14.5）。 */
export type ContactEndReason = 'force-zero' | 'separation';

/** 有限時間の接触の警告（05 §6.14.6）。 */
export type ContactWarning = 'ground-push' | 'ankle-gap' | 'ankle-large-rotation' | 'contact-area-exceeds-face';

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
  /** 脚の列（脚なしでは null、05 §6.15.7） */
  readonly leg: LegHistory | null;
  /** 面接触の列（'compliant' では null、05 §6.16.7） */
  readonly area: AreaHistory | null;
}

/** 面接触の時間履歴（05 §6.16.7）。 */
export interface AreaHistory {
  /** a m（交わりの円の半径。接触面積は π a²）。'foot' では円にならないので null */
  readonly contactRadius: Float64Array | null;
  /** A m²：重なりの e に垂直な面への射影の面積（'flat'・'sphere' では π a²、05 §6.17.2） */
  readonly projectedArea: Float64Array;
  /** V m³：ボールの球と足の形の重なりの体積（'foot' では時間積分した値、05 §6.17.2） */
  readonly overlapVolume: Float64Array;
  /** 法線 e（足 → ボール）、3N */
  readonly normal: Float64Array;
}

/** 脚の時間履歴（05 §6.15.7）。 */
export interface LegHistory {
  /** 足首の力 F_J N（足に働く）、3N */
  readonly ankleForce: Float64Array;
  /** 足首のトルク τ_J N·m（足に働く）、3N */
  readonly ankleTorque: Float64Array;
  /** θ_e rad（下腿の物体座標）、3N */
  readonly ankleRotation: Float64Array;
  /** |g| m（足首の食い違い） */
  readonly jointGap: Float64Array;
  /** 膝の力 F_K N（下腿に働く）、3N。膝が自由なら 0 */
  readonly kneeForce: Float64Array;
  readonly shankPosition: Float64Array;
  readonly shankLinearVelocity: Float64Array;
  readonly shankOrientation: Float64Array;
  readonly shankAngularVelocity: Float64Array;
}

/** エネルギーの収支（05 §6.14.7）。J。 */
export interface ContactEnergyBalance {
  /** 有限質量の足：足とボール（脚があれば下腿も）の運動エネルギーの和。無限質量の足（ω_A = 0）：足とともに並進する系のボールの運動エネルギー */
  readonly kineticBefore: number;
  readonly kineticAfter: number;
  /** ∫ c u_n² dt。∫(−F_n u_n) dt − ½kδ(t_c)² として求める（05 §6.14.7）。非負 */
  readonly dampingWork: number;
  /** ∫ |F_t · u_t| dt。非負 */
  readonly frictionWork: number;
  /** ½ k δ(t_c)²（終わりにばねに残ったエネルギー。失われる）。面接触では ΔP V(h(t_c))（05 §6.16.7） */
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
  /** 脚の結果（脚なしでは null、05 §6.15.7） */
  readonly leg: LegContactResult | null;
  /** 面接触の結果（'compliant' では null、05 §6.16.7） */
  readonly area: AreaContactResult | null;
}

/** 面接触の結果（05 §6.16.7）。 */
export interface AreaContactResult {
  readonly surface: FootSurface;
  /** R_f m（'flat' では null） */
  readonly footSurfaceRadius: number | null;
  /** a の最大値 m とその時刻 s（サンプルの最大値）。'foot' では null */
  readonly maxContactRadius: number | null;
  readonly maxContactRadiusTime: number | null;
  /** A の最大値 m² とその時刻 s（サンプルの最大値） */
  readonly maxProjectedArea: number;
  readonly maxProjectedAreaTime: number;
  /** 接触域の足の面からのはみ出しの最大 m（サンプルの最大値、05 §6.16.6）。はみ出しがなければ 0。'foot' では足の形の中だけで数えるので null */
  readonly maxFaceOverhang: number | null;
  /** 'foot' だけ：終わりの V（時間積分）と、終わりの配置から直接求めた体積との差 m³（数値誤差の点検、05 §6.17.4）。それ以外は null */
  readonly volumeDrift: number | null;
}

/** 脚の結果（05 §6.15.7）。 */
export interface LegContactResult {
  readonly shankAfter: RigidBodyState;
  /** 足首（と膝）の食い違いの最大値 m（サンプルの最大値） */
  readonly maxJointGap: number;
  /** |θ_e| の最大値 rad（サンプルの最大値） */
  readonly maxAnkleRotation: number;
  /** 終わりの θ_e rad（下腿の物体座標。y_s 成分が底屈・背屈の向き） */
  readonly ankleRotationAfter: Vec3;
  /** エネルギーの収支の脚の項 J（05 §6.15.7）。運動エネルギーと重力の仕事は ContactEnergyBalance に下腿を含める */
  readonly energy: LegEnergyBalance;
}

export interface LegEnergyBalance {
  /** 終わりの足首の回転のばねのエネルギー ½k_θ|θ_e|² */
  readonly ankleSpringEnergy: number;
  /** 終わりの足首（と膝）の並進のばねのエネルギー ½k_J|g|² */
  readonly jointSpringEnergy: number;
  /** ∫ c_θ |ω_A − ω_S|² dt。非負 */
  readonly ankleDampingWork: number;
  /** ∫ c_J (|ġ|² + |ġ_K|²) dt。非負 */
  readonly jointDampingWork: number;
  /** 膝を動かす仕事 ∫ F_K · v_K dt（膝が自由なら 0） */
  readonly kneeDriveWork: number;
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
  /** 重力の仕事（有限質量の足：ボールと足（と下腿）、無限質量の足：足とともに並進する系のボール） */
  readonly gravityWork: number;
  /** V m³：重なりの体積の時間積分（'foot' だけで使う。それ以外は 0 のまま、05 §6.17.2） */
  readonly overlapVolume: number;
  /** 脚の状態（脚なしでは null） */
  readonly leg: LegState | null;
}

interface LegState {
  readonly shank: RigidBodyState;
  /** 接触の開始からの時刻 s（動かす膝の点の位置に使う） */
  readonly time: number;
  readonly ankleDampingWork: number;
  readonly jointDampingWork: number;
  readonly kneeDriveWork: number;
}

interface Derivative {
  readonly ball: BodyDerivative;
  readonly foot: BodyDerivative;
  readonly impulse: Vec3;
  readonly normalPower: number;
  readonly frictionPower: number;
  readonly gravityPower: number;
  /** V̇ = −A u_n（'foot' だけ。それ以外は 0） */
  readonly overlapRate: number;
  readonly leg: LegDerivative | null;
}

interface LegDerivative {
  readonly shank: BodyDerivative;
  readonly ankleDampingPower: number;
  readonly jointDampingPower: number;
  readonly kneeDrivePower: number;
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
  /** F_n^raw = k δ − c u_n（面接触では ΔP π a² − c u_n） */
  readonly rawNormalForce: number;
  /** a：交わりの円の半径 m（面接触だけ。'compliant' では 0） */
  readonly contactRadius: number;
  /** A m²（面接触だけ。'compliant' では 0） */
  readonly projectedArea: number;
  /** 作用点が足の表面にあるか（'foot' だけで判定する。それ以外は true） */
  readonly pointOnFoot: boolean;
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
  readonly leg: LegModel | null;
  /** 面接触（05 §6.16）。'compliant' では null */
  readonly area: AreaModel | null;
}

interface AreaModel {
  readonly surface: FootSurface;
  /** ΔP Pa（P-30） */
  readonly gaugePressure: number;
  /** R_f m（'flat' では null） */
  readonly footSurfaceRadius: number | null;
  /** 足の形と N_ψ（'foot' 以外では null） */
  readonly foot: { readonly shape: FootShapeModel; readonly azimuths: number } | null;
}

interface LegModel {
  readonly params: LegParameters;
  readonly shankInverseInertiaBody: Mat3;
  /** 下腿の物体座標の足首の点・膝の点 */
  readonly ankleInShank: Vec3;
  readonly kneeInShank: Vec3;
  /** 既定の相対姿勢 q_rel,0 = q_y(θ_p) の共役 */
  readonly restRelativeInverse: Quat;
  /** 動かす膝の点の時刻 0 の位置と速度（膝が自由なら null） */
  readonly drivenKnee: { readonly start: Vec3; readonly velocity: Vec3 } | null;
}

/** 足首・膝の力（05 §6.15.4）。 */
interface LegEvaluation {
  /** 足の側・下腿の側の足首の点 */
  readonly ankleOnFoot: Vec3;
  readonly ankleOnShank: Vec3;
  readonly gap: number;
  /** 足に働く F_J（下腿には −F_J） */
  readonly ankleForce: Vec3;
  /** 足に働く τ_J（下腿には −τ_J） */
  readonly ankleTorque: Vec3;
  /** θ_e（下腿の物体座標） */
  readonly rotation: Vec3;
  /** 下腿の膝の点と、下腿に働く F_K（膝が自由なら 0） */
  readonly kneeOnShank: Vec3;
  readonly kneeForce: Vec3;
  readonly kneeGap: number;
  readonly ankleDampingPower: number;
  readonly jointDampingPower: number;
  readonly kneeDrivePower: number;
  readonly ankleSpringEnergy: number;
  readonly jointSpringEnergy: number;
}

/** 球面の足の幾何（05 §6.16.2）。桁落ちしない形の a²・x_0 と、重なりの体積に使う d。 */
interface SphereGeometry {
  readonly normal: Vec3;
  readonly approach: number;
  readonly radiusSquared: number;
  /** ボールの中心から交わりの円までの距離 x_0 */
  readonly offset: number;
  readonly distance: number;
}

function sphereGeometry(model: Model, rf: number, ball: RigidBodyState, foot: RigidBodyState, q: Quat): SphereGeometry {
  const r = model.ball.radius;
  const center = add(foot.position, rotate(q, [0, 0, model.foot.shape.dimensions[2] / 2 - rf]));
  const toBall = sub(ball.position, center);
  const distance = length(toBall);
  const normal = scale(toBall, 1 / distance);
  const h = r + rf - distance;
  const radiusSquared = (h * (2 * r - h) * (2 * rf - h) * (2 * r + 2 * rf - h)) / (4 * distance * distance);
  const offset = ((r - h) * (r + 2 * rf - h) + r * r) / (2 * distance);
  return { normal, approach: h, radiusSquared, offset, distance };
}

function evaluateContact(model: Model, ball: RigidBodyState, foot: RigidBodyState): ContactEvaluation {
  const q = normalizeQuat(foot.orientation);
  const faceCenter = add(foot.position, rotate(q, [0, 0, model.foot.shape.dimensions[2] / 2]));
  let normal: Vec3;
  let approach: number;
  let point: Vec3;
  let sphereRadiusSquared: number | null = null;
  let overlapArea: number | null = null;
  let pointOnFoot = true;
  const rf = model.area?.footSurfaceRadius ?? null;
  const measured = model.area?.foot ?? null;
  if (measured !== null) {
    // 'foot'：法線 e と射影の面積 A は重なりの体積の勾配、作用点は −e の向きに初めて足の表面に当たる点（05 §6.17.2）
    const o = footOverlap(measured.shape, rotate(conjugate(q), sub(ball.position, foot.position)), model.ball.radius, measured.azimuths);
    normal = rotate(q, o.normal);
    approach = o.approach;
    overlapArea = o.projectedArea;
    pointOnFoot = o.pointDistance !== null;
    point = addScaled(ball.position, normal, -(o.pointDistance ?? model.ball.radius - approach));
  } else if (rf === null) {
    normal = rotate(q, UNIT_Z);
    const s = dot(sub(ball.position, faceCenter), normal);
    approach = model.ball.radius - s;
    point = addScaled(ball.position, normal, -s);
  } else {
    // 'sphere'：法線 e は曲率の中心 → ボールの中心、作用点は交わりの円の中心 p = x_B − x_0 e（05 §6.16.2）
    const g = sphereGeometry(model, rf, ball, foot, q);
    normal = g.normal;
    approach = g.approach;
    point = addScaled(ball.position, normal, -g.offset);
    sphereRadiusSquared = g.radiusSquared;
  }
  const ballArm = sub(point, ball.position);
  const footArm = sub(point, foot.position);
  const u = sub(pointVelocity(ball, ballArm), pointVelocity(foot, footArm));
  const un = dot(u, normal);
  const ut = addScaled(u, normal, -un);
  // 接触の間は δ の符号によらず F_n = max(k δ − c u_n, 0)。δ は終わりの判定だけに使う（05 §6.14.3、時刻 0 の δ = 0 でも減衰の力が働く）。
  // 面接触（'flat'）：a² = h(2R − h)、弾性の力 ΔP π a²（05 §6.16.2・§6.16.4）。h の符号によらず同じ多項式を使う（δ と同じ扱い）。
  let rawNormalForce: number;
  let contactRadius = 0;
  let projectedArea = 0;
  if (model.area === null) {
    rawNormalForce = model.stiffness * approach - model.damping * un;
  } else if (overlapArea !== null) {
    projectedArea = overlapArea;
    rawNormalForce = model.area.gaugePressure * overlapArea - model.damping * un;
  } else {
    const radiusSquared = sphereRadiusSquared ?? approach * (2 * model.ball.radius - approach);
    contactRadius = Math.sqrt(Math.max(radiusSquared, 0));
    projectedArea = Math.PI * contactRadius * contactRadius;
    rawNormalForce = model.area.gaugePressure * Math.PI * radiusSquared - model.damping * un;
  }
  const normalForce = Math.max(rawNormalForce, 0);
  const tangentialForce = scale(ut, -model.friction * normalForce / Math.max(length(ut), model.regularizationSpeed));
  const force = addScaled(tangentialForce, normal, normalForce);
  return {
    normal, faceCenter, approach, point, ballArm, footArm, relativeNormalSpeed: un, relativeTangentialVelocity: ut,
    rawNormalForce, contactRadius, projectedArea, pointOnFoot, normalForce, tangentialForce, force,
  };
}

/** ばねに蓄えたエネルギー。'compliant' は ½k max(δ, 0)²、面接触は ΔP V（05 §6.16.2・§6.17.4）。 */
function springEnergy(model: Model, state: State, c: ContactEvaluation): number {
  if (model.area === null) {
    const approach = Math.max(c.approach, 0);
    return 0.5 * model.stiffness * approach * approach;
  }
  return model.area.gaugePressure * contactOverlapVolume(model, model.area, state, c);
}

/** 重なりの体積 V。'flat' は π h²(R − h/3)（h = max(h, 0)、05 §6.16.2）、'foot' は時間積分した値（05 §6.17.2）。 */
function contactOverlapVolume(model: Model, area: AreaModel, state: State, c: ContactEvaluation): number {
  if (area.foot !== null) return state.overlapVolume;
  const r = model.ball.radius;
  const h = Math.max(c.approach, 0);
  const rf = area.footSurfaceRadius;
  if (rf === null) return Math.PI * h * h * (r - h / 3);
  // 'sphere'：V = π h² (12 R R_f − 4(R + R_f) h + h²) / (12 d)、d = R + R_f − h（05 §6.16.2）
  const d = r + rf - h;
  return Math.PI * h * h * (12 * r * rf - 4 * (r + rf) * h + h * h) / (12 * d);
}

/**
 * 面接触の適用の範囲（05 §6.16.2）：h ≥ R なら範囲外（contact-unstable）。'compliant' では判定しない。
 * 判定する時刻：時刻 0、各ステップの終わりの候補（終わりを含むステップの候補も、二分法の前に）、終わりの時刻。RK の段では判定しない。
 * h が有限でなければ（発散）、ここで contact-unstable になる。
 */
function tooDeep(model: Model, c: ContactEvaluation): boolean {
  if (model.area === null) return false;
  if (!(c.approach < model.ball.radius)) return true;
  // 'foot'：足が丸ごとボールの球の中に入ると、球面と交わらず A = 0 になる（05 §6.17.2 の適用の範囲外）
  return model.area.foot !== null && c.approach > 0 && !(c.projectedArea > 0);
}

/** 接触域の足の面からのはみ出し m（05 §6.16.6）。max(|p_x| + a − L_x/2, |p_y| + a − L_y/2)。負ならはみ出していない。 */
function faceOverhang(model: Model, foot: RigidBodyState, c: ContactEvaluation): number {
  const local = rotate(conjugate(normalizeQuat(foot.orientation)), sub(c.point, c.faceCenter));
  const [lx, ly] = model.foot.shape.dimensions;
  return Math.max(Math.abs(local[0]) + c.contactRadius - lx / 2, Math.abs(local[1]) + c.contactRadius - ly / 2);
}

/** 物体座標の Euler の式から、ワールド座標の角加速度を求める（05 §6.14.4）。 */
function footAngularAcceleration(model: Model, orientation: Quat, angularVelocity: Vec3, torqueWorld: Vec3): Vec3 {
  return angularAcceleration(model.foot.inertiaBody, model.footInverseInertiaBody, orientation, angularVelocity, torqueWorld);
}

function angularAcceleration(inertiaBody: Mat3, inverseInertiaBody: Mat3, orientation: Quat, angularVelocity: Vec3, torqueWorld: Vec3): Vec3 {
  const q = normalizeQuat(orientation);
  const qInv = conjugate(q);
  const wBody = rotate(qInv, angularVelocity);
  const tauBody = rotate(qInv, torqueWorld);
  const gyroscopic = cross(wBody, mulVec(inertiaBody, wBody));
  const alphaBody = mulVec(inverseInertiaBody, sub(tauBody, gyroscopic));
  // d(R ω_b)/dt = R ω̇_b + Ṙ ω_b = R ω̇_b + ω × (R ω_b) = R ω̇_b（ω × ω = 0）
  return rotate(q, alphaBody);
}

/** 単位四元数の回転ベクトル（w ≥ 0 にそろえ、|θ| ≤ π）。 */
function rotationVector(q: Quat): Vec3 {
  const sign = q[3] < 0 ? -1 : 1;
  const v: Vec3 = [sign * q[0], sign * q[1], sign * q[2]];
  const w = sign * q[3];
  const sinHalf = length(v);
  if (sinHalf === 0) return ZERO;
  return scale(v, (2 * Math.atan2(sinHalf, w)) / sinHalf);
}

/** 足首・膝の力（05 §6.15.4）。 */
function evaluateLeg(leg: LegModel, foot: RigidBodyState, legState: LegState): LegEvaluation {
  const p = leg.params;
  const shank = legState.shank;
  const qA = normalizeQuat(foot.orientation);
  const qS = normalizeQuat(shank.orientation);
  const ankleOnFoot = add(foot.position, rotate(qA, p.ankleInFoot));
  const ankleOnShank = add(shank.position, rotate(qS, leg.ankleInShank));
  const gap = sub(ankleOnFoot, ankleOnShank);
  const gapRate = sub(pointVelocity(foot, sub(ankleOnFoot, foot.position)), pointVelocity(shank, sub(ankleOnShank, shank.position)));
  const ankleForce = add(scale(gap, -p.jointStiffness), scale(gapRate, -p.jointDamping));
  // θ_e：q_e = q_rel q_rel,0⁻¹、q_rel = q_S⁻¹ q_A（下腿の物体座標）。トルクは ½k_θ|θ_e|² の勾配（05 §6.15.4）
  const rotation = rotationVector(quatMultiply(quatMultiply(conjugate(qS), qA), leg.restRelativeInverse));
  const relativeAngularVelocity = sub(foot.angularVelocity, shank.angularVelocity);
  const ankleTorque = add(scale(rotate(qS, rotation), -p.rotationalStiffness), scale(relativeAngularVelocity, -p.rotationalDamping));
  const kneeOnShank = add(shank.position, rotate(qS, leg.kneeInShank));
  let kneeForce: Vec3 = ZERO;
  let kneeGapLength = 0;
  let kneeDampingPower = 0;
  let kneeDrivePower = 0;
  let kneeSpring = 0;
  if (leg.drivenKnee !== null) {
    const kneeGap = sub(kneeOnShank, addScaled(leg.drivenKnee.start, leg.drivenKnee.velocity, legState.time));
    const kneeGapRate = sub(pointVelocity(shank, sub(kneeOnShank, shank.position)), leg.drivenKnee.velocity);
    kneeForce = add(scale(kneeGap, -p.jointStiffness), scale(kneeGapRate, -p.jointDamping));
    kneeGapLength = length(kneeGap);
    kneeDampingPower = p.jointDamping * dot(kneeGapRate, kneeGapRate);
    // 膝の点がばねを介して系に入れる仕事率 F_K · v_K（05 §6.15.7）
    kneeDrivePower = dot(kneeForce, leg.drivenKnee.velocity);
    kneeSpring = 0.5 * p.jointStiffness * kneeGapLength * kneeGapLength;
  }
  const gapLength = length(gap);
  return {
    ankleOnFoot, ankleOnShank, gap: gapLength, ankleForce, ankleTorque, rotation, kneeOnShank, kneeForce, kneeGap: kneeGapLength,
    ankleDampingPower: p.rotationalDamping * dot(relativeAngularVelocity, relativeAngularVelocity),
    jointDampingPower: p.jointDamping * dot(gapRate, gapRate) + kneeDampingPower,
    kneeDrivePower,
    ankleSpringEnergy: 0.5 * p.rotationalStiffness * dot(rotation, rotation),
    jointSpringEnergy: 0.5 * p.jointStiffness * gapLength * gapLength + kneeSpring,
  };
}

function derivative(model: Model, state: State): Derivative {
  const { ball, foot } = state;
  const c = evaluateContact(model, ball, foot);
  const overlapRate = (model.area?.foot ?? null) === null ? 0 : -c.projectedArea * c.relativeNormalSpeed;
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
  } else if (model.leg === null || state.leg === null) {
    const footForce = scale(c.force, -1);
    footDerivative = {
      position: foot.linearVelocity,
      linearVelocity: addScaled(model.gravity, footForce, 1 / model.foot.mass),
      orientation: quatDerivative(foot.orientation, foot.angularVelocity),
      angularVelocity: footAngularAcceleration(model, foot.orientation, foot.angularVelocity, cross(c.footArm, footForce)),
    };
    gravityPower = dot(model.gravity, add(scale(ball.linearVelocity, model.ball.mass), scale(foot.linearVelocity, model.foot.mass)));
  } else {
    // 脚あり（05 §6.15.5）：足に −F（作用点 p）、F_J（作用点 a_A）、τ_J。下腿に −F_J（a_S）、−τ_J、F_K（膝の点）
    const leg = model.leg;
    const shank = state.leg.shank;
    const l = evaluateLeg(leg, foot, state.leg);
    const footForce = scale(c.force, -1);
    const footTorque = add(add(cross(c.footArm, footForce), cross(sub(l.ankleOnFoot, foot.position), l.ankleForce)), l.ankleTorque);
    footDerivative = {
      position: foot.linearVelocity,
      linearVelocity: addScaled(model.gravity, add(footForce, l.ankleForce), 1 / model.foot.mass),
      orientation: quatDerivative(foot.orientation, foot.angularVelocity),
      angularVelocity: footAngularAcceleration(model, foot.orientation, foot.angularVelocity, footTorque),
    };
    const shankForce = sub(l.kneeForce, l.ankleForce);
    const shankTorque = add(
      sub(cross(sub(l.ankleOnShank, shank.position), scale(l.ankleForce, -1)), l.ankleTorque),
      cross(sub(l.kneeOnShank, shank.position), l.kneeForce),
    );
    const shankMass = leg.params.shank.mass;
    const legDerivative: LegDerivative = {
      shank: {
        position: shank.linearVelocity,
        linearVelocity: addScaled(model.gravity, shankForce, 1 / shankMass),
        orientation: quatDerivative(shank.orientation, shank.angularVelocity),
        angularVelocity: angularAcceleration(leg.params.shank.inertiaBody, leg.shankInverseInertiaBody, shank.orientation, shank.angularVelocity, shankTorque),
      },
      ankleDampingPower: l.ankleDampingPower,
      jointDampingPower: l.jointDampingPower,
      kneeDrivePower: l.kneeDrivePower,
    };
    gravityPower = dot(model.gravity, add(
      add(scale(ball.linearVelocity, model.ball.mass), scale(foot.linearVelocity, model.foot.mass)),
      scale(shank.linearVelocity, shankMass),
    ));
    return {
      ball: ballDerivative, foot: footDerivative, impulse: c.force,
      normalPower: -c.normalForce * c.relativeNormalSpeed, frictionPower: -dot(c.tangentialForce, c.relativeTangentialVelocity),
      gravityPower, overlapRate, leg: legDerivative,
    };
  }
  return {
    ball: ballDerivative,
    foot: footDerivative,
    impulse: c.force,
    normalPower: -c.normalForce * c.relativeNormalSpeed,
    frictionPower: -dot(c.tangentialForce, c.relativeTangentialVelocity),
    gravityPower,
    overlapRate,
    leg: null,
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
    overlapVolume: s.overlapVolume + d.overlapRate * h,
    leg: s.leg === null || d.leg === null ? s.leg : {
      shank: advanceBody(s.leg.shank, d.leg.shank, h),
      time: s.leg.time + h,
      ankleDampingWork: s.leg.ankleDampingWork + d.leg.ankleDampingPower * h,
      jointDampingWork: s.leg.jointDampingWork + d.leg.jointDampingPower * h,
      kneeDriveWork: s.leg.kneeDriveWork + d.leg.kneeDrivePower * h,
    },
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
    overlapRate: w(k1.overlapRate, k2.overlapRate, k3.overlapRate, k4.overlapRate),
    leg: k1.leg === null || k2.leg === null || k3.leg === null || k4.leg === null ? null : {
      shank: combineBody(k1.leg.shank, k2.leg.shank, k3.leg.shank, k4.leg.shank),
      ankleDampingPower: w(k1.leg.ankleDampingPower, k2.leg.ankleDampingPower, k3.leg.ankleDampingPower, k4.leg.ankleDampingPower),
      jointDampingPower: w(k1.leg.jointDampingPower, k2.leg.jointDampingPower, k3.leg.jointDampingPower, k4.leg.jointDampingPower),
      kneeDrivePower: w(k1.leg.kneeDrivePower, k2.leg.kneeDrivePower, k3.leg.kneeDrivePower, k4.leg.kneeDrivePower),
    },
  };
  const next = advance(s, slope, h);
  return {
    ...next,
    ball: { ...next.ball, orientation: normalizeQuat(next.ball.orientation) },
    foot: { ...next.foot, orientation: normalizeQuat(next.foot.orientation) },
    leg: next.leg === null ? null : { ...next.leg, shank: { ...next.leg.shank, orientation: normalizeQuat(next.leg.shank.orientation) } },
  };
}

/** 終わりの条件（05 §6.14.5）：δ ≤ 0 または F_n^raw ≤ 0。 */
function hasEnded(c: ContactEvaluation): boolean {
  return !(c.approach > 0) || !(c.rawNormalForce > 0);
}

/** 作用点が足の接触面（+z_b 面）の中にあるか（05 §6.14.6）。 */
function onFace(model: Model, foot: RigidBodyState, c: ContactEvaluation): boolean {
  if (model.area !== null && model.area.foot !== null) return c.pointOnFoot; // 05 §6.17.2
  const local = rotate(conjugate(normalizeQuat(foot.orientation)), sub(c.point, c.faceCenter));
  const [lx, ly] = model.foot.shape.dimensions;
  return Math.abs(local[0]) <= lx / 2 && Math.abs(local[1]) <= ly / 2;
}

/** 接触のステップ数 T_c / Δt_c の上限（05 §10.3、仮置き）。パイプラインの範囲（pipeline/ranges.ts）もこの値を使う */
export const MAX_CONTACT_STEPS = 1e7;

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
  // 段階の API でも、パイプラインと同じステップ数の上限を確かめる（履歴の確保で桁あふれしない。05 §10.3、PR #34 のレビュー）
  const steps = params.maxTime / params.timeStep;
  if (!(steps <= MAX_CONTACT_STEPS)) return fail('invalid-setting', `contact step count T_c / Δt_c is out of range (${steps})`);
  if (params.leg !== undefined) return validateLeg(params.leg);
  return ok(undefined);
}

function validateLeg(leg: LegParameters): SimResult<void> {
  const { shank } = leg;
  const checks: Array<[string, number, (x: number) => boolean]> = [
    ['shank mass m_S (P-34)', shank.mass, (x) => x > 0],
    ['shank length l_S (P-35)', shank.length, (x) => x > 0],
    ['shank center of mass λ_S (P-36)', shank.centerOfMassFromKnee, (x) => x > 0 && x < 1],
    ['plantarflexion θ_p (P-39)', leg.plantarflexion, () => true],
    ['ankle rotational stiffness k_θ (P-40)', leg.rotationalStiffness, (x) => x >= 0],
    ['ankle rotational damping c_θ (P-41)', leg.rotationalDamping, (x) => x >= 0],
    ['joint stiffness k_J (P-42)', leg.jointStiffness, (x) => x >= 0],
    ['joint damping c_J (P-43)', leg.jointDamping, (x) => x >= 0],
    ['joint gap threshold ε_J (P-44)', leg.gapThreshold, (x) => x > 0],
    ...leg.ankleInFoot.map((x, i): [string, number, (x: number) => boolean] => [`ankle position (P-38)[${i}]`, x, () => true]),
  ];
  for (const [name, value, accept] of checks) {
    if (!(Number.isFinite(value) && accept(value))) return fail('invalid-parameter', `${name} is out of range (${value})`);
  }
  if (!isSymmetricPositiveDefinite(shank.inertiaBody)) return fail('invalid-parameter', 'shank inertia must be a finite symmetric positive-definite matrix');
  return ok(undefined);
}

class HistoryBuilder {
  private readonly columns: Record<keyof ContactHistory, number[]> = {
    time: [], normalForce: [], tangentialForce: [], approach: [], contactPoint: [],
    ballPosition: [], ballLinearVelocity: [], ballOrientation: [], ballAngularVelocity: [],
    footPosition: [], footLinearVelocity: [], footOrientation: [], footAngularVelocity: [], leg: [], area: [],
  };
  private readonly areaColumns: Record<keyof AreaHistory, number[]> = { contactRadius: [], projectedArea: [], overlapVolume: [], normal: [] };
  private readonly legColumns: Record<keyof LegHistory, number[]> = {
    ankleForce: [], ankleTorque: [], ankleRotation: [], jointGap: [], kneeForce: [],
    shankPosition: [], shankLinearVelocity: [], shankOrientation: [], shankAngularVelocity: [],
  };

  // Node の型の除去（scripts/）で動くよう、パラメータプロパティを使わない
  private readonly withLeg: boolean;
  private readonly area: AreaModel | null;

  constructor(withLeg: boolean, area: AreaModel | null) {
    this.withLeg = withLeg;
    this.area = area;
  }

  pushLeg(s: LegState, l: LegEvaluation): void {
    const col = this.legColumns;
    col.ankleForce.push(...l.ankleForce);
    col.ankleTorque.push(...l.ankleTorque);
    col.ankleRotation.push(...l.rotation);
    col.jointGap.push(l.gap);
    col.kneeForce.push(...l.kneeForce);
    col.shankPosition.push(...s.shank.position);
    col.shankLinearVelocity.push(...s.shank.linearVelocity);
    col.shankOrientation.push(...s.shank.orientation);
    col.shankAngularVelocity.push(...s.shank.angularVelocity);
  }

  push(time: number, s: State, c: ContactEvaluation, overlap: number): void {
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
    if (this.area !== null) {
      this.areaColumns.contactRadius.push(c.contactRadius);
      this.areaColumns.projectedArea.push(c.projectedArea);
      this.areaColumns.overlapVolume.push(overlap);
      this.areaColumns.normal.push(...c.normal);
    }
  }

  build(): ContactHistory {
    const entries = Object.entries(this.columns).filter(([key]) => key !== 'leg' && key !== 'area').map(([key, values]) => [key, Float64Array.from(values)]);
    const leg = this.withLeg
      ? Object.fromEntries(Object.entries(this.legColumns).map(([key, values]) => [key, Float64Array.from(values)])) as unknown as LegHistory
      : null;
    const area = this.area === null
      ? null
      : {
        ...Object.fromEntries(Object.entries(this.areaColumns).map(([key, values]) => [key, Float64Array.from(values)])),
        ...(this.area.foot === null ? {} : { contactRadius: null }),
      } as unknown as AreaHistory;
    return { ...Object.fromEntries(entries), leg, area } as unknown as ContactHistory;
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
  const shankEnergy = model.leg === null || s.leg === null
    ? 0
    : kineticEnergy(
      { mass: model.leg.params.shank.mass, inertiaWorld: inertiaWorld(model.leg.params.shank.inertiaBody, normalizeQuat(s.leg.shank.orientation)) },
      s.leg.shank,
    );
  return kineticEnergy(ballProps, s.ball) + kineticEnergy(footProps, s.foot) + shankEnergy;
}

/** 下腿の初期状態（05 §6.15.3）：既定の姿勢で、足と一緒に剛体として動く。 */
function initialLeg(leg: LegParameters, foot: RigidBodyState): { model: LegModel; state: LegState } {
  const qA = normalizeQuat(foot.orientation);
  const qS = normalizeQuat(quatMultiply(qA, fromAxisAngle(UNIT_Y, -leg.plantarflexion)));
  const { length: l, centerOfMassFromKnee: lambda } = leg.shank;
  const ankleInShank: Vec3 = [0, 0, -(1 - lambda) * l];
  const kneeInShank: Vec3 = [0, 0, lambda * l];
  const ankle = add(foot.position, rotate(qA, leg.ankleInFoot));
  const position = sub(ankle, rotate(qS, ankleInShank));
  const angularVelocity = foot.angularVelocity;
  const linearVelocity = add(foot.linearVelocity, cross(foot.angularVelocity, sub(position, foot.position)));
  const shank: RigidBodyState = { position, orientation: qS, linearVelocity, angularVelocity };
  let drivenKnee: LegModel['drivenKnee'] = null;
  if (leg.knee === 'driven') {
    const start = add(position, rotate(qS, kneeInShank));
    drivenKnee = { start, velocity: add(linearVelocity, cross(angularVelocity, sub(start, position))) };
  }
  return {
    model: {
      params: leg, shankInverseInertiaBody: inverse(leg.shank.inertiaBody), ankleInShank, kneeInShank,
      restRelativeInverse: conjugate(fromAxisAngle(UNIT_Y, leg.plantarflexion)), drivenKnee,
    },
    state: { shank, time: 0, ankleDampingWork: 0, jointDampingWork: 0, kneeDriveWork: 0 },
  };
}

/**
 * 発散の判定のエネルギーの許容幅（始めの運動エネルギーに対する比、05 §6.14.5）。**仮置き**（2026-12-05、PR #34 のレビュー）。
 * 安定な計算の超過は 10⁻¹⁰ 程度（減衰なしで Δt_c = 10⁻⁶〜10⁻⁴ s）、発散は 10³ 程度。明らかな発散だけを捕まえる。
 */
const ENERGY_GROWTH_TOLERANCE = 1e-6;

function isFiniteVec(v: readonly number[]): boolean {
  return v.every(Number.isFinite);
}

function isFiniteBody(b: RigidBodyState): boolean {
  return isFiniteVec(b.position) && isFiniteVec(b.orientation) && isFiniteVec(b.linearVelocity) && isFiniteVec(b.angularVelocity);
}

/**
 * 発散の判定（05 §6.14.5）。状態が有限でないか、
 * （運動エネルギー ＋ ばねのエネルギー）−（始めの運動エネルギー ＋ 重力の仕事 ＋ 膝を動かす仕事）が許容幅を超えたら contact-unstable。
 * エネルギーの収支を出せない場合（無限質量の足で ω_A ≠ 0）は、有限かどうかだけを確かめる。
 */
function checkStable(model: Model, s: State, c: ContactEvaluation, kineticBefore: number | null, time: number): SimResult<never> | null {
  const finite = isFiniteBody(s.ball) && isFiniteBody(s.foot) && isFiniteVec(s.impulse)
    && [s.normalWork, s.frictionWork, s.gravityWork, s.overlapVolume].every(Number.isFinite)
    && (s.leg === null || (isFiniteBody(s.leg.shank) && Number.isFinite(s.leg.kneeDriveWork)));
  if (!finite) return fail('contact-unstable', 'the contact integration produced a non-finite state', { time });
  if (kineticBefore === null) return null;
  const kinetic = kineticForBalance(model, s);
  if (kinetic === null) return null;
  let stored = springEnergy(model, s, c);
  let supplied = s.gravityWork;
  if (model.leg !== null && s.leg !== null) {
    const l = evaluateLeg(model.leg, s.foot, s.leg);
    stored += l.ankleSpringEnergy + l.jointSpringEnergy;
    supplied += s.leg.kneeDriveWork;
  }
  const energyIncrease = kinetic + stored - kineticBefore - supplied;
  if (!(energyIncrease <= ENERGY_GROWTH_TOLERANCE * kineticBefore)) {
    return fail('contact-unstable', `the contact energy grew by ${energyIncrease} J (the integration diverged; reduce the contact time step)`, {
      time, kineticBefore, energyIncrease,
    });
  }
  return null;
}

function scaleInertia(ball: BallParams): Mat3 {
  const i = ball.inertiaCoefficient * ball.mass * ball.radius * ball.radius;
  return [i, 0, 0, 0, i, 0, 0, 0, i];
}

/**
 * 衝突直前の状態から、有限時間の点接触を時間積分する（05 §6.14）。
 * 想定内の失敗（係数・設定の範囲外、離れる向きの入力、作用点が面の外、T_c までに終わらない、計算の発散）は SimResult のエラーで返す。
 */
export function solveCompliantContact(setup: ImpactSetup, params: CompliantContactParameters, footModel: FootModel): SimResult<ContactResult> {
  return integrateContact(setup, params, footModel, null);
}

/**
 * 衝突直前の状態から、面接触を時間積分する（05 §6.16）。'flat'（3a）は buildImpactSetup、'sphere'（3b）は buildCurvedImpactSetup、
 * 'foot'（05 §6.17）は buildFootPartImpactSetup の状態を使う。
 * 'sphere' では R_f（P-45）の範囲を確かめ、範囲外なら invalid-parameter。
 * 失敗は solveCompliantContact と同じ。加えて、押し込みが h ≥ R になったら contact-unstable（05 §6.16.2）。
 */
export function solveAreaContact(setup: ImpactSetup, params: AreaContactParameters, footModel: FootModel): SimResult<ContactResult> {
  if (params.surface === 'flat') {
    return integrateContact(setup, params, footModel, { surface: 'flat', gaugePressure: params.gaugePressure, footSurfaceRadius: null, foot: null });
  }
  if (params.surface === 'foot') {
    if (params.footShape === undefined) return fail('invalid-parameter', `the foot surface 'foot' requires the foot shape (P-46〜P-48)`);
    const azimuths = params.overlapAzimuths ?? Number.NaN;
    if (!(Number.isInteger(azimuths) && azimuths % 2 === 0 && azimuths >= MIN_OVERLAP_AZIMUTHS && azimuths <= MAX_OVERLAP_AZIMUTHS)) {
      return fail('invalid-parameter', `overlap azimuth count N_ψ (P-51) must be an even integer in [${MIN_OVERLAP_AZIMUTHS}, ${MAX_OVERLAP_AZIMUTHS}] (${azimuths})`);
    }
    const shape = prepareFootShape(params.footShape);
    if (!shape.ok) return shape;
    return integrateContact(setup, params, footModel, {
      surface: 'foot', gaugePressure: params.gaugePressure, footSurfaceRadius: null, foot: { shape: shape.value, azimuths },
    });
  }
  if (params.surface !== 'sphere') return fail('invalid-setting', `unknown foot surface '${String(params.surface)}'`);
  const rf = params.footSurfaceRadius ?? Number.NaN;
  const dims = params.foot.shape.dimensions;
  const bounds = footSurfaceRadiusLowerBounds(params.ball.radius, dims);
  if (!(Number.isFinite(rf) && rf > bounds.exclusive && rf >= bounds.inclusive)) {
    return fail('invalid-parameter', `foot surface radius R_f (P-45) is out of range (${rf}; needs R_f > ${bounds.exclusive} and R_f ≥ ${bounds.inclusive}, 05 §10.3)`);
  }
  return integrateContact(setup, params, footModel, { surface: 'sphere', gaugePressure: params.gaugePressure, footSurfaceRadius: rf, foot: null });
}

function integrateContact(setup: ImpactSetup, params: CompliantContactParameters, footModel: FootModel, area: AreaModel | null): SimResult<ContactResult> {
  const valid = validate(params);
  if (!valid.ok) return valid;
  const kinematic = footModel === 'kinematic-wall';
  if (kinematic && params.leg !== undefined) return fail('invalid-setting', 'the leg model requires the finite-mass foot (05 §6.15.1)');
  // 無限質量の足では質量・慣性を使わないが、寸法は接触点と面の判定に使う（PR #34 のレビュー）
  const foot = kinematic ? validateFootDimensions(params.foot) : validateFoot(params.foot);
  if (!foot.ok) return foot;
  if (!isFiniteSetup(setup)) return fail('invalid-input', 'the impact setup contains a non-finite value');
  // ボール・足の姿勢は回転を表す必要がある（零四元数は正規化できない。solveImpact と同じ。PR #34 のレビュー）
  for (const [name, body] of [['ball', setup.ball], ['foot', setup.foot]] as const) {
    const orientationNorm = quatNorm(body.orientation);
    if (!(Number.isFinite(orientationNorm) && orientationNorm > 0)) {
      return fail('invalid-input', `${name} orientation must be a finite non-zero quaternion (norm ${orientationNorm})`);
    }
  }

  const baseModel: Model = {
    ball: params.ball,
    foot: params.foot,
    kinematic,
    stiffness: 2 * Math.PI * params.ball.radius * params.gaugePressure,
    damping: params.damping,
    friction: params.friction,
    regularizationSpeed: params.regularizationSpeed,
    gravity: [0, -params.gravity, 0],
    footInverseInertiaBody: kinematic ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : inverse(params.foot.inertiaBody),
    leg: null,
    area,
  };
  const startFoot: RigidBodyState = { ...setup.foot, orientation: normalizeQuat(setup.foot.orientation) };
  const leg = params.leg === undefined ? null : initialLeg(params.leg, startFoot);
  const model: Model = { ...baseModel, leg: leg === null ? null : leg.model };

  let state: State = {
    ball: setup.ball, foot: startFoot,
    impulse: ZERO, normalWork: 0, frictionWork: 0, gravityWork: 0, overlapVolume: 0, leg: leg === null ? null : leg.state,
  };
  const initial = evaluateContact(model, state.ball, state.foot);
  const approachSpeed = -initial.relativeNormalSpeed;
  if (!(approachSpeed > 0)) {
    return fail('separating-input', `the contact point is not approaching (u_n = ${initial.relativeNormalSpeed})`);
  }
  if (tooDeep(model, initial)) return fail('contact-unstable', `the approach is out of range at t = 0 (h = ${initial.approach} m, 05 §6.16.2)`, { time: 0 });
  if (!onFace(model, state.foot, initial)) return fail('contact-off-face', 'the contact point is outside the foot contact face at t = 0', { time: 0 });

  const kineticBefore = kineticForBalance(model, state);
  const history = new HistoryBuilder(model.leg !== null, model.area);
  const record = (t: number, s: State, c: ContactEvaluation): void => {
    history.push(t, s, c, model.area === null ? 0 : contactOverlapVolume(model, model.area, s, c));
  };
  record(0, state, initial);
  // 面接触の集計（05 §6.16.6・§6.16.7）。はみ出しは 0 から（はみ出しがなければ 0）
  const areaStats = { maxRadius: initial.contactRadius, maxRadiusTime: 0, maxArea: initial.projectedArea, maxAreaTime: 0, maxOverhang: 0 };
  const sampleArea = (s: State, c: ContactEvaluation, t: number): void => {
    if (model.area === null) return;
    if (c.contactRadius > areaStats.maxRadius) {
      areaStats.maxRadius = c.contactRadius;
      areaStats.maxRadiusTime = t;
    }
    if (c.projectedArea > areaStats.maxArea) {
      areaStats.maxArea = c.projectedArea;
      areaStats.maxAreaTime = t;
    }
    if (model.area.foot !== null) return; // 足の形の中だけで数えるので、はみ出しはない（05 §6.17.1）
    areaStats.maxOverhang = Math.max(areaStats.maxOverhang, faceOverhang(model, s.foot, c));
  };
  sampleArea(state, initial, 0);
  let peak = { force: initial.normalForce, time: 0 };
  let deepest = { approach: initial.approach, time: 0 };
  let minVerticalForce = initial.force[1];
  const legStats = { maxGap: 0, maxRotation: 0 };
  const sampleLeg = (s: State): LegEvaluation | null => {
    if (model.leg === null || s.leg === null) return null;
    const l = evaluateLeg(model.leg, s.foot, s.leg);
    history.pushLeg(s.leg, l);
    legStats.maxGap = Math.max(legStats.maxGap, l.gap, l.kneeGap);
    legStats.maxRotation = Math.max(legStats.maxRotation, length(l.rotation));
    return l;
  };
  sampleLeg(state);

  const dt = params.timeStep;
  const maxSteps = Math.ceil(params.maxTime / dt);
  let time = 0;
  let current = initial;
  for (let step = 1; step <= maxSteps; step++) {
    // 最後の刻みは T_c までに縮める（終わりの時刻が T_c を越えない。PR #34 のレビュー）
    const h = Math.min(dt, params.maxTime - time);
    if (!(h > 0)) break; // T_c / Δt_c が整数のとき、丸めで残る長さ 0 の刻み
    const next = rk4(model, state, h);
    const c = evaluateContact(model, next.ball, next.foot);
    if (tooDeep(model, c)) {
      return fail('contact-unstable', `the approach reached the ball radius (h = ${c.approach} m ≥ R, 05 §6.16.2)`, { time: time + h });
    }
    if (hasEnded(c)) {
      // 二分法（05 §7.7 と同じ。区間の右端を採る）
      let lo = 0;
      let hi = h;
      let end = next;
      let endEval = c;
      const maxIterations = Math.ceil(Math.log2(h / params.eventTimeTolerance));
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
      // 面接触の適用の範囲は、終わりの時刻のサンプルでも確かめる（IV-10-C の H02）
      if (tooDeep(model, endEval)) {
        return fail('contact-unstable', `the approach reached the ball radius (h = ${endEval.approach} m ≥ R, 05 §6.16.2)`, { time: endTime });
      }
      const unstableEnd = checkStable(model, end, endEval, kineticBefore, endTime);
      if (unstableEnd !== null) return unstableEnd;
      if (!onFace(model, end.foot, endEval)) return fail('contact-off-face', 'the contact point left the foot contact face', { time: endTime });
      record(endTime, end, endEval);
      const endLeg = sampleLeg(end);
      sampleArea(end, endEval, endTime);
      // 終わりのサンプルも最大値の集計に含める（IV-08-C の D02）
      if (endEval.normalForce > peak.force) peak = { force: endEval.normalForce, time: endTime };
      if (endEval.approach > deepest.approach) deepest = { approach: endEval.approach, time: endTime };
      minVerticalForce = Math.min(minVerticalForce, endEval.force[1]);
      return ok(finish(model, end, endEval, endTime, kineticBefore, approachSpeed, peak, deepest, minVerticalForce, history, endLeg, legStats, areaStats));
    }
    if (!onFace(model, next.foot, c)) {
      // 発散で面の外に出た場合は、発散として返す
      const unstableStep = checkStable(model, next, c, kineticBefore, time + h);
      if (unstableStep !== null) return unstableStep;
      return fail('contact-off-face', 'the contact point left the foot contact face', { time: time + h });
    }
    state = next;
    current = c;
    time = step === maxSteps ? params.maxTime : step * dt;
    record(time, state, c);
    sampleLeg(state);
    sampleArea(state, c, time);
    if (c.normalForce > peak.force) peak = { force: c.normalForce, time };
    if (c.approach > deepest.approach) deepest = { approach: c.approach, time };
    minVerticalForce = Math.min(minVerticalForce, c.force[1]);
  }
  const unstableLast = checkStable(model, state, current, kineticBefore, time);
  if (unstableLast !== null) return unstableLast;
  return fail('contact-did-not-end', `the contact did not end within T_c = ${params.maxTime} s`, { maxTime: params.maxTime });
}

function finish(
  model: Model, end: State, endEval: ContactEvaluation, endTime: number, kineticBefore: number | null, approachSpeed: number,
  peak: { force: number; time: number }, deepest: { approach: number; time: number }, minVerticalForce: number, history: HistoryBuilder,
  endLeg: LegEvaluation | null, legStats: { maxGap: number; maxRotation: number },
  areaStats: { maxRadius: number; maxRadiusTime: number; maxArea: number; maxAreaTime: number; maxOverhang: number },
): ContactResult {
  const kineticAfter = kineticForBalance(model, end);
  const residualSpringEnergy = springEnergy(model, end, endEval);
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
  const warnings: ContactWarning[] = minVerticalForce < 0 ? ['ground-push'] : [];
  let legResult: LegContactResult | null = null;
  if (model.leg !== null && end.leg !== null && endLeg !== null) {
    if (legStats.maxGap > model.leg.params.gapThreshold) warnings.push('ankle-gap');
    if (legStats.maxRotation > Math.PI / 2) warnings.push('ankle-large-rotation');
    legResult = {
      shankAfter: end.leg.shank,
      maxJointGap: legStats.maxGap,
      maxAnkleRotation: legStats.maxRotation,
      ankleRotationAfter: endLeg.rotation,
      energy: {
        ankleSpringEnergy: endLeg.ankleSpringEnergy,
        jointSpringEnergy: endLeg.jointSpringEnergy,
        ankleDampingWork: end.leg.ankleDampingWork,
        jointDampingWork: end.leg.jointDampingWork,
        kneeDriveWork: end.leg.kneeDriveWork,
      },
    };
  }
  let areaResult: AreaContactResult | null = null;
  if (model.area !== null) {
    if (areaStats.maxOverhang > 0) warnings.push('contact-area-exceeds-face');
    const measured = model.area.foot;
    areaResult = {
      surface: model.area.surface,
      footSurfaceRadius: model.area.footSurfaceRadius,
      maxContactRadius: measured === null ? areaStats.maxRadius : null,
      maxContactRadiusTime: measured === null ? areaStats.maxRadiusTime : null,
      maxProjectedArea: areaStats.maxArea,
      maxProjectedAreaTime: areaStats.maxAreaTime,
      maxFaceOverhang: measured === null ? areaStats.maxOverhang : null,
      volumeDrift: measured === null ? null : end.overlapVolume - overlapVolume(
        measured.shape,
        rotate(conjugate(normalizeQuat(end.foot.orientation)), sub(end.ball.position, end.foot.position)),
        model.ball.radius, measured.azimuths,
      ),
    };
  }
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
    warnings,
    history: history.build(),
    leg: legResult,
    area: areaResult,
  };
}
