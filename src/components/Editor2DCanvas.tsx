import { memo, useCallback, useEffect, useRef } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { usePropRefs } from '../hooks/usePropRefs';
import { liveDragStore } from '../stores/liveDragStore';
import { playheadStore } from '../stores/playheadStore';
import { qualityStore } from '../stores/qualityStore';
import { selectionStore } from '../stores/selectionStore';
import type { ChartData } from '../types/game';
import { beatToSecondsMultiBpm } from '../utils/beatTime';
import { createFrameGate } from '../utils/frameLimiter';
import { buildLayerTree, layerOffsetAt, type LayerOffset } from '../utils/layers';
import { drawEditor2DFrame } from './editor2d/drawEditor2D';
import {
  beatToSecondsLocal,
  buildSegments,
  computeFieldRect,
  FIELD_INNER_PAD_X,
  JUDGE_FRAC,
  timeToBeat,
  X_MIN,
  X_SPAN,
  type DragState,
  type DrawCaches,
  type LiveNotePos,
  type MarqueeAnchor,
  type MarqueePointer,
  type MarqueeRect,
} from './editor2d/types';
import { useEditor2DPointer } from './editor2d/useEditor2DPointer';
import type { EditorTool, MarqueeMode } from './VisualChartEditor';

interface Editor2DCanvasProps {
  chart: ChartData;
  gameTime: number;
  isPlaying: boolean;
  snapSubdivision: number;
  activeTool: EditorTool;
  /** 多选模式开启时，在画布空白处拖动变为框选而非移动时间轴。 */
  isMultiSelect: boolean;
  /** 框选合并方式。 */
  marqueeMode: MarqueeMode;
  /** Number of vertical grid lines (incl. both edges); sets X snap columns. */
  vlineCount: number;
  /** Vertical pixels between adjacent integer beats (横向 zoom for the time axis). */
  pxPerBeat: number;
  onPlaceNote: (x: number, y: number, beat: number) => { id: string; x: number; y: number; beat: number } | null;
  onMoveNote: (id: string, x: number, y: number, beat: number) => void;
  onSelectNote: (id: string | null) => void;
  onSeekBeat: (beat: number, opts?: { snap?: boolean }) => void;
  onStepBeat: (dir: 1 | -1) => void;
  onSelectNotes: (ids: string[] | null) => void;
  onMarqueeSelect: (hitIds: string[], mode: MarqueeMode) => void;
  onMoveNotes: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  preview?: boolean;
  showWaveform?: boolean;
  appFrameTickRef?: React.RefObject<(() => void) | null>;
  threeLoopActiveRef?: React.MutableRefObject<boolean>;
}

export const Editor2DCanvas: React.FC<Editor2DCanvasProps> = memo(({
  chart,
  gameTime,
  isPlaying,
  snapSubdivision,
  activeTool,
  isMultiSelect,
  marqueeMode,
  vlineCount,
  pxPerBeat,
  onPlaceNote,
  onMoveNote,
  onSelectNote,
  onSeekBeat,
  onStepBeat,
  onSelectNotes,
  onMarqueeSelect,
  onMoveNotes,
  preview = false,
  showWaveform = false,
  appFrameTickRef,
  threeLoopActiveRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const wrapRectRef = useRef<DOMRect | null>(null);
  const dirtyRef = useRef(true);
  const markDirty = useCallback(() => { dirtyRef.current = true; }, []);
  const previewRef = useRef(preview);

  const chartRef = useRef(chart);
  const segsRef = useRef(buildSegments(chart));
  useEffect(() => {
    segsRef.current = buildSegments(chart);
    dirtyRef.current = true;
  }, [chart]);

  useEffect(() => {
    dirtyRef.current = true;
  }, [gameTime, isPlaying, snapSubdivision, activeTool, isMultiSelect, marqueeMode, vlineCount, pxPerBeat, preview, showWaveform]);

  const snapRef = useRef(snapSubdivision);

  const layerTreeRef = useRef<{ chart: ChartData; tree: ReturnType<typeof buildLayerTree> } | null>(null);
  const getLayerTree = useCallback(() => {
    const c = chartRef.current;
    if (!layerTreeRef.current || layerTreeRef.current.chart !== c) {
      layerTreeRef.current = { chart: c, tree: buildLayerTree(c) };
    }
    return layerTreeRef.current.tree;
  }, []);

  /** 图层在「beat 拍处」的合成偏移（base → 屏幕 加上它）。 */
  const offAt = useCallback((layerId: string | undefined, beat: number): LayerOffset => {
    const tree = getLayerTree();
    const idx = (layerId ? tree.byId[layerId] : 0) ?? 0;
    const meta = chartRef.current.metadata;
    return layerOffsetAt(tree, idx, beatToSecondsMultiBpm(beat, meta.bpm, meta.offset || 0, meta.bpmlist));
  }, [getLayerTree]);

  const toolRef = useRef(activeTool);
  const isPlayingRef = useRef(isPlaying);
  const gameTimeRef = useRef(gameTime);

  const onPlaceRef = useRef(onPlaceNote);
  const onMoveRef = useRef(onMoveNote);
  const onSelectRef = useRef(onSelectNote);
  const onSeekRef = useRef(onSeekBeat);
  const onStepRef = useRef(onStepBeat);
  const onSelectNotesRef = useRef(onSelectNotes);
  const onMarqueeSelectRef = useRef(onMarqueeSelect);
  const onMoveNotesRef = useRef(onMoveNotes);

  const multiSelectRef = useRef(isMultiSelect);
  const marqueeModeRef = useRef<MarqueeMode>(marqueeMode);

  const dragLiveRef = useRef<LiveNotePos | null>(null);
  const commitMove = useCallback(() => {
    const m = dragLiveRef.current;
    if (m) onMoveRef.current(m.id, m.x, m.y, m.beat);
  }, []);

  const vlineRef = useRef(vlineCount);
  const pxPerBeatRef = useRef(pxPerBeat);
  const showWaveformRef = useRef(showWaveform);

  usePropRefs(
    {
      activeTool, isPlaying, gameTime,
      onPlaceNote, onMoveNote, onSelectNote, onSeekBeat, onStepBeat, onSelectNotes, onMarqueeSelect, onMoveNotes,
      isMultiSelect, marqueeMode,
      vlineCount, pxPerBeat, showWaveform,
      preview, chart, snapSubdivision,
    },
    {
      activeTool: toolRef, isPlaying: isPlayingRef, gameTime: gameTimeRef,
      preview: previewRef, chart: chartRef, snapSubdivision: snapRef,
      onPlaceNote: onPlaceRef, onMoveNote: onMoveRef, onSelectNote: onSelectRef, onSeekBeat: onSeekRef, onStepBeat: onStepRef,
      onSelectNotes: onSelectNotesRef, onMarqueeSelect: onMarqueeSelectRef, onMoveNotes: onMoveNotesRef,
      isMultiSelect: multiSelectRef, marqueeMode: marqueeModeRef,
      vlineCount: vlineRef, pxPerBeat: pxPerBeatRef, showWaveform: showWaveformRef,
    },
  );

  const dragRef = useRef<DragState | null>(null);
  const marqueeRectRef = useRef<MarqueeRect | null>(null);
  const marqueeAnchorRef = useRef<MarqueeAnchor | null>(null);
  const marqueePointerRef = useRef<MarqueePointer | null>(null);
  const multiLiveRef = useRef<Map<string, { x: number; y: number; beat: number }> | null>(null);

  /** Convert canvas pixel -> { time(sec), worldX } using beat-space + pxPerBeat. */
  const pixelToWorld = useCallback((px: number, py: number, w: number, h: number, curTime: number) => {
    const { left, width, top, height } = computeFieldRect(w, h);
    const fl = left + FIELD_INNER_PAD_X;
    const fw = width - FIELD_INNER_PAD_X * 2;
    const segs = segsRef.current;
    const curBeat = timeToBeat(curTime, segs);
    const judgeY = top + height * JUDGE_FRAC;
    const beat = curBeat + (judgeY - py) / pxPerBeatRef.current;
    const t = beatToSecondsLocal(beat, segs);
    const lx = Math.max(0, Math.min(1, (px - fl) / fw));
    const worldX = X_MIN + lx * X_SPAN;
    return { t, worldX };
  }, []);

  const worldToPixel = useCallback((t: number, worldX: number, w: number, h: number, curTime: number) => {
    const { left, width, top, height } = computeFieldRect(w, h);
    const fl = left + FIELD_INNER_PAD_X;
    const fw = width - FIELD_INNER_PAD_X * 2;
    const segs = segsRef.current;
    const curBeat = timeToBeat(curTime, segs);
    const judgeY = top + height * JUDGE_FRAC;
    const beat = timeToBeat(t, segs);
    const py = judgeY - (beat - curBeat) * pxPerBeatRef.current;
    const lx = (worldX - X_MIN) / X_SPAN;
    const px = fl + lx * fw;
    return { px, py };
  }, []);

  // ===== Render loop =====
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d', { desynchronized: true });
    if (!ctx) return;

    let raf = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const updateWrapRect = () => {
      wrapRectRef.current = wrap.getBoundingClientRect();
    };
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      wrapRectRef.current = r;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(r.width * dpr));
      canvas.height = Math.max(1, Math.floor(r.height * dpr));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      dirtyRef.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    window.addEventListener('scroll', updateWrapRect, { passive: true, capture: true });

    const caches: DrawCaches = {
      orderCache: null,
      multiSetCache: { ids: [], set: null },
    };
    const frameGate = createFrameGate();
    const unsubSel = selectionStore.subscribe(() => {
      dirtyRef.current = true;
    });
    /* 2D 编辑视图会停掉底层 GameCanvas/GameCanvas2D 的 loop（viewportActive=false），
     * 此时由 Editor2DCanvas 自己驱动 App 帧回调，保证 playheadStore / 拍数实时更新。 */
    if (threeLoopActiveRef) threeLoopActiveRef.current = true;

    const draw = (nowMs: number) => {
      raf = requestAnimationFrame(draw);
      /* preview=true 时底层 3D/2D 视口仍在跑并负责驱动 App tick，避免重复调用。 */
      if (!previewRef.current) appFrameTickRef?.current?.();
      const active = isPlayingRef.current || dragRef.current != null;
      if (!active && !dirtyRef.current) return;
      if (!frameGate(nowMs, qualityStore.getSnapshot().maxFps)) return;
      dirtyRef.current = false;
      const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
      drawEditor2DFrame({
        ctx,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        dpr,
        curTime,
        chart: chartRef.current,
        segs: segsRef.current,
        preview: previewRef.current,
        vlineCount: vlineRef.current,
        pxPerBeat: pxPerBeatRef.current,
        snapSubdivision: snapRef.current,
        showWaveform: showWaveformRef.current,
        dragLive: dragLiveRef.current,
        multiLive: multiLiveRef.current,
        marqueeAnchor: marqueeAnchorRef.current,
        marqueePointer: marqueePointerRef.current,
        marqueeRectRef,
        caches,
        worldToPixel,
        offAt,
      });
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      unsubSel();
      window.removeEventListener('scroll', updateWrapRect, { capture: true });
      liveDragStore.clear();
      if (threeLoopActiveRef) threeLoopActiveRef.current = false;
    };
  }, [worldToPixel, offAt, appFrameTickRef, threeLoopActiveRef]);

  const { onPointerDown, onPointerMove, onPointerUp } = useEditor2DPointer({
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
  });

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onStepRef.current(e.deltaY > 0 ? 1 : -1);
    };
    cv.addEventListener('wheel', onWheelNative, { passive: false });
    return () => cv.removeEventListener('wheel', onWheelNative);
  }, []);

  useEffect(() => playheadStore.subscribe(() => {
    dirtyRef.current = true;
    const a = marqueeAnchorRef.current;
    const pt = marqueePointerRef.current;
    const wrap = wrapRef.current;
    if (!a || !pt || !wrap) return;
    const r = wrapRectRef.current ?? wrap.getBoundingClientRect();
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
    const p0 = worldToPixel(a.t0, a.x0, r.width, r.height, curTime);
    marqueeRectRef.current = { x0: p0.px, y0: p0.py, x1: pt.px, y1: pt.py };
  }), [worldToPixel]);

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 touch-none"
        style={{ cursor: activeTool === 'select' ? 'pointer' : 'crosshair' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
});
