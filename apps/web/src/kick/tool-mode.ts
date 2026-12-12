// 操作モード（spec 006 §3、表示と操作だけ）。3D ビューのハンドルをモードで切り替え、触るハンドルを 1 種類に絞る。
// どのモードでも、ボールのクリックと打点パッドで接触点 d を指定でき、数値入力も使える。物理の入力の定義は変えない。

export type ToolMode = 'rotate' | 'move' | 'view';

/** 起動したときのモード（spec 006 §7 の 2）。 */
export const DEFAULT_TOOL_MODE: ToolMode = 'rotate';

export const TOOL_MODES: readonly ToolMode[] = ['rotate', 'move', 'view'];

export const TOOL_MODE_LABELS: Readonly<Record<ToolMode, string>> = {
  rotate: '向き',
  move: '打点（足の面）',
  view: '表示のみ',
};

/** モードごとに掴めるハンドル。速度の矢印と照準線は、どのモードでも表示だけする。 */
export function grabbableHandles(mode: ToolMode): { readonly rotateGizmo: boolean; readonly moveHandle: boolean } {
  return { rotateGizmo: mode === 'rotate', moveHandle: mode === 'move' };
}
