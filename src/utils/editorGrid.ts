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
