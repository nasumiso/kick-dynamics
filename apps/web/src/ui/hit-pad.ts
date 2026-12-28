// 打点パッド（spec 003 §4）：足の移動方向の後ろからボールを見た円の上で、打点 (a, b)（中心からのずれ / 半径）を選ぶ。
// カメラを動かしても図は変わらない。縁の灰色の部分は選べない（範囲に収めるのは呼び出し側）。
// 回転量は表示しない（回転は Core の計算の結果としてだけ示す）。
import { HIT_LIMIT } from '../kick/contact-frame';
import { element, formatNumber } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
/** 表示上のボールの半径（SVG の座標）。 */
const DISK = 100;
const KEY_STEP = 0.02;
const FINE_KEY_STEP = 0.005;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

export interface HitPad {
  readonly root: HTMLElement;
  /** 打点の表示。enabled = false の間（再生中など）は操作を受け付けない */
  readonly show: (hit: readonly [number, number], enabled: boolean) => void;
}

/** radius はボールの半径 m（ずれの mm の表示に使う）。 */
export function createHitPad(radius: number, onInput: (hit: readonly [number, number]) => void): HitPad {
  const canvas = svg('svg', { viewBox: `${-DISK - 10} ${-DISK - 10} ${2 * DISK + 20} ${2 * DISK + 20}`, tabindex: 0, role: 'slider', 'aria-label': '打点（矢印キーで動かす、Shift で細かく）', 'data-testid': 'hit-pad' });
  const gradient = svg('radialGradient', { id: 'hit-pad-shade', cx: 0.38, cy: 0.35, r: 0.75 });
  gradient.append(svg('stop', { offset: 0, 'stop-color': '#ffffff' }), svg('stop', { offset: 1, 'stop-color': '#9aa3ad' }));
  const defs = svg('defs', {});
  defs.append(gradient);
  // 選べない縁（中心から HIT_LIMIT より外側）の輪
  const outside = svg('circle', { r: (DISK * (1 + HIT_LIMIT)) / 2, 'stroke-width': DISK * (1 - HIT_LIMIT), class: 'hit-outside' });
  const line = svg('line', { x1: 0, y1: 0, x2: 0, y2: 0, class: 'hit-line' });
  const dot = svg('circle', { r: 8, class: 'hit-dot' });
  canvas.append(
    defs,
    svg('circle', { r: DISK, fill: 'url(#hit-pad-shade)' }),
    outside,
    svg('line', { x1: -DISK, y1: 0, x2: DISK, y2: 0, class: 'hit-axis' }),
    svg('line', { x1: 0, y1: -DISK, x2: 0, y2: DISK, class: 'hit-axis' }),
    svg('circle', { r: 3, class: 'hit-center' }),
    line,
    dot,
  );
  const readout = element('div', { class: 'pad-readout', 'data-testid': 'hit-readout' });
  const root = element('div', { class: 'overlay-pad', 'data-testid': 'hit-pad-panel' },
    element('div', { class: 'pad-title' }, '打点'),
    element('div', { class: 'pad-sub' }, '蹴る方向の後ろから見たボール。真ん中を蹴ると矢印の向きへ飛び、右を蹴ると左へ、下を蹴ると上へずれる'),
    canvas as unknown as Node,
    readout,
  );

  let current: readonly [number, number] = [0, 0];
  let enabled = true;
  let dragging = false;

  const fromPointer = (event: PointerEvent): void => {
    const matrix = canvas.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onInput([p.x / DISK, -p.y / DISK]);
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (!enabled || event.button !== 0) return;
    dragging = true;
    canvas.setPointerCapture(event.pointerId);
    fromPointer(event);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (dragging && enabled) fromPointer(event);
  });
  const stop = (): void => {
    dragging = false;
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('keydown', (event) => {
    if (!enabled) return;
    const s = event.shiftKey ? FINE_KEY_STEP : KEY_STEP;
    const step = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] } as Record<string, [number, number]>)[event.key];
    if (!step) return;
    event.preventDefault();
    onInput([current[0] + step[0], current[1] + step[1]]);
  });

  const show = (hit: readonly [number, number], isEnabled: boolean): void => {
    current = hit;
    root.classList.toggle('disabled', !isEnabled);
    const x = hit[0] * DISK;
    const y = -hit[1] * DISK;
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(y));
    line.setAttribute('x2', String(x));
    line.setAttribute('y2', String(y));
    // mm に丸めてから向きを決める（−0.0… を「左 0 mm」としない）
    const right = Math.round(hit[0] * radius * 1000) + 0;
    const up = Math.round(hit[1] * radius * 1000) + 0;
    // 1 行に収める（折り返すとパッドの位置が動き、ドラッグ中に打点がずれる）
    readout.textContent = `${right >= 0 ? '右' : '左'} ${formatNumber(Math.abs(right), 0)} mm・${up >= 0 ? '上' : '下'} ${formatNumber(Math.abs(up), 0)} mm`;
  };
  return { root, show };
}

/** 3D ビューの上に短く出す知らせ。 */
export function createNotice(): { readonly root: HTMLElement; readonly show: (message: string) => void } {
  const root = element('div', { class: 'overlay-notice', 'data-testid': 'viewport-notice' });
  root.hidden = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    root,
    show: (message) => {
      root.textContent = message;
      root.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => { root.hidden = true; }, 3000);
    },
  };
}
