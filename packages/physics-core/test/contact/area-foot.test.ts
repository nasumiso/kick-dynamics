// VER-Q（docs/06-validation.md §4.9）のうち 8a（実測にもとづく足の形、内圧は一定）の項目：05 §6.17。
// 期待値は実装を写さず、平らな面・球面のモデル（VER-P で検証済み）との極限、重なりの体積を直線の束の交わりの長さから求める直接の
// 数値積分（Σ の積分を使わない）、保存則、鏡映から求める。
import { describe, expect, it } from 'vitest';
import { angularMomentum, linearMomentum } from '../../src/bodies/dynamics';
import type { RigidBodyState } from '../../src/bodies/types';
import {
  solveAreaContact, type AreaContactParameters, type ContactResult, type LegParameters,
} from '../../src/contact/compliant';
import { footOverlap, footShapeDistance, prepareFootShape, type FootShapeModel, type FootShapeParams } from '../../src/contact/foot-shape';
import { buildFootPartImpactSetup, buildImpactSetup, type FootPartPlacement } from '../../src/contact/setup';
import type { FootModel, ImpactSetup, KickInput } from '../../src/contact/types';
import { conjugate, fromAxisAngle, rotate, type Quat } from '../../src/math/quat';
import { add, addScaled, cross, dot, length, normalize, scale, sub, type Vec3 } from '../../src/math/vec3';
import { expectAllClose, expectClose } from '../tolerance';
import { ball, ballMass, foot, footMass, totalKineticEnergy } from './fixtures';

const PRESSURE = 88260;
const R = ball.radius;
const LZ = foot.shape.dimensions[2];
const G = 9.80665;
/** 05 §10.2 の P-46〜P-48 */
const SHAPE: FootShapeParams = {
  vertices: [[-0.025, 0.017, 0.022], [-0.011, 0.031, -0.017], [-0.011, -0.032, -0.017], [0.096, 0.028, 0.022], [0.096, -0.032, 0.022]],
  radius: 0.018,
};
/** 広く厚い板。上の面は z_b = L_z/2（平らな面 'flat' と同じ） */
const PLATE: FootShapeParams = {
  vertices: [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, LZ / 2 - 0.018].map((z): Vec3 => [x, y, z]))),
  radius: 0.018,
};
const PARTS: Record<string, FootPartPlacement> = {
  instep: { partAngle: 0, along: 0.01, around: 0.1 },
  inside: { partAngle: (80 * Math.PI) / 180, along: 0.02, around: -0.1 },
  outside: { partAngle: -Math.PI / 3, along: 0, around: 0 },
};

function model(shape: FootShapeParams): FootShapeModel {
  const r = prepareFootShape(shape);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

function params(overrides: Partial<AreaContactParameters> = {}): AreaContactParameters {
  return {
    ball, foot, gaugePressure: PRESSURE, damping: 25.5, friction: 0.5, regularizationSpeed: 0.1, timeStep: 5e-5, gravity: 0,
    maxTime: 0.1, eventTimeTolerance: 1e-10, surface: 'foot', footShape: SHAPE, overlapAzimuths: 64, ...overrides,
  };
}

function solve(setup: ImpactSetup, p: AreaContactParameters, footModel: FootModel = 'finite-mass'): ContactResult {
  const r = solveAreaContact(setup, p, footModel);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const geometry = { ball, foot, rollReferenceThreshold: 1e-6 };

function kick(overrides: Partial<KickInput> = {}): KickInput {
  return {
    contactDirection: [-0.95, -0.25, 0.18], footRollAboutNormal: -Math.PI / 2, footContactLocation: [0, 0],
    footContactPointVelocity: [18, 3, -1], footAngularVelocity: [1, -2, 4], footModel: 'finite-mass', ...overrides,
  };
}

function partSetup(part: FootPartPlacement, input = kick(), shape = SHAPE): ImpactSetup {
  const r = buildFootPartImpactSetup(input, geometry, shape, part);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

/** 線分 [lo, hi] での凸関数 f の負の区間の長さ（最小を黄金分割で探し、両側を二分法）。 */
function negativeLength(f: (z: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 45; i++) {
    const c = b - ratio * (b - a);
    const d = a + ratio * (b - a);
    if (f(c) < f(d)) b = d;
    else a = c;
  }
  const bottom = (a + b) / 2;
  if (!(f(bottom) < 0)) return 0;
  const edge = (outer: number): number => {
    if (f(outer) < 0) return outer;
    let inside = bottom;
    let outside = outer;
    for (let i = 0; i < 35; i++) {
      const m = (inside + outside) / 2;
      if (f(m) < 0) inside = m;
      else outside = m;
    }
    return inside;
  };
  return edge(hi) - edge(lo);
}

/** 重なりの体積：ボールの球を z 方向の直線の束に分け、足の中にある長さを足す（面内は格子の中点則）。 */
function directVolume(shape: FootShapeModel, center: Vec3, n: number): number {
  const cell = (2 * R) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = -R + (i + 0.5) * cell;
      const y = -R + (j + 0.5) * cell;
      const half2 = R * R - x * x - y * y;
      if (half2 <= 0) continue;
      const half = Math.sqrt(half2);
      if (footShapeDistance(shape, [center[0] + x, center[1] + y, center[2]]) > half) continue;
      sum += negativeLength((z) => footShapeDistance(shape, [center[0] + x, center[1] + y, center[2] + z]), -half, half);
    }
  }
  return sum * cell * cell;
}

/** 足の表面から h だけ押し込んだボールの中心（足の物体座標） */
function pushed(shape: FootShapeModel, from: Vec3, h: number): Vec3 {
  // from（足の外の点）から足の中心へ向かう直線の上で、距離が R − h になる点を二分法で探す
  const middle: Vec3 = [0.03, 0, 0.005];
  let outside = 0;
  let inside = 1;
  for (let i = 0; i < 60; i++) {
    const m = (outside + inside) / 2;
    if (footShapeDistance(shape, addScaled(scale(from, 1 - m), middle, m)) > R - h) outside = m;
    else inside = m;
  }
  return addScaled(scale(from, 1 - outside), middle, outside);
}

describe('VER-Q01 flat limit', () => {
  it('a wide thick plate reproduces the flat surface (A, V, action point and the whole kick)', () => {
    const plate = model(PLATE);
    for (const h of [1e-6, 0.004, 0.05, 0.1]) {
      const o = footOverlap(plate, [0.01, -0.02, LZ / 2 + R - h], R, 64);
      expectClose(o.approach, h, { relative: 0, absolute: 1e-14 });
      expectClose(o.projectedArea, Math.PI * h * (2 * R - h), { relative: 1e-9, absolute: 0 });
      expectAllClose(o.normal, [0, 0, 1], { relative: 0, absolute: 1e-12 });
      expectClose(o.pointDistance!, R - h, { relative: 0, absolute: 1e-14 });
    }
    const setup = buildImpactSetup(kick({ footContactLocation: [0.02, -0.01] }), geometry);
    if (!setup.ok) throw new Error(setup.error.message);
    const flat = solve(setup.value, params({ surface: 'flat', gravity: G }));
    const wide = solve(setup.value, params({ footShape: PLATE, gravity: G }));
    // V を積分するかどうかで打ち切りの扱いが違わないので、刻みの誤差まで一致する
    expectClose(wide.duration, flat.duration, { relative: 1e-8, absolute: 0 });
    expectAllClose(wide.ballAfter.linearVelocity, flat.ballAfter.linearVelocity, { relative: 0, absolute: 1e-8 });
    expectAllClose(wide.ballAfter.angularVelocity, flat.ballAfter.angularVelocity, { relative: 0, absolute: 1e-6 });
    expectClose(wide.area!.maxProjectedArea, flat.area!.maxProjectedArea, { relative: 1e-8, absolute: 0 });
    // 平らな面の V = π h²(R − h/3) と、時間積分した V（刻みの誤差の範囲）
    const last = flat.history.time.length - 2;
    expectClose(wide.history.area!.overlapVolume[last]!, flat.history.area!.overlapVolume[last]!, { relative: 0, absolute: 1e-11 });
  });
});

describe('VER-Q02 sphere limit', () => {
  it('a one-point core is a sphere of radius r_f: A is the lens section and the action point is on the foot surface', () => {
    for (const rf of [0.13, 0.3]) {
      const sphere = model({ vertices: [[0.01, 0.02, -0.03]], radius: rf });
      for (const h of [1e-5, 0.02, 0.08]) {
        const d = R + rf - h;
        const e = normalize([0.3, -0.5, 0.8]);
        const o = footOverlap(sphere, addScaled([0.01, 0.02, -0.03], e, d), R, 32);
        const x0 = (d * d + R * R - rf * rf) / (2 * d); // 交わりの円までの距離（定義の形）
        expectClose(o.projectedArea, Math.PI * (R * R - x0 * x0), { relative: 1e-8, absolute: 0 });
        expectAllClose(o.normal, e, { relative: 0, absolute: 1e-10 });
        // 作用点の定義は 'sphere'（交わりの円の中心）と違い、足の表面の点（05 §6.17.6）
        expectClose(o.pointDistance!, d - rf, { relative: 0, absolute: 1e-12 });
      }
    }
  });
});

describe('VER-Q03 consistency with the elastic energy', () => {
  const shape = model(SHAPE);
  // 甲・内側・外側・つま先寄りから押し込む
  const cases: Array<[string, Vec3, number]> = [
    ['instep', [0.03, 0.01, 0.4], 0.05], ['inside', [0.02, 0.4, 0.05], 0.04], ['outside', [0.05, -0.4, 0.2], 0.045], ['front', [0.4, 0.05, 0.25], 0.03],
  ];
  for (const [name, from, h] of cases) {
    it(`${name}: −∇V equals A e, from a direct volume integration`, () => {
      const center = pushed(shape, from, h);
      const o = footOverlap(shape, center, R, 1024);
      expectClose(o.approach, h, { relative: 0, absolute: 1e-12 });
      const n = 160;
      const step = 2e-3;
      const gradient = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((axis) =>
        -(directVolume(shape, addScaled(center, axis, step), n) - directVolume(shape, addScaled(center, axis, -step), n)) / (2 * step));
      // 格子（160²）と差分の幅（2 mm）の誤差の範囲（仮置き、A の 0.5 %）
      expectAllClose(gradient as unknown as Vec3, scale(o.normal, o.projectedArea), { relative: 0, absolute: 5e-3 * o.projectedArea });
    });
  }

  it('the torque on the foot is the energy gradient with respect to the foot rotation', () => {
    // 足を重心のまわりに δθ 回すと、足から見たボールの中心は −δθ × x_B だけ動く。V(δθ) の数値微分と、p に働く力 −ΔP A e のトルクを比べる
    const center = pushed(shape, [0.05, -0.4, 0.2], 0.045);
    const o = footOverlap(shape, center, R, 1024);
    const p = addScaled(center, o.normal, -o.pointDistance!);
    const torque = cross(p, scale(o.normal, -o.projectedArea)); // ΔP で割った値
    const angle = 0.02;
    const derivative = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((axis) => {
      const at = (a: number): number => directVolume(shape, rotate(fromAxisAngle(axis, -a), center), 160);
      return -(at(angle) - at(-angle)) / (2 * angle);
    });
    expectAllClose(torque, derivative as unknown as Vec3, { relative: 0, absolute: 5e-3 * o.projectedArea * length(center) });
  });
});

describe('VER-Q04 overlap volume', () => {
  for (const [name, part] of Object.entries(PARTS)) {
    it(`${name}: the integrated V matches the direct volume along the kick`, () => {
      const shape = model(SHAPE);
      const r = solve(partSetup(part), params());
      const { history } = r;
      const count = history.time.length;
      for (const i of [Math.floor(count / 4), Math.floor(count / 2), count - 1]) {
        const at3 = (c: Float64Array): Vec3 => [c[3 * i]!, c[3 * i + 1]!, c[3 * i + 2]!];
        const q: Quat = [0, 1, 2, 3].map((k) => history.footOrientation[4 * i + k]!) as unknown as Quat;
        const center = rotate(conjugate(q), sub(at3(history.ballPosition), at3(history.footPosition)));
        const direct = directVolume(shape, center, 200);
        // 許容幅は格子の誤差と N_ψ = 64 の打ち切り（仮置き、最大の体積の 0.3 %）
        expectClose(history.area!.overlapVolume[i]!, direct, { relative: 0, absolute: 3e-3 * Math.max(...history.area!.overlapVolume) });
      }
      expect(Math.abs(r.area!.volumeDrift!)).toBeLessThan(3e-3 * Math.max(...history.area!.overlapVolume));
    });
  }

  it('returns to zero without damping and friction', () => {
    const r = solve(partSetup(PARTS['instep']!), params({ damping: 0, friction: 0 }));
    const { overlapVolume } = r.history.area!;
    expect(Math.abs(overlapVolume.at(-1)!)).toBeLessThan(2e-3 * Math.max(...overlapVolume));
  });
});

describe('VER-Q05 / Q06 rotation and balances', () => {
  for (const [name, part] of Object.entries(PARTS)) {
    it(`${name}: no friction leaves the ball spin unchanged`, () => {
      const r = solve(partSetup(part), params({ friction: 0 }));
      expect(length(r.ballAfter.angularVelocity)).toBeLessThan(1e-12 * length(r.ballAfter.linearVelocity) / R);
    });

    it(`${name}: linear and angular momentum are conserved, and the energy balance closes`, () => {
      const setup = partSetup(part);
      const r = solve(setup, params());
      const total = (b: RigidBodyState, f: RigidBodyState): { p: Vec3; l: Vec3 } => ({
        p: add(linearMomentum(ballMass(), b), linearMomentum(footMass(f.orientation), f)),
        l: add(angularMomentum(ballMass(), b, [0, 0, 0]), angularMomentum(footMass(f.orientation), f, [0, 0, 0])),
      });
      const before = total(setup.ball, setup.foot);
      const after = total(r.ballAfter, r.footAfter);
      expectAllClose(after.p, before.p, { relative: 0, absolute: 1e-10 * length(before.p) });
      expectAllClose(after.l, before.l, { relative: 0, absolute: 1e-7 * length(before.l) }); // 刻み 5×10⁻⁵ s の打ち切り（仮置き）
      const e = r.energy!;
      const start = totalKineticEnergy(setup.ball, setup.foot);
      expectClose(e.kineticBefore, start, { relative: 1e-12, absolute: 0 });
      // 残ったばねのエネルギーは、直接の体積から
      expect(e.frictionWork).toBeGreaterThanOrEqual(0);
      expect(e.dampingWork).toBeGreaterThanOrEqual(0);
      expectClose(e.kineticAfter + e.dampingWork + e.frictionWork + e.residualSpringEnergy, start, { relative: 1e-6, absolute: 0 });
    });
  }

  it('the balance also closes with the leg model and gravity', () => {
    const leg: LegParameters = {
      shank: { mass: 3.16, length: 0.434, centerOfMassFromKnee: 0.4459, inertiaBody: [0.037, 0, 0, 0, 0.0387, 0, 0, 0, 0.0063] },
      ankleInFoot: [-0.08, 0, 0.04], plantarflexion: Math.PI / 3, rotationalStiffness: 200, rotationalDamping: 0,
      jointStiffness: 1e8, jointDamping: 2e4, gapThreshold: 1e-3, knee: 'free',
    };
    const r = solve(partSetup(PARTS['inside']!), params({ leg, gravity: G, timeStep: 2e-5 }));
    const e = r.energy!;
    const l = r.leg!.energy;
    const spent = e.dampingWork + e.frictionWork + e.residualSpringEnergy + l.ankleSpringEnergy + l.jointSpringEnergy + l.ankleDampingWork + l.jointDampingWork;
    expectClose(e.kineticAfter + spent - e.gravityWork, e.kineticBefore, { relative: 1e-5, absolute: 0 }); // 仮置き
  });
});

describe('VER-Q07 mirror symmetry', () => {
  it('a left foot with mirrored input gives the mirrored result', () => {
    // 右足 → 左足：ワールドの z と、足の y_b を反転する。d・v は極性ベクトル、ω は軸性ベクトル、φ・β_0・β は符号を変える（05 §6.17.5）
    const mirror = (v: Vec3): Vec3 => [v[0], v[1], -v[2]];
    const axial = (v: Vec3): Vec3 => [-v[0], -v[1], v[2]];
    const leftShape: FootShapeParams = { vertices: SHAPE.vertices.map(([x, y, z]): Vec3 => [x, -y, z]), radius: SHAPE.radius };
    // φ = 0 の y_b は +ŷ の射影で、z の鏡映では向きが変わらない。y_b を反転して右手系に戻すので φ' = π − φ
    const input = kick();
    const mirrored = kick({
      contactDirection: mirror(input.contactDirection), footContactPointVelocity: mirror(input.footContactPointVelocity),
      footAngularVelocity: axial(input.footAngularVelocity), footRollAboutNormal: Math.PI - input.footRollAboutNormal,
    });
    for (const part of Object.values(PARTS)) {
      const right = solve(partSetup(part, input), params({ gravity: G }));
      const left = solve(
        partSetup({ partAngle: -part.partAngle, along: part.along, around: -part.around }, mirrored, leftShape),
        params({ gravity: G, footShape: leftShape }),
      );
      expectClose(left.duration, right.duration, { relative: 0, absolute: 1e-9 });
      expectAllClose(left.ballAfter.linearVelocity, mirror(right.ballAfter.linearVelocity), { relative: 0, absolute: 1e-7 });
      expectAllClose(left.ballAfter.angularVelocity, axial(right.ballAfter.angularVelocity), { relative: 0, absolute: 1e-6 });
    }
  });
});

describe('VER-Q10 foot part input', () => {
  it('the part reference direction faces −d, and the posture does not depend on the place', () => {
    const d = normalize(kick().contactDirection);
    const shape = model(SHAPE);
    for (const { partAngle } of Object.values(PARTS)) {
      let posture: Quat | null = null;
      for (const [along, around] of [[0, 0], [0.05, 0.2], [-0.01, -0.3]] as const) {
        const s = partSetup({ partAngle, along, around });
        const q = s.foot.orientation;
        expectAllClose(rotate(q, [0, Math.sin(partAngle), Math.cos(partAngle)]), scale(d, -1), { relative: 0, absolute: 1e-12 });
        if (posture !== null) expectAllClose(q as unknown as Vec3, posture as unknown as Vec3, { relative: 0, absolute: 1e-15 });
        posture = q;
        // ボールは足の表面に接し（h = 0）、接触点は足の表面にある
        const local = (p: Vec3): Vec3 => rotate(conjugate(q), sub(p, s.foot.position));
        expectClose(footShapeDistance(shape, local(s.ball.position)), R, { relative: 0, absolute: 1e-12 });
        expectClose(footShapeDistance(shape, local(s.contactPoint)), 0, { relative: 0, absolute: 1e-12 });
        // 当たる場所：内側の軸の x_b = ξ の点から、角度 β_0 + β の向き
        const place = local(s.contactPoint);
        expectClose(place[0], along, { relative: 0, absolute: 1e-12 });
        const t = (along - (-0.047 / 3)) / (0.096 - (-0.047 / 3));
        const axis: Vec3 = [along, 0.016 / 3 + t * (-0.002 - 0.016 / 3), -0.004 + t * (0.022 + 0.004)];
        const radial = sub(place, axis);
        expectAllClose(normalize(radial), [0, Math.sin(partAngle + around), Math.cos(partAngle + around)], { relative: 0, absolute: 1e-10 });
      }
    }
  });

  it('with the part angle 0 the posture equals the flat one, and the contact point velocity is the input', () => {
    const flat = buildImpactSetup(kick(), geometry);
    if (!flat.ok) throw new Error(flat.error.message);
    const s = partSetup({ partAngle: 0, along: 0.03, around: 0.2 });
    expectAllClose(s.foot.orientation as unknown as Vec3, flat.value.foot.orientation as unknown as Vec3, { relative: 0, absolute: 1e-15 });
    const arm = sub(s.contactPoint, s.foot.position);
    expectAllClose(add(s.foot.linearVelocity, cross(s.foot.angularVelocity, arm)), kick().footContactPointVelocity, { relative: 0, absolute: 1e-12 });
    expect(dot(s.contactNormal, kick().footContactPointVelocity)).toBeGreaterThan(0);
  });
});

describe('VER-Q11 convergence', () => {
  it('the azimuth count and the time step converge separately', () => {
    const setup = partSetup(PARTS['inside']!);
    const velocity = (azimuths: number, timeStep: number): Vec3 => solve(setup, params({ overlapAzimuths: azimuths, timeStep })).ballAfter.linearVelocity;
    const fineAngle = velocity(512, 5e-5);
    expect(length(sub(velocity(32, 5e-5), fineAngle))).toBeLessThan(0.02);
    expect(length(sub(velocity(64, 5e-5), fineAngle))).toBeLessThan(0.01);
    const fineStep = velocity(64, 5e-6);
    expect(length(sub(velocity(64, 2e-5), fineStep))).toBeLessThan(1e-3);
  });
});

describe('VER-Q12 errors', () => {
  const setup = partSetup(PARTS['instep']!);
  const code = (r: ReturnType<typeof solveAreaContact>): string => (r.ok ? 'ok' : r.error.code);

  it('rejects invalid shapes and azimuth counts', () => {
    const planar: Vec3[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]];
    for (const footShape of [
      undefined, { ...SHAPE, radius: 0 }, { ...SHAPE, radius: Number.NaN }, { ...SHAPE, vertices: [] }, { ...SHAPE, vertices: planar },
      { ...SHAPE, vertices: [[Number.NaN, 0, 0] as Vec3] },
    ]) {
      const { footShape: _omitted, ...rest } = params();
      expect(code(solveAreaContact(setup, footShape === undefined ? rest : { ...rest, footShape }, 'finite-mass'))).toBe('invalid-parameter');
    }
    for (const overlapAzimuths of [0, 6, 33, 64.5, Number.NaN, 1e5]) {
      expect(code(solveAreaContact(setup, params({ overlapAzimuths }), 'finite-mass'))).toBe('invalid-parameter');
    }
  });

  it('rejects a place outside the foot and a receding velocity', () => {
    const build = (part: Partial<FootPartPlacement>, input = kick()): string => {
      const r = buildFootPartImpactSetup(input, geometry, SHAPE, { ...PARTS['instep']!, ...part });
      return r.ok ? 'ok' : r.error.code;
    };
    expect(build({ along: 0.12 })).toBe('invalid-input');
    expect(build({ along: -0.05 })).toBe('invalid-input');
    expect(build({ around: Number.NaN })).toBe('invalid-input');
    expect(build({}, kick({ footContactPointVelocity: [-10, 0, 0] }))).toBe('separating-input');
  });

  it('returns contact-unstable when the ball is pushed to its radius', () => {
    expect(code(solveAreaContact(setup, params({ gaugePressure: 1e3, damping: 0 }), 'finite-mass'))).toBe('contact-unstable');
  });

  it('returns contact-unstable when the foot is swallowed by the ball', () => {
    // 足の物体座標でボールを直接置く：小さい足（四面体、大きさ 1 cm）が丸ごとボールの球に入ると、球面と交わらない
    const small: FootShapeParams = { vertices: [[0, 0, 0], [0.01, 0, 0], [0, 0.01, 0], [0, 0, 0.01]], radius: 0.001 };
    const swallowed: ImpactSetup = {
      ...setup, ball: { ...setup.ball, position: [0.05, 0, 0] }, foot: { ...setup.foot, position: [0, 0, 0], orientation: [0, 0, 0, 1], linearVelocity: [10, 0, 0], angularVelocity: [0, 0, 0] },
    };
    expect(code(solveAreaContact(swallowed, params({ footShape: small }), 'finite-mass'))).toBe('contact-unstable');
  });
});

describe('VER-Q14 several boundaries on one meridian', () => {
  it('counts the band where a thin plate crosses the ball with both faces', () => {
    // 厚さ 2 r_f + δ の薄い板にボールが深く入り、板の裏へ出る：球帯の射影の面積は π(a_表² − a_裏²)
    const half = 0.005;
    const rf = 0.01;
    const plate = model({ vertices: [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-half, half].map((z): Vec3 => [x, y, z]))), radius: rf });
    const thickness = 2 * (half + rf);
    for (const h of [0.02, 0.05, 0.09]) {
      const o = footOverlap(plate, [0, 0, half + rf + R - h], R, 32);
      const section = (x: number): number => Math.PI * Math.max(R * R - x * x, 0);
      const back = R - h + thickness; // 裏の面までの距離
      expectClose(o.projectedArea, section(R - h) - (back < R ? section(back) : 0), { relative: 1e-9, absolute: 0 });
      expectAllClose(o.normal, [0, 0, 1], { relative: 0, absolute: 1e-10 });
    }
  });
});
