// T1.4-07：入力の妥当性の表示（Core の buildImpactSetup の結果の分類）。
import { describe, expect, it } from 'vitest';
import { inputStatus } from '../../src/kick/input-status';
import { INITIAL_KICK_STATE, toKickInput } from '../../src/kick/kick-state';
import { WORKING_GEOMETRY } from '../../src/params/working-values';

describe('kick input status', () => {
  it('accepts the initial input (foot moving +x into the back of the ball)', () => {
    expect(inputStatus(toKickInput(INITIAL_KICK_STATE), WORKING_GEOMETRY).ok).toBe(true);
  });

  it('reports a foot moving away from the ball', () => {
    const status = inputStatus(toKickInput({ ...INITIAL_KICK_STATE, footAzimuth: Math.PI }), WORKING_GEOMETRY);
    expect(status.ok).toBe(false);
    expect(status.message).toContain('離れる');
  });

  it('judges the round foot surface by the normal at the point that hits the ball (05 §6.16.3, P3-D1)', () => {
    // 足の移動方向が接触方向から 70° 傾いた入力。平らな面では近づくが、つま先寄りの打点の丸い面では法線がさらに傾いて離れる。
    const state = { ...INITIAL_KICK_STATE, footAzimuth: 0, footElevation: Math.PI * 70 / 180, footContactLocation: [0.12, 0] as const };
    expect(inputStatus(toKickInput(state), WORKING_GEOMETRY).ok).toBe(true);
    expect(inputStatus(toKickInput(state), WORKING_GEOMETRY, 0.3).ok).toBe(false);
    expect(inputStatus(toKickInput({ ...state, footContactLocation: [0, 0] }), WORKING_GEOMETRY, 0.3).ok).toBe(true);
  });

  it('reports a zero speed as not approaching', () => {
    expect(inputStatus(toKickInput({ ...INITIAL_KICK_STATE, footSpeed: 0 }), WORKING_GEOMETRY).ok).toBe(false);
  });
});
