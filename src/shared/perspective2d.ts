/**
 * Shared 2D perspective projection, depth, and color helpers
 * consumed by both the full GameCanvas2D renderer and the Lite build.
 *
 * NOTE: Uses `var` instead of `const`/`let` because scripts/build-lite.mjs
 * transpiles src/shared/*.ts directly to ES5 via esbuild.
 */

export interface PerspView {
  w: number;
  h: number;
  aspect: number;
  cd: number;
}

export interface PerspPoint2D {
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

export var PERSP_CAMERA_VFOV = 52;
export var PERSP_FIT_HALF = 2.42;
export var PERSP_CAMERA_AXIS_Y = 0;
export var PERSP_TAN_HALF_FOV = Math.tan((PERSP_CAMERA_VFOV * Math.PI) / 180 / 2);
export var PERSP_FADE_ZONE = 12;

export function fitCameraDistance2D(aspect: number): number {
  var dV = PERSP_FIT_HALF / PERSP_TAN_HALF_FOV;
  var dH = PERSP_FIT_HALF / (PERSP_TAN_HALF_FOV * Math.max(aspect, 0.2));
  return Math.max(dV, dH, 4.4);
}

export function projectInto2D(
  out: PerspPoint2D,
  view: PerspView,
  nx: number,
  ny: number,
  nz: number,
  spawnLimit: number,
): boolean {
  if (nz < spawnLimit) return false;
  var depth = view.cd - nz;
  if (depth <= 0.1) return false;
  var ndcX = nx / (PERSP_TAN_HALF_FOV * view.aspect * depth);
  var ndcY = (ny - PERSP_CAMERA_AXIS_Y) / (PERSP_TAN_HALF_FOV * depth);
  out.x = view.w * 0.5 * (1 + ndcX);
  out.y = view.h * 0.5 * (1 - ndcY);
  out.scale = view.cd / depth;
  out.alpha = Math.max(0, Math.min(1, (nz - spawnLimit) / PERSP_FADE_ZONE));
  return true;
}

export function worldAtDepth2D(
  view: PerspView,
  wx: number,
  wy: number,
  nz: number,
): { x: number; y: number } {
  var k = (view.cd - nz) / view.cd;
  return {
    x: wx * k,
    y: PERSP_CAMERA_AXIS_Y + (wy - PERSP_CAMERA_AXIS_Y) * k,
  };
}

export function noteZPos2D(
  judgeZ: number,
  baseSpeed: number,
  noteDist: number,
  curDist: number,
): number {
  return judgeZ - (noteDist - curDist) * baseSpeed;
}

export function parseHexColor(s: string): [number, number, number] | null {
  var t = s.trim();
  var m6 = /^#([0-9a-f]{6})$/i.exec(t);
  if (m6) {
    var n = parseInt(m6[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  var m3 = /^#([0-9a-f]{3})$/i.exec(t);
  if (m3) {
    var h = m3[1];
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  return null;
}

export function lerpHexColor(a: string, b: string, k: number): string {
  var pa = parseHexColor(a);
  var pb = parseHexColor(b);
  if (!pa || !pb) return k < 0.5 ? a : b;
  var r = Math.round(pa[0] + (pb[0] - pa[0]) * k);
  var g = Math.round(pa[1] + (pb[1] - pa[1]) * k);
  var bl = Math.round(pa[2] + (pb[2] - pa[2]) * k);
  return 'rgb(' + r + ',' + g + ',' + bl + ')';
}
