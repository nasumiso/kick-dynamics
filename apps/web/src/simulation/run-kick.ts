// キックの実行（T1.5-02）：入力の状態から Core の simulateKick を呼び、結果か、実行しなかった理由を返す。
// 物理の計算はすべて Core で行い、ここでは入力の変換と設定の組み立て、エラーの表示用の文への変換だけを行う。
import {
  simulateKick, type KickSimulationResult, type ParameterSet, type SimError, type SimulationSettings,
} from '@kick-dynamics/physics-core';
import { toKickInput, type KickState } from '../kick/kick-state';

/**
 * 瞬間衝突（Phase 1、05 §6）の計算設定（暫定、T1.5-02）。P2-D2（2026-12-12）までの Lab の既定で、今は比べるための選択肢と、
 * 検証のスクリプト（V1・Phase 2 のレポートの再現）の基準に使う。
 * - 力項：重力・抗力・マグヌス力は ON。回転減衰は P-14・P-22 が未決定のため OFF（「回転減衰なし」、tasks T1.5-02 の準備）。
 *   個別の ON/OFF の UI は T1.5-05。
 * - 接地：バウンド・転がり・停止（05 §8）。
 * - 最大時間 20 s：横回転が残ると転がりで止まらず max-time で終わる（05 §8.2）ため、待ち時間の上限として置いた値。物理的な根拠はない。
 * - δ_t = 1e-9 s：06 §3 の TOL-C の仮置き。
 */
export const IMPULSE_SIMULATION_SETTINGS: SimulationSettings = {
  maxTime: 20,
  eventTimeTolerance: 1e-9,
  forces: { gravity: true, drag: true, magnus: true, spinDecay: 'none' },
  ground: 'bounce-and-roll',
};

/**
 * 有限時間の接触の最大時間 T_c s（任意、仮置き）。接触 約 7 ms より十分長い値で、scripts/phase2-validation.mjs と同じ。
 * 物理的な根拠はなく、接触がこの時間内に終わらなければ contact-did-not-end のエラーになる（05 §6.14.5）。
 */
export const LAB_CONTACT_MAX_TIME = 0.05;

/**
 * Lab の既定の計算設定（P3-D2、2026-12-28、人間が決定。ADR-0015）：平らな足の面の面接触（05 §6.16）＋ 脚のモデル・膝は自由（05 §6.15）。
 * それまでの既定（P2-D2、ADR-0013）は、有限時間の点接触（'compliant'）＋ 同じ脚。
 * 足首の止まり（05 §6.15.9、spec 009、ADR-0019）は常に入れ、比べるために外せる。
 * 力項・接地・最大時間・δ_t は瞬間衝突の設定と同じ。Core の API の既定（contactModel を省略すると瞬間衝突）は変えていない。
 */
export const DEFAULT_SIMULATION_SETTINGS: SimulationSettings = {
  ...IMPULSE_SIMULATION_SETTINGS,
  contactModel: 'area',
  footSurface: 'flat',
  contactMaxTime: LAB_CONTACT_MAX_TIME,
  legModel: 'free-knee',
  ankleStop: true,
};

export type KickOutcome =
  | { readonly ok: true; readonly result: KickSimulationResult }
  | { readonly ok: false; readonly reason: string; readonly error: SimError };

/** Core のエラーを、キックを実行しなかった理由の文にする（AC-05）。 */
export function describeKickError(error: SimError): string {
  switch (error.code) {
    case 'separating-input':
      return '足がボールから離れる向きに動いているため、キックを実行しませんでした（v_A^p · n ≤ 0）。方向か接触点を変えてください。';
    case 'invalid-input':
      return `入力が範囲外のため、キックを実行しませんでした：${error.message}`;
    case 'invalid-parameter':
      return `パラメータが未決定または範囲外のため、キックを実行しませんでした：${error.message}`;
    case 'impact-unsolvable':
      return `この接触条件では衝突を解けないため、キックを実行しませんでした：${error.message}`;
    case 'invalid-setting':
      return `計算の設定の組み合わせが使えないため、キックを実行しませんでした（脚のモデルは、有限時間の点接触か面接触と、有限質量の足のときだけ使えます）：${error.message}`;
    case 'contact-off-face':
      return `接触中に作用点が足の接触面の外に出たため、結果を出しませんでした（辺・角の接触は対象外、05 §6.14.6）：${error.message}`;
    case 'contact-did-not-end':
      return `接触が最大時間までに終わらなかったため、結果を出しませんでした（05 §6.14.5）：${error.message}`;
    case 'contact-unstable':
      return `接触の計算が発散したか、面接触の押し込みがボールの半径に達したため、結果を出しませんでした（05 §6.14.5・§6.16.2）：${error.message}`;
    default:
      return `キックを実行できませんでした（${error.code}）：${error.message}`;
  }
}

export function runKick(state: KickState, parameters: ParameterSet, settings: SimulationSettings = DEFAULT_SIMULATION_SETTINGS): KickOutcome {
  const result = simulateKick(toKickInput(state), parameters, settings);
  if (!result.ok) return { ok: false, reason: describeKickError(result.error), error: result.error };
  return { ok: true, result: result.value };
}
