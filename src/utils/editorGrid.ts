export function snapToGrid(v: number, half: number, div: number): number {
  const n = Math.max(1, Math.round(div));
  const clamped = Math.max(-half, Math.min(half, v));
  const k = Math.max(0, Math.min(n, Math.round(((clamped + half) / (2 * half)) * n)));
  return Math.round((-half + (2 * half * k) / n) * 10000) / 10000;
}
