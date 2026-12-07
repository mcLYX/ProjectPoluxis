import {
  type Vec3,
  type Rgb,
  lerpRgb,
  rgbaStr,
  normalize3,
  hash01,
} from '../../utils/cover3d';

export const ART_W = 420;
export const ART_H = 560;
/** Upper DPR bound for the cover backing store. The art is only ever displayed
 *  at ~420–600 CSS px; 1.35 keeps it crisp while cutting fill-rate substantially
 *  on high-DPR phones. Low-DPR devices use 1.0 instead of the old 1.4 floor. */
export const COVER_DPR_MAX = 1.35;
export const COVER_FPS = 30;
export const COVER_FRAME_MS = 1000 / COVER_FPS;
export const TAU = Math.PI * 2;
export const WHITE: Rgb = { r: 255, g: 255, b: 255 };

// ==================== 共享轻量 3D 几何构造器 ====================

export interface PrismMesh {
  verts: Vec3[];
  faces: number[][];
}

/** 构造多面体低模岩石 / 焦炭块（+Y 向下）。 */
export function makeFacetedRock(seed: number, sx: number, sy: number, sz: number): PrismMesh {
  const phi = (1 + Math.sqrt(5)) / 2;
  const base: Vec3[] = [
    { x: -1, y: phi, z: 0 }, { x: 1, y: phi, z: 0 }, { x: -1, y: -phi, z: 0 }, { x: 1, y: -phi, z: 0 },
    { x: 0, y: -1, z: phi }, { x: 0, y: 1, z: phi }, { x: 0, y: -1, z: -phi }, { x: 0, y: 1, z: -phi },
    { x: phi, y: 0, z: -1 }, { x: phi, y: 0, z: 1 }, { x: -phi, y: 0, z: -1 }, { x: -phi, y: 0, z: 1 },
  ];
  const verts = base.map((v, i) => {
    const n = normalize3(v);
    const jitter = 0.76 + hash01(seed * 37 + i * 13) * 0.48;
    return { x: n.x * sx * jitter, y: n.y * sy * jitter, z: n.z * sz * jitter };
  });
  const faces: number[][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  return { verts, faces };
}

/** 构造精致多切面 3D 菱形钻石晶体（双锥 + 冠部切面，用于远景闪耀主钻）。 */
export function makeDiamondCrystal(radius: number, topH: number, botH: number, sides = 8): PrismMesh {
  const verts: Vec3[] = [];
  // 0: 上尖顶, 1: 下尖底
  verts.push({ x: 0, y: -topH, z: 0 });
  verts.push({ x: 0, y: botH, z: 0 });
  // 2..2+sides-1: 上冠切面环
  for (let i = 0; i < sides; i++) {
    const a = (i * TAU) / sides;
    verts.push({
      x: Math.cos(a) * radius * 0.64,
      y: -topH * 0.44,
      z: Math.sin(a) * radius * 0.64,
    });
  }
  // 2+sides..2+2*sides-1: 钻石腰棱环（交错半格形成真实菱形切面）
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) * TAU) / sides;
    verts.push({
      x: Math.cos(a) * radius,
      y: 0,
      z: Math.sin(a) * radius,
    });
  }

  const faces: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const iNext = (i + 1) % sides;
    const c0 = 2 + i;
    const c1 = 2 + iNext;
    const g0 = 2 + sides + i;
    const gPrev = 2 + sides + ((i + sides - 1) % sides);
    // 顶部星冠切面
    faces.push([0, c0, c1]);
    // 冠部斜切面
    faces.push([c0, g0, c1]);
    faces.push([c0, gPrev, g0]);
    // 底部亭部切面
    faces.push([1, g0, gPrev]);
  }
  return { verts, faces };
}


// ==================== 共享离屏 Sprite / 静态层缓存工具 ====================

export function makeOffscreenCanvas(w: number, h: number, alpha = true): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  if (!alpha) {
    // 提示浏览器创建不透明 backing store
    c.getContext('2d', { alpha: false });
  }
  return c;
}

/** 预烘焙 64x64 径向辉光贴图，用于替代每帧循环内的 createRadialGradient。 */
export function createRadialGlowSprite(
  innerCol: Rgb,
  innerAlpha: number,
  midCol: Rgb | null,
  midAlpha: number,
  size = 64,
): HTMLCanvasElement {
  const c = makeOffscreenCanvas(size, size, true);
  const gCtx = c.getContext('2d');
  if (!gCtx) return c;
  const r = size * 0.5;
  const grad = gCtx.createRadialGradient(r, r, 0.5, r, r, r);
  grad.addColorStop(0, rgbaStr(innerCol, innerAlpha));
  if (midCol) {
    grad.addColorStop(0.42, rgbaStr(midCol, midAlpha));
  }
  grad.addColorStop(1, rgbaStr(midCol ?? innerCol, 0));
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, size, size);
  return c;
}

/** 预烘焙一条从透明尾端到亮头端的连续渐变光轨，避免每帧 createLinearGradient。 */
export function createStreakSprite(tailCol: Rgb, headCol: Rgb, size = 64, height = 8): HTMLCanvasElement {
  const c = makeOffscreenCanvas(size, height, true);
  const gCtx = c.getContext('2d');
  if (!gCtx) return c;
  const grad = gCtx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, rgbaStr(tailCol, 0));
  grad.addColorStop(0.26, rgbaStr(tailCol, 0.38));
  grad.addColorStop(0.68, rgbaStr(lerpRgb(tailCol, headCol, 0.62), 0.74));
  grad.addColorStop(1, rgbaStr(headCol, 1));
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, size, height);
  return c;
}

/** 沿任意方向拉伸预烘焙光轨；一条光轨一次 drawImage，颜色/透明度全程连续。 */
export function drawStreakSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  tail: { x: number; y: number },
  head: { x: number; y: number },
  width: number,
  alpha: number,
): void {
  if (alpha <= 0.02) return;
  const dx = head.x - tail.x;
  const dy = head.y - tail.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  ctx.save();
  ctx.translate(tail.x, tail.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, 0, -width * 0.5, len, width);
  ctx.restore();
}
