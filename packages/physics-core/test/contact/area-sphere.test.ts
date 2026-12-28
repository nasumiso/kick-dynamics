// VER-P（docs/06-validation.md §4.8）のうち 3b（足の面が球面の一部、'sphere'）の項目：面接触（05 §6.16）。
// 期待値は実装を写さず、2 つの球の重なりの体積の定義の形（レンズの公式）と交わりの円の定義の形（x_0 = (d² + R² − R_f²)/(2d)、
// a² = R² − x_0²）、足の姿勢から独立に求めたエネルギーの数値微分、保存則、平らな面（VER-P の 3a で検証済み）との極限から求める。
import { describe, expect, it } from 'vitest';
import { angularMomentum, kineticEnergy } from '../../src/bodies/dynamics';
import type { RigidBodyState } from '../../src/bodies/types';
import { solveAreaContact, type AreaContactParameters, type ContactResult, type LegParameters } from '../../src/contact/compliant';
import { buildCurvedImpactSetup, buildImpactSetup } from '../../src/contact/setup';
import type { FootModel, ImpactSetup, KickInput } from '../../src/contact/types';
import { conjugate, fromAxisAngle, multiply as quatMultiply, rotate, type Quat } from '../../src/math/quat';
import { add, cross, dot, length, scale, sub, type Vec3 } from '../../src/math/vec3';
import { expectAllClose, expectClose } from '../tolerance';
import { ball, ballMass, foot, footMass, footPose, makeSetup } from './fixtures';
import type { Mat3 } from '../../src/math/mat3';

const PRESSURE = 88260;
const DAMPING = 25.5;
const EVENT_TOLERANCE = 1e-9;
const G = 9.80665;
const R = ball.radius;
const LZ = foot.shape.dimensions[2];
const RF = 0.3;

function params(overrides: Partial<AreaContactParameters> = {}): AreaContactParameters {
  return {
    ball, foot, gaugePressure: PRESSURE, damping: DAMPING, friction: 0.5, regularizationSpeed: 0.1,
    timeStep: 1e-6, gravity: 0, maxTime: 0.1, eventTimeTolerance: EVENT_TOLERANCE, surface: 'sphere', footSurfaceRadius: RF, ...overrides,
  };
}

function solve(setup: ImpactSetup, p: AreaContactParameters, model: FootModel = 'finite-mass'): ContactResult {
  const r = solveAreaContact(setup, p, model);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const geometry = { ball, foot, rollReferenceThreshold: 1e-6 };

/** 斜め・偏心のキックの入力（足の面の中心からずらして当てる）。 */
function kick(location: readonly [number, number], overrides: Partial<KickInput> = {}): KickInput {
  return {
    contactDirection: [-0.95, -0.25, 0.18], footRollAboutNormal: -Math.PI / 2, footContactLocation: location,
    footContactPointVelocity: [22, 3, 2], footAngularVelocity: [1, -2, 4], footModel: 'finite-mass', ...overrides,
  };
}

function curvedSetup(input: KickInput, rf = RF): ImpactSetup {
  const r = buildCurvedImpactSetup(input, geometry, rf);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

/** 2 つの球（半径 R と R_f、中心の距離 d）の重なりの体積の定義の形（レンズの公式）。 */
function lensVolume(rf: number, d: number): number {
  const h = R + rf - d;
  if (!(h > 0)) return 0;
  return Math.PI * h * h * (d * d + 2 * d * (R + rf) - 3 * (R - rf) ** 2) / (12 * d);
}

/** 曲率の中心 C_f = x_A + q_A (0, 0, L_z/2 − R_f)（05 §6.16.1 の 3）。 */
const curvatureCenter = (xA: Vec3, qA: Quat, rf: number): Vec3 => add(xA, rotate(qA, [0, 0, LZ / 2 - rf]));

const vecAt = (column: Float64Array, i: number): Vec3 => [column[3 * i]!, column[3 * i + 1]!, column[3 * i + 2]!];
const quatAt = (column: Float64Array, i: number): Quat => [column[4 * i]!, column[4 * i + 1]!, column[4 * i + 2]!, column[4 * i + 3]!];

describe('VER-P01 geometry (sphere)', () => {
  for (const rf of [0.2, 0.3, 1.0]) {
    it(`R_f = ${rf} m：a² and x_0 match the definition forms, and dV/dh = π a²`, () => {
      const r = solve(curvedSetup(kick([0.03, -0.02]), rf), params({ damping: 0, friction: 0, footSurfaceRadius: rf }));
      const { history } = r;
      for (let i = 1; i < history.time.length - 1; i += 600) {
        const xA = vecAt(history.footPosition, i);
        const qA = quatAt(history.footOrientation, i);
        const xB = vecAt(history.ballPosition, i);
        const d = length(sub(xB, curvatureCenter(xA, qA, rf)));
        const h = history.approach[i]!;
        expectClose(h, R + rf - d, { relative: 0, absolute: 1e-14 });
        const x0 = (d * d + R * R - rf * rf) / (2 * d);
        const a = history.area!.contactRadius![i]!;
        expectClose(a * a, R * R - x0 * x0, { relative: 1e-9, absolute: 1e-15 });
        // 作用点 p は交わりの円の中心 x_B − x_0 e
        const e = vecAt(history.area!.normal, i);
        expectAllClose(vecAt(history.contactPoint, i), add(xB, scale(e, -x0)), { relative: 0, absolute: 1e-12 });
        const step = 1e-7;
        const dVdh = (lensVolume(rf, d - step) - lensVolume(rf, d + step)) / (2 * step);
        expectClose(Math.PI * a * a, dVdh, { relative: 1e-6, absolute: 0 });
      }
    });
  }
});

/** U = ΔP V（足の姿勢・位置から独立に求める）。 */
function elasticEnergy(rf: number, xB: Vec3, xA: Vec3, qA: Quat): number {
  return PRESSURE * lensVolume(rf, length(sub(xB, curvatureCenter(xA, qA, rf))));
}

describe('VER-P02 energy gradient (sphere)', () => {
  it('the elastic force is −∂U/∂x_B along e, and the foot force and torque are the gradients for the foot', () => {
    const r = solve(curvedSetup(kick([0.05, 0.03])), params({ damping: 0, friction: 0 }));
    const { history } = r;
    const e = 1e-7;
    const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let i = 200; i < history.time.length - 200; i += 900) {
      const xB = vecAt(history.ballPosition, i);
      const xA = vecAt(history.footPosition, i);
      const qA = quatAt(history.footOrientation, i);
      const force = scale(vecAt(history.area!.normal, i), history.normalForce[i]!);
      const size = Math.hypot(...force);
      const ballGradient = axes.map((k) => -(elasticEnergy(RF, add(xB, scale(k, e)), xA, qA) - elasticEnergy(RF, sub(xB, scale(k, e)), xA, qA)) / (2 * e));
      expectAllClose(force, ballGradient, { relative: 1e-6, absolute: 1e-6 * size });
      const footGradient = axes.map((k) => -(elasticEnergy(RF, xB, add(xA, scale(k, e)), qA) - elasticEnergy(RF, xB, sub(xA, scale(k, e)), qA)) / (2 * e));
      expectAllClose(scale(force, -1), footGradient, { relative: 1e-6, absolute: 1e-6 * size });
      const turned = (k: Vec3, angle: number): Quat => quatMultiply(fromAxisAngle(k, angle), qA);
      const torqueFromEnergy = axes.map((k) => -(elasticEnergy(RF, xB, xA, turned(k, e)) - elasticEnergy(RF, xB, xA, turned(k, -e))) / (2 * e));
      const torque = cross(sub(vecAt(history.contactPoint, i), xA), scale(force, -1));
      expectAllClose(torque, torqueFromEnergy, { relative: 1e-6, absolute: 1e-7 * size });
    }
  });
});

describe('VER-P05 limit of zero curvature', () => {
  it('as R_f grows, the result approaches the flat surface (s = (0, 0), friction and a rotating foot)', () => {
    const input = kick([0, 0]);
    const flatSetup = buildImpactSetup(input, geometry);
    if (!flatSetup.ok) throw new Error(flatSetup.error.message);
    const flat = solve(flatSetup.value, params({ surface: 'flat', gravity: G }));
    const diffs = [10, 100, 1000, 10000].map((rf) => {
      const r = solve(curvedSetup(input, rf), params({ footSurfaceRadius: rf, gravity: G }));
      return Math.hypot(...sub(r.ballAfter.linearVelocity, flat.ballAfter.linearVelocity))
        + R * Math.hypot(...sub(r.ballAfter.angularVelocity, flat.ballAfter.angularVelocity));
    });
    for (let i = 1; i < diffs.length; i++) expect(diffs[i]!).toBeLessThan(diffs[i - 1]!);
    // 差はおよそ 1/R_f で小さくなる（仮置きの判定：10 倍ごとに 1/5 未満）
    for (let i = 1; i < diffs.length; i++) expect(diffs[i]! / diffs[i - 1]!).toBeLessThan(0.2);
  });
});

describe('VER-P06 the normal force does not spin the ball (sphere)', () => {
  it('μ = 0 with an off-center hit leaves the ball angular velocity unchanged', () => {
    const setup = curvedSetup(kick([0.08, -0.03]));
    const spinning: ImpactSetup = { ...setup, ball: { ...setup.ball, angularVelocity: [3, -1, 2] } };
    const r = solve(spinning, params({ friction: 0, gravity: G }));
    expectAllClose(r.ballAfter.angularVelocity, [3, -1, 2], { relative: 0, absolute: 1e-12 });
  });
});

function totalKinetic(b: RigidBodyState, f: RigidBodyState): number {
  return kineticEnergy(ballMass(), b) + kineticEnergy(footMass(f.orientation), f);
}

describe('VER-P07〜P10 conservation and balance (sphere, without the leg)', () => {
  const setup = () => curvedSetup(kick([0.05, 0.03]));

  it('P07：momentum', () => {
    const s = setup();
    const r = solve(s, params({ gravity: G }));
    const gravityImpulse = (m: number): Vec3 => [0, -m * G * r.duration, 0];
    expectAllClose(scale(sub(r.ballAfter.linearVelocity, s.ball.linearVelocity), ball.mass), add(r.impulse, gravityImpulse(ball.mass)), { relative: 1e-10, absolute: 1e-9 });
    const momentum = (b: RigidBodyState, f: RigidBodyState) => add(scale(b.linearVelocity, ball.mass), scale(f.linearVelocity, foot.mass));
    expectAllClose(sub(momentum(r.ballAfter, r.footAfter), momentum(s.ball, s.foot)), gravityImpulse(ball.mass + foot.mass), { relative: 1e-10, absolute: 1e-9 });
  });

  it('P08：angular momentum about a fixed point (g = 0)', () => {
    const s = setup();
    const r = solve(s, params());
    const origin: Vec3 = [0, 0, 0];
    const total = (b: RigidBodyState, f: RigidBodyState) => add(angularMomentum(ballMass(), b, origin), angularMomentum(footMass(f.orientation), f, origin));
    expectAllClose(total(r.ballAfter, r.footAfter), total(s.ball, s.foot), { relative: 1e-9, absolute: 1e-9 });
  });

  it('P09：kinetic energy is restored (c = 0, μ = 0, g = 0)', () => {
    const s = setup();
    const r = solve(s, params({ damping: 0, friction: 0 }));
    expect(r.endReason).toBe('separation');
    expectClose(totalKinetic(r.ballAfter, r.footAfter), totalKinetic(s.ball, s.foot), { relative: 1e-9, absolute: 0 });
  });

  it('P10：ΔT = −W_damping − W_friction − ΔP V(max(h(t_c), 0)) + W_gravity', () => {
    const s = setup();
    const r = solve(s, params({ gravity: G }));
    const e = r.energy!;
    expect(e.dampingWork).toBeGreaterThan(0);
    expect(e.frictionWork).toBeGreaterThan(0);
    const last = r.history.time.length - 1;
    const xA = vecAt(r.history.footPosition, last);
    const qA = quatAt(r.history.footOrientation, last);
    expectClose(e.residualSpringEnergy, elasticEnergy(RF, r.ballAfter.position, xA, qA), { relative: 1e-9, absolute: 1e-15 });
    const before = totalKinetic(s.ball, s.foot);
    const after = totalKinetic(r.ballAfter, r.footAfter);
    expectClose(after, before - e.dampingWork - e.frictionWork - e.residualSpringEnergy + e.gravityWork, { relative: 1e-8, absolute: 0 });
  });
});

describe('VER-P11 the impact setup of the sphere surface (05 §6.16.3)', () => {
  for (const location of [[0.05, 0.03], [-0.1, 0.04], [0.12, -0.045]] as const) {
    it(`s = (${location[0]}, ${location[1]})：h = 0 at t = 0, e is the surface normal, and ∠(e, −d) = asin(|s|/R_f)`, () => {
      const input = kick(location);
      const s = curvedSetup(input);
      const d = scale(input.contactDirection, 1 / length(input.contactDirection));
      // 足の姿勢は平らな面の衝突直前の状態と同じ（d・φ が足の姿勢を決める）
      const flat = buildImpactSetup(input, geometry);
      if (!flat.ok) throw new Error(flat.error.message);
      expectAllClose(s.foot.orientation, flat.value.foot.orientation, { relative: 0, absolute: 0 });
      const center = curvatureCenter(s.foot.position, s.foot.orientation, RF);
      expectClose(length(sub(s.ball.position, center)), R + RF, { relative: 1e-14, absolute: 0 });
      // 当たる点は球面の上で、足の面への射影が (s_x, s_y)
      const local = rotate(conjugate(s.foot.orientation), sub(s.contactPoint, s.foot.position));
      expectClose(local[0], location[0], { relative: 0, absolute: 1e-14 });
      expectClose(local[1], location[1], { relative: 0, absolute: 1e-14 });
      expectClose(length(sub(s.contactPoint, center)), RF, { relative: 1e-14, absolute: 0 });
      const angle = Math.acos(Math.min(1, dot(s.contactNormal, scale(d, -1))));
      expectClose(angle, Math.asin(Math.hypot(...location) / RF), { relative: 1e-9, absolute: 1e-12 });
      // 足の重心の速度：v_A = v_A^p − ω_A × r_A
      expectAllClose(add(s.foot.linearVelocity, cross(s.foot.angularVelocity, sub(s.contactPoint, s.foot.position))), input.footContactPointVelocity, { relative: 1e-14, absolute: 1e-13 });
      const r = solve(s, params());
      expectClose(r.history.approach[0]!, 0, { relative: 0, absolute: 1e-15 });
    });
  }

  it('s = (0, 0) gives exactly the flat setup', () => {
    const input = kick([0, 0]);
    const flat = buildImpactSetup(input, geometry);
    if (!flat.ok) throw new Error(flat.error.message);
    const s = curvedSetup(input);
    expectAllClose(s.foot.position, flat.value.foot.position, { relative: 0, absolute: 1e-15 });
    expectAllClose(s.contactNormal, flat.value.contactNormal, { relative: 0, absolute: 1e-15 });
    expectAllClose(s.foot.linearVelocity, flat.value.foot.linearVelocity, { relative: 0, absolute: 1e-14 });
  });
});

/** 平面 z = 0 についての鏡映（compliant.test.ts の VER-K11 と同じ）。 */
function mirrorState(s: RigidBodyState): RigidBodyState {
  const [x, y, z, w] = s.orientation;
  return {
    position: [s.position[0], s.position[1], -s.position[2]],
    linearVelocity: [s.linearVelocity[0], s.linearVelocity[1], -s.linearVelocity[2]],
    angularVelocity: [-s.angularVelocity[0], -s.angularVelocity[1], s.angularVelocity[2]],
    orientation: [-x, -y, z, w],
  };
}

describe('VER-P12 mirror symmetry (sphere)', () => {
  it('mirrored input gives the mirrored result (the sphere surface is symmetric in y_b)', () => {
    const setup = curvedSetup(kick([0.05, 0.03]));
    const footMirrored = mirrorState(setup.foot);
    const mirrored: ImpactSetup = {
      ball: mirrorState(setup.ball), foot: { ...footMirrored, orientation: quatMultiply(footMirrored.orientation, [1, 0, 0, 0]) },
      contactPoint: [setup.contactPoint[0], setup.contactPoint[1], -setup.contactPoint[2]],
      contactNormal: [setup.contactNormal[0], setup.contactNormal[1], -setup.contactNormal[2]],
    };
    const a = solve(setup, params({ gravity: G }));
    const b = solve(mirrored, params({ gravity: G }));
    const expected = mirrorState(a.ballAfter);
    expectAllClose(b.ballAfter.linearVelocity, expected.linearVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectAllClose(b.ballAfter.angularVelocity, expected.angularVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectClose(b.duration, a.duration, { relative: 0, absolute: 2 * EVENT_TOLERANCE });
  });
});

describe('VER-P14 errors (sphere)', () => {
  it('(b) R_f out of range is invalid-parameter (R_f > R and R_f ≥ (h_d² + L_z²)/(2L_z) ≈ 0.161 m)', () => {
    const setup = curvedSetup(kick([0, 0]));
    for (const rf of [Number.NaN, 0.1, 0.16]) {
      const r = solveAreaContact(setup, params({ footSurfaceRadius: rf }), 'finite-mass');
      expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
    }
    expect(solveAreaContact(setup, params({ footSurfaceRadius: 0.162 }), 'finite-mass').ok).toBe(true);
  });

  it('(f) the approach condition uses e: a swing that approaches the flat face but not the curved point is separating-input', () => {
    // 当たる点の法線 e は −d から傾いている。足の速度を、−d には近づくが e には近づかない向きにする
    const location: [number, number] = [0.1, 0];
    const base = kick(location);
    const s = curvedSetup(base);
    const n = scale(base.contactDirection, -1 / length(base.contactDirection));
    const e = s.contactNormal;
    // v = n − (n·e)/(e·e) e − ε e ：v·e < 0、v·n = 1 − (n·e)² − ε (n·e) > 0
    const v = sub(sub(n, scale(e, dot(n, e))), scale(e, 1e-3));
    expect(dot(v, n)).toBeGreaterThan(0);
    expect(dot(v, e)).toBeLessThan(0);
    const input = { ...base, footContactPointVelocity: scale(v, 10), footAngularVelocity: [0, 0, 0] as Vec3 };
    const r = buildCurvedImpactSetup(input, geometry, RF);
    expect(r.ok ? null : r.error.code).toBe('separating-input');
    expect(buildImpactSetup(input, geometry).ok).toBe(true);
  });
});

describe('VER-P18 effect of the curvature (record)', () => {
  it('with the same foot pose and swing, hitting off the face center tilts the launch direction', () => {
    // 正面（d = −x̂、φ = 0 で y_b は上向き）、足の振り v_A^p = (20, 0, 0) m/s、ω_A = 0 のまま、s_y を ±3 cm にする。
    // 足の回転の応答を除くため、無限質量の足（一定の速度で動く、先行調査メモの試算と同じ）で比べる。数値は 06 §4.8 の記録
    const elevation = (surface: 'flat' | 'sphere', sy: number, dt = 1e-6) => {
      const input = kick([0, sy], { contactDirection: [-1, 0, 0], footRollAboutNormal: 0, footContactPointVelocity: [20, 0, 0], footAngularVelocity: [0, 0, 0] });
      const setup = surface === 'flat' ? buildImpactSetup(input, geometry) : buildCurvedImpactSetup(input, geometry, RF);
      if (!setup.ok) throw new Error(setup.error.message);
      const v = solve(setup.value, params({ surface, gravity: G, timeStep: dt }), 'kinematic-wall').ballAfter.linearVelocity;
      return Math.atan2(v[1], Math.hypot(v[0], v[2]));
    };
    const flatSpread = elevation('flat', 0.03) - elevation('flat', -0.03);
    const sphereSpread = elevation('sphere', 0.03) - elevation('sphere', -0.03);
    // 平らな面では打点の位置で打ち出しの向きが変わらない（足が回らないので）。球面では法線が傾き、上下に約 ±5° 変わる
    expect(Math.abs(flatSpread)).toBeLessThan(1e-9);
    expect(sphereSpread).toBeGreaterThan(0.1);
    // 法線の初めの傾き（±asin(0.03/R_f)）を超えない
    expect(sphereSpread).toBeLessThan(2 * Math.asin(0.03 / RF));
    // 刻みを半分にした差は、曲率の効果よりずっと小さい
    expect(Math.abs(elevation('sphere', 0.03, 5e-7) - elevation('sphere', 0.03))).toBeLessThan(1e-4 * sphereSpread);
  });
});

// ---- 照合（IV-11-C）の後に加えた検証（P3-C3、2026-12-20） ----

const NORMAL: Vec3 = [1, 0, 0];
const headOn = footPose(NORMAL, 0, 0);
/** 正面・面の中心（s = (0, 0)）。球面でも平らな面と同じ衝突直前の状態（VER-P11）。 */
const headOnSetup = (speed: number): ImpactSetup =>
  makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [speed, 0, 0] });

/** 1 次元の参照解（05 §6.16.8、c = 0）：レンズの体積から h_max と t_c = 2∫dh/√(v0² − 2ΔP V(h)/m)（h = h_max(1 − s²)、合成シンプソン則）。 */
function oneDimensionalReference(rf: number, m: number, v0: number): { maxApproach: number; duration: number } {
  const volume = (h: number) => lensVolume(rf, R + rf - h);
  const target = 0.5 * m * v0 * v0 / PRESSURE;
  let lo = 0;
  let hi = R;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (volume(mid) < target) lo = mid; else hi = mid;
  }
  const hMax = (lo + hi) / 2;
  // V'(h_max) = π a²、a² は定義の形 R² − x_0²（x_0 = (d² + R² − R_f²)/(2d)）
  const dMax = R + rf - hMax;
  const x0 = (dMax * dMax + R * R - rf * rf) / (2 * dMax);
  const slope = Math.PI * (R * R - x0 * x0);
  const integrand = (t: number): number => {
    // t → 0 の極限：v0² − 2ΔP V/m ≈ (2ΔP/m) V'(h_max) h_max t²
    if (t === 0) return 2 * hMax / Math.sqrt((2 * PRESSURE / m) * slope * hMax);
    const h = hMax * (1 - t * t);
    return 2 * hMax * t / Math.sqrt(v0 * v0 - 2 * PRESSURE * volume(h) / m);
  };
  const n = 20000;
  let sum = integrand(0) + integrand(1);
  for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * integrand(i / n);
  return { maxApproach: hMax, duration: 2 * sum / (3 * n) };
}

describe('VER-P03 one-dimensional reference (sphere, IV-11-C の D01)', () => {
  const reduced = (ball.mass * foot.mass) / (ball.mass + foot.mass);
  for (const rf of [0.2, 0.3, 1.0]) {
    for (const [model, m] of [['kinematic-wall', ball.mass], ['finite-mass', reduced]] as const) {
      it(`R_f = ${rf} m, ${model}：t_c, h_max and e* = 1 match the quadrature of the lens volume`, () => {
        for (const v0 of [1, 10]) {
          const ref = oneDimensionalReference(rf, m, v0);
          const r = solve(headOnSetup(v0), params({ damping: 0, friction: 0, footSurfaceRadius: rf }), model);
          expect(r.endReason).toBe('separation');
          expectClose(r.effectiveRestitution, 1, { relative: 0, absolute: 1e-8 });
          expectClose(r.maxApproach, ref.maxApproach, { relative: 1e-6, absolute: 0 });
          expectClose(r.duration, ref.duration, { relative: 1e-6, absolute: 2 * EVENT_TOLERANCE });
        }
      });
    }
  }

  it('matches the IV-11 reference values (verification/independent/IV-11/reference-values.md, R_f = 0.3 m, v0 = 10 m/s)', () => {
    const wall = solve(headOnSetup(10), params({ damping: 0, friction: 0 }), 'kinematic-wall');
    expectClose(wall.maxApproach, 0.0319488393366, { relative: 1e-6, absolute: 0 });
    expectClose(wall.duration, 0.0101225091177, { relative: 1e-6, absolute: 0 });
    const free = solve(headOnSetup(10), params({ damping: 0, friction: 0 }), 'finite-mass');
    expectClose(free.maxApproach, 0.0272910649942, { relative: 1e-6, absolute: 0 });
    expectClose(free.duration, 0.00863480192161, { relative: 1e-6, absolute: 0 });
  });
});

describe('VER-P14 (c)(d)(e) errors and warnings (sphere, IV-11-C の D02)', () => {
  it('(c) contact-unstable when the approach reaches the ball radius', () => {
    const r = solveAreaContact(headOnSetup(25), params({ gaugePressure: 1e3, friction: 0 }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('contact-unstable');
  });

  it('(d) contact-off-face when the contact point leaves the face (near the toe edge, sliding along x_b)', () => {
    const lx = foot.shape.dimensions[0];
    const codes = [6, -6].map((vt) => {
      const input = kick([lx / 2 - 1e-3, 0], { contactDirection: [-1, 0, 0], footRollAboutNormal: 0, footAngularVelocity: [0, 0, 0] });
      const setup = curvedSetup(input);
      // 足の x_b の向きに接線の速度を加える
      const xb = rotate(setup.foot.orientation, [1, 0, 0]);
      const moved: ImpactSetup = { ...setup, foot: { ...setup.foot, linearVelocity: add([10, 0, 0], scale(xb, vt)) } };
      const r = solveAreaContact(moved, params({ friction: 0 }), 'kinematic-wall');
      return r.ok ? 'ok' : r.error.code;
    });
    expect(codes).toContain('contact-off-face');
  });

  it('(e) contact-area-exceeds-face and the overhang equal the maximum computed from the history', () => {
    const r = solve(curvedSetup(kick([0.04, 0.02])), params({ gravity: G }));
    const [lx, ly] = foot.shape.dimensions;
    const { history } = r;
    let overhang = 0;
    for (let i = 0; i < history.time.length; i++) {
      const local = rotate(conjugate(quatAt(history.footOrientation, i)), sub(vecAt(history.contactPoint, i), vecAt(history.footPosition, i)));
      const a = history.area!.contactRadius![i]!;
      overhang = Math.max(overhang, Math.abs(local[0]) + a - lx / 2, Math.abs(local[1]) + a - ly / 2);
    }
    expect(r.warnings).toContain('contact-area-exceeds-face');
    expectClose(r.area!.maxFaceOverhang!, overhang, { relative: 1e-12, absolute: 1e-15 });
    // 浅い接触では警告なし・はみ出し 0
    const shallow = solve(headOnSetup(0.5), params(), 'kinematic-wall');
    expect(shallow.warnings).not.toContain('contact-area-exceeds-face');
    expect(shallow.area!.maxFaceOverhang!).toBe(0);
  });
});

const SHANK_MASS = 3.16;
const SHANK_LENGTH = 0.434;
const shankInertia = (rx: number, ry: number, rz: number): Mat3 => {
  const k = SHANK_MASS * SHANK_LENGTH * SHANK_LENGTH;
  return [k * rx * rx, 0, 0, 0, k * ry * ry, 0, 0, 0, k * rz * rz];
};
function leg(overrides: Partial<LegParameters> = {}): LegParameters {
  return {
    shank: { mass: SHANK_MASS, length: SHANK_LENGTH, centerOfMassFromKnee: 0.4459, inertiaBody: shankInertia(0.249, 0.255, 0.103) },
    ankleInFoot: [-0.08, 0, 0.04], plantarflexion: Math.PI / 3,
    rotationalStiffness: 200, rotationalDamping: 0, jointStiffness: 1e8, jointDamping: 2e4, gapThreshold: 1e-3, knee: 'free',
    ...overrides,
  };
}

describe('VER-P10・P13・P15 with the leg model (sphere, IV-11-C の D03)', () => {
  const setup = () => curvedSetup(kick([0.05, 0.03]));

  it('P15：with the ankle springs and dampers at zero, the result matches the sphere contact without the leg', () => {
    const a = solve(setup(), params({ gravity: G }));
    const b = solve(setup(), params({ gravity: G, leg: leg({ rotationalStiffness: 0, rotationalDamping: 0, jointStiffness: 0, jointDamping: 0 }) }));
    expect(b.duration).toBe(a.duration);
    expectAllClose(b.ballAfter.linearVelocity, a.ballAfter.linearVelocity, { relative: 1e-12, absolute: 1e-12 });
    expectAllClose(b.footAfter.angularVelocity, a.footAfter.angularVelocity, { relative: 1e-12, absolute: 1e-12 });
  });

  it('P10：the energy balance closes with the leg', () => {
    const r = solve(setup(), params({ gravity: G, leg: leg({ rotationalDamping: 0.5 }) }));
    const e = r.energy!;
    const l = r.leg!.energy;
    const predicted = e.kineticBefore - e.dampingWork - e.frictionWork - e.residualSpringEnergy - l.ankleSpringEnergy - l.jointSpringEnergy
      - l.ankleDampingWork - l.jointDampingWork + e.gravityWork + l.kneeDriveWork;
    expectClose(e.kineticAfter, predicted, { relative: 1e-8, absolute: 0 });
  });

  it('P13：the errors decrease as Δt_c is halved (with friction and the leg; the order is recorded in 06)', () => {
    const run = (dt: number) => solve(setup(), params({ gravity: G, timeStep: dt, eventTimeTolerance: 1e-14, leg: leg() }));
    const reference = run(2.5e-7);
    const errors = [4e-6, 2e-6, 1e-6].map((dt) => {
      const r = run(dt);
      return Math.hypot(...sub(r.ballAfter.linearVelocity, reference.ballAfter.linearVelocity))
        + R * Math.hypot(...sub(r.ballAfter.angularVelocity, reference.ballAfter.angularVelocity));
    });
    for (let i = 1; i < errors.length; i++) expect(errors[i]!).toBeLessThan(errors[i - 1]!);
    expect(errors[2]!).toBeLessThan(1e-6);
  }, 30_000);
});
