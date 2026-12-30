import { useSyncExternalStore } from 'react';
import { clampFloatingPos } from '../utils/chartHistory';

/**
 * 编辑器侧栏模块的「停靠 / 悬浮」布局（模块级单例，**仅会话内有效**）。
 *
 * 侧栏本身有 `overflow-hidden` 与 `transform: translateZ(0)`，会把浮层裁掉并
 * 成为 fixed 的 containing block，所以浮窗必须渲染在侧栏 DOM 子树之外（用
 * `createPortal` 挂到 body）。这里只存布局状态，不碰 DOM。
 *
 * 拖拽过程中的逐帧位置**不写 store**（避免重渲染整个 3500 行编辑器），由浮窗
 * 组件直接改 style；只有 pointerup 才提交到本 store。
 *
 * ⚠️ 刻意**不做持久化**：刷新/重开页面后所有模块一律回到侧边栏（浮窗是临时
 * 工作区，不希望上次的散落布局跟着下次进来）。
 */

export type EditorSectionKey =
  | 'view' | 'tools' | 'extraFunction' | 'brainwave' | 'playtest' | 'layers' | 'events' | 'rules'
  | 'metadata' | 'timing' | 'batch' | 'importExport' | 'extraContent' | 'history';

export interface FloatingPos { x: number; y: number }

export interface EditorLayoutState {
  /** 已浮出的模块及其屏幕坐标；未列出的模块停靠在侧栏。 */
  floating: Partial<Record<EditorSectionKey, FloatingPos>>;
  /** 拖拽时是否处于「最左侧可收回」热区（用于显示吸附提示条）。 */
  dockHint: boolean;
  /** 浮窗的全局叠放顺序（末尾为最上层），统一管理侧栏浮窗与检查器浮窗。 */
  zOrder: string[];
}

export const DOCK_EDGE_PX = 24;
export const FLOATING_Z_BASE = 32;

/** 每个页面会话都从「全部停靠」开始。 */
const INITIAL: EditorLayoutState = { floating: {}, dockHint: false, zOrder: [] };

let state: EditorLayoutState = INITIAL;
const listeners = new Set<() => void>();

function setState(next: EditorLayoutState): void {
  state = next;
  for (const l of listeners) l();
}

export const editorLayoutStore = {
  getSnapshot: (): EditorLayoutState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  },

  /** 浮出模块（pointerup 时提交最终位置，并置顶）。 */
  setFloating(key: EditorSectionKey, pos: FloatingPos): void {
    const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
    const h = typeof window === 'undefined' ? 720 : window.innerHeight;
    const clamped = clampFloatingPos(pos.x, pos.y, w, h);
    const id = `section:${key}`;
    const zOrder = state.zOrder[state.zOrder.length - 1] === id
      ? state.zOrder
      : [...state.zOrder.filter((x) => x !== id), id];
    setState({ floating: { ...state.floating, [key]: clamped }, dockHint: false, zOrder });
  },

  /** 收回侧栏（拖到屏幕最左侧，或点浮窗的收回按钮）。 */
  setDocked(key: EditorSectionKey): void {
    const id = `section:${key}`;
    if (!(key in state.floating)) {
      if (state.dockHint) setState({ ...state, dockHint: false });
      return;
    }
    const floating = { ...state.floating };
    delete floating[key];
    setState({
      floating,
      dockHint: false,
      zOrder: state.zOrder.filter((x) => x !== id),
    });
  },

  /** 将指定浮窗置顶（已在最上层时忽略，避免多余重渲染）。 */
  bringToFront(id: string): void {
    if (state.zOrder[state.zOrder.length - 1] === id) return;
    setState({
      ...state,
      zOrder: [...state.zOrder.filter((x) => x !== id), id],
    });
  },

  /** 获取浮窗当前的 z-index（处于 32..46 区间，不遮挡 z-50 的全局模态框）。 */
  getZIndex(id: string, base = FLOATING_Z_BASE): number {
    const idx = state.zOrder.indexOf(id);
    return idx >= 0 ? base + idx : base;
  },

  /** 拖拽过程中的热区提示；相同值不发通知。 */
  setDockHint(on: boolean): void {
    if (state.dockHint === on) return;
    setState({ ...state, dockHint: on });
  },

  isFloating(key: EditorSectionKey): boolean {
    return key in state.floating;
  },

  getPos(key: EditorSectionKey): FloatingPos | undefined {
    return state.floating[key];
  },
};

/** 订阅组件：只有浮窗容器与侧栏占位符使用。 */
export function useEditorLayout(): EditorLayoutState {
  return useSyncExternalStore(editorLayoutStore.subscribe, editorLayoutStore.getSnapshot);
}
