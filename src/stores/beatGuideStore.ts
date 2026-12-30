import { useSyncExternalStore } from 'react';

/**
 * 3D 视图「节拍辅助线」显示开关（模块级单例）。
 *
 * 与时间平面选择模式**完全解耦**：辅助线是常驻的显示选项，勾选后无论是否启用
 * 时间平面模式、处于选择还是放置阶段、用什么工具，都按当前吸附档位画出全部
 * 合法节拍平面线框。
 *
 * 之所以用独立 store 而不是复用 `timePlaneStore`：后者每帧由画布写预览锚点并
 * `emit()`，订阅它会导致编辑器主体被逐帧重渲染；画布侧也只读 `getSnapshot()`，
 * 不订阅。范式与 `selectionStore` / `timePlaneStore` 一致。
 */
export interface BeatGuideState {
  enabled: boolean;
  /** 线条透明度（0~1）。 */
  opacity: number;
  /** 线宽（像素）。 */
  lineWidth: number;
}

const INITIAL: BeatGuideState = { enabled: false, opacity: 0.22, lineWidth: 2 };
let state: BeatGuideState = INITIAL;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const beatGuideStore = {
  getSnapshot: (): BeatGuideState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  setEnabled(next: boolean): void {
    if (state.enabled === next) return;
    state = { ...state, enabled: next };
    emit();
  },
  setOpacity(next: number): void {
    const opacity = clamp(Number.isFinite(next) ? next : INITIAL.opacity, 0, 1);
    if (state.opacity === opacity) return;
    state = { ...state, opacity };
    emit();
  },
  setLineWidth(next: number): void {
    const lineWidth = clamp(Number.isFinite(next) ? next : INITIAL.lineWidth, 1, 8);
    if (state.lineWidth === lineWidth) return;
    state = { ...state, lineWidth };
    emit();
  },
};

/** 订阅组件：只有 3D 视图选项与额外功能面板里的控件使用。 */
export function useBeatGuide(): BeatGuideState {
  return useSyncExternalStore(beatGuideStore.subscribe, beatGuideStore.getSnapshot);
}
