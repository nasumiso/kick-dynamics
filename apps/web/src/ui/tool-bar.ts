// 操作モードのボタン（spec 006 §3.1）：3D ビューの左上に重ね、今のモードを明るくする。キー（E・W・Q）とクリックで切り替える。
import { TOOL_MODE_LABELS, TOOL_MODES, type ToolMode } from '../kick/tool-mode';
import { element } from './dom';
import { installShortcuts, shortcutButton, type ShortcutAction } from './shortcuts';

const ACTIONS: Readonly<Record<ToolMode, ShortcutAction>> = { rotate: 'mode-rotate', move: 'mode-move', view: 'mode-view' };

export interface ToolBar {
  readonly root: HTMLElement;
  /** 表示を今のモードに合わせる（切り替えの通知はしない） */
  readonly show: (mode: ToolMode) => void;
}

export function createToolBar(initial: ToolMode, onChange: (mode: ToolMode) => void): ToolBar {
  const buttons = new Map<ToolMode, HTMLButtonElement>();
  const shortcuts: Partial<Record<ShortcutAction, HTMLButtonElement>> = {};
  for (const mode of TOOL_MODES) {
    const { button } = shortcutButton(TOOL_MODE_LABELS[mode], ACTIONS[mode], `tool-${mode}`);
    button.addEventListener('click', () => onChange(mode));
    buttons.set(mode, button);
    shortcuts[ACTIONS[mode]] = button;
  }
  installShortcuts(shortcuts);
  const root = element('div', { class: 'overlay-toolbar', role: 'toolbar', 'aria-label': '操作モード', 'data-testid': 'tool-bar' }, ...buttons.values());
  const show = (mode: ToolMode): void => {
    for (const [m, button] of buttons) {
      button.classList.toggle('active', m === mode);
      button.setAttribute('aria-pressed', String(m === mode));
    }
  };
  show(initial);
  return { root, show };
}
