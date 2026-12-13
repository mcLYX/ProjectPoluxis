/**
 * 帧率无关输入时间戳与指针轨迹缓冲（3D / 2D / Lite 共用）。
 *
 * 目标：
 * 1. `eventToChartTime`: 使用浏览器硬件事件 `event.timeStamp` 回推事件发生的真实谱面时间，
 *    避免主线程卡顿或 rAF 帧间隔造成点击判定滞后。
 * 2. `PointerTimeline`: 在两次渲染帧之间保留每根指针的 `(x, y, down, active, timeSec)` 轨迹，
 *    支持线段-判定盒相交检测，使卡顿期间快速划过 Touch 判定盒的手指仍能准确命中。
 *
 * 本文件由 scripts/build-lite.mjs 内联到 Lite 共享作用域（保持 ES5 语法，零外部依赖）。
 */

export interface PointerSample {
  x: number;
  y: number;
  down: boolean;
  active: boolean;
  timeSec: number;
}

export interface PointerTimeline {
  tracks: { [pid: string]: PointerSample[] };
}

export function createPointerTimeline(): PointerTimeline {
  return { tracks: {} };
}

export function clearPointerTimeline(tl: PointerTimeline): void {
  for (var k in tl.tracks) {
    if (Object.prototype.hasOwnProperty.call(tl.tracks, k)) {
      delete tl.tracks[k];
    }
  }
}

/**
 * 将事件发生时的硬件时间戳映射为谱面时间（秒）。
 * 仅在 `0 <= nowPerfMs - eventTimeStamp <= 1000` 时采用回推，防止部分老旧浏览器
 * 使用 epoch 时间戳而非 monotonic timeStamp 导致偏差。
 */
export function eventToChartTime(
  eventTimeStamp: number | undefined,
  nowPerfMs: number,
  currentChartTime: number,
  playbackRate?: number,
): number {
  if (typeof eventTimeStamp !== 'number' || !isFinite(eventTimeStamp) || eventTimeStamp <= 0) {
    return currentChartTime;
  }
  var deltaMs = nowPerfMs - eventTimeStamp;
  if (deltaMs < 0 || deltaMs > 1000) return currentChartTime;
  var rate = typeof playbackRate === 'number' && isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  return currentChartTime - (deltaMs / 1000) * rate;
}

export function recordPointerSample(
  tl: PointerTimeline,
  pid: string | number,
  x: number,
  y: number,
  down: boolean,
  active: boolean,
  timeSec: number,
): void {
  var key = String(pid);
  var arr = tl.tracks[key];
  if (!arr) {
    arr = [];
    tl.tracks[key] = arr;
  }
  var t = timeSec;
  if (arr.length > 0) {
    var last = arr[arr.length - 1];
    if (t < last.timeSec) t = last.timeSec;
    if (last.x === x && last.y === y && last.down === down && last.active === active && (t - last.timeSec) < 0.002) {
      last.timeSec = t;
      return;
    }
  }
  arr.push({ x: x, y: y, down: down, active: active, timeSec: t });
  if (arr.length > 36) arr.shift();
}

export function prunePointerTimeline(tl: PointerTimeline, minKeepTimeSec: number): void {
  for (var k in tl.tracks) {
    if (!Object.prototype.hasOwnProperty.call(tl.tracks, k)) continue;
    var arr = tl.tracks[k];
    if (!arr || arr.length === 0) {
      delete tl.tracks[k];
      continue;
    }
    // 保留最近一个早于 minKeepTimeSec 的点，确保跨越窗口边界的线段仍可插值。
    var cut = 0;
    while (cut + 1 < arr.length && arr[cut + 1].timeSec < minKeepTimeSec) {
      cut++;
    }
    if (cut > 0) arr.splice(0, cut);
    if (arr.length === 1 && arr[0].timeSec < minKeepTimeSec && !arr[0].active) {
      delete tl.tracks[k];
    }
  }
}

/**
 * Liang-Barsky 2D 线段与轴对齐正方形盒 `[bx - half, bx + half] x [by - half, by + half]` 求交。
 * 若相交，返回首次进入参数 `tEnter ∈ [0, 1]`；否则返回 `-1`。
 */
export function segmentBoxIntersectT(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bx: number,
  by: number,
  half: number,
): number {
  var dx = x1 - x0;
  var dy = y1 - y0;
  var t0 = 0;
  var t1 = 1;
  var minX = bx - half;
  var maxX = bx + half;
  var minY = by - half;
  var maxY = by + half;

  var p: number;
  var q: number;
  var r: number;

  // Left
  p = -dx; q = x0 - minX;
  if (p === 0) { if (q < 0) return -1; }
  else {
    r = q / p;
    if (p < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
    else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }
  // Right
  p = dx; q = maxX - x0;
  if (p === 0) { if (q < 0) return -1; }
  else {
    r = q / p;
    if (p < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
    else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }
  // Bottom
  p = -dy; q = y0 - minY;
  if (p === 0) { if (q < 0) return -1; }
  else {
    r = q / p;
    if (p < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
    else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }
  // Top
  p = dy; q = maxY - y0;
  if (p === 0) { if (q < 0) return -1; }
  else {
    r = q / p;
    if (p < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
    else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }

  return t0 <= t1 ? t0 : -1;
}

/**
 * 查询 `[winStartSec, winEndSec]` 时间窗内是否有任意活动指针（或其帧间移动轨迹线段）
 * 落入判定盒 `[bx - half, bx + half] x [by - half, by + half]`。
 * 返回最接近窗口中心/最早命中的谱面时间（秒），无命中返回 `null`。
 */
export function findPointerHitTimeInWindow(
  tl: PointerTimeline,
  bx: number,
  by: number,
  half: number,
  winStartSec: number,
  winEndSec: number,
  requireDown?: boolean,
): number | null {
  var needDown = !!requireDown;
  var bestTime: number | null = null;
  for (var k in tl.tracks) {
    if (!Object.prototype.hasOwnProperty.call(tl.tracks, k)) continue;
    var arr = tl.tracks[k];
    if (!arr || arr.length === 0) continue;
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i];
      var validS = s.active && (!needDown || s.down);
      if (validS && s.timeSec >= winStartSec && s.timeSec <= winEndSec) {
        if (Math.abs(s.x - bx) < half && Math.abs(s.y - by) < half) {
          if (bestTime === null || s.timeSec < bestTime) bestTime = s.timeSec;
        }
      }
      if (i > 0) {
        var prev = arr[i - 1];
        var validSeg = prev.active && s.active && (!needDown || (prev.down && s.down));
        if (validSeg && s.timeSec >= winStartSec && prev.timeSec <= winEndSec) {
          var tEnter = segmentBoxIntersectT(prev.x, prev.y, s.x, s.y, bx, by, half);
          if (tEnter >= 0) {
            var hitT = prev.timeSec + (s.timeSec - prev.timeSec) * tEnter;
            if (hitT < winStartSec) hitT = winStartSec;
            if (hitT > winEndSec) hitT = winEndSec;
            if (bestTime === null || hitT < bestTime) bestTime = hitT;
          }
        }
      }
    }
  }
  return bestTime;
}
