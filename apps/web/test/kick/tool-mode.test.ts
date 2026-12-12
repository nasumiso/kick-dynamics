// spec 006 §3：操作モードごとに掴めるハンドル。起動したときは向きのモード。
import { describe, expect, it } from 'vitest';
import { DEFAULT_TOOL_MODE, grabbableHandles, TOOL_MODES } from '../../src/kick/tool-mode';

describe('tool modes (spec 006)', () => {
  it('starts in the rotate mode and lets only one kind of handle be grabbed per mode', () => {
    expect(DEFAULT_TOOL_MODE).toBe('rotate');
    expect(TOOL_MODES.map(grabbableHandles)).toEqual([
      { rotateGizmo: true, moveHandle: false },
      { rotateGizmo: false, moveHandle: true },
      { rotateGizmo: false, moveHandle: false },
    ]);
  });
});
