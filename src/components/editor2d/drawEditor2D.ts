import { globalAudio } from '../../audio/AudioManager';
import { noteAnchorStore } from '../../stores/noteAnchorStore';
import { selectionStore } from '../../stores/selectionStore';
import type { ChartData, EasingType, EventData, NoteData } from '../../types/game';
import { beatToSecondsMultiBpm } from '../../utils/beatTime';
import { easingXY } from '../../utils/easing';
import { laneStepOf } from '../../utils/editorCoords';
import { applyLayerTransform, type LayerOffset } from '../../utils/layers';
import { getWaveformPeaks, peakInRange } from '../../utils/waveform';
import {
  CHIP_H,
  computeFieldRect,
  EVENT_STYLE,
  FIELD_INNER_PAD_X,
  JUDGE_FRAC,
  NOTE_R,
  timeToBeat,
  WAVE_AMP_RATIO,
  WAVE_FILL,
  WAVE_FILL_PREVIEW,
  X_MIN,
  X_SPAN,
  type DrawCaches,
  type LiveNotePos,
  type MarqueeAnchor,
  type MarqueePointer,
  type MarqueeRect,
  type Tempo,
} from './types';

function drawNoteShape(
  ctx: CanvasRenderingContext2D,
  type: 'tap' | 'touch' | 'slide',
  px: number,
  py: number,
  color: string,
  selected: boolean,
  angle = 0,
) {
  ctx.save();
  ctx.translate(px, py);
  // Canvas positive rotation is clockwise; we keep +angle = clockwise and
  // align the 3D view to this convention (3D negates angle on rotation.z).
  ctx.rotate((angle * Math.PI) / 180);
  if (selected) {
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 14;
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0,0,0,0.5)';
  ctx.lineWidth = selected ? 2.5 : 1.5;
  if (type === 'touch') {
    ctx.beginPath();
    ctx.arc(0, 0, NOTE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (type === 'slide') {
    ctx.rotate(Math.PI / 4); // square → diamond, on top of the node angle
    ctx.fillRect(-NOTE_R * 0.85, -NOTE_R * 0.85, NOTE_R * 1.7, NOTE_R * 1.7);
    ctx.strokeRect(-NOTE_R * 0.85, -NOTE_R * 0.85, NOTE_R * 1.7, NOTE_R * 1.7);
  } else {
    ctx.fillRect(-NOTE_R, -NOTE_R, NOTE_R * 2, NOTE_R * 2);
    ctx.strokeRect(-NOTE_R, -NOTE_R, NOTE_R * 2, NOTE_R * 2);
  }
  ctx.restore();
}

export interface DrawEditor2DParams {
  ctx: CanvasRenderingContext2D;
  canvasWidth: number;
  canvasHeight: number;
  dpr: number;
  curTime: number;
  chart: ChartData;
  segs: Tempo;
  preview: boolean;
  vlineCount: number;
  pxPerBeat: number;
  snapSubdivision: number;
  showWaveform: boolean;
  dragLive: LiveNotePos | null;
  multiLive: Map<string, { x: number; y: number; beat: number }> | null;
  marqueeAnchor: MarqueeAnchor | null;
  marqueePointer: MarqueePointer | null;
  marqueeRectRef: { current: MarqueeRect | null };
  caches: DrawCaches;
  worldToPixel: (t: number, worldX: number, w: number, h: number, curTime: number) => { px: number; py: number };
  offAt: (layerId: string | undefined, beat: number) => LayerOffset;
}

export function drawEditor2DFrame(p: DrawEditor2DParams): void {
  const {
    ctx,
    canvasWidth: w,
    canvasHeight: h,
    dpr,
    curTime,
    chart,
    segs,
    preview,
    vlineCount,
    pxPerBeat,
    snapSubdivision,
    showWaveform,
    dragLive,
    multiLive,
    marqueeAnchor,
    marqueePointer,
    marqueeRectRef,
    caches,
    worldToPixel,
    offAt,
  } = p;
  const { bpm, offset, bpmlist, noteColor } = chart.metadata;

  ctx.save();
  ctx.scale(dpr, dpr);
  const cssW = w / dpr;
  const cssH = h / dpr;

  // Background (whole canvas). In preview mode the 2D editor sits ON TOP of
  // a live 3D viewport, so clear to transparent and paint only a *semi*
  // -transparent veil (real per-pixel alpha, canvas composited over the DOM)
  // instead of the opaque fill.
  if (preview) {
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = 'rgba(7,10,15,0.4)';
    ctx.fillRect(0, 0, cssW, cssH);
  } else {
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, cssW, cssH);
  }

  const field = computeFieldRect(cssW, cssH);
  // Clip drawing to the centered playfield
  ctx.save();
  ctx.beginPath();
  ctx.rect(field.left, field.top, field.width, field.height);
  ctx.clip();
  // Playfield background
  ctx.fillStyle = preview ? 'rgba(10,16,24,0.3)' : 'rgba(10,16,24,0.9)';
  ctx.fillRect(field.left, field.top, field.width, field.height);

  // Lane separators (vertical) — same inner inset as notes, so they align.
  ctx.lineWidth = 1;
  const vlines = Math.max(2, vlineCount | 0);
  const xStep = laneStepOf(vlines);
  for (let i = 0; i < vlines; i++) {
    const lx = X_MIN + i * xStep;
    const lx01 = (lx - X_MIN) / X_SPAN;
    const px = field.left + FIELD_INNER_PAD_X + lx01 * (field.width - FIELD_INNER_PAD_X * 2);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.moveTo(px, field.top);
    ctx.lineTo(px, field.top + field.height);
    ctx.stroke();
  }

  // Beat grid lines (horizontal) — derived from the pxPerBeat vertical scale.
  const fl = field.left + FIELD_INNER_PAD_X;
  const fw = field.width - FIELD_INNER_PAD_X * 2;
  const judgeY = field.top + field.height * JUDGE_FRAC;
  const curBeat = timeToBeat(curTime, segs);

  // ----- Audio waveform overlay (optional) -----
  if (showWaveform && globalAudio.isUsingRealAudio()) {
    const wbuf = globalAudio.getActiveBuffer();
    if (wbuf) {
      const wp = getWaveformPeaks(wbuf);
      const centreX = fl + fw / 2;
      const maxHalf = (fw / 2) * WAVE_AMP_RATIO;
      const fieldBottom = field.top + field.height;
      const rowTop = Math.floor(field.top);
      ctx.fillStyle = preview ? WAVE_FILL_PREVIEW : WAVE_FILL;
      let tHi = beatToSecondsMultiBpm(curBeat + (judgeY - rowTop) / pxPerBeat, bpm, offset, bpmlist);
      for (let py = rowTop; py < fieldBottom; py += 1) {
        const tLo = beatToSecondsMultiBpm(curBeat + (judgeY - (py + 1)) / pxPerBeat, bpm, offset, bpmlist);
        const amp = peakInRange(wp, tLo, tHi);
        tHi = tLo;
        if (amp <= 0) continue;
        const halfW = amp * maxHalf;
        ctx.fillRect(centreX - halfW, py, halfW * 2, 1.4);
      }
    }
  }

  const topBeat = curBeat + (judgeY - field.top) / pxPerBeat;
  const botBeat = curBeat + (judgeY - (field.top + field.height)) / pxPerBeat;
  const startBeat = Math.floor(Math.min(topBeat, botBeat)) - 1;
  const endBeat = Math.ceil(Math.max(topBeat, botBeat)) + 1;
  for (let b = startBeat; b <= endBeat; b += snapSubdivision) {
    const tb = beatToSecondsMultiBpm(b, bpm, offset, bpmlist);
    const py = worldToPixel(tb, 0, cssW, cssH, curTime).py;
    if (py < field.top - 2 || py > field.top + field.height + 2) continue;
    const isInteger = Number.isInteger(Math.round(b * 1000) / 1000);
    ctx.strokeStyle = isInteger ? 'rgba(120,200,255,0.2)' : 'rgba(120,200,255,0.1)';
    ctx.lineWidth = isInteger ? 1.2 : 0.6;
    ctx.beginPath();
    ctx.moveTo(fl, py);
    ctx.lineTo(fl + fw, py);
    ctx.stroke();
    if (isInteger && b >= 0) {
      ctx.fillStyle = 'rgba(150,210,255,0.5)';
      ctx.font = `${10 * dpr}px monospace`;
      ctx.fillText(`${Math.round(b)}`, fl + 4, py - 3);
    }
  }

  // Judgement line (current time) — sits at judgeY.
  ctx.strokeStyle = 'rgba(0,240,255,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(fl, judgeY);
  ctx.lineTo(fl + fw, judgeY);
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,240,255,0.10)';
  ctx.fillRect(fl, judgeY - 8, fw, 16);

  // Visible beat window for culling: only build/draw what's on screen.
  const CULL_MARGIN = 8;
  const winMin = Math.min(topBeat, botBeat) - CULL_MARGIN;
  const winMax = Math.max(topBeat, botBeat) + CULL_MARGIN;

  const multiPos = (id: string) => (multiLive ? multiLive.get(id) : undefined);
  type Item = { id: string; type: NoteData['type']; beat: number; x: number; color: string; angle: number };
  const items: Item[] = [];
  const slideChains: Array<{ id: string; type: NoteData['type']; color: string; pts: Array<{ x: number; beat: number; easing: EasingType }> }> = [];

  // ---- 可见音符窗口（二分）----
  const notes = chart.notes;
  if (caches.orderCache === null || caches.orderCache.notes !== notes) {
    const m = notes.length;
    const order = new Int32Array(m);
    for (let i = 0; i < m; i++) order[i] = i;
    order.sort((a, b) => notes[a].beat - notes[b].beat);
    let maxSpan = 0;
    for (let i = 0; i < m; i++) {
      const nds = notes[i].nodes;
      if (nds) {
        for (let k = 0; k < nds.length; k++) {
          const s = nds[k].beat - notes[i].beat;
          if (s > maxSpan) maxSpan = s;
        }
      }
    }
    caches.orderCache = { notes, order, maxSpan };
  }
  const order = caches.orderCache.order;
  const slideSpan = caches.orderCache.maxSpan;
  const loBeat = winMin - slideSpan;
  const hiBeat = winMax + slideSpan;
  let firstN = 0;
  let lastN = order.length;
  {
    let lo = 0;
    let hi = order.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[order[mid]].beat < loBeat) lo = mid + 1; else hi = mid; }
    firstN = lo;
    lo = firstN;
    hi = order.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[order[mid]].beat <= hiBeat) lo = mid + 1; else hi = mid; }
    lastN = lo;
  }

  const tmpPos = { x: 0, y: 0 };
  for (let _k = firstN; _k < lastN; _k++) {
    const n = notes[order[_k]];
    const color = n.color || noteColor;
    const headAngle = n.angle ?? 0;
    const mp = multiPos(n.id);
    const isLive = (dragLive != null && n.id === dragLive.id) || mp != null;
    const headXBase = mp ? mp.x : (dragLive != null && n.id === dragLive.id ? dragLive.x : n.x);
    const headYBase = mp ? mp.y : (dragLive != null && n.id === dragLive.id ? dragLive.y : n.y);
    const headBeat = mp ? mp.beat : (dragLive != null && n.id === dragLive.id ? dragLive.beat : n.beat);
    const headOff = offAt(n.layerId, headBeat);
    applyLayerTransform(headXBase, headYBase, headOff, tmpPos);
    const headX = tmpPos.x;
    let inView = isLive || (headBeat >= winMin && headBeat <= winMax);
    if (!inView && n.nodes && n.nodes.length > 0) {
      for (const nd of n.nodes) {
        if (nd.beat >= winMin && nd.beat <= winMax) { inView = true; break; }
      }
    }
    if (!inView) continue;
    items.push({ id: n.id, type: n.type, beat: headBeat, x: headX, color, angle: headAngle + headOff.angle });
    if (n.nodes && n.nodes.length > 0) {
      const pts = [
        { x: headX, beat: headBeat, easing: n.easing ?? 'linear' },
        ...n.nodes.map((nd, i) => {
          const childId = `${n.id}#${i + 1}`;
          const mc = multiPos(childId);
          const liveChild = dragLive != null && childId === dragLive.id ? dragLive : null;
          const cb = mc ? mc.beat : (liveChild ? liveChild.beat : nd.beat);
          const bx = mc ? mc.x : (liveChild ? liveChild.x : nd.x);
          const by = mc ? mc.y : (liveChild ? liveChild.y : nd.y);
          applyLayerTransform(bx, by, offAt(n.layerId, cb), tmpPos);
          return {
            x: tmpPos.x,
            beat: cb,
            easing: nd.easing ?? n.easing ?? 'linear',
          };
        }),
      ];
      slideChains.push({ id: n.id, type: n.type, color, pts });
      n.nodes.forEach((nd, k) => {
        const childId = `${n.id}#${k + 1}`;
        const mc = multiPos(childId);
        const liveChild = dragLive != null && childId === dragLive.id ? dragLive : null;
        const cb = mc ? mc.beat : (liveChild ? liveChild.beat : nd.beat);
        const bx = mc ? mc.x : (liveChild ? liveChild.x : nd.x);
        const by = mc ? mc.y : (liveChild ? liveChild.y : nd.y);
        const cOff = offAt(n.layerId, cb);
        applyLayerTransform(bx, by, cOff, tmpPos);
        items.push({
          id: childId,
          type: n.type,
          beat: cb,
          x: tmpPos.x,
          color,
          angle: (nd.angle ?? headAngle) + cOff.angle,
        });
      });
    }
  }

  // Slide connectors + playhead markers.
  const EASE_STEPS = 24;
  for (const chain of slideChains) {
    const pxPts = chain.pts.map((pt) => {
      const tb = beatToSecondsMultiBpm(pt.beat, bpm, offset, bpmlist);
      return worldToPixel(tb, pt.x, cssW, cssH, curTime);
    });
    const segPairs = chain.pts.map((pt) => easingXY(pt.easing ?? 'linear'));
    const isSlide = chain.type === 'slide';
    ctx.strokeStyle = chain.color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = isSlide ? 3 : 1.5;
    if (!isSlide) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let s = 0; s < pxPts.length - 1; s++) {
      const a = pxPts[s], b = pxPts[s + 1];
      const easeX = segPairs[s + 1].x;
      if (s === 0) ctx.moveTo(a.px, a.py);
      for (let k = 1; k <= EASE_STEPS; k++) {
        const tau = k / EASE_STEPS;
        const e = easeX(tau);
        const x = a.px + (b.px - a.px) * e;
        const y = a.py + (b.py - a.py) * tau;
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    ctx.fillStyle = chain.color;
    for (let s = 0; s < pxPts.length - 1; s++) {
      const a = pxPts[s], b = pxPts[s + 1];
      const tA = beatToSecondsMultiBpm(chain.pts[s].beat, bpm, offset, bpmlist);
      const tB = beatToSecondsMultiBpm(chain.pts[s + 1].beat, bpm, offset, bpmlist);
      const segDur = Math.max(1e-4, tB - tA);
      const tau = Math.min(1, Math.max(0, (curTime - tA) / segDur));
      if (tau <= 0 || tau >= 1) continue;
      const e = segPairs[s + 1].x(tau);
      const mx = a.px + (b.px - a.px) * e;
      const my = a.py + (b.py - a.py) * tau;
      ctx.beginPath();
      ctx.arc(mx, my, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ----- Event rail (right) -----
  const evts = chart.events;
  if (evts && evts.length > 0) {
    ctx.save();
    const railW = Math.max(14, FIELD_INNER_PAD_X - 6);
    const railX = field.left + field.width - railW - 2;
    const wTop = curBeat + (judgeY - field.top) / pxPerBeat;
    const wBot = curBeat + (judgeY - (field.top + field.height)) / pxPerBeat;
    const bLo = Math.min(wTop, wBot) - 1;
    const bHi = Math.max(wTop, wBot) + 1;
    const vis: Array<{ ev: EventData; py: number }> = [];
    for (const ev of evts) {
      if (ev.beat < bLo || ev.beat > bHi) continue;
      const tb = beatToSecondsMultiBpm(ev.beat, bpm, offset, bpmlist);
      const { py } = worldToPixel(tb, 0, cssW, cssH, curTime);
      if (py < field.top - 20 || py > field.top + field.height + 20) continue;
      vis.push({ ev, py });
    }
    vis.sort((a, b) => a.py - b.py);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawEventText = (ev: EventData, cx: number, cy: number) => {
      if (ev.eventType === 'speed_change') {
        ctx.fillStyle = '#e9d5ff';
        const sp = typeof ev.speed === 'number'
          ? (ev.speed % 1 === 0 ? ev.speed.toFixed(0) : ev.speed.toFixed(1))
          : '?';
        ctx.fillText('x' + sp, cx, cy);
      } else if (ev.eventType === 'note_color_change') {
        ctx.fillStyle = ev.noteColor || '#00f0ff';
        ctx.fillText('N', cx, cy);
      } else if (ev.eventType === 'bg_change') {
        const grd = ctx.createLinearGradient(cx - 7, cy, cx + 7, cy);
        grd.addColorStop(0, ev.gradientStart || '#050c1e');
        grd.addColorStop(1, ev.gradientEnd || '#1b072c');
        ctx.fillStyle = grd;
        ctx.fillText('B', cx, cy);
      } else if (ev.eventType === 'offset_change') {
        ctx.fillStyle = EVENT_STYLE.offset_change.solid;
        ctx.fillText('M', cx, cy);
      } else {
        ctx.fillStyle = '#fde047';
        ctx.fillText('T', cx, cy);
      }
    };

    let ci = 0;
    while (ci < vis.length) {
      let cj = ci + 1;
      while (cj < vis.length && vis[cj].py - vis[ci].py < CHIP_H) cj++;
      const n = cj - ci;
      for (let k = 0; k < n; k++) {
        const v = vis[ci + k];
        const st = EVENT_STYLE[v.ev.eventType] || EVENT_STYLE.bg_change;
        if (n === 1) {
          ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
          drawEventText(v.ev, railX + railW / 2, v.py);
        } else {
          const dx = (k - (n - 1) / 2) * Math.min(railW / n, 8);
          ctx.fillStyle = v.ev.eventType === 'text_display' ? '#fde047' : st.solid;
          ctx.beginPath();
          ctx.arc(railX + railW / 2 + dx, v.py, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ci = cj;
    }
    ctx.restore();
  }

  // Draw notes
  const selSnap = selectionStore.getSnapshot();
  const multiIds = selSnap.ids;
  if (caches.multiSetCache.ids !== multiIds) {
    caches.multiSetCache = { ids: multiIds, set: multiIds.length > 0 ? new Set(multiIds) : null };
  }
  const multiSet = caches.multiSetCache.set;
  let focusAnchorWritten = false;
  for (const it of items) {
    const tb = beatToSecondsMultiBpm(it.beat, bpm, offset, bpmlist);
    const { px, py } = worldToPixel(tb, it.x, cssW, cssH, curTime);
    if (py < field.top - 60 || py > field.top + field.height + 60) continue;
    const selected = it.id === selSnap.focus || (multiSet != null && multiSet.has(it.id));
    drawNoteShape(ctx, it.type, px, py, it.color, selected, it.angle);
    if (it.id === selSnap.focus) {
      noteAnchorStore.set('topdown', { id: it.id, x: px, y: py });
      focusAnchorWritten = true;
    }
  }
  if (!focusAnchorWritten) noteAnchorStore.set('topdown', null);

  // Marquee selection rectangle
  if (marqueeAnchor && marqueePointer) {
    const p0 = worldToPixel(marqueeAnchor.t0, marqueeAnchor.x0, cssW, cssH, curTime);
    marqueeRectRef.current = { x0: p0.px, y0: p0.py, x1: marqueePointer.px, y1: marqueePointer.py };
  } else {
    marqueeRectRef.current = null;
  }
  const mq = marqueeRectRef.current;
  if (mq) {
    const x = Math.min(mq.x0, mq.x1);
    const y = Math.min(mq.y0, mq.y1);
    const ww = Math.abs(mq.x1 - mq.x0);
    const hh = Math.abs(mq.y1 - mq.y0);
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(x, y, ww, hh);
    ctx.strokeRect(x, y, ww, hh);
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}
