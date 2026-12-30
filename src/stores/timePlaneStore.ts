import { useSyncExternalStore } from 'react';

/**
 * 3D 编辑器「时间平面选择模式」的共享状态（模块级单例）。
 *
 * ## 解决什么问题
 * 3D 视图里音符只能放在判定面（z = 0，即当前播放头所在时间）。想往后放一个音符
 * 就必须先把时间轴滚过去，结果先前放在前面的音符全跑出视野，无法参考着排谱。
 * 这个模式允许先把「放置用的平面」推到前方某个未来拍，之后放置都落到那个平面。
 *
 * ## 两个阶段
 * - `beat === null`：**选择阶段**。指针所指的深度平面随指针位置变化（见
 *   `GameCanvas` 的 `updateTimePlanePreview`），视口里半透明显示该平面并给出拍数，
 *   点击抬起即选定。
 * - `beat !== null`：**放置阶段**。放置工具的落点拍到该平面；点击平面右上角的 ×
 *   或在没有选中音符时右键，退回选择阶段。
 *
 * ## 为什么是模块单例
 * 状态由 3D 画布（rAF 每帧计算预览）写入、由编辑器侧栏（勾选框）与浮层（拍数 /
 * × 按钮）读取，中间隔着一层 React 树。沿用 `selectionStore` / `noteAnchorStore`
 * 的范式：订阅者只有勾选框与浮层两个小组件，预览锚点逐帧更新不会重渲染编辑器主体。
 */

export interface TimePlaneState {
  /** 工具栏勾选：启用后放置工具需要先选定一个未来时间平面。 */
  enabled: boolean;
  /**
   * 每次放置一个音符后自动清除已选平面（回到选择阶段），
   * 即旧版「两阶段放置」：每个音符都要先选时间、再选位置。
   */
  resetAfterPlace: boolean;
  /** 已选定的放置平面拍数；`null` = 仍在选择阶段。 */
  beat: number | null;
  /** 当前激活平面（已选或预览）的世界 z 深度：放置时把指针 xy 重映射到此平面。 */
  planeZ: number;
  /** 预览/已选平面的拍数（选择阶段 = 指针所指，放置阶段 = 已选拍）。 */
  previewBeat: number | null;
  /** 当前播放头所在拍（已吸附）：标签据此显示相对拍数 `+2.50`。 */
  refBeat: number;
  /** 拍数标签**右下角**锚点（紧贴 × 左侧，画布 CSS 像素）。 */
  labelX: number | null;
  labelY: number | null;
  /** × 按钮**右下角**锚点（右对齐平面右边缘；平面过时时为屏幕右上角）。 */
  handleX: number | null;
  handleY: number | null;
}

/** 画布每帧回写的预览数据。 */
export interface TimePlanePreview {
  beat: number;
  refBeat: number;
  planeZ: number;
  labelX: number | null;
  labelY: number | null;
  handleX: number | null;
  handleY: number | null;
}

const INITIAL: TimePlaneState = {
  enabled: false,
  resetAfterPlace: false,
  beat: null,
  planeZ: 0,
  previewBeat: null,
  refBeat: 0,
  labelX: null,
  labelY: null,
  handleX: null,
  handleY: null,
};

let state: TimePlaneState = INITIAL;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** 整数像素 / 1e-2 深度 / 1e-6 拍：滤掉逐帧浮点抖动，避免无意义重渲染。 */
function near(a: number | null, b: number | null, eps: number): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= eps;
}

function samePreview(cur: TimePlaneState, p: TimePlanePreview | null): boolean {
  if (!p) return cur.previewBeat === null && cur.labelX === null && cur.handleX === null;
  return (
    cur.previewBeat !== null &&
    near(cur.previewBeat, p.beat, 1e-6) &&
    near(cur.refBeat, p.refBeat, 1e-6) &&
    near(cur.planeZ, p.planeZ, 1e-2) &&
    near(cur.labelX, p.labelX, 0.5) &&
    near(cur.labelY, p.labelY, 0.5) &&
    near(cur.handleX, p.handleX, 0.5) &&
    near(cur.handleY, p.handleY, 0.5)
  );
}

export const timePlaneStore = {
  getSnapshot: (): TimePlaneState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  /** 勾选 / 取消勾选。取消时一并清空已选平面，回到普通放置。 */
  setEnabled(next: boolean): void {
    if (state.enabled === next && next === true) return;
    state = next ? { ...state, enabled: true } : INITIAL;
    emit();
  },

  /** 选定平面（传 null = 退回选择阶段，保留 enabled）。 */
  setBeat(next: number | null): void {
    if (state.beat === next) return;
    state = { ...state, beat: next };
    emit();
  },

  /** 切换「每次放置后重选时间」选项。 */
  setResetAfterPlace(next: boolean): void {
    if (state.resetAfterPlace === next) return;
    state = { ...state, resetAfterPlace: next };
    emit();
  },

  /** 画布逐帧回写预览；传 null = 隐藏（指针离开 / 非放置工具 / 非编辑器）。 */
  setPreview(p: TimePlanePreview | null): void {
    if (samePreview(state, p)) return;
    state = p
      ? {
          ...state,
          previewBeat: p.beat,
          refBeat: p.refBeat,
          planeZ: p.planeZ,
          labelX: p.labelX,
          labelY: p.labelY,
          handleX: p.handleX,
          handleY: p.handleY,
        }
      : { ...state, previewBeat: null, labelX: null, labelY: null, handleX: null, handleY: null };
    emit();
  },

  /** 退出编辑器 / 卸载画布时整体复位。 */
  reset(): void {
    if (state === INITIAL) return;
    state = INITIAL;
    emit();
  },
};

/** 订阅组件：勾选框与浮层各订阅一次，避免把逐帧锚点扩散到编辑器主体。 */
export function useTimePlane(): TimePlaneState {
  return useSyncExternalStore(timePlaneStore.subscribe, timePlaneStore.getSnapshot);
}
