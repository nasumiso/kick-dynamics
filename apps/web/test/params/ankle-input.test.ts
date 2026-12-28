// 足首の入力（ADR-0017・ADR-0019）：伸ばし具合が P-39、固さが P-40 として Core に渡り、既定では結果が変わらないこと。
import { describe, expect, it } from 'vitest';
import type { LegContactResult } from '@kick-dynamics/physics-core';
import { applyFormValues, toFormValues } from '../../src/kick/kick-form';
import { INITIAL_KICK_STATE, KICK_INPUT_RANGES, type KickState } from '../../src/kick/kick-state';
import { withAnkleInput } from '../../src/params/ankle-input';
import { DEFAULT_PARAMETER_SET as P } from '../../src/params/default-parameter-set';
import { DEFAULT_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { summarize } from '../../src/simulation/summary';

function run(state: KickState) {
  const outcome = runKick(state, withAnkleInput(P, state), DEFAULT_SIMULATION_SETTINGS);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result;
}
const legOf = (state: KickState): LegContactResult => run(state).contact!.leg!;

describe('ankle input (ADR-0017, ADR-0019)', () => {
  it('keeps the default parameter set, including its sources, at the initial values and after a round trip through the form', () => {
    expect(withAnkleInput(P, INITIAL_KICK_STATE)).toBe(P);
    expect(withAnkleInput(P, applyFormValues(INITIAL_KICK_STATE, toFormValues(INITIAL_KICK_STATE)))).toBe(P);
  });

  it('replaces only P-39 and P-40, records that they were chosen, and does not mutate the source set', () => {
    const next = withAnkleInput(P, { ankleStiffness: 350, anklePlantarflexion: 0.9 });
    expect(next.ankleRotationalStiffness).toMatchObject({ id: 'P-40', value: 350, confidence: 'provisional' });
    expect(next.ankleRotationalStiffness.source).toContain('足首の固さ');
    expect(next.anklePlantarflexion).toMatchObject({ id: 'P-39', value: 0.9, confidence: 'provisional' });
    expect(next.anklePlantarflexion.source).toContain('足首の伸ばし具合');
    expect({ ...next, ankleRotationalStiffness: P.ankleRotationalStiffness, anklePlantarflexion: P.anklePlantarflexion }).toEqual(P);
    expect(P.ankleRotationalStiffness.value).toBe(200);
  });

  it('bends the ankle less when it is firmer, at both ends of the input range', () => {
    // つま先寄り 5 cm で当てる（足首を曲げるモーメントが大きい）。止まりに届かないよう、伸ばし具合は下限にする
    const kick: KickState = { ...INITIAL_KICK_STATE, footContactLocation: [0.05, 0], anklePlantarflexion: KICK_INPUT_RANGES.anklePlantarflexion.min };
    const { min, max } = KICK_INPUT_RANGES.ankleStiffness;
    const results = [min, INITIAL_KICK_STATE.ankleStiffness, max].map((k) => legOf({ ...kick, ankleStiffness: k }));
    for (const r of results) expect(r.maxStopRotation).toBe(0);
    expect(results[0]!.maxAnkleRotation).toBeGreaterThan(results[1]!.maxAnkleRotation);
    expect(results[1]!.maxAnkleRotation).toBeGreaterThan(results[2]!.maxAnkleRotation);
  });

  it('accepts the whole plantarflexion range, reaches the stop at its upper end, and says so in the summary', () => {
    const { min, max } = KICK_INPUT_RANGES.anklePlantarflexion;
    expect(max).toBeLessThanOrEqual(P.ankleStopAngle.value!);
    const toe: KickState = { ...INITIAL_KICK_STATE, footContactLocation: [0.04, 0] };
    const relaxed = run({ ...toe, anklePlantarflexion: min });
    const extended = run({ ...toe, anklePlantarflexion: max });
    expect(relaxed.contact!.leg!.maxStopRotation).toBe(0);
    expect(extended.contact!.leg!.maxStopRotation!).toBeGreaterThan(0);
    expect(summarize(relaxed)).toContain('足首は伸びきらなかった');
    expect(summarize(extended)).toContain('止まりに当たった');
  });
});
