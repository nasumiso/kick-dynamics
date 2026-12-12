// 再生に使うサンプルの選び方（P2-D1）。有限時間の接触（05 §6.14）では、時刻 0〜t_c を接触の履歴で、t_c 以降を軌道で再生する。
// 瞬間衝突では軌道だけを使う（時刻 0 が衝突の瞬間）。物理の値は Core の結果をそのまま使い、ここでは選ぶだけ。
import type { ContactHistory, KickSimulationResult } from '@kick-dynamics/physics-core';
import type { PoseSamples } from '../render/trajectory-view';

/** 接触の履歴の中のボール・足・下腿のサンプル。 */
export function contactBallSamples(h: ContactHistory): PoseSamples {
  return { time: h.time, position: h.ballPosition, orientation: h.ballOrientation };
}

export function contactFootSamples(h: ContactHistory): PoseSamples {
  return { time: h.time, position: h.footPosition, orientation: h.footOrientation };
}

/** 下腿のサンプル。脚のモデルがなければ null。 */
export function contactShankSamples(h: ContactHistory): PoseSamples | null {
  return h.leg ? { time: h.time, position: h.leg.shankPosition, orientation: h.leg.shankOrientation } : null;
}

/** 接触の終わりの時刻 t_c。瞬間衝突では null。 */
export function contactEndTime(result: KickSimulationResult): number | null {
  return result.contact ? result.contact.duration : null;
}

/** 再生時刻 t でのボールのサンプル：接触中（t < t_c）は接触の履歴、それ以外は軌道。t = t_c では両者が同じ状態を指す。 */
export function ballSamplesAt(result: KickSimulationResult, t: number): PoseSamples {
  return result.contact && t < result.contact.duration ? contactBallSamples(result.contact.history) : result.trajectory;
}

/** 再生の長さ s（軌道の最後の時刻）。 */
export function playbackDuration(result: KickSimulationResult): number {
  const time = result.trajectory.time;
  return time[time.length - 1]!;
}
