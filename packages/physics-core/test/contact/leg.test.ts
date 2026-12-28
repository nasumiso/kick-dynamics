// VER-L01〜L12（docs/06-validation.md §4.7）：脚のモデル（05 §6.15）。
// 期待値は実装を写さず、2a（§6.14、VER-K で検証済み）、線形の 3 自由度の系の厳密解（行列の指数関数）、
// 足と下腿を 1 つの剛体にした別の積分、運動量・角運動量・エネルギーの収支から求める。
// 値はテスト用：ボール・足は fixtures、下腿・足首は 05 §10.2 の P-34〜P-44 の水準。
import { describe, expect, it } from 'vitest';
import { angularMomentum, inertiaWorld, kineticEnergy } from '../../src/bodies/dynamics';
import type { RigidBodyState } from '../../src/bodies/types';
import {
  solveCompliantContact, type CompliantContactParameters, type ContactResult, type LegParameters,
} from '../../src/contact/compliant';
import type { ImpactSetup } from '../../src/contact/types';
import { inverse, mulVec, type Mat3 } from '../../src/math/mat3';
import {
  conjugate, derivative as quatDerivative, fromAxisAngle, multiply as quatMultiply, normalize as normalizeQuat, rotate, type Quat,
} from '../../src/math/quat';
import { add, addScaled, cross, dot, length, scale, sub, type Vec3 } from '../../src/math/vec3';
import { expectAllClose, expectClose } from '../tolerance';
import { ball, ballMass, foot, footMass, footPose, makeSetup } from './fixtures';

const EVENT_TOLERANCE = 1e-9;
const G = 9.80665;

function params(overrides: Partial<CompliantContactParameters> = {}): CompliantContactParameters {
  return {
    ball, foot, gaugePressure: 88260, damping: 25.5, friction: 0.5, regularizationSpeed: 0.1,
    timeStep: 1e-6, gravity: 0, maxTime: 0.1, eventTimeTolerance: EVENT_TOLERANCE, ...overrides,
  };
}

const SHANK_MASS = 3.16;
const SHANK_LENGTH = 0.434;
const LAMBDA = 0.4459;
const shankInertia = (rx: number, ry: number, rz: number): Mat3 => {
  const s = SHANK_MASS * SHANK_LENGTH * SHANK_LENGTH;
  return [s * rx * rx, 0, 0, 0, s * ry * ry, 0, 0, 0, s * rz * rz];
};

function leg(overrides: Partial<LegParameters> = {}): LegParameters {
  return {
    shank: { mass: SHANK_MASS, length: SHANK_LENGTH, centerOfMassFromKnee: LAMBDA, inertiaBody: shankInertia(0.249, 0.255, 0.103) },
    ankleInFoot: [-0.08, 0, 0.04], plantarflexion: Math.PI / 3,
    rotationalStiffness: 200, rotationalDamping: 0, jointStiffness: 1e8, jointDamping: 2e4, gapThreshold: 1e-3, knee: 'free',
    ...overrides,
  };
}

function solve(setup: ImpactSetup, p: CompliantContactParameters): ContactResult {
  const r = solveCompliantContact(setup, p, 'finite-mass');
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

const NORMAL: Vec3 = [1, 0, 0];
const headOn = footPose(NORMAL, 0, 0);

/** 偏心・斜めの構成（VER-K と同じ形）。 */
function obliqueSetup(): ImpactSetup {
  const n: Vec3 = [Math.cos(0.3), Math.sin(0.3) * 0.2, Math.sin(0.3)];
  const len = Math.hypot(...n);
  const normal: Vec3 = [n[0] / len, n[1] / len, n[2] / len];
  const pose = footPose(normal, 0.06, -0.02);
  return makeSetup({
    normal, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [22, 3, 2], footAngularVelocity: [1, -2, 4],
  });
}

function shankMassProps(s: RigidBodyState) {
  return { mass: SHANK_MASS, inertiaWorld: inertiaWorld(leg().shank.inertiaBody, s.orientation) };
}

/** 05 §6.15.3 の初期の下腿（テスト用に独立に組み立てる）。 */
function initialShank(setupFoot: RigidBodyState, l: LegParameters): RigidBodyState {
  const qS = quatMultiply(setupFoot.orientation, fromAxisAngle([0, 1, 0], -l.plantarflexion));
  const ankle = add(setupFoot.position, rotate(setupFoot.orientation, l.ankleInFoot));
  const position = sub(ankle, rotate(qS, [0, 0, -(1 - l.shank.centerOfMassFromKnee) * l.shank.length]));
  return {
    position, orientation: qS, angularVelocity: setupFoot.angularVelocity,
    linearVelocity: add(setupFoot.linearVelocity, cross(setupFoot.angularVelocity, sub(position, setupFoot.position))),
  };
}

function momentum(...bodies: Array<[number, RigidBodyState]>): Vec3 {
  return bodies.reduce<Vec3>((acc, [m, s]) => addScaled(acc, s.linearVelocity, m), [0, 0, 0]);
}

function kinetic(b: RigidBodyState, f: RigidBodyState, s: RigidBodyState): number {
  return kineticEnergy(ballMass(), b) + kineticEnergy(footMass(f.orientation), f) + kineticEnergy(shankMassProps(s), s);
}

describe('VER-L01 decoupled limit (05 §6.15.8)', () => {
  it('with no ankle springs, the foot and the ball follow the 2a solution', () => {
    const setup = obliqueSetup();
    const p = params({ gravity: G });
    const a = solve(setup, p);
    const b = solve(setup, { ...p, leg: leg({ rotationalStiffness: 0, rotationalDamping: 0, jointStiffness: 0, jointDamping: 0 }) });
    const tol = { relative: 1e-12, absolute: 1e-12 };
    expect(b.duration).toBe(a.duration);
    expectAllClose(b.ballAfter.linearVelocity, a.ballAfter.linearVelocity, tol);
    expectAllClose(b.ballAfter.angularVelocity, a.ballAfter.angularVelocity, tol);
    expectAllClose(b.footAfter.linearVelocity, a.footAfter.linearVelocity, tol);
    expectAllClose(b.footAfter.angularVelocity, a.footAfter.angularVelocity, tol);
    expectClose(b.peakNormalForce, a.peakNormalForce, tol);
    // 下腿は重力だけで動く
    const s0 = initialShank(setup.foot, leg());
    expectAllClose(b.leg!.shankAfter.linearVelocity, add(s0.linearVelocity, [0, -G * b.duration, 0]), { relative: 1e-12, absolute: 1e-12 });
  });
});

// ---- VER-L02：1 次元の 3 質点（05 §6.15.8）。厳密解は行列の指数関数（スケーリングと 2 乗、Taylor 展開）で求める ----

type Matrix = number[][];
const matMul = (a: Matrix, b: Matrix): Matrix => a.map((row) => b[0]!.map((_, j) => row.reduce((s, x, k) => s + x * b[k]![j]!, 0)));
function expm(a: Matrix, t: number): Matrix {
  const n = a.length;
  const normA = Math.max(...a.map((row) => row.reduce((s, x) => s + Math.abs(x), 0))) * t;
  const squarings = Math.max(0, Math.ceil(Math.log2(normA)) + 4);
  const h = t / 2 ** squarings;
  const identity: Matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  let result: Matrix = identity.map((r) => [...r]);
  let term: Matrix = identity.map((r) => [...r]);
  for (let k = 1; k <= 30; k++) {
    term = matMul(term, a).map((r) => r.map((x) => (x * h) / k));
    result = result.map((r, i) => r.map((x, j) => x + term[i]![j]!));
  }
  for (let i = 0; i < squarings; i++) result = matMul(result, result);
  return result;
}

describe('VER-L02 one-dimensional three-body chain', () => {
  const L = { ankleInFoot: [0, 0, -foot.shape.dimensions[2] / 2] as Vec3, plantarflexion: Math.PI, rotationalStiffness: 0, rotationalDamping: 0 };
  for (const [name, c, cJ] of [['undamped', 0, 0], ['damped', 25.5, 2e4]] as const) {
    it(name, () => {
      const kJ = 1e8;
      const v0 = 25;
      const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [v0, 0, 0] });
      const p = params({ damping: c, friction: 0, leg: leg({ ...L, jointStiffness: kJ, jointDamping: cJ }) });
      const r = solve(setup, p);
      // x = (ボール, 足, 下腿) の x 方向の変位、δ = Δx_A − Δx_B、足首の食い違い g = Δx_A − Δx_S
      const k = 2 * Math.PI * ball.radius * p.gaugePressure;
      const m = [ball.mass, foot.mass, SHANK_MASS];
      const K = [[k, -k, 0], [-k, k + kJ, -kJ], [0, -kJ, kJ]];
      const C = [[c, -c, 0], [-c, c + cJ, -cJ], [0, -cJ, cJ]];
      const A: Matrix = Array.from({ length: 6 }, () => Array(6).fill(0));
      for (let i = 0; i < 3; i++) {
        A[i]![i + 3] = 1;
        for (let j = 0; j < 3; j++) {
          A[i + 3]![j] = -K[i]![j]! / m[i]!;
          A[i + 3]![j + 3] = -C[i]![j]! / m[i]!;
        }
      }
      const x0 = [0, 0, 0, 0, v0, v0];
      const at = (t: number) => mulVec6(expm(A, t), x0);
      const deltaOf = (x: number[]) => x[1]! - x[0]!;
      const rawForce = (x: number[]) => k * deltaOf(x) - c * (x[3]! - x[4]!);
      const ended = (x: number[]) => !(deltaOf(x) > 0) || !(rawForce(x) > 0);
      // 終わりの時刻：粗く探してから二分法
      let lo = 1e-5;
      while (!ended(at(lo + 1e-5))) lo += 1e-5;
      let hi = lo + 1e-5;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (ended(at(mid))) hi = mid; else lo = mid;
      }
      const tc = hi;
      expect(r.duration).toBeGreaterThanOrEqual(tc - 1e-12);
      expect(r.duration).toBeLessThanOrEqual(tc + EVENT_TOLERANCE + 1e-12);
      const end = at(r.duration);
      expectClose(r.ballAfter.linearVelocity[0], end[3]!, { relative: 1e-8, absolute: 1e-9 });
      expectClose(r.footAfter.linearVelocity[0], end[4]!, { relative: 1e-8, absolute: 1e-9 });
      expectClose(r.leg!.shankAfter.linearVelocity[0], end[5]!, { relative: 1e-8, absolute: 1e-9 });
      const h = r.history;
      for (let i = 0; i < h.time.length; i += 499) {
        const x = at(h.time[i]!);
        // 足首の速い振動（約 1.7 kHz）で RK4 の誤差が VER-K01 より大きい（δ の相対 約 10⁻⁸）
        expectClose(h.approach[i]!, deltaOf(x), { relative: 0, absolute: 1e-9 });
        // 食い違いは 10⁻⁶〜10⁻⁵ m で、足首の速いモードの RK4 の誤差が相対 10⁻⁵ 程度になる。絶対値で比べる（**仮置き**）
        expectClose(h.leg!.jointGap[i]!, Math.abs(x[1]! - x[2]!), { relative: 0, absolute: 1e-10 });
      }
      // 横の成分と回転は生じない
      expectAllClose(r.footAfter.angularVelocity, [0, 0, 0], { relative: 0, absolute: 1e-9 });
    });
  }
});

// IV-09 の導出（derivation.md §7、reference.py）の閉形式の値と、実装の出力を直接比べる（IV-09-R の H05）。
// k = 60000 N/m・k_J = 120000 N/m はモードを見やすくするための検証用の値で、既定の値ではない
describe('VER-L02 against the IV-09 closed-form reference values', () => {
  const L = { ankleInFoot: [0, 0, -foot.shape.dimensions[2] / 2] as Vec3, plantarflexion: Math.PI, rotationalStiffness: 0, rotationalDamping: 0 };
  const k = 60000;
  const kJ = 120000;
  const cases = [
    { name: 'undamped', beta: 0, tc: 0.007739461487885686, separating: 18.92821736475549, ball: 39.25724518991524, foot: 20.32902782515976, shank: 21.431819993083778, maxGap: 0.030947523366281572 },
    { name: 'proportional damping β = 1e-4 s', beta: 1e-4, tc: 0.00770516721411949, separating: 17.531963453219202, ball: 38.28588791290416, foot: 20.753924459684953, shank: 21.402645204376352, maxGap: 0.02932510172424531 },
  ];
  for (const e of cases) {
    it(e.name, () => {
      const setup = makeSetup({ normal: NORMAL, footArm: headOn.arm, footOrientation: headOn.orientation, footPointVelocity: [25, 0, 0] });
      const p = params({ gaugePressure: k / (2 * Math.PI * ball.radius), damping: e.beta * k, friction: 0, leg: leg({ ...L, jointStiffness: kJ, jointDamping: e.beta * kJ }) });
      const r = solve(setup, p);
      // 終わりの時刻は [t_c, t_c + 二分法の許容値] にある（05 §6.14.5）
      expect(r.duration).toBeGreaterThanOrEqual(e.tc - 1e-12);
      expect(r.duration).toBeLessThanOrEqual(e.tc + EVENT_TOLERANCE + 1e-12);
      expect(r.endReason).toBe(e.beta === 0 ? 'separation' : 'force-zero');
      // ボールは終わりで力が 0 なので、時刻の誤差の影響を受けない。RK4 の誤差の幅（**仮置き**）
      expectClose(r.ballAfter.linearVelocity[0], e.ball, { relative: 1e-8, absolute: 0 });
      // 足と下腿は、終わりでも足首のばねの力 |J| ≤ k_J·max|h|（減衰の項を含めて 1 割の余裕）で加速しているので、
      // 時刻の誤差（≤ 二分法の許容値）の分だけ速度がずれる：|Δv| ≤ |J|/m · 許容値。根拠のある上限
      const jointForceBound = 1.1 * kJ * e.maxGap;
      const footTol = (jointForceBound / foot.mass) * EVENT_TOLERANCE;
      const shankTol = (jointForceBound / SHANK_MASS) * EVENT_TOLERANCE;
      expectClose(r.footAfter.linearVelocity[0], e.foot, { relative: 0, absolute: footTol });
      expectClose(r.leg!.shankAfter.linearVelocity[0], e.shank, { relative: 0, absolute: shankTol });
      expectClose(r.ballAfter.linearVelocity[0] - r.footAfter.linearVelocity[0], e.separating, { relative: 0, absolute: footTol + 1e-8 });
      // サンプルの最大は連続の最大より最大 sup|h''|·Δt_c²/8（約 10⁻⁹ m）低くなりうる。RK4 の誤差（相対 約 10⁻⁸）と合わせた幅（**仮置き**）
      expectClose(r.leg!.maxJointGap, e.maxGap, { relative: 0, absolute: 2e-9 });
      expect(r.warnings).toContain('ankle-gap');
    });
  }
});

function mulVec6(m: Matrix, x: number[]): number[] {
  return m.map((row) => row.reduce((s, a, j) => s + a * x[j]!, 0));
}

// ---- VER-L03：足首を剛にした極限。足と下腿を 1 つの剛体にした接触を、テストの中で別に積分する（μ = 0、g = 0） ----

interface Merged { readonly mass: number; readonly inertiaBody: Mat3; readonly comInFoot: Vec3 }

function mergedBody(l: LegParameters): Merged {
  const qRel = fromAxisAngle([0, 1, 0], -l.plantarflexion); // 下腿の姿勢（足の物体座標）
  const shankCom = sub(l.ankleInFoot, rotate(qRel, [0, 0, -(1 - l.shank.centerOfMassFromKnee) * l.shank.length]));
  const mass = foot.mass + l.shank.mass;
  const comInFoot = scale(shankCom, l.shank.mass / mass);
  const parallel = (m: number, r: Vec3): Mat3 => {
    const rr = dot(r, r);
    return [m * (rr - r[0] * r[0]), -m * r[0] * r[1], -m * r[0] * r[2], -m * r[1] * r[0], m * (rr - r[1] * r[1]), -m * r[1] * r[2], -m * r[2] * r[0], -m * r[2] * r[1], m * (rr - r[2] * r[2])];
  };
  const shankInFoot = inertiaWorld(l.shank.inertiaBody, qRel);
  const a = parallel(foot.mass, scale(comInFoot, -1));
  const b = parallel(l.shank.mass, sub(shankCom, comInFoot));
  const inertiaBody = foot.inertiaBody.map((x, i) => x + shankInFoot[i]! + a[i]! + b[i]!) as unknown as Mat3;
  return { mass, inertiaBody, comInFoot };
}

/** ボールと 1 つの剛体（接触面は足の +z_b 面）の接触を RK4 で積分する（μ = 0、g = 0、05 §6.14 の式を独立に書いたもの）。 */
function solveMerged(setup: ImpactSetup, p: CompliantContactParameters, body: Merged): Vec3 {
  const k = 2 * Math.PI * ball.radius * p.gaugePressure;
  const invI = inverse(body.inertiaBody);
  const face: Vec3 = sub([0, 0, foot.shape.dimensions[2] / 2], body.comInFoot);
  type S = { xb: Vec3; vb: Vec3; x: Vec3; v: Vec3; q: Quat; w: Vec3 };
  const forces = (s: S) => {
    const n = rotate(s.q, [0, 0, 1]);
    const c = add(s.x, rotate(s.q, face));
    const dist = dot(sub(s.xb, c), n);
    const point = addScaled(s.xb, n, -dist);
    const un = dot(sub(s.vb, add(s.v, cross(s.w, sub(point, s.x)))), n);
    const raw = k * (ball.radius - dist) - p.damping * un;
    return { n, point, raw, delta: ball.radius - dist, fn: Math.max(raw, 0) };
  };
  const deriv = (s: S) => {
    const f = forces(s);
    const F = scale(f.n, f.fn);
    const torque = cross(sub(f.point, s.x), scale(F, -1));
    const qi = conjugate(s.q);
    const wb = rotate(qi, s.w);
    const alpha = rotate(s.q, mulVec(invI, sub(rotate(qi, torque), cross(wb, mulVec(body.inertiaBody, wb)))));
    return { xb: s.vb, vb: scale(F, 1 / ball.mass), x: s.v, v: scale(F, -1 / body.mass), q: quatDerivative(s.q, s.w), w: alpha };
  };
  const adv = (s: S, d: ReturnType<typeof deriv>, h: number): S => ({
    xb: addScaled(s.xb, d.xb, h), vb: addScaled(s.vb, d.vb, h), x: addScaled(s.x, d.x, h), v: addScaled(s.v, d.v, h),
    q: [0, 1, 2, 3].map((i) => s.q[i]! + d.q[i]! * h) as unknown as Quat, w: addScaled(s.w, d.w, h),
  });
  const rk = (s: S, h: number): S => {
    const k1 = deriv(s); const k2 = deriv(adv(s, k1, h / 2)); const k3 = deriv(adv(s, k2, h / 2)); const k4 = deriv(adv(s, k3, h));
    const mix = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 => [0, 1, 2].map((i) => (a[i]! + 2 * b[i]! + 2 * c[i]! + d[i]!) / 6) as unknown as Vec3;
    const n = adv(s, {
      xb: mix(k1.xb, k2.xb, k3.xb, k4.xb), vb: mix(k1.vb, k2.vb, k3.vb, k4.vb), x: mix(k1.x, k2.x, k3.x, k4.x), v: mix(k1.v, k2.v, k3.v, k4.v),
      q: [0, 1, 2, 3].map((i) => (k1.q[i]! + 2 * k2.q[i]! + 2 * k3.q[i]! + k4.q[i]!) / 6) as unknown as Quat, w: mix(k1.w, k2.w, k3.w, k4.w),
    }, h);
    return { ...n, q: normalizeQuat(n.q) };
  };
  const fq = setup.foot.orientation;
  const x = add(setup.foot.position, rotate(fq, body.comInFoot));
  let s: S = {
    xb: setup.ball.position, vb: setup.ball.linearVelocity, x, q: fq, w: setup.foot.angularVelocity,
    v: add(setup.foot.linearVelocity, cross(setup.foot.angularVelocity, sub(x, setup.foot.position))),
  };
  const ended = (t: S) => { const f = forces(t); return !(f.delta > 0) || !(f.raw > 0); };
  for (let i = 0; i < 1e6; i++) {
    const next = rk(s, p.timeStep);
    if (ended(next)) {
      let lo = 0; let hi = p.timeStep; let end = next;
      while (hi - lo > EVENT_TOLERANCE) { const mid = (lo + hi) / 2; const t = rk(s, mid); if (ended(t)) { hi = mid; end = t; } else lo = mid; }
      return end.vb;
    }
    s = next;
  }
  throw new Error('merged contact did not end');
}

describe('VER-L03 rigid-ankle limit', () => {
  it('approaches the contact of one rigid body made of the foot and the shank as the ankle stiffens (仮置きの判定：単調に小さくなる)', () => {
    const setup = makeSetup({ ...(() => { const pose = footPose(NORMAL, 0.05, 0.02); return { footArm: pose.arm, footOrientation: pose.orientation }; })(), normal: NORMAL, footPointVelocity: [20, 2, 1] });
    const p = params({ friction: 0 });
    const base = leg({ rotationalStiffness: 1e4, rotationalDamping: 1, jointStiffness: 1e7, jointDamping: 2e3 });
    const reference = solveMerged(setup, p, mergedBody(base));
    const stiffened = (lambda: number, timeStep: number) => solve(setup, {
      ...p,
      timeStep,
      leg: {
        ...base, rotationalStiffness: base.rotationalStiffness * lambda, rotationalDamping: base.rotationalDamping * lambda,
        jointStiffness: base.jointStiffness * lambda, jointDamping: base.jointDamping * lambda,
      },
    });
    const lambdas = [1, 10, 100];
    const solutions = lambdas.map((lambda) => stiffened(lambda, p.timeStep).ballAfter.linearVelocity);
    const diffs = solutions.map((velocity) => length(sub(velocity, reference)));
    // 刻みの誤差を分ける（IV-09 の H02）：Δt_c を半分にした差（刻みの誤差の目安）と、1 つの剛体の解の刻みの誤差が、
    // 極限への差より十分小さいこと（1/100 以下。**仮置き**）
    const stepErrors = lambdas.map((lambda, i) => length(sub(solutions[i]!, stiffened(lambda, p.timeStep / 2).ballAfter.linearVelocity)));
    const referenceStepError = length(sub(reference, solveMerged(setup, { ...p, timeStep: p.timeStep / 2 }, mergedBody(base))));
    for (let i = 0; i < lambdas.length; i++) expect(stepErrors[i]! + referenceStepError).toBeLessThan(diffs[i]! / 100);
    expect(diffs[1]!).toBeLessThan(diffs[0]!);
    expect(diffs[2]!).toBeLessThan(diffs[1]!);
  }, 30_000); // 半分の刻みの解（脚あり 3 通り）を含み、CI の実行機の速さで 2〜5 s にばらつくため、既定の 5 s より長く取る
});

describe('VER-L04 momentum', () => {
  it('total momentum changes by (m_A + m_B + m_S) g t_c (free knee)', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ gravity: G, leg: leg() }));
    const s0 = initialShank(setup.foot, leg());
    const change = sub(
      momentum([ball.mass, r.ballAfter], [foot.mass, r.footAfter], [SHANK_MASS, r.leg!.shankAfter]),
      momentum([ball.mass, setup.ball], [foot.mass, setup.foot], [SHANK_MASS, s0]),
    );
    expectAllClose(change, [0, -(ball.mass + foot.mass + SHANK_MASS) * G * r.duration, 0], { relative: 1e-10, absolute: 1e-9 });
  });
});

describe('VER-L05 angular momentum (g = 0, free knee, c_J = 0)', () => {
  // ペナルティの減衰 −c_J ġ は g と平行でなく、2 点（a_A と a_S、距離 |g|）に働くので、全角運動量を ∫ g × F_J dt だけ変える
  // （05 §6.15.4。既定の値で相対 約 5×10⁻⁷）。中心力のばねの項だけなら保存する。
  it('total angular momentum about a fixed point is conserved', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ leg: leg({ rotationalDamping: 0.5, jointDamping: 0 }) }));
    const s0 = initialShank(setup.foot, leg());
    const origin: Vec3 = [0, 0, 0];
    const total = (b: RigidBodyState, f: RigidBodyState, s: RigidBodyState) =>
      add(add(angularMomentum(ballMass(), b, origin), angularMomentum(footMass(f.orientation), f, origin)), angularMomentum(shankMassProps(s), s, origin));
    expectAllClose(total(r.ballAfter, r.footAfter, r.leg!.shankAfter), total(setup.ball, setup.foot, s0), { relative: 1e-9, absolute: 1e-9 });
  });
});

describe('VER-L06 energy conservation (no damping, μ = 0, g = 0)', () => {
  it('kinetic energy plus the ankle spring energies at the end equal the initial kinetic energy', () => {
    const setup = obliqueSetup();
    const r = solve(setup, params({ damping: 0, friction: 0, leg: leg({ jointDamping: 0, rotationalDamping: 0 }) }));
    const s0 = initialShank(setup.foot, leg());
    const e = r.leg!.energy;
    expect(r.endReason).toBe('separation');
    expectClose(kinetic(r.ballAfter, r.footAfter, r.leg!.shankAfter) + e.ankleSpringEnergy + e.jointSpringEnergy, kinetic(setup.ball, setup.foot, s0), { relative: 1e-9, absolute: 0 });
  });
});

describe('VER-L07 energy balance (05 §6.15.7)', () => {
  for (const knee of ['free', 'driven'] as const) {
    it(`balances with all damping and friction (${knee} knee, g = ${G})`, () => {
      const setup = obliqueSetup();
      const r = solve(setup, params({ gravity: G, leg: leg({ rotationalDamping: 0.5, knee }) }));
      const s0 = initialShank(setup.foot, leg());
      const e = r.energy!;
      const l = r.leg!.energy;
      expectClose(e.kineticBefore, kinetic(setup.ball, setup.foot, s0), { relative: 1e-12, absolute: 0 });
      expectClose(e.kineticAfter, kinetic(r.ballAfter, r.footAfter, r.leg!.shankAfter), { relative: 1e-12, absolute: 0 });
      for (const work of [e.dampingWork, e.frictionWork, l.ankleDampingWork, l.jointDampingWork]) expect(work).toBeGreaterThanOrEqual(0);
      if (knee === 'free') expect(l.kneeDriveWork).toBe(0);
      else expect(l.kneeDriveWork).not.toBe(0);
      const predicted = e.kineticBefore - e.dampingWork - e.frictionWork - e.residualSpringEnergy - l.ankleSpringEnergy - l.jointSpringEnergy
        - l.ankleDampingWork - l.jointDampingWork + e.gravityWork + l.kneeDriveWork;
      expectClose(e.kineticAfter, predicted, { relative: 1e-8, absolute: 0 });
    });
  }
});

describe('VER-L08 penalty convergence (record)', () => {
  it('the joint gap shrinks about as 1/k_J and the ball velocity converges', () => {
    const setup = obliqueSetup();
    const runs = [1e7, 1e8, 1e9].map((kJ) => solve(setup, params({ gravity: G, leg: leg({ jointStiffness: kJ, jointDamping: 2e4 * Math.sqrt(kJ / 1e8) }) })));
    const gaps = runs.map((r) => r.leg!.maxJointGap);
    expect(gaps[0]! / gaps[1]!).toBeGreaterThan(5);
    expect(gaps[1]! / gaps[2]!).toBeGreaterThan(5);
    const d01 = length(sub(runs[0]!.ballAfter.linearVelocity, runs[1]!.ballAfter.linearVelocity));
    const d12 = length(sub(runs[1]!.ballAfter.linearVelocity, runs[2]!.ballAfter.linearVelocity));
    expect(d12).toBeLessThan(d01);
  });
});

describe('VER-L09 time-step convergence', () => {
  it('a frictionless eccentric case converges at about 4th order (TOL-B：理論次数 ±0.5、仮置き)', () => {
    const setup = obliqueSetup();
    // 終わりの時刻の打ち切り幅による差（足首の力で足は終わりでも加速している）が刻みの誤差より小さくなるよう、δ_t を小さくする
    const p = (dt: number) => params({ friction: 0, timeStep: dt, eventTimeTolerance: 1e-14, leg: leg() });
    const reference = solve(setup, p(5e-7));
    const steps = [1.6e-5, 8e-6, 4e-6];
    const errors = steps.map((dt) => {
      const r = solve(setup, p(dt));
      return length(sub(r.ballAfter.linearVelocity, reference.ballAfter.linearVelocity)) + ball.radius * length(sub(r.ballAfter.angularVelocity, reference.ballAfter.angularVelocity))
        + length(sub(r.footAfter.linearVelocity, reference.footAfter.linearVelocity));
    });
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    for (const o of orders) expect(Math.abs(o - 4)).toBeLessThanOrEqual(0.5);
  });
});

/** 平面 z = 0 についての鏡映（VER-K11 と同じ）。 */
function mirrorState(s: RigidBodyState): RigidBodyState {
  const [x, y, z, w] = s.orientation;
  return {
    position: [s.position[0], s.position[1], -s.position[2]],
    linearVelocity: [s.linearVelocity[0], s.linearVelocity[1], -s.linearVelocity[2]],
    angularVelocity: [-s.angularVelocity[0], -s.angularVelocity[1], s.angularVelocity[2]],
    orientation: [-x, -y, z, w],
  };
}

describe('VER-L10 mirror symmetry', () => {
  it('mirrored input (with the ankle y_b component reversed) gives the mirrored result', () => {
    const setup = obliqueSetup();
    const footMirrored = mirrorState(setup.foot);
    // 足の y_b を反転して右手系に戻す（VER-K11）。足首の点の y_b 成分も反転する
    const mirrored: ImpactSetup = {
      ball: mirrorState(setup.ball), foot: { ...footMirrored, orientation: quatMultiply(footMirrored.orientation, [1, 0, 0, 0]) },
      contactPoint: [setup.contactPoint[0], setup.contactPoint[1], -setup.contactPoint[2]],
      contactNormal: [setup.contactNormal[0], setup.contactNormal[1], -setup.contactNormal[2]],
    };
    const l = leg({ ankleInFoot: [-0.08, 0.02, 0.04], rotationalDamping: 0.5 });
    const a = solve(setup, params({ gravity: G, leg: l }));
    const b = solve(mirrored, params({ gravity: G, leg: { ...l, ankleInFoot: [-0.08, -0.02, 0.04] } }));
    const tol = { relative: 1e-9, absolute: 1e-9 };
    expectAllClose(b.ballAfter.linearVelocity, mirrorState(a.ballAfter).linearVelocity, tol);
    expectAllClose(b.ballAfter.angularVelocity, mirrorState(a.ballAfter).angularVelocity, tol);
    expectAllClose(b.leg!.shankAfter.linearVelocity, mirrorState(a.leg!.shankAfter).linearVelocity, tol);
    expectAllClose(b.leg!.shankAfter.angularVelocity, mirrorState(a.leg!.shankAfter).angularVelocity, tol);
    expectClose(b.duration, a.duration, { relative: 0, absolute: 2 * EVENT_TOLERANCE });
  });
});

describe('VER-L11 initial state (05 §6.15.3)', () => {
  it('starts with no gap, no relative motion, no rotation offset and the shank axis at θ_p', () => {
    const setup = obliqueSetup();
    const l = leg();
    const r = solve(setup, params({ leg: l }));
    const h = r.history.leg!;
    expect(h.jointGap[0]).toBeLessThan(1e-15);
    expectAllClose([h.ankleRotation[0]!, h.ankleRotation[1]!, h.ankleRotation[2]!], [0, 0, 0], { relative: 0, absolute: 1e-15 });
    const qS: Quat = [h.shankOrientation[0]!, h.shankOrientation[1]!, h.shankOrientation[2]!, h.shankOrientation[3]!];
    const axisInFoot = rotate(conjugate(setup.foot.orientation), rotate(qS, [0, 0, 1]));
    expectAllClose(axisInFoot, [-Math.sin(l.plantarflexion), 0, Math.cos(l.plantarflexion)], { relative: 0, absolute: 1e-12 });
    const expected = initialShank(setup.foot, l);
    expectAllClose([h.shankLinearVelocity[0]!, h.shankLinearVelocity[1]!, h.shankLinearVelocity[2]!], expected.linearVelocity, { relative: 1e-12, absolute: 1e-12 });
    expectAllClose([h.shankAngularVelocity[0]!, h.shankAngularVelocity[1]!, h.shankAngularVelocity[2]!], setup.foot.angularVelocity, { relative: 0, absolute: 0 });
  });
});

describe('VER-L12 selection, errors and warnings', () => {
  it('(a) the leg model is rejected with the kinematic wall', () => {
    const r = solveCompliantContact(obliqueSetup(), params({ leg: leg() }), 'kinematic-wall');
    expect(r.ok ? null : r.error.code).toBe('invalid-setting');
  });

  it('(d) rejects a symmetric shank inertia that is not positive definite (IV-09 D02)', () => {
    // 対角は正だが固有値が −1・1・3（左上 2 次の主小行列式が −3）。負の回転の運動エネルギーの向きを持つ
    const indefinite: Mat3 = [1, 2, 0, 2, 1, 0, 0, 0, 1];
    const shank = { mass: SHANK_MASS, length: SHANK_LENGTH, centerOfMassFromKnee: LAMBDA, inertiaBody: indefinite };
    const r = solveCompliantContact(obliqueSetup(), params({ leg: leg({ shank }) }), 'finite-mass');
    expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
  });

  it('(e) contact-unstable when the integration diverges with a coarse step, not with a coarse but stable step (PR #34 review)', () => {
    // Δt_c = 10⁻⁴ s は範囲の中だが、足首のペナルティの減衰（c_J = 2×10⁴）に対して粗く、RK4 が発散する（運動エネルギーが 10³ 倍に増える）
    for (const knee of ['free', 'driven'] as const) {
      const r = solveCompliantContact(obliqueSetup(), params({ timeStep: 1e-4, leg: leg({ knee }) }), 'finite-mass');
      expect(r.ok ? null : r.error.code, knee).toBe('contact-unstable');
      if (!r.ok) expect(r.error.details!.energyIncrease as number, knee).toBeGreaterThan(0);
    }
    // 減衰なし・μ = 0 では同じ刻みで発散しない（エネルギーの超過は丸め・打ち切りの水準で、許容幅 10⁻⁶ KE₀ の中）
    const passive = params({ timeStep: 1e-4, damping: 0, friction: 0, leg: leg({ jointDamping: 0 }) });
    expect(solve(obliqueSetup(), passive).leg).not.toBeNull();
  });

  it('(b) ankle-gap when the penalty is soft, none with the default', () => {
    expect(solve(obliqueSetup(), params({ leg: leg({ jointStiffness: 1e5, jointDamping: 100 }) })).warnings).toContain('ankle-gap');
    expect(solve(obliqueSetup(), params({ leg: leg() })).warnings).not.toContain('ankle-gap');
  });

  it('(c) ankle-large-rotation when the ankle turns by more than 90°', () => {
    // 重いボール・柔らかいボール・足首のばねなしで足が大きく回る構成（物理的な例ではない）。作用点が面を外れないよう、
    // 足の面だけを大きくする（慣性は fixtures の足のまま）
    const bigFoot = { ...foot, shape: { kind: 'box' as const, dimensions: [2, 2, foot.shape.dimensions[2]] as Vec3 } };
    const pose = footPose(NORMAL, 0.12, 0);
    const setup = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [30, 0, 0] });
    const r = solve(setup, params({ ball: { ...ball, mass: 20 }, foot: bigFoot, gaugePressure: 1e4, damping: 0, friction: 0, leg: leg({
      rotationalStiffness: 0,
      // 軽い下腿は足首の力の反作用で大きく回り、相対の回転が大きくなる
      shank: { mass: 0.1, length: SHANK_LENGTH, centerOfMassFromKnee: LAMBDA, inertiaBody: shankInertia(0.249, 0.255, 0.103).map((x) => x * (0.1 / SHANK_MASS)) as unknown as Mat3 },
    }) }));
    expect(r.leg!.maxAnkleRotation).toBeGreaterThan(Math.PI / 2);
    expect(r.warnings).toContain('ankle-large-rotation');
  });
});

// ---- VER-R01〜R06（06 §4.7、spec 009）：足首の止まり（05 §6.15.9）。値はテスト用で、P-60・P-61 の採用値とは限らない ----

const STOP_ANGLE = 0.96;
/** θ_p = θ_max：当たった直後から止まりが働く脚 */
const atStop = (stiffness: number, overrides: Partial<LegParameters> = {}) =>
  leg({ plantarflexion: STOP_ANGLE, plantarflexionStop: { angle: STOP_ANGLE, stiffness }, ...overrides });

function expectSameContact(a: ContactResult, b: ContactResult): void {
  expect(b.duration).toBe(a.duration);
  expect(b.ballAfter).toEqual(a.ballAfter);
  expect(b.footAfter).toEqual(a.footAfter);
  expect(b.leg!.shankAfter).toEqual(a.leg!.shankAfter);
}

describe('VER-R01 agreement with no ankle stop', () => {
  const setup = obliqueSetup();
  it('(a) k_stop = 0 gives exactly the result without the stop', () => {
    const without = solve(setup, params({ gravity: G, leg: leg({ plantarflexion: STOP_ANGLE }) }));
    const zero = solve(setup, params({ gravity: G, leg: atStop(0) }));
    expectSameContact(without, zero);
    expect(without.leg!.maxStopRotation).toBeNull();
    expect(zero.leg!.maxStopRotation!).toBeGreaterThan(0);
    expect(zero.leg!.energy.ankleStopEnergy).toBe(0);
  });

  it('(b) a stop that is not reached gives exactly the result without the stop', () => {
    const without = solve(setup, params({ gravity: G, leg: leg({ plantarflexion: 0.3 }) }));
    const far = solve(setup, params({ gravity: G, leg: leg({ plantarflexion: 0.3, plantarflexionStop: { angle: 0.3 + without.leg!.maxAnkleRotation + 0.01, stiffness: 3000 } }) }));
    expectSameContact(without, far);
    expect(far.leg!.maxStopRotation).toBe(0);
  });
});

describe('VER-R02 the stop torque is the gradient of its energy', () => {
  // k_θ = c_θ = 0 なので、履歴の足首のトルクは止まりだけ。θ_e の履歴から求めた U の数値微分（5 点の中心差分）と、トルクの仕事率を比べる
  const dt = 1e-6;
  const powerAndRate = (setup: ImpactSetup, stiffness: number) => {
    const r = solve(setup, params({ timeStep: dt, leg: atStop(stiffness, { rotationalStiffness: 0 }) }));
    const h = r.history;
    const l = h.leg!;
    const at = (a: Float64Array, i: number): Vec3 => [a[3 * i]!, a[3 * i + 1]!, a[3 * i + 2]!];
    const energy = (i: number) => 0.5 * stiffness * Math.max(0, l.ankleRotation[3 * i + 1]!) ** 2;
    const samples: Array<{ power: number; rate: number; rotation: Vec3 }> = [];
    for (let i = 100; i < h.time.length - 5; i += 97) {
      samples.push({
        power: -dot(at(l.ankleTorque, i), sub(at(h.footAngularVelocity, i), at(l.shankAngularVelocity, i))),
        rate: (energy(i - 2) - 8 * energy(i - 1) + 8 * energy(i + 1) - energy(i + 2)) / (12 * dt),
        rotation: at(l.ankleRotation, i),
      });
    }
    return samples;
  };

  it('−τ · (ω_A − ω_S) equals dU/dt with rotation about all three axes', () => {
    for (const stiffness of [10, 3000]) {
      const samples = powerAndRate(obliqueSetup(), stiffness);
      const peak = Math.max(...samples.map((s) => Math.abs(s.rate)));
      expect(peak).toBeGreaterThan(0);
      for (const s of samples) expectClose(s.power, s.rate, { relative: 0, absolute: 1e-6 * peak });
      // 3 軸のずれが重なる構成であること（g の補正の項が効く）
      for (const axis of [0, 1, 2]) expect(Math.max(...samples.map((s) => Math.abs(s.rotation[axis]!)))).toBeGreaterThan(1e-3);
    }
  });

  it('g = ŷ when the rotation is about y_s only', () => {
    const pose = footPose(NORMAL, 0.05, 0);
    const setup = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [20, 0, 0] });
    const r = solve(setup, params({ friction: 0, leg: atStop(3000, { rotationalStiffness: 0 }) }));
    const l = r.history.leg!;
    const i = Math.floor(r.history.time.length / 2);
    const eta = l.ankleRotation[3 * i + 1]!;
    expect(eta).toBeGreaterThan(0);
    const axis = rotate([0, 1, 2, 3].map((j) => l.shankOrientation[4 * i + j]!) as unknown as Quat, [0, 1, 0]);
    expectAllClose([l.ankleTorque[3 * i]!, l.ankleTorque[3 * i + 1]!, l.ankleTorque[3 * i + 2]!], scale(axis, -3000 * eta), { relative: 1e-10, absolute: 1e-10 });
  });
});

describe('VER-R03 one-body limit of the stop', () => {
  it('approaches the contact of one rigid body as k_stop grows, when the ball only pushes the foot into plantarflexion（仮置きの判定：単調に小さくなる）', () => {
    // 矢状面の中だけで動く構成（s_y = 0）。並進のペナルティも一緒に硬くする（VER-L03 と同じ）
    const pose = footPose(NORMAL, 0.05, 0);
    const setup = makeSetup({ normal: NORMAL, footArm: pose.arm, footOrientation: pose.orientation, footPointVelocity: [20, 0, 1] });
    const p = params({ friction: 0 });
    const at = (lambda: number) => atStop(1e4 * lambda, { rotationalStiffness: 0, jointStiffness: 1e7 * lambda, jointDamping: 2e3 * lambda });
    const reference = solveMerged(setup, p, mergedBody(at(1)));
    const solutions = [1, 10, 100].map((lambda) => solve(setup, { ...p, leg: at(lambda) }));
    const diffs = solutions.map((r) => length(sub(r.ballAfter.linearVelocity, reference)));
    expect(diffs[1]!).toBeLessThan(diffs[0]!);
    expect(diffs[2]!).toBeLessThan(diffs[1]!);
    // 止まりがなければ、足首のばねのない脚は 1 つの剛体から離れたまま
    const free = solve(setup, { ...p, leg: atStop(0, { rotationalStiffness: 0 }) });
    expect(diffs[2]!).toBeLessThan(length(sub(free.ballAfter.linearVelocity, reference)) / 10);
  }, 30_000);
});

describe('VER-R04 conservation and energy balance with the stop', () => {
  it('momentum, angular momentum and energy are conserved without damping, friction and gravity', () => {
    const setup = obliqueSetup();
    const l = atStop(3000, { jointDamping: 0 });
    const r = solve(setup, params({ damping: 0, friction: 0, leg: l }));
    const s0 = initialShank(setup.foot, l);
    const origin: Vec3 = [0, 0, 0];
    const angular = (b: RigidBodyState, f: RigidBodyState, s: RigidBodyState) =>
      add(add(angularMomentum(ballMass(), b, origin), angularMomentum(footMass(f.orientation), f, origin)), angularMomentum(shankMassProps(s), s, origin));
    const linear = (b: RigidBodyState, f: RigidBodyState, s: RigidBodyState) => momentum([ball.mass, b], [foot.mass, f], [SHANK_MASS, s]);
    expectAllClose(linear(r.ballAfter, r.footAfter, r.leg!.shankAfter), linear(setup.ball, setup.foot, s0), { relative: 1e-10, absolute: 1e-9 });
    expectAllClose(angular(r.ballAfter, r.footAfter, r.leg!.shankAfter), angular(setup.ball, setup.foot, s0), { relative: 1e-9, absolute: 1e-9 });
    const e = r.leg!.energy;
    expect(e.ankleStopEnergy).toBeGreaterThan(0);
    expectClose(kinetic(r.ballAfter, r.footAfter, r.leg!.shankAfter) + e.ankleSpringEnergy + e.ankleStopEnergy + e.jointSpringEnergy, kinetic(setup.ball, setup.foot, s0), { relative: 1e-9, absolute: 0 });
  });

  it('the energy balance (05 §6.15.7) closes with U when all damping, friction and gravity act', () => {
    const r = solve(obliqueSetup(), params({ gravity: G, leg: atStop(3000, { rotationalDamping: 0.5 }) }));
    const e = r.energy!;
    const l = r.leg!.energy;
    expect(l.ankleStopEnergy).toBeGreaterThan(0);
    const predicted = e.kineticBefore - e.dampingWork - e.frictionWork - e.residualSpringEnergy - l.ankleSpringEnergy - l.ankleStopEnergy - l.jointSpringEnergy
      - l.ankleDampingWork - l.jointDampingWork + e.gravityWork + l.kneeDriveWork;
    expectClose(e.kineticAfter, predicted, { relative: 1e-8, absolute: 0 });
  });
});

describe('VER-R05 mirror symmetry and time step with the stop', () => {
  it('mirrored input gives the mirrored result', () => {
    const setup = obliqueSetup();
    const footMirrored = mirrorState(setup.foot);
    const mirrored: ImpactSetup = {
      ball: mirrorState(setup.ball), foot: { ...footMirrored, orientation: quatMultiply(footMirrored.orientation, [1, 0, 0, 0]) },
      contactPoint: [setup.contactPoint[0], setup.contactPoint[1], -setup.contactPoint[2]],
      contactNormal: [setup.contactNormal[0], setup.contactNormal[1], -setup.contactNormal[2]],
    };
    const l = atStop(3000, { ankleInFoot: [-0.08, 0.02, 0.04] });
    const a = solve(setup, params({ gravity: G, leg: l }));
    const b = solve(mirrored, params({ gravity: G, leg: { ...l, ankleInFoot: [-0.08, -0.02, 0.04] } }));
    const tol = { relative: 1e-9, absolute: 1e-9 };
    expectAllClose(b.ballAfter.linearVelocity, mirrorState(a.ballAfter).linearVelocity, tol);
    expectAllClose(b.ballAfter.angularVelocity, mirrorState(a.ballAfter).angularVelocity, tol);
    expectAllClose(b.leg!.shankAfter.angularVelocity, mirrorState(a.leg!.shankAfter).angularVelocity, tol);
    expectClose(b.leg!.maxStopRotation!, a.leg!.maxStopRotation!, tol);
  });

  it('halving the step changes the ball velocity by less than 1e-6 even when the stop is reached during the contact（仮置き）', () => {
    // 折れ目（η = 0）を接触の途中で通るので 4 次にはならない。既定の刻みの水準での差の上限だけを確かめる
    const l = leg({ plantarflexion: STOP_ANGLE - 0.02, plantarflexionStop: { angle: STOP_ANGLE, stiffness: 3000 } });
    const [coarse, fine] = [2e-6, 1e-6].map((timeStep) => solve(obliqueSetup(), params({ gravity: G, timeStep, eventTimeTolerance: 1e-12, leg: l })));
    expect(coarse!.leg!.maxStopRotation!).toBeGreaterThan(0);
    expect(length(sub(coarse!.ballAfter.linearVelocity, fine!.ballAfter.linearVelocity))).toBeLessThan(1e-6);
  });
});

describe('VER-R06 range and errors of the stop', () => {
  it('rejects θ_p > θ_max and invalid k_stop with invalid-parameter', () => {
    const stops: Array<Partial<LegParameters>> = [
      { plantarflexion: 1, plantarflexionStop: { angle: STOP_ANGLE, stiffness: 3000 } },
      { plantarflexion: 0.5, plantarflexionStop: { angle: Number.NaN, stiffness: 3000 } },
      { plantarflexion: 0.5, plantarflexionStop: { angle: STOP_ANGLE, stiffness: -1 } },
      { plantarflexion: 0.5, plantarflexionStop: { angle: STOP_ANGLE, stiffness: Number.POSITIVE_INFINITY } },
    ];
    for (const s of stops) {
      const r = solveCompliantContact(obliqueSetup(), params({ leg: leg(s) }), 'finite-mass');
      expect(r.ok ? null : r.error.code).toBe('invalid-parameter');
    }
  });
});
