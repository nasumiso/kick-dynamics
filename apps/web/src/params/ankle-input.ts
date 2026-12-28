// 足首の入力（ADR-0017・ADR-0019）：キック入力で選んだ足首の伸ばし具合 θ_p（P-39）と固さ k_θ（P-40）を、Core に渡すパラメータセットに反映する。
import type { ParameterEntry, ParameterSet } from '@kick-dynamics/physics-core';

export interface AnkleInput {
  /** k_θ N·m/rad */
  readonly ankleStiffness: number;
  /** θ_p rad */
  readonly anklePlantarflexion: number;
}

/** 表示の単位（度）との変換の丸めの差は、同じ値とみなす。 */
const SAME_VALUE = 1e-12;

/** 差し替えた値は JSON の出力（parameters）にも残るので、出典には入力で選んだことを書く。 */
function chosen(entry: ParameterEntry<number>, value: number, source: string): ParameterEntry<number> {
  if (entry.value !== null && Math.abs(entry.value - value) <= SAME_VALUE) return entry;
  return { ...entry, value, confidence: 'provisional', source };
}

/** θ_p と k_θ だけを差し替えたパラメータセットを返す。元の値と同じなら、出典の記録も含めて元のまま返す。 */
export function withAnkleInput(parameters: ParameterSet, { ankleStiffness, anklePlantarflexion }: AnkleInput): ParameterSet {
  const stiffness = chosen(parameters.ankleRotationalStiffness, ankleStiffness, 'Lab のキック入力「足首の固さ」で選んだ値（ADR-0017）');
  const plantarflexion = chosen(parameters.anklePlantarflexion, anklePlantarflexion, 'Lab のキック入力「足首の伸ばし具合」で選んだ値（ADR-0019）');
  if (stiffness === parameters.ankleRotationalStiffness && plantarflexion === parameters.anklePlantarflexion) return parameters;
  return { ...parameters, ankleRotationalStiffness: stiffness, anklePlantarflexion: plantarflexion };
}
