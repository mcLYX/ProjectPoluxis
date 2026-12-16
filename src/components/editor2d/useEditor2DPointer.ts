import type React from 'react';
import { globalAudio } from '../../audio/AudioManager';
import { liveDragStore } from '../../stores/liveDragStore';
import { selectionStore } from '../../stores/selectionStore';
import type { ChartData } from '../../types/game';
import { beatToSecondsMultiBpm } from '../../utils/beatTime';
import { clampPlaneX, clampPlaneY, roundCoord, snapLaneX } from '../../utils/editorCoords';
import { applyLayerTransform, unapplyLayerTransform, type LayerOffset } from '../../utils/layers';
import { shouldDeselectOnRightClick } from '../../utils/editorPointer';
import type { EditorTool, MarqueeMode } from '../VisualChartEditor';
import {
  computeFieldRect,
  FIELD_INNER_PAD_X,
  JUDGE_FRAC,
  NOTE_R,
  round9,
  snap,
  timeToBeat,
  X_MIN,
  X_SPAN,
  type DragState,
  type LiveNotePos,
  type MarqueeAnchor,
  type MarqueePointer,
  type MarqueeRect,
  type Tempo,
} from './types';

export interface UseEditor2DPointerParams {
  wrapRef: React.RefObject<HTMLDivElement | null>;
  wrapRectRef: React.RefObject<DOMRect | null>;
  markDirty: () => void;
  chartRef: React.RefObject<ChartData>;
  segsRef: React.RefObject<Tempo>;
  snapRef: React.RefObject<number>;
  toolRef: React.RefObject<EditorTool>;
  isPlayingRef: React.RefObject<boolean>;
  gameTimeRef: React.RefObject<number>;
  multiSelectRef: React.RefObject<boolean>;
  marqueeModeRef: React.RefObject<MarqueeMode>;
  vlineRef: React.RefObject<number>;
  pxPerBeatRef: React.RefObject<number>;
  onPlaceRef: React.RefObject<(x: number, y: number, beat: number) => { id: string; x: number; y: number; beat: number } | null>;
  onSelectRef: React.RefObject<(id: string | null) => void>;
  onSeekRef: React.RefObject<(beat: number, opts?: { snap?: boolean }) => void>;
  onMarqueeSelectRef: React.RefObject<(hitIds: string[], mode: MarqueeMode) => void>;
  onMoveNotesRef: React.RefObject<(positions: Array<{ id: string; x: number; y: number; beat: number }>) => void>;
  dragRef: React.RefObject<DragState | null>;
  dragLiveRef: React.RefObject<LiveNotePos | null>;
  marqueeRectRef: React.RefObject<MarqueeRect | null>;
  marqueeAnchorRef: React.RefObject<MarqueeAnchor | null>;
  marqueePointerRef: React.RefObject<MarqueePointer | null>;
  multiLiveRef: React.RefObject<Map<string, { x: number; y: number; beat: number }> | null>;
  commitMove: () => void;
  offAt: (layerId: string | undefined, beat: number) => LayerOffset;
  pixelToWorld: (px: number, py: number, w: number, h: number, curTime: number) => { t: number; worldX: number };
  worldToPixel: (t: number, worldX: number, w: number, h: number, curTime: number) => { px: number; py: number };
}

export function useEditor2DPointer(p: UseEditor2DPointerParams) {
  const {
    wrapRef,
    wrapRectRef,
    markDirty,
    chartRef,
    segsRef,
    snapRef,
    toolRef,
    isPlayingRef,
    gameTimeRef,
    multiSelectRef,
    marqueeModeRef,
    vlineRef,
    pxPerBeatRef,
    onPlaceRef,
    onSelectRef,
    onSeekRef,
    onMarqueeSelectRef,
    onMoveNotesRef,
    dragRef,
    dragLiveRef,
    marqueeRectRef,
    marqueeAnchorRef,
    marqueePointerRef,
    multiLiveRef,
    commitMove,
    offAt,
    pixelToWorld,
    worldToPixel,
  } = p;

  const getRect = () => wrapRectRef.current ?? wrapRef.current!.getBoundingClientRect();

  const hitTest = (px: number, py: number): { id: string; beat: number; x: number; y: number; bx: number; by: number; layerId?: string } | null => {
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
    const chart = chartRef.current;
    const r = getRect();
    const cssW = r.width;
    const cssH = r.height;
    const field = computeFieldRect(cssW, cssH);
    const fl = field.left + FIELD_INNER_PAD_X;
    const fw = field.width - FIELD_INNER_PAD_X * 2;
    const judgeY = field.top + field.height * JUDGE_FRAC;
    const pxPerBeat = pxPerBeatRef.current;
    const curBeat = timeToBeat(curTime, segsRef.current);
    const topBeat = curBeat + (judgeY - field.top) / pxPerBeat;
    const botBeat = curBeat + (judgeY - (field.top + field.height)) / pxPerBeat;
    const winMin = Math.min(topBeat, botBeat) - 4;
    const winMax = Math.max(topBeat, botBeat) + 4;
    type Hit = { id: string; beat: number; x: number; y: number; bx: number; by: number; layerId?: string; d: number };
    let best: Hit | null = null;
    const scr = { x: 0, y: 0 };
    const consider = (id: string, beat: number, bx: number, by: number, layerId?: string) => {
      if (beat < winMin || beat > winMax) return;
      const off = offAt(layerId, beat);
      applyLayerTransform(bx, by, off, scr);
      const ix = fl + ((scr.x - X_MIN) / X_SPAN) * fw;
      const iy = judgeY - (beat - curBeat) * pxPerBeat;
      const d = Math.hypot(ix - px, iy - py);
      if (d <= NOTE_R + 6 && (!best || d < best.d)) {
        best = { id, beat, x: scr.x, y: scr.y, bx, by, layerId, d };
      }
    };
    for (const n of chart.notes) {
      consider(n.id, n.beat, n.x, n.y, n.layerId);
      if (n.nodes) {
        for (let i = 0; i < n.nodes.length; i++) {
          const nd = n.nodes[i];
          consider(`${n.id}#${i + 1}`, nd.beat, nd.x, nd.y, n.layerId);
        }
      }
    }
    if (!best) return null;
    const hit: Hit = best;
    return { id: hit.id, beat: hit.beat, x: hit.x, y: hit.y, bx: hit.bx, by: hit.by, layerId: hit.layerId };
  };

  const getPos = (e: React.PointerEvent) => {
    const r = getRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top, w: r.width, h: r.height };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    markDirty();
    if (shouldDeselectOnRightClick(e.button, true, toolRef.current)) {
      e.preventDefault();
      dragRef.current = null;
      marqueeRectRef.current = null;
      marqueeAnchorRef.current = null;
      marqueePointerRef.current = null;
      onSelectRef.current(null);
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const { px, py, w, h } = getPos(e);
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
    const { bpm, offset, bpmlist } = chartRef.current.metadata;

    const hit = hitTest(px, py);
    const tool = toolRef.current;

    if (tool === 'select' || (tool !== 'quick-create' && multiSelectRef.current && hit)) {
      const isMulti = multiSelectRef.current;
      if (hit) {
        if (isMulti) {
          const alreadySelected = selectionStore.getSnapshot().ids.includes(hit.id);
          if (alreadySelected) {
            const selSet = new Set(selectionStore.getSnapshot().ids);
            const snapshot: Array<{ id: string; beat: number; x: number; y: number; scrX: number; scrY: number; layerId?: string }> = [];
            const snapUnit = (id: string, beat: number, bx: number, by: number, layerId?: string) => {
              const o = offAt(layerId, beat);
              const scr = { x: 0, y: 0 };
              applyLayerTransform(bx, by, o, scr);
              snapshot.push({ id, beat, x: bx, y: by, scrX: scr.x, scrY: scr.y, layerId });
            };
            for (const n of chartRef.current.notes) {
              if (selSet.has(n.id)) snapUnit(n.id, n.beat, n.x, n.y, n.layerId);
              if (n.nodes) {
                n.nodes.forEach((nd, i) => {
                  const cid = `${n.id}#${i + 1}`;
                  if (selSet.has(cid)) snapUnit(cid, nd.beat, nd.x, nd.y, n.layerId);
                });
              }
            }
            const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
            const hitSec = beatToSecondsMultiBpm(hit.beat, bpm, offset, bpmlist);
            dragRef.current = {
              id: hit.id, isNew: false, isScrub: false, isMarquee: false, isMultiDrag: true,
              offBeat: t - hitSec, offX: worldX - hit.x, y0: hit.y, moved: false,
              multiSnapshot: snapshot, multiGrabId: hit.id, multiGrabBaseId: hit.id,
            };
            const grabPos = snapshot.find((s) => s.id === hit.id) ?? snapshot[0];
            if (grabPos) liveDragStore.set({ id: grabPos.id, x: grabPos.x, y: grabPos.y, beat: grabPos.beat });
          } else {
            onSelectRef.current(hit.id);
          }
        } else {
          const wasSelected = selectionStore.getSnapshot().ids.includes(hit.id);
          onSelectRef.current(hit.id);
          const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
          const hitSec = beatToSecondsMultiBpm(hit.beat, bpm, offset, bpmlist);
          dragRef.current = {
            id: hit.id, isNew: false, isScrub: false, isMarquee: false, isMultiDrag: false,
            offBeat: t - hitSec, offX: worldX - hit.x, y0: hit.by, moved: false,
            layerId: hit.layerId, deselectOnClick: wasSelected,
          };
          dragLiveRef.current = { id: hit.id, x: hit.bx, y: hit.by, beat: hit.beat };
        }
      } else {
        const fr = computeFieldRect(w, h);
        const inField = px >= fr.left && px <= fr.left + fr.width;
        if (isMulti && inField) {
          const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
          dragRef.current = { id: null, isNew: false, isScrub: false, isMarquee: true, isMultiDrag: false, offBeat: 0, offX: 0, y0: 0, moved: false };
          marqueeAnchorRef.current = { t0: t, x0: worldX };
          marqueePointerRef.current = { px, py };
          marqueeRectRef.current = { x0: px, y0: py, x1: px, y1: py };
        } else {
          onSelectRef.current(null);
          dragRef.current = {
            id: null, isNew: false, isScrub: true, isMarquee: false, isMultiDrag: false,
            offBeat: 0, offX: 0, y0: 0, moved: false,
            scrubStartBeat: timeToBeat(curTime, segsRef.current), scrubStartPy: py,
          };
        }
      }
      return;
    }

    if (tool !== 'quick-create' && hit) {
      const wasSelected = selectionStore.getSnapshot().ids.includes(hit.id);
      onSelectRef.current(hit.id);
      const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
      const hitSec = beatToSecondsMultiBpm(hit.beat, bpm, offset, bpmlist);
      dragRef.current = {
        id: hit.id, isNew: false, isScrub: false, isMarquee: false, isMultiDrag: false,
        offBeat: t - hitSec, offX: worldX - hit.x, y0: hit.by, scrY0: hit.y, moved: false,
        layerId: hit.layerId, deselectOnClick: wasSelected,
      };
      dragLiveRef.current = { id: hit.id, x: hit.bx, y: hit.by, beat: hit.beat };
      return;
    }

    // Placement tools
    const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
    const beat = round9(snap(timeToBeat(t, segsRef.current), snapRef.current));
    const x = roundCoord(clampPlaneX(snapLaneX(worldX, vlineRef.current)));
    const placed = onPlaceRef.current(x, 0, beat);
    if (placed) {
      const headId = placed.id.split('#')[0];
      const pn = chartRef.current.notes.find((n) => n.id === headId);
      dragRef.current = {
        id: placed.id, isNew: true, isScrub: false, isMarquee: false, isMultiDrag: false,
        offBeat: 0, offX: 0, y0: placed.y, moved: false,
        isPlacing: true, placeStartPy: py, placeY: placed.y, placeX: placed.x, placeBeat: placed.beat,
        placeLayerId: pn?.layerId, placeScrX: x,
      };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { px, py, w, h } = getPos(e);
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;

    if (drag.isScrub) {
      const pxPerBeat = pxPerBeatRef.current;
      const startPy = drag.scrubStartPy ?? py;
      const startBeat = drag.scrubStartBeat ?? timeToBeat(curTime, segsRef.current);
      const targetBeat = roundCoord(startBeat + (py - startPy) / pxPerBeat);
      drag.lastScrubBeat = targetBeat;
      onSeekRef.current(targetBeat, { snap: false });
      drag.moved = true;
      return;
    }

    if (drag.isPlacing && drag.id) {
      const dy = py - (drag.placeStartPy ?? py);
      const DEAD_ZONE = 15;
      const PX_PER_STEP = 20;
      const effDy = dy > 0 ? Math.max(0, dy - DEAD_ZONE) : Math.min(0, dy + DEAD_ZONE);
      const steps = -Math.trunc(effDy / PX_PER_STEP);
      const placeBeat = drag.placeBeat ?? 0;
      const off = offAt(drag.placeLayerId, placeBeat);
      const targetScrY = clampPlaneY(steps * 0.1);
      const basePos = { x: 0, y: 0 };
      unapplyLayerTransform(drag.placeScrX ?? 0, targetScrY, off, basePos);
      const bx = roundCoord(basePos.x);
      const by = roundCoord(basePos.y);
      if (by !== drag.placeY || bx !== drag.placeX) {
        drag.placeX = bx;
        drag.placeY = by;
        drag.moved = true;
        dragLiveRef.current = { id: drag.id, x: bx, y: by, beat: placeBeat };
        liveDragStore.set({ id: drag.id, x: bx, y: by, beat: placeBeat });
      }
      return;
    }

    if (drag.isMarquee) {
      const a = marqueeAnchorRef.current;
      const pt = marqueePointerRef.current;
      if (a && pt) {
        pt.px = px;
        pt.py = py;
        const p0 = worldToPixel(a.t0, a.x0, w, h, curTime);
        marqueeRectRef.current = { x0: p0.px, y0: p0.py, x1: px, y1: py };
      }
      drag.moved = true;
      return;
    }

    if (drag.isMultiDrag && drag.multiSnapshot) {
      const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
      const grabBeat = round9(snap(timeToBeat(t - drag.offBeat, segsRef.current), snapRef.current));
      const grabX = round9(clampPlaneX(snapLaneX(worldX - drag.offX, vlineRef.current)));
      const grabSnap = drag.multiSnapshot.find((s) => s.id === drag.multiGrabId);
      if (!grabSnap) return;
      const dBeat = grabBeat - grabSnap.beat;
      const dx = grabX - grabSnap.scrX;
      drag.moved = true;
      const liveMap = new Map<string, { x: number; y: number; beat: number }>();
      const basePos = { x: 0, y: 0 };
      for (const s of drag.multiSnapshot) {
        const nb = s.beat + dBeat;
        unapplyLayerTransform(clampPlaneX(s.scrX + dx), s.scrY, offAt(s.layerId, nb), basePos);
        liveMap.set(s.id, { x: roundCoord(basePos.x), y: roundCoord(basePos.y), beat: nb });
      }
      multiLiveRef.current = liveMap;
      const grabPos = drag.multiGrabId ? liveMap.get(drag.multiGrabId) : undefined;
      if (grabPos && drag.multiGrabId) {
        liveDragStore.set({ id: drag.multiGrabId, x: grabPos.x, y: grabPos.y, beat: grabPos.beat });
      }
      return;
    }

    if (!drag.id) return;
    const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
    const beat = round9(snap(timeToBeat(t - drag.offBeat, segsRef.current), snapRef.current));
    const targetScrX = clampPlaneX(snapLaneX(worldX - drag.offX, vlineRef.current));
    const off = offAt(drag.layerId, beat);
    const basePos = { x: 0, y: 0 };
    unapplyLayerTransform(targetScrX, drag.scrY0 ?? drag.y0, off, basePos);
    const x = roundCoord(basePos.x);
    const y = roundCoord(basePos.y);
    drag.moved = true;
    dragLiveRef.current = { id: drag.id, x, y, beat };
    liveDragStore.set({ id: drag.id, x, y, beat });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    const drag = dragRef.current;

    if (drag && drag.isScrub) {
      if (drag.moved && drag.lastScrubBeat != null) {
        onSeekRef.current(drag.lastScrubBeat, { snap: true });
      }
      dragRef.current = null;
      return;
    }

    if (drag && drag.isMarquee && marqueeAnchorRef.current) {
      {
        const a = marqueeAnchorRef.current;
        const pt = marqueePointerRef.current;
        const wrapEl = wrapRef.current!;
        const rect = wrapEl.getBoundingClientRect();
        const now = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
        const p0 = worldToPixel(a.t0, a.x0, rect.width, rect.height, now);
        marqueeRectRef.current = {
          x0: p0.px, y0: p0.py,
          x1: pt ? pt.px : p0.px, y1: pt ? pt.py : p0.py,
        };
      }
      const r = marqueeRectRef.current;
      if (!r) {
        marqueeAnchorRef.current = null;
        marqueePointerRef.current = null;
        dragRef.current = null;
        return;
      }
      const x0 = Math.min(r.x0, r.x1);
      const x1 = Math.max(r.x0, r.x1);
      const y0 = Math.min(r.y0, r.y1);
      const y1 = Math.max(r.y0, r.y1);
      if (drag.moved && x1 - x0 > 3 && y1 - y0 > 3) {
        const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
        const chart = chartRef.current;
        const rect = getRect();
        const cssW = rect.width;
        const cssH = rect.height;
        const field = computeFieldRect(cssW, cssH);
        const fl = field.left + FIELD_INNER_PAD_X;
        const fw = field.width - FIELD_INNER_PAD_X * 2;
        const judgeY = field.top + field.height * JUDGE_FRAC;
        const pxPerBeat = pxPerBeatRef.current;
        const curBeat = timeToBeat(curTime, segsRef.current);
        const topBeat = curBeat + (judgeY - field.top) / pxPerBeat;
        const botBeat = curBeat + (judgeY - (field.top + field.height)) / pxPerBeat;
        const winMin = Math.min(topBeat, botBeat) - 4;
        const winMax = Math.max(topBeat, botBeat) + 4;
        const hitIds: string[] = [];
        const tmpScr = { x: 0, y: 0 };
        for (const n of chart.notes) {
          if (n.beat >= winMin && n.beat <= winMax) {
            applyLayerTransform(n.x, n.y, offAt(n.layerId, n.beat), tmpScr);
            const ix = fl + ((tmpScr.x - X_MIN) / X_SPAN) * fw;
            const iy = judgeY - (n.beat - curBeat) * pxPerBeat;
            if (ix >= x0 && ix <= x1 && iy >= y0 && iy <= y1) hitIds.push(n.id);
          }
          if (n.nodes) {
            for (let k = 0; k < n.nodes.length; k++) {
              const nd = n.nodes[k];
              if (nd.beat < winMin || nd.beat > winMax) continue;
              applyLayerTransform(nd.x, nd.y, offAt(n.layerId, nd.beat), tmpScr);
              const cx = fl + ((tmpScr.x - X_MIN) / X_SPAN) * fw;
              const cy = judgeY - (nd.beat - curBeat) * pxPerBeat;
              if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) hitIds.push(`${n.id}#${k + 1}`);
            }
          }
        }
        if (hitIds.length > 0) {
          onMarqueeSelectRef.current(hitIds, marqueeModeRef.current);
        }
      }
      marqueeRectRef.current = null;
      marqueeAnchorRef.current = null;
      marqueePointerRef.current = null;
      dragRef.current = null;
      return;
    }

    if (drag && drag.isMultiDrag && drag.multiSnapshot) {
      if (drag.moved) {
        const liveMap = multiLiveRef.current;
        if (liveMap) {
          const grabLive = drag.multiGrabId ? liveMap.get(drag.multiGrabId) : undefined;
          const dBeat = grabLive ? round9(snap(grabLive.beat, snapRef.current)) - grabLive.beat : 0;
          const positions: Array<{ id: string; x: number; y: number; beat: number }> = [];
          for (const [id, pos] of liveMap) positions.push({ id, x: pos.x, y: pos.y, beat: round9(pos.beat + dBeat) });
          if (positions.length > 0) onMoveNotesRef.current(positions);
        }
        multiLiveRef.current = null;
        liveDragStore.clear();
      } else {
        multiLiveRef.current = null;
        liveDragStore.clear();
        if (drag.multiGrabBaseId) onSelectRef.current(drag.multiGrabBaseId);
      }
      dragRef.current = null;
      return;
    }

    if (dragLiveRef.current) {
      if (drag && drag.deselectOnClick && !drag.moved) {
        dragLiveRef.current = null;
        liveDragStore.clear();
        onSelectRef.current(null);
      } else {
        const m = dragLiveRef.current;
        dragLiveRef.current = { ...m, beat: round9(snap(m.beat, snapRef.current)) };
        commitMove();
        dragLiveRef.current = null;
        liveDragStore.clear();
      }
    }
    dragRef.current = null;
  };

  return { onPointerDown, onPointerMove, onPointerUp };
}
