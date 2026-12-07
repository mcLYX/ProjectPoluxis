import {
  type Vec3,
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
  type PrismMesh,
  ART_W,
  ART_H,
  TAU,
  WHITE,
  makeFacetedRock,
  makeDiamondCrystal,
  makeOffscreenCanvas,
  createRadialGlowSprite,
  createStreakSprite,
  drawStreakSprite,
} from './shared';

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


export interface CinderSceneCache {
  key: string;
  backdrop: HTMLCanvasElement; // skyGrad + forgeHaze + 三层火山岩脊与熔岩脉
  farAura: HTMLCanvasElement; // 远方钻石星辉晕 (390x390)
  emberHaloSprite: HTMLCanvasElement; // 焦炭热晕贴图
  sparkleIceSprite: HTMLCanvasElement; // 钻石星芒晕 (冰蓝)
  sparkleVioletSprite: HTMLCanvasElement; // 钻石星芒晕 (棱镜紫)
  sparkleWhiteSprite: HTMLCanvasElement; // 钻石星芒晕 (纯白)
  sparkSprites: Record<'gold' | 'orange' | 'ember', HTMLCanvasElement[]>; // 火星连续渐变光轨（4 档结晶化）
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

export function buildCinderSceneCache(accent: Rgb, dpr: number): CinderSceneCache {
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

export function renderCinderToCrystalScene(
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
