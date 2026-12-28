// spec 006 §4（U2-02）：足の接触面の移動ハンドル。ドラッグ量 → (s_x, s_y) の変換、範囲の制限、
// (s_x, s_y) だけを変えると、ボールとの接触点は動かず足が接触面に沿って動くこと（AC-U2-03）。
import type { Vec3 } from '@kick-dynamics/physics-core';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { footPose } from '../../src/kick/foot-placement';
import { INITIAL_KICK_STATE, toKickInput } from '../../src/kick/kick-state';
import { WORKING_FOOT, WORKING_GEOMETRY } from '../../src/params/working-values';
import { axisDragDistance, clampFaceLocation, footTravelRatio, moveFoot } from '../../src/render/move-handles';

const dims = WORKING_FOOT.shape.dimensions;

describe('move handle (spec 006 §4)', () => {
  it('converts the mouse motion along the arrow on screen to metres, and ignores the motion across it', () => {
    expect(axisDragDistance([100, 0], [1000, 0])).toBeCloseTo(0.1, 12);
    expect(axisDragDistance([0, 80], [1000, 0])).toBe(0);
    expect(axisDragDistance([30, 40], [600, 800])).toBeCloseTo(0.05, 12);
    // 矢印が視線の向きに重なる（画面上でほとんど動かない）ときは動かさない。
    expect(axisDragDistance([100, 100], [10, 0])).toBe(0);
  });

  it('moves the foot: moving the foot by Δ changes the face location by −Δ (option (a))', () => {
    expect(moveFoot([0.01, -0.005], 0.02, 0.001)).toEqual([0.01 - 0.02, -0.005 - 0.001]);
  });

  it('keeps the face location within the slider range and rounds it to 1 mm', () => {
    const maxX = Math.round(dims[0] * 500) - 1;
    const maxY = Math.round(dims[1] * 500) - 1;
    expect(clampFaceLocation([1, -1], dims)).toEqual([maxX / 1000, -maxY / 1000]);
    expect(clampFaceLocation([0.01234, -0.00449], dims)).toEqual([0.012, -0.004]);
    expect(Object.is(clampFaceLocation([-0.0001, 0], dims)[0], -0)).toBe(false); // JSON の往復のため −0 にしない
  });

  it('slides the foot along its contact face and keeps the contact point on the ball (AC-U2-03)', () => {
    const before = footPose(toKickInput(INITIAL_KICK_STATE), WORKING_GEOMETRY);
    const after = footPose(toKickInput({ ...INITIAL_KICK_STATE, footContactLocation: [0.03, -0.01] }), WORKING_GEOMETRY);
    if (!before.ok || !after.ok) throw new Error('foot pose failed');
    expect(after.value.contactPoint).toEqual(before.value.contactPoint);
    expect(after.value.orientation).toEqual(before.value.orientation);
    const q = new THREE.Quaternion(...(before.value.orientation as unknown as [number, number, number, number]));
    const axis = (v: Vec3): THREE.Vector3 => new THREE.Vector3(...v).applyQuaternion(q);
    const move = new THREE.Vector3(...after.value.position).sub(new THREE.Vector3(...before.value.position));
    // 足は −0.03 x_b + 0.01 y_b だけ動き、法線 z_b の向きには動かない。
    expect(move.dot(axis([1, 0, 0]))).toBeCloseTo(-0.03, 12);
    expect(move.dot(axis([0, 1, 0]))).toBeCloseTo(0.01, 12);
    expect(move.dot(axis([0, 0, 1]))).toBeCloseTo(0, 12);
  });

  it('follows the mouse on the round foot surface: the foot moves by travelRatio per unit of face location (P3-D1)', () => {
    const RF = 0.3;
    const pose = (s: readonly [number, number]) => {
      const p = footPose(toKickInput({ ...INITIAL_KICK_STATE, footContactLocation: s }), WORKING_GEOMETRY, RF);
      if (!p.ok) throw new Error(p.error.message);
      return p.value;
    };
    const ratio = footTravelRatio(WORKING_GEOMETRY.ball.radius, RF);
    const start = [0.03, 0.01] as const;
    const delta = [0.02, -0.015] as const;
    const before = pose(start);
    const after = pose(moveFoot(start, delta[0], delta[1], ratio));
    const q = new THREE.Quaternion(...before.orientation);
    const moved = new THREE.Vector3(...after.position).sub(new THREE.Vector3(...before.position));
    expect(moved.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(q))).toBeCloseTo(delta[0], 12);
    expect(moved.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(q))).toBeCloseTo(delta[1], 12);
    expect(footTravelRatio(WORKING_GEOMETRY.ball.radius, null)).toBe(1);
  });
});
