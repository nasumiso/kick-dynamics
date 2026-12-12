// 前回の軌道の重ね描き（FR-22 の最小版、P2-D1）で、どの軌道を重ねるかを決める（表示だけ。物理の計算・結果には影響しない）。
// 規則：重ねるのは「いま再生している結果ではない、最も新しい成功したキック」の軌道 1 本。
// - 成功したキックを再生している間：その 1 つ前の成功したキック。
// - 初期位置に戻した後・キックが失敗した後（再生する結果がない）：最も新しい成功したキック。
import type { Trajectory } from '@kick-dynamics/physics-core';

export class PreviousKickTracker {
  private latest: Trajectory | null = null;
  private beforeLatest: Trajectory | null = null;

  /** 成功したキックの軌道を記録する。 */
  recordSuccess(trajectory: Trajectory): void {
    this.beforeLatest = this.latest;
    this.latest = trajectory;
  }

  /**
   * 重ねる軌道。playingLatest は、最も新しい成功したキックをいま再生しているか（再生後に初期位置へ戻していないか）。
   */
  overlay(playingLatest: boolean): Trajectory | null {
    return playingLatest ? this.beforeLatest : this.latest;
  }
}
