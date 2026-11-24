/**
 * Shared TimingBar constants and normalized coordinate math (ES5-compatible).
 */

export var TIMING_RANGE_MS = 240;
export var TIMING_BAR_HEIGHT_PX = 32;
export var TIMING_X_INSET = 0.03;

/**
 * 判定语义色带断点（0~1）：红 >160 / 蓝 80~160 / 黄 40~80 / 橙 S-Perfect <40，居中镜像。
 */
export var TIMING_BAND_STOPS: Array<[number, string]> = [
  [0.0, '#ef4444'], [0.08, '#ef4444'],
  [0.167, '#38bdf8'], [0.26, '#38bdf8'],
  [0.333, '#ffd700'], [0.37, '#ffd700'],
  [0.44, '#ff8c00'], [0.56, '#ff8c00'],
  [0.63, '#ffd700'], [0.667, '#ffd700'],
  [0.74, '#38bdf8'], [0.833, '#38bdf8'],
  [0.92, '#ef4444'], [1.0, '#ef4444'],
];

/** marker 的归一化横向位置（0~1，已含两端内缩）。Miss 固定在最右端。 */
export function timingMarkerX(type: string, dt: number): number {
  var clamped = dt < -TIMING_RANGE_MS ? -TIMING_RANGE_MS : dt > TIMING_RANGE_MS ? TIMING_RANGE_MS : dt;
  var t = type === 'Miss' ? 1 : (clamped + TIMING_RANGE_MS) / (TIMING_RANGE_MS * 2);
  return TIMING_X_INSET + t * (1 - 2 * TIMING_X_INSET);
}
