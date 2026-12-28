// パラメータの表示（AC-13、FR-19、NFR-13）：値・単位・確からしさ・出典を表示用の文字列にする。
import type { Confidence, ParameterEntry } from '@kick-dynamics/physics-core';

/** 確からしさの区分の表示名（05 §10.1）。 */
export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  defined: '定義値',
  standard: '規格値',
  literature: '文献値',
  measured: '実測同定',
  provisional: '仮置き',
  assumption: '仮定',
  undetermined: '未決定',
};

/** 注意を促す表示にする区分：値に根拠がないか弱いもの（仮置き）と、値がないもの（未決定）。 */
export function needsAttention(confidence: Confidence): boolean {
  return confidence === 'provisional' || confidence === 'undetermined';
}

function formatScalar(x: number): string {
  if (x === 0) return '0';
  const abs = Math.abs(x);
  return abs < 1e-3 || abs >= 1e5 ? x.toExponential(2) : String(Number(x.toPrecision(6)));
}

export function formatParameterValue(entry: ParameterEntry<unknown>): string {
  const { value, candidateRange } = entry;
  if (value === null) {
    return candidateRange ? `候補範囲 ${formatScalar(candidateRange.min)}–${formatScalar(candidateRange.max)}` : '—（未決定）';
  }
  if (typeof value === 'number') {
    return candidateRange ? `${formatScalar(value)}（範囲 ${formatScalar(candidateRange.min)}–${formatScalar(candidateRange.max)}）` : formatScalar(value);
  }
  if (Array.isArray(value)) {
    if (value.every((x) => Array.isArray(x))) return value.map((p: readonly number[]) => `(${p.map(formatScalar).join(', ')})`).join(' ');
    const offDiagonalZero = value.length === 9 && [1, 2, 3, 5, 6, 7].every((i) => value[i] === 0);
    if (offDiagonalZero) return `diag(${[value[0], value[4], value[8]].map((x) => formatScalar(x as number)).join(', ')})`;
    return `(${value.map((x) => formatScalar(x as number)).join(', ')})`;
  }
  if (typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'spin-table' && 'points' in value) {
    const points = value.points as ReadonlyArray<readonly [number, number]>;
    return `S の折れ線 ${points.map(([x, y]) => `(${formatScalar(x)}, ${formatScalar(y)})`).join(' ')}`;
  }
  if (typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'reynolds-spin-table') {
    const table = value as unknown as { reynolds: readonly number[]; spin: readonly number[]; values: readonly (readonly number[])[] };
    const all = table.values.flat();
    const re = table.reynolds;
    const s = table.spin;
    return `(Re, S) の表 ${re.length} × ${s.length}（Re ${formatScalar(re[0]!)}–${formatScalar(re[re.length - 1]!)}、S ${formatScalar(s[0]!)}–${formatScalar(s[s.length - 1]!)}、値 ${formatScalar(Math.min(...all))}–${formatScalar(Math.max(...all))}）`;
  }
  if (typeof value === 'object' && value !== null && 'instep' in value && 'inside' in value && 'outside' in value) {
    return `甲 ${formatScalar(value.instep as number)}、内側 ${formatScalar(value.inside as number)}、外側 ${formatScalar(value.outside as number)}`;
  }
  if (typeof value === 'object' && value !== null && 'rest' in value && 'stopSpeed' in value && 'stopSpin' in value) {
    return `${formatScalar(value.rest as number)}、${formatScalar(value.stopSpeed as number)}、${formatScalar(value.stopSpin as number)}`;
  }
  return JSON.stringify(value);
}
