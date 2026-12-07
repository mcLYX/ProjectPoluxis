import {
  type Vec3,
  type Rgb,
  lerpRgb,
  rgbaStr,
  clamp01,
  smoothstep,
  projectPoint,
  hash01,
  tracePoly,
  drawNeonTube,
} from '../../utils/cover3d';
import {
  ART_W,
  ART_H,
  TAU,
  WHITE,
  makeOffscreenCanvas,
  createRadialGlowSprite,
  createStreakSprite,
  drawStreakSprite,
} from './shared';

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


export interface NeonSceneCache {
  key: string;
  backdrop: HTMLCanvasElement; // skyGrad + horizonGlow + roadBg (不透明底层)
  lowerMist: HTMLCanvasElement; // mistBand + vanishMist (覆盖在远景天际线之上的地平线雾带，局部高度)
  farSkyBack: HTMLCanvasElement; // 19 栋远层巨塔群 (宽 ART_W + 24)
  farSkyMid: HTMLCanvasElement; // backVeil + 14 栋中远层建筑群 (宽 ART_W + 24)
  haloSprites: HTMLCanvasElement[]; // tonePalette 7 色路面倒影贴图
  roadLineGrads: CanvasGradient[]; // 6 条固定道路导光线渐变
  streakSprites: Record<'main' | 'ice' | 'magenta' | 'amber', HTMLCanvasElement>;
}


// ==================== 场景 1：Neon Cyberspace（无尽青色霓虹赛博城市缓慢穿梭） ====================

export function buildNeonSceneCache(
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

export function renderNeonCyberspaceScene(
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
