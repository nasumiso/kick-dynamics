// 計算の設定パネル（T1.5-05、AC-11）：抗力・マグヌス力・回転減衰を個別に ON/OFF する。重力は常に ON。
// 回転減衰のモデルは、使う係数（P-14・P-22）が未決定のため選べない（選択肢には理由を表示する）。
// 接触モデル（瞬間衝突・有限時間の接触）と脚のモデルの選択（P2-D1、04 §6）。既定は瞬間衝突・脚なし（P2-D2 まで、spec 005 §7 の 8）。
import type { ContactModel, LegModelSelection, ParameterSet, SimulationSettings, SpinDecaySelection } from '@kick-dynamics/physics-core';
import { element, section } from './dom';

/**
 * 有限時間の接触の最大時間 T_c s（任意、仮置き）。接触 約 7 ms より十分長い値で、scripts/phase2-validation.mjs と同じ。
 * 物理的な根拠はなく、接触がこの時間内に終わらなければ contact-did-not-end のエラーになる（05 §6.14.5）。
 */
export const LAB_CONTACT_MAX_TIME = 0.05;

/** 接触モデル・脚のモデルの選択を設定に反映する。瞬間衝突では T_c と脚のモデルを設定から除く（既定の設定・JSON を変えない）。 */
export function withContactModel(settings: SimulationSettings, contactModel: ContactModel, legModel: LegModelSelection): SimulationSettings {
  const { contactModel: _c, contactMaxTime: _t, legModel: _l, ...rest } = settings;
  if (contactModel === 'impulse') return rest;
  return { ...rest, contactModel, contactMaxTime: settings.contactMaxTime ?? LAB_CONTACT_MAX_TIME, ...(legModel === 'none' ? {} : { legModel }) };
}

export function createSettingsPanel(
  initial: SimulationSettings, parameters: ParameterSet, onChange: (settings: SimulationSettings) => void,
): HTMLElement {
  let settings = initial;
  const update = (forces: Partial<SimulationSettings['forces']>): void => {
    settings = { ...settings, forces: { ...settings.forces, ...forces } };
    onChange(settings);
  };
  const checkbox = (label: string, testId: string, checked: boolean, set: (on: boolean) => void): HTMLElement => {
    const input = element('input', { type: 'checkbox', 'data-testid': testId });
    input.checked = checked;
    input.addEventListener('change', () => set(input.checked));
    return element('label', { class: 'check-row' }, input, ` ${label}`);
  };
  const decayOption = (value: SpinDecaySelection, label: string, undetermined: boolean): HTMLOptionElement => {
    const option = element('option', { value }, undetermined ? `${label}（係数が未決定のため選べない）` : label);
    option.disabled = undetermined;
    return option;
  };
  const decay = element('select', { 'data-testid': 'spin-decay' },
    decayOption('none', 'なし', false),
    decayOption('linear', '線形（P-14）', parameters.spinDecayLinear.value === null),
    decayOption('torque-coefficient', 'トルク係数（P-22）', parameters.torqueCoefficient.value === null));
  decay.value = initial.forces.spinDecay;
  decay.addEventListener('change', () => update({ spinDecay: decay.value as SpinDecaySelection }));
  const contact = element('select', { 'data-testid': 'contact-model' },
    element('option', { value: 'impulse' }, '瞬間衝突（Phase 1、05 §6）'),
    element('option', { value: 'compliant' }, '有限時間の接触（ばね・減衰、05 §6.14）'));
  contact.value = initial.contactModel ?? 'impulse';
  const leg = element('select', { 'data-testid': 'leg-model' },
    element('option', { value: 'none' }, 'なし（自由な足）'),
    element('option', { value: 'free-knee' }, '下腿と足首、膝は自由（05 §6.15）'),
    element('option', { value: 'driven-knee' }, '下腿と足首、膝を一定の速度で動かす（比較用）'));
  leg.value = initial.legModel ?? 'none';
  const applyContact = (): void => {
    leg.disabled = contact.value !== 'compliant';
    if (leg.disabled) leg.value = 'none';
    settings = withContactModel(settings, contact.value as ContactModel, leg.value as LegModelSelection);
    onChange(settings);
  };
  leg.disabled = contact.value !== 'compliant';
  contact.addEventListener('change', applyContact);
  leg.addEventListener('change', applyContact);
  return section('計算の設定',
    element('p', { class: 'hint' }, '力項を個別に ON/OFF できます（重力は常に ON）。すべて OFF のとき、軌道は真空中の放物運動になります。変更は次のキックから反映されます。'),
    checkbox('抗力', 'force-drag', initial.forces.drag, (on) => update({ drag: on })),
    checkbox('マグヌス力', 'force-magnus', initial.forces.magnus, (on) => update({ magnus: on })),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '回転減衰'), decay),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '接触モデル'), contact),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '脚のモデル'), leg),
    element('p', { class: 'hint' }, `有限時間の接触は、接触力を時間で積分し、接触時間・力・接近量の時間履歴を出します（接触の最大時間 ${LAB_CONTACT_MAX_TIME * 1000} ms、仮置き）。反発係数 e（P-07）は使わず、減衰から決まる実効の反発係数 e* を出力します。脚のモデルは、有限時間の接触と有限質量の足のときだけ使えます。既定は瞬間衝突です（Phase 2 の締めで見直す）。`),
  );
}
