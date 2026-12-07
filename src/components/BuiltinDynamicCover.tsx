import React, { useEffect, useRef } from 'react';
import type { BeatmapItem } from '../types/beatmap';
import {
  Vec3,
  Rgb,
  hexToRgb,
  lerpRgb,
  rgbaStr,
  clamp01,
  smoothstep,
  rotateVec3,
  projectPoint,
  computeFaceNormal,
  normalize3,
  dot3,
  hash01,
  tracePoly,
  drawNeonTube,
} from '../utils/cover3d';

export type BuiltinDynamicCoverId =
  | 'neon-cyberspace'
  | 'nebula-drift'
  | 'cinder-to-crystal'
  | 'tutorial';

const BUILTIN_COVER_IDS = new Set<string>([
  'neon-cyberspace',
  'nebula-drift',
  'cinder-to-crystal',
  'tutorial',
]);

const BUILTIN_SHORT_ID_MAP: Record<string, BuiltinDynamicCoverId> = {
  neon: 'neon-cyberspace',
  nebula: 'nebula-drift',
  cinder: 'cinder-to-crystal',
  tutorial: 'tutorial',
};

export function isBuiltinDynamicCoverId(
  id: string,
): id is BuiltinDynamicCoverId {
  return BUILTIN_COVER_IDS.has(id);
}

/**
 * 解析 Built-in 曲目对应的动态封面 ID（兼容 buildBuiltinAlbum 截断后的短 id 如 neon/nebula/cinder）。
 * Event Showcase（'event-showcase' / 'event'）刻意不纳入，保留默认封面。
 */
export function resolveBuiltinDynamicCoverId(
  item: BeatmapItem,
): BuiltinDynamicCoverId | null {
  if (item.type !== 'song') return null;
  for (const d of item.difficulties) {
    if (d.chartFile?.startsWith('embedded://')) {
      const emb = d.chartFile.slice('embedded://'.length);
      if (isBuiltinDynamicCoverId(emb)) return emb;
    }
  }
  if (isBuiltinDynamicCoverId(item.id)) return item.id;
  if (item.source === 'builtin' && item.id in BUILTIN_SHORT_ID_MAP) {
    return BUILTIN_SHORT_ID_MAP[item.id];
  }
  return null;
}

interface BuiltinDynamicCoverProps {
  trackId: BuiltinDynamicCoverId;
  accent: string;
  isExpanded: boolean;
  inResult?: boolean;
}

const ART_W = 420;
const ART_H = 560;
/** Upper DPR bound for the cover backing store. The art is only ever displayed
 *  at ~420–600 CSS px; 1.35 keeps it crisp while cutting fill-rate substantially
 *  on high-DPR phones. Low-DPR devices use 1.0 instead of the old 1.4 floor. */
const COVER_DPR_MAX = 1.35;
const COVER_FPS = 30;
const COVER_FRAME_MS = 1000 / COVER_FPS;
const TAU = Math.PI * 2;
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

// ==================== 共享轻量 3D 几何构造器 ====================

interface PrismMesh {
  verts: Vec3[];
  faces: number[][];
}

/** 构造多面体低模岩石 / 焦炭块（+Y 向下）。 */
function makeFacetedRock(seed: number, sx: number, sy: number, sz: number): PrismMesh {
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
function makeDiamondCrystal(radius: number, topH: number, botH: number, sides = 8): PrismMesh {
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

// ==================== 场景 1 预计算：Neon Cyberspace（无尽青色赛博城市穿梭） ====================

interface CyberTowerSpec {
  id: number;
  side: -1 | 1;
  innerX: number;
  width: number;
  depth: number;
  height: number;
  outerX: number;
  outerWidth: number;
  outerHeight: number;
  windowRows: number;
  hasSign: boolean;
  signType: 'vertical' | 'banner' | 'ring';
  signY: number;
  signH: number;
  signW: number;
  signTone: number; // 0..3 主青冷色系 (~72%), 4=电光紫, 5=霓虹粉红, 6=暖橙点缀
  innerTone: number;
  flickerSeed: number;
  hasFlicker: boolean;
  hasSpire: boolean;
}

const CITY_SEG_COUNT = 15;
const CITY_SEG_STEP = 2.85;
const CITY_Z_NEAR = -1.8;
const CITY_Z_DEPTH = CITY_SEG_COUNT * CITY_SEG_STEP; // 42.75

function pickNeonTone(roll: number): number {
  // 保持青色冷调主导（~72%），少量点缀电光紫 / 霓虹粉红 / 极少量暖橙
  if (roll < 0.30) return 0; // 主青 accent
  if (roll < 0.48) return 1; // 冰白青
  if (roll < 0.62) return 2; // 蔚蓝青
  if (roll < 0.72) return 3; // 碧青
  if (roll < 0.84) return 4; // 电光紫点缀
  if (roll < 0.94) return 5; // 霓虹粉红点缀
  return 6; // 少量暖霓虹琥珀橙点缀
}

const CYBER_CITY_BLOCKS: CyberTowerSpec[] = (() => {
  const blocks: CyberTowerSpec[] = [];
  for (let i = 0; i < CITY_SEG_COUNT; i++) {
    for (const side of [-1, 1] as const) {
      const seed = i * 31 + (side < 0 ? 7 : 19);
      const innerX = 2.55 + hash01(seed + 1) * 0.82;
      const width = 2.3 + hash01(seed + 2) * 1.4;
      const depth = 1.75 + hash01(seed + 3) * 0.72;
      const height = 5.4 + hash01(seed + 4) * 6.2;
      const outerX = innerX + width * 0.65 + 0.85;
      const outerWidth = 2.8 + hash01(seed + 5) * 1.8;
      const outerHeight = height + 2.4 + hash01(seed + 6) * 4.5;
      const signRoll = hash01(seed + 8);
      const signType: CyberTowerSpec['signType'] =
        signRoll < 0.55 ? 'vertical' : signRoll < 0.85 ? 'banner' : 'ring';
      const signTone = pickNeonTone(hash01(seed + 13));
      const innerTone = pickNeonTone(hash01(seed + 16));
      blocks.push({
        id: i,
        side,
        innerX,
        width,
        depth,
        height,
        outerX,
        outerWidth,
        outerHeight,
        windowRows: 5 + Math.floor(hash01(seed + 7) * 5),
        hasSign: hash01(seed + 9) > 0.20,
        signType,
        signY: -1.4 - hash01(seed + 10) * Math.min(3.8, height - 2.6),
        signH: signType === 'vertical' ? 1.85 + hash01(seed + 11) * 1.4 : 0.78 + hash01(seed + 11) * 0.45,
        signW: signType === 'vertical' ? 0.56 + hash01(seed + 12) * 0.25 : 1.15 + hash01(seed + 12) * 0.55,
        signTone,
        innerTone,
        flickerSeed: hash01(seed + 17) * TAU,
        hasFlicker: hash01(seed + 18) > 0.62,
        hasSpire: hash01(seed + 15) > 0.60,
      });
    }
  }
  return blocks;
})();

interface FarSkylineBackTower {
  x: number;
  w: number;
  h: number;
  spire: number;
  litRows: number;
  accentTone: number;
  phase: number;
}

// 左右均衡且向中央地平线自然压低递减的远景天际线（营造向无穷远处延展的峡谷视距）
const FAR_SKYLINE_BACK: FarSkylineBackTower[] = [
  // 左侧远景群峰（外高内低，向中央消逝点渐矮）
  { x: -12, w: 30, h: 128, spire: 18, litRows: 4, accentTone: 0, phase: 0.4 },
  { x: 16, w: 26, h: 146, spire: 24, litRows: 5, accentTone: 2, phase: 1.1 },
  { x: 44, w: 32, h: 112, spire: 0, litRows: 3, accentTone: 0, phase: 2.0 },
  { x: 74, w: 24, h: 132, spire: 20, litRows: 4, accentTone: 4, phase: 2.8 },
  { x: 100, w: 28, h: 102, spire: 12, litRows: 3, accentTone: 0, phase: 3.5 },
  { x: 128, w: 22, h: 86, spire: 12, litRows: 3, accentTone: 1, phase: 4.1 },
  { x: 150, w: 20, h: 68, spire: 10, litRows: 3, accentTone: 0, phase: 4.9 },
  { x: 170, w: 18, h: 52, spire: 8, litRows: 2, accentTone: 2, phase: 5.5 },
  // 中央极远地平线低矮微缩建筑群（压矮并隐入雾气，营造“无尽延伸”纵深）
  { x: 188, w: 16, h: 42, spire: 10, litRows: 2, accentTone: 0, phase: 0.8 },
  { x: 204, w: 14, h: 36, spire: 12, litRows: 2, accentTone: 1, phase: 2.2 },
  { x: 218, w: 16, h: 44, spire: 8, litRows: 2, accentTone: 5, phase: 1.6 },
  // 右侧远景群峰（内低外高，与左侧均衡呼应）
  { x: 234, w: 18, h: 54, spire: 10, litRows: 2, accentTone: 0, phase: 2.4 },
  { x: 252, w: 20, h: 72, spire: 12, litRows: 3, accentTone: 1, phase: 3.2 },
  { x: 272, w: 24, h: 90, spire: 14, litRows: 3, accentTone: 2, phase: 3.9 },
  { x: 298, w: 28, h: 108, spire: 14, litRows: 3, accentTone: 0, phase: 4.3 },
  { x: 326, w: 26, h: 136, spire: 22, litRows: 4, accentTone: 4, phase: 4.7 },
  { x: 354, w: 30, h: 114, spire: 0, litRows: 3, accentTone: 0, phase: 5.2 },
  { x: 382, w: 26, h: 144, spire: 22, litRows: 5, accentTone: 3, phase: 0.3 },
  { x: 406, w: 28, h: 124, spire: 16, litRows: 4, accentTone: 0, phase: 1.9 },
];

interface FarSkylineMidTower {
  x: number;
  w: number;
  h: number;
  crown: boolean;
  accentTone: number;
}

const FAR_SKYLINE_MID: FarSkylineMidTower[] = [
  { x: -10, w: 34, h: 90, crown: true, accentTone: 0 },
  { x: 26, w: 28, h: 108, crown: false, accentTone: 2 },
  { x: 58, w: 32, h: 82, crown: true, accentTone: 0 },
  { x: 92, w: 28, h: 88, crown: true, accentTone: 4 },
  { x: 124, w: 26, h: 68, crown: false, accentTone: 0 },
  { x: 152, w: 22, h: 50, crown: true, accentTone: 1 },
  { x: 176, w: 18, h: 36, crown: false, accentTone: 0 },
  { x: 224, w: 18, h: 38, crown: true, accentTone: 0 },
  { x: 246, w: 22, h: 52, crown: false, accentTone: 5 },
  { x: 272, w: 26, h: 72, crown: true, accentTone: 0 },
  { x: 300, w: 28, h: 90, crown: true, accentTone: 2 },
  { x: 332, w: 32, h: 84, crown: false, accentTone: 0 },
  { x: 366, w: 28, h: 106, crown: true, accentTone: 4 },
  { x: 396, w: 34, h: 88, crown: true, accentTone: 0 },
];

// ==================== 场景 2 预计算：Nebula Drift（保持广受好评的氢星云场景） ====================

const NEBULA_ROCKS = [
  { mesh: makeFacetedRock(11, 0.34, 0.24, 0.28), pos: { x: -1.65, y: 0.95, z: 5.2 }, rot: { x: 0.4, y: 0.6, z: -0.25 }, bobAmp: 0.085, phase: 0.0 },
  { mesh: makeFacetedRock(23, 0.46, 0.30, 0.36), pos: { x: 1.72, y: -0.45, z: 6.1 }, rot: { x: -0.35, y: 1.1, z: 0.3 }, bobAmp: 0.075, phase: 1.7 },
  { mesh: makeFacetedRock(37, 0.22, 0.16, 0.20), pos: { x: -0.82, y: -1.18, z: 7.4 }, rot: { x: 0.7, y: -0.4, z: 0.2 }, bobAmp: 0.06, phase: 3.1 },
  { mesh: makeFacetedRock(51, 0.28, 0.20, 0.24), pos: { x: 0.95, y: 1.32, z: 4.8 }, rot: { x: 0.25, y: 2.0, z: -0.4 }, bobAmp: 0.09, phase: 4.4 },
  { mesh: makeFacetedRock(67, 0.15, 0.12, 0.14), pos: { x: -0.18, y: 0.72, z: 6.8 }, rot: { x: 0.5, y: 0.2, z: 0.5 }, bobAmp: 0.055, phase: 5.2 },
];

// ==================== 场景 3 预计算：Cinder to Crystal（焦炭火星奔向远方钻石） ====================

const FAR_DIAMOND_MESH = makeDiamondCrystal(1.0, 1.55, 1.18, 8);

interface FlyingCinderSpec {
  mesh: PrismMesh;
  seedPhase: number;
  speedInt: number; // 1 或 2，确保无缝循环
  startX: number;
  startY: number;
  arcHeight: number;
  lateralDrift: number;
  scale: number;
  rotInit: Vec3;
  rotSpeed: Vec3;
  hasSparks: boolean;
}

const CINDER_STREAM: FlyingCinderSpec[] = Array.from({ length: 24 }, (_, i) => {
  const s = i * 43 + 17;
  const rx = 0.22 + hash01(s + 1) * 0.24;
  const ry = 0.16 + hash01(s + 2) * 0.20;
  const rz = 0.20 + hash01(s + 3) * 0.22;
  const spreadLane = hash01(s + 4) - 0.5;
  return {
    mesh: makeFacetedRock(200 + i * 11, rx, ry, rz),
    seedPhase: (i / 24 + hash01(s + 5) * 0.06) % 1,
    speedInt: i % 3 === 0 ? 2 : 1,
    // 从左下前景宽阔地带启程，斜向飞往右上方远景钻石
    startX: -3.2 + spreadLane * 3.8,
    startY: 2.35 + (hash01(s + 6) - 0.35) * 2.4,
    arcHeight: 0.4 + hash01(s + 7) * 1.15,
    lateralDrift: (hash01(s + 8) - 0.5) * 0.9,
    scale: 0.55 + hash01(s + 9) * 0.95,
    rotInit: {
      x: hash01(s + 10) * TAU,
      y: hash01(s + 11) * TAU,
      z: hash01(s + 12) * TAU,
    },
    rotSpeed: {
      x: (hash01(s + 13) > 0.5 ? 1 : -1) * (1 + Math.floor(hash01(s + 14) * 2)),
      y: (hash01(s + 15) > 0.5 ? 1 : -1) * (1 + Math.floor(hash01(s + 16) * 2)),
      z: (hash01(s + 17) > 0.5 ? 1 : -1),
    },
    hasSparks: i % 2 === 0,
  };
});

// ==================== 共享离屏 Sprite / 静态层缓存工具 ====================

function makeOffscreenCanvas(w: number, h: number, alpha = true): HTMLCanvasElement {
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
function createRadialGlowSprite(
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
function createStreakSprite(tailCol: Rgb, headCol: Rgb, size = 64, height = 8): HTMLCanvasElement {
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
function drawStreakSprite(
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

interface NeonSceneCache {
  key: string;
  backdrop: HTMLCanvasElement; // skyGrad + horizonGlow + roadBg (不透明底层)
  lowerMist: HTMLCanvasElement; // mistBand + vanishMist (覆盖在远景天际线之上的地平线雾带，局部高度)
  farSkyBack: HTMLCanvasElement; // 19 栋远层巨塔群 (宽 ART_W + 24)
  farSkyMid: HTMLCanvasElement; // backVeil + 14 栋中远层建筑群 (宽 ART_W + 24)
  haloSprites: HTMLCanvasElement[]; // tonePalette 7 色路面倒影贴图
  roadLineGrads: CanvasGradient[]; // 6 条固定道路导光线渐变
  streakSprites: Record<'main' | 'ice' | 'magenta' | 'amber', HTMLCanvasElement>;
}

interface NebulaSceneCache {
  key: string;
  bg: HTMLCanvasElement; // 深空底色
  stars: HTMLCanvasElement; // 42 颗背景星群
  planet: HTMLCanvasElement; // 行星本体 + 背光晕 + 前后光环
  coreGlow: HTMLCanvasElement; // coreGlow + hAlphaGlow 局部贴图
  cloudLeft: HTMLCanvasElement; // 左侧星云柱
  cloudRight: HTMLCanvasElement; // 右侧星云柱
  flareSprite: HTMLCanvasElement; // 中心十字星芒晕
  thrSprite: HTMLCanvasElement; // 探测器尾焰晕
}

interface CinderSceneCache {
  key: string;
  backdrop: HTMLCanvasElement; // skyGrad + forgeHaze + 三层火山岩脊与熔岩脉
  farAura: HTMLCanvasElement; // 远方钻石星辉晕 (390x390)
  emberHaloSprite: HTMLCanvasElement; // 焦炭热晕贴图
  sparkleIceSprite: HTMLCanvasElement; // 钻石星芒晕 (冰蓝)
  sparkleVioletSprite: HTMLCanvasElement; // 钻石星芒晕 (棱镜紫)
  sparkleWhiteSprite: HTMLCanvasElement; // 钻石星芒晕 (纯白)
  sparkSprites: Record<'gold' | 'orange' | 'ember', HTMLCanvasElement[]>; // 火星连续渐变光轨（4 档结晶化）
}

// ==================== 场景 1：Neon Cyberspace（无尽青色霓虹赛博城市缓慢穿梭） ====================

function buildNeonSceneCache(
  accent: Rgb,
  dpr: number,
  mainCtx: CanvasRenderingContext2D,
): NeonSceneCache {
  const key = `${accent.r},${accent.g},${accent.b}:${dpr}`;
  const vpX = ART_W * 0.5;
  const vpY = 296;
  const cyanMain = accent;
  const cyanIce = lerpRgb(accent, WHITE, 0.55);
  const cyanDeep: Rgb = { r: 14, g: 165, b: 233 };
  const cyanMint: Rgb = { r: 45, g: 212, b: 191 };
  const neonViolet: Rgb = { r: 168, g: 85, b: 247 };
  const neonMagenta: Rgb = { r: 244, g: 63, b: 142 };
  const neonAmber: Rgb = { r: 251, g: 146, b: 60 };
  const fogColor: Rgb = lerpRgb({ r: 6, g: 24, b: 44 }, accent, 0.24);
  const tonePalette: Rgb[] = [
    cyanMain,
    cyanIce,
    cyanDeep,
    cyanMint,
    neonViolet,
    neonMagenta,
    neonAmber,
  ];

  // 1. 完整不透明静态底层：夜空 + 地平线大气辉光 + 下半高架路面底色
  const backdrop = makeOffscreenCanvas(Math.round(ART_W * dpr), Math.round(ART_H * dpr), false);
  const bCtx = backdrop.getContext('2d', { alpha: false });
  if (bCtx) {
    bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const skyGrad = bCtx.createLinearGradient(0, 0, 0, vpY + 24);
    skyGrad.addColorStop(0, '#020713');
    skyGrad.addColorStop(0.45, '#041226');
    skyGrad.addColorStop(0.82, '#07223d');
    skyGrad.addColorStop(1, rgbaStr(lerpRgb({ r: 8, g: 38, b: 64 }, cyanMain, 0.28), 1));
    bCtx.fillStyle = skyGrad;
    bCtx.fillRect(0, 0, ART_W, vpY + 24);

    const horizonGlow = bCtx.createRadialGradient(vpX, vpY - 8, 12, vpX, vpY - 4, 245);
    horizonGlow.addColorStop(0, rgbaStr(cyanIce, 0.34));
    horizonGlow.addColorStop(0.32, rgbaStr(cyanMain, 0.24));
    horizonGlow.addColorStop(0.7, rgbaStr(cyanDeep, 0.1));
    horizonGlow.addColorStop(1, 'rgba(2,7,19,0)');
    bCtx.fillStyle = horizonGlow;
    bCtx.fillRect(0, 0, ART_W, ART_H);

    const roadBg = bCtx.createLinearGradient(0, vpY - 4, 0, ART_H);
    roadBg.addColorStop(0, rgbaStr(lerpRgb({ r: 7, g: 30, b: 54 }, cyanMain, 0.2), 0));
    roadBg.addColorStop(0.07, '#07223d');
    roadBg.addColorStop(0.30, '#051428');
    roadBg.addColorStop(1, '#020712');
    bCtx.fillStyle = roadBg;
    bCtx.fillRect(0, vpY - 4, ART_W, ART_H - (vpY - 4));
  }

  // 1b. 地平线雾带层（mistBand + vanishMist，必须叠加在 farSkyBack / farSkyMid 之上）
  const MIST_TOP = vpY - 140;
  const MIST_H = 240;
  const lowerMist = makeOffscreenCanvas(Math.round(ART_W * dpr), Math.round(MIST_H * dpr), true);
  const mCtx = lowerMist.getContext('2d');
  if (mCtx) {
    mCtx.setTransform(dpr, 0, 0, dpr, 0, -MIST_TOP * dpr);
    const mistBand = mCtx.createLinearGradient(0, vpY - 96, 0, vpY + 54);
    mistBand.addColorStop(0, rgbaStr(fogColor, 0));
    mistBand.addColorStop(0.42, rgbaStr(fogColor, 0.34));
    mistBand.addColorStop(0.64, rgbaStr(lerpRgb(fogColor, cyanMain, 0.24), 0.72));
    mistBand.addColorStop(0.76, rgbaStr(lerpRgb(fogColor, cyanIce, 0.18), 0.48));
    mistBand.addColorStop(1, rgbaStr(fogColor, 0));
    mCtx.fillStyle = mistBand;
    mCtx.fillRect(0, vpY - 96, ART_W, 150);

    const vanishMist = mCtx.createRadialGradient(vpX, vpY - 4, 6, vpX, vpY - 2, 138);
    vanishMist.addColorStop(0, rgbaStr(lerpRgb(fogColor, cyanIce, 0.48), 0.52));
    vanishMist.addColorStop(0.45, rgbaStr(lerpRgb(fogColor, cyanMain, 0.28), 0.28));
    vanishMist.addColorStop(1, rgbaStr(fogColor, 0));
    mCtx.fillStyle = vanishMist;
    mCtx.fillRect(0, vpY - 140, ART_W, 240);
  }

  // 2. 远景巨塔群离屏层 (外扩 12px 以支持视差平移)
  const SKY_PAD = 12;
  const SKY_W = ART_W + SKY_PAD * 2;
  const skylineBaseY = vpY + 46;
  const farSkyBack = makeOffscreenCanvas(Math.round(SKY_W * dpr), Math.round(skylineBaseY * dpr), true);
  const sbCtx = farSkyBack.getContext('2d');
  if (sbCtx) {
    sbCtx.setTransform(dpr, 0, 0, dpr, SKY_PAD * dpr, 0);
    const farTowerBase: Rgb = { r: 7, g: 24, b: 46 };
    for (const b of FAR_SKYLINE_BACK) {
      const bx = b.x;
      const by = vpY - b.h;
      const bTone = tonePalette[b.accentTone];
      const centerProximity = clamp01(1 - Math.abs(bx + b.w * 0.5 - vpX) / 145);
      const towerCol = lerpRgb(farTowerBase, fogColor, 0.34 + centerProximity * 0.42);
      const detailFade = 1 - centerProximity * 0.48;

      sbCtx.fillStyle = rgbaStr(towerCol, 0.92);
      sbCtx.fillRect(bx, by, b.w, skylineBaseY - by);

      sbCtx.fillStyle = rgbaStr(bTone, 0.26 * detailFade);
      sbCtx.fillRect(bx, by, b.w, 1.2);
      if (b.spire > 0) {
        const sx = bx + b.w * 0.5;
        sbCtx.strokeStyle = rgbaStr(cyanMain, 0.24 * detailFade);
        sbCtx.lineWidth = 1;
        sbCtx.beginPath();
        sbCtx.moveTo(sx, by);
        sbCtx.lineTo(sx, by - b.spire);
        sbCtx.stroke();
      }
      sbCtx.fillStyle = rgbaStr(bTone, 0.18 * detailFade);
      for (let r = 0; r < b.litRows; r++) {
        const ry = by + 9 + r * (b.h / (b.litRows + 1.2));
        sbCtx.fillRect(bx + 3, ry, Math.max(4, b.w - 6), 1.3);
      }
    }
  }

  // 3. 大气雾纱 + 中远层建筑群离屏层
  const farSkyMid = makeOffscreenCanvas(Math.round(SKY_W * dpr), Math.round(skylineBaseY * dpr), true);
  const smCtx = farSkyMid.getContext('2d');
  if (smCtx) {
    smCtx.setTransform(dpr, 0, 0, dpr, SKY_PAD * dpr, 0);
    const backVeil = smCtx.createLinearGradient(0, vpY - 120, 0, vpY + 20);
    backVeil.addColorStop(0, rgbaStr(fogColor, 0));
    backVeil.addColorStop(0.55, rgbaStr(fogColor, 0.36));
    backVeil.addColorStop(1, rgbaStr(lerpRgb(fogColor, cyanMain, 0.18), 0.58));
    smCtx.fillStyle = backVeil;
    smCtx.fillRect(-SKY_PAD, vpY - 120, SKY_W, 140);

    const midTowerBase: Rgb = { r: 7, g: 26, b: 50 };
    for (const b of FAR_SKYLINE_MID) {
      const bx = b.x;
      const by = vpY - b.h + 10;
      const bTone = tonePalette[b.accentTone];
      const centerProximity = clamp01(1 - Math.abs(bx + b.w * 0.5 - vpX) / 140);
      const midCol = lerpRgb(midTowerBase, fogColor, 0.22 + centerProximity * 0.44);
      const detailFade = 1 - centerProximity * 0.42;

      smCtx.fillStyle = rgbaStr(midCol, 0.94);
      smCtx.fillRect(bx, by, b.w, skylineBaseY - by);
      if (b.crown) {
        smCtx.fillStyle = rgbaStr(bTone, 0.32 * detailFade);
        smCtx.fillRect(bx + 2, by + 2, b.w - 4, 1.6);
      }
      smCtx.fillStyle = rgbaStr(cyanDeep, 0.20 * detailFade);
      smCtx.fillRect(bx + 1, by, 1.2, skylineBaseY - by);
    }
  }

  // 4. 7 色路面倒影径向辉光 Sprite
  const haloSprites = tonePalette.map((c) => createRadialGlowSprite(c, 0.28, c, 0.08, 64));

  // 5. 6 条固定道路导光线渐变缓存
  const roadY = 2.4;
  const fov = 262;
  const roadLineGrads = [-2.35, -1.45, -0.52, 0.52, 1.45, 2.35].map((lx) => {
    const a = projectPoint({ x: lx, y: roadY, z: 120 }, vpX, vpY, fov, 0, 0, -1.62);
    const b = projectPoint({ x: lx, y: roadY, z: 0.9 }, vpX, vpY, fov, 0, 0, -1.62);
    const isCenter = Math.abs(lx) < 0.7;
    const lg = mainCtx.createLinearGradient(a.x, a.y, b.x, b.y);
    lg.addColorStop(0, rgbaStr(cyanMain, 0));
    lg.addColorStop(0.18, rgbaStr(cyanMain, isCenter ? 0.34 : 0.18));
    lg.addColorStop(0.6, rgbaStr(cyanMain, isCenter ? 0.45 : 0.24));
    lg.addColorStop(1, rgbaStr(cyanIce, isCenter ? 0.28 : 0.12));
    return lg;
  });

  const streakSprites = {
    main: createStreakSprite(cyanMain, lerpRgb(cyanMain, WHITE, 0.45)),
    ice: createStreakSprite(cyanIce, lerpRgb(cyanIce, WHITE, 0.45)),
    magenta: createStreakSprite(neonMagenta, lerpRgb(neonMagenta, WHITE, 0.45)),
    amber: createStreakSprite(neonAmber, lerpRgb(neonAmber, WHITE, 0.45)),
  };

  return { key, backdrop, lowerMist, farSkyBack, farSkyMid, haloSprites, roadLineGrads, streakSprites };
}

function renderNeonCyberspaceScene(
  ctx: CanvasRenderingContext2D,
  accent: Rgb,
  tLoop: number,
  speed: number,
  cache: NeonSceneCache,
) {
  const theta = tLoop * TAU;

  // 青色/冷色为主调（~72%），少量点缀电光紫、霓虹粉红与极克制暖橙，还原真实多彩霓虹又不破冷色氛围
  const cyanMain = accent;
  const cyanIce = lerpRgb(accent, WHITE, 0.55);
  const cyanDeep: Rgb = { r: 14, g: 165, b: 233 };
  const cyanMint: Rgb = { r: 45, g: 212, b: 191 };
  const neonViolet: Rgb = { r: 168, g: 85, b: 247 };
  const neonMagenta: Rgb = { r: 244, g: 63, b: 142 };
  const neonAmber: Rgb = { r: 251, g: 146, b: 60 };
  const fogColor: Rgb = lerpRgb({ r: 6, g: 24, b: 44 }, accent, 0.24);
  const tonePalette: Rgb[] = [
    cyanMain,
    cyanIce,
    cyanDeep,
    cyanMint,
    neonViolet,
    neonMagenta,
    neonAmber,
  ];

  // 真实霓虹灯管的轻微明暗呼吸与偶发电流闪动（静态时稳定为 1，展开后柔和起伏）
  const neonFlicker = (seed: number, activeFlicker: boolean) => {
    const gentle = 1 - 0.09 * speed * (0.5 + 0.5 * Math.sin(theta * 4 + seed));
    if (!activeFlicker || speed <= 0.01) return gentle;
    const pulseA = Math.sin(theta * 5 + seed * 1.7);
    const pulseB = Math.sin(theta * 17 + seed * 3.1);
    const dip = pulseA > 0.84 ? (0.5 + 0.5 * pulseB) * 0.34 * speed : 0;
    return Math.max(0.55, gentle - dip);
  };

  // 远景宽幅空中穿梭机位（始终流畅前移，配合柔和空中悬浮摆动）
  const vpX = ART_W * 0.5;
  const vpY = 296;
  const fov = 262;
  const camX = Math.sin(theta) * 0.28;
  const camY = -1.62 + Math.cos(theta * 2) * 0.09;
  const p3 = (v: Vec3) => projectPoint(v, vpX, vpY, fov, 0, camX, camY);

  // 1. 静态底层（夜空 + 地平线辉光 + 高架路面 + 雾带），一次 blit
  ctx.drawImage(cache.backdrop, 0, 0, ART_W, ART_H);

  // 远方城市穹顶青色探照光束（打破夜空留白，营造巨型都市感）
  for (let i = 0; i < 4; i++) {
    const baseX = 68 + i * 95;
    const sway = Math.sin(theta + i * 1.65) * 30;
    const beamGrad = ctx.createLinearGradient(baseX, vpY, baseX + sway, 18);
    beamGrad.addColorStop(0, rgbaStr(cyanMain, 0.14));
    beamGrad.addColorStop(0.55, rgbaStr(cyanDeep, 0.05));
    beamGrad.addColorStop(1, rgbaStr(cyanMain, 0));
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(baseX - 9, vpY);
    ctx.lineTo(baseX + 9, vpY);
    ctx.lineTo(baseX + sway + 34, 0);
    ctx.lineTo(baseX + sway - 34, 0);
    ctx.closePath();
    ctx.fill();
  }

  // 2. 远景连绵摩天大楼天际线（离屏烘焙图层 + 轻量视差平移）
  const parX = -camX * 12;
  const skylineBaseY = vpY + 46;
  const SKY_PAD = 12;
  ctx.drawImage(cache.farSkyBack, -SKY_PAD + parX * 0.42, 0, ART_W + SKY_PAD * 2, skylineBaseY);

  // 远景塔顶闪烁航空信标（按色系轻量化批绘）
  const parBackX = parX * 0.42;
  for (const b of FAR_SKYLINE_BACK) {
    if (b.spire <= 0) continue;
    const bx = b.x + parBackX;
    const by = vpY - b.h;
    const centerProximity = clamp01(1 - Math.abs(bx + b.w * 0.5 - vpX) / 145);
    const detailFade = 1 - centerProximity * 0.48;
    const sx = bx + b.w * 0.5;
    const beaconAlpha = (0.48 + 0.42 * (0.5 + 0.5 * Math.sin(theta * 4 + b.phase))) * (0.65 + 0.35 * detailFade);
    ctx.fillStyle = rgbaStr(b.accentTone >= 4 ? tonePalette[b.accentTone] : cyanIce, beaconAlpha);
    ctx.beginPath();
    ctx.arc(sx, by - b.spire, 1.3, 0, TAU);
    ctx.fill();
  }

  // 远层与中远层之间的青色大气雾纱 + 中远层建筑群（整层视差 blit）
  ctx.drawImage(cache.farSkyMid, -SKY_PAD + parX * 0.78, 0, ART_W + SKY_PAD * 2, skylineBaseY);

  // 地平线雾带与消逝点柔光（叠加在远景天际线之上，还原远处雾效）
  ctx.drawImage(cache.lowerMist, 0, vpY - 140, ART_W, 240);

  // 3. 高速公路透视青色导光线（使用缓存渐变）
  const roadY = 2.4;
  const roadLineXs = [-2.35, -1.45, -0.52, 0.52, 1.45, 2.35];
  for (let i = 0; i < roadLineXs.length; i++) {
    const lx = roadLineXs[i];
    const a = p3({ x: lx, y: roadY, z: 120 });
    const b = p3({ x: lx, y: roadY, z: 0.9 });
    ctx.strokeStyle = cache.roadLineGrads[i];
    ctx.lineWidth = Math.abs(lx) < 0.7 ? 1.5 : 1.0;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // 沿高架路面不断迎面掠过的横向光栅线（覆盖远至 z=48，无缝汇入地平线）
  const scrollDist = tLoop * CITY_Z_DEPTH;
  const roadStep = 2.85;
  const roadOffset = scrollDist % roadStep;
  for (let i = 0; i < 19; i++) {
    const z = 0.8 + i * roadStep - roadOffset;
    if (z <= 0.65 || z > 48) continue;
    const pL = p3({ x: -2.4, y: roadY, z });
    const pR = p3({ x: 2.4, y: roadY, z });
    const fade = smoothstep(48, 12, z) * smoothstep(0.65, 1.6, z);
    ctx.strokeStyle = rgbaStr(cyanMain, 0.26 * fade);
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(pL.x, pL.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.stroke();
  }

  // 穿梭中的悬浮车流光轨（青色为主，偶有少量粉紫/暖光尾灯点缀，速度越快尾迹越舒展）
  const streakBoost = 0.65 + speed * 1.15;
  for (let k = 0; k < 12; k++) {
    const lane = k % 4;
    const lx = lane === 0 ? -1.05 : lane === 1 ? -0.24 : lane === 2 ? 0.24 : 1.05;
    const goingAway = lane >= 2;
    const rate = goingAway ? 3 : 4;
    const phase = (hash01(k * 19 + 3) + (goingAway ? tLoop * rate : 1 - ((tLoop * rate) % 1))) % 1;
    const zHead = 1.6 + Math.pow(phase, 1.45) * 44;
    const len = (1.1 + hash01(k * 19 + 4) * 1.6) * streakBoost;
    const zTail = goingAway ? Math.max(0.9, zHead - len) : zHead + len;
    const pH = p3({ x: lx, y: roadY - 0.04, z: zHead });
    const pT = p3({ x: lx, y: roadY - 0.04, z: zTail });
    const fade = smoothstep(45, 14, zHead) * smoothstep(1.0, 2.6, zHead);
    if (fade <= 0.02) continue;
    const sprite =
      k === 2 ? cache.streakSprites.magenta
        : k === 9 ? cache.streakSprites.amber
          : goingAway ? cache.streakSprites.ice
            : cache.streakSprites.main;
    drawStreakSprite(
      ctx,
      sprite,
      pT,
      pH,
      Math.max(1.0, Math.min(2.8, pH.scale * 0.042)),
      fade,
    );
  }
  ctx.lineCap = 'butt';

  // 4. 无尽 3D 霓虹摩天大楼峡谷（按深度从远到近绘制；所有楼宇/灯牌/空中连廊均自然移出屏幕边缘才回收！）
  const activeBlocks = CYBER_CITY_BLOCKS.map((spec) => {
    const rawZ = ((spec.id * CITY_SEG_STEP - scrollDist) % CITY_Z_DEPTH + CITY_Z_DEPTH) % CITY_Z_DEPTH;
    const zNear = CITY_Z_NEAR + rawZ;
    return { spec, zNear };
  }).sort((a, b) => b.zNear - a.zNear);

  const drawCyberBox = (
    xMin: number,
    xMax: number,
    yTop: number,
    yBot: number,
    zNear: number,
    zFar: number,
    side: -1 | 1,
    fogMix: number,
    frontBase: Rgb,
    sideBase: Rgb,
    rimCol: Rgb,
    windowRows: number,
    blockSeed: number,
  ) => {
    if (zFar <= 0.45) return;
    const zn = Math.max(0.35, zNear);
    const v0 = p3({ x: xMin, y: yTop, z: zn });
    const v1 = p3({ x: xMax, y: yTop, z: zn });
    const v2 = p3({ x: xMax, y: yBot, z: zn });
    const v3 = p3({ x: xMin, y: yBot, z: zn });
    const v4 = p3({ x: xMin, y: yTop, z: zFar });
    const v5 = p3({ x: xMax, y: yTop, z: zFar });
    const v6 = p3({ x: xMax, y: yBot, z: zFar });
    const v7 = p3({ x: xMin, y: yBot, z: zFar });

    const sideCol = lerpRgb(sideBase, fogColor, fogMix);
    const frontCol = lerpRgb(frontBase, fogColor, fogMix);

    // 面向街道的内侧墙面
    if (side < 0) {
      tracePoly(ctx, [v1, v5, v6, v2]);
      ctx.fillStyle = rgbaStr(sideCol, 0.96);
      ctx.fill();
    } else {
      tracePoly(ctx, [v4, v0, v3, v7]);
      ctx.fillStyle = rgbaStr(sideCol, 0.96);
      ctx.fill();
    }

    // 内侧立面发光窗格带（按亮/暗两档合批为至多 2 次 stroke，消除逐行 draw call 与 save/restore）
    const visAlpha = 1 - fogMix * 0.78;
    if (visAlpha > 0.12 && zFar - zn > 0.20) {
      const innerXFace = side < 0 ? xMax : xMin;
      const wzNear = zn + 0.08;
      const wzFar = zFar - 0.08;
      ctx.lineWidth = Math.max(0.75, Math.min(2.0, v4.scale * 0.032));

      let hasDim = false;
      ctx.beginPath();
      for (let r = 0; r < windowRows; r++) {
        if (hash01(blockSeed * 17 + r * 7) < 0.24) continue;
        if (hash01(blockSeed * 23 + r * 11) > 0.65) continue;
        const wy = yTop + 0.42 + (r / windowRows) * (yBot - yTop - 0.95);
        const wA = p3({ x: innerXFace, y: wy, z: wzNear });
        const wB = p3({ x: innerXFace, y: wy, z: wzFar });
        ctx.moveTo(wA.x, wA.y);
        ctx.lineTo(wB.x, wB.y);
        hasDim = true;
      }
      if (hasDim) {
        ctx.strokeStyle = rgbaStr(lerpRgb(cyanMain, rimCol, 0.35), 0.30 * visAlpha);
        ctx.stroke();
      }

      let hasBright = false;
      ctx.beginPath();
      for (let r = 0; r < windowRows; r++) {
        if (hash01(blockSeed * 17 + r * 7) < 0.24) continue;
        if (hash01(blockSeed * 23 + r * 11) <= 0.65) continue;
        const wy = yTop + 0.42 + (r / windowRows) * (yBot - yTop - 0.95);
        const wA = p3({ x: innerXFace, y: wy, z: wzNear });
        const wB = p3({ x: innerXFace, y: wy, z: wzFar });
        ctx.moveTo(wA.x, wA.y);
        ctx.lineTo(wB.x, wB.y);
        hasBright = true;
      }
      if (hasBright) {
        ctx.strokeStyle = rgbaStr(cyanIce, 0.56 * visAlpha);
        ctx.stroke();
      }
    }

    // 朝向镜头的正面墙体（仅在未越过镜头平面时绘制）
    if (zNear > 0.42) {
      tracePoly(ctx, [v0, v1, v2, v3]);
      ctx.fillStyle = rgbaStr(frontCol, 0.98);
      ctx.fill();
    }

    // 建筑面向街道的锐利青色主棱边（冷色调稳住整栋楼的建筑基调）
    const edgeA = side < 0 ? v1 : v0;
    const edgeB = side < 0 ? v2 : v3;
    const edgeFarTop = side < 0 ? v5 : v4;
    const edgeCol = lerpRgb(cyanMain, rimCol, 0.28);
    ctx.strokeStyle = rgbaStr(lerpRgb(edgeCol, cyanIce, 0.22), 0.60 * visAlpha);
    ctx.lineWidth = Math.max(0.85, Math.min(2.1, edgeFarTop.scale * 0.032));
    ctx.beginPath();
    if (zNear > 0.42) {
      ctx.moveTo(edgeA.x, edgeA.y);
      ctx.lineTo(edgeB.x, edgeB.y);
    }
    ctx.moveTo(edgeA.x, edgeA.y);
    ctx.lineTo(edgeFarTop.x, edgeFarTop.y);
    ctx.stroke();

    // 楼顶微光横棱
    if (zNear > 0.42) {
      ctx.strokeStyle = rgbaStr(edgeCol, 0.34 * visAlpha);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(v0.x, v0.y);
      ctx.lineTo(v1.x, v1.y);
      ctx.stroke();
    }
  };

  for (const { spec, zNear } of activeBlocks) {
    const zFar = zNear + spec.depth;
    if (zNear > 39.5 || zFar <= 0.45) continue;
    // 只做远处雾气渐入，近处绝不提前淡出或裁切，确保自然滑出屏幕边缘
    const fogMix = smoothstep(9.0, 39.0, Math.max(0.4, zNear));
    const fogVis = 1 - fogMix * 0.86;
    const signCol = tonePalette[spec.signTone];
    const innerCol = tonePalette[spec.innerTone];
    const flicker = neonFlicker(spec.flickerSeed, spec.hasFlicker);

    // 4a. 外排超高层背景塔楼（填满两侧高位天空，强化宏大都市纵深）
    const oxMin = spec.side < 0 ? -(spec.outerX + spec.outerWidth) : spec.outerX;
    const oxMax = spec.side < 0 ? -spec.outerX : spec.outerX + spec.outerWidth;
    drawCyberBox(
      oxMin,
      oxMax,
      roadY - spec.outerHeight,
      roadY + 0.25,
      zNear + 0.55,
      zFar + 1.15,
      spec.side,
      clamp01(fogMix + 0.24),
      { r: 5, g: 14, b: 30 },
      { r: 8, g: 24, b: 48 },
      cyanDeep,
      Math.max(4, spec.windowRows - 1),
      spec.id * 5 + 3,
    );

    // 4b. 内排峡谷主楼
    const ixMin = spec.side < 0 ? -(spec.innerX + spec.width) : spec.innerX;
    const ixMax = spec.side < 0 ? -spec.innerX : spec.innerX + spec.width;
    const yTop = roadY - spec.height;
    drawCyberBox(
      ixMin,
      ixMax,
      yTop,
      roadY + 0.15,
      zNear,
      zFar,
      spec.side,
      fogMix,
      { r: 6, g: 14, b: 28 },
      { r: 10, g: 28, b: 52 },
      signCol,
      spec.windowRows,
      spec.id * 11 + (spec.side < 0 ? 1 : 2),
    );

    // 楼顶细天线与信标（保留至完全移出镜头）
    const spZ = zNear + 0.4;
    if (spec.hasSpire && fogVis > 0.18 && spZ > 0.42) {
      const spX = spec.side < 0 ? -spec.innerX - 0.45 : spec.innerX + 0.45;
      const spB = p3({ x: spX, y: yTop, z: spZ });
      const spT = p3({ x: spX, y: yTop - 1.35, z: spZ });
      ctx.strokeStyle = rgbaStr(cyanMain, 0.45 * fogVis);
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(spB.x, spB.y);
      ctx.lineTo(spT.x, spT.y);
      ctx.stroke();
    }

    // 4c. 建筑悬挑发光霓虹招牌（保留绘制直到 sz <= 0.42，此时招牌早已完整滑出左右屏幕边界！）
    const sz = zNear + 0.28;
    if (spec.hasSign && fogVis > 0.10 && sz > 0.42) {
      const wallX = spec.side < 0 ? -spec.innerX : spec.innerX;
      const outX = spec.side < 0 ? wallX + spec.signW : wallX - spec.signW;
      const xA = Math.min(wallX, outX);
      const xB = Math.max(wallX, outX);
      const yA = spec.signY - spec.signH;
      const yB = spec.signY;

      const sPts = [
        p3({ x: xA, y: yA, z: sz }),
        p3({ x: xB, y: yA, z: sz }),
        p3({ x: xB, y: yB, z: sz }),
        p3({ x: xA, y: yB, z: sz }),
      ];

      // 仅在招牌投影仍落在画幅外扩范围内时绘制（已彻底滑出屏幕外则跳过，节省绘制）
      const minSx = Math.min(sPts[0].x, sPts[1].x);
      const maxSx = Math.max(sPts[0].x, sPts[1].x);
      const minSy = Math.min(sPts[0].y, sPts[3].y);
      const maxSy = Math.max(sPts[0].y, sPts[3].y);
      if (maxSx > -24 && minSx < ART_W + 24 && maxSy > -24 && minSy < ART_H + 24) {
        const signIntensity = fogVis * flicker;

        // 招牌暗色玻璃底板
        tracePoly(ctx, sPts);
        ctx.fillStyle = rgbaStr({ r: 4, g: 14, b: 28 }, 0.84 * fogVis);
        ctx.fill();

        // 霓虹外框灯管（多彩霓虹点缀 + 轻微电流明暗闪烁）
        const tubeW = Math.max(0.85, Math.min(2.4, sPts[0].scale * 0.036));
        drawNeonTube(ctx, sPts, signCol, tubeW, 0.90 * signIntensity, true);

        // 招牌内部极简几何霓虹灯丝
        const innerGlowCol = spec.signTone >= 4 ? cyanIce : innerCol;
        if (spec.signType === 'vertical') {
          const midX = (xA + xB) * 0.5;
          const barCount = 3;
          for (let bIdx = 0; bIdx < barCount; bIdx++) {
            const by = yA + ((bIdx + 0.75) / (barCount + 0.5)) * (yB - yA);
            const half = (xB - xA) * 0.26;
            const barFlicker = bIdx === 1 ? flicker : 0.92 + 0.08 * flicker;
            drawNeonTube(
              ctx,
              [p3({ x: midX - half, y: by, z: sz }), p3({ x: midX + half, y: by, z: sz })],
              bIdx === 1 ? innerGlowCol : signCol,
              tubeW * 0.82,
              0.86 * fogVis * barFlicker,
            );
          }
        } else if (spec.signType === 'banner') {
          const my = (yA + yB) * 0.5;
          drawNeonTube(
            ctx,
            [
              p3({ x: xA + (xB - xA) * 0.16, y: my, z: sz }),
              p3({ x: xB - (xB - xA) * 0.16, y: my, z: sz }),
            ],
            innerGlowCol,
            tubeW * 0.9,
            0.90 * signIntensity,
          );
        } else {
          // 几何菱形霓虹标志
          const mx = (xA + xB) * 0.5;
          const my = (yA + yB) * 0.5;
          const rx = (xB - xA) * 0.28;
          const ry = (yB - yA) * 0.28;
          drawNeonTube(
            ctx,
            [
              p3({ x: mx, y: my - ry, z: sz }),
              p3({ x: mx + rx, y: my, z: sz }),
              p3({ x: mx, y: my + ry, z: sz }),
              p3({ x: mx - rx, y: my, z: sz }),
            ],
            innerGlowCol,
            tubeW * 0.78,
            0.88 * signIntensity,
            true,
          );
        }

        // 招牌下方湿路面对应的霓虹柔光倒影（使用预烘焙 Sprite Stamp 替代每帧 createRadialGradient）
        if (sz > 0.85) {
          const refP = p3({ x: (xA + xB) * 0.5, y: roadY, z: sz });
          const refR = Math.max(8, Math.min(46, refP.scale * 0.45));
          const sprite = cache.haloSprites[spec.signTone];
          if (sprite) {
            const prevAlpha = ctx.globalAlpha;
            ctx.globalAlpha = Math.min(1, 0.85 * signIntensity);
            ctx.drawImage(sprite, refP.x - refR, refP.y + refR * 0.35 - refR, refR * 2, refR * 2);
            ctx.globalAlpha = prevAlpha;
          }
        }
      }
    }
  }

  // 5. 迎面飘过的微细青色赛博空气光尘（按 2 种颜色合批为 2 次 stroke）
  ctx.lineWidth = 1.1;
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = rgbaStr(pass === 0 ? cyanIce : cyanMain, 0.38);
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      if ((i % 3 === 0 ? 0 : 1) !== pass) continue;
      const u = (hash01(i * 17 + 1) + tLoop * 3) % 1;
      const z = 24 - u * 21.5;
      const px = (hash01(i * 17 + 2) - 0.5) * 7.2;
      const py = -3.8 + hash01(i * 17 + 3) * 5.6;
      const pHead = p3({ x: px, y: py, z });
      const pTail = p3({ x: px, y: py, z: z + 0.35 + speed * 1.1 });
      ctx.moveTo(pTail.x, pTail.y);
      ctx.lineTo(pHead.x, pHead.y);
    }
    ctx.stroke();
  }
}

// ==================== 场景 2：Nebula Drift（氢 · 深空氢星云与零重力漂流） ====================

/** 绘制带发光边缘的立体星云云幕（多层柔和星云笔触 + 氢电离脊线）。 */
function drawNebulaCloudBank(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  fillStart: string,
  fillEnd: string,
  rimColor: Rgb,
  rimAlpha: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  if (pts.length < 3) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) * 0.5;
    const my = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.closePath();

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, fillStart);
  grad.addColorStop(1, fillEnd);
  ctx.fillStyle = grad;
  ctx.fill();

  // 电离亮脊（仅描前半段受光轮廓）
  if (rimAlpha > 0.01) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    const ridgeCount = Math.min(pts.length - 2, 5);
    for (let i = 1; i < ridgeCount; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.strokeStyle = rgbaStr(rimColor, rimAlpha * 0.35);
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.strokeStyle = rgbaStr(lerpRgb(rimColor, WHITE, 0.5), rimAlpha);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

function buildNebulaSceneCache(accent: Rgb, dpr: number): NebulaSceneCache {
  const key = `${accent.r},${accent.g},${accent.b}:${dpr}`;
  const skyAccent = accent;
  const iceStar = lerpRgb(accent, WHITE, 0.52);
  const nebulaViolet: Rgb = { r: 139, g: 92, b: 246 };
  const hydrogenRose: Rgb = { r: 232, g: 121, b: 249 };
  const warmGold: Rgb = { r: 251, g: 191, b: 36 };

  // 1. 深空底色
  const bg = makeOffscreenCanvas(Math.round(ART_W * dpr), Math.round(ART_H * dpr), false);
  const bgCtx = bg.getContext('2d', { alpha: false });
  if (bgCtx) {
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = bgCtx.createLinearGradient(0, 0, ART_W * 0.35, ART_H);
    g.addColorStop(0, '#040818');
    g.addColorStop(0.52, '#0a0f2c');
    g.addColorStop(1, '#120a2e');
    bgCtx.fillStyle = g;
    bgCtx.fillRect(0, 0, ART_W, ART_H);
  }

  // 2. 42 颗深空星群（含外扩 12px 视差边距）
  const STAR_PAD = 12;
  const stars = makeOffscreenCanvas(
    Math.round((ART_W + STAR_PAD * 2) * dpr),
    Math.round((ART_H + STAR_PAD * 2) * dpr),
    true,
  );
  const stCtx = stars.getContext('2d');
  if (stCtx) {
    stCtx.setTransform(dpr, 0, 0, dpr, STAR_PAD * dpr, STAR_PAD * dpr);
    for (let i = 0; i < 42; i++) {
      const sx = hash01(i * 11 + 1) * ART_W;
      const sy = hash01(i * 11 + 2) * ART_H * 0.88;
      const size = 0.65 + hash01(i * 11 + 3) * 1.4;
      const col = i % 9 === 0 ? warmGold : i % 3 === 0 ? iceStar : WHITE;
      stCtx.fillStyle = rgbaStr(col, 0.28 + hash01(i * 11 + 4) * 0.55);
      stCtx.beginPath();
      stCtx.arc(sx, sy, size, 0, TAU);
      stCtx.fill();
    }
  }

  // 3. 行星（背光大气晕 + 后半光环 + 暗面球体 + 前半光环）局部 240x240 Sprite
  const PLANET_BOX = 240;
  const planetR = 54;
  const planet = makeOffscreenCanvas(Math.round(PLANET_BOX * dpr), Math.round(PLANET_BOX * dpr), true);
  const pCtx = planet.getContext('2d');
  if (pCtx) {
    pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = PLANET_BOX * 0.5;
    const cy = PLANET_BOX * 0.5;
    const pHalo = pCtx.createRadialGradient(cx - 10, cy + 12, planetR * 0.5, cx, cy, planetR * 2.2);
    pHalo.addColorStop(0, rgbaStr(skyAccent, 0.26));
    pHalo.addColorStop(0.5, rgbaStr(nebulaViolet, 0.12));
    pHalo.addColorStop(1, 'rgba(4,8,24,0)');
    pCtx.fillStyle = pHalo;
    pCtx.fillRect(0, 0, PLANET_BOX, PLANET_BOX);

    pCtx.save();
    pCtx.translate(cx, cy);
    pCtx.rotate(-0.34);
    pCtx.strokeStyle = rgbaStr(iceStar, 0.28);
    pCtx.lineWidth = 1.6;
    pCtx.beginPath();
    pCtx.ellipse(0, 0, planetR * 1.85, planetR * 0.34, 0, Math.PI, TAU);
    pCtx.stroke();
    pCtx.restore();

    const sphereGrad = pCtx.createRadialGradient(
      cx - planetR * 0.55,
      cy + planetR * 0.48,
      4,
      cx,
      cy,
      planetR,
    );
    sphereGrad.addColorStop(0, rgbaStr(lerpRgb(skyAccent, { r: 22, g: 38, b: 78 }, 0.65), 0.96));
    sphereGrad.addColorStop(0.45, '#091027');
    sphereGrad.addColorStop(1, '#040714');
    pCtx.fillStyle = sphereGrad;
    pCtx.beginPath();
    pCtx.arc(cx, cy, planetR, 0, TAU);
    pCtx.fill();

    pCtx.save();
    pCtx.translate(cx, cy);
    pCtx.rotate(-0.34);
    pCtx.strokeStyle = rgbaStr(iceStar, 0.45);
    pCtx.lineWidth = 1.8;
    pCtx.beginPath();
    pCtx.ellipse(0, 0, planetR * 1.85, planetR * 0.34, 0, 0, Math.PI);
    pCtx.stroke();
    pCtx.restore();
  }

  // 4. 核心星云辉光 (coreGlow + hAlphaGlow) 420x420 局部贴图
  const CORE_BOX = 420;
  const coreGlow = makeOffscreenCanvas(Math.round(CORE_BOX * dpr), Math.round(CORE_BOX * dpr), true);
  const cCtx = coreGlow.getContext('2d');
  if (cCtx) {
    cCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = CORE_BOX * 0.5;
    const cy = CORE_BOX * 0.5;
    const cg = cCtx.createRadialGradient(cx, cy, 8, cx, cy, 210);
    cg.addColorStop(0, rgbaStr(iceStar, 0.42));
    cg.addColorStop(0.32, rgbaStr(skyAccent, 0.28));
    cg.addColorStop(0.68, rgbaStr(nebulaViolet, 0.16));
    cg.addColorStop(1, 'rgba(4,8,24,0)');
    cCtx.fillStyle = cg;
    cCtx.fillRect(0, 0, CORE_BOX, CORE_BOX);

    const hg = cCtx.createRadialGradient(cx - 65, cy - 40, 6, cx - 60, cy - 35, 130);
    hg.addColorStop(0, rgbaStr(hydrogenRose, 0.16));
    hg.addColorStop(1, 'rgba(18,10,46,0)');
    cCtx.fillStyle = hg;
    cCtx.fillRect(0, 0, CORE_BOX, CORE_BOX);
  }

  // 5. 左右星云云柱离屏烘焙
  const CLOUD_PAD = 16;
  const cloudLeft = makeOffscreenCanvas(
    Math.round((ART_W + CLOUD_PAD * 2) * dpr),
    Math.round(ART_H * dpr),
    true,
  );
  const clCtx = cloudLeft.getContext('2d');
  if (clCtx) {
    clCtx.setTransform(dpr, 0, 0, dpr, CLOUD_PAD * dpr, 0);
    drawNebulaCloudBank(
      clCtx,
      [
        { x: -24, y: 215 },
        { x: 64, y: 228 },
        { x: 132, y: 266 },
        { x: 162, y: 318 },
        { x: 118, y: 390 },
        { x: -24, y: 420 },
      ],
      rgbaStr(lerpRgb(nebulaViolet, { r: 10, g: 14, b: 36 }, 0.65), 0.76),
      rgbaStr({ r: 6, g: 10, b: 28 }, 0.88),
      skyAccent,
      0.72,
      140,
      240,
      20,
      380,
    );
  }

  const cloudRight = makeOffscreenCanvas(
    Math.round((ART_W + CLOUD_PAD * 2) * dpr),
    Math.round(ART_H * dpr),
    true,
  );
  const crCtx = cloudRight.getContext('2d');
  if (crCtx) {
    crCtx.setTransform(dpr, 0, 0, dpr, CLOUD_PAD * dpr, 0);
    drawNebulaCloudBank(
      crCtx,
      [
        { x: 444, y: 230 },
        { x: 342, y: 256 },
        { x: 274, y: 312 },
        { x: 262, y: 374 },
        { x: 325, y: 448 },
        { x: 444, y: 460 },
      ],
      rgbaStr(lerpRgb(skyAccent, { r: 14, g: 18, b: 48 }, 0.72), 0.72),
      rgbaStr({ r: 8, g: 9, b: 28 }, 0.92),
      iceStar,
      0.66,
      265,
      305,
      410,
      440,
    );
  }

  const flareSprite = createRadialGlowSprite(WHITE, 0.92, skyAccent, 0.55, 68);
  const thrSprite = createRadialGlowSprite(WHITE, 0.95, skyAccent, 0.5, 32);

  return { key, bg, stars, planet, coreGlow, cloudLeft, cloudRight, flareSprite, thrSprite };
}

function renderNebulaDriftScene(
  ctx: CanvasRenderingContext2D,
  accent: Rgb,
  tLoop: number,
  awake: number,
  cache: NebulaSceneCache,
) {
  const theta = tLoop * TAU;
  const eAwake = smoothstep(0, 1, awake);

  const skyAccent = accent; // #38bdf8
  const iceStar = lerpRgb(accent, WHITE, 0.52);
  const warmGold: Rgb = { r: 251, g: 191, b: 36 };

  // 极轻微的零重力漂移视角（静止时归零居中）
  const driftX = Math.sin(theta) * 10 * eAwake;
  const driftY = Math.cos(theta) * 5 * eAwake;
  const breath = 1 + 0.14 * Math.sin(theta * 2) * eAwake;

  // 1. 深空底色（不透明静态层，一次 blit）
  ctx.drawImage(cache.bg, 0, 0, ART_W, ART_H);

  // 2. 远景深空星群（离屏层视差平移）
  const STAR_PAD = 12;
  ctx.drawImage(
    cache.stars,
    -STAR_PAD + driftX * 0.12,
    -STAR_PAD + driftY * 0.12,
    ART_W + STAR_PAD * 2,
    ART_H + STAR_PAD * 2,
  );

  // 3. 远方行星月牙与光环（离屏 Sprite + 动态亮月牙弧）
  const planetX = 248 + driftX * 0.25;
  const planetY = 178 + driftY * 0.25;
  const planetR = 54;
  const PLANET_BOX = 240;
  ctx.drawImage(
    cache.planet,
    planetX - PLANET_BOX * 0.5,
    planetY - PLANET_BOX * 0.5,
    PLANET_BOX,
    PLANET_BOX,
  );
  ctx.strokeStyle = rgbaStr(iceStar, 0.72 * breath);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(planetX, planetY, planetR - 0.6, Math.PI * 0.58, Math.PI * 1.18);
  ctx.stroke();

  // 4. 宏观核心主体：氢星云体积光团与云柱走廊（离屏 Sprite + 呼吸透明度）
  const nebX = 204 + driftX * 0.45;
  const nebY = 278 + driftY * 0.45;
  const CORE_BOX = 420;
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = Math.min(1, breath);
  ctx.drawImage(
    cache.coreGlow,
    nebX - CORE_BOX * 0.5,
    nebY - CORE_BOX * 0.5,
    CORE_BOX,
    CORE_BOX,
  );
  ctx.globalAlpha = prevAlpha;

  const CLOUD_PAD = 16;
  const shiftCloud1 = Math.sin(theta) * 7 * eAwake;
  const shiftCloud2 = -Math.sin(theta) * 8 * eAwake;
  ctx.drawImage(cache.cloudLeft, -CLOUD_PAD + shiftCloud1, 0, ART_W + CLOUD_PAD * 2, ART_H);
  ctx.drawImage(cache.cloudRight, -CLOUD_PAD + shiftCloud2, 0, ART_W + CLOUD_PAD * 2, ART_H);

  // 星云核心最明亮的新生星光十字芒（预烘焙辉光贴图 + 十字线）
  const starCx = nebX + 6;
  const starCy = nebY - 12;
  ctx.drawImage(cache.flareSprite, starCx - 34, starCy - 34, 68, 68);

  ctx.strokeStyle = rgbaStr(WHITE, 0.72 * breath);
  ctx.lineWidth = 1.2;
  const arm = 22 * breath;
  ctx.beginPath();
  ctx.moveTo(starCx - arm, starCy);
  ctx.lineTo(starCx + arm, starCy);
  ctx.moveTo(starCx, starCy - arm * 0.85);
  ctx.lineTo(starCx, starCy + arm * 0.85);
  ctx.stroke();

  // 5. 太阳风曲线流光与孤独的极简 3D 星帆探测器
  const vpX = ART_W * 0.5;
  const vpY = 278;
  const fov = 330;
  const camX = Math.sin(theta) * 0.16 * eAwake;
  const camY = Math.cos(theta) * 0.08 * eAwake;

  const craftBobY = Math.sin(theta * 2) * 4.5 * eAwake;
  const craftX = 212 + driftX * 0.55;
  const craftY = 294 + driftY * 0.55 + craftBobY;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(64 + driftX * 0.25, 412 + driftY * 0.25);
  ctx.bezierCurveTo(
    144 + driftX * 0.35,
    368 + driftY * 0.35,
    176 + driftX * 0.45,
    328 + driftY * 0.45,
    craftX,
    craftY,
  );
  const trailGrad = ctx.createLinearGradient(88, 398, craftX, craftY);
  trailGrad.addColorStop(0, rgbaStr(skyAccent, 0));
  trailGrad.addColorStop(0.55, rgbaStr(skyAccent, 0.34));
  trailGrad.addColorStop(1, rgbaStr(WHITE, 0.84));
  ctx.strokeStyle = trailGrad;
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(craftX, craftY);
  ctx.rotate(-0.62 + Math.sin(theta) * 0.04 * eAwake);
  tracePoly(ctx, [
    { x: 18, y: 0 },
    { x: -11, y: -9 },
    { x: -5, y: 0 },
  ]);
  ctx.fillStyle = rgbaStr(WHITE, 0.94);
  ctx.fill();
  tracePoly(ctx, [
    { x: 18, y: 0 },
    { x: -5, y: 0 },
    { x: -11, y: 9 },
  ]);
  ctx.fillStyle = rgbaStr(skyAccent, 0.85);
  ctx.fill();
  ctx.drawImage(cache.thrSprite, -17, -11, 22, 22);
  ctx.restore();

  // 6. 零重力悬浮 3D 低模岩石
  const lightDir = normalize3({ x: 0.08, y: -0.25, z: 0.96 });
  const sortedRocks = [...NEBULA_ROCKS].sort((a, b) => b.pos.z - a.pos.z);

  for (const rock of sortedRocks) {
    const bob = Math.sin(theta + rock.phase) * rock.bobAmp * eAwake;
    const rx = rock.rot.x + Math.sin(theta + rock.phase) * 0.14 * eAwake;
    const ry = rock.rot.y + Math.cos(theta + rock.phase) * 0.18 * eAwake;
    const rz = rock.rot.z;

    const worldVerts = rock.mesh.verts.map((v) => {
      const rv = rotateVec3(v, rx, ry, rz);
      return {
        x: rv.x + rock.pos.x,
        y: rv.y + rock.pos.y + bob,
        z: rv.z + rock.pos.z,
      };
    });
    const center = { x: rock.pos.x, y: rock.pos.y + bob, z: rock.pos.z };
    const projVerts = worldVerts.map((v) => projectPoint(v, vpX, vpY, fov, 0, camX, camY));
    const toCore = normalize3({ x: -center.x, y: -0.2 - center.y, z: 7.5 - center.z });

    const faces = rock.mesh.faces
      .map((idx) => ({ idx, ...computeFaceNormal(worldVerts, idx, center) }))
      .filter((f) => f.normal.z < 0.08)
      .sort((a, b) => b.avgZ - a.avgZ);

    for (const f of faces) {
      const coreLit = Math.max(0, dot3(f.normal, toCore));
      const topLit = Math.max(0, dot3(f.normal, lightDir));
      const col = lerpRgb(
        { r: 10, g: 15, b: 34 },
        lerpRgb(skyAccent, iceStar, 0.45),
        clamp01(coreLit * 0.65 + topLit * 0.15),
      );
      tracePoly(ctx, f.idx.map((vi) => projVerts[vi]));
      ctx.fillStyle = rgbaStr(col, 0.94);
      ctx.fill();
      ctx.strokeStyle = rgbaStr(iceStar, 0.16 + coreLit * 0.55);
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
  }

  // 7. 太阳风漂流氢光尘
  if (eAwake > 0.01) {
    ctx.save();
    for (let i = 0; i < 20; i++) {
      const seed = hash01(i * 17 + 3);
      const u = (seed + tLoop * (1 + (i % 2))) % 1;
      const bandOffset = (hash01(i * 17 + 4) - 0.5) * 190;
      const x = -20 + u * (ART_W + 40);
      const y = 395 - u * 235 + bandOffset + Math.sin(u * TAU + i) * 14;
      const fade = Math.sin(u * Math.PI) * eAwake;
      const r = 1.0 + hash01(i * 17 + 5) * 1.6;
      const col = i % 5 === 0 ? warmGold : i % 2 === 0 ? iceStar : skyAccent;
      ctx.fillStyle = rgbaStr(col, 0.72 * fade);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ==================== 场景 3：Cinder to Crystal（斜视角远景 · 焦红炭火星奔向远方闪耀钻石） ====================

/** 绘制带发光火山熔岩边缘的远景锯齿山脊层。 */
function drawCragRidge(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  fillTop: string,
  fillBot: string,
  rimCol: Rgb,
  rimAlpha: number,
  yStart: number,
  yEnd: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineTo(ART_W + 20, ART_H + 20);
  ctx.lineTo(-20, ART_H + 20);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, yStart, 0, yEnd);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBot);
  ctx.fillStyle = grad;
  ctx.fill();

  if (rimAlpha > 0.01) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = rgbaStr(rimCol, rimAlpha);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

/** Static mid-ground of Cinder to Crystal: three overlapping crag ridges plus
 *  the lava veins. Baked once per accent; the three near-full-height opaque
 *  ridge fills are otherwise repeated every frame. */
function drawCinderLowerLayers(
  ctx: CanvasRenderingContext2D,
  accent: Rgb,
  p3Tilt: (v: Vec3) => { x: number; y: number; z: number; scale: number },
) {
  const emberAccent = accent;
  const moltenOrange: Rgb = { r: 255, g: 122, b: 42 };
  const diamondIce: Rgb = { r: 186, g: 230, b: 253 };

  drawCragRidge(
    ctx,
    [
      { x: -12, y: 278 },
      { x: 48, y: 256 },
      { x: 105, y: 264 },
      { x: 164, y: 238 },
      { x: 214, y: 242 },
      { x: 246, y: 216 },
      { x: 282, y: 234 },
      { x: 342, y: 205 },
      { x: 432, y: 224 },
    ],
    '#1b0c12',
    '#0d0507',
    lerpRgb(diamondIce, emberAccent, 0.35),
    0.26,
    205,
    360,
  );

  drawCragRidge(
    ctx,
    [
      { x: -14, y: 318 },
      { x: 52, y: 302 },
      { x: 118, y: 326 },
      { x: 174, y: 306 },
      { x: 222, y: 288 },
      { x: 268, y: 272 },
      { x: 328, y: 254 },
      { x: 382, y: 242 },
      { x: 434, y: 258 },
    ],
    '#220a09',
    '#100405',
    emberAccent,
    0.34,
    242,
    430,
  );

  ctx.save();
  for (let i = 0; i < 6; i++) {
    const baseX = -3.4 + i * 1.45;
    const pFar = p3Tilt({ x: baseX * 0.22, y: 2.35, z: 22 });
    const pNear = p3Tilt({ x: baseX * 1.4, y: 3.15, z: 3.4 });
    const lg = ctx.createLinearGradient(pFar.x, pFar.y, pNear.x, pNear.y);
    lg.addColorStop(0, rgbaStr(emberAccent, 0.04));
    lg.addColorStop(0.55, rgbaStr(emberAccent, 0.30));
    lg.addColorStop(1, rgbaStr(moltenOrange, 0.44));
    ctx.strokeStyle = lg;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pFar.x, pFar.y);
    ctx.lineTo(pNear.x, pNear.y);
    ctx.stroke();
  }
  ctx.restore();

  drawCragRidge(
    ctx,
    [
      { x: -16, y: 392 },
      { x: 66, y: 418 },
      { x: 144, y: 404 },
      { x: 215, y: 434 },
      { x: 298, y: 384 },
      { x: 368, y: 348 },
      { x: 434, y: 332 },
    ],
    '#140606',
    '#080304',
    moltenOrange,
    0.28,
    332,
    560,
  );
}

function buildCinderSceneCache(accent: Rgb, dpr: number): CinderSceneCache {
  const key = `${accent.r},${accent.g},${accent.b}:${dpr}`;
  const emberAccent = accent;
  const moltenOrange: Rgb = { r: 255, g: 122, b: 42 };
  const sparkGold: Rgb = { r: 253, g: 224, b: 71 };
  const diamondIce: Rgb = { r: 186, g: 230, b: 253 };
  const diamondCyan: Rgb = { r: 56, g: 189, b: 248 };
  const prismViolet: Rgb = { r: 216, g: 180, b: 254 };

  const vpX = 244;
  const vpY = 186;
  const fov = 285;
  const tiltRoll = -0.15;
  const cosRoll = Math.cos(tiltRoll);
  const sinRoll = Math.sin(tiltRoll);
  const cacheP3Tilt = (v: Vec3) => {
    const rx = v.x * cosRoll - v.y * sinRoll;
    const ry = v.x * sinRoll + v.y * cosRoll;
    return projectPoint({ x: rx, y: ry, z: v.z }, vpX, vpY, fov, 0, 0, 0);
  };

  // 1. 合并完整不透明静态层：暮空 + 熔炉热浪霞光 + 三层火山岩脊与熔岩脉
  const backdrop = makeOffscreenCanvas(Math.round(ART_W * dpr), Math.round(ART_H * dpr), false);
  const bCtx = backdrop.getContext('2d', { alpha: false });
  if (bCtx) {
    bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const skyGrad = bCtx.createLinearGradient(40, 0, ART_W - 20, ART_H);
    skyGrad.addColorStop(0, '#090406');
    skyGrad.addColorStop(0.34, '#18070a');
    skyGrad.addColorStop(0.68, '#300b07');
    skyGrad.addColorStop(1, '#1a0605');
    bCtx.fillStyle = skyGrad;
    bCtx.fillRect(0, 0, ART_W, ART_H);

    const forgeHaze = bCtx.createRadialGradient(84, 470, 18, 120, 445, 290);
    forgeHaze.addColorStop(0, rgbaStr(moltenOrange, 0.36));
    forgeHaze.addColorStop(0.35, rgbaStr(emberAccent, 0.28));
    forgeHaze.addColorStop(0.72, rgbaStr(emberAccent, 0.08));
    forgeHaze.addColorStop(1, 'rgba(18,5,4,0)');
    bCtx.fillStyle = forgeHaze;
    bCtx.fillRect(0, 0, ART_W, ART_H);

    drawCinderLowerLayers(bCtx, accent, cacheP3Tilt);
  }

  // 2. 远方钻石星辉晕 (390x390)
  const AURA_BOX = 390;
  const farAura = makeOffscreenCanvas(Math.round(AURA_BOX * dpr), Math.round(AURA_BOX * dpr), true);
  const aCtx = farAura.getContext('2d');
  if (aCtx) {
    aCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = AURA_BOX * 0.5;
    const g = aCtx.createRadialGradient(r, r, 6, r, r, r);
    g.addColorStop(0, rgbaStr(WHITE, 0.44));
    g.addColorStop(0.22, rgbaStr(diamondIce, 0.28));
    g.addColorStop(0.52, rgbaStr(diamondCyan, 0.11));
    g.addColorStop(1, 'rgba(9,4,6,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(0, 0, AURA_BOX, AURA_BOX);
  }

  // 3. 焦炭热晕 & 星芒辉光贴图
  const emberHaloSprite = createRadialGlowSprite(moltenOrange, 0.46, emberAccent, 0.22, 64);
  const sparkleIceSprite = createRadialGlowSprite(WHITE, 1, diamondIce, 0.55, 64);
  const sparkleVioletSprite = createRadialGlowSprite(WHITE, 1, prismViolet, 0.55, 64);
  const sparkleWhiteSprite = createRadialGlowSprite(WHITE, 1, WHITE, 0.55, 64);

  const makeSparkSprites = (base: Rgb) =>
    Array.from({ length: 4 }, (_, i) => {
      const col = lerpRgb(base, diamondIce, (i / 3) * 0.85);
      return createStreakSprite(col, lerpRgb(col, WHITE, 0.42));
    });
  const sparkSprites = {
    gold: makeSparkSprites(sparkGold),
    orange: makeSparkSprites(moltenOrange),
    ember: makeSparkSprites(emberAccent),
  };

  return {
    key,
    backdrop,
    farAura,
    emberHaloSprite,
    sparkleIceSprite,
    sparkleVioletSprite,
    sparkleWhiteSprite,
    sparkSprites,
  };
}

function renderCinderToCrystalScene(
  ctx: CanvasRenderingContext2D,
  accent: Rgb,
  tLoop: number,
  speed: number,
  cache: CinderSceneCache,
) {
  const theta = tLoop * TAU;

  // 配色围绕曲目强调色（#ff4d2d 炽红焦炭）与远方闪耀冰白钻石形成冷暖远近对比
  const emberAccent = accent; // #ff4d2d
  const sparkGold: Rgb = { r: 253, g: 224, b: 71 };
  const deepCharcoal: Rgb = { r: 22, g: 10, b: 9 };
  const diamondIce: Rgb = { r: 186, g: 230, b: 253 };
  const diamondCyan: Rgb = { r: 56, g: 189, b: 248 };
  const prismViolet: Rgb = { r: 216, g: 180, b: 254 };

  // 斜视角远景透视参数：远方钻石高悬于右上方远景（x=244 落在收起态中央视野内），
  // 焦炭与火星洪流自左下前景斜向冲往远方，营造极强纵深与奔涌速度感！
  const vpX = 244;
  const vpY = 186;
  const fov = 285;
  const tiltRoll = -0.15; // 轻斜地平线增强纵深张力
  const cosRoll = Math.cos(tiltRoll);
  const sinRoll = Math.sin(tiltRoll);

  // 将 3D 世界坐标以微斜机位投影到画布（远方目的地即 (0, 0, Z_DIAMOND) -> (vpX, vpY)）
  const p3Tilt = (v: Vec3) => {
    const rx = v.x * cosRoll - v.y * sinRoll;
    const ry = v.x * sinRoll + v.y * cosRoll;
    return projectPoint({ x: rx, y: ry, z: v.z }, vpX, vpY, fov, 0, 0, 0);
  };

  // 1. 完整静态底层（暮空 + 熔炉霞光 + 三层火山岩脊与熔岩脉），一次 blit
  ctx.drawImage(cache.backdrop, 0, 0, ART_W, ART_H);

  // 远方钻石所在高空的冷冽圣洁星辉晕（局部 390x390 贴图 + 呼吸透明度）
  const diamondPulse = 0.88 + 0.16 * Math.sin(theta * 3);
  const AURA_BOX = 390;
  const prevAuraAlpha = ctx.globalAlpha;
  ctx.globalAlpha = Math.min(1, diamondPulse);
  ctx.drawImage(cache.farAura, vpX - AURA_BOX * 0.5, vpY - AURA_BOX * 0.5, AURA_BOX, AURA_BOX);
  ctx.globalAlpha = prevAuraAlpha;

  // 远空零星微尘星光与高空烟岚
  for (let i = 0; i < 26; i++) {
    const sx = hash01(i * 19 + 1) * ART_W;
    const sy = hash01(i * 19 + 2) * 235;
    const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(theta * 2 + i * 1.9));
    ctx.fillStyle = rgbaStr(i % 3 === 0 ? diamondIce : WHITE, (0.2 + hash01(i * 19 + 3) * 0.4) * tw);
    ctx.beginPath();
    ctx.arc(sx, sy, 0.6 + hash01(i * 19 + 4) * 1.0, 0, TAU);
    ctx.fill();
  }

  // 3. 远方闪耀的 3D 钻石晶体（清晰远景地标，切面流转、星芒璀璨！）
  const dScale = 23.5; // 精致远景比例：显眼而不近大，真正有“远处闪耀钻石”的空间感
  const dYaw = theta * 1;
  const dPitch = 0.22;
  const dBob = Math.sin(theta * 2) * 2.2;
  const dCx = vpX;
  const dCy = vpY + dBob;

  // 远方钻石发出的柔美辐射星光束（棱镜圣光，随旋转轻柔流转）
  ctx.save();
  ctx.translate(dCx, dCy);
  const rayCount = 8;
  for (let i = 0; i < rayCount; i++) {
    const ang = (i * TAU) / rayCount + theta * 0.25;
    const rayLen = (i % 2 === 0 ? 78 : 50) * (0.9 + 0.14 * Math.sin(theta * 3 + i));
    const rg = ctx.createLinearGradient(0, 0, Math.cos(ang) * rayLen, Math.sin(ang) * rayLen);
    rg.addColorStop(0, rgbaStr(WHITE, 0.42));
    rg.addColorStop(0.42, rgbaStr(i % 2 === 0 ? diamondIce : prismViolet, 0.16));
    rg.addColorStop(1, rgbaStr(diamondCyan, 0));
    ctx.strokeStyle = rg;
    ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * rayLen, Math.sin(ang) * rayLen);
    ctx.stroke();
  }
  ctx.restore();

  // 绘制远方 3D 多切面钻石本体
  const dLightTop = normalize3({ x: -0.35, y: -0.82, z: -0.45 });
  const dLightRim = normalize3({ x: 0.72, y: -0.25, z: -0.64 });
  const dLightEmber = normalize3({ x: -0.55, y: 0.78, z: -0.28 });

  const dWorldVerts = FAR_DIAMOND_MESH.verts.map((v) => {
    const r = rotateVec3(v, dPitch, dYaw, 0.08);
    return { x: r.x, y: r.y, z: r.z + 10 };
  });
  const dCenter = { x: 0, y: 0, z: 10 };
  const dProjVerts = dWorldVerts.map((v) => {
    const s = (dScale * 10) / v.z;
    return { x: dCx + v.x * s, y: dCy + v.y * s };
  });

  const dFaces = FAR_DIAMOND_MESH.faces.map((idx) => ({
    idx,
    ...computeFaceNormal(dWorldVerts, idx, dCenter),
  }));

  // 背面半透明内折射切面
  for (const f of dFaces.filter((x) => x.normal.z >= 0).sort((a, b) => b.avgZ - a.avgZ)) {
    tracePoly(ctx, f.idx.map((vi) => dProjVerts[vi]));
    ctx.fillStyle = rgbaStr(diamondCyan, 0.24);
    ctx.fill();
    ctx.strokeStyle = rgbaStr(diamondIce, 0.34);
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // 正面高反光钻石切面（冷白冰青 + 棱镜紫闪 + 底部隐约映出飞来焦炭的暖红反光）
  let brightestVertex = dProjVerts[0];
  let brightestSpec = -1;
  for (const f of dFaces.filter((x) => x.normal.z < 0).sort((a, b) => b.avgZ - a.avgZ)) {
    const ndT = Math.max(0, dot3(f.normal, dLightTop));
    const ndR = Math.max(0, dot3(f.normal, dLightRim));
    const ndE = Math.max(0, dot3(f.normal, dLightEmber));
    const spec = Math.pow(ndT, 3.2);
    let col = lerpRgb({ r: 58, g: 132, b: 196 }, diamondIce, clamp01(0.35 + ndT * 0.65));
    col = lerpRgb(col, WHITE, clamp01(spec * 0.95));
    if (ndR > 0.35) {
      col = lerpRgb(col, prismViolet, (ndR - 0.35) * 0.55);
    }
    if (ndE > 0.4 && f.center.y > 0) {
      // 钻石下亭面微妙映出远方飞来焦炭的橙红火光
      col = lerpRgb(col, emberAccent, (ndE - 0.4) * 0.38);
    }
    tracePoly(ctx, f.idx.map((vi) => dProjVerts[vi]));
    ctx.fillStyle = rgbaStr(col, 0.86 + spec * 0.14);
    ctx.fill();
    ctx.strokeStyle = rgbaStr(WHITE, 0.55 + spec * 0.45);
    ctx.lineWidth = 0.95;
    ctx.stroke();

    if (spec > brightestSpec) {
      brightestSpec = spec;
      brightestVertex = dProjVerts[f.idx[0]];
    }
  }

  // 远方钻石的璀璨十字星芒（使用预烘焙星芒贴图替代每帧 9 次 createRadialGradient）
  const drawStarSparkle = (sx: number, sy: number, size: number, alpha: number, tint: Rgb) => {
    if (alpha <= 0.02) return;
    const sprite =
      tint === diamondIce
        ? cache.sparkleIceSprite
        : tint === prismViolet
          ? cache.sparkleVioletSprite
          : cache.sparkleWhiteSprite;
    const r = size * 0.9;
    const prevA = ctx.globalAlpha;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(sprite, sx - r, sy - r, r * 2, r * 2);
    ctx.globalAlpha = prevA;

    ctx.strokeStyle = rgbaStr(WHITE, alpha * 0.92);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(sx - size, sy);
    ctx.lineTo(sx + size, sy);
    ctx.moveTo(sx, sy - size);
    ctx.lineTo(sx, sy + size);
    ctx.stroke();

    const diag = size * 0.45;
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = rgbaStr(tint, alpha * 0.75);
    ctx.beginPath();
    ctx.moveTo(sx - diag, sy - diag);
    ctx.lineTo(sx + diag, sy + diag);
    ctx.moveTo(sx + diag, sy - diag);
    ctx.lineTo(sx - diag, sy + diag);
    ctx.stroke();
  };

  drawStarSparkle(dProjVerts[0].x, dProjVerts[0].y + 3, 24 * diamondPulse, 0.95, diamondIce);
  drawStarSparkle(
    brightestVertex.x,
    brightestVertex.y,
    14 * (0.7 + 0.5 * Math.abs(Math.sin(theta * 4))),
    0.85,
    WHITE,
  );
  // 环绕远方钻石的几颗闪烁晶星
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6 + theta * 0.5;
    const dist = 34 + (i % 2) * 18;
    const tw = Math.pow(0.5 + 0.5 * Math.sin(theta * 4 + i * 1.7), 2);
    drawStarSparkle(
      dCx + Math.cos(a) * dist,
      dCy + Math.sin(a) * dist * 0.75,
      5 + tw * 8,
      0.3 + tw * 0.65,
      i % 2 === 0 ? diamondIce : prismViolet,
    );
  }

  // 4. 焦红炭块洪流 + 迸发火星：从左下前景斜向不断飞向远方钻石！
  const evalCinderPos = (c: FlyingCinderSpec, u: number): Vec3 => {
    const z = 1.85 + Math.pow(u, 1.58) * 26.0;
    const inv = Math.pow(1 - u, 1.32);
    const arc = Math.sin(u * Math.PI);
    const x = c.startX * inv + Math.sin(u * TAU + c.seedPhase * 12) * 0.22 * (1 - u) + c.lateralDrift * arc;
    const y = c.startY * inv - arc * c.arcHeight;
    return { x, y, z };
  };

  // 计算每块焦炭的实时深度并从远到近排序（严格避免近远遮挡错乱）
  const liveCinders = CINDER_STREAM.map((spec) => {
    const u = (spec.seedPhase + tLoop * spec.speedInt) % 1;
    const pos = evalCinderPos(spec, u);
    return { spec, u, pos };
  }).sort((a, b) => b.pos.z - a.pos.z);

  const cinderLightEmber = normalize3({ x: -0.4, y: 0.72, z: -0.56 });
  const cinderLightCrystal = normalize3({ x: 0.35, y: -0.55, z: 0.75 });

  // 4a. 远中景高密火星流（两段式描边去 LinearGradient 化 + 头部白点单路径合批）
  const sparkStretch = 0.014 + speed * 0.036;
  ctx.lineCap = 'round';
  const sparkHeadPts: number[] = [];
  for (let i = 0; i < 52; i++) {
    const spSeed = hash01(i * 23 + 5);
    const spMult = 2 + (i % 3); // 火星比大炭块飞得更迅疾
    const u = (spSeed + tLoop * spMult) % 1;
    const uPrev = Math.max(0.001, u - sparkStretch * (0.7 + hash01(i * 23 + 6) * 0.7));

    const startX = -3.6 + (hash01(i * 23 + 7) - 0.42) * 5.2;
    const startY = 2.1 + (hash01(i * 23 + 8) - 0.35) * 3.4;
    const arcH = 0.25 + hash01(i * 23 + 9) * 1.45;
    const wobble = (hash01(i * 23 + 10) - 0.5) * 1.1;

    const sampleSpark = (tVal: number): Vec3 => {
      const z = 1.7 + Math.pow(tVal, 1.5) * 26.5;
      const inv = Math.pow(1 - tVal, 1.25);
      return {
        x: startX * inv + Math.sin(tVal * TAU * 1.5 + i) * 0.25 * (1 - tVal) + wobble * Math.sin(tVal * Math.PI),
        y: startY * inv - Math.sin(tVal * Math.PI) * arcH,
        z,
      };
    };

    const pHead = p3Tilt(sampleSpark(u));
    const pTail = p3Tilt(sampleSpark(uPrev));
    const fade = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.84, u);
    if (fade <= 0.02) continue;
    const crystalShift = smoothstep(0.62, 0.96, u);
    const sparkKey = i % 3 === 0 ? 'gold' : i % 2 === 0 ? 'orange' : 'ember';
    const sprite = cache.sparkSprites[sparkKey][Math.min(3, Math.round(crystalShift * 3))];
    drawStreakSprite(
      ctx,
      sprite,
      pTail,
      pHead,
      Math.max(0.9, Math.min(2.6, pHead.scale * 0.022)),
      fade,
    );

    const hr = Math.max(0.75, Math.min(2.0, pHead.scale * 0.015));
    sparkHeadPts.push(pHead.x, pHead.y, hr);
  }
  if (sparkHeadPts.length > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    for (let i = 0; i < sparkHeadPts.length; i += 3) {
      const hx = sparkHeadPts[i];
      const hy = sparkHeadPts[i + 1];
      const hr = sparkHeadPts[i + 2];
      ctx.moveTo(hx + hr, hy);
      ctx.arc(hx, hy, hr, 0, TAU);
    }
    ctx.fill();
  }
  ctx.lineCap = 'butt';

  // 4b. 3D 翻滚飞行的焦红炭块 + 每块炭边迸发的灼热火星
  for (const { spec, u, pos } of liveCinders) {
    const entryFade = smoothstep(0.0, 0.07, u);
    const exitFade = smoothstep(1.0, 0.85, u);
    const alpha = entryFade * exitFade;
    if (alpha <= 0.02) continue;

    // 越飞向远方钻石，炭块炽红核心越趋白热并映出远方冷晶高光
    const distCrystalMix = smoothstep(0.58, 0.95, u);
    const rx = spec.rotInit.x + theta * spec.rotSpeed.x;
    const ry = spec.rotInit.y + theta * spec.rotSpeed.y;
    const rz = spec.rotInit.z + theta * spec.rotSpeed.z;

    // 焦炭背后的火红热晕 + 尾流烟火光
    const pCenter = p3Tilt(pos);
    if (
      pCenter.x < -48 || pCenter.x > ART_W + 48 ||
      pCenter.y < -48 || pCenter.y > ART_H + 48
    ) continue;
    const glowR = Math.max(4, Math.min(34, pCenter.scale * spec.scale * 0.55));
    const prevHaloA = ctx.globalAlpha;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(cache.emberHaloSprite, pCenter.x - glowR, pCenter.y - glowR, glowR * 2, glowR * 2);
    ctx.globalAlpha = prevHaloA;

    // 炭块自身向四周迸发的短促火星颗粒（前景/中景尤其鲜明）
    if (spec.hasSparks && u < 0.72) {
      const burstScale = pCenter.scale * spec.scale * 0.26;
      for (let b = 0; b < 3; b++) {
        const bPhase = (u * 5 + b * 0.33 + spec.seedPhase * 7) % 1;
        const bAng = b * 2.1 + spec.seedPhase * 18;
        const distPx = (0.45 + bPhase * 1.35) * burstScale;
        const sx = pCenter.x + Math.cos(bAng) * distPx - bPhase * (3 + speed * 8);
        const sy = pCenter.y + Math.sin(bAng) * distPx + bPhase * (2 + speed * 5);
        const bAlpha = (1 - bPhase) * alpha * 0.92;
        ctx.fillStyle = rgbaStr(b === 0 ? sparkGold : emberAccent, bAlpha);
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.85, Math.min(2.1, burstScale * 0.085)), 0, TAU);
        ctx.fill();
      }
    }

    // 3D 多面体焦炭块着色：黑红焦炭体 + 炽热裂纹红橙切面 + 朝向远方钻石的微冷反光
    const worldVerts = spec.mesh.verts.map((v) => {
      const rv = rotateVec3(v, rx, ry, rz);
      return {
        x: rv.x * spec.scale + pos.x,
        y: rv.y * spec.scale + pos.y,
        z: rv.z * spec.scale + pos.z,
      };
    });
    const projVerts = worldVerts.map(p3Tilt);

    const faces = spec.mesh.faces
      .map((idx) => ({ idx, ...computeFaceNormal(worldVerts, idx, pos) }))
      .filter((f) => f.normal.z < 0.14)
      .sort((a, b) => b.avgZ - a.avgZ);

    for (const f of faces) {
      const emberLit = Math.max(0, dot3(f.normal, cinderLightEmber));
      const crysLit = Math.max(0, dot3(f.normal, cinderLightCrystal));
      // 焦炭主色：碳黑底 + 炽红/橙金焖烧面
      let col = lerpRgb(deepCharcoal, { r: 78, g: 22, b: 14 }, 0.35 + emberLit * 0.45);
      col = lerpRgb(col, emberAccent, Math.pow(emberLit, 1.3) * 0.85);
      if (emberLit > 0.55) {
        col = lerpRgb(col, sparkGold, (emberLit - 0.55) * 0.9);
      }
      // 飞近远方钻石时逐渐染上冰晶光泽
      col = lerpRgb(col, diamondIce, clamp01(crysLit * 0.32 + distCrystalMix * 0.65));

      tracePoly(ctx, f.idx.map((vi) => projVerts[vi]));
      ctx.fillStyle = rgbaStr(col, 0.96 * alpha);
      ctx.fill();

      // 焦炭块裂隙发红炽热棱线（远景极小碎块跳过描边以降低光栅开销）
      if (u <= 0.72 && pCenter.scale >= 24) {
        const edgeCol = lerpRgb(
          lerpRgb(emberAccent, sparkGold, emberLit * 0.75),
          WHITE,
          distCrystalMix * 0.7,
        );
        ctx.strokeStyle = rgbaStr(edgeCol, (0.42 + emberLit * 0.55) * alpha);
        ctx.lineWidth = Math.max(0.7, Math.min(1.45, pCenter.scale * 0.016));
        ctx.stroke();
      }
    }
  }
}

// ==================== 场景 4：Tutorial（三种音符门 + 顺序引导） ====================

interface TutorialSceneCache {
  key: string;
  backdrop: HTMLCanvasElement;
  glowSprite: HTMLCanvasElement;
}

const TUTORIAL_VP = { x: ART_W * 0.5, y: 252, fov: 260 };
const TUTORIAL_GATES = [
  { type: 'tap', c: { x: -1.95, y: 1.35, z: 3.1 }, r: 1.30 },
  { type: 'touch', c: { x: -0.05, y: 0.05, z: 6.4 }, r: 1.05 },
  { type: 'slide', c: { x: 1.65, y: -0.85, z: 10.4 }, r: 0.86 },
] as const;

function tutorialGatePoints(
  type: 'tap' | 'touch' | 'slide',
  cx: number,
  cy: number,
  r: number,
): Array<{ x: number; y: number }> {
  if (type === 'tap') {
    return [
      { x: cx - r, y: cy - r },
      { x: cx + r, y: cy - r },
      { x: cx + r, y: cy + r },
      { x: cx - r, y: cy + r },
    ];
  }
  if (type === 'slide') {
    return [
      { x: cx, y: cy - r },
      { x: cx + r, y: cy },
      { x: cx, y: cy + r },
      { x: cx - r, y: cy },
    ];
  }
  return Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * TAU;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}

function buildTutorialSceneCache(accent: Rgb, dpr: number): TutorialSceneCache {
  const key = `${accent.r},${accent.g},${accent.b}:${dpr}`;
  const backdrop = makeOffscreenCanvas(Math.round(ART_W * dpr), Math.round(ART_H * dpr), false);
  const bCtx = backdrop.getContext('2d', { alpha: false });
  if (bCtx) {
    bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = bCtx.createLinearGradient(0, 0, ART_W, ART_H);
    bg.addColorStop(0, '#020a14');
    bg.addColorStop(0.48, '#061827');
    bg.addColorStop(1, '#080d1f');
    bCtx.fillStyle = bg;
    bCtx.fillRect(0, 0, ART_W, ART_H);

    const vanish = bCtx.createRadialGradient(
      TUTORIAL_VP.x, TUTORIAL_VP.y, 8,
      TUTORIAL_VP.x, TUTORIAL_VP.y, 330,
    );
    vanish.addColorStop(0, rgbaStr(accent, 0.24));
    vanish.addColorStop(0.42, rgbaStr(accent, 0.08));
    vanish.addColorStop(1, 'rgba(2,10,20,0)');
    bCtx.fillStyle = vanish;
    bCtx.fillRect(0, 0, ART_W, ART_H);

    const fog = bCtx.createLinearGradient(0, ART_H * 0.38, 0, ART_H);
    fog.addColorStop(0, 'rgba(2,10,20,0)');
    fog.addColorStop(0.52, rgbaStr(lerpRgb({ r: 3, g: 16, b: 28 }, accent, 0.18), 0.18));
    fog.addColorStop(1, 'rgba(2,7,14,0.55)');
    bCtx.fillStyle = fog;
    bCtx.fillRect(0, ART_H * 0.38, ART_W, ART_H * 0.62);

    for (let i = 0; i < 5; i++) {
      const cx = 70 + hash01(i * 13 + 1) * 300;
      const cy = 90 + hash01(i * 13 + 2) * 360;
      const rad = 90 + hash01(i * 13 + 3) * 150;
      const cloud = bCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      cloud.addColorStop(0, rgbaStr(accent, 0.055));
      cloud.addColorStop(1, 'rgba(4,12,24,0)');
      bCtx.fillStyle = cloud;
      bCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  }
  const glowSprite = createRadialGlowSprite(accent, 0.68, lerpRgb(accent, WHITE, 0.72), 0.26, 96);
  return { key, backdrop, glowSprite };
}

function renderTutorialCover(
  ctx: CanvasRenderingContext2D,
  accent: Rgb,
  tLoop: number,
  awake: number,
  cache: TutorialSceneCache,
): void {
  const e = smoothstep(0, 1, awake);
  const theta = tLoop * TAU;
  const ice = lerpRgb(accent, WHITE, 0.58);
  const camX = Math.sin(theta) * 0.11 * e;
  const camY = Math.cos(theta * 1.3) * 0.065 * e;
  const p3 = (v: Vec3) =>
    projectPoint(v, TUTORIAL_VP.x, TUTORIAL_VP.y, TUTORIAL_VP.fov, 0, camX, camY);

  ctx.drawImage(cache.backdrop, 0, 0, ART_W, ART_H);

  const phase = (tLoop * 3) % 3;
  const active = Math.floor(phase) % TUTORIAL_GATES.length;
  const local = phase - Math.floor(phase);
  const projected = TUTORIAL_GATES.map((g) => p3(g.c));

  // 穿过三道门的光路：低亮、连续，避免线框感。
  drawNeonTube(
    ctx,
    projected,
    accent,
    Math.max(1.1, 2.1 * e),
    0.18 + 0.10 * e,
    false,
  );

  for (let i = TUTORIAL_GATES.length - 1; i >= 0; i--) {
    const gate = TUTORIAL_GATES[i];
    const p = projected[i];
    const isActive = i === active;
    const pulse = isActive ? 0.82 + 0.18 * Math.sin(local * Math.PI) : 0.34;
    const r = gate.r * p.scale * (isActive ? 1 + 0.04 * e * Math.sin(theta * 3) : 1);
    const front = tutorialGatePoints(gate.type, p.x, p.y, r);

    const backWorld = p3({ x: gate.c.x, y: gate.c.y, z: gate.c.z + 0.9 });
    const backR = gate.r * backWorld.scale;
    const back = tutorialGatePoints(gate.type, backWorld.x, backWorld.y, backR);

    // 纵深厚度：正面框向消逝点方向的背框与连接棱。
    const depthAlpha = (isActive ? 0.28 : 0.12) * (0.65 + 0.35 * e);
    ctx.strokeStyle = rgbaStr(accent, depthAlpha);
    ctx.lineWidth = Math.max(0.7, Math.min(1.4, p.scale * 0.012));
    ctx.beginPath();
    for (let j = 0; j < front.length; j++) {
      ctx.moveTo(front[j].x, front[j].y);
      ctx.lineTo(back[j].x, back[j].y);
    }
    ctx.stroke();
    drawNeonTube(ctx, back, accent, Math.max(0.7, 1.2 * e), depthAlpha * 0.9, true);

    const glowR = r * (isActive ? 2.0 : 1.35);
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = Math.min(1, pulse * (0.55 + 0.45 * e));
    ctx.drawImage(cache.glowSprite, p.x - glowR, p.y - glowR, glowR * 2, glowR * 2);
    ctx.globalAlpha = prevAlpha;

    // 门内暗面，拉开前框与背框的空间距离。
    tracePoly(ctx, front);
    ctx.fillStyle = rgbaStr({ r: 3, g: 10, b: 20 }, isActive ? 0.72 : 0.58);
    ctx.fill();

    const frameCol = isActive ? lerpRgb(accent, WHITE, 0.38) : lerpRgb(accent, { r: 8, g: 28, b: 46 }, 0.58);
    drawNeonTube(
      ctx,
      front,
      frameCol,
      Math.max(1.1, Math.min(3.0, p.scale * 0.032)) * (isActive ? 1.15 : 0.9),
      (isActive ? 0.96 : 0.50) * (0.72 + 0.28 * e),
      true,
    );

    // 内侧同形缩一圈，增加全息门的层次，不做图标式填充。
    const inner = tutorialGatePoints(gate.type, p.x, p.y, r * 0.62);
    drawNeonTube(
      ctx,
      inner,
      ice,
      Math.max(0.7, 1.0 * e),
      (isActive ? 0.30 : 0.10) * (0.6 + 0.4 * e),
      true,
    );
  }

  // 引导光点：沿门中心的世界坐标路径运动，带短尾迹。
  const fromGate = TUTORIAL_GATES[(active + TUTORIAL_GATES.length - 1) % TUTORIAL_GATES.length];
  const toGate = TUTORIAL_GATES[active];
  const move = smoothstep(0, 1, local);
  const guideWorld = {
    x: fromGate.c.x + (toGate.c.x - fromGate.c.x) * move,
    y: fromGate.c.y + (toGate.c.y - fromGate.c.y) * move + Math.sin(move * Math.PI) * 0.22,
    z: fromGate.c.z + (toGate.c.z - fromGate.c.z) * move,
  };
  const guide = p3(guideWorld);
  for (let i = 7; i >= 0; i--) {
    const back = Math.max(0, move - i * 0.045);
    const trailWorld = {
      x: fromGate.c.x + (toGate.c.x - fromGate.c.x) * back,
      y: fromGate.c.y + (toGate.c.y - fromGate.c.y) * back + Math.sin(back * Math.PI) * 0.22,
      z: fromGate.c.z + (toGate.c.z - fromGate.c.z) * back,
    };
    const tp = p3(trailWorld);
    const a = (1 - i / 8) * 0.32 * e;
    ctx.fillStyle = rgbaStr(i % 2 === 0 ? WHITE : ice, a);
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, Math.max(1.0, 3.4 * (1 - i / 9) * e), 0, TAU);
    ctx.fill();
  }
  const guideR = Math.max(3.5, 0.18 * guide.scale);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = 0.65 + 0.3 * e;
  ctx.drawImage(cache.glowSprite, guide.x - guideR * 2.6, guide.y - guideR * 2.6, guideR * 5.2, guideR * 5.2);
  ctx.globalAlpha = prevAlpha;
  ctx.fillStyle = rgbaStr(WHITE, 0.94);
  ctx.beginPath();
  ctx.arc(guide.x, guide.y, Math.max(1.8, guideR * 0.44), 0, TAU);
  ctx.fill();

  for (let i = 0; i < 18; i++) {
    const u = (hash01(i * 17 + 1) + tLoop * (0.30 + 0.22 * e)) % 1;
    const p = p3({
      x: (hash01(i * 17 + 2) - 0.5) * 6.8,
      y: (hash01(i * 17 + 3) - 0.5) * 4.6,
      z: 1.2 + u * 14,
    });
    const a = Math.sin(u * Math.PI) * 0.22 * (0.45 + 0.55 * e);
    ctx.fillStyle = rgbaStr(i % 4 === 0 ? WHITE : ice, a);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.7, p.scale * 0.009), 0, TAU);
    ctx.fill();
  }
}

// ==================== React 组件封装（零闪烁固定画幅 + 展开慢→快 / 收起快→慢平滑状态机） ====================

const LOOP_SECONDS: Record<BuiltinDynamicCoverId, number> = {
  'neon-cyberspace': 16,
  'nebula-drift': 12,
  'cinder-to-crystal': 12,
  tutorial: 6,
};

// 模块级场景离屏缓存（按 trackId + accent + dpr 复用，避免页面切换/重挂载时重复烘焙）
let sharedNeonCache: NeonSceneCache | null = null;
let sharedNebulaCache: NebulaSceneCache | null = null;
let sharedCinderCache: CinderSceneCache | null = null;
let sharedTutorialCache: TutorialSceneCache | null = null;

export const BuiltinDynamicCover: React.FC<BuiltinDynamicCoverProps> = ({
  trackId,
  accent,
  isExpanded,
  inResult = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const accentRgbRef = useRef<Rgb>(hexToRgb(accent));
  accentRgbRef.current = hexToRgb(accent);

  // 目标运行态：卡片展开或处于结算界面时激活动态循环；收起态保持静态
  const wantActiveRef = useRef<boolean>(isExpanded || inResult);
  wantActiveRef.current = isExpanded || inResult;

  // 持久化的平滑过渡状态（避免 props 变化重启或重置画面）
  const awakeRef = useRef<number>(inResult ? 1 : 0);
  const animTimeRef = useRef<number>(0);
  const wakeLoopRef = useRef<(() => void) | null>(null);

  // 初始化画布与渲染管线（仅在 trackId 改变时执行；画布尺寸固定不再变更 → 杜绝展开/收起闪烁！）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // 固定内部分辨率（覆盖展开态 420×560 与结算态 600×720），配合 CSS object-cover 无损裁切
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, COVER_DPR_MAX));
    canvas.width = Math.round(ART_W * dpr);
    canvas.height = Math.round(ART_H * dpr);

    const loopSec = LOOP_SECONDS[trackId];
    let rafId = 0;
    let running = false;
    let lastTs = 0;
    let lastDrawTs = 0;
    let isVisible = true;
    let reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const computeSpeed = (awake: number) => Math.pow(smoothstep(0, 1, awake), 1.45);

    const drawFrame = (tLoop: number, awake: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const col = accentRgbRef.current;
      const speed = computeSpeed(awake);
      const cacheKey = `${col.r},${col.g},${col.b}:${dpr}`;
      if (trackId === 'neon-cyberspace') {
        if (!sharedNeonCache || sharedNeonCache.key !== cacheKey) {
          sharedNeonCache = buildNeonSceneCache(col, dpr, ctx);
        }
        renderNeonCyberspaceScene(ctx, col, tLoop, speed, sharedNeonCache);
      } else if (trackId === 'nebula-drift') {
        if (!sharedNebulaCache || sharedNebulaCache.key !== cacheKey) {
          sharedNebulaCache = buildNebulaSceneCache(col, dpr);
        }
        renderNebulaDriftScene(ctx, col, tLoop, awake, sharedNebulaCache);
      } else if (trackId === 'tutorial') {
        if (!sharedTutorialCache || sharedTutorialCache.key !== cacheKey) {
          sharedTutorialCache = buildTutorialSceneCache(col, dpr);
        }
        renderTutorialCover(ctx, col, tLoop, awake, sharedTutorialCache);
      } else {
        if (!sharedCinderCache || sharedCinderCache.key !== cacheKey) {
          sharedCinderCache = buildCinderSceneCache(col, dpr);
        }
        renderCinderToCrystalScene(ctx, col, tLoop, speed, sharedCinderCache);
      }
    };

    // 首帧只初始化 awake；真正的首绘交给 ensureRunning()，避免收起态每个
    // 实例连续做两次完整场景渲染（进专辑时 3 张卡叠加会明显卡顿）。
    const initialAwake = reducedMotion ? 0 : (wantActiveRef.current ? awakeRef.current : 0);
    awakeRef.current = initialAwake;

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      running = false;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!running) return;
      if (document.hidden || !isVisible) {
        running = false;
        return;
      }

      // Atmospheric loop: 30fps is visually indistinguishable here and halves
      // per-frame CPU on weak devices. Keep the rAF chain alive for timing.
      if (lastDrawTs > 0) {
        const elapsed = now - lastDrawTs;
        // 留出 1.5ms vsync 抖动容差，避免 60Hz 屏下因 33.2ms < 33.33ms 掉到 20fps
        if (elapsed < COVER_FRAME_MS - 1.5) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        // 累加固定步长维持平均 30fps；若间隔超过 2 帧（如切后台恢复）则直接对齐 now
        lastDrawTs = elapsed > COVER_FRAME_MS * 2 ? now : lastDrawTs + COVER_FRAME_MS;
      } else {
        lastDrawTs = now;
      }

      const dt = lastTs > 0 ? Math.min(0.05, Math.max(0, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;

      const targetAwake = !reducedMotion && wantActiveRef.current ? 1 : 0;
      let awake = awakeRef.current;

      // 帧率无关指数缓动：展开时由慢到快加速过渡（~1.25s），收起时由快到慢平稳刹停（~0.95s）
      const rate = targetAwake > awake ? 2.15 : 2.85;
      awake += (targetAwake - awake) * (1 - Math.exp(-rate * dt));

      // 速度曲线：展开时从极慢渐进加速至全速，收起时平滑减速直至静止，零跳帧/零倒退
      const speed = computeSpeed(awake);
      animTimeRef.current += dt * speed;
      if (animTimeRef.current >= loopSec) {
        animTimeRef.current %= loopSec;
      }

      if (targetAwake === 0 && awake < 0.0025) {
        // 已完全平滑落回静态：锁定 awake=0，保留连续相位（定格于当下优雅画面）并停止 rAF
        awakeRef.current = 0;
        drawFrame((animTimeRef.current % loopSec) / loopSec, 0);
        running = false;
        return;
      }

      if (targetAwake === 1 && awake > 0.998) {
        awake = 1;
      }

      awakeRef.current = awake;
      const tLoop = (animTimeRef.current % loopSec) / loopSec;
      drawFrame(tLoop, awake);

      rafId = requestAnimationFrame(tick);
    };

    const ensureRunning = () => {
      const shouldRun =
        !document.hidden &&
        isVisible &&
        !reducedMotion &&
        (wantActiveRef.current || awakeRef.current > 0.0025);
      if (!shouldRun) {
        drawFrame(
          (animTimeRef.current % loopSec) / loopSec,
          reducedMotion ? 0 : awakeRef.current,
        );
        return;
      }
      if (!running) {
        running = true;
        lastTs = 0;
        lastDrawTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    wakeLoopRef.current = ensureRunning;
    ensureRunning();

    const interObs =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = entries[0]?.isIntersecting ?? true;
              if (isVisible) ensureRunning();
              else stopLoop();
            },
            { threshold: 0.02 },
          )
        : null;
    interObs?.observe(canvas);

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else ensureRunning();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoop();
        awakeRef.current = 0;
        drawFrame((animTimeRef.current % loopSec) / loopSec, 0);
      } else {
        ensureRunning();
      }
    };
    mql?.addEventListener?.('change', onMotionChange);

    return () => {
      wakeLoopRef.current = null;
      stopLoop();
      interObs?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      mql?.removeEventListener?.('change', onMotionChange);
    };
  }, [trackId]);

  // 响应展开 / 收起 / 结算 / 强调色变化：平滑加速或减速动画循环，绝不重置画布尺寸
  useEffect(() => {
    wakeLoopRef.current?.();
  }, [isExpanded, inResult, accent]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      style={{ transform: 'translateZ(0)' }}
      aria-hidden="true"
    />
  );
};
