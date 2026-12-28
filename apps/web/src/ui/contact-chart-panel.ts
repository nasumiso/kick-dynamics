// 接触の時間グラフ（P2-D1、AC-P2-06）：接触力と接近量の時間履歴を SVG の折れ線で描き、再生時刻の位置に縦線を出す。
// 描画は表示だけで、物理の計算には影響しない。グラフのライブラリは使わない（ADR-0004）。
import type { ContactHistory } from '@kick-dynamics/physics-core';
import { approachChart, chartIndices, contactRadiusChart, forceChart, valueRange, type ChartData } from '../simulation/contact-series';
import { element, formatNumber, section } from './dom';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIDTH = 300;
const HEIGHT = 130;
const MARGIN = { left: 44, right: 8, top: 8, bottom: 22 } as const;
/** 系列の色（表示だけ） */
const SERIES_COLORS = ['#f2b600', '#4dabf7', '#e8590c'] as const;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

function text(x: number, y: number, content: string, anchor: 'start' | 'middle' | 'end'): SVGTextElement {
  const node = svg('text', { x, y, 'text-anchor': anchor, class: 'chart-tick' });
  node.textContent = content;
  return node;
}

interface Chart {
  readonly root: HTMLElement;
  /** 再生時刻 ms の位置に縦線を出す。null なら隠す */
  readonly setCursor: (timeMs: number | null) => void;
}

function createChart(data: ChartData): Chart {
  const [lo, hi] = valueRange(data);
  const t0 = data.time[0] ?? 0;
  const t1 = data.time[data.time.length - 1] ?? 1;
  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (t: number): number => MARGIN.left + (t1 > t0 ? (t - t0) / (t1 - t0) : 0) * plotW;
  const y = (v: number): number => MARGIN.top + (1 - (v - lo) / (hi - lo)) * plotH;
  const root = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'chart', 'data-testid': `chart-${data.key}`, role: 'img' });
  root.append(svg('rect', { x: MARGIN.left, y: MARGIN.top, width: plotW, height: plotH, class: 'chart-frame' }));
  if (lo < 0) root.append(svg('line', { x1: MARGIN.left, x2: MARGIN.left + plotW, y1: y(0), y2: y(0), class: 'chart-zero' }));
  const digits = hi - lo >= 100 ? 0 : 1;
  root.append(
    text(MARGIN.left - 4, MARGIN.top + 8, formatNumber(hi, digits), 'end'),
    text(MARGIN.left - 4, MARGIN.top + plotH, formatNumber(lo, digits), 'end'),
    text(MARGIN.left, HEIGHT - 6, formatNumber(t0, 1), 'start'),
    text(MARGIN.left + plotW, HEIGHT - 6, `${formatNumber(t1, 2)} ms`, 'end'),
    text(4, MARGIN.top + plotH / 2, data.unit, 'start'),
  );
  data.series.forEach((s, k) => {
    const points = s.values.map((v, i) => `${x(data.time[i]!).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    root.append(svg('polyline', { points, fill: 'none', stroke: SERIES_COLORS[k % SERIES_COLORS.length]!, 'stroke-width': 1.5, 'data-series': s.key }));
  });
  const cursor = svg('line', { y1: MARGIN.top, y2: MARGIN.top + plotH, class: 'chart-cursor' });
  cursor.setAttribute('visibility', 'hidden');
  root.append(cursor);
  const legend = element('div', { class: 'chart-legend' }, ...data.series.map((s, k) => {
    const swatch = element('span', { class: 'chart-swatch' });
    swatch.style.background = SERIES_COLORS[k % SERIES_COLORS.length]!;
    return element('span', {}, swatch, ` ${s.label}`);
  }));
  return {
    root: element('figure', { class: 'chart-figure' }, element('figcaption', {}, `${data.title}（${data.unit}）`), root, legend),
    setCursor: (timeMs) => {
      if (timeMs === null || timeMs > t1) {
        cursor.setAttribute('visibility', 'hidden');
        return;
      }
      const cx = x(Math.max(t0, timeMs)).toFixed(1);
      cursor.setAttribute('x1', cx);
      cursor.setAttribute('x2', cx);
      cursor.setAttribute('visibility', 'visible');
    },
  };
}

export interface ContactChartPanel {
  readonly root: HTMLElement;
  /** 有限時間の接触の履歴を表示する。null（瞬間衝突・未実行）なら隠す */
  readonly show: (history: ContactHistory | null) => void;
  /** 再生時刻 s。接触の後は縦線を隠す */
  readonly setTime: (t: number) => void;
}

export function createContactChartPanel(): ContactChartPanel {
  const body = element('div', {});
  const root = section('接触の時間履歴',
    element('p', { class: 'hint' }, '有限時間の点接触（05 §6.14）・面接触（05 §6.16）の接触力と接近量。面接触では接触域の半径も描きます。時刻 0 が接触の開始です。接近量は足の面とボールの中心の接近で、ボールの変形ではありません。縦線は再生時刻です。'),
    body);
  root.hidden = true;
  let charts: Chart[] = [];
  return {
    root,
    show: (history) => {
      root.hidden = history === null;
      if (history === null) {
        charts = [];
        body.replaceChildren();
        return;
      }
      const indices = chartIndices(history);
      const radius = contactRadiusChart(history, indices);
      charts = [forceChart(history, indices), approachChart(history, indices), ...(radius ? [radius] : [])].map(createChart);
      body.replaceChildren(...charts.map((c) => c.root));
    },
    setTime: (t) => {
      for (const chart of charts) chart.setCursor(t * 1000);
    },
  };
}
