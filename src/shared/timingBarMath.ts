/**
 * Shared TimingBar constants and normalized coordinate math (ES5-compatible).
 */

export var TIMING_RANGE_MS = 168;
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

/** 将 ms 偏移映射到归一化横向位置（0..1，已含两端内缩）。 */
export function timingMsToX(ms: number, rangeMs?: number): number {
  var r = typeof rangeMs === 'number' ? rangeMs : TIMING_RANGE_MS;
  var clamped = ms < -r ? -r : ms > r ? r : ms;
  var t = (clamped + r) / (r * 2);
  return TIMING_X_INSET + t * (1 - 2 * TIMING_X_INSET);
}

/** 按当前判定档位窗口（ms）生成镜像对称的彩虹条渐变断点。 */
export function buildTimingBandStops(
  sPerfectMs: number,
  perfectMs: number,
  goodMs: number,
  rangeMs?: number,
): Array<[number, string]> {
  var r = typeof rangeMs === 'number' ? rangeMs : TIMING_RANGE_MS;
  var sp = Math.max(0, Math.min(r, sPerfectMs));
  var pf = Math.max(sp, Math.min(r, perfectMs));
  var gd = Math.max(pf, Math.min(r, goodMs));
  var blend = 6;
  var stops: Array<[number, string]> = [];

  function push(pos: number, color: string): void {
    var p = pos < 0 ? 0 : pos > 1 ? 1 : pos;
    if (stops.length > 0 && p < stops[stops.length - 1][0]) {
      p = stops[stops.length - 1][0];
    }
    stops.push([p, color]);
  }

  function addBoundary(ms: number, outerColor: string, innerColor: string): void {
    var left = timingMsToX(-(ms + blend), r);
    var right = timingMsToX(-(ms - blend), r);
    if (left < right) {
      push(left, outerColor);
      push(right, innerColor);
    } else {
      push(timingMsToX(-ms, r), innerColor);
    }
  }

  function addRightBoundary(ms: number, innerColor: string, outerColor: string): void {
    var left = timingMsToX(ms - blend, r);
    var right = timingMsToX(ms + blend, r);
    if (left < right) {
      push(left, innerColor);
      push(right, outerColor);
    } else {
      push(timingMsToX(ms, r), outerColor);
    }
  }

  push(0, '#ef4444');
  // 左侧：Miss -> Good -> Perfect -> S-Perfect
  if (gd > pf) {
    addBoundary(gd, '#ef4444', '#38bdf8');
    if (pf > sp) {
      addBoundary(pf, '#38bdf8', '#ffd700');
      addBoundary(sp, '#ffd700', '#ff8c00');
    } else {
      addBoundary(sp, '#38bdf8', '#ff8c00');
    }
  } else if (pf > sp) {
    addBoundary(pf, '#ef4444', '#ffd700');
    addBoundary(sp, '#ffd700', '#ff8c00');
  } else {
    addBoundary(sp, '#ef4444', '#ff8c00');
  }

  // 右侧：S-Perfect -> Perfect -> Good -> Miss
  if (gd > pf) {
    if (pf > sp) {
      addRightBoundary(sp, '#ff8c00', '#ffd700');
      addRightBoundary(pf, '#ffd700', '#38bdf8');
    } else {
      addRightBoundary(sp, '#ff8c00', '#38bdf8');
    }
    addRightBoundary(gd, '#38bdf8', '#ef4444');
  } else if (pf > sp) {
    addRightBoundary(sp, '#ff8c00', '#ffd700');
    addRightBoundary(pf, '#ffd700', '#ef4444');
  } else {
    addRightBoundary(sp, '#ff8c00', '#ef4444');
  }

  push(1, '#ef4444');
  return stops;
}

/** marker 的归一化横向位置（0~1，已含两端内缩）。Miss 固定在最右端。 */
export function timingMarkerX(type: string, dt: number, rangeMs?: number): number {
  var r = typeof rangeMs === 'number' ? rangeMs : TIMING_RANGE_MS;
  var clamped = dt < -r ? -r : dt > r ? r : dt;
  var t = type === 'Miss' ? 1 : (clamped + r) / (r * 2);
  return TIMING_X_INSET + t * (1 - 2 * TIMING_X_INSET);
}
