/**
 * Shared color helpers (ES5-compatible for Lite single-file build & full app).
 */

export var FALLBACK_SCHEME = {
  accentColor: '#06b6d4',
  gradientStart: '#050816',
  gradientEnd: '#02040c',
};

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  var h = ('' + hex).replace('#', '');
  if (h.length === 3) {
    h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
  }
  var n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** 六位十六进制 → 0~1 RGB（WebGL uniform / 渐变插值用）。 */
export function hexToRgb01(hex: string): [number, number, number] {
  var c = hexToRgb(hex);
  return [c.r / 255, c.g / 255, c.b / 255];
}

export function withAlpha(hex: string, a: number): string {
  var c = hexToRgb(hex);
  return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + a + ')';
}

export function adjustBrightness(hex: string, factor: number): string {
  var c = hexToRgb(hex);
  function cl(x: number): number {
    x = Math.round(x);
    return x < 0 ? 0 : x > 255 ? 255 : x;
  }
  return 'rgb(' + cl(c.r * factor) + ', ' + cl(c.g * factor) + ', ' + cl(c.b * factor) + ')';
}

/**
 * 白 → 目标色的线性插值（amount = 目标色占比）。
 * 不依赖 CSS color-mix()，老旧 WebView / IE11 也能拿到完全一致的结果。
 */
export function mixWhite(hex: string, amount: number, alpha?: number): string {
  var c = hexToRgb01(hex);
  var a = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  var ch = function (v: number): number {
    return Math.round(255 * (v * a + (1 - a)));
  };
  if (alpha === undefined || alpha >= 1) {
    return 'rgb(' + ch(c[0]) + ', ' + ch(c[1]) + ', ' + ch(c[2]) + ')';
  }
  var clampedA = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return 'rgba(' + ch(c[0]) + ', ' + ch(c[1]) + ', ' + ch(c[2]) + ', ' + clampedA + ')';
}
