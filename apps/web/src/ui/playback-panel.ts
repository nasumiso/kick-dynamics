// キックの実行と軌道の再生（T1.5-02、T1.5-03）。再生速度・一時停止・リプレイは再生時刻の進め方だけを変える（AC-07・AC-08）。
// 有限時間の接触では、接触中（時刻 0〜t_c）だけ別の再生速度で進める（スロー再生、P2-D1）。
import { CONTACT_PLAYBACK_SPEEDS, type ContactPlaybackSpeed, PLAYBACK_SPEEDS } from '../playback/playback-clock';
import { element, formatNumber, section } from './dom';
import { installShortcuts, shortcutButton, shortcutSummary } from './shortcuts';

/** 接触中の再生速度の既定（表示だけの値）：1/300 倍で、接触 約 7 ms を約 2 s かけて再生する。 */
export const DEFAULT_CONTACT_PLAYBACK_SPEED: ContactPlaybackSpeed = 1 / 300;

export interface PlaybackPanel {
  readonly root: HTMLElement;
  /** 再生時刻。contactEnd は接触の終わりの時刻 t_c（瞬間衝突では null） */
  readonly showTime: (t: number, duration: number, contactEnd: number | null) => void;
  /** 実行の結果、または実行しなかった理由（AC-05） */
  readonly showMessage: (message: string, ok: boolean) => void;
  /** 保存できる結果があるか */
  readonly showSavable: (savable: boolean) => void;
  /** 再生中か一時停止中か。null は再生する軌道がない状態（再生操作を無効にする） */
  readonly showPlaying: (playing: boolean | null) => void;
}

export interface PlaybackControls {
  readonly togglePause: () => void;
  readonly replay: () => void;
  readonly setSpeed: (speed: number) => void;
  /** 接触中の再生速度（null は通常の再生速度のまま） */
  readonly setContactSpeed: (speed: ContactPlaybackSpeed) => void;
  /** 結果を JSON ファイルに保存する（T1.5-06） */
  readonly save: () => void;
}

export function createPlaybackPanel(onKick: () => void, onReset: () => void, controls: PlaybackControls): PlaybackPanel {
  const time = element('span', { class: 'hint', 'data-testid': 'playback-time' });
  const message = element('p', { class: 'status', 'data-testid': 'kick-result' });
  message.hidden = true;
  const { button: kick } = shortcutButton('キック', 'kick', 'run-kick');
  const { button: reset } = shortcutButton('初期位置に戻す', 'reset', 'reset');
  const { button: pause, text: pauseText } = shortcutButton('一時停止', 'pause', 'pause');
  const { button: replay } = shortcutButton('リプレイ', 'replay', 'replay');
  installShortcuts({ kick, reset, pause, replay });
  const speed = element('select', { 'data-testid': 'speed' },
    ...PLAYBACK_SPEEDS.map((s) => element('option', { value: String(s) }, `${s} 倍`)));
  const save = element('button', { type: 'button', 'data-testid': 'save-result' }, '結果を保存（JSON）');
  save.disabled = true;
  save.addEventListener('click', controls.save);
  pause.disabled = true;
  replay.disabled = true;
  kick.addEventListener('click', onKick);
  reset.addEventListener('click', onReset);
  pause.addEventListener('click', controls.togglePause);
  replay.addEventListener('click', controls.replay);
  speed.addEventListener('change', () => controls.setSpeed(Number(speed.value)));
  const contactSpeed = element('select', { 'data-testid': 'contact-speed' },
    ...CONTACT_PLAYBACK_SPEEDS.map((s, i) => element('option', { value: String(i) }, s === null ? '通常の再生速度' : `1/${Math.round(1 / s)} 倍`)));
  contactSpeed.value = String(CONTACT_PLAYBACK_SPEEDS.indexOf(DEFAULT_CONTACT_PLAYBACK_SPEED));
  contactSpeed.addEventListener('change', () => controls.setContactSpeed(CONTACT_PLAYBACK_SPEEDS[Number(contactSpeed.value)]!));
  const root = section('キックの実行と再生',
    element('p', { class: 'hint' }, '入力とパラメータから Core で衝突（または接触）・飛翔・接地を計算し、軌道を再生します。再生速度・一時停止・リプレイは表示だけを変え、計算結果は変わりません。有限時間の接触では、接触中（約 7 ms）を別の再生速度でゆっくり再生し、足（と下腿）を接触の履歴から描きます。再生後に接触点を指定するときは「初期位置に戻す」を押してください。'),
    element('div', { class: 'buttons' }, kick, reset),
    element('div', { class: 'buttons' }, pause, replay, element('label', { class: 'hint' }, '再生速度 ', speed)),
    element('div', { class: 'buttons' }, element('label', { class: 'hint' }, '接触中の再生速度（有限時間の接触） ', contactSpeed)),
    element('p', { class: 'hint', 'data-testid': 'shortcut-summary' }, shortcutSummary()),
    time, message,
    element('div', { class: 'buttons' }, save),
    element('p', { class: 'hint' }, '入力・パラメータ（確からしさ・出典を含む）・設定・モデルの版・結果（軌道の全サンプルを含む）を SI のまま保存します。'));
  return {
    root,
    showTime: (t, duration, contactEnd) => {
      time.textContent = contactEnd !== null && t < contactEnd
        ? `t = ${formatNumber(t * 1000, 2)} ms（接触中、t_c = ${formatNumber(contactEnd * 1000, 2)} ms）/ ${formatNumber(duration, 2)} s`
        : `t = ${formatNumber(t, 2)} s / ${formatNumber(duration, 2)} s`;
    },
    showMessage: (text, ok) => {
      message.hidden = false;
      message.textContent = text;
      message.className = ok ? 'status ok' : 'status error';
    },
    showSavable: (savable) => { save.disabled = !savable; },
    showPlaying: (playing) => {
      pauseText.textContent = playing === false ? '再開' : '一時停止';
      pause.disabled = playing === null;
      replay.disabled = playing === null;
    },
  };
}
