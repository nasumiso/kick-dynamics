// 足首の固さ（ADR-0017）：キック入力の値が P-40 として Core に渡り、既定では結果が変わらないこと。
import { describe, expect, it } from 'vitest';
import { INITIAL_KICK_STATE, KICK_INPUT_RANGES, type KickState } from '../../src/kick/kick-state';
import { withAnkleStiffness } from '../../src/params/ankle-stiffness';
import { DEFAULT_PARAMETER_SET as P } from '../../src/params/default-parameter-set';
import { DEFAULT_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';

function ankleRotation(state: KickState): number {
  const outcome = runKick(state, withAnkleStiffness(P, state.ankleStiffness), DEFAULT_SIMULATION_SETTINGS);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result.contact!.leg!.maxAnkleRotation;
}

describe('ankle stiffness input (ADR-0017)', () => {
  it('keeps the default parameter set, including its source, at the initial value', () => {
    expect(INITIAL_KICK_STATE.ankleStiffness).toBe(P.ankleRotationalStiffness.value);
    expect(withAnkleStiffness(P, INITIAL_KICK_STATE.ankleStiffness)).toBe(P);
  });

  it('replaces only P-40, records that it was chosen, and does not mutate the source set', () => {
    const next = withAnkleStiffness(P, 350);
    expect(next.ankleRotationalStiffness).toMatchObject({ id: 'P-40', value: 350, confidence: 'provisional' });
    expect(next.ankleRotationalStiffness.source).toContain('ADR-0017');
    expect({ ...next, ankleRotationalStiffness: P.ankleRotationalStiffness }).toEqual(P);
    expect(P.ankleRotationalStiffness.value).toBe(200);
  });

  it('bends the ankle less when it is firmer, at both ends of the input range', () => {
    // つま先寄り 5 cm で当てる（足首を曲げるモーメントが大きい）
    const kick: KickState = { ...INITIAL_KICK_STATE, footContactLocation: [0.05, 0] };
    const { min, max } = KICK_INPUT_RANGES.ankleStiffness;
    const [relaxed, middle, firm] = [min, INITIAL_KICK_STATE.ankleStiffness, max].map((k) => ankleRotation({ ...kick, ankleStiffness: k }));
    expect(relaxed!).toBeGreaterThan(middle!);
    expect(middle!).toBeGreaterThan(firm!);
  });
});
