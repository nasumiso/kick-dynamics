// 打点と足の移動方向の関係（spec 003 §3、AC-U02〜AC-U04、AC-U06）。
import type { Vec3 } from '@kick-dynamics/physics-core';
import { buildImpactSetup } from '@kick-dynamics/physics-core';
import { describe, expect, it } from 'vitest';
import {
  clampHit, directionFromHit, directionTowardContact, footFrame, HIT_LIMIT, hitOffset, turnAim, withinHitLimit,
} from '../../src/kick/contact-frame';
import { INITIAL_KICK_STATE, KICK_INPUT_RANGES, toKickInput } from '../../src/kick/kick-state';
import { WORKING_GEOMETRY } from '../../src/params/working-values';
import { anglesToDirection } from '../../src/units/direction';
import { degToRad } from '../../src/units/units';

const range = KICK_INPUT_RANGES.footElevation;
const dot = (x: Vec3, y: Vec3): number => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
const angles = (psiDeg: number, thetaDeg: number) => ({ azimuth: degToRad(psiDeg), elevation: degToRad(thetaDeg) });

/** 方向の格子（ψ −180〜180°、θ −45〜60°） */
const directionGrid = [-180, -120, -60, -15, 0, 30, 90, 150].flatMap((psi) => [-45, -10, 0, 10, 35, 60].map((theta) => angles(psi, theta)));
/** 打点の格子（パッドの円の内側。選べない縁も含む） */
const hitGrid = [-0.98, -0.6, -0.2, 0, 0.3, 0.7, 0.98].flatMap((a) => [-0.98, -0.5, 0, 0.4, 0.98].map((b) => [a, b] as const))
  .filter(([a, b]) => Math.hypot(a, b) <= 1);

describe('pad frame (view along the foot direction)', () => {
  it('is orthonormal, with r = +z (screen right) and horizontal', () => {
    expect(footFrame(angles(0, 0)).r[2]).toBeCloseTo(1, 12);
    for (const dir of directionGrid) {
      const { f, r, u } = footFrame(dir);
      expect(dot(f, r)).toBeCloseTo(0, 12);
      expect(dot(f, u)).toBeCloseTo(0, 12);
      expect(dot(r, u)).toBeCloseTo(0, 12);
      expect(dot(u, u)).toBeCloseTo(1, 12);
      expect(r[1]).toBeCloseTo(0, 12);
      expect(u[1]).toBeGreaterThan(0);
    }
  });

  it('round-trips (a, b) → d → (a, b) and gives a unit d (AC-U03)', () => {
    for (const dir of directionGrid) {
      const frame = footFrame(dir);
      for (const [a, b] of hitGrid) {
        const d = directionFromHit(a, b, frame);
        expect(Math.hypot(...d)).toBeCloseTo(1, 12);
        expect(hitOffset(d, frame)[0]).toBeCloseTo(a, 12);
        expect(hitOffset(d, frame)[1]).toBeCloseTo(b, 12);
      }
    }
  });

  it('puts the contact straight behind the ball along the foot direction at the pad center', () => {
    for (const dir of directionGrid) {
      const f = anglesToDirection(dir);
      const d = directionFromHit(0, 0, footFrame(dir));
      expect(dot(d, f)).toBeCloseTo(-1, 12);
    }
  });
});

describe('selectable range (AC-U02)', () => {
  it('makes the foot approach the ball for every hit after clamping', () => {
    for (const dir of directionGrid) {
      for (const [a, b] of hitGrid) {
        const hit = clampHit(a, b);
        const d = directionFromHit(hit[0], hit[1], footFrame(dir));
        expect(withinHitLimit(d, anglesToDirection(dir))).toBe(true);
        const input = toKickInput({ ...INITIAL_KICK_STATE, contactDirection: d, footAzimuth: dir.azimuth, footElevation: dir.elevation });
        expect(buildImpactSetup(input, WORKING_GEOMETRY).ok).toBe(true);
      }
    }
  });

  it('keeps hits inside the limit and moves others to the edge in the same direction', () => {
    expect(clampHit(0.1, -0.2)).toEqual([0.1, -0.2]);
    const [a, b] = clampHit(3, 4);
    expect(a).toBeCloseTo(0.6 * HIT_LIMIT, 12);
    expect(b).toBeCloseTo(0.8 * HIT_LIMIT, 12);
  });
});

describe('turn aim (AC-U03, AC-U04)', () => {
  it('keeps the hit on the pad and turns the contact point with ψ and θ', () => {
    for (const from of directionGrid) {
      for (const [x, y] of hitGrid) {
        const [a, b] = clampHit(x, y);
        const d = directionFromHit(a, b, footFrame(from));
        for (const to of [angles(-180, -45), angles(-75, 60), angles(0, 0), angles(179, 20)]) {
          const next = turnAim({ angles: from, d }, to, range);
          const hit = hitOffset(next.d, footFrame(next.angles));
          expect(hit[0]).toBeCloseTo(a, 9);
          expect(hit[1]).toBeCloseTo(b, 9);
          expect(Math.hypot(...next.d)).toBeCloseTo(1, 12);
          expect(dot(anglesToDirection(next.angles), anglesToDirection(to))).toBeCloseTo(1, 12);
          expect(withinHitLimit(next.d, anglesToDirection(next.angles))).toBe(true);
        }
      }
    }
  });

  it('stops θ at its input range', () => {
    const aim = { angles: angles(0, 10), d: directionFromHit(0, 0, footFrame(angles(0, 10))) };
    expect(turnAim(aim, angles(0, 80), range).angles.elevation).toBe(range.max);
    expect(turnAim(aim, angles(0, -80), range).angles.elevation).toBe(range.min);
  });
});

describe('direction toward contact (AC-U06)', () => {
  it('keeps the current direction when it is within the limit', () => {
    expect(directionTowardContact([-1, 0, 0], angles(20, 10), range)).toEqual(angles(20, 10));
  });

  it('pulls the direction inside the limit for any clicked contact point', () => {
    const contacts: Vec3[] = [[1, 0, 0], [0, 0, 1], [0, 1, 0], [0, -1, 0], [0.6, 0.8, 0], [-0.3, -0.9, 0.3]];
    for (const raw of contacts) {
      const l = Math.hypot(...raw);
      const d: Vec3 = [raw[0] / l, raw[1] / l, raw[2] / l];
      for (const current of directionGrid) {
        const result = directionTowardContact(d, current, range);
        expect(withinHitLimit(d, anglesToDirection(result))).toBe(true);
        expect(result.elevation).toBeGreaterThanOrEqual(range.min - 1e-12);
        expect(result.elevation).toBeLessThanOrEqual(range.max + 1e-12);
      }
    }
  });
});
