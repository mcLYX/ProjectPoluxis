import {
  type Vec3,
  type Rgb,
  lerpRgb,
  rgbaStr,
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
} from './shared';

// ==================== 场景 4：Tutorial（三种音符门 + 顺序引导） ====================

export interface TutorialSceneCache {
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

export function buildTutorialSceneCache(accent: Rgb, dpr: number): TutorialSceneCache {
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

export function renderTutorialCover(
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
