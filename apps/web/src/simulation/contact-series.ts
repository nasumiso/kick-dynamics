// 接触の時間グラフの系列（P2-D1、AC-P2-06）。値の計算は Core が行い、ここでは履歴から表示する列を選び、表示単位に変換し、
// 描画用に間引くだけ。接近量 δ は足の面とボールの中心の接近で、ボールの変形ではない（05 §6.14、spec 005 §4.7）。
import type { ContactHistory } from '@kick-dynamics/physics-core';

export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  /** 表示単位の値（time と同じ長さ） */
  readonly values: readonly number[];
}

export interface ChartData {
  readonly key: string;
  readonly title: string;
  /** 縦軸の表示単位 */
  readonly unit: string;
  /** 横軸：時刻 ms（接触の開始が 0） */
  readonly time: readonly number[];
  readonly series: readonly ChartSeries[];
}

/** 描画に使うサンプルの上限（表示だけの値）。履歴は Δt_c ごと（約 7000 サンプル）で、画面の幅より細かい。 */
export const MAX_CHART_POINTS = 600;

/**
 * 描画に使うサンプルの添字。等間隔に間引き、最初と最後のサンプルと、グラフに描く各系列（法線力、接線力の大きさ、
 * 足首の力の大きさ、接近量、接触域の半径）の最大のサンプルは必ず含める（グラフの山が間引きで低く見えないように）。
 */
export function chartIndices(h: ContactHistory, maxPoints = MAX_CHART_POINTS): number[] {
  const n = h.time.length;
  if (n <= maxPoints) return Array.from({ length: n }, (_, i) => i);
  const keep = new Set<number>();
  const stride = (n - 1) / (maxPoints - 1);
  for (let k = 0; k < maxPoints; k++) keep.add(Math.round(k * stride));
  keep.add(argmax(n, (i) => h.normalForce[i]!));
  keep.add(argmax(n, (i) => magnitude(h.tangentialForce, i)));
  keep.add(argmax(n, (i) => h.approach[i]!));
  const leg = h.leg;
  if (leg) keep.add(argmax(n, (i) => magnitude(leg.ankleForce, i)));
  const area = h.area;
  if (area) keep.add(argmax(n, (i) => area.projectedArea[i]!));
  return [...keep].sort((a, b) => a - b);
}

function argmax(n: number, value: (i: number) => number): number {
  let best = 0;
  let bestValue = value(0);
  for (let i = 1; i < n; i++) {
    const v = value(i);
    if (v > bestValue) {
      best = i;
      bestValue = v;
    }
  }
  return best;
}

function magnitude(v: ArrayLike<number>, i: number): number {
  return Math.hypot(v[3 * i]!, v[3 * i + 1]!, v[3 * i + 2]!);
}

/** 力のグラフ：法線力 F_n、接線力の大きさ |F_t|、脚のモデルがあれば足首の力の大きさ。単位 N。 */
export function forceChart(h: ContactHistory, indices = chartIndices(h)): ChartData {
  const series: ChartSeries[] = [
    { key: 'normalForce', label: '法線力 F_n', values: indices.map((i) => h.normalForce[i]!) },
    { key: 'tangentialForce', label: '接線力の大きさ |F_t|', values: indices.map((i) => magnitude(h.tangentialForce, i)) },
  ];
  const leg = h.leg;
  if (leg) series.push({ key: 'ankleForce', label: '足首の力の大きさ |F_J|（足に働く）', values: indices.map((i) => magnitude(leg.ankleForce, i)) });
  return { key: 'force', title: leg ? '力（接触力と足首の力）' : '接触力', unit: 'N', time: indices.map((i) => h.time[i]! * 1000), series };
}

/** 接近量のグラフ：δ を mm で（SI の m は表に併記する）。 */
export function approachChart(h: ContactHistory, indices = chartIndices(h)): ChartData {
  return {
    key: 'approach', title: '接近量 δ（足の面とボールの中心の接近。ボールの変形ではない）', unit: 'mm',
    time: indices.map((i) => h.time[i]! * 1000),
    series: [{ key: 'approach', label: '接近量 δ', values: indices.map((i) => h.approach[i]! * 1000) }],
  };
}

/** 接触域の半径 a のグラフ（面接触だけ、05 §6.16.7）。面接触でなければ null。単位 mm。 */
export function contactRadiusChart(h: ContactHistory, indices = chartIndices(h)): ChartData | null {
  const radius = h.area?.contactRadius;
  if (!radius) return null;
  return {
    key: 'contact-radius', title: '接触域の半径 a（足の面を切らない円）', unit: 'mm',
    time: indices.map((i) => h.time[i]! * 1000),
    series: [{ key: 'contactRadius', label: '接触域の半径 a', values: indices.map((i) => radius[i]! * 1000) }],
  };
}

/** 縦軸の範囲：0 と値の最小・最大を含む。すべて 0 なら [0, 1]。 */
export function valueRange(chart: ChartData): readonly [number, number] {
  let lo = 0;
  let hi = 0;
  for (const s of chart.series) for (const v of s.values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi > lo ? [lo, hi] : [0, 1];
}
