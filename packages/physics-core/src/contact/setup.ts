// キック入力から物理的に整合した衝突直前の状態を組み立てる（docs/05-physics-model.md §6.2）。
import type { RigidBodyState } from '../bodies/types';
import { validateBall, validateFoot } from '../bodies/validate';
import { fromColumns } from '../math/mat3';
import { fromMat3, IDENTITY_QUAT, type Quat } from '../math/quat';
import { add, addScaled, cross, dot, isFiniteVec3, length, normalize, scale, sub, UNIT_X, UNIT_Y, type Vec3 } from '../math/vec3';
import { fail, ok, type SimResult } from '../result';
import { isFiniteSetup } from './solver';
import type { ImpactGeometryParameters, ImpactSetup, KickInput } from './types';

/** v を接触平面（n に垂直な平面）へ射影したベクトル v − (v·n) n。 */
function projectOntoPlane(v: Vec3, n: Vec3): Vec3 {
  return addScaled(v, n, -dot(v, n));
}

/**
 * 長さが 0 でない有限のベクトルの向き（単位ベクトル）。成分の最大絶対値で先に割ってから正規化するため、
 * 成分が倍精度の最大値付近（ノルムが桁あふれする）や非正規化数（ノルムが丸められる）でも正しい向きを返す
 * （IV-02-C の I02-D01 を受けて変更、2026-10-18）。
 */
function unitDirection(v: Vec3): Vec3 {
  const largest = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
  // 1/largest を掛けると、非正規化数では逆数が桁あふれするため、各成分を割る。
  return normalize([v[0] / largest, v[1] / largest, v[2] / largest]);
}

/**
 * 足の物体座標の軸（ワールド座標）。z_b = n、φ = 0 で y_b は ŷ の射影の向き（射影の長さが ε_φ 以下なら x̂ の射影）、
 * φ は n まわりの右ねじの向き、x_b = y_b × z_b（05 §6.2）。
 */
export function footAxes(n: Vec3, roll: number, referenceThreshold: number): { x: Vec3; y: Vec3; z: Vec3 } {
  const projectedUp = projectOntoPlane(UNIT_Y, n);
  const reference = length(projectedUp) > referenceThreshold ? projectedUp : projectOntoPlane(UNIT_X, n);
  const y0 = normalize(reference);
  const y = add(scale(y0, Math.cos(roll)), scale(cross(n, y0), Math.sin(roll)));
  return { x: cross(y, n), y, z: n };
}

/**
 * 05 §6.2 の入力の検証を行い、衝突直前の状態を返す。ボールは地面上で静止（05 §4）。
 * 入力の誤り（有限でない値、d の長さ 0、接触面の外、離反方向の速度）は SimResult のエラー。
 */
export function buildImpactSetup(input: KickInput, params: ImpactGeometryParameters): SimResult<ImpactSetup> {
  const prepared = prepareImpact(input, params);
  if (!prepared.ok) return prepared;
  const { d, n, axes, orientation } = prepared.value;
  const [sx, sy] = input.footContactLocation;
  const lz = params.foot.shape.dimensions[2];
  const ballCenter: Vec3 = [0, params.ball.radius, 0];
  const contactPoint = addScaled(ballCenter, d, params.ball.radius);
  // ボールは静止しているので u⁻ = −v_A^p、u_n⁻ < 0 ⇔ v_A^p · n > 0。
  const approach = dot(input.footContactPointVelocity, n);
  if (!(approach > 0)) return fail('separating-input', `foot contact point velocity is not approaching the ball (v_A^p · n = ${approach})`);
  const footArm = add(add(scale(axes.x, sx), scale(axes.y, sy)), scale(axes.z, lz / 2)); // r_A = R (s_x, s_y, L_z/2)
  return assemble(input, ballCenter, contactPoint, n, footArm, orientation);
}

/**
 * 面接触の球面の足（05 §6.16.3、3b）の衝突直前の状態。d・φ は足の姿勢（足の面の中心の向き）を決め、(s_x, s_y) は
 * 半径 R_f の球面の上の当たる場所（面への射影の座標）を決める。ボールはその場所で球面に接するように置く（時刻 0 で h = 0）。
 * 接触の成立条件は、当たる点の法線 e で判定する。R_f の範囲（05 §10.3）は呼び出し側（一括計算・solveAreaContact）で確かめる。
 */
export function buildCurvedImpactSetup(input: KickInput, params: ImpactGeometryParameters, footSurfaceRadius: number): SimResult<ImpactSetup> {
  const prepared = prepareImpact(input, params);
  if (!prepared.ok) return prepared;
  const { axes, orientation } = prepared.value;
  const rf = footSurfaceRadius;
  const [sx, sy] = input.footContactLocation;
  const lz = params.foot.shape.dimensions[2];
  const radial = Math.sqrt(rf * rf - sx * sx - sy * sy);
  if (!(Number.isFinite(rf) && rf > 0 && Number.isFinite(radial))) {
    return fail('invalid-parameter', `foot surface radius R_f (P-45) must be finite and larger than the contact location (${rf})`);
  }
  const toWorld = (v: Vec3): Vec3 => add(add(scale(axes.x, v[0]), scale(axes.y, v[1])), scale(axes.z, v[2]));
  // 当たる点 P = (s_x, s_y, L_z/2 − σ)、σ = R_f − √(R_f² − s²) = s²/(R_f + √(R_f² − s²))（大きい R_f で桁落ちしない形、IV-11-C の H03）。
  // 法線 e = (P − C_f)/R_f、C_f = (0, 0, L_z/2 − R_f)
  const sagitta = (sx * sx + sy * sy) / (rf + radial);
  const footArm = toWorld([sx, sy, lz / 2 - sagitta]);
  const e = toWorld([sx / rf, sy / rf, radial / rf]);
  const ballCenter: Vec3 = [0, params.ball.radius, 0];
  const contactPoint = addScaled(ballCenter, e, -params.ball.radius);
  const approach = dot(input.footContactPointVelocity, e);
  if (!(approach > 0)) return fail('separating-input', `foot contact point velocity is not approaching the ball (v_A^p · e = ${approach})`);
  return assemble(input, ballCenter, contactPoint, e, footArm, orientation);
}

interface PreparedImpact {
  readonly d: Vec3;
  readonly n: Vec3;
  readonly axes: { x: Vec3; y: Vec3; z: Vec3 };
  readonly orientation: Quat;
}

/** 05 §6.2 の入力の検証（離反の判定を除く）と、足の姿勢。 */
function prepareImpact(input: KickInput, params: ImpactGeometryParameters): SimResult<PreparedImpact> {
  // ε_φ は 0 ≤ ε_φ < 1 に限る：単位法線では |ŷ の射影|² = 1 − n_y²、|x̂ の射影|² = 1 − n_x² なので、
  // ŷ の射影が ε_φ 以下のとき x̂ の射影の長さは √(1 − ε_φ²) 以上で 0 にならない。範囲外では零ベクトルを正規化しうる。
  const epsPhi = params.rollReferenceThreshold;
  if (!(Number.isFinite(epsPhi) && epsPhi >= 0 && epsPhi < 1)) {
    return fail('invalid-parameter', `roll reference threshold ε_φ must satisfy 0 ≤ ε_φ < 1 (${epsPhi})`);
  }
  const ballValid = validateBall(params.ball);
  if (!ballValid.ok) return ballValid;
  const footValid = validateFoot(params.foot);
  if (!footValid.ok) return footValid;
  const [sx, sy] = input.footContactLocation;
  const finite = isFiniteVec3(input.contactDirection) && Number.isFinite(input.footRollAboutNormal) && Number.isFinite(sx) && Number.isFinite(sy)
    && isFiniteVec3(input.footContactPointVelocity) && isFiniteVec3(input.footAngularVelocity);
  if (!finite) return fail('invalid-input', 'kick input contains a non-finite value');
  if (!(length(input.contactDirection) > 0)) return fail('invalid-input', 'contact direction d has zero length');
  const [lx, ly] = params.foot.shape.dimensions;
  if (Math.abs(sx) >= lx / 2 || Math.abs(sy) >= ly / 2) {
    return fail('invalid-input', `contact location (${sx}, ${sy}) is outside the contact face (|s_x| < ${lx / 2}, |s_y| < ${ly / 2})`);
  }

  const d = unitDirection(input.contactDirection);
  const n = scale(d, -1);
  const axes = footAxes(n, input.footRollAboutNormal, params.rollReferenceThreshold);
  const orientation = fromMat3(fromColumns(axes.x, axes.y, axes.z));
  return ok({ d, n, axes, orientation });
}

/** ボールは静止。足の重心は x_A = p − r_A、重心の速度は v_A = v_A^p − ω_A × r_A（05 §6.2）。 */
function assemble(input: KickInput, ballCenter: Vec3, contactPoint: Vec3, n: Vec3, footArm: Vec3, orientation: Quat): SimResult<ImpactSetup> {
  const ball: RigidBodyState = { position: ballCenter, orientation: IDENTITY_QUAT, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] };
  const foot: RigidBodyState = {
    position: sub(contactPoint, footArm),
    orientation,
    linearVelocity: sub(input.footContactPointVelocity, cross(input.footAngularVelocity, footArm)),
    angularVelocity: input.footAngularVelocity,
  };
  // 入力が有限でも、極端な値の組み合わせ（寸法と角速度など）では派生した状態が桁あふれしうる。
  if (!isFiniteSetup({ ball, foot, contactPoint, contactNormal: n })) {
    return fail('invalid-input', 'derived impact state is not finite (overflow from extreme input values)');
  }
  return ok({ ball, foot, contactPoint, contactNormal: n });
}
