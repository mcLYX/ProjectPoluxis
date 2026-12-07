import {
  type Rgb,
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
} from '../../utils/cover3d';
import {
  ART_W,
  ART_H,
  TAU,
  WHITE,
  makeFacetedRock,
  makeOffscreenCanvas,
  createRadialGlowSprite,
} from './shared';

// ==================== 场景 2 预计算：Nebula Drift（保持广受好评的氢星云场景） ====================

const NEBULA_ROCKS = [
  { mesh: makeFacetedRock(11, 0.34, 0.24, 0.28), pos: { x: -1.65, y: 0.95, z: 5.2 }, rot: { x: 0.4, y: 0.6, z: -0.25 }, bobAmp: 0.085, phase: 0.0 },
  { mesh: makeFacetedRock(23, 0.46, 0.30, 0.36), pos: { x: 1.72, y: -0.45, z: 6.1 }, rot: { x: -0.35, y: 1.1, z: 0.3 }, bobAmp: 0.075, phase: 1.7 },
  { mesh: makeFacetedRock(37, 0.22, 0.16, 0.20), pos: { x: -0.82, y: -1.18, z: 7.4 }, rot: { x: 0.7, y: -0.4, z: 0.2 }, bobAmp: 0.06, phase: 3.1 },
  { mesh: makeFacetedRock(51, 0.28, 0.20, 0.24), pos: { x: 0.95, y: 1.32, z: 4.8 }, rot: { x: 0.25, y: 2.0, z: -0.4 }, bobAmp: 0.09, phase: 4.4 },
  { mesh: makeFacetedRock(67, 0.15, 0.12, 0.14), pos: { x: -0.18, y: 0.72, z: 6.8 }, rot: { x: 0.5, y: 0.2, z: 0.5 }, bobAmp: 0.055, phase: 5.2 },
];


export interface NebulaSceneCache {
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

export function buildNebulaSceneCache(accent: Rgb, dpr: number): NebulaSceneCache {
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

export function renderNebulaDriftScene(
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
