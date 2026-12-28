// P3-D1（AC-P3-06）：接触域の表示。Core の履歴の作用点・法線・半径をそのまま使い、面接触の接触中だけ描く。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { contactAreaAt, createContactAreaView } from '../../src/render/contact-area';
import { IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

function contact(model: 'compliant' | 'area') {
  const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, model, 'none', 'sphere'));
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result.contact!;
}

describe('contact area view (P3-D1)', () => {
  it('uses the contact point, the normal and the radius of the history, and interpolates between samples', () => {
    const { history: h, area } = contact('area');
    const i = h.area!.contactRadius!.indexOf(area!.maxContactRadius!);
    const sample = contactAreaAt(h, h.time[i]!)!;
    expect(sample.radius).toBe(area!.maxContactRadius!);
    sample.center.toArray().forEach((x, k) => expect(x).toBe(h.contactPoint[3 * i + k]));
    sample.normal.toArray().forEach((x, k) => expect(x).toBeCloseTo(h.area!.normal[3 * i + k]!, 12));
    const middle = contactAreaAt(h, (h.time[10]! + h.time[11]!) / 2)!;
    expect(middle.radius).toBeCloseTo((h.area!.contactRadius![10]! + h.area!.contactRadius![11]!) / 2, 12);
  });

  it('has nothing to draw for the point contact', () => {
    expect(contactAreaAt(contact('compliant').history, 0.001)).toBeNull();
  });

  it('draws a circle of radius a around the contact point, perpendicular to the normal, and hides it without contact', () => {
    const view = createContactAreaView();
    const normal = new THREE.Vector3(1, 2, -2).normalize();
    view.update({ center: new THREE.Vector3(0.1, 0.2, 0.3), normal, radius: 0.08 });
    expect(view.object.visible).toBe(true);
    view.object.updateMatrixWorld();
    const rim = view.object.localToWorld(new THREE.Vector3(1, 0, 0)).sub(new THREE.Vector3(0.1, 0.2, 0.3));
    expect(rim.length()).toBeCloseTo(0.08, 12);
    expect(rim.dot(normal)).toBeCloseTo(0, 12);
    view.update({ center: new THREE.Vector3(), normal, radius: 0 });
    expect(view.object.visible).toBe(false);
    view.update(null);
    expect(view.object.visible).toBe(false);
  });
});
