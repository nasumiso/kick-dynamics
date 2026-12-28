// 足モデルの配置（AC-03、T1.4-06）。配置の計算は Core の buildImpactSetup（05 §6.2、VER-C17）を使う。
// 配置は d・φ・(s_x, s_y) だけで決まり、足の速度には依存しない。速度が接近の向きでない入力（separating-input）でも
// 足を表示できるよう、配置の計算では速度を接近の向き（n）に置き換える。入力そのものの妥当性は別に判定して表示する。
// 面接触の丸い足の面（P3-D1）では buildCurvedImpactSetup（05 §6.16.3）を使う。(s_x, s_y) ≠ (0, 0) のとき、ボールに当たる点は
// d の点と一致しないため、実際に当たる向きと、足の面（平面）への射影の点も返す。
import {
  buildCurvedImpactSetup, buildImpactSetup, initialShankPose, quat, type FootModel, type ImpactGeometryParameters, type ImpactSetup, type KickInput, type ParameterSet, type Quat,
  type SimResult, type SimulationSettings, type Vec3,
} from '@kick-dynamics/physics-core';

export interface FootPose {
  /** 足の重心 m（ワールド座標） */
  readonly position: Vec3;
  readonly orientation: Quat;
  /** 接触点 p m */
  readonly contactPoint: Vec3;
  /** ボールの中心から接触点への単位ベクトル（平らな面では入力の d と同じ向き） */
  readonly hitDirection: Vec3;
  /** 足の面（+z_b 面の平面）の上の (s_x, s_y) の点 m（平らな面では接触点と同じ） */
  readonly facePoint: Vec3;
}

/** 計算の設定から、配置と表示に使う足の面の曲率半径 R_f m を求める。平らな面（面接触以外を含む）では null。 */
export function footSurfaceRadiusOf(settings: SimulationSettings, parameters: ParameterSet): number | null {
  return settings.contactModel === 'area' && settings.footSurface === 'sphere' ? parameters.footSurfaceRadius.value : null;
}

/** 衝突直前の状態（Core）。footSurfaceRadius が null なら平らな面。 */
export function impactSetup(input: KickInput, geometry: ImpactGeometryParameters, footSurfaceRadius: number | null): SimResult<ImpactSetup> {
  return footSurfaceRadius === null ? buildImpactSetup(input, geometry) : buildCurvedImpactSetup(input, geometry, footSurfaceRadius);
}

export function footPose(input: KickInput, geometry: ImpactGeometryParameters, footSurfaceRadius: number | null = null): SimResult<FootPose> {
  // n との角は丸い面でも 90° 未満（|s| < R_f）なので、n の向きの速度は必ず接近の向きになる。
  const n: Vec3 = [-input.contactDirection[0], -input.contactDirection[1], -input.contactDirection[2]];
  const setup = impactSetup({ ...input, footContactPointVelocity: n, footAngularVelocity: [0, 0, 0] }, geometry, footSurfaceRadius);
  if (!setup.ok) return setup;
  const { foot, contactPoint, contactNormal } = setup.value;
  const [sx, sy] = input.footContactLocation;
  const offset = quat.rotate(foot.orientation, [sx, sy, geometry.foot.shape.dimensions[2] / 2]);
  return {
    ok: true,
    value: {
      position: foot.position, orientation: foot.orientation, contactPoint,
      hitDirection: [-contactNormal[0], -contactNormal[1], -contactNormal[2]],
      facePoint: [foot.position[0] + offset[0], foot.position[1] + offset[1], foot.position[2] + offset[2]],
    },
  };
}

/**
 * 蹴る前の下腿の位置（重心）と姿勢（表示用、05 §6.15.3）。接触の計算の初期状態と同じ Core の式を使うので、足首の伸ばし具合 θ_p（P-39）が見た目に出る。
 * 脚のモデルを使わない計算（瞬間衝突、無限質量の足を含む）や、未決定のパラメータがあるときは null。
 */
export function shankPose(foot: FootPose, footModel: FootModel, settings: SimulationSettings, p: ParameterSet): Pick<FootPose, 'position' | 'orientation'> | null {
  if ((settings.legModel ?? 'none') === 'none' || footModel !== 'finite-mass') return null;
  const [length, centerOfMassFromKnee, ankleInFoot, plantarflexion] = [p.shankLength.value, p.shankCenterOfMassRatio.value, p.ankleInFoot.value, p.anklePlantarflexion.value];
  if (length === null || centerOfMassFromKnee === null || ankleInFoot === null || plantarflexion === null) return null;
  return initialShankPose(foot, { shank: { length, centerOfMassFromKnee }, ankleInFoot, plantarflexion });
}
