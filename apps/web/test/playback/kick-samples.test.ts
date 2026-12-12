// P2-D1：有限時間の接触の再生に使うサンプル。接触中は接触の履歴、接触の後は軌道で、t_c で両者がつながること。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import {
  ballSamplesAt, contactBallSamples, contactEndTime, contactFootSamples, contactShankSamples, playbackDuration,
} from '../../src/playback/kick-samples';
import { applySampledPose } from '../../src/render/trajectory-view';
import { IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

function kick(legModel: 'none' | 'free-knee' | null) {
  const settings = legModel === null ? IMPULSE_SIMULATION_SETTINGS : withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', legModel);
  const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, settings);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result;
}

describe('playback samples of a kick (P2-D1)', () => {
  it('uses only the trajectory for the impulse model', () => {
    const result = kick(null);
    expect(contactEndTime(result)).toBeNull();
    expect(ballSamplesAt(result, 0)).toBe(result.trajectory);
    expect(playbackDuration(result)).toBe(result.trajectory.time[result.trajectory.time.length - 1]);
  });

  it('uses the contact history before t_c and the trajectory from t_c, which meet at t_c', () => {
    const result = kick('none');
    const contact = result.contact!;
    const tc = contactEndTime(result)!;
    expect(tc).toBe(contact.duration);
    expect(ballSamplesAt(result, tc / 2).position).toBe(contact.history.ballPosition);
    expect(ballSamplesAt(result, tc)).toBe(result.trajectory);
    expect(contactShankSamples(contact.history)).toBeNull();
    // t_c の直前（履歴）と t_c（軌道）で、ボールの位置はほぼ同じ（表示の飛びがない）。
    const a = new THREE.Object3D();
    const b = new THREE.Object3D();
    applySampledPose(a, contactBallSamples(contact.history), tc);
    applySampledPose(b, result.trajectory, tc);
    expect(a.position.distanceTo(b.position)).toBeLessThan(1e-12);
    // 時刻 0 のボールは静止した入力の位置、足は履歴の先頭。
    applySampledPose(a, ballSamplesAt(result, 0), 0);
    expect(a.position.toArray()).toEqual([0, DEFAULT_PARAMETER_SET.ballRadius.value, 0]);
    applySampledPose(a, contactFootSamples(contact.history), 0);
    expect(a.position.toArray()).toEqual(Array.from(contact.history.footPosition.subarray(0, 3)));
  });

  it('gives the shank samples when the leg model is used', () => {
    const result = kick('free-knee');
    const shank = contactShankSamples(result.contact!.history);
    expect(shank).not.toBeNull();
    expect(shank!.position).toBe(result.contact!.history.leg!.shankPosition);
  });
});
