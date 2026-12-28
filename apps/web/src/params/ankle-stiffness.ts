// 足首の固さ（ADR-0017）：キック入力で選んだ足首の回転のばね k_θ（P-40）を、Core に渡すパラメータセットに反映する。
import type { ParameterSet } from '@kick-dynamics/physics-core';

/**
 * k_θ だけを差し替えたパラメータセットを返す。元の値と同じなら、出典の記録も含めて元のまま返す。
 * 差し替えた値は JSON の出力（parameters）にも残るので、出典には入力で選んだことを書く。
 */
export function withAnkleStiffness(parameters: ParameterSet, stiffness: number): ParameterSet {
  const entry = parameters.ankleRotationalStiffness;
  if (entry.value === stiffness) return parameters;
  return {
    ...parameters,
    ankleRotationalStiffness: { ...entry, value: stiffness, confidence: 'provisional', source: 'Lab のキック入力「足首の固さ」で選んだ値（ADR-0017）' },
  };
}
