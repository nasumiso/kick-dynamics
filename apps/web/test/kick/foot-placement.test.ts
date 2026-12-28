// T1.4-06：足モデルの配置（AC-03 の自動確認は Core の VER-C17）。ここでは、配置の結果を Three.js の物体に
// 与えたとき、接触面（+z_b 面）上の点 (s_x, s_y, L_z/2) が接触点に、+z_b 軸が接触法線 n に重なることを確かめる。
import { quat, type Vec3 } from '@kick-dynamics/physics-core';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fromThreeVector, toThreeQuaternion, toThreeVector } from '../../src/adapters/three-adapter';
import { footPose, footSurfaceRadiusOf, shankPose } from '../../src/kick/foot-placement';
import { INITIAL_KICK_STATE, toKickInput } from '../../src/kick/kick-state';
import { withAnkleInput } from '../../src/params/ankle-input';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { createFootGeometry } from '../../src/render/foot-mesh';
import { DEFAULT_SIMULATION_SETTINGS, IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';
import { WORKING_BALL, WORKING_FOOT, WORKING_GEOMETRY } from '../../src/params/working-values';
import { anglesToDirection } from '../../src/units/direction';

const TOL = 1e-12;
function expectAllClose(actual: readonly number[], expected: readonly number[]): void {
  actual.forEach((a, i) => expect(Math.abs(a - expected[i]!)).toBeLessThanOrEqual(TOL + TOL * Math.abs(expected[i]!)));
}

describe('foot placement shown in Three.js (AC-03)', () => {
  const cases: Array<{ d: Vec3; roll: number; s: readonly [number, number] }> = [
    { d: [-1, 0, 0], roll: 0, s: [0, 0] },
    { d: anglesToDirection({ azimuth: 2.4, elevation: -0.3 }), roll: 0.7, s: [0.05, -0.02] },
    { d: anglesToDirection({ azimuth: -1.1, elevation: 0.5 }), roll: -2.0, s: [-0.1, 0.04] },
  ];
  for (const { d, roll, s } of cases) {
    it(`puts the contact face on the contact point with its normal along n (d = ${d.map((x) => x.toFixed(2)).join(', ')})`, () => {
      const input = toKickInput({ ...INITIAL_KICK_STATE, contactDirection: d, footRoll: roll, footContactLocation: s });
      const pose = footPose(input, WORKING_GEOMETRY);
      if (!pose.ok) throw new Error(pose.error.message);
      const object = new THREE.Object3D();
      toThreeVector(pose.value.position, object.position);
      toThreeQuaternion(pose.value.orientation, object.quaternion);
      object.updateMatrixWorld();
      const lz = WORKING_FOOT.shape.dimensions[2];
      expectAllClose(fromThreeVector(object.localToWorld(new THREE.Vector3(s[0], s[1], lz / 2))), pose.value.contactPoint);
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion);
      expectAllClose(fromThreeVector(normal), [-d[0], -d[1], -d[2]]);
    });
  }

  it('places the foot even when the foot velocity is not approaching the ball', () => {
    const input = toKickInput({ ...INITIAL_KICK_STATE, footAzimuth: Math.PI }); // 後ろ向きに動く足
    expect(footPose(input, WORKING_GEOMETRY).ok).toBe(true);
  });
});

describe('initial foot pose with the display-only anatomical mapping (05 §5.2)', () => {
  it('points the toe (+x_b) down and faces the instep (+z_b) towards the ball at the initial input', () => {
    const pose = footPose(toKickInput(INITIAL_KICK_STATE), WORKING_GEOMETRY);
    expect(pose.ok).toBe(true);
    if (!pose.ok) return;
    const toe = quat.rotate(pose.value.orientation, [1, 0, 0]);
    const instep = quat.rotate(pose.value.orientation, [0, 0, 1]);
    [0, -1, 0].forEach((x, i) => expect(Math.abs(toe[i]! - x)).toBeLessThanOrEqual(1e-12));
    [1, 0, 0].forEach((x, i) => expect(Math.abs(instep[i]! - x)).toBeLessThanOrEqual(1e-12));
  });
});

describe('round foot surface of the area contact (05 §6.16.3, P3-D1)', () => {
  const RF = 0.3;
  const input = toKickInput({ ...INITIAL_KICK_STATE, footContactLocation: [0.06, -0.03] });

  it('keeps the foot orientation, and puts the drawn round surface in contact with the ball at the hit point', () => {
    const flat = footPose(input, WORKING_GEOMETRY);
    const round = footPose(input, WORKING_GEOMETRY, RF);
    if (!flat.ok || !round.ok) throw new Error('no pose');
    expect(round.value.orientation).toEqual(flat.value.orientation);
    expectAllClose(flat.value.hitDirection, input.contactDirection);
    expectAllClose(flat.value.facePoint, flat.value.contactPoint);
    // 描く球面の中心（足の物体座標で (0, 0, L_z/2 − R_f)）から見て、接触点は R_f、ボールの中心は R_f + R の距離にある。
    const centre = quat.rotate(round.value.orientation, [0, 0, WORKING_FOOT.shape.dimensions[2] / 2 - RF]).map((x, i) => x + round.value.position[i]!);
    const distance = (p: readonly number[]): number => Math.hypot(...p.map((x, i) => x - centre[i]!));
    expectAllClose([distance(round.value.contactPoint)], [RF]);
    expectAllClose([distance([0, WORKING_BALL.radius, 0])], [RF + WORKING_BALL.radius]);
    // 接触点はボールの表面の、実際に当たる向きにある（入力の d の点ではない）。
    expectAllClose(round.value.contactPoint, round.value.hitDirection.map((x, i) => x * WORKING_BALL.radius + [0, WORKING_BALL.radius, 0][i]!));
    expect(Math.hypot(...round.value.hitDirection.map((x, i) => x - input.contactDirection[i]!))).toBeGreaterThan(0.1);
  });

  it('equals the flat foot when the hit point is the centre of the face', () => {
    const centred = toKickInput(INITIAL_KICK_STATE);
    const flat = footPose(centred, WORKING_GEOMETRY);
    const round = footPose(centred, WORKING_GEOMETRY, RF);
    if (!flat.ok || !round.ok) throw new Error('no pose');
    expectAllClose(round.value.position, flat.value.position);
    expectAllClose(round.value.hitDirection, flat.value.hitDirection);
  });

  it('uses the radius only for the area contact with the round surface', () => {
    const radius = (...args: [Parameters<typeof withContactModel>[1], Parameters<typeof withContactModel>[3]]): number | null =>
      footSurfaceRadiusOf(withContactModel(IMPULSE_SIMULATION_SETTINGS, args[0], 'none', args[1]), DEFAULT_PARAMETER_SET);
    expect(radius('area', 'sphere')).toBe(DEFAULT_PARAMETER_SET.footSurfaceRadius.value);
    expect(radius('area', 'flat')).toBeNull();
    expect(radius('compliant', 'sphere')).toBeNull();
    expect(radius('impulse', 'sphere')).toBeNull();
  });

  it('draws the +z_b face on the sphere and leaves the other faces of the box', () => {
    const [lx, ly, lz] = WORKING_FOOT.shape.dimensions;
    const position = createFootGeometry(WORKING_FOOT.shape.dimensions, RF).getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      expect(Math.abs(x)).toBeLessThanOrEqual(lx / 2 + 1e-7);
      expect(Math.abs(y)).toBeLessThanOrEqual(ly / 2 + 1e-7);
      // 頂点は Float32 なので 1e-7 m の幅で比べる。
      if (z > -lz / 2 + 1e-6) expect(Math.abs(Math.hypot(x, y, z - (lz / 2 - RF)) - RF)).toBeLessThan(1e-7);
    }
  });
});

describe('shank shown before the kick (spec 009)', () => {
  const at = (deg: number) => {
    const kick = { ...INITIAL_KICK_STATE, footContactLocation: [0.04, -0.01] as const, anklePlantarflexion: (deg * Math.PI) / 180 };
    const pose = footPose(toKickInput(kick), WORKING_GEOMETRY);
    if (!pose.ok) throw new Error(pose.error.message);
    return { kick, foot: pose.value, parameters: withAnkleInput(DEFAULT_PARAMETER_SET, kick) };
  };

  it('is where the contact calculation starts, for every plantarflexion', () => {
    for (const deg of [30, 42, 55]) {
      const { kick, foot, parameters } = at(deg);
      const shank = shankPose(foot, kick.footModel, DEFAULT_SIMULATION_SETTINGS, parameters)!;
      const outcome = runKick(kick, parameters, DEFAULT_SIMULATION_SETTINGS);
      if (!outcome.ok) throw new Error(outcome.reason);
      const leg = outcome.result.contact!.history.leg!;
      expectAllClose(shank.position, Array.from(leg.shankPosition.slice(0, 3)));
      expectAllClose(shank.orientation, Array.from(leg.shankOrientation.slice(0, 4)));
      // 下腿の軸と足の面の法線の角が、足首の伸ばし具合になる
      const cos = quat.rotate(shank.orientation, [0, 0, 1]).reduce((sum, x, i) => sum + x * quat.rotate(foot.orientation, [0, 0, 1])[i]!, 0);
      expect((Math.acos(cos) * 180) / Math.PI).toBeCloseTo(deg, 8);
    }
  });

  it('is not shown when the leg model is not used', () => {
    const { foot, parameters } = at(42);
    expect(shankPose(foot, 'finite-mass', IMPULSE_SIMULATION_SETTINGS, parameters)).toBeNull();
    expect(shankPose(foot, 'kinematic-wall', DEFAULT_SIMULATION_SETTINGS, parameters)).toBeNull();
  });
});
