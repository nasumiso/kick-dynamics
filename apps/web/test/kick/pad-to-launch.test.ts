// 打点パッドと飛ぶ向きの対応（spec 003 AC-U09、ADR-0016）。飛ぶ向きは入力ではなく、Core の計算の結果として確かめる。
import type { KickSimulationResult } from '@kick-dynamics/physics-core';
import { describe, expect, it } from 'vitest';
import { directionFromHit, footFrame, turnAim } from '../../src/kick/contact-frame';
import { INITIAL_KICK_STATE, KICK_INPUT_RANGES, type KickState } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { runKick } from '../../src/simulation/run-kick';
import { degToRad } from '../../src/units/units';

/** 初期の足の向き（ψ = 0）から仰角だけを変え、パッドの (a, b) を蹴る入力。 */
function kickAt(a: number, b: number, elevation = INITIAL_KICK_STATE.footElevation): KickState {
  const frame = footFrame({ azimuth: INITIAL_KICK_STATE.footAzimuth, elevation });
  return { ...INITIAL_KICK_STATE, footElevation: elevation, contactDirection: directionFromHit(a, b, frame) };
}

function run(state: KickState): KickSimulationResult {
  const outcome = runKick(state, DEFAULT_PARAMETER_SET);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result;
}

/** 打ち出しの方位角（蹴る方向から右が正）と仰角 rad。 */
function launch(state: KickState): { azimuth: number; elevation: number } {
  const [x, y, z] = run(state).trajectory.linearVelocity;
  return { azimuth: Math.atan2(z!, x!) - state.footAzimuth, elevation: Math.atan2(y!, Math.hypot(x!, z!)) };
}

describe('hit pad and launch direction (AC-U09)', () => {
  it('launches along the aim from the center, to the left from the right side, and to the right from the left side', () => {
    expect(launch(kickAt(0, 0)).azimuth).toBeCloseTo(0, 6);
    expect(launch(kickAt(0.3, 0)).azimuth).toBeLessThan(-0.05);
    expect(launch(kickAt(-0.3, 0)).azimuth).toBeGreaterThan(0.05);
  });

  it('launches close to the aim elevation from the center', () => {
    // Lab の既定の設定では、狙いより約 2.0° 低く出る（足首の伸ばし具合 42°、2026-12-28 の計算。60° だった間は 1.2〜1.3°）。2.5° は回帰の検出のための仮置きで、物理の許容誤差ではない。
    for (const theta of [0, 10, 30, 60]) {
      expect(Math.abs(launch(kickAt(0, 0, degToRad(theta))).elevation - degToRad(theta))).toBeLessThan(degToRad(2.5));
    }
  });

  it('launches higher from a lower hit', () => {
    expect(launch(kickAt(0, -0.3)).elevation).toBeGreaterThan(launch(kickAt(0, 0)).elevation + 0.05);
  });

  it('turns the whole trajectory by the same angle when the aim turns', () => {
    const state = kickAt(0.25, -0.2);
    const turn = degToRad(30);
    const { angles, d } = turnAim(
      { angles: { azimuth: state.footAzimuth, elevation: state.footElevation }, d: state.contactDirection },
      { azimuth: state.footAzimuth + turn, elevation: state.footElevation }, KICK_INPUT_RANGES.footElevation,
    );
    const before = run(state);
    const after = run({ ...state, contactDirection: d, footAzimuth: angles.azimuth, footElevation: angles.elevation });
    expect(after.metrics.launchSpeed).toBeCloseTo(before.metrics.launchSpeed, 6);
    expect(after.metrics.carry!).toBeCloseTo(before.metrics.carry!, 4);
    const [x, y, z] = before.trajectory.linearVelocity;
    const [x2, y2, z2] = after.trajectory.linearVelocity;
    expect(x2).toBeCloseTo(Math.cos(turn) * x! - Math.sin(turn) * z!, 6);
    expect(y2).toBeCloseTo(y!, 6);
    expect(z2).toBeCloseTo(Math.sin(turn) * x! + Math.cos(turn) * z!, 6);
  });
});
