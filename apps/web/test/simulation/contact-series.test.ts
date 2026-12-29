// P2-D1（AC-P2-06）：接触の時間グラフの系列。値は Core の履歴そのもの（表示単位への変換だけ）で、間引いても山を落とさない。
import { describe, expect, it } from 'vitest';
import { INITIAL_KICK_STATE } from '../../src/kick/kick-state';
import { DEFAULT_PARAMETER_SET } from '../../src/params/default-parameter-set';
import { approachChart, chartIndices, contactRadiusChart, forceChart, MAX_CHART_POINTS, valueRange } from '../../src/simulation/contact-series';
import { IMPULSE_SIMULATION_SETTINGS, runKick } from '../../src/simulation/run-kick';
import { withContactModel } from '../../src/ui/settings-panel';

function history(legModel: 'none' | 'free-knee') {
  const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'compliant', legModel));
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.result.contact!;
}

describe('contact chart series (P2-D1)', () => {
  it('thins the samples but keeps the first, the last and the peaks of F_n, |F_t| and δ', () => {
    const contact = history('none');
    const h = contact.history;
    expect(h.time.length).toBeGreaterThan(MAX_CHART_POINTS);
    const indices = chartIndices(h);
    expect(indices.length).toBeLessThanOrEqual(MAX_CHART_POINTS + 4); // 格子 ＋ 各系列の最大（最大 4 つ）
    expect(indices[0]).toBe(0);
    expect(indices.at(-1)).toBe(h.time.length - 1);
    expect(indices).toEqual([...new Set(indices)].sort((a, b) => a - b));
    const force = forceChart(h, indices);
    const approach = approachChart(h, indices);
    // 最大値は Core の結果（サンプルの最大値、05 §6.14.7）と一致する。
    expect(Math.max(...force.series[0]!.values)).toBe(contact.peakNormalForce);
    expect(Math.max(...approach.series[0]!.values)).toBeCloseTo(contact.maxApproach * 1000, 12);
    expect(force.time.at(-1)).toBeCloseTo(contact.duration * 1000, 12);
    expect(force.series.map((s) => s.key)).toEqual(['normalForce', 'tangentialForce']);
    // 「変形」として表示しない（AC-P2-06）。
    expect(approach.title).toContain('接近量');
    expect(approach.title).toContain('変形ではない');
  });

  it('adds the ankle force when the leg model is used', () => {
    const h = history('free-knee').history;
    expect(forceChart(h).series.map((s) => s.key)).toEqual(['normalForce', 'tangentialForce', 'ankleForce']);
  });

  it('keeps the peaks of |F_t| and |F_J| when thinning (the plotted maxima equal those of the full history)', () => {
    const h = history('free-knee').history;
    const n = h.time.length;
    const fullMax = (v: Float64Array): number => {
      let m = 0;
      for (let i = 0; i < n; i++) m = Math.max(m, Math.hypot(v[3 * i]!, v[3 * i + 1]!, v[3 * i + 2]!));
      return m;
    };
    // 間引きの格子だけではピークを落とすほど細かく間引いて確かめる。
    const indices = chartIndices(h, 20);
    const force = forceChart(h, indices);
    const plotted = (key: string): number => Math.max(...force.series.find((s) => s.key === key)!.values);
    expect(plotted('tangentialForce')).toBe(fullMax(h.tangentialForce));
    expect(plotted('ankleForce')).toBe(fullMax(h.leg!.ankleForce));
    expect(plotted('normalForce')).toBe(Math.max(...h.normalForce));
    expect(Math.max(...approachChart(h, indices).series[0]!.values)).toBe(Math.max(...h.approach) * 1000);
  });

  it('adds the contact radius for the area contact only, and keeps its peak when thinning (P3-D1)', () => {
    expect(contactRadiusChart(history('none').history)).toBeNull();
    const outcome = runKick(INITIAL_KICK_STATE, DEFAULT_PARAMETER_SET, withContactModel(IMPULSE_SIMULATION_SETTINGS, 'area', 'free-knee', 'sphere'));
    if (!outcome.ok) throw new Error(outcome.reason);
    const { history: h, area } = outcome.result.contact!;
    const chart = contactRadiusChart(h, chartIndices(h, 20))!;
    expect(chart.unit).toBe('mm');
    expect(Math.max(...chart.series[0]!.values)).toBe(area!.maxContactRadius! * 1000);
    expect(chart.series[0]!.values[0]).toBe(0); // 接触の開始では 0
  });

  it('keeps every sample when there are few, and includes 0 in the value range', () => {
    const h = history('none').history;
    expect(chartIndices(h, h.time.length + 1)).toHaveLength(h.time.length);
    expect(valueRange({ key: 'k', title: '', unit: '', time: [0, 1], series: [{ key: 's', label: '', values: [2, 3] }] })).toEqual([0, 3]);
    expect(valueRange({ key: 'k', title: '', unit: '', time: [0, 1], series: [{ key: 's', label: '', values: [0, 0] }] })).toEqual([0, 1]);
  });
});
