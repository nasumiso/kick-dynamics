// 測定値と衝突診断のパネル（T1.5-04、AC-09・AC-12）。表示単位の値と、Core の内部単位（SI）の値を併記する。
import type { KickSimulationResult } from '@kick-dynamics/physics-core';
import { contactRows, diagnosticsRows, metricsRows, type ResultRow } from '../simulation/result-rows';
import { element, section } from './dom';

function table(rows: readonly ResultRow[], testId: string): HTMLElement {
  return element('table', { class: 'results', 'data-testid': testId },
    element('thead', {}, element('tr', {}, element('th', {}, '項目'), element('th', {}, '表示'), element('th', {}, 'SI（内部の値）'))),
    element('tbody', {}, ...rows.map((r) => element('tr', { 'data-key': r.key },
      element('td', {}, r.label), element('td', {}, r.display), element('td', { class: 'si' }, r.si)))));
}

export interface ResultPanel {
  readonly root: HTMLElement;
  readonly show: (result: KickSimulationResult | null) => void;
}

export function createResultPanel(): ResultPanel {
  const body = element('div', {});
  // 起動時から常に表示する（spec §6 の 1：結果パネルに「モデルは未検証」である旨を表示する）。
  const notice = element('p', { class: 'status error', 'data-testid': 'unverified-notice' },
    'モデルは実測で検証されていません。一部の量（球速 / 足速、接触時間・力など）を文献の値と比べただけで（06 の VAL、合否なし）、パラメータの多くは仮置きです。結果は定量的に正しいとは限りません。');
  const root = section('測定値と接触の診断', notice, body);
  const show = (result: KickSimulationResult | null): void => {
    if (!result) {
      body.replaceChildren(element('p', { class: 'hint' }, 'キックを実行すると表示されます。'));
      return;
    }
    body.replaceChildren(
      element('h3', {}, '測定値（05 §9）'), table(metricsRows(result.metrics), 'metrics'),
      ...(result.impact !== null
        ? [element('h3', {}, '衝突診断（瞬間衝突）'), table(diagnosticsRows(result.impact, result.warnings), 'diagnostics')]
        : []),
      ...(result.contact !== null
        ? [element('h3', {}, `接触の診断（${result.contact.area ? '面接触、05 §6.16' : '有限時間の点接触、05 §6.14'}${result.contact.leg ? '、脚のモデルあり、05 §6.15' : ''}）`),
          table(contactRows(result.contact, result.warnings), 'contact-diagnostics')]
        : []),
      element('p', { class: 'hint' }, `モデルの版 ${result.modelVersion}。`),
    );
  };
  show(null);
  return { root, show };
}
