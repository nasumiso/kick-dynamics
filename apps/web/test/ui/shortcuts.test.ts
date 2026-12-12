// キーボードショートカット（表示層）：対応するキーと、ブラウザ・入力欄の操作を妨げない条件。
import { describe, expect, it } from 'vitest';
import { shortcutAction, type KeyLike } from '../../src/ui/shortcuts';

const plain: KeyLike = { code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, inEditable: false };

describe('keyboard shortcuts', () => {
  it('maps K, R, Space, P and V to kick, reset, pause, replay and the behind view', () => {
    expect(['KeyK', 'KeyR', 'Space', 'KeyP', 'KeyV', 'KeyX'].map((code) => shortcutAction({ ...plain, code })))
      .toEqual(['kick', 'reset', 'pause', 'replay', 'behind', null]);
  });

  it('maps E, W and Q to the rotate, move and view-only modes (spec 006 §3)', () => {
    expect(['KeyE', 'KeyW', 'KeyQ'].map((code) => shortcutAction({ ...plain, code }))).toEqual(['mode-rotate', 'mode-move', 'mode-view']);
    expect(shortcutAction({ ...plain, code: 'KeyW', inEditable: true })).toBeNull();
    expect(shortcutAction({ ...plain, code: 'KeyW', metaKey: true })).toBeNull(); // ⌘W（タブを閉じる）を妨げない
  });

  it('ignores modified keys, key repeat and typing in an input', () => {
    for (const change of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { repeat: true }, { inEditable: true }]) {
      expect(shortcutAction({ ...plain, code: 'KeyR', ...change })).toBeNull();
    }
  });
});
