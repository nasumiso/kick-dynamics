// 打点と足の移動方向の関係（spec 003 §3）。UI の状態の表し方で、Core のキック入力の定義（05 §6.2）は変えない。
// 打点 (a, b) は、足の移動方向 f の後ろから f に沿ってボールを見たときの、ボールの中心からのずれ（右・上、半径で割った値）。
// カメラの向きにはよらない。f を変えると、打点 (a, b) を保ったまま接触点 d も一緒に回る（ADR-0016）。
import type { Vec3 } from '@kick-dynamics/physics-core';
import { anglesToDirection, directionToAngles, type DirectionAngles } from '../units/direction';

/**
 * 入力の範囲の上限（暫定、UI の試作用の値で物理的な根拠はない。spec 003 §3）：足の移動方向 f から見たときの
 * 打点の中心からのずれが HIT_LIMIT 以下、つまり f と n = −d のなす角が arcsin HIT_LIMIT ≈ 71.8° 以下。
 */
export const HIT_LIMIT = 0.95;
/** 範囲の判定の丸めの余裕（境界上の向きを範囲内とみなすため）。 */
const EPSILON = 1e-9;

/** 打点パッドの座標の組：f = 足の移動方向、r = 右、u = 上（いずれも単位ベクトル）。 */
export interface FootFrame {
  readonly f: Vec3;
  readonly r: Vec3;
  readonly u: Vec3;
}

export interface ElevationRange {
  readonly min: number;
  readonly max: number;
}

const dot = (x: Vec3, y: Vec3): number => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];

/** r = (f × ŷ)/|f × ŷ|、u = r × f。f が鉛直に近いと r が決まらないが、θ の範囲（−45〜60°）では起きない。 */
export function footFrame(angles: DirectionAngles): FootFrame {
  const f = anglesToDirection(angles);
  const length = Math.hypot(f[2], f[0]);
  const r: Vec3 = [-f[2] / length, 0, f[0] / length];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
}

/** 打点 (a, b) = (d·r, d·u)。 */
export function hitOffset(d: Vec3, frame: FootFrame): readonly [number, number] {
  return [dot(d, frame.r), dot(d, frame.u)];
}

/** d = a r + b u − √(1 − a² − b²) f（f の側の半球の点）。a² + b² > 1 のときは縁の点にする。 */
export function directionFromHit(a: number, b: number, frame: FootFrame): Vec3 {
  const m = Math.hypot(a, b);
  const [ca, cb] = m > 1 ? [a / m, b / m] : [a, b];
  const w = Math.sqrt(Math.max(0, 1 - ca * ca - cb * cb));
  const { f, r, u } = frame;
  return [ca * r[0] + cb * u[0] - w * f[0], ca * r[1] + cb * u[1] - w * f[1], ca * r[2] + cb * u[2] - w * f[2]];
}

/** 入力の範囲：f から見た打点のずれが HIT_LIMIT 以下。言いかえると d·f ≤ −√(1 − HIT_LIMIT²)。 */
export function withinHitLimit(d: Vec3, f: Vec3): boolean {
  return dot(d, f) <= -Math.sqrt(1 - HIT_LIMIT * HIT_LIMIT) + EPSILON;
}

function wrapAngle(x: number): number {
  if (x > -Math.PI && x <= Math.PI) return x; // 範囲内の値は丸めずにそのまま返す
  const w = ((((x + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return w === -Math.PI ? Math.PI : w;
}

function clampElevation(angles: DirectionAngles, range: ElevationRange): DirectionAngles {
  return { azimuth: wrapAngle(angles.azimuth), elevation: Math.min(range.max, Math.max(range.min, angles.elevation)) };
}

const valid = (angles: DirectionAngles, d: Vec3): boolean => withinHitLimit(d, anglesToDirection(angles));

export interface Aim {
  readonly angles: DirectionAngles;
  readonly d: Vec3;
}

/** 打点 (a, b) を保ったまま、足の移動方向を angles にしたときの接触点 d。 */
export function contactAtAim(from: Aim, angles: DirectionAngles): Vec3 {
  const [a, b] = hitOffset(from.d, footFrame(from.angles));
  return directionFromHit(a, b, footFrame(angles));
}

/**
 * 足の移動方向を変える（spec 003 §3・§4）。打点 (a, b) を保ち、接触点 d も一緒に回す。
 * f と d の位置関係が変わらないので、打点の上限では止まらない。θ だけを入力の範囲に収める。
 */
export function turnAim(from: Aim, to: DirectionAngles, range: ElevationRange): Aim {
  const angles = clampElevation(to, range);
  return { angles, d: contactAtAim(from, angles) };
}

/**
 * 接触点 d に対して範囲外の方向を、範囲内の向きへ寄せる（3D クリック、spec 003 §4）。範囲内ならそのまま返す。
 * 最も近い向きになるとは限らない（θ の制限で円錐の縁への射影が使えないときは、n の向きへ戻す）。
 * まず n = −d を軸とする円錐の縁へ射影し、θ の範囲に収める。それでも範囲外なら、n の向きを θ の範囲に収めた向きにする
 * （n と θ を収めた向きのなす角は 45° 以下で、上限の角 arcsin 0.95 ≈ 71.8° より小さいので必ず範囲内）。
 */
export function directionTowardContact(d: Vec3, current: DirectionAngles, range: ElevationRange): DirectionAngles {
  const start = clampElevation(current, range);
  if (valid(start, d)) return start;
  const n: Vec3 = [-d[0], -d[1], -d[2]];
  const f = anglesToDirection(start);
  const along = dot(f, n);
  let t: Vec3 = [f[0] - along * n[0], f[1] - along * n[1], f[2] - along * n[2]];
  let tLength = Math.hypot(t[0], t[1], t[2]);
  if (!(tLength > 1e-9)) {
    // f が n の真逆：n に垂直な水平の向きを使う
    t = [-n[2], 0, n[0]];
    tLength = Math.hypot(t[0], t[2]);
  }
  if (tLength > 1e-9) {
    // 縁より少しだけ内側（丸めで範囲外にならないように）
    const sin = HIT_LIMIT * (1 - 1e-6);
    const cos = Math.sqrt(1 - sin * sin);
    const projected: Vec3 = [0, 1, 2].map((i) => cos * n[i]! + (sin * t[i]!) / tLength) as unknown as Vec3;
    const angles = directionToAngles(projected);
    if (angles) {
      const candidate = clampElevation(angles, range);
      if (valid(candidate, d)) return candidate;
    }
  }
  const nAngles = directionToAngles(n) ?? { azimuth: 0, elevation: 0 };
  return clampElevation(nAngles, range);
}

/** パッドで選んだ打点を、選べる範囲（中心から HIT_LIMIT 以内）に収める。外側は中心からの向きを保って縁に置く。 */
export function clampHit(a: number, b: number): readonly [number, number] {
  const m = Math.hypot(a, b);
  return m > HIT_LIMIT ? [(a * HIT_LIMIT) / m, (b * HIT_LIMIT) / m] : [a, b];
}
