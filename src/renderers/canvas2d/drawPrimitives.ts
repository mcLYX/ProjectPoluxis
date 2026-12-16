import type { ChartData, JudgementType, NoteType } from '../../types/game';
import { applyLayerTransform, type LayerOffset } from '../../utils/layers';
import {
  JUDGE_COLORS,
  JUDGE_SCALE,
  SLIDE_HALF,
  SLIDE_SIZE,
  TAP_SIZE,
  TOUCH_SIZE,
} from '../../gameplayConstants';
import {
  SLIDE_PIPE_HALF,
  _TUNNEL_CORNERS,
  _p2a,
  _p2b,
  _pipeHw,
  _pipeLX,
  _pipeLY,
  _pipeRX,
  _pipeRY,
  _planePts,
  type Burst,
  type P2,
} from './typesAndPools';
import {
  drawPipeCap2D,
  drawPipeCurve2D,
  drawSlideNode2D,
  drawTap2D,
  drawTouch2D,
} from '../../shared/canvas2dPrimitives';

const _pipeBuf = { hw: _pipeHw, lx: _pipeLX, ly: _pipeLY, rx: _pipeRX, ry: _pipeRY };

export interface SkinImageSet {
  tap?: CanvasImageSource;
  touch?: CanvasImageSource;
  slide?: CanvasImageSource;
  projection?: CanvasImageSource;
  projTap?: CanvasImageSource;
  projTouch?: CanvasImageSource;
  projSlide?: CanvasImageSource;
}

export interface SkinConfig2D {
  images: SkinImageSet | null;
  innerEnabled: boolean;
  outerEnabled: boolean;
  outerWidth: number;
  outerColor: string;
  outerAlpha: number;
  judgeWidth: number;
}

export interface ViewMetrics2D {
  w: number;
  h: number;
  aspect: number;
  cd: number;
  dpr: number;
  pxPerUnit: number;
}

export interface DrawPrimitivesDeps {
  ctx: CanvasRenderingContext2D;
  view: ViewMetrics2D;
  skin: SkinConfig2D;
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean;
  getGameState: () => {
    accent: string;
    bgStart: string;
    bgEnd: string;
    bgVideoEl: HTMLVideoElement | null;
    bgImgEl: HTMLImageElement | null;
    bgFit: 'cover' | 'contain' | 'stretch';
    bgOpacity: number;
    sizeScale: number;
    bursts: Burst[];
    chart: ChartData | null;
  };
  getProjectionLeadMs: () => number;
  landingOffOf2DInto: (n: { timeSec?: number }, out: LayerOffset) => void;
}

export function createDrawPrimitives(deps: DrawPrimitivesDeps) {
  const { ctx, view, skin, projectInto, getGameState, getProjectionLeadMs, landingOffOf2DInto } =
    deps;

  const tintCache = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>();
  function tintedImage(src: CanvasImageSource, color: string): HTMLCanvasElement {
    let byColor = tintCache.get(src);
    if (!byColor) {
      byColor = new Map<string, HTMLCanvasElement>();
      tintCache.set(src, byColor);
    }
    const hit = byColor.get(color);
    if (hit) {
      byColor.delete(color);
      byColor.set(color, hit);
      return hit;
    }
    if (byColor.size >= 64) {
      const oldest = byColor.keys().next().value;
      if (oldest !== undefined) byColor.delete(oldest);
    }
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const c = cv.getContext('2d');
    if (c) {
      c.imageSmoothingEnabled = false;
      c.drawImage(src, 0, 0, size, size);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = color;
      c.fillRect(0, 0, size, size);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(src, 0, 0, size, size);
    }
    byColor.set(color, cv);
    return cv;
  }

  function drawSkinImage(
    src: CanvasImageSource,
    cx: number,
    cy: number,
    sizePx: number,
    color: string,
    alpha: number,
    angle: number,
  ): void {
    if (sizePx < 2) return;
    const img = tintedImage(src, color);
    ctx.save();
    ctx.translate(cx, cy);
    if (angle) ctx.rotate(angle);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(img, -sizePx / 2, -sizePx / 2, sizePx, sizePx);
    ctx.restore();
  }

  function pickProjImage(nt: NoteType): CanvasImageSource | undefined {
    const s = skin.images;
    if (!s) return undefined;
    if (nt === 'tap') return s.projTap ?? s.projection;
    if (nt === 'touch') return s.projTouch ?? s.projection;
    return s.projSlide ?? s.projection;
  }

  function drawTap(p: P2, color: string, vScale: number, angle: number, fade: number): void {
    const scale = view.pxPerUnit * p.scale * vScale;
    const tex = skin.images?.tap;
    if (tex) {
      drawSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, fade, angle);
      return;
    }
    drawTap2D(ctx, p, color, scale, TAP_SIZE, angle, fade, skin);
  }

  function drawTouch(p: P2, color: string, vScale: number, fade: number): void {
    const scale = view.pxPerUnit * p.scale * vScale;
    const tex = skin.images?.touch;
    if (tex) {
      drawSkinImage(tex, p.x, p.y, TOUCH_SIZE * scale, color, fade, 0);
      return;
    }
    drawTouch2D(ctx, p, color, scale, TOUCH_SIZE, fade, skin);
  }

  function drawSlideNode(
    p: P2,
    color: string,
    vScale: number,
    isHead: boolean,
    angle: number,
    fade: number,
  ): void {
    const scale = view.pxPerUnit * p.scale * vScale;
    const tex = skin.images?.slide;
    if (tex) {
      drawSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, fade, 0);
      return;
    }
    drawSlideNode2D(ctx, p, color, scale, SLIDE_HALF, isHead, angle, fade, skin);
  }

  function drawPipeCap(
    p: P2,
    color: string,
    alpha: number,
    scale: number,
    vScale: number,
  ): void {
    drawPipeCap2D(ctx, p, color, alpha, SLIDE_HALF * view.pxPerUnit * scale * vScale);
  }

  function drawPipeCurve(
    samples: { x: number; y: number; scale: number; alpha: number }[],
    color: string,
    brightness: number,
    vScale: number,
  ): void {
    drawPipeCurve2D(ctx, samples, color, brightness, SLIDE_PIPE_HALF * view.pxPerUnit * vScale, _pipeBuf);
  }

  function drawEditorSelection(p: P2, kind: NoteType, vScale: number, angle: number): void {
    ctx.save();
    ctx.translate(p.x, p.y);
    if (angle) ctx.rotate(angle);
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.95;
    if (kind === 'touch') {
      const r = (TOUCH_SIZE / 2) * view.pxPerUnit * p.scale * vScale * 1.18;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind === 'slide') {
      const h = SLIDE_HALF * view.pxPerUnit * p.scale * vScale * 1.18;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(h, 0);
      ctx.lineTo(0, h);
      ctx.lineTo(-h, 0);
      ctx.closePath();
      ctx.stroke();
    } else {
      const s = TAP_SIZE * view.pxPerUnit * p.scale * vScale * 1.18;
      ctx.strokeRect(-s / 2, -s / 2, s, s);
    }
    ctx.restore();
  }

  function drawJudgePlane(): void {
    const ok = projectInto(_planePts[0], -3.8, -2.5, 0, -1000);
    projectInto(_planePts[1], 3.8, -2.5, 0, -1000);
    projectInto(_planePts[2], 3.8, 2.5, 0, -1000);
    projectInto(_planePts[3], -3.8, 2.5, 0, -1000);
    if (!ok) return;
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(_planePts[0].x, _planePts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(_planePts[i].x, _planePts[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawTunnel(spawnLimit: number): void {
    const game = getGameState();
    const farZ = spawnLimit;
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = game.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const c = _TUNNEL_CORNERS[i];
      const okN = projectInto(_p2a, c[0], c[1], 0, -1000);
      const okF = projectInto(_p2b, c[0], c[1], farZ, -100000);
      if (!okN || !okF) continue;
      ctx.moveTo(_p2b.x, _p2b.y);
      ctx.lineTo(_p2a.x, _p2a.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  let bgGrad: CanvasGradient | null = null;
  let bgGradKey = '';
  function drawBackground(): void {
    const game = getGameState();
    const key = `${view.h}|${game.bgStart}|${game.bgEnd}`;
    if (!bgGrad || bgGradKey !== key) {
      const g = ctx.createLinearGradient(0, 0, 0, view.h);
      g.addColorStop(0, game.bgStart);
      g.addColorStop(1, game.bgEnd);
      bgGrad = g;
      bgGradKey = key;
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, view.w, view.h);
    const mEl = game.bgVideoEl ?? game.bgImgEl;
    if (mEl) {
      const vw = game.bgVideoEl ? game.bgVideoEl.videoWidth : (game.bgImgEl?.naturalWidth ?? 0);
      const vh = game.bgVideoEl ? game.bgVideoEl.videoHeight : (game.bgImgEl?.naturalHeight ?? 0);
      const ready = game.bgVideoEl
        ? game.bgVideoEl.readyState >= 2
        : game.bgImgEl?.complete && vw > 0;
      if (ready && vw > 0 && vh > 0) {
        let dx = 0,
          dy = 0,
          dw = view.w,
          dh = view.h;
        if (game.bgFit !== 'stretch') {
          const s =
            game.bgFit === 'contain'
              ? Math.min(view.w / vw, view.h / vh)
              : Math.max(view.w / vw, view.h / vh);
          dw = vw * s;
          dh = vh * s;
          dx = (view.w - dw) / 2;
          dy = (view.h - dh) / 2;
        }
        ctx.save();
        ctx.globalAlpha = game.bgOpacity;
        ctx.drawImage(mEl, dx, dy, dw, dh);
        ctx.restore();
      }
    }
  }

  const burstPool: Burst[] = [];
  function spawnBurst(
    wx: number,
    wy: number,
    j: JudgementType,
    nt: NoteType,
    angle: number,
  ): void {
    if (!projectInto(_p2a, wx, wy, 0, -1000)) return;
    const game = getGameState();
    const vs = game.sizeScale;
    const sizeWorld = nt === 'touch' ? TOUCH_SIZE : nt === 'slide' ? SLIDE_HALF * 2 : TAP_SIZE;
    const sizePx = sizeWorld * view.pxPerUnit * _p2a.scale * vs;
    const lineWidthPx = Math.max(1, skin.judgeWidth * view.pxPerUnit * _p2a.scale * vs);
    const b: Burst = burstPool.pop() ?? {
      x: 0,
      y: 0,
      start: 0,
      dur: 0,
      color: '',
      kind: 'tap',
      sizePx: 0,
      lineWidthPx: 0,
      scaleTarget: 1,
      angle: 0,
    };
    b.x = _p2a.x;
    b.y = _p2a.y;
    b.start = performance.now();
    b.dur = 300;
    b.color = JUDGE_COLORS[j];
    b.kind = nt;
    b.sizePx = sizePx;
    b.lineWidthPx = lineWidthPx;
    b.scaleTarget = JUDGE_SCALE[j] || 1.0;
    b.angle = typeof angle === 'number' ? angle : 0;
    game.bursts.push(b);
  }

  function drawBursts(): void {
    const t = performance.now();
    const bursts = getGameState().bursts;
    let write = 0;
    for (let bi = 0; bi < bursts.length; bi++) {
      const b = bursts[bi];
      const prog = (t - b.start) / b.dur;
      if (prog >= 1) {
        burstPool.push(b);
        continue;
      }
      const multiplier = 1 + (b.scaleTarget - 1) * Math.sin(prog * Math.PI * 0.5);
      const size = b.sizePx * multiplier;
      const alpha = 1 - prog;
      const tex = pickProjImage(b.kind);
      if (tex) {
        drawSkinImage(tex, b.x, b.y, size, b.color, alpha, b.angle);
      } else {
        const half = size / 2;
        const rotated = b.angle !== 0;
        if (rotated) {
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(b.angle);
        }
        const ox = rotated ? 0 : b.x;
        const oy = rotated ? 0 : b.y;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.lineWidthPx * multiplier;
        if (b.kind === 'touch') {
          ctx.beginPath();
          ctx.arc(ox, oy, half, 0, Math.PI * 2);
          ctx.stroke();
        } else if (b.kind === 'slide') {
          ctx.beginPath();
          ctx.moveTo(ox, oy - half);
          ctx.lineTo(ox + half, oy);
          ctx.lineTo(ox, oy + half);
          ctx.lineTo(ox - half, oy);
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.strokeRect(ox - half, oy - half, half * 2, half * 2);
        }
        if (rotated) ctx.restore();
        else ctx.globalAlpha = 1;
      }
      bursts[write++] = b;
    }
    bursts.length = write;
  }

  const _projOff2DScratch: LayerOffset = { x: 0, y: 0, angle: 0 };
  const _projPos2DScratch = { x: 0, y: 0 };
  function drawProjection(
    note: { type: NoteType; timeSec: number; x: number; y: number; angle?: number; layerId?: string },
    color: string,
    vScale: number,
    curTime: number,
  ): void {
    const game = getGameState();
    const md = (game.chart && game.chart.metadata) as
      | (ChartData['metadata'] & { effectToggles?: { projection?: boolean } })
      | null;
    const toggles: { projection?: boolean } = (md && md.effectToggles) || {};
    if (toggles.projection === false) return;
    landingOffOf2DInto(note, _projOff2DScratch);
    const loff = _projOff2DScratch;
    const leadMs = getProjectionLeadMs();
    if (leadMs <= 0) return;
    const timeToHitMs = (note.timeSec - curTime) * 1000;
    if (timeToHitMs < 0 || timeToHitMs > leadMs) return;
    const po = Math.max(0, Math.min(0.95, 1 - timeToHitMs / leadMs));
    if (po <= 0.01) return;
    applyLayerTransform(note.x, note.y, loff, _projPos2DScratch);
    if (!projectInto(_p2a, _projPos2DScratch.x, _projPos2DScratch.y, 0, -1000)) return;
    const effAngle = (note.angle ?? 0) + loff.angle * (Math.PI / 180);
    const projTex = pickProjImage(note.type);
    if (projTex) {
      const szWorld =
        note.type === 'tap' ? TAP_SIZE : note.type === 'touch' ? TOUCH_SIZE : SLIDE_SIZE;
      drawSkinImage(
        projTex,
        _p2a.x,
        _p2a.y,
        szWorld * view.pxPerUnit * _p2a.scale * vScale,
        color,
        po,
        effAngle,
      );
      return;
    }
    const rotated = effAngle !== 0;
    if (rotated) {
      ctx.save();
      ctx.translate(_p2a.x, _p2a.y);
      ctx.rotate(effAngle);
    }
    const ox = rotated ? 0 : _p2a.x;
    const oy = rotated ? 0 : _p2a.y;
    ctx.globalAlpha = po;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, skin.judgeWidth * view.pxPerUnit * _p2a.scale * vScale);
    if (note.type === 'tap') {
      const sz = TAP_SIZE * view.pxPerUnit * _p2a.scale * vScale;
      ctx.strokeRect(ox - sz / 2, oy - sz / 2, sz, sz);
    } else if (note.type === 'touch') {
      const r = (TOUCH_SIZE / 2) * view.pxPerUnit * _p2a.scale * vScale;
      ctx.beginPath();
      ctx.arc(ox, oy, r * 0.92, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const half = SLIDE_HALF * view.pxPerUnit * _p2a.scale * vScale;
      ctx.beginPath();
      ctx.moveTo(ox, oy - half);
      ctx.lineTo(ox + half, oy);
      ctx.lineTo(ox, oy + half);
      ctx.lineTo(ox - half, oy);
      ctx.closePath();
      ctx.stroke();
    }
    if (rotated) ctx.restore();
    else ctx.globalAlpha = 1;
  }

  return {
    drawTap,
    drawTouch,
    drawSlideNode,
    drawPipeCap,
    drawPipeCurve,
    drawEditorSelection,
    drawJudgePlane,
    drawTunnel,
    drawBackground,
    spawnBurst,
    drawBursts,
    drawProjection,
  };
}
