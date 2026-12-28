// 実測にもとづく足の形と、ボールの球との重なり（docs/05-physics-model.md §6.17、ADR-0018）。
//
// 足の形 G は、頂点の凸包 Π から距離 r_f 以内の点の集まり。ここではすべて足の物体座標で計算する。
// 重なりの体積の勾配は、ボールの球面のうち足の中にある部分 Σ の積分で求める（05 §6.17.2・§6.17.3）。
import { cross, dot, isFiniteVec3, length, scale, sub, type Vec3 } from '../math/vec3';
import { fail, ok, type SimResult } from '../result';

/** 足の形の寸法（05 §6.17.1、P-46〜P-48）。 */
export interface FootShapeParams {
  /** Π の頂点 m（足の物体座標、P-46）。同一平面にない 4 点以上、または 1 点（球。検証用） */
  readonly vertices: readonly Vec3[];
  /** r_f m：丸みの半径（P-47）＋ スパイクの厚み（P-48）。正 */
  readonly radius: number;
}

interface Face {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly c: Vec3;
  /** 外向きの単位法線と、原点からの符号つき距離 */
  readonly n: Vec3;
  readonly offset: number;
}

/** 計算用に組み立てた足の形。 */
export interface FootShapeModel {
  readonly radius: number;
  readonly faces: readonly Face[];
  readonly vertices: readonly Vec3[];
}

/** 頂点の数の上限（面の組み立ては頂点の数の 4 乗の計算量）。 */
const MAX_VERTICES = 32;

/** 凸包の面（三角形）を組み立てる。同じ平面に 4 点以上あれば、その平面の三角形をすべて使う（重なっても最も近い点は変わらない）。 */
export function prepareFootShape(shape: FootShapeParams): SimResult<FootShapeModel> {
  const { vertices, radius } = shape;
  if (!(Number.isFinite(radius) && radius > 0)) return fail('invalid-parameter', `foot shape radius r_f (P-47 + P-48) must be finite and positive (${radius})`);
  if (vertices.length === 0 || vertices.length > MAX_VERTICES || !vertices.every(isFiniteVec3)) {
    return fail('invalid-parameter', `foot shape vertices (P-46) must be 1 to ${MAX_VERTICES} finite points`);
  }
  if (vertices.length === 1) return ok({ radius, faces: [], vertices });
  let size = 0;
  for (const p of vertices) size = Math.max(size, length(sub(p, vertices[0]!)));
  const planar = 1e-9 * size;
  const faces: Face[] = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      for (let k = j + 1; k < vertices.length; k++) {
        const [a, b, c] = [vertices[i]!, vertices[j]!, vertices[k]!];
        const normal = cross(sub(b, a), sub(c, a));
        const area = length(normal);
        if (!(area > planar * size)) continue; // 一直線
        const n = scale(normal, 1 / area);
        let above = false;
        let below = false;
        for (const p of vertices) {
          const s = dot(sub(p, a), n);
          if (s > planar) above = true;
          if (s < -planar) below = true;
        }
        if (above === below) continue; // 両側に点がある（面でない）、またはすべての点が同じ平面にある
        const face: Face = above ? { a, b: c, c: b, n: scale(n, -1), offset: -dot(a, n) } : { a, b, c, n, offset: dot(a, n) };
        faces.push(face);
      }
    }
  }
  if (faces.length === 0) return fail('invalid-parameter', 'foot shape vertices (P-46) must not lie in one plane');
  return ok({ radius, faces, vertices });
}

/** 三角形の上の最も近い点（頂点・辺・面の領域の場合分け）。結果は out に書く。 */
function closestOnTriangle(px: number, py: number, pz: number, f: Face, out: Float64Array): void {
  const { a, b, c } = f;
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  let v = 0;
  let w = 0;
  if (!(d1 <= 0 && d2 <= 0)) {
    const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
    const d5 = abx * cpx + aby * cpy + abz * cpz;
    const d6 = acx * cpx + acy * cpy + acz * cpz;
    const vc = d1 * d4 - d3 * d2;
    const vb = d5 * d2 - d1 * d6;
    const va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) v = 1;
    else if (d6 >= 0 && d5 <= d6) w = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      v = 1 - w;
    } else {
      const s = 1 / (va + vb + vc);
      v = vb * s;
      w = vc * s;
    }
  }
  out[0] = a[0] + abx * v + acx * w;
  out[1] = a[1] + aby * v + acy * w;
  out[2] = a[2] + abz * v + acz * w;
}

const candidate = new Float64Array(3);

/** Π までの距離（Π の中では 0）。nearest に最も近い点を書く（Π の中ではその点）。 */
function distanceToCore(shape: FootShapeModel, x: number, y: number, z: number, nearest: Float64Array): number {
  let best = Infinity;
  if (shape.faces.length === 0) {
    const p = shape.vertices[0]!;
    nearest[0] = p[0]; nearest[1] = p[1]; nearest[2] = p[2];
    return Math.sqrt((x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2);
  }
  // 外の点の最も近い点は、その点から見える面（符号つき距離が正の面）の上にある
  for (const f of shape.faces) {
    const s = x * f.n[0] + y * f.n[1] + z * f.n[2] - f.offset;
    if (!(s > 0) || s * s >= best) continue;
    closestOnTriangle(x, y, z, f, candidate);
    const dx = x - candidate[0]!, dy = y - candidate[1]!, dz = z - candidate[2]!;
    const squared = dx * dx + dy * dy + dz * dz;
    if (squared < best) {
      best = squared;
      nearest[0] = candidate[0]!; nearest[1] = candidate[1]!; nearest[2] = candidate[2]!;
    }
  }
  if (best === Infinity) {
    nearest[0] = x; nearest[1] = y; nearest[2] = z;
    return 0;
  }
  return Math.sqrt(best);
}

const scratch = new Float64Array(3);

/** 足の表面からの距離 dist(x, Π) − r_f（足の外で正。Π の中では −r_f）。 */
export function footShapeDistance(shape: FootShapeModel, point: Vec3): number {
  return distanceToCore(shape, point[0], point[1], point[2], scratch) - shape.radius;
}

/** 足の表面（またはその外）の点での外向きの法線：Π の最も近い点からその点への向き。Π の外の点に使う。 */
export function footShapeNormal(shape: FootShapeModel, point: Vec3): Vec3 {
  const nearest = new Float64Array(3);
  const d = distanceToCore(shape, point[0], point[1], point[2], nearest);
  return [(point[0] - nearest[0]!) / d, (point[1] - nearest[1]!) / d, (point[2] - nearest[2]!) / d];
}

/** ボールの球と足の形の重なり（足の物体座標、05 §6.17.2）。 */
export interface FootOverlap {
  /** h = R + r_f − d_Π。ボールの中心が Π の中にあれば R + r_f */
  readonly approach: number;
  /** A m²：重なりの e に垂直な面への符号つきの射影の面積 */
  readonly projectedArea: number;
  /** e（足 → ボール、単位ベクトル） */
  readonly normal: Vec3;
  /** x_p m：ボールの中心から −e の向きの、足の表面までの距離。当たらなければ null */
  readonly pointDistance: number | null;
}

/** 1 本の経線の上で区間を分ける数と、境目を探す最小の幅（θ_max に対する比、05 §6.17.3）。 */
const MERIDIAN_SEGMENTS = 4;
const MINIMUM_SEGMENT_RATIO = 2 ** -10;
const ROOT_TOLERANCE = 1e-13;

/** 経線（ボールの球面の、極 a を通る大円の弧）の上の、足の表面からの距離。 */
class Meridian {
  value = 0;
  slope = 0;
  t: Vec3 = [0, 0, 0];
  private readonly shape: FootShapeModel;
  private readonly center: Vec3;
  private readonly ballRadius: number;
  private readonly axis: Vec3;
  private readonly nearest = new Float64Array(3);

  constructor(shape: FootShapeModel, center: Vec3, ballRadius: number, axis: Vec3) {
    this.shape = shape;
    this.center = center;
    this.ballRadius = ballRadius;
    this.axis = axis;
  }

  /** θ での距離 value と、その θ についての微分 slope */
  evaluate(theta: number): number {
    const { center: c, axis: a, t, ballRadius: r, nearest } = this;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = c[0] + r * (cos * a[0] + sin * t[0]);
    const y = c[1] + r * (cos * a[1] + sin * t[1]);
    const z = c[2] + r * (cos * a[2] + sin * t[2]);
    const d = distanceToCore(this.shape, x, y, z, nearest);
    this.value = d - this.shape.radius;
    this.slope = d > 0
      ? (r / d) * ((x - nearest[0]!) * (cos * t[0] - sin * a[0]) + (y - nearest[1]!) * (cos * t[1] - sin * a[1]) + (z - nearest[2]!) * (cos * t[2] - sin * a[2]))
      : 0;
    return this.value;
  }

  /** 符号が変わる区間の境目。Newton 法を、はさみうちの区間の中に限って使う。 */
  root(lo: number, valueLo: number, hi: number, valueHi: number): number {
    const inside = valueLo < 0;
    let theta = lo + ((hi - lo) * valueLo) / (valueLo - valueHi);
    for (let i = 0; i < 60; i++) {
      const value = this.evaluate(theta);
      if ((value < 0) === inside) lo = theta;
      else hi = theta;
      if (value === 0 || hi - lo <= ROOT_TOLERANCE) return theta;
      const step = value / this.slope;
      let next = theta - step;
      if (!(next > lo && next < hi)) next = (lo + hi) / 2;
      if (Math.abs(next - theta) <= ROOT_TOLERANCE) return next;
      theta = next;
    }
    return theta;
  }
}

/**
 * ボールの球（中心 center、半径 ballRadius）と足の形の重なり（05 §6.17.2・§6.17.3）。azimuths は N_ψ（P-51、偶数）。
 * 足は凸で、最も近い点を通り a に垂直な平面の向こう側にあるので、Σ は θ ≤ θ_max = arccos(1 − h/R) に収まる。
 */
export function footOverlap(shape: FootShapeModel, center: Vec3, ballRadius: number, azimuths: number): FootOverlap {
  const nearest = new Float64Array(3);
  const distance = distanceToCore(shape, center[0], center[1], center[2], nearest);
  const approach = ballRadius + shape.radius - distance;
  if (!(distance > 0)) return { approach, projectedArea: 0, normal: [0, 0, 1], pointDistance: null };
  const a: Vec3 = [(nearest[0]! - center[0]) / distance, (nearest[1]! - center[1]) / distance, (nearest[2]! - center[2]) / distance];
  const away = scale(a, -1);
  // h ≤ 0（離れている）と h ≥ R（適用の範囲外）では Σ を計算しない。前者の A は 0
  if (!(approach > 0) || !(approach < ballRadius)) return { approach, projectedArea: 0, normal: away, pointDistance: distance - shape.radius };

  // ψ の基準：足の左右の鏡映で ψ の分点の組が自分に重なるように、x_b（a がほぼ平行なら y_b）から作る
  const reference: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const b0 = cross(a, reference);
  const b = scale(b0, 1 / length(b0));
  const g = cross(a, b);
  const thetaMax = 2 * Math.asin(Math.sqrt(approach / (2 * ballRadius)));
  const minimumWidth = thetaMax * MINIMUM_SEGMENT_RATIO;
  const meridian = new Meridian(shape, center, ballRadius, a);
  let along = 0;
  let sumB = 0;
  let sumG = 0;
  let side = 0; // この経線の ∫ sin²θ dθ
  let previous = 0; // 足の中にある区間の始まり
  const crossing = (theta: number, leaving: boolean): void => {
    const sin = Math.sin(theta);
    const sign = leaving ? 1 : -1;
    along += sign * 0.5 * sin * sin;
    side += sign * (0.5 * theta - 0.25 * Math.sin(2 * theta));
  };
  /** [lo, hi] の境目をすべて数える。同じ符号の区間は、距離の Lipschitz 定数 R から境目がないと分かるまで分ける。 */
  const scan = (lo: number, valueLo: number, hi: number, valueHi: number): void => {
    if ((valueLo < 0) !== (valueHi < 0)) {
      crossing(meridian.root(lo, valueLo, hi, valueHi), valueLo < 0);
      return;
    }
    const width = hi - lo;
    if (Math.abs(valueLo) + Math.abs(valueHi) >= ballRadius * width || width <= minimumWidth) return;
    const mid = (lo + hi) / 2;
    const valueMid = meridian.evaluate(mid);
    scan(lo, valueLo, mid, valueMid);
    scan(mid, valueMid, hi, valueHi);
  };
  const poleValue = meridian.evaluate(0);
  for (let k = 0; k < azimuths; k++) {
    const psi = ((k + 0.5) * 2 * Math.PI) / azimuths;
    const cos = Math.cos(psi);
    const sin = Math.sin(psi);
    meridian.t = [cos * b[0] + sin * g[0], cos * b[1] + sin * g[1], cos * b[2] + sin * g[2]];
    side = 0;
    previous = 0;
    let value = poleValue;
    for (let i = 1; i <= MERIDIAN_SEGMENTS; i++) {
      const theta = (thetaMax * i) / MERIDIAN_SEGMENTS;
      const next = meridian.evaluate(theta);
      scan(previous, value, theta, next);
      previous = theta;
      value = next;
    }
    if (value < 0) crossing(thetaMax, true); // 平らな面では境目が θ_max に重なり、丸めで内側に見えることがある
    sumB += side * cos;
    sumG += side * sin;
  }
  const weight = (2 * Math.PI * ballRadius * ballRadius) / azimuths;
  const v: Vec3 = [
    -weight * (along * a[0] + sumB * b[0] + sumG * g[0]),
    -weight * (along * a[1] + sumB * b[1] + sumG * g[1]),
    -weight * (along * a[2] + sumB * b[2] + sumG * g[2]),
  ];
  const projectedArea = length(v);
  const normal = projectedArea > 0 ? scale(v, 1 / projectedArea) : away;
  return { approach, projectedArea, normal, pointDistance: surfaceDistanceAlong(shape, center, scale(normal, -1)) };
}

/**
 * 足の外の点 origin から direction（単位ベクトル）へ進んで、初めて足の表面に当たる距離。当たらなければ null。
 * 足は凸なので距離は直線に沿って凸関数で、外からの Newton 法は行き過ぎずに単調に近づく。
 */
export function surfaceDistanceAlong(shape: FootShapeModel, origin: Vec3, direction: Vec3): number | null {
  const nearest = new Float64Array(3);
  let s = 0;
  for (let i = 0; i < 100; i++) {
    const x = origin[0] + s * direction[0];
    const y = origin[1] + s * direction[1];
    const z = origin[2] + s * direction[2];
    const d = distanceToCore(shape, x, y, z, nearest);
    const value = d - shape.radius;
    if (value <= 1e-15) return s;
    const slope = ((x - nearest[0]!) * direction[0] + (y - nearest[1]!) * direction[1] + (z - nearest[2]!) * direction[2]) / d;
    if (!(slope < 0)) return null;
    const step = -value / slope;
    if (step <= 1e-15) return s;
    s += step;
  }
  return null;
}

/**
 * 重なりの体積（05 §6.17.2 の勾配の線積分）。ボールを、最も近い点から遠ざかる向きへまっすぐ離しながら ∫ A e·(離れる向き) ds を求める。
 * 時間積分した V の点検に使う（05 §6.17.4）。Gauss–Legendre 8 点 × 4 区間。
 */
export function overlapVolume(shape: FootShapeModel, center: Vec3, ballRadius: number, azimuths: number): number {
  const start = footOverlap(shape, center, ballRadius, azimuths);
  if (!(start.approach > 0)) return 0;
  const nearest = new Float64Array(3);
  const distance = distanceToCore(shape, center[0], center[1], center[2], nearest);
  const away: Vec3 = [(center[0] - nearest[0]!) / distance, (center[1] - nearest[1]!) / distance, (center[2] - nearest[2]!) / distance];
  const nodes = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
  const weights = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
  const panels = 4;
  const half = start.approach / panels / 2;
  let sum = 0;
  for (let p = 0; p < panels; p++) {
    const mid = (2 * p + 1) * half;
    for (let i = 0; i < nodes.length; i++) {
      for (const sign of [-1, 1]) {
        const s = mid + sign * half * nodes[i]!;
        const o = footOverlap(shape, [center[0] + s * away[0], center[1] + s * away[1], center[2] + s * away[2]], ballRadius, azimuths);
        sum += weights[i]! * half * o.projectedArea * dot(o.normal, away);
      }
    }
  }
  return sum;
}
