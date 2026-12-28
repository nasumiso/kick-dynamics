// キック入力パネル（AC-04、T1.4-07）。表示単位（km/h・度・mm・rpm）で入力し、SI への変換は kick-form.ts で行う。
// 範囲は UI の試作用の暫定値（kick-state.ts の KICK_INPUT_RANGES）。
import type { FootModel } from '@kick-dynamics/physics-core';
import type { KickFormValues } from '../kick/kick-form';
import { KICK_INPUT_RANGES } from '../kick/kick-state';
import { WORKING_FOOT } from '../params/working-values';
import { msToKmh, radPerSecToRpm, radToDeg } from '../units/units';
import { element, formatNumber, section } from './dom';

export interface KickPanel {
  readonly root: HTMLElement;
  /** 入力の妥当性の表示（Core の buildImpactSetup の結果） */
  readonly showStatus: (message: string, ok: boolean) => void;
  /** 外（方向ハンドル・制限）で変わった値を表示に反映する。onChange は呼ばない */
  readonly setValues: (values: KickFormValues) => void;
  /** 足首の伸ばし具合と固さが計算に効く設定か（脚のモデルがあるか）。効かないときは操作できないようにする */
  readonly setAnkleAvailable: (available: boolean) => void;
}

interface SliderSpec {
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  /** 'any' は刻みなし（端点を丸めずに入力できる） */
  readonly step: number | 'any';
  readonly digits: number;
  readonly testId: string;
}

interface Slider {
  readonly row: HTMLElement;
  readonly set: (value: number) => void;
  readonly setDisabled: (disabled: boolean) => void;
}

/** スライダーと数値欄の組。どちらを操作しても同じ値になる。 */
function slider(spec: SliderSpec, initial: number, onInput: (value: number) => void): Slider {
  const attrs = { min: String(spec.min), max: String(spec.max), step: String(spec.step) };
  const range = element('input', { type: 'range', ...attrs });
  const number = element('input', { type: 'number', class: 'number', 'data-testid': spec.testId, ...attrs });
  const set = (value: number): void => {
    range.value = String(value);
    number.value = formatNumber(value, spec.digits);
  };
  set(initial);
  range.addEventListener('input', () => {
    set(Number(range.value));
    onInput(Number(range.value));
  });
  number.addEventListener('change', () => {
    const value = Math.min(spec.max, Math.max(spec.min, Number(number.value)));
    if (!Number.isFinite(value)) return set(Number(range.value));
    set(value);
    onInput(value);
  });
  const row = element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, spec.label), range, number, element('span', { class: 'unit' }, spec.unit));
  const setDisabled = (disabled: boolean): void => {
    range.disabled = disabled;
    number.disabled = disabled;
  };
  return { row, set, setDisabled };
}

export function createKickPanel(initial: KickFormValues, onChange: (values: KickFormValues) => void): KickPanel {
  let values = initial;
  const showSpeedMs = (): void => {
    speedMs.textContent = `= ${formatNumber(values.footSpeedKmh / 3.6, 2)} m/s`;
  };
  const update = (patch: Partial<KickFormValues>): void => {
    values = { ...values, ...patch };
    showSpeedMs();
    onChange(values);
  };
  const r = KICK_INPUT_RANGES;
  const [lx, ly] = WORKING_FOOT.shape.dimensions;
  // 接触位置は接触面の内側（|s_x| < L_x/2、|s_y| < L_y/2、05 §6.2）。境界は含まないため 1 mm 内側までとする。
  const sxMax = lx * 500 - 1;
  const syMax = ly * 500 - 1;
  // 端点（±50 rad/s）を丸めずに入力できるよう、rpm の範囲は換算値のまま使い、刻みを設けない。
  const spinMax = radPerSecToRpm(r.footAngularVelocity.max);

  const speedMs = element('span', { class: 'hint' });
  const status = element('p', { class: 'status', 'data-testid': 'kick-status' });
  const modelSelect = element('select', { 'data-testid': 'foot-model' },
    element('option', { value: 'finite-mass' }, '有限質量（足の質量・慣性を考慮）'),
    element('option', { value: 'kinematic-wall' }, '無限質量（足の速度は変わらない）'));
  modelSelect.value = values.footModel;
  modelSelect.addEventListener('change', () => update({ footModel: modelSelect.value as FootModel }));

  const spinRows = (['x', 'y', 'z'] as const).map((axis, i) => slider(
    { label: `ω_A ${axis}`, unit: 'rpm', min: -spinMax, max: spinMax, step: 'any', digits: 1, testId: `foot-spin-${axis}` },
    values.footSpinRpm[i]!,
    (v) => {
      const spin = [...values.footSpinRpm] as [number, number, number];
      spin[i] = v;
      update({ footSpinRpm: spin });
    },
  ));
  const speed = slider({ label: '足の速さ', unit: 'km/h', min: msToKmh(r.footSpeed.min), max: msToKmh(r.footSpeed.max), step: 1, digits: 0, testId: 'foot-speed' },
    values.footSpeedKmh, (v) => update({ footSpeedKmh: v }));
  const azimuth = slider({ label: '移動 方位角 ψ', unit: '°', min: radToDeg(r.footAzimuth.min), max: radToDeg(r.footAzimuth.max), step: 1, digits: 0, testId: 'foot-azimuth' },
    values.footAzimuthDeg, (v) => update({ footAzimuthDeg: v }));
  const elevation = slider({ label: '移動 仰角 θ', unit: '°', min: radToDeg(r.footElevation.min), max: radToDeg(r.footElevation.max), step: 1, digits: 0, testId: 'foot-elevation' },
    values.footElevationDeg, (v) => update({ footElevationDeg: v }));
  const roll = slider({ label: '足の回転 φ', unit: '°', min: radToDeg(r.footRoll.min), max: radToDeg(r.footRoll.max), step: 1, digits: 0, testId: 'foot-roll' },
    values.footRollDeg, (v) => update({ footRollDeg: v }));
  const contactX = slider({ label: '接触位置 s_x', unit: 'mm', min: -sxMax, max: sxMax, step: 1, digits: 0, testId: 'contact-x' },
    values.contactXmm, (v) => update({ contactXmm: v }));
  const contactY = slider({ label: '接触位置 s_y', unit: 'mm', min: -syMax, max: syMax, step: 1, digits: 0, testId: 'contact-y' },
    values.contactYmm, (v) => update({ contactYmm: v }));
  const ankle = slider({ label: '足首の固さ', unit: 'N·m/rad', min: r.ankleStiffness.min, max: r.ankleStiffness.max, step: 10, digits: 0, testId: 'ankle-stiffness' },
    values.ankleStiffness, (v) => update({ ankleStiffness: v }));
  const plantarflexion = slider({ label: '足首の伸ばし具合', unit: '°', min: radToDeg(r.anklePlantarflexion.min), max: radToDeg(r.anklePlantarflexion.max), step: 1, digits: 0, testId: 'ankle-plantarflexion' },
    values.anklePlantarflexionDeg, (v) => update({ anklePlantarflexionDeg: v }));
  const ankleHint = element('p', { class: 'hint' });
  const setAnkleAvailable = (available: boolean): void => {
    ankle.setDisabled(!available);
    plantarflexion.setDisabled(!available);
    ankleHint.textContent = available
      ? '伸ばし具合は、当てるときに足首をどこまで伸ばしているか。55° が伸ばしきった角度で、そこから先へは骨と靭帯で止まり、急に固くなります。固さは、左ほど足首の力を抜いた状態、右ほど筋肉で固めた状態。足の芯の近くで当てると差は小さく、つま先寄りや足の横で当てると、ボールの飛ぶ向き・回転・速さが変わります。変更は次のキックから反映されます。'
      : '足首の伸ばし具合と固さは、「計算の設定」で脚のモデル（下腿と足首）を選んだときだけ使えます。';
  };
  setAnkleAvailable(true);

  const root = section('キック入力（数値入力）',
    speed.row,
    speedMs,
    element('p', { class: 'hint' }, '足の移動方向（接触点での足の速度 v_A^p の向き）。向きのモード（E）で、3D ビューの矢印の先端の白い球か、回転ギズモの緑のリング（方位）・赤のリング（仰角）をドラッグしても変えられます。向きを変えると、打点（ボールを蹴る位置）も足と一緒に回ります。入力の範囲外の仰角（赤のリングの灰色の部分）へは動きません。白の破線は足の移動方向の照準線で、打点が真ん中のときにボールが飛ぶ向きの目安です（打点をずらすと、飛ぶ向きも変わります）。'),
    azimuth.row,
    elevation.row,
    roll.row,
    contactX.row,
    contactY.row,
    element('p', { class: 'hint' }, '接触位置 (s_x, s_y) は足の甲（接触面）のどこでボールに当てるか。打点のモード（W）で、足の面の矢印（赤：つま先、緑：内側）か水色の四角をドラッグしても変えられます（足が動き、ボールとの接触点は動きません。面接触の丸い足の面では、ボールに当たる点も動きます）。'),
    plantarflexion.row,
    ankle.row,
    ankleHint,
    element('label', { class: 'slider-row' }, element('span', { class: 'slider-label' }, '足モデル'), modelSelect),
    element('details', {}, element('summary', {}, '詳細：足の角速度 ω_A（ワールド座標、既定 0）'), ...spinRows.map((s) => s.row)),
    element('p', { class: 'hint' }, '足の速さ・方向は接触点での足の速度 v_A^p（05 §6.2）。範囲は試作用の暫定値です。'),
    status,
  );
  showSpeedMs();
  return {
    root,
    showStatus: (message, ok) => {
      status.textContent = message;
      status.className = ok ? 'status ok' : 'status error';
    },
    setValues: (next) => {
      values = next;
      speed.set(next.footSpeedKmh);
      azimuth.set(next.footAzimuthDeg);
      elevation.set(next.footElevationDeg);
      roll.set(next.footRollDeg);
      contactX.set(next.contactXmm);
      contactY.set(next.contactYmm);
      spinRows.forEach((s, i) => s.set(next.footSpinRpm[i]!));
      ankle.set(next.ankleStiffness);
      plantarflexion.set(next.anklePlantarflexionDeg);
      modelSelect.value = next.footModel;
      showSpeedMs();
    },
    setAnkleAvailable,
  };
}
