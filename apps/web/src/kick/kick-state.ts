// キック入力の状態（SI、spec §4、T0-07）。表示単位（km/h・度・mm）への変換は UI 側で行う（AGENTS.md ルール 4）。
// 初期値と入力範囲は UI の試作用の暫定値（2026-10-19、ユーザー承認）で、物理的な根拠・出典はない。
import type { FootModel, KickInput, Vec3 } from '@kick-dynamics/physics-core';
import { anglesToDirection } from '../units/direction';
import { DEFAULT_PARAMETER_SET } from '../params/default-parameter-set';
import { degToRad } from '../units/units';

export interface KickState {
  /** d：ボール中心 → 接触点の単位ベクトル */
  readonly contactDirection: Vec3;
  /** 接触点での足の速さ |v_A^p| m/s */
  readonly footSpeed: number;
  /** v_A^p の方位角 rad（spec §4 の定義） */
  readonly footAzimuth: number;
  /** v_A^p の仰角 rad */
  readonly footElevation: number;
  /** φ：接触法線まわりの足の回転角 rad */
  readonly footRoll: number;
  /** (s_x, s_y)：接触面上の接触位置 m */
  readonly footContactLocation: readonly [number, number];
  /** ω_A rad/s（ワールド座標） */
  readonly footAngularVelocity: Vec3;
  readonly footModel: FootModel;
  /** 足首の固さ：足首の回転のばね k_θ N·m/rad（P-40、ADR-0017）。KickInput ではなくパラメータとして渡す（params/ankle-input.ts） */
  readonly ankleStiffness: number;
  /** 足首の伸ばし具合：当てるときの底屈の角度 θ_p rad（P-39、spec 009）。ankleStiffness と同じく、パラメータとして渡す */
  readonly anklePlantarflexion: number;
}

/** 入力範囲（暫定、2026-10-19）。角度は rad、速さは m/s、長さは m、角速度は rad/s。 */
export const KICK_INPUT_RANGES = {
  footSpeed: { min: 0, max: 40 },
  footAzimuth: { min: -Math.PI, max: Math.PI },
  footElevation: { min: degToRad(-45), max: degToRad(60) },
  footRoll: { min: -Math.PI, max: Math.PI },
  footAngularVelocity: { min: -50, max: 50 },
  /** N·m/rad。人の足首の測定値の幅の目安（力を抜いた状態 約 24、歩行中の最大 約 420。research の L-20・L-22、ADR-0017） */
  ankleStiffness: { min: 20, max: 420 },
  /** rad。30° から、足首の止まりの角度 55°（P-60）まで（spec 009） */
  anklePlantarflexion: { min: degToRad(30), max: degToRad(55) },
} as const;

export const INITIAL_KICK_STATE: KickState = {
  contactDirection: [-1, 0, 0], // ボールの真後ろ
  footSpeed: 20,
  footAzimuth: 0,
  footElevation: degToRad(10),
  footRoll: degToRad(-90), // ボールの真後ろからの接触で、つま先（+x_b、表示上の仮の対応）が下を向く
  footContactLocation: [0, 0],
  footAngularVelocity: [0, 0, 0],
  footModel: 'finite-mass',
  ankleStiffness: DEFAULT_PARAMETER_SET.ankleRotationalStiffness.value!,
  anklePlantarflexion: DEFAULT_PARAMETER_SET.anklePlantarflexion.value!,
};

/** Core に渡す KickInput（SI）。v_A^p = |v_A^p| (cos θ cos ψ, sin θ, cos θ sin ψ)。 */
export function toKickInput(state: KickState): KickInput {
  const direction = anglesToDirection({ azimuth: state.footAzimuth, elevation: state.footElevation });
  return {
    contactDirection: vec(state.contactDirection),
    footRollAboutNormal: z(state.footRoll),
    footContactLocation: [z(state.footContactLocation[0]), z(state.footContactLocation[1])],
    footContactPointVelocity: vec([direction[0] * state.footSpeed, direction[1] * state.footSpeed, direction[2] * state.footSpeed]),
    footAngularVelocity: vec(state.footAngularVelocity),
    footModel: state.footModel,
  };
}

/**
 * −0 を +0 にする。JSON は −0 を 0 として書くため、Core に渡す入力から −0 を除き、出力した入力（T1.5-06）で
 * 再実行したときに同じ計算になるようにする（AC-14）。−0 と +0 は同じ物理量で、計算の意味は変わらない。
 */
function z(x: number): number {
  return x + 0;
}

function vec(v: Vec3): Vec3 {
  return [z(v[0]), z(v[1]), z(v[2])];
}
