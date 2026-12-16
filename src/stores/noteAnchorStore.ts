import { useSyncExternalStore } from 'react';

/**
 * 选中音符在**视口 CSS 像素**中的锚点。
 *
 * 编辑器的 8 个悬浮控件是 DOM 浮层（父级 pointer-events-none），而音符是画在
 * canvas / WebGL 里的 —— 二者之间没有天然的坐标通道。这里沿用 liveDragStore /
 * selectionStore 的模块级单例范式：由各视口在绘制选中高亮时顺手回写像素位置，
 * 只有浮层组件订阅，故锚点变化不会重渲染整个编辑器或画布。
 *
 * 两个槽位是因为 3D 与 2D 俯视视口可能同时挂载（2D + 3D 预览），消费方按
 * `viewMode` 选一个，避免互相覆盖。
 */
export type NoteAnchorSource = 'perspective' | 'topdown';

export interface NoteAnchorPoint {
  /** 被选中的单位 id（头节点 id 或 `id#i` 子节点）。 */
  id: string;
  x: number;
  y: number;
  /** 选中音符在**当前 Z 深度**下的屏幕宽度（CSS 像素）。
   *  3D 透视下越接近屏幕平面音符越大，DOM 浮层左右两列需据此分得更开；
   *  2D 视口音符大小固定，不传即用浮层默认留白。 */
  noteW?: number;
}

export interface NoteAnchorState {
  perspective: NoteAnchorPoint | null;
  topdown: NoteAnchorPoint | null;
}

let state: NoteAnchorState = { perspective: null, topdown: null };
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function same(a: NoteAnchorPoint | null, b: NoteAnchorPoint | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.x === b.x && a.y === b.y && a.noteW === b.noteW;
}

export const noteAnchorStore = {
  getSnapshot: (): NoteAnchorState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  /** 画布每帧回写；整数像素取整 + 值不变不通知，避免逐帧重渲染。传 null = 当前无可见锚点。 */
  set(source: NoteAnchorSource, next: NoteAnchorPoint | null): void {
    if (!next) {
      if (state[source] === null) return;
      state = { ...state, [source]: null };
      emit();
      return;
    }
    const w = next.noteW;
    const norm: NoteAnchorPoint = {
      id: next.id,
      x: Math.round(next.x),
      y: Math.round(next.y),
      ...(w !== undefined && Number.isFinite(w) ? { noteW: Math.round(w) } : {}),
    };
    if (same(state[source], norm)) return;
    state = { ...state, [source]: norm };
    emit();
  },
  clear(): void {
    if (state.perspective === null && state.topdown === null) return;
    state = { perspective: null, topdown: null };
    emit();
  },
};

/** 订阅组件：只有浮层会用，避免把逐帧锚点变化扩散到 App / 画布。 */
export function useNoteAnchor(): NoteAnchorState {
  return useSyncExternalStore(noteAnchorStore.subscribe, noteAnchorStore.getSnapshot);
}
