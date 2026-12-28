// 計算の設定パネル（T1.5-05、AC-11）：抗力・マグヌス力・回転減衰を個別に ON/OFF する。重力は常に ON。
// 回転減衰のモデルは、使う係数（P-14・P-22）が未決定のため選べない（選択肢には理由を表示する）。
// 接触モデル（瞬間衝突・有限時間の接触）と脚のモデルの選択（P2-D1、04 §6）。既定は面接触（平らな面）・脚あり（膝は自由）（P3-D2、ADR-0015）。
// 面接触と足の面の形の選択（P3-D1、05 §6.16）。足の面の形は面接触のときだけ選べる。
import type { ContactModel, FootSurface, LegModelSelection, ParameterSet, SimulationSettings, SpinDecaySelection } from '@kick-dynamics/physics-core';
import { LAB_CONTACT_MAX_TIME } from '../simulation/run-kick';
import { element, section } from './dom';

export { LAB_CONTACT_MAX_TIME };

/**
 * 接触モデル・脚のモデル・足の面の形の選択を設定に反映する。瞬間衝突では T_c と脚のモデルを設定から除く（既定の設定・JSON を変えない）。
 * 足の面の形は面接触のときだけ設定に入れる（それ以外との組み合わせは Core が受け付けない、04 §6）。
 * 足首の止まり（05 §6.15.9）は脚のモデルがあるときだけ設定に入れる。
 */
export function withContactModel(
  settings: SimulationSettings, contactModel: ContactModel, legModel: LegModelSelection, footSurface: FootSurface = 'flat', ankleStop = false,
): SimulationSettings {
  const { contactModel: _c, contactMaxTime: _t, legModel: _l, footSurface: _s, ankleStop: _a, ...rest } = settings;
  if (contactModel === 'impulse') return rest;
  return {
    ...rest, contactModel, contactMaxTime: settings.contactMaxTime ?? LAB_CONTACT_MAX_TIME,
    ...(legModel === 'none' ? {} : { legModel, ...(ankleStop ? { ankleStop } : {}) }),
    ...(contactModel === 'area' ? { footSurface } : {}),
  };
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
    element('option', { value: 'compliant' }, '有限時間の点接触（ばね・減衰、05 §6.14）'),
    element('option', { value: 'area' }, '面接触（05 §6.16）'));
  contact.value = initial.contactModel ?? 'impulse';
  const leg = element('select', { 'data-testid': 'leg-model' },
    element('option', { value: 'none' }, 'なし（自由な足）'),
    element('option', { value: 'free-knee' }, '下腿と足首、膝は自由（05 §6.15）'),
    element('option', { value: 'driven-knee' }, '下腿と足首、膝を一定の速度で動かす（比較用）'));
  leg.value = initial.legModel ?? 'none';
  const radius = parameters.footSurfaceRadius.value;
  const sphere = element('option', { value: 'sphere' },
    radius === null ? '丸い面（半径 P-45 が未決定のため選べない）' : `丸い面（半径 ${radius} m、仮置き）`);
  sphere.disabled = radius === null;
  const surface = element('select', { 'data-testid': 'foot-surface' }, element('option', { value: 'flat' }, '平らな面'), sphere);
  surface.value = initial.footSurface ?? 'flat';
  const stop = element('input', { type: 'checkbox', 'data-testid': 'ankle-stop' });
  stop.checked = initial.ankleStop ?? false;
  const updateAvailability = (): void => {
    leg.disabled = contact.value === 'impulse';
    stop.disabled = leg.disabled || leg.value === 'none';
    surface.disabled = contact.value !== 'area';
  };
  const applyContact = (): void => {
    if (contact.value === 'impulse') leg.value = 'none';
    updateAvailability();
    settings = withContactModel(settings, contact.value as ContactModel, leg.value as LegModelSelection, surface.value as FootSurface, stop.checked);
    onChange(settings);
  };
  updateAvailability();
  contact.addEventListener('change', applyContact);
  leg.addEventListener('change', applyContact);
  surface.addEventListener('change', applyContact);
  stop.addEventListener('change', applyContact);
  return section('計算の設定',
    element('p', { class: 'hint' }, '力項を個別に ON/OFF できます（重力は常に ON）。すべて OFF のとき、軌道は真空中の放物運動になります。変更は次のキックから反映されます。'),
    checkbox('抗力', 'force-drag', initial.forces.drag, (on) => update({ drag: on })),
    checkbox('マグヌス力', 'force-magnus', initial.forces.magnus, (on) => update({ magnus: on })),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '回転減衰'), decay),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '接触モデル'), contact),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '足の面の形'), surface),
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '脚のモデル'), leg),
    element('label', { class: 'check-row' }, stop, ' 足首の止まり（伸ばしきると急に固くなる。比べるために外せる、05 §6.15.9）'),
    element('p', { class: 'hint' }, `有限時間の点接触と面接触は、接触力を時間で積分し、接触時間・力・接近量の時間履歴を出します（接触の最大時間 ${LAB_CONTACT_MAX_TIME * 1000} ms、仮置き）。反発係数 e（P-07）は使わず、減衰から決まる実効の反発係数 e* を出力します。脚のモデルは、この 2 つと有限質量の足のときだけ使えます。既定は面接触（平らな面）＋脚（膝は自由）です（Phase 3 の締めで決定、P3-D2）。有限時間の点接触（Phase 2 の既定）と瞬間衝突（Phase 1）は比べるために選べます。`),
    element('p', { class: 'hint' }, '面接触は、ボールが足の面に沿ってつぶれた円（接触域）に内圧が一様に働くとみなし、接触域の大きさも出します。接触域は足の幅からはみ出すことが多く、力は足の面を切らずに計算して警告を付けます。丸い面は半径 P-45 の球面の一部で、接触点 d と φ は足の向きを決め、接触位置 (s_x, s_y) をずらすとボールに当たる点と打ち出しの向きも変わります（05 §6.16.3）。'),
  );
}
