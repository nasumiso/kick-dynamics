// 再生クロック（T1.5-03、04 §6 の「再生クロック t_play += Δt_frame × 再生速度」）。
// 再生速度・一時停止・リプレイは再生時刻の進め方だけを変え、軌道のデータ（物理の計算結果）には触れない（NFR-04、VER-S04）。

/** 再生速度の候補（spec §4）。 */
export const PLAYBACK_SPEEDS = [1, 0.5, 0.25, 0.1] as const;

/**
 * 接触中（時刻 0〜t_c）の再生速度の候補（P2-D1、表示だけの値）。接触は約 7 ms で、通常の再生速度では見えないため、
 * 接触中だけこの速度で進める（1/300 なら約 2 s）。null は通常の再生速度のまま進める。
 */
export const CONTACT_PLAYBACK_SPEEDS = [1 / 100, 1 / 300, 1 / 1000, null] as const;
export type ContactPlaybackSpeed = (typeof CONTACT_PLAYBACK_SPEEDS)[number];

/** 1 フレームで進める描画時間の上限 s。タブが非表示だった後などに再生時刻が大きく飛ばないようにする（表示だけの値）。 */
const MAX_FRAME_SECONDS = 0.1;

export class PlaybackClock {
  private time = 0;
  private running = false;
  private rate: number = PLAYBACK_SPEEDS[0];

  /** スロー再生の区間の速度（null は通常の再生速度のまま） */
  private slowRate: number | null = null;

  /**
   * @param duration 再生の長さ s
   * @param slowEnd 再生時刻 0〜slowEnd の区間は、setSlowRate の速度で進める（接触中のスロー再生、P2-D1）。null なら区間を置かない。
   */
  constructor(private readonly duration: number, private readonly slowEnd: number | null = null) {}

  /** スロー再生の区間の速度。null は通常の再生速度のまま進める。 */
  setSlowRate(rate: number | null): void {
    if (rate !== null && !(Number.isFinite(rate) && rate > 0)) throw new RangeError(`slow playback rate must be positive (${rate})`);
    this.slowRate = rate;
  }

  /** 再生時刻 s（0 ≤ t ≤ duration） */
  get t(): number {
    return this.time;
  }

  get playing(): boolean {
    return this.running;
  }

  get speed(): number {
    return this.rate;
  }

  get finished(): boolean {
    return this.time >= this.duration;
  }

  /** 描画の 1 フレームぶん進める。frameSeconds は前のフレームからの実時間 s。 */
  tick(frameSeconds: number): void {
    if (!this.running || !(frameSeconds > 0)) return;
    let real = Math.min(frameSeconds, MAX_FRAME_SECONDS);
    if (this.slowEnd !== null && this.slowRate !== null && this.time < this.slowEnd) {
      // スロー再生の区間の終わりを越えるフレームでは、残りの実時間を通常の再生速度で進める。
      const step = real * this.slowRate;
      if (this.time + step < this.slowEnd) {
        this.time += step;
        real = 0;
      } else {
        real -= (this.slowEnd - this.time) / this.slowRate;
        this.time = this.slowEnd;
      }
    }
    this.time = Math.min(this.duration, this.time + real * this.rate);
    if (this.time >= this.duration) this.running = false;
  }

  play(): void {
    if (this.finished) this.time = 0;
    this.running = true;
  }

  pause(): void {
    this.running = false;
  }

  /** 最初から再生し直す（AC-08）。 */
  replay(): void {
    this.time = 0;
    this.running = true;
  }

  setSpeed(speed: number): void {
    if (!(Number.isFinite(speed) && speed > 0)) throw new RangeError(`playback speed must be positive (${speed})`);
    this.rate = speed;
  }
}
