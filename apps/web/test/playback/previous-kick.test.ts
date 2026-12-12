// P2-D1（FR-22 の最小版）：前回の軌道の重ね描き。どの軌道を重ねるかの規則と、表示の線が軌道のデータを変えないこと。
import { describe, expect, it, vi } from 'vitest';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { PreviousKickTracker } from '../../src/playback/previous-kick';
import { createPreviousTrajectoryView } from '../../src/render/previous-trajectory';
import { IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

function trajectory(settings = IMPULSE_SIMULATION_SETTINGS) {
  const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, settings);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result.trajectory;
}

describe('previous kick overlay (FR-22 minimal, P2-D1)', () => {
  it('overlays the latest successful kick that is not being played', () => {
    const tracker = new PreviousKickTracker();
    expect(tracker.overlay(false)).toBeNull();
    const a = trajectory();
    tracker.recordSuccess(a);
    expect(tracker.overlay(true)).toBeNull(); // 最初のキックの再生中は重ねるものがない
    expect(tracker.overlay(false)).toBe(a); // 初期位置に戻した後は、今のキックを重ねる
    const b = trajectory(withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', 'none'));
    tracker.recordSuccess(b);
    expect(tracker.overlay(true)).toBe(a); // 2 回目の再生中は 1 回目
    // 失敗したキックは記録しない（再生する結果がないので、最も新しい成功 b を重ねる）。
    expect(tracker.overlay(false)).toBe(b);
  });

  it('draws the trajectory positions as given, leaves the trajectory data unchanged, and releases its resources', () => {
    const t = trajectory();
    const snapshot = Float64Array.from(t.position);
    const view = createPreviousTrajectoryView(t);
    const attribute = view.object.geometry.getAttribute('position');
    expect(attribute.count).toBe(t.time.length);
    expect(Array.from(attribute.array)).toEqual(Array.from(new Float32Array(t.position)));
    expect(view.trajectory).toBe(t);
    expect(Float64Array.from(t.position)).toEqual(snapshot);
    const geometryDispose = vi.spyOn(view.object.geometry, 'dispose');
    const materialDispose = vi.spyOn(view.object.material as { dispose: () => void }, 'dispose');
    view.dispose();
    expect(geometryDispose).toHaveBeenCalledOnce();
    expect(materialDispose).toHaveBeenCalledOnce();
  });
});
