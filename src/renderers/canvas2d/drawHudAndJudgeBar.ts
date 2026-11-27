import { JUDGEMENT_COLORS, JUDGEMENT_THRESHOLDS } from '../../utils/scoring';
import { BAR_HEIGHT_PX, buildTimingBandStops, markerT, mixWhite, type TimingMarker } from '../../components/timingBarShared';
import { rgbaHex } from './typesAndPools';
import type { ViewMetrics2D } from './drawPrimitives';

const JUDGE_MARK_LIFE = 0.7;

export function createHudAndJudgeBar(opts: {
  ctx: CanvasRenderingContext2D;
  view: ViewMetrics2D;
  isEditorMode: () => boolean | undefined;
  onDirty: () => void;
}) {
  const { ctx, view, isEditorMode, onDirty } = opts;

  let judgeBarCache: HTMLCanvasElement | null = null;
  let judgeBarCacheW = 0;
  let judgeRimCache: CanvasGradient | null = null;
  let judgeRimW = 0;
  let hudShadeKey = '';
  let hudShadeTop: CanvasGradient | null = null;
  let hudShadeBottom: CanvasGradient | null = null;
  const judgeMarkSpriteCache = new Map<string, HTMLCanvasElement>();
  const judgeMarks: Array<{ x: number; birth: number; color: string }> = [];

  const pushJudgeMark = (m: TimingMarker): void => {
    judgeMarks.push({
      x: markerT(m),
      birth: performance.now(),
      color: JUDGEMENT_COLORS[m.type]?.hex ?? '#ffffff',
    });
    if (judgeMarks.length > 12) judgeMarks.splice(0, judgeMarks.length - 12);
    onDirty();
  };

  const clearJudgeMarks = (): void => {
    judgeMarks.length = 0;
  };

  function drawHudShade(): void {
    if (isEditorMode()) return;
    const w = view.w;
    const h = view.h;
    if (w <= 0 || h <= 0) return;
    ctx.save();
    const topH = Math.min(96, h * 0.2);
    const botH = Math.min(76, h * 0.16);
    const key = `${w}|${h}`;
    if (hudShadeKey !== key) {
      const tg = ctx.createLinearGradient(0, 0, 0, topH);
      tg.addColorStop(0, 'rgba(0,0,0,0.55)');
      tg.addColorStop(0.45, 'rgba(0,0,0,0.15)');
      tg.addColorStop(1, 'rgba(0,0,0,0)');
      const bg = ctx.createLinearGradient(0, h - botH, 0, h);
      bg.addColorStop(0, 'rgba(0,0,0,0)');
      bg.addColorStop(0.45, 'rgba(0,0,0,0.25)');
      bg.addColorStop(1, 'rgba(0,0,0,0.75)');
      hudShadeKey = key;
      hudShadeTop = tg;
      hudShadeBottom = bg;
    }
    if (hudShadeTop && hudShadeBottom) {
      ctx.fillStyle = hudShadeTop;
      ctx.fillRect(0, 0, w, topH);
      ctx.fillStyle = hudShadeBottom;
      ctx.fillRect(0, h - botH, w, botH);
    }
    ctx.restore();
  }

  let lastBandSig = '';
  function getJudgeBarCache(w: number): HTMLCanvasElement | null {
    const sig = `${w}|${JUDGEMENT_THRESHOLDS.S_PERFECT}|${JUDGEMENT_THRESHOLDS.PERFECT}|${JUDGEMENT_THRESHOLDS.GOOD}`;
    if (judgeBarCache && judgeBarCacheW === w && lastBandSig === sig) return judgeBarCache;
    lastBandSig = sig;
    const c = judgeBarCache ?? document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = BAR_HEIGHT_PX;
    const g = c.getContext('2d');
    if (!g) return null;
    g.clearRect(0, 0, c.width, c.height);
    const lg = g.createLinearGradient(0, 0, c.width, 0);
    const stops = buildTimingBandStops(
      JUDGEMENT_THRESHOLDS.S_PERFECT,
      JUDGEMENT_THRESHOLDS.PERFECT,
      JUDGEMENT_THRESHOLDS.GOOD,
    );
    for (let i = 0; i < stops.length; i++) lg.addColorStop(stops[i][0], stops[i][1]);
    g.fillStyle = lg;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'lighter';
    const hg = g.createLinearGradient(0, 0, 0, BAR_HEIGHT_PX * 0.22);
    hg.addColorStop(0, 'rgba(255,255,255,0.42)');
    hg.addColorStop(0.35, 'rgba(255,255,255,0.2)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg;
    g.fillRect(0, 0, c.width, BAR_HEIGHT_PX * 0.22);
    g.globalCompositeOperation = 'source-over';
    const vg = g.createLinearGradient(0, 0, 0, BAR_HEIGHT_PX);
    vg.addColorStop(0, 'rgba(0,0,0,1)');
    vg.addColorStop(0.1, 'rgba(0,0,0,0.70)');
    vg.addColorStop(0.25, 'rgba(0,0,0,0.40)');
    vg.addColorStop(0.45, 'rgba(0,0,0,0.20)');
    vg.addColorStop(0.7, 'rgba(0,0,0,0.06)');
    vg.addColorStop(0.9, 'rgba(0,0,0,0.01)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = vg;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
    judgeBarCache = c;
    judgeBarCacheW = c.width;
    return c;
  }

  function getJudgeMarkSprite(color: string): HTMLCanvasElement | null {
    const cached = judgeMarkSpriteCache.get(color);
    if (cached) return cached;
    const R = 48;
    const c = document.createElement('canvas');
    c.width = R * 2;
    c.height = R * 2;
    const g = c.getContext('2d');
    if (!g) return null;
    const rg = g.createRadialGradient(R, 0, 0, R, 0, R);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.2, 'rgba(255,255,255,1)');
    rg.addColorStop(0.4, mixWhite(color, 0.55, 0.9));
    rg.addColorStop(0.56, mixWhite(color, 0.85, 0.67));
    rg.addColorStop(0.7, rgbaHex(color, 0.3));
    rg.addColorStop(0.86, rgbaHex(color, 0.05));
    rg.addColorStop(1, rgbaHex(color, 0));
    g.fillStyle = rg;
    g.fillRect(0, 0, c.width, c.height);
    judgeMarkSpriteCache.set(color, c);
    return c;
  }

  function drawJudgeBar(): void {
    if (isEditorMode()) return;
    const w = view.w;
    if (w <= 0) return;
    ctx.save();
    const cache = getJudgeBarCache(Math.max(1, Math.round(w * view.dpr)));
    if (cache) {
      ctx.globalAlpha = 0.78;
      ctx.drawImage(cache, 0, 0, w, BAR_HEIGHT_PX);
      ctx.globalAlpha = 1;
    }
    if (!judgeRimCache || judgeRimW !== w) {
      const rim = ctx.createLinearGradient(0, 0, w, 0);
      rim.addColorStop(0, 'rgba(255,255,255,0)');
      rim.addColorStop(0.24, 'rgba(255,255,255,0.24)');
      rim.addColorStop(0.5, 'rgba(255,255,255,0.32)');
      rim.addColorStop(0.76, 'rgba(255,255,255,0.24)');
      rim.addColorStop(1, 'rgba(255,255,255,0)');
      judgeRimCache = rim;
      judgeRimW = w;
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = judgeRimCache;
    ctx.fillRect(0, 0, w, 1);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (judgeMarks.length > 0) {
      const now = performance.now();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < judgeMarks.length; i++) {
        const mk = judgeMarks[i];
        const t = (now - mk.birth) / 1000 / JUDGE_MARK_LIFE;
        if (t > 1) continue;
        const fade = 1 - t;
        const alpha = Math.min(1, fade * fade * 1.05);
        const cx = mk.x * w;
        const R = 48;
        const sy = 0.74;
        const CY = -12;
        const sprite = getJudgeMarkSprite(mk.color);
        if (!sprite) continue;
        ctx.save();
        ctx.translate(cx, CY);
        ctx.scale(1, sy);
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, -R, 0, R * 2, (BAR_HEIGHT_PX + 24 - CY) / sy);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      for (let i = judgeMarks.length - 1; i >= 0; i--) {
        if ((now - judgeMarks[i].birth) / 1000 > JUDGE_MARK_LIFE) judgeMarks.splice(i, 1);
      }
    }
    ctx.restore();
  }

  return {
    pushJudgeMark,
    clearJudgeMarks,
    hasActiveJudgeMarks: () => judgeMarks.length > 0,
    drawHudShade,
    drawJudgeBar,
  };
}
