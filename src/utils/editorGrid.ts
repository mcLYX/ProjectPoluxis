import { PLANE_HALF_X, PLANE_HALF_Y } from '../shared/gameplaySpec';

/**
 * 放置网格覆盖的范围与上游「时间平面」使用同一组半宽（PLANE_HALF_X / PLANE_HALF_Y），
 * 这样网格与选中的时间平面矩形完全重合；落点最终仍会被夹回音符合法坐标范围
 * （NOTE_X_RANGE / NOTE_Y_RANGE）。
 */
export const GRID_HALF_X = PLANE_HALF_X;
export const GRID_HALF_Y = PLANE_HALF_Y;

/**
 * 把编辑器坐标吸附到均分网格的最近格点（含边界）。
 * 与两侧边界 `[-half, half]` 对齐：k = 0 落在 -half，k = n 落在 +half。
 */
export function snapToGrid(v: number, half: number, div: number): number {
  const n = Math.max(1, Math.round(div));
  const clamped = Math.max(-half, Math.min(half, v));
  const k = Math.max(0, Math.min(n, Math.round(((clamped + half) / (2 * half)) * n)));
  return Math.round((-half + (2 * half * k) / n) * 10000) / 10000;
}
