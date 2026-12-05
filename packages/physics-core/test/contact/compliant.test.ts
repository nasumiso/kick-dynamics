// VER-K01〜K12（docs/06-validation.md §4.6）：有限時間の点接触（05 §6.14）。
// 期待値は実装を写さず、1 次元の閉形式（05 §6.14.8、ここで独立に書いた式）、運動量・角運動量・エネルギーの収支、
// Phase 1 の瞬間衝突（05 §6.8、VER-C で検証済み）から求める。
// 値はテスト用：ボール・足は fixtures（P-04〜P-06 の仮置きの水準）、ΔP・c は 05 §10.2 の P-30・P-31 の水準。
import { describe, expect, it } from 'vitest';
import { angularMomentum, kineticEnergy } from '../../src/bodies/dynamics';
import type { RigidBodyState } from '../../src/bodies/types';
import { solveCompliantContact, type CompliantContactParameters, type ContactResult } from '../../src/contact/compliant';
import { contactMatrix, finiteInertia } from '../../src/contact/k-matrix';
import { solveImpact } from '../../src/contact/solver';
import type { FootModel, ImpactSetup } from '../../src/contact/types';
import { mulVec } from '../../src/math/mat3';
import { multiply as quatMultiply } from '../../src/math/quat';
import { add, dot, scale, sub, type Vec3 } from '../../src/math/vec3';
import { expectAllClose, expectClose } from '../tolerance';
import { ball, ballMass, contactParams, foot, footMass, footPose, makeSetup } from './fixtures';

const PRESSURE = 88260;
const DAMPING = 25.5;
const EVENT_TOLERANCE = 1e-9;

function params(overrides: Partial<CompliantContactParameters> = {}): CompliantContactParameters {
  return {
    ball, foot, gaugePressure: PRESSURE, damping: DAMPING, friction: 0.5, regularizationSpeed: 0.1,
    timeStep: 1e-6, gravity: 0, maxTime: 0.1, eventTimeTolerance: EVENT_TOLERANCE, ...overrides,
  };
}

function solve(setup: ImpactSetup, p: CompliantContactParameters, model: FootModel): ContactResult {
  const r = solveCompliantContact(setup, p, model);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const stiffness = (p: CompliantContactParameters) => 2 * Math.PI * p.ball.radius * p.gaugePressure;

/** 05 §6.14.8 の 1 次元の閉形式（線形のばね＋減衰、力が 0 になった時刻で終わる）。 */
function oneDimensional(k: number, c: number, m: number, v0: number) {
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  const wd = w0 * Math.sqrt(1 - zeta * zeta);
  const tc = (Math.PI - Math.atan2(2 * zeta * Math.sqrt(1 - zeta * zeta), 1 - 2 * zeta * zeta)) / wd;
  const decay = (t: number) => Math.exp(-zeta * w0 * t);
  const delta = (t: number) => (v0 / wd) * decay(t) * Math.sin(wd * t);
  const deltaDot = (t: number) => v0 * decay(t) * (Math.cos(wd * t) - (zeta * w0 / wd) * Math.sin(wd * t));
  const tMax = Math.atan2(wd, zeta * w0) / wd;
  return { tc, restitution: -deltaDot(tc) / v0, maxApproach: delta(tMax), maxApproachTime: tMax, delta };
}

/** ζ から 1 次元の e*（05 §6.14.8）。 */
function restitutionOf(zeta: number): number {
  const r = oneDimensional(1, 2 * zeta, 1, 1);
  return r.restitution;
}

const NORMAL: Vec3 = [1, 0, 0];
const headOn = footPose(NORMAL, 0, 0);

function headOnSetup(speed: number): ImpactSetup {
  return makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [speed, 0, 0] });
}

/** 偏心・斜めの構成（法線と接線が連成する）。 */
function obliqueSetup(): ImpactSetup {
  const n: Vec3 = [Math.cos(0.3), Math.sin(0.3) * 0.2, Math.sin(0.3)];
  const len = Math.hypot(...n);
  const normal: Vec3 = [n[0] / len, n[1] / len, n[2] / len];
  const pose = footPose(normal, 0.06, -0.02);
  return makeSetup({
    normal, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [22, 3, 2], footAngularVelocity: [1, -2, 4],
  });
}

function totalMomentum(r: { ball: RigidBodyState; foot: RigidBodyState }): Vec3 {
  return add(scale(r.ball.linearVelocity, ball.mass), scale(r.foot.linearVelocity, foot.mass));
}

function totalAngularMomentum(b: RigidBodyState, f: RigidBodyState): Vec3 {
  const origin: Vec3 = [0, 0, 0];
  return add(angularMomentum(ballMass(), b, origin), angularMomentum(footMass(f.orientation), f, origin));
}

describe('VER-K01 one-dimensional closed form (05 §6.14.8)', () => {
  const cases: Array<[string, FootModel, number]> = [
    ['kinematic wall, ζ = 0', 'kinematic-wall', 0],
    ['kinematic wall, c = P-31', 'kinematic-wall', DAMPING],
    ['finite-mass foot, ζ = 0', 'finite-mass', 0],
    ['finite-mass foot, c = P-31', 'finite-mass', DAMPING],
  ];
  for (const [name, model, c] of cases) {
    it(name, () => {
      const p = params({ damping: c, friction: 0 });
      const v0 = 25;
      const m = model === 'kinematic-wall' ? ball.mass : (ball.mass * foot.mass) / (ball.mass + foot.mass);
      const exact = oneDimensional(stiffness(p), c, m, v0);
      const r = solve(headOnSetup(v0), p, model);
      // t_c：二分法は区間の右端を採る（TOL-C の考え方）。積分の誤差は (ω Δt_c)⁴ の水準で無視できる
      expect(r.duration).toBeGreaterThanOrEqual(exact.tc - 1e-12);
      expect(r.duration).toBeLessThanOrEqual(exact.tc + EVENT_TOLERANCE + 1e-12);
      expectClose(r.effectiveRestitution, exact.restitution, { relative: 1e-8, absolute: 1e-10 });
      // δ_max はサンプルの最大値：刻み Δt_c の格子での誤差は ½|δ̈|(Δt_c/2)² 程度以下
      expectClose(r.maxApproach, exact.maxApproach, { relative: 0, absolute: 1e-8 });
      expect(Math.abs(r.maxApproachTime - exact.maxApproachTime)).toBeLessThanOrEqual(p.timeStep);
      for (let i = 0; i < r.history.time.length; i += 997) {
        expectClose(r.history.approach[i]!, exact.delta(r.history.time[i]!), { relative: 0, absolute: 1e-10 });
      }
      expect(r.endReason).toBe(c > 0 ? 'force-zero' : 'separation');
      // 離れる相対速度 e* v0 と運動量の保存から、ボールの速度
      const ballSpeed = model === 'kinematic-wall' ? (1 + exact.restitution) * v0 : (foot.mass * (1 + exact.restitution) * v0) / (foot.mass + ball.mass);
      expectClose(r.ballAfter.linearVelocity[0], ballSpeed, { relative: 1e-8, absolute: 1e-10 });
    });
  }

  it('P-31 = 25.5 N·s/m gives e* ≈ 0.79 for the ball on a rigid wall (05 §10.2)', () => {
    const exact = oneDimensional(stiffness(params({ ball: { mass: 0.43, radius: 0.1098, inertiaCoefficient: 0.61 } })), DAMPING, 0.43, 1);
    expect(Math.abs(exact.restitution - 0.79)).toBeLessThan(5e-4);
  });
});

describe('VER-K02 impulse and momentum', () => {
  it('ball momentum change equals ∫F dt + m_B g t_c, and the total changes by (m_A + m_B) g t_c', () => {
    const g = 9.80665;
    const setup = obliqueSetup();
    const r = solve(setup, params({ gravity: g }), 'finite-mass');
    const gravityImpulse = (m: number): Vec3 => [0, -m * g * r.duration, 0];
    const ballChange = scale(sub(r.ballAfter.linearVelocity, setup.ball.linearVelocity), ball.mass);
    expectAllClose(ballChange, add(r.impulse, gravityImpulse(ball.mass)), { relative: 1e-10, absolute: 1e-9 });
    const totalChange = sub(totalMomentum({ ball: r.ballAfter, foot: r.footAfter }), totalMomentum(setup));
    expectAllClose(totalChange, gravityImpulse(ball.mass + foot.mass), { relative: 1e-10, absolute: 1e-9 });
  });
});

describe('VER-K03 angular momentum (g = 0)', () => {
  it('total angular momentum about a fixed point is conserved', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params(), 'finite-mass');
    const before = totalAngularMomentum(setup.ball, setup.foot);
    const after = totalAngularMomentum(r.ballAfter, r.footAfter);
    expectAllClose(after, before, { relative: 1e-9, absolute: 1e-9 });
  });
});

describe('VER-K04 energy conservation (c = 0, μ = 0, g = 0)', () => {
  it('total kinetic energy is restored at the end, including an eccentric (rotating foot) case', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ damping: 0, friction: 0 }), 'finite-mass');
    const before = kineticEnergy(ballMass(), setup.ball) + kineticEnergy(footMass(setup.foot.orientation), setup.foot);
    const after = kineticEnergy(ballMass(), r.ballAfter) + kineticEnergy(footMass(r.footAfter.orientation), r.footAfter);
    expect(r.endReason).toBe('separation');
    expectClose(after, before, { relative: 1e-9, absolute: 0 });
  });
});

describe('VER-K05 energy balance', () => {
  for (const g of [0, 9.80665]) {
    it(`ΔT = −W_damping − W_friction − E_spring + W_gravity (g = ${g})`, () => {
      const setup = obliqueSetup();
      const r = solve(setup, params({ gravity: g }), 'finite-mass');
      const e = r.energy!;
      const before = kineticEnergy(ballMass(), setup.ball) + kineticEnergy(footMass(setup.foot.orientation), setup.foot);
      const after = kineticEnergy(ballMass(), r.ballAfter) + kineticEnergy(footMass(r.footAfter.orientation), r.footAfter);
      expectClose(e.kineticBefore, before, { relative: 1e-12, absolute: 0 });
      expectClose(e.kineticAfter, after, { relative: 1e-12, absolute: 0 });
      expect(e.dampingWork).toBeGreaterThan(0);
      expect(e.frictionWork).toBeGreaterThan(0);
      expect(e.residualSpringEnergy).toBeGreaterThanOrEqual(0);
      const predicted = before - e.dampingWork - e.frictionWork - e.residualSpringEnergy + e.gravityWork;
      expectClose(after, predicted, { relative: 1e-8, absolute: 0 });
      if (g === 0) expect(e.gravityWork).toBe(0);
    });
  }

  it('kinematic wall with ω_A = 0 reports the balance in the frame moving with the foot', () => {
    const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [20, 4, -3] });
    const r = solve(setup, params(), 'kinematic-wall');
    const e = r.energy!;
    const relative = (s: RigidBodyState) => kineticEnergy(ballMass(), { ...s, linearVelocity: sub(s.linearVelocity, setup.foot.linearVelocity) });
    expectClose(e.kineticBefore, relative(setup.ball), { relative: 1e-12, absolute: 0 });
    expectClose(e.kineticAfter - e.kineticBefore, -e.dampingWork - e.frictionWork - e.residualSpringEnergy, { relative: 1e-8, absolute: 1e-9 });
  });

  it('kinematic wall with ω_A ≠ 0 does not report a balance', () => {
    const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [20, 0, 0], footAngularVelocity: [0, 0, 2] });
    expect(solve(setup, params(), 'kinematic-wall').energy).toBeNull();
  });
});

describe('VER-K06 the normal force does not spin the ball (μ = 0)', () => {
  it('ball angular velocity is unchanged in an eccentric configuration', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ friction: 0 }), 'finite-mass');
    expectAllClose(r.ballAfter.angularVelocity, setup.ball.angularVelocity, { relative: 0, absolute: 1e-12 });
  });
});

/** 剛体の極限の比較：ζ を一定にして k を λ 倍し、瞬間衝突（e = e*(ζ)）との差を返す。 */
function rigidLimitDifference(setup: ImpactSetup, model: FootModel, zeta: number, lambda: number, friction: number): number {
  const base = params({ friction });
  const k = stiffness(base) * lambda;
  const kMatrix = model === 'kinematic-wall'
    ? contactMatrix({ inverseMass: 0, inverseInertiaWorld: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, sub(setup.contactPoint, setup.foot.position), finiteInertia(ball.mass, ballMass().inertiaWorld), sub(setup.contactPoint, setup.ball.position))
    : contactMatrix(finiteInertia(foot.mass, footMass(setup.foot.orientation).inertiaWorld), sub(setup.contactPoint, setup.foot.position), finiteInertia(ball.mass, ballMass().inertiaWorld), sub(setup.contactPoint, setup.ball.position));
  const n = setup.contactNormal;
  const m = 1 / dot(n, mulVec(kMatrix, n));
  const c = 2 * zeta * Math.sqrt(k * m);
  const tc = Math.PI / Math.sqrt(k / m);
  const p = params({ gaugePressure: base.gaugePressure * lambda, damping: c, friction, timeStep: tc / 4000 });
  const r = solve(setup, p, model);
  const reference = solveImpact(setup, contactParams(restitutionOf(zeta), friction), model);
  if (!reference.ok) throw new Error(reference.error.message);
  const dv = sub(r.ballAfter.linearVelocity, reference.value.ballAfter.linearVelocity);
  const dw = sub(r.ballAfter.angularVelocity, reference.value.ballAfter.angularVelocity);
  return Math.hypot(...dv) + ball.radius * Math.hypot(...dw);
}

describe('VER-K07 rigid limit, normal direction (μ = 0, g = 0)', () => {
  it('uncoupled one-dimensional case matches the impulse model at any stiffness', () => {
    expect(rigidLimitDifference(headOnSetup(25), 'finite-mass', 0.0788, 1, 0)).toBeLessThan(1e-8);
    expect(rigidLimitDifference(headOnSetup(25), 'kinematic-wall', 0.0788, 1, 0)).toBeLessThan(1e-8);
  });

  it('coupled eccentric case approaches the impulse model as k grows (仮置きの判定：単調に小さくなる)', () => {
    const setup = obliqueSetup();
    const diffs = [1, 16, 256].map((lambda) => rigidLimitDifference(setup, 'finite-mass', 0.0788, lambda, 0));
    expect(diffs[1]!).toBeLessThan(diffs[0]!);
    expect(diffs[2]!).toBeLessThan(diffs[1]!);
    // 観測の次数（差 ∝ k^−p）が正
    expect(Math.log(diffs[0]! / diffs[2]!) / Math.log(256)).toBeGreaterThan(0);
  });
});

describe('VER-K08 rigid limit, sliding throughout (kinematic wall, ω_A = 0, g = 0)', () => {
  it('∫F_t dt = −μ ∫F_n dt t̂ and the result equals the impulse model sliding solution with e = e*', () => {
    // 足の接触点が接線方向 +z に 15 m/s で動く。u_t = −15 ẑ なので、ボールへの摩擦は +z（滑りの向き t̂ = −ẑ の逆）。
    // μ = 0.1 では、滑りを止める接線の力積 m_t |u_t|（m_t = κ m_B / (1 + κ)）が μ ∫F_n dt より大きく、最後まで滑る。
    const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [20, 0, 15] });
    const mu = 0.1;
    const r = solve(setup, params({ friction: mu }), 'kinematic-wall');
    const jn = dot(r.impulse, NORMAL);
    expectAllClose(sub(r.impulse, scale(NORMAL, jn)), [0, 0, mu * jn], { relative: 1e-12, absolute: 1e-12 });
    const last = r.history.time.length - 1;
    const tangential = r.history.tangentialForce;
    for (let i = 0; i <= last; i++) {
      // 各サンプルで |F_t| = μ F_n（正則化の範囲 |u_t| < v_s に入っていない）
      expectClose(Math.hypot(tangential[3 * i]!, tangential[3 * i + 1]!, tangential[3 * i + 2]!), mu * r.history.normalForce[i]!, { relative: 1e-12, absolute: 1e-12 });
    }
    const reference = solveImpact(setup, contactParams(r.effectiveRestitution, mu), 'kinematic-wall');
    if (!reference.ok) throw new Error(reference.error.message);
    expect(reference.value.regime).toBe('slide');
    // 並進は力積だけで決まるので、どの k でも一致する
    expectAllClose(r.ballAfter.linearVelocity, reference.value.ballAfter.linearVelocity, { relative: 1e-9, absolute: 1e-9 });
  });

  it('ball spin approaches the impulse model as k grows (torque arm R − δ → R)', () => {
    const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [20, 0, 15] });
    const mu = 0.1;
    const spinDiff = (lambda: number): number => {
      const base = params({ friction: mu });
      const k = stiffness(base) * lambda;
      const zeta = DAMPING / (2 * Math.sqrt(stiffness(base) * ball.mass));
      const c = 2 * zeta * Math.sqrt(k * ball.mass);
      const tc = Math.PI / Math.sqrt(k / ball.mass);
      const r = solve(setup, params({ friction: mu, gaugePressure: PRESSURE * lambda, damping: c, timeStep: tc / 4000 }), 'kinematic-wall');
      const reference = solveImpact(setup, contactParams(r.effectiveRestitution, mu), 'kinematic-wall');
      if (!reference.ok) throw new Error(reference.error.message);
      return Math.hypot(...sub(r.ballAfter.angularVelocity, reference.value.ballAfter.angularVelocity));
    };
    const diffs = [1, 16, 256].map(spinDiff);
    expect(diffs[1]!).toBeLessThan(diffs[0]!);
    expect(diffs[2]!).toBeLessThan(diffs[1]!);
    // δ_max ∝ k^(−1/2) なので、差もほぼ k^(−1/2) で小さくなる見込み（次数は記録のみ）
    expect(Math.log(diffs[0]! / diffs[2]!) / Math.log(256)).toBeGreaterThan(0.25);
  });
});

describe('VER-K09 stick case (record only)', () => {
  it('runs and differs from the impulse stick solution by a finite amount', () => {
    const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [20, 0, 1] });
    const r = solve(setup, params({ friction: 0.5 }), 'kinematic-wall');
    const reference = solveImpact(setup, contactParams(r.effectiveRestitution, 0.5), 'kinematic-wall');
    if (!reference.ok) throw new Error(reference.error.message);
    expect(reference.value.regime).toBe('stick');
    const diff = Math.hypot(...sub(r.ballAfter.angularVelocity, reference.value.ballAfter.angularVelocity));
    expect(Number.isFinite(diff)).toBe(true);
  });
});

describe('VER-K10 time-step convergence', () => {
  it('one-dimensional damped case converges at about 4th order (TOL-B：理論次数 ±0.5、仮置き)', () => {
    const p0 = params({ friction: 0 });
    const exact = oneDimensional(stiffness(p0), DAMPING, ball.mass, 25);
    const steps = [2e-4, 1e-4, 5e-5];
    // 終わりの時刻の誤差の影響を除くため、離れる速さ（終わりでは力が 0 で、時刻の誤差に鈍い）で比べる
    const errors = steps.map((dt) => Math.abs(solve(headOnSetup(25), params({ friction: 0, timeStep: dt }), 'kinematic-wall').ballAfter.linearVelocity[0] - (1 + exact.restitution) * 25));
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    for (const order of orders) expect(Math.abs(order - 4)).toBeLessThan(0.5);
  });
});

/** 05 §6.14 の構成を、平面 z = 0 について鏡映する。 */
function mirrorState(s: RigidBodyState): RigidBodyState {
  const [x, y, z, w] = s.orientation;
  return {
    position: [s.position[0], s.position[1], -s.position[2]],
    linearVelocity: [s.linearVelocity[0], s.linearVelocity[1], -s.linearVelocity[2]],
    // 角速度は軸性ベクトル：鏡映で面に平行な成分が反転する
    angularVelocity: [-s.angularVelocity[0], -s.angularVelocity[1], s.angularVelocity[2]],
    // 姿勢：鏡映 M で R' = M R M。四元数では (x, y, z, w) → (−x, −y, z, w)
    orientation: [-x, -y, z, w],
  };
}

describe('VER-K11 mirror symmetry', () => {
  it('mirrored input gives the mirrored result', () => {
    const setup = obliqueSetup();
    // 足の物体座標も鏡映すると左手系になるので、y_b を反転して右手系に戻す（直方体は y_b について対称）。
    // R' = M R M_y = (M R M)(M M_y)、M M_y = diag(1, −1, −1) は x 軸まわりの π 回転
    const footMirrored = mirrorState(setup.foot);
    const mirrored: ImpactSetup = {
      ball: mirrorState(setup.ball), foot: { ...footMirrored, orientation: quatMultiply(footMirrored.orientation, [1, 0, 0, 0]) },
      contactPoint: [setup.contactPoint[0], setup.contactPoint[1], -setup.contactPoint[2]],
      contactNormal: [setup.contactNormal[0], setup.contactNormal[1], -setup.contactNormal[2]],
    };
    const a = solve(setup, params({ gravity: 9.80665 }), 'finite-mass');
    const b = solve(mirrored, params({ gravity: 9.80665 }), 'finite-mass');
    const expected = mirrorState(a.ballAfter);
    expectAllClose(b.ballAfter.linearVelocity, expected.linearVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectAllClose(b.ballAfter.angularVelocity, expected.angularVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectClose(b.duration, a.duration, { relative: 0, absolute: 2 * EVENT_TOLERANCE });
  });
});

describe('VER-K12 start, end, errors and warnings', () => {
  it('(a) a separating input is rejected', () => {
    const r = solveCompliantContact(headOnSetup(-5), params(), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('separating-input');
  });

  it('(b) contact-off-face when the contact point leaves the +z_b face', () => {
    const lx = foot.shape.dimensions[0];
    // 接触点を x_b の端の近くに置き、足を接線方向に滑らせる。どちらの向きかで端に向かうかが決まるので、両方を試す
    const pose = footPose(NORMAL, lx / 2 - 1e-4, 0);
    const codes = [5, -5].map((vz) => {
      const s = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [10, 0, vz] });
      const r = solveCompliantContact(s, params({ friction: 0 }), 'kinematic-wall');
      return r.ok ? 'ok' : r.error.code;
    });
    expect(codes).toContain('contact-off-face');
    // 接線の動きがなければ面の中に留まる
    const still = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [10, 0, 0] });
    expect(solveCompliantContact(still, params(), 'kinematic-wall').ok).toBe(true);
  });

  it('(c) contact-did-not-end when T_c is shorter than the contact', () => {
    const r = solveCompliantContact(headOnSetup(25), params({ maxTime: 1e-3 }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('contact-did-not-end');
  });

  it('(c) contact-did-not-end when the contact ends inside the last step but after T_c (IV-08-C D01)', () => {
    const p = params({ friction: 0 });
    const exact = oneDimensional(stiffness(p), DAMPING, ball.mass, 25);
    // T_c が刻みの端数で、閉形式の t_c より少しだけ短い
    const short = solveCompliantContact(headOnSetup(25), { ...p, maxTime: exact.tc - 1e-7 }, 'kinematic-wall');
    expect(short.ok ? null : short.error.code).toBe('contact-did-not-end');
    const enough = solve(headOnSetup(25), { ...p, maxTime: exact.tc + 2e-9 }, 'kinematic-wall');
    expect(enough.duration).toBeLessThanOrEqual(exact.tc + 2e-9);
  });

  it('a contact that ends just before T_c inside the last step succeeds (PR #34 review)', () => {
    // 真の終わり t_c が T_c の直前（二分法の許容値より近い）。最後の刻みを T_c までに縮めるので、終わりの時刻は T_c を越えない
    const p = params({ friction: 0 });
    const exact = oneDimensional(stiffness(p), DAMPING, ball.mass, 25);
    for (const margin of [1e-11, 1e-10, 3e-10, 6e-10]) {
      const maxTime = exact.tc + margin;
      const r = solveCompliantContact(headOnSetup(25), { ...p, maxTime }, 'kinematic-wall');
      expect(r.ok ? r.value.duration : r.error.code).toBeLessThanOrEqual(maxTime);
      expect(r.ok && r.value.duration).toBeGreaterThanOrEqual(exact.tc - 1e-12);
    }
  });

  it('the foot dimensions are validated with the kinematic wall too (PR #34 review)', () => {
    for (const dimensions of [[Number.NaN, 0.1, 0.08], [0.26, -0.1, 0.08]] as Vec3[]) {
      const r = solveCompliantContact(headOnSetup(25), params({ foot: { ...foot, shape: { kind: 'box', dimensions } } }), 'kinematic-wall');
      expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
    }
  });

  it('(f) a zero ball orientation is rejected before the integration (PR #34 review)', () => {
    const setup = headOnSetup(25);
    for (const model of ['kinematic-wall', 'finite-mass'] as const) {
      const r = solveCompliantContact({ ...setup, ball: { ...setup.ball, orientation: [0, 0, 0, 0] } }, params(), model);
      expect(r.ok ? null : r.error.code, model).toBe('invalid-input');
    }
  });

  it('(g) the stage API rejects more than 10⁷ contact steps, as the pipeline does (PR #34 review)', () => {
    const r = solveCompliantContact(headOnSetup(25), params({ timeStep: 1e-10, maxTime: 0.01 }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('invalid-setting');
  });

  it('δ_max and the peak force are the maxima of the returned history, including the end sample (IV-08-C D02)', () => {
    // 粗い刻みで、最大が終わりのサンプルにくる構成（精度の例ではない）
    const coarse = params({
      ball: { ...ball, mass: 0.1 }, gaugePressure: 3e5, damping: 300, friction: 0, timeStep: 1e-3,
    });
    const r = solve(headOnSetup(1), coarse, 'kinematic-wall');
    const approach = Array.from(r.history.approach);
    const force = Array.from(r.history.normalForce);
    expect(r.maxApproach).toBe(Math.max(...approach));
    expect(r.peakNormalForce).toBe(Math.max(...force));
    // この構成では最大が終わりのサンプルにある（修正前は集計から漏れていた）
    expect(approach.indexOf(r.maxApproach)).toBe(approach.length - 1);
    expect(r.maxApproach).toBeGreaterThan(0);
    expect(r.maxApproachTime).toBe(r.duration);
  });

  it('(d) ground-push when the contact force has a downward component, none for an upward kick', () => {
    const down: Vec3 = [Math.cos(0.4), -Math.sin(0.4), 0];
    const poseDown = footPose(down, 0, 0);
    const pushDown = makeSetup({ normal: down, footArm: poseDown.arm, footOrientation: poseDown.orientation, footPointVelocity: [20, -5, 0] });
    const r = solve(pushDown, params(), 'kinematic-wall');
    expect(r.warnings).toEqual(['ground-push']);
    expect(r.minVerticalForce).toBeLessThan(0);
    const up: Vec3 = [Math.cos(0.4), Math.sin(0.4), 0];
    const poseUp = footPose(up, 0, 0);
    // 足の速度を法線の向きにすれば接線の力はなく、接触力は n の向き（上向きの成分）だけ
    const kickUp = makeSetup({ normal: up, footArm: poseUp.arm, footOrientation: poseUp.orientation, footPointVelocity: scale(up, 20) });
    expect(solve(kickUp, params(), 'kinematic-wall').warnings).toEqual([]);
  });
});
