import { useSyncExternalStore } from 'react';

/**
 * 编辑器「额外功能」本地设置（模块级单例，仅会话内有效，不写入谱面）。
 *
 * - hitSoundEnabled：编辑器预览播放时，音符经过判定面播放打击音。
 * - gridOpacity / gridXDiv / gridYDiv：3D 放置网格透明度与 X/Y 分割数；
 *   放置与拖动音符时会吸附到该网格。
 */
export interface EditorExtrasState {
  hitSoundEnabled: boolean;
  gridOpacity: number;
  gridXDiv: number;
  gridYDiv: number;
}

const INITIAL: EditorExtrasState = {
  hitSoundEnabled: true,
  gridOpacity: 0.28,
  gridXDiv: 16,
  gridYDiv: 10,
};

let state: EditorExtrasState = INITIAL;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const editorExtrasStore = {
  getSnapshot: (): EditorExtrasState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  setHitSoundEnabled(next: boolean): void {
    if (state.hitSoundEnabled === next) return;
    state = { ...state, hitSoundEnabled: next };
    emit();
  },
  setGridOpacity(next: number): void {
    const opacity = clamp(Number.isFinite(next) ? next : INITIAL.gridOpacity, 0, 1);
    if (state.gridOpacity === opacity) return;
    state = { ...state, gridOpacity: opacity };
    emit();
  },
  setGridXDiv(next: number): void {
    const div = Math.round(clamp(Number.isFinite(next) ? next : INITIAL.gridXDiv, 1, 64));
    if (state.gridXDiv === div) return;
    state = { ...state, gridXDiv: div };
    emit();
  },
  setGridYDiv(next: number): void {
    const div = Math.round(clamp(Number.isFinite(next) ? next : INITIAL.gridYDiv, 1, 64));
    if (state.gridYDiv === div) return;
    state = { ...state, gridYDiv: div };
    emit();
  },
};

export function useEditorExtras(): EditorExtrasState {
  return useSyncExternalStore(editorExtrasStore.subscribe, editorExtrasStore.getSnapshot);
}
