/**
 * Shared Canvas 2D drawing primitives for both GameCanvas2D and Lite 08-renderer.
 * Written in ES5-compatible syntax so build-lite.mjs can concatenate it directly.
 */

export interface PrimitivePoint2D {
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

export interface PrimitiveSkin2D {
  innerEnabled?: boolean;
  outerEnabled?: boolean;
  outerWidth?: number;
  outerColor?: string;
  outerAlpha?: number;
}

export interface PipeBuffers2D {
  hw: number[];
  lx: number[];
  ly: number[];
  rx: number[];
  ry: number[];
}

export function drawTap2D(
  ctx: CanvasRenderingContext2D,
  p: PrimitivePoint2D,
  color: string,
  scalePx: number,
  tapSize: number,
  angleRad: number,
  fade: number,
  skin?: PrimitiveSkin2D,
): void {
  var half = (tapSize / 2) * scalePx;
  if (half < 1) return;
  var innerOn = !skin || skin.innerEnabled !== false;
  var outerOn = !!(skin && skin.outerEnabled && (skin.outerAlpha || 0) > 0);
  var w = outerOn ? Math.max(1, (skin!.outerWidth || 0) * scalePx) : 0;
  ctx.save();
  var rotated = angleRad !== 0;
  if (rotated) {
    ctx.translate(p.x, p.y);
    ctx.rotate(angleRad);
  }
  var ox = rotated ? 0 : p.x;
  var oy = rotated ? 0 : p.y;
  if (outerOn) {
    ctx.globalAlpha = (skin!.outerAlpha || 0) * fade;
    ctx.strokeStyle = skin!.outerColor || color;
    ctx.lineWidth = w;
    var s = 2 * (half + w / 2);
    ctx.strokeRect(ox - s / 2, oy - s / 2, s, s);
  }
  ctx.globalAlpha = 0.18 * fade;
  ctx.fillStyle = color;
  var f = half * 0.94;
  ctx.fillRect(ox - f, oy - f, f * 2, f * 2);
  if (innerOn) {
    ctx.globalAlpha = (skin ? 0.85 : 1) * fade;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(ox - half, oy - half, half * 2, half * 2);
  }
  ctx.restore();
}

export function drawTouch2D(
  ctx: CanvasRenderingContext2D,
  p: PrimitivePoint2D,
  color: string,
  scalePx: number,
  touchSize: number,
  fade: number,
  skin?: PrimitiveSkin2D,
): void {
  var r = (touchSize / 2) * scalePx;
  if (r < 1) return;
  var innerOn = !skin || skin.innerEnabled !== false;
  var outerOn = !!(skin && skin.outerEnabled && (skin.outerAlpha || 0) > 0);
  var w = outerOn ? Math.max(1, (skin!.outerWidth || 0) * scalePx) : 0;
  ctx.save();
  ctx.translate(p.x, p.y);
  if (outerOn) {
    ctx.globalAlpha = (skin!.outerAlpha || 0) * fade;
    ctx.strokeStyle = skin!.outerColor || color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(0, 0, r + w / 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.22 * fade;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
  ctx.fill();
  if (innerOn) {
    ctx.globalAlpha = (skin ? 0.85 : 1) * fade;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSlideNode2D(
  ctx: CanvasRenderingContext2D,
  p: PrimitivePoint2D,
  color: string,
  scalePx: number,
  slideHalf: number,
  isHead: boolean,
  angleRad: number,
  fade: number,
  skin?: PrimitiveSkin2D,
): void {
  var half = slideHalf * scalePx;
  if (half < 1) return;
  var innerOn = !skin || skin.innerEnabled !== false;
  var outerOn = !!(isHead && skin && skin.outerEnabled && (skin.outerAlpha || 0) > 0);
  var w = outerOn ? Math.max(1, (skin!.outerWidth || 0) * scalePx) : 0;
  ctx.save();
  var rotated = angleRad !== 0;
  if (rotated) {
    ctx.translate(p.x, p.y);
    ctx.rotate(angleRad);
  }
  var ox = rotated ? 0 : p.x;
  var oy = rotated ? 0 : p.y;
  if (outerOn) {
    var e = half + w / 2;
    ctx.globalAlpha = (skin!.outerAlpha || 0) * fade;
    ctx.strokeStyle = skin!.outerColor || color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(ox, oy - e);
    ctx.lineTo(ox + e, oy);
    ctx.lineTo(ox, oy + e);
    ctx.lineTo(ox - e, oy);
    ctx.closePath();
    ctx.stroke();
  }
  var f = half * (skin ? 0.94 : 1);
  ctx.globalAlpha = (isHead ? 0.2 : (skin ? 0.26 : 0.2)) * fade;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(ox, oy - f);
  ctx.lineTo(ox + f, oy);
  ctx.lineTo(ox, oy + f);
  ctx.lineTo(ox - f, oy);
  ctx.closePath();
  ctx.fill();
  if (innerOn) {
    ctx.globalAlpha = (skin ? 0.85 : 1) * fade;
    ctx.strokeStyle = color;
    ctx.lineWidth = isHead ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(ox, oy - half);
    ctx.lineTo(ox + half, oy);
    ctx.lineTo(ox, oy + half);
    ctx.lineTo(ox - half, oy);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPipeCap2D(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number } | null | undefined,
  color: string,
  alpha: number,
  halfPx: number,
): void {
  if (!p) return;
  var half = Math.max(1.5, halfPx);
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha * 0.35);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - half);
  ctx.lineTo(p.x + half, p.y);
  ctx.lineTo(p.x, p.y + half);
  ctx.lineTo(p.x - half, p.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawPipeCurve2D(
  ctx: CanvasRenderingContext2D,
  samples: PrimitivePoint2D[],
  color: string,
  brightness: number,
  baseHW: number,
  buf: PipeBuffers2D,
): void {
  if (!samples || samples.length < 2) return;
  var bright = brightness || 1.0;
  var cr = parseInt(color.substr(1, 2), 16);
  var cg = parseInt(color.substr(3, 2), 16);
  var cb = parseInt(color.substr(5, 2), 16);
  var n = samples.length;
  var hwArr = buf.hw;
  var lxArr = buf.lx;
  var lyArr = buf.ly;
  var rxArr = buf.rx;
  var ryArr = buf.ry;
  hwArr.length = n;
  lxArr.length = n;
  lyArr.length = n;
  rxArr.length = n;
  ryArr.length = n;
  var i: number;
  for (i = 0; i < n; i++) {
    hwArr[i] = Math.max(1.5, baseHW * samples[i].scale);
  }
  for (i = 0; i < n; i++) {
    var pa = samples[Math.max(0, i - 1)];
    var pb = samples[Math.min(n - 1, i + 1)];
    var tx = pb.x - pa.x;
    var ty = pb.y - pa.y;
    var tl = Math.sqrt(tx * tx + ty * ty) || 1;
    var nx = -ty / tl;
    var ny = tx / tl;
    var hw = hwArr[i];
    lxArr[i] = samples[i].x + nx * hw;
    lyArr[i] = samples[i].y + ny * hw;
    rxArr[i] = samples[i].x - nx * hw;
    ryArr[i] = samples[i].y - ny * hw;
  }
  ctx.save();
  /* Keep one gradient style even when the projected ends nearly coincide.
   * The old solid-color fallback switched discontinuously at the 0.5px
   * threshold, which flashed the whole pipe while a slide crossed the judge
   * plane or changed speed. A tiny non-zero gradient vector keeps Canvas happy
   * without changing the material between frames. */
  var gradX0 = samples[0].x;
  var gradY0 = samples[0].y;
  var gradX1 = samples[n - 1].x;
  var gradY1 = samples[n - 1].y;
  if (Math.abs(gradX1 - gradX0) < 0.5 && Math.abs(gradY1 - gradY0) < 0.5) {
    gradY1 = gradY0 + 0.01;
  }
  var stopCount = Math.min(4, n - 1);
  var grad = ctx.createLinearGradient(gradX0, gradY0, gradX1, gradY1);
  for (var s = 0; s <= stopCount; s++) {
    var k = Math.round((s / stopCount) * (n - 1));
    var sa = Math.min(1, samples[k].alpha * 0.6 * bright);
    grad.addColorStop(s / stopCount, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + sa + ')');
  }
  var pipeStyle: string | CanvasGradient = grad;
  ctx.fillStyle = pipeStyle;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(lxArr[0], lyArr[0]);
  for (i = 1; i < n; i++) ctx.lineTo(lxArr[i], lyArr[i]);
  for (i = n - 1; i >= 0; i--) ctx.lineTo(rxArr[i], ryArr[i]);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = pipeStyle;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (i = 0; i < n; i++) {
    if (i === 0) ctx.moveTo(lxArr[i], lyArr[i]);
    else ctx.lineTo(lxArr[i], lyArr[i]);
  }
  for (i = 0; i < n; i++) {
    if (i === 0) ctx.moveTo(rxArr[i], ryArr[i]);
    else ctx.lineTo(rxArr[i], ryArr[i]);
  }
  ctx.stroke();
  ctx.restore();
}
