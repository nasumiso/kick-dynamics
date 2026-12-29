// VER-P（docs/06-validation.md §4.8）のうち 3a（足の面が平ら、'flat'）の項目：面接触（05 §6.16）。
// 期待値は実装を写さず、球の欠片の体積 V(h) = π h²(R − h/3)（ここで独立に書いた式）と、その数値微分・エネルギーの保存の式の数値の積分、
// 運動量・角運動量・エネルギーの収支、Phase 2 の点接触（VER-K で検証済み）から求める。
// 値はテスト用：ボール・足は fixtures（P-04〜P-06 の仮置きの水準）、ΔP・c は 05 §10.2 の P-30・P-31 の水準。
import { describe, expect, it } from 'vitest';
import { angularMomentum, kineticEnergy } from '../../src/bodies/dynamics';
import type { RigidBodyState } from '../../src/bodies/types';
import {
  solveAreaContact, solveCompliantContact, type AreaContactParameters, type ContactResult, type LegParameters,
} from '../../src/contact/compliant';
import type { FootModel, ImpactSetup } from '../../src/contact/types';
import type { Mat3 } from '../../src/math/mat3';
import { conjugate, fromAxisAngle, multiply as quatMultiply, rotate, type Quat } from '../../src/math/quat';
import { add, cross, dot, scale, sub, type Vec3 } from '../../src/math/vec3';
import { expectAllClose, expectClose } from '../tolerance';
import { ball, ballMass, foot, footMass, footPose, makeSetup } from './fixtures';

const PRESSURE = 88260;
const DAMPING = 25.5;
const EVENT_TOLERANCE = 1e-9;
const G = 9.80665;
const R = ball.radius;

function params(overrides: Partial<AreaContactParameters> = {}): AreaContactParameters {
  return {
    ball, foot, gaugePressure: PRESSURE, damping: DAMPING, friction: 0.5, regularizationSpeed: 0.1,
    timeStep: 1e-6, gravity: 0, maxTime: 0.1, eventTimeTolerance: EVENT_TOLERANCE, surface: 'flat', ...overrides,
  };
}

function solve(setup: ImpactSetup, p: AreaContactParameters, model: FootModel): ContactResult {
  const r = solveAreaContact(setup, p, model);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

/** 球の欠片（高さ h）の体積（05 §6.16.2 とは独立に、球の断面の積分から）：∫_{R−h}^{R} π(R² − z²) dz。 */
const capVolume = (h: number): number => Math.PI * (R * R * h - (R ** 3 - (R - h) ** 3) / 3);

const NORMAL: Vec3 = [1, 0, 0];
const headOn = footPose(NORMAL, 0, 0);

function headOnSetup(speed: number): ImpactSetup {
  return makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [speed, 0, 0] });
}

/** 偏心・斜めの構成（compliant.test.ts と同じ）。 */
function obliqueSetup(): ImpactSetup {
  const n: Vec3 = [Math.cos(0.3), Math.sin(0.3) * 0.2, Math.sin(0.3)];
  const len = Math.hypot(...n);
  const normal: Vec3 = [n[0] / len, n[1] / len, n[2] / len];
  const pose = footPose(normal, 0.06, -0.02);
  return makeSetup({
    normal, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [22, 3, 2], footAngularVelocity: [1, -2, 4],
  });
}

function totalKinetic(b: RigidBodyState, f: RigidBodyState): number {
  return kineticEnergy(ballMass(), b) + kineticEnergy(footMass(f.orientation), f);
}

/**
 * 1 次元の参照解（05 §6.16.8、c = 0）：h_max は ΔP V(h_max) = ½ m v0² の根、
 * t_c = 2 ∫₀^{h_max} dh / √(v0² − 2ΔP V(h)/m)。h = h_max (1 − s²) と置いて端の特異点を除き、合成シンプソン則で積分する。
 */
function oneDimensionalReference(m: number, v0: number): { maxApproach: number; duration: number } {
  const target = 0.5 * m * v0 * v0 / PRESSURE;
  let lo = 0;
  let hi = R;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (capVolume(mid) < target) lo = mid; else hi = mid;
  }
  const hMax = (lo + hi) / 2;
  const integrand = (s: number): number => {
    if (s === 0) {
      // s → 0 の極限：v0² − 2ΔP V/m ≈ (2ΔP/m) V'(h_max) h_max s²、V' = π h(2R − h)
      const slope = (2 * PRESSURE / m) * Math.PI * hMax * (2 * R - hMax) * hMax;
      return 2 * hMax / Math.sqrt(slope);
    }
    const h = hMax * (1 - s * s);
    return 2 * hMax * s / Math.sqrt(v0 * v0 - 2 * PRESSURE * capVolume(h) / m);
  };
  const n = 20000;
  let sum = integrand(0) + integrand(1);
  for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * integrand(i / n);
  return { maxApproach: hMax, duration: 2 * sum / (3 * n) };
}

describe('VER-P01 geometry (flat)', () => {
  it('the contact radius is a² = h(2R − h) and dV/dh = π a² (numerical derivative of the cap volume)', () => {
    const r = solve(headOnSetup(15), params({ damping: 0, friction: 0 }), 'kinematic-wall');
    const area = r.history.area!;
    for (let i = 1; i < r.history.time.length; i += 500) {
      const h = r.history.approach[i]!;
      const a = area.contactRadius![i]!;
      expectClose(a * a, h * (2 * R - h), { relative: 1e-12, absolute: 1e-15 });
      const e = 1e-7;
      const dVdh = (capVolume(h + e) - capVolume(h - e)) / (2 * e);
      expectClose(Math.PI * a * a, dVdh, { relative: 1e-7, absolute: 0 });
    }
  });
});

describe('VER-P02 energy consistency (flat)', () => {
  it('with c = 0 the normal force is −d(ΔP V)/dδ along n, and the ball orientation does not enter', () => {
    const r = solve(obliqueSetup(), params({ damping: 0, friction: 0 }), 'finite-mass');
    const { history } = r;
    for (let i = 1; i < history.time.length - 1; i += 700) {
      const h = history.approach[i]!;
      const e = 1e-7;
      const elastic = PRESSURE * (capVolume(h + e) - capVolume(h - e)) / (2 * e);
      expectClose(history.normalForce[i]!, elastic, { relative: 1e-6, absolute: 0 });
      const normal: Vec3 = [history.area!.normal[3 * i]!, history.area!.normal[3 * i + 1]!, history.area!.normal[3 * i + 2]!];
      // 法線は足の +z_b（足の姿勢から独立に求める）
      const q: [number, number, number, number] = [
        history.footOrientation[4 * i]!, history.footOrientation[4 * i + 1]!, history.footOrientation[4 * i + 2]!, history.footOrientation[4 * i + 3]!,
      ];
      expectAllClose(normal, rotate(q, [0, 0, 1]), { relative: 0, absolute: 1e-12 });
    }
    // ボールの姿勢だけを変えても結果は変わらない（V はボールの姿勢によらない）
    const setup = obliqueSetup();
    const turned: ImpactSetup = { ...setup, ball: { ...setup.ball, orientation: [0.3, -0.5, 0.1, Math.sqrt(1 - 0.35)] } };
    const a = solve(setup, params(), 'finite-mass');
    const b = solve(turned, params(), 'finite-mass');
    expectAllClose(b.ballAfter.linearVelocity, a.ballAfter.linearVelocity, { relative: 0, absolute: 1e-12 });
    expectAllClose(b.ballAfter.angularVelocity, a.ballAfter.angularVelocity, { relative: 0, absolute: 1e-12 });
  });
});

/** 弾性のエネルギー U = ΔP V(h)（05 §6.16.1 の 2）。h は足の +z_b 面からの押し込みで、足の姿勢・位置から独立に求める（h ≤ 0 なら 0）。 */
function elasticEnergy(ballPosition: Vec3, footPosition: Vec3, footOrientation: Quat): number {
  const n = rotate(footOrientation, [0, 0, 1]);
  const faceCenter = add(footPosition, rotate(footOrientation, [0, 0, foot.shape.dimensions[2] / 2]));
  const h = R - dot(sub(ballPosition, faceCenter), n);
  return h > 0 ? PRESSURE * capVolume(h) : 0;
}

const vecAt = (column: Float64Array, i: number): Vec3 => [column[3 * i]!, column[3 * i + 1]!, column[3 * i + 2]!];
const quatAt = (column: Float64Array, i: number): Quat => [column[4 * i]!, column[4 * i + 1]!, column[4 * i + 2]!, column[4 * i + 3]!];

describe('VER-P02 energy gradient (IV-10-C の D01)', () => {
  it('the elastic force on the ball is −∂U/∂x_B and the torque on the foot is −∂U/∂θ_A (central differences, 3 components)', () => {
    // c = 0・μ = 0 で、ボールに働く力は弾性の力だけ（F = F_n n）
    const r = solve(obliqueSetup(), params({ damping: 0, friction: 0 }), 'finite-mass');
    const { history } = r;
    const e = 1e-7; // 差分の幅（m、rad）。U の 3 階微分による誤差は相対 10⁻¹⁰ 程度、丸めは 10⁻⁸ 程度
    for (let i = 200; i < history.time.length - 200; i += 900) {
      const xB = vecAt(history.ballPosition, i);
      const xA = vecAt(history.footPosition, i);
      const qA = quatAt(history.footOrientation, i);
      const force = scale(vecAt(history.area!.normal, i), history.normalForce[i]!);
      const scaleForce = Math.hypot(...force);
      const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      // ボールの位置の勾配
      const gradient = axes.map((k) => -(elasticEnergy(add(xB, scale(k, e)), xA, qA) - elasticEnergy(sub(xB, scale(k, e)), xA, qA)) / (2 * e));
      expectAllClose(force, gradient, { relative: 1e-6, absolute: 1e-6 * scaleForce });
      // 足を重心のまわりに微小に回したときのエネルギーの変化からトルク
      const turned = (k: Vec3, angle: number): Quat => quatMultiply(fromAxisAngle(k, angle), qA);
      const torqueFromEnergy = axes.map((k) => -(elasticEnergy(xB, xA, turned(k, e)) - elasticEnergy(xB, xA, turned(k, -e))) / (2 * e));
      // 実装の作用点 p に −F が働くときの、足の重心まわりのトルク
      const torque = cross(sub(vecAt(history.contactPoint, i), xA), scale(force, -1));
      expectAllClose(torque, torqueFromEnergy, { relative: 1e-6, absolute: 1e-6 * scaleForce * 0.1 });
      // 足に働く力も −∂U/∂x_A
      const footGradient = axes.map((k) => -(elasticEnergy(xB, add(xA, scale(k, e)), qA) - elasticEnergy(xB, sub(xA, scale(k, e)), qA)) / (2 * e));
      expectAllClose(scale(force, -1), footGradient, { relative: 1e-6, absolute: 1e-6 * scaleForce });
    }
  });
});

describe('VER-P03 one-dimensional reference (c = 0, μ = 0, g = 0)', () => {
  const footReduced = (ball.mass * foot.mass) / (ball.mass + foot.mass);
  for (const [model, m] of [['kinematic-wall', ball.mass], ['finite-mass', footReduced]] as const) {
    for (const v0 of [2, 10, 25]) {
      it(`${model}, v0 = ${v0} m/s：t_c, h_max and e* = 1 match the quadrature of the energy equation`, () => {
        const ref = oneDimensionalReference(m, v0);
        const r = solve(headOnSetup(v0), params({ damping: 0, friction: 0 }), model);
        expect(r.endReason).toBe('separation');
        expectClose(r.effectiveRestitution, 1, { relative: 0, absolute: 1e-8 });
        // h_max はサンプルの最大値（刻み 10⁻⁶ s の間の差は ½ |ḧ| Δt² 程度）
        expectClose(r.maxApproach, ref.maxApproach, { relative: 1e-6, absolute: 0 });
        expectClose(r.duration, ref.duration, { relative: 1e-6, absolute: 2 * EVENT_TOLERANCE });
      });
    }
  }
});

describe('VER-P04 limit of the Phase 2 point contact', () => {
  it('the difference from compliant shrinks with the approach speed (仮置きの判定：単調に小さくなる)', () => {
    const p = params({ friction: 0 });
    const diffs = [8, 2, 0.5, 0.125].map((v0) => {
      const area = solve(headOnSetup(v0), p, 'kinematic-wall');
      const c = solveCompliantContact(headOnSetup(v0), p, 'kinematic-wall');
      if (!c.ok) throw new Error(c.error.message);
      return {
        duration: Math.abs(area.duration - c.value.duration) / c.value.duration,
        restitution: Math.abs(area.effectiveRestitution - c.value.effectiveRestitution),
        relativeDepth: area.maxApproach / R,
      };
    });
    for (let i = 1; i < diffs.length; i++) {
      expect(diffs[i]!.duration).toBeLessThan(diffs[i - 1]!.duration);
      expect(diffs[i]!.restitution).toBeLessThan(diffs[i - 1]!.restitution);
    }
    // 力の差は相対 h/(2R)（05 §6.16.4）。接触時間の差はその程度の大きさ
    expect(diffs[diffs.length - 1]!.duration).toBeLessThan(diffs[diffs.length - 1]!.relativeDepth);
  });
});

describe('VER-P06 the normal force does not spin the ball', () => {
  it('μ = 0 in an eccentric configuration leaves the ball angular velocity unchanged', () => {
    const setup = obliqueSetup();
    const spinning: ImpactSetup = { ...setup, ball: { ...setup.ball, angularVelocity: [3, -1, 2] } };
    const r = solve(spinning, params({ friction: 0, gravity: G }), 'finite-mass');
    expectAllClose(r.ballAfter.angularVelocity, [3, -1, 2], { relative: 0, absolute: 1e-12 });
  });
});

describe('VER-P07〜P10 momentum, angular momentum and energy', () => {
  it('P07：ball momentum change equals ∫F dt + m_B g t_c, and the total changes by (m_A + m_B) g t_c', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ gravity: G }), 'finite-mass');
    const gravityImpulse = (m: number): Vec3 => [0, -m * G * r.duration, 0];
    const ballChange = scale(sub(r.ballAfter.linearVelocity, setup.ball.linearVelocity), ball.mass);
    expectAllClose(ballChange, add(r.impulse, gravityImpulse(ball.mass)), { relative: 1e-10, absolute: 1e-9 });
    const momentum = (b: RigidBodyState, f: RigidBodyState) => add(scale(b.linearVelocity, ball.mass), scale(f.linearVelocity, foot.mass));
    const totalChange = sub(momentum(r.ballAfter, r.footAfter), momentum(setup.ball, setup.foot));
    expectAllClose(totalChange, gravityImpulse(ball.mass + foot.mass), { relative: 1e-10, absolute: 1e-9 });
  });

  it('P08：total angular momentum about a fixed point is conserved (g = 0)', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params(), 'finite-mass');
    const origin: Vec3 = [0, 0, 0];
    const total = (b: RigidBodyState, f: RigidBodyState) => add(angularMomentum(ballMass(), b, origin), angularMomentum(footMass(f.orientation), f, origin));
    expectAllClose(total(r.ballAfter, r.footAfter), total(setup.ball, setup.foot), { relative: 1e-9, absolute: 1e-9 });
  });

  it('P09：total kinetic energy is restored at the end (c = 0, μ = 0, g = 0)', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ damping: 0, friction: 0 }), 'finite-mass');
    expect(r.endReason).toBe('separation');
    expectClose(totalKinetic(r.ballAfter, r.footAfter), totalKinetic(setup.ball, setup.foot), { relative: 1e-9, absolute: 0 });
  });

  for (const g of [0, G]) {
    it(`P10：ΔT = −W_damping − W_friction − ΔP V(h(t_c)) + W_gravity (g = ${g})`, () => {
      const setup = obliqueSetup();
      const r = solve(setup, params({ gravity: g }), 'finite-mass');
      const e = r.energy!;
      expect(e.dampingWork).toBeGreaterThan(0);
      expect(e.frictionWork).toBeGreaterThan(0);
      const residual = r.endReason === 'force-zero' ? PRESSURE * capVolume(r.history.approach[r.history.time.length - 1]!) : 0;
      expectClose(e.residualSpringEnergy, residual, { relative: 1e-12, absolute: 1e-15 });
      const before = totalKinetic(setup.ball, setup.foot);
      const after = totalKinetic(r.ballAfter, r.footAfter);
      expectClose(after, before - e.dampingWork - e.frictionWork - e.residualSpringEnergy + e.gravityWork, { relative: 1e-8, absolute: 0 });
    });
  }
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

describe('VER-P12 mirror symmetry', () => {
  it('mirrored input gives the mirrored result, including the contact radius and overhang', () => {
    const setup = obliqueSetup();
    const footMirrored = mirrorState(setup.foot);
    const mirrored: ImpactSetup = {
      ball: mirrorState(setup.ball), foot: { ...footMirrored, orientation: quatMultiply(footMirrored.orientation, [1, 0, 0, 0]) },
      contactPoint: [setup.contactPoint[0], setup.contactPoint[1], -setup.contactPoint[2]],
      contactNormal: [setup.contactNormal[0], setup.contactNormal[1], -setup.contactNormal[2]],
    };
    const a = solve(setup, params({ gravity: G }), 'finite-mass');
    const b = solve(mirrored, params({ gravity: G }), 'finite-mass');
    const expected = mirrorState(a.ballAfter);
    expectAllClose(b.ballAfter.linearVelocity, expected.linearVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectAllClose(b.ballAfter.angularVelocity, expected.angularVelocity, { relative: 1e-9, absolute: 1e-9 });
    expectClose(b.duration, a.duration, { relative: 0, absolute: 2 * EVENT_TOLERANCE });
    expectClose(b.area!.maxContactRadius!, a.area!.maxContactRadius!, { relative: 1e-9, absolute: 0 });
    expectClose(b.area!.maxFaceOverhang!, a.area!.maxFaceOverhang!, { relative: 1e-9, absolute: 1e-12 });
  });
});

describe('VER-P13 time step convergence', () => {
  it('one-dimensional damped case converges at about 4th order (TOL-B：理論次数 ±0.5、仮置き)', () => {
    // 摩擦の正則化の折れ目をまたがない構成（正面、μ = 0）。離れる速さの誤差を、細かい刻みの解との差で見る
    const run = (dt: number) => solve(headOnSetup(10), params({ friction: 0, timeStep: dt, eventTimeTolerance: 1e-14 }), 'kinematic-wall');
    const reference = run(2.5e-5).ballAfter.linearVelocity[0];
    const errors = [4e-4, 2e-4, 1e-4].map((dt) => Math.abs(run(dt).ballAfter.linearVelocity[0] - reference));
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    for (const order of orders) expect(Math.abs(order - 4)).toBeLessThan(0.5);
  });
});

describe('VER-P13 time step convergence of a representative kick (IV-10-C の D02、記録)', () => {
  it('with the leg and friction, the errors of the ball velocity, R × spin and t_c decrease as Δt_c is halved', () => {
    // 脚あり・摩擦あり・偏心。摩擦の正則化の折れ目をまたぐので、一律の 4 次は求めない（06 VER-P13）。数値は 06 §4.8 の記録
    const run = (dt: number) => solve(obliqueSetup(), params({ gravity: G, timeStep: dt, eventTimeTolerance: 1e-14, leg: leg() }), 'finite-mass');
    const reference = run(2.5e-7);
    const errors = [4e-6, 2e-6, 1e-6].map((dt) => {
      const r = run(dt);
      return {
        velocity: Math.hypot(...sub(r.ballAfter.linearVelocity, reference.ballAfter.linearVelocity)),
        spin: R * Math.hypot(...sub(r.ballAfter.angularVelocity, reference.ballAfter.angularVelocity)),
        duration: Math.abs(r.duration - reference.duration),
      };
    });
    for (let i = 1; i < errors.length; i++) {
      expect(errors[i]!.velocity + errors[i]!.spin).toBeLessThan(errors[i - 1]!.velocity + errors[i - 1]!.spin);
    }
    // 既定の刻み（10⁻⁶ s）の差は、速度で 10⁻⁶ m/s 未満（TOL-B の目安の確認、仮置き）
    expect(errors[2]!.velocity + errors[2]!.spin).toBeLessThan(1e-6);
  }, 30_000); // 細かい刻みの参照解（約 3 万ステップ × 脚あり）を含むため、既定の 5 s より長く取る
});

describe('VER-P14 errors and warnings (flat)', () => {
  it('(b) the sphere surface without R_f is rejected (P-45)', () => {
    const r = solveAreaContact(headOnSetup(10), params({ surface: 'sphere' }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
  });

  it('(c) contact-unstable when the approach reaches the ball radius', () => {
    // 内圧を下げて深く押し込む（h ≥ R）
    const r = solveAreaContact(headOnSetup(25), params({ gaugePressure: 1e3, friction: 0 }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('contact-unstable');
  });

  it("(c') contact-unstable at t = 0 when the setup already has h ≥ R (IV-10-C の H02：判定する時刻)", () => {
    const setup = headOnSetup(10);
    const deep: ImpactSetup = { ...setup, ball: { ...setup.ball, position: sub(setup.ball.position, scale(NORMAL, R)) } };
    const r = solveAreaContact(deep, params(), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('contact-unstable');
  });

  it('(d) contact-off-face when the contact point leaves the +z_b face', () => {
    const lx = foot.shape.dimensions[0];
    const pose = footPose(NORMAL, lx / 2 - 1e-4, 0);
    const codes = [5, -5].map((vz) => {
      const s = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [10, 0, vz] });
      const r = solveAreaContact(s, params({ friction: 0 }), 'kinematic-wall');
      return r.ok ? 'ok' : r.error.code;
    });
    expect(codes).toContain('contact-off-face');
  });

  it('(e) contact-area-exceeds-face and the overhang equal the maximum computed from the history', () => {
    const r = solve(headOnSetup(20), params(), 'finite-mass');
    const [lx, ly] = foot.shape.dimensions;
    const { history } = r;
    let overhang = 0;
    let radius = 0;
    for (let i = 0; i < history.time.length; i++) {
      const q: [number, number, number, number] = [
        history.footOrientation[4 * i]!, history.footOrientation[4 * i + 1]!, history.footOrientation[4 * i + 2]!, history.footOrientation[4 * i + 3]!,
      ];
      const footPos: Vec3 = [history.footPosition[3 * i]!, history.footPosition[3 * i + 1]!, history.footPosition[3 * i + 2]!];
      const point: Vec3 = [history.contactPoint[3 * i]!, history.contactPoint[3 * i + 1]!, history.contactPoint[3 * i + 2]!];
      const local = rotate(conjugate(q), sub(point, footPos)); // 足の重心から。面の中心は (0, 0, L_z/2)
      const a = history.area!.contactRadius![i]!;
      radius = Math.max(radius, a);
      overhang = Math.max(overhang, Math.abs(local[0]) + a - lx / 2, Math.abs(local[1]) + a - ly / 2);
    }
    expect(r.warnings).toContain('contact-area-exceeds-face');
    expectClose(r.area!.maxFaceOverhang!, overhang, { relative: 1e-12, absolute: 1e-15 });
    expectClose(r.area!.maxContactRadius!, radius, { relative: 0, absolute: 0 });
    // 幅 0.10 m の面では h ≈ 12 mm ではみ出す（05 §6.16.6）。この構成の h_max はそれより大きい
    expect(r.maxApproach).toBeGreaterThan(0.012);
  });

  it('a shallow contact stays inside the face and has no warning', () => {
    const r = solve(headOnSetup(0.5), params(), 'kinematic-wall');
    expect(r.warnings).not.toContain('contact-area-exceeds-face');
    expect(r.area!.maxFaceOverhang!).toBe(0);
    expect(r.area).toMatchObject({ surface: 'flat', footSurfaceRadius: null });
  });
});

const SHANK_MASS = 3.16;
const SHANK_LENGTH = 0.434;
const shankInertia = (rx: number, ry: number, rz: number): Mat3 => {
  const s = SHANK_MASS * SHANK_LENGTH * SHANK_LENGTH;
  return [s * rx * rx, 0, 0, 0, s * ry * ry, 0, 0, 0, s * rz * rz];
};

function leg(overrides: Partial<LegParameters> = {}): LegParameters {
  return {
    shank: { mass: SHANK_MASS, length: SHANK_LENGTH, centerOfMassFromKnee: 0.4459, inertiaBody: shankInertia(0.249, 0.255, 0.103) },
    ankleInFoot: [-0.08, 0, 0.04], plantarflexion: Math.PI / 3,
    rotationalStiffness: 200, rotationalDamping: 0, jointStiffness: 1e8, jointDamping: 2e4, gapThreshold: 1e-3, knee: 'free',
    ...overrides,
  };
}

describe('VER-P15 combination with the leg model', () => {
  it('with the ankle springs and dampers at zero, the foot and ball match the area contact without the leg', () => {
    const setup = obliqueSetup();
    const a = solve(setup, params({ gravity: G }), 'finite-mass');
    const b = solve(setup, params({ gravity: G, leg: leg({ rotationalStiffness: 0, rotationalDamping: 0, jointStiffness: 0, jointDamping: 0 }) }), 'finite-mass');
    expect(b.duration).toBe(a.duration);
    expectAllClose(b.ballAfter.linearVelocity, a.ballAfter.linearVelocity, { relative: 1e-12, absolute: 1e-12 });
    expectAllClose(b.footAfter.angularVelocity, a.footAfter.angularVelocity, { relative: 1e-12, absolute: 1e-12 });
  });

  it('the energy balance closes with the leg (05 §6.15.7 with ΔP V for the ball spring)', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ gravity: G, leg: leg({ rotationalDamping: 0.5 }) }), 'finite-mass');
    const e = r.energy!;
    const l = r.leg!.energy;
    const predicted = e.kineticBefore - e.dampingWork - e.frictionWork - e.residualSpringEnergy - l.ankleSpringEnergy - l.jointSpringEnergy
      - l.ankleDampingWork - l.jointDampingWork + e.gravityWork + l.kneeDriveWork;
    expectClose(e.kineticAfter, predicted, { relative: 1e-8, absolute: 0 });
  });
});

describe('VER-P16 the point contact is unchanged', () => {
  it('compliant results have no area fields', () => {
    const r = solveCompliantContact(headOnSetup(10), params(), 'kinematic-wall');
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.area).toBeNull();
    expect(r.value.history.area).toBeNull();
  });
});
