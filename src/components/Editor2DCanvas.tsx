import { useCallback, useEffect, useRef } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../utils/beatTime';
import { easingXY } from '../utils/easing';
import { getWaveformPeaks, peakInRange } from '../utils/waveform';
import type { ChartData, NoteData, EasingType, EventType, EventData } from '../types/game';
import type { EditorTool, MarqueeMode } from './VisualChartEditor';
import { liveDragStore } from '../liveDragStore';
import { noteAnchorStore } from '../noteAnchorStore';
import { usePropRefs } from '../hooks/usePropRefs';
import { selectionStore } from '../selectionStore';
import { playheadStore } from '../playheadStore';
import { buildLayerTree, layerOffsetAt } from '../utils/layers';
import { shouldDeselectOnRightClick } from '../utils/editorPointer';
import { NOTE_X_RANGE } from '../types/game';
import {
  clampPlaneX, clampDisplayToBaseX, clampDisplayToBaseY, snapLaneX, laneStepOf, roundCoord,
} from '../utils/editorCoords';

/** 判定平面世界 X 范围（权威源 types/game.NOTE_X_RANGE）。屏幕坐标钳制同用它。 */
const X_MIN = -NOTE_X_RANGE;
const X_MAX = NOTE_X_RANGE;
const X_SPAN = X_MAX - X_MIN;
/** Round to at most 9 decimal places to avoid floating-point jitter in coords/beats. */
const round9 = (v: number) => Math.round(v * 1000000000) / 1000000000;
const NOTE_R = 11;
/** Fraction of the canvas width used by the centered playfield. */
const FIELD_WIDTH_RATIO = 0.62;
/** Horizontal inner padding (px) so edge notes (x = ±2.4) aren't clipped. */
const FIELD_INNER_PAD_X = 30;
/** Vertical position of the judgement line (fraction of field height from top).
 *  More room above for upcoming (future) notes. */
const JUDGE_FRAC = 0.8;
/** 事件标记高度（px）。同时作为聚类阈值：像素间距小于此值即视为「同一/极近时刻」。 */
const CHIP_H = 14;
/** 事件轨配色 —— 与侧栏「事件」分区的按钮配色保持一致（紫/琥珀/青/绿），
 *  便于在画布与侧栏之间对照。 */
const EVENT_STYLE: Record<EventType, { fill: string; stroke: string; line: string; label: string; band: string; solid: string }> = {
  speed_change: {
    fill: 'rgba(192,132,252,0.20)', stroke: 'rgba(192,132,252,0.85)',
    line: 'rgba(192,132,252,0.10)', label: '#e9d5ff', band: 'rgba(192,132,252,0.10)',
    solid: '#c084fc',
  },
  text_display: {
    fill: 'rgba(251,191,36,0.20)', stroke: 'rgba(251,191,36,0.85)',
    line: 'rgba(251,191,36,0.10)', label: '#fde68a', band: 'rgba(251,191,36,0.12)',
    solid: '#fbbf24',
  },
  note_color_change: {
    fill: 'rgba(34,211,238,0.18)', stroke: 'rgba(34,211,238,0.85)',
    line: 'rgba(34,211,238,0.10)', label: '#a5f3fc', band: 'rgba(34,211,238,0.10)',
    solid: '#22d3ee',
  },
  bg_change: {
    fill: 'rgba(52,211,153,0.18)', stroke: 'rgba(52,211,153,0.85)',
    line: 'rgba(52,211,153,0.10)', label: '#a7f3d0', band: 'rgba(52,211,153,0.10)',
    solid: '#34d399',
  },
  offset_change: {
    fill: 'rgba(244,114,182,0.18)', stroke: 'rgba(244,114,182,0.85)',
    line: 'rgba(244,114,182,0.10)', label: '#fbcfe8', band: 'rgba(244,114,182,0.10)',
    solid: '#f472b6',
  },
};
/** Full-scale waveform amplitude (1.0) reaches this fraction of the playfield's
 *  half-width, so the loudest peaks never actually touch the field edges. */
const WAVE_AMP_RATIO = 0.618;
/** Waveform fill. Kept translucent so grid lines / notes drawn afterwards stay
 *  legible; dimmer in preview mode, where the 3D stage shows through behind. */
const WAVE_FILL = 'rgba(130,205,255,0.15)';
const WAVE_FILL_PREVIEW = 'rgba(130,205,255,0.1)';

interface Editor2DCanvasProps {
  chart: ChartData;
  gameTime: number;
  isPlaying: boolean;
  snapSubdivision: number;
  activeTool: EditorTool;
  /* 选中态（`selectedNoteId` / `selectedNoteIds`）**不再是 prop**：与
   * GameCanvas / GameCanvas2D 一致，直接读模块级 `selectionStore`。
   * `isMultiSelect` 是交互模式而非选中数据，仍走 prop。 */
  /** 多选模式开启时，在画布空白处拖动变为框选而非移动时间轴。 */
  isMultiSelect: boolean;

  /** 框选合并方式。 */
  marqueeMode: MarqueeMode;
  /** Number of vertical grid lines (incl. both edges); sets X snap columns. */
  vlineCount: number;
  /** Vertical pixels between adjacent integer beats (横向 zoom for the time axis). */
  pxPerBeat: number;
  /** Place a note. Returns the placed note/child id and its actual x/y/beat
   *  (after DSL) — or null on failure. y defaults to 0 in 2D but can be
   *  adjusted by dragging vertically immediately after placing. */
  onPlaceNote: (x: number, y: number, beat: number) => { id: string; x: number; y: number; beat: number } | null;
  /** Move/resize a note or slide child node. beat may be undefined to keep it. */
  onMoveNote: (id: string, x: number, y: number, beat: number) => void;
  onSelectNote: (id: string | null) => void;
  /** Seek the playhead to `beat`. `opts.snap === false` seeks WITHOUT beat snapping
   *  (used while drag-scrubbing; the snap is applied once on release). */
  onSeekBeat: (beat: number, opts?: { snap?: boolean }) => void;
  /**
   * 时间步进（滚轮）：与侧栏 ▲/▼、透视视口滚轮共用同一实现 —— 先暂停预览播放，
   * 再按吸附格前后跳一格。拖拽 / 点击进度条不走这里，所以不会暂停。
   */
  onStepBeat: (dir: 1 | -1) => void;
  /** 覆盖式设置多选集合（null = 清空）。 */
  onSelectNotes: (ids: string[] | null) => void;
  /** 按当前 marqueeMode 合并框选命中的 note id 到多选集合。 */
  onMarqueeSelect: (hitIds: string[], mode: MarqueeMode) => void;
  /** 多选批量移动：写入一组绝对位置（头节点与子节点 id 均可）。 */
  onMoveNotes: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  /** Preview mode: the 2D editor overlays a live 3D viewport, so its background
   *  must be semi-transparent (not opaque) to let the 3D show through. */
  preview?: boolean;
  /** Overlay a semi-transparent waveform of the loaded audio. Only has an
   *  effect when a real audio file is loaded (see AudioManager.isUsingRealAudio)
   *  — the built-in synthesizer produces no sample data to draw. */
  showWaveform?: boolean;
}

/* Beat <-> chart-time conversion. Both directions delegate to the shared
 * implementation in beatTime.ts — this file used to carry its own segment
 * walker, which was a third copy of the same maths and drifted from the
 * canonical one. `Tempo` is just the metadata slice they need, cached in a ref
 * so it only changes when the chart's tempo map does. */
type Tempo = { bpm: number; offset: number; bpmlist?: ChartData['metadata']['bpmlist'] };

function buildSegments(chart: ChartData): Tempo {
  const { bpm, offset, bpmlist } = chart.metadata;
  return { bpm, offset: offset || 0, bpmlist };
}

function timeToBeat(t: number, tempo: Tempo): number {
  return secondsToBeatMultiBpm(t, tempo.bpm, tempo.offset, tempo.bpmlist);
}

function beatToSecondsLocal(beat: number, tempo: Tempo): number {
  return beatToSecondsMultiBpm(beat, tempo.bpm, tempo.offset, tempo.bpmlist);
}

function snap(v: number, step: number): number {
  return Math.round(v / step) * step;
}

export const Editor2DCanvas: React.FC<Editor2DCanvasProps> = ({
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
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Read in the rAF draw loop without re-subscribing it on every toggle.
  const previewRef = useRef(preview);

  const chartRef = useRef(chart);
  // 派生值（由 chart 计算），不是纯 prop→ref 镜像 —— 保留独立 effect。
  const segsRef = useRef(buildSegments(chart));
  useEffect(() => {
    segsRef.current = buildSegments(chart);
  }, [chart]);

  const snapRef = useRef(snapSubdivision);

  // —— 屏幕坐标（所见即所得）——
  // 2D 俯视画布的渲染 / 命中 / 拖拽 / 放置全部在**屏幕坐标**（base + 该单位自己
  // 时刻的图层合成偏移）上进行；liveDragStore 与各 on* 回调仍提交 **base**
  // （= 屏幕 − 偏移），与侧栏面板的 coordFrame 换算（toFrameX）约定一致。
  // 偏移按每个单位自己的 beat 采样（与 3D 编辑器/侧栏面板同规）。
  const layerTreeRef = useRef<{ chart: ChartData; tree: ReturnType<typeof buildLayerTree> } | null>(null);
  const getLayerTree = () => {
    const c = chartRef.current;
    if (!layerTreeRef.current || layerTreeRef.current.chart !== c) {
      layerTreeRef.current = { chart: c, tree: buildLayerTree(c) };
    }
    return layerTreeRef.current.tree;
  };
  /** 图层在「beat 拍处」的合成偏移（base → 屏幕 加上它）。 */
  const offAt = (layerId: string | undefined, beat: number): { x: number; y: number } => {
    const tree = getLayerTree();
    const idx = (layerId ? tree.byId[layerId] : 0) ?? 0;
    const meta = chartRef.current.metadata;
    return layerOffsetAt(tree, idx, beatToSecondsMultiBpm(beat, meta.bpm, meta.offset || 0, meta.bpmlist));
  };
  // 屏幕坐标 X 钳制统一走 utils/editorCoords.clampPlaneX（唯一权威实现）。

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

  // Live-drag override: while a note is being dragged we keep its position in
  // a ref and let the canvas draw loop render it every frame — this gives
  // real-time visual feedback WITHOUT re-rendering the React tree (which, with
  // ~2000 notes, is far too expensive to do at 60–120Hz, especially on Android
  // Chromium). State is committed (throttled) so the side panel stays roughly
  // in sync, and final-committed on pointer up.
  const dragLiveRef = useRef<{ id: string; x: number; y: number; beat: number } | null>(null);
  const lastCommitRef = useRef(0);
  const commitMove = useCallback(() => {
    const m = dragLiveRef.current;
    if (m) onMoveRef.current(m.id, m.x, m.y, m.beat);
  }, []);

  const vlineRef = useRef(vlineCount);
  const pxPerBeatRef = useRef(pxPerBeat);
  const showWaveformRef = useRef(showWaveform);

  /* C 类统一：所有**纯** prop→ref 镜像改走 usePropRefs，与 GameCanvas 同一机制。
   * 原先是在渲染阶段直接 `ref.current = prop` —— React 不推荐在渲染期读写 ref
   * （并发渲染下被丢弃的渲染同样会留下副作用），且与 GameCanvas 的写法不一致。
   * 初始值仍由上面的 `useRef(prop)` 提供，故首帧（含首次 draw）无需等 effect。 */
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

  // Drag state
  const dragRef = useRef<{
    id: string | null;
    isNew: boolean;
    isScrub: boolean;
    isMarquee: boolean;
    isMultiDrag: boolean;
    offBeat: number;
    offX: number;
    y0: number;
    moved: boolean;
    /** 单选：这次按下点在了已选中音符上（松手未拖动即取消选中）。 */
    deselectOnClick?: boolean;
    /** Scrub: last (unsnapped) target beat reported during the drag; snapped on release. */
    lastScrubBeat?: number;
    /** Scrub: 按下时的拍数与像素 y —— 拖动按**总位移**映射（绝对），不逐帧累加，
     *  否则 React 提交延迟会让实际滚动幅度小于手指位移（"不跟手"）。 */
    scrubStartBeat?: number;
    scrubStartPy?: number;
    /** 被拖单位所属图层 id（单点拖拽提交时按新 beat 反解偏移用）。 */
    layerId?: string;
    /** Multi-drag: snapshot of all selected units at drag start.
     *  x/y 为 base；ox 为该单位自己 beat 的图层偏移（屏幕 = x + ox）。 */
    multiSnapshot?: Array<{ id: string; beat: number; x: number; y: number; ox: number }>;
    /** Multi-drag: the grabbed note's id (child id may be grabbed; used for delta). */
    multiGrabId?: string;
    /** Multi-drag: base (head) id of the grabbed note — used to toggle selection off. */
    multiGrabBaseId?: string;
    /** Placing mode: the just-placed note can be vertically dragged to adjust Y
     *  before releasing. */
    isPlacing?: boolean;
    /** Y-adjust: pointer Y at placement start (pixels). */
    placeStartPy?: number;
    /** Y-adjust: current applied Y value (world units). */
    placeY?: number;
    /** Y-adjust: original X (world units) of the placed note — kept constant. */
    placeX?: number;
    /** Y-adjust: original beat of the placed note — kept constant. */
    placeBeat?: number;
    /** Y-adjust: placed note's layer offset.y（屏幕 y 钳制用）。 */
    placeOy?: number;
  } | null>(null);

  /** Current marquee rectangle in CSS pixels (for drawing during drag). */
  const marqueeRectRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /**
   * 框选**起点角**锚定在时间轴（time + worldX），**拖动角**就是鼠标当前的像素位置。
   *
   * 两者坐标系不同是刻意的：
   * - 起点锚在时间轴 → 拖框时滚轮步进，起点跟着内容一起移动，能"边滚边扩范围"；
   * - 拖动角跟鼠标 → 那一角始终压在指针下（滚轮时指针不动，框因此是"拉开"而不是
   *   整体平移）。
   */
  const marqueeAnchorRef = useRef<{ t0: number; x0: number } | null>(null);
  /** 框选拖动角的当前像素位置（指针不动时保持不动，见上面的坐标说明）。 */
  const marqueePointerRef = useRef<{ px: number; py: number } | null>(null);

  /** Multi-drag live positions: id (head or child "head#i") -> absolute position.
   *  Read by the render loop for real-time drawing; committed once on release. */
  const multiLiveRef = useRef<Map<string, { x: number; y: number; beat: number }> | null>(null);

  /** Compute the centered playfield rect in CSS pixels. */
  const fieldRect = useCallback((w: number, h: number) => {
    const fieldW = Math.max(120, Math.min(w, w * FIELD_WIDTH_RATIO));
    const left = (w - fieldW) / 2;
    return { left, width: fieldW, top: 0, height: h };
  }, []);

  /** Convert canvas pixel -> { time(sec), worldX } using beat-space + pxPerBeat. */
  const pixelToWorld = useCallback((px: number, py: number, w: number, h: number, curTime: number) => {
    const { left, width, top, height } = fieldRect(w, h);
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
  }, [fieldRect]);

  const worldToPixel = useCallback((t: number, worldX: number, w: number, h: number, curTime: number) => {
    const { left, width, top, height } = fieldRect(w, h);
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
  }, [fieldRect]);

  // ===== Render loop =====
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    // 同 GameCanvas2D：全屏 2D canvas 走低延迟呈现路径，减少每帧的合成器提交
    // 成本（编辑器在拖动/播放预览时同样是逐帧重绘）。不支持的浏览器会忽略。
    //
    // 注意：这里**不能**加 `alpha: false` —— 编辑器预览模式靠 clearRect + 半透明
    // 遮罩让背后的 3D 舞台透出来（见下方 render 里的 preview 分支），一旦画布变为
    // 不透明，预览就看不到 3D 舞台了。
    const ctx = canvas.getContext('2d', { desynchronized: true });
    if (!ctx) return;

    let raf = 0;
    // Backing-store scale capped at 2 for crisp grid/beat text. Frame rate on
    // Android is now protected by unmounting the 3D viewport while in 2D mode,
    // so the old dpr-1 workaround (which traded sharpness for FPS) is unnecessary.
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(r.width * dpr));
      canvas.height = Math.max(1, Math.floor(r.height * dpr));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    /** 按 beat 升序的音符下标索引缓存（key = chart.notes 数组身份；元数据编辑不会
     *  改变该数组引用，因此不触发重建）。用于把每帧的全谱遍历换成二分窗口。 */
    let orderCache: { notes: NoteData[]; order: Int32Array; maxSpan: number } | null = null;
    /** 多选集合缓存（key = selectedIds 数组身份），避免每帧 `new Set`。 */
    let multiSetCache: { ids: readonly string[]; set: Set<string> | null } = { ids: [], set: null };

    const draw = () => {
      const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
      const chart = chartRef.current;
      const segs = segsRef.current;
      const { bpm, offset, bpmlist, noteColor } = chart.metadata;
      const w = canvas.width;
      const h = canvas.height;

      ctx.save();
      ctx.scale(dpr, dpr);
      const cssW = w / dpr;
      const cssH = h / dpr;

      // Background (whole canvas). In preview mode the 2D editor sits ON TOP of
      // a live 3D viewport, so clear to transparent and paint only a *semi*
      // -transparent veil (real per-pixel alpha, canvas composited over the DOM)
      // instead of the opaque fill. The 3D stage behind shows through the veil
      // while the fully-opaque grid/notes drawn below stay readable.
      if (previewRef.current) {
        ctx.clearRect(0, 0, cssW, cssH);
        ctx.fillStyle = 'rgba(7,10,15,0.4)';
        ctx.fillRect(0, 0, cssW, cssH);
      } else {
        ctx.fillStyle = '#070a0f';
        ctx.fillRect(0, 0, cssW, cssH);
      }

      const field = fieldRect(cssW, cssH);
      // Clip drawing to the centered playfield
      ctx.save();
      ctx.beginPath();
      ctx.rect(field.left, field.top, field.width, field.height);
      ctx.clip();
      // Playfield background
      ctx.fillStyle = previewRef.current ? 'rgba(10,16,24,0.3)' : 'rgba(10,16,24,0.9)';
      ctx.fillRect(field.left, field.top, field.width, field.height);

      // Lane separators (vertical) — same inner inset as notes, so they align.
      ctx.lineWidth = 1;
      const vlines = Math.max(2, vlineRef.current | 0);
      // 与吸附共用同一步长定义，避免「画出来的线」和「吸到的位置」各算一套。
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
      // Time runs vertically (later = up, exactly like the notes) and amplitude
      // horizontally, mirrored about the field's centre line.
      //
      // Alignment: a row's vertical position maps to CHART seconds, which
      // already contain chart.metadata.offset — so the waveform inherits the
      // metadata offset for free. The user's audio offset is deliberately NOT
      // applied (unlike AudioManager's own chart<->audio conversion): it
      // compensates output latency — what you HEAR — and must not slide the
      // waveform away from the notes it is meant to be read against.
      if (showWaveformRef.current && globalAudio.isUsingRealAudio()) {
        const wbuf = globalAudio.getActiveBuffer();
        if (wbuf) {
          const wp = getWaveformPeaks(wbuf);
          const centreX = fl + fw / 2;
          const maxHalf = (fw / 2) * WAVE_AMP_RATIO;
          const pxPerBeatNow = pxPerBeatRef.current;
          const fieldBottom = field.top + field.height;
          const rowTop = Math.floor(field.top);
          ctx.fillStyle = previewRef.current ? WAVE_FILL_PREVIEW : WAVE_FILL;
          // One beat->time conversion per row: rows are contiguous and time is
          // monotonic, so each row reuses the previous row's lower edge as its
          // own upper edge.
          let tHi = beatToSecondsMultiBpm(curBeat + (judgeY - rowTop) / pxPerBeatNow, bpm, offset, bpmlist);
          for (let py = rowTop; py < fieldBottom; py += 1) {
            const tLo = beatToSecondsMultiBpm(curBeat + (judgeY - (py + 1)) / pxPerBeatNow, bpm, offset, bpmlist);
            const amp = peakInRange(wp, tLo, tHi);
            tHi = tLo;
            if (amp <= 0) continue;
            const halfW = amp * maxHalf;
            // Height slightly over 1 so adjacent rows never leave a seam once
            // the backing store is scaled by dpr.
            ctx.fillRect(centreX - halfW, py, halfW * 2, 1.4);
          }
        }
      }

      const topBeat = curBeat + (judgeY - field.top) / pxPerBeatRef.current;
      const botBeat = curBeat + (judgeY - (field.top + field.height)) / pxPerBeatRef.current;
      const startBeat = Math.floor(Math.min(topBeat, botBeat)) - 1;
      const endBeat = Math.ceil(Math.max(topBeat, botBeat)) + 1;
      const subdiv = snapRef.current;
      for (let b = startBeat; b <= endBeat; b += subdiv) {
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

      // Notes
      const drawNoteShape = (
        type: 'tap' | 'touch' | 'slide',
        px: number,
        py: number,
        color: string,
        selected: boolean,
        angle = 0
      ) => {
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
      };

      // Visible beat window for culling: only build/draw what's on screen.
      const CULL_MARGIN = 8; // beats of slack around the visible field
      const winMin = Math.min(topBeat, botBeat) - CULL_MARGIN;
      const winMax = Math.max(topBeat, botBeat) + CULL_MARGIN;

      // Build a flat list of drawable items: head + slide nodes.
      // While a note is being dragged, override its (head) position with the
      // live-drag ref so the canvas reflects the drag in real time without any
      // React state update. Notes (and their slide chains) outside the visible
      // beat window are culled so per-frame work scales with what's on screen
      // rather than the whole chart — critical for long charts on mobile Blink.
      const live = dragLiveRef.current;
      const multiLive = multiLiveRef.current;
      const multiPos = (id: string) => (multiLive ? multiLive.get(id) : undefined);
      type Item = { id: string; type: NoteData['type']; beat: number; x: number; color: string; angle: number };
      const items: Item[] = [];
      const slideChains: Array<{ id: string; type: NoteData['type']; color: string; pts: Array<{ x: number; beat: number; easing: EasingType }> }> = [];
      // ---- 可见音符窗口（二分）----
      // 原实现每帧 `for (const n of chart.notes)` 全谱遍历（裁剪只减少绘制、不减少
      // 遍历量）；数千音符的谱面在编辑器里即数千次/帧 × 60fps。这里按 beat 建一次
      // 排序索引，每帧二分 [winMin, winMax] 只遍历可见区间；并按最长 slide 跨度外扩，
      // 保证「头在窗外、子节点在窗内」的 slide 仍被构建（与原逻辑等价）。
      const notes = chart.notes;
      if (orderCache === null || orderCache.notes !== notes) {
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
        orderCache = { notes, order, maxSpan };
      }
      const order = orderCache.order;
      const slideSpan = orderCache.maxSpan;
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
      for (let _k = firstN; _k < lastN; _k++) {
        const n = notes[order[_k]];
        const color = n.color || noteColor;
        const headAngle = n.angle ?? 0;
        const mp = multiPos(n.id);
        const isLive = (live != null && n.id === live.id) || mp != null;
        // live / multiLive / n.x 均为 base；绘制前换算成屏幕坐标（+ 该单位自己
        // 时刻的图层合成偏移），与 3D 编辑器「所见即所得」同规。
        const headXBase = mp ? mp.x : (live != null && n.id === live.id ? live.x : n.x);
        const headBeat = mp ? mp.beat : (live != null && n.id === live.id ? live.beat : n.beat);
        const headX = headXBase + offAt(n.layerId, headBeat).x;
        // Cull notes outside the visible window (always keep the live-dragged one).
        let inView = isLive || (headBeat >= winMin && headBeat <= winMax);
        if (!inView && n.nodes && n.nodes.length > 0) {
          for (const nd of n.nodes) {
            if (nd.beat >= winMin && nd.beat <= winMax) { inView = true; break; }
          }
        }
        if (!inView) continue;
        items.push({ id: n.id, type: n.type, beat: headBeat, x: headX, color, angle: headAngle });
        if (n.nodes && n.nodes.length > 0) {
          const pts = [
            { x: headX, beat: headBeat, easing: n.easing ?? 'linear' },
            ...n.nodes.map((nd, i) => {
              const childId = `${n.id}#${i + 1}`;
              const mc = multiPos(childId);
              const liveChild = live != null && childId === live.id ? live : null;
              const cb = mc ? mc.beat : (liveChild ? liveChild.beat : nd.beat);
              return {
                x: (mc ? mc.x : (liveChild ? liveChild.x : nd.x)) + offAt(n.layerId, cb).x,
                beat: cb,
                easing: nd.easing ?? n.easing ?? 'linear',
              };
            }),
          ];
          slideChains.push({ id: n.id, type: n.type, color, pts });
          n.nodes.forEach((nd, k) => {
            const childId = `${n.id}#${k + 1}`;
            const mc = multiPos(childId);
            const liveChild = live != null && childId === live.id ? live : null;
            const cb = mc ? mc.beat : (liveChild ? liveChild.beat : nd.beat);
            items.push({
              id: childId,
              type: n.type,
              beat: cb,
              x: (mc ? mc.x : (liveChild ? liveChild.x : nd.x)) + offAt(n.layerId, cb).x,
              color,
              angle: nd.angle ?? headAngle,
            });
          });
        }
      }

      // Slide connectors + playhead markers. 俯视图横轴是世界 x、纵轴是**时间**，
      // 所以只画二维缓动对的 x 曲线（y 曲线作用在场地内 y，俯视不可见），纵向始终
      // 随 τ 线性推进。旧 4 种 x/y 同曲线，逐点等价于原来的标量行为；新增 6 种会
      // 按各自的 x 曲线弯折横向轨迹。playhead dot 用同一映射，避免标记脱离连线。
      const EASE_STEPS = 24;
      for (const chain of slideChains) {
        const pxPts = chain.pts.map((pt) => {
          const tb = beatToSecondsMultiBpm(pt.beat, bpm, offset, bpmlist);
          return worldToPixel(tb, pt.x, cssW, cssH, curTime);
        });
        // segPairs[i] 是「第 i 个点 → 前一个点」这一段的曲线对。
        const segPairs = chain.pts.map((pt) => easingXY(pt.easing ?? 'linear'));
        // 非 Slide 链（tap/touch 链）用更细的虚线连接，以示与 Slide 链区分。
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
      // 事件只有 beat、没有场地 x，放进场地「右侧内边距带」：与左侧对称，
      // 不压到音符 / 框选 / 命中测试。去掉外框装饰（轨道底与 chip 边框），
      // 改为文字 / 点状标记：
      //   - 变速：淡紫 "x"+倍速（如 x1）
      //   - 音符色：字母 "N"，颜色 = 变到的目标色
      //   - 背景色：字母 "B"，颜色 = 变到的目标渐变
      //   - 文字：黄色字母 "T"
      // 同一 / 极近时刻的多事件则聚成点状（横向错开，颜色即类型）。
      // 注意：本段在「音符」之前绘制，使事件图层位于音符之下，避免盖住最右侧音符。
      const evts = chartRef.current.events;
      if (evts && evts.length > 0) {
        ctx.save();
        const railW = Math.max(14, FIELD_INNER_PAD_X - 6);
        const railX = field.left + field.width - railW - 2;
        const pbNow = pxPerBeatRef.current;
        const wTop = curBeat + (judgeY - field.top) / pbNow;
        const wBot = curBeat + (judgeY - (field.top + field.height)) / pbNow;
        const bLo = Math.min(wTop, wBot) - 1;
        const bHi = Math.max(wTop, wBot) + 1;
        // 可视事件 → 像素位置（自上而下排序，便于按像素邻近聚类）。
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
        // 单事件文字：按类型着色展示。
        const drawEventText = (ev: EventData, cx: number, cy: number) => {
          if (ev.eventType === 'speed_change') {
            ctx.fillStyle = '#e9d5ff'; // 淡紫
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
            // 图层偏移：玫红 M（与 EVENT_STYLE.offset_change 同色）。
            ctx.fillStyle = EVENT_STYLE.offset_change.solid;
            ctx.fillText('M', cx, cy);
          } else {
            ctx.fillStyle = '#fde047'; // 黄色 T
            ctx.fillText('T', cx, cy);
          }
        };

        /* 同一 / 极近时刻（间距 < CHIP_H）的多事件聚成一簇：
         *   - 簇内只有一个事件 → 文字标记（变速 x/音符色 N/背景色 B/文字 T）；
         *   - 簇内多个事件 → 点状：横向错开排布，颜色即各自类型，互不遮挡。 */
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
              // 点状：横向错开避免完全重合，颜色即类型。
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

      // Draw notes (future first so near-line notes draw on top)
      /* 选中态读模块级 store：同一数组引用在 setIds 前保持不变，故下方
       * multiSetCache 的引用比较缓存依然有效。 */
      const selSnap = selectionStore.getSnapshot();
      const multiIds = selSnap.ids;
      if (multiSetCache.ids !== multiIds) {
        multiSetCache = { ids: multiIds, set: multiIds.length > 0 ? new Set(multiIds) : null };
      }
      const multiSet = multiSetCache.set;
      /* 同时在绘制选中高亮时回写 DOM 浮层锚点：px/py 已是画布 CSS 像素，画布与
       * 编辑器浮层同为全屏 inset-0，故可直接用作浮层坐标。 */
      let focusAnchorWritten = false;
      for (const it of items) {
        const tb = beatToSecondsMultiBpm(it.beat, bpm, offset, bpmlist);
        const { px, py } = worldToPixel(tb, it.x, cssW, cssH, curTime);
        if (py < field.top - 60 || py > field.top + field.height + 60) continue;
        // 高亮精确选中的单位（头节点或子节点独立高亮）。
        const selected = it.id === selSnap.focus || (multiSet != null && multiSet.has(it.id));
        drawNoteShape(it.type, px, py, it.color, selected, it.angle);
        if (it.id === selSnap.focus) {
          noteAnchorStore.set('topdown', { id: it.id, x: px, y: py });
          focusAnchorWritten = true;
        }
      }
      if (!focusAnchorWritten) noteAnchorStore.set('topdown', null);

      /* 框选：起点角锚在时间轴（每帧按当前播放位置重投影，跟着内容走），拖动角就是
       * 指针像素（跟着鼠标走）—— 拖框时滚轮步进，框是"从起点拉开"而不是整体平移。 */
      const mqa = marqueeAnchorRef.current;
      const mqp = marqueePointerRef.current;
      if (mqa && mqp) {
        // 起点角按当前播放位置重投影（跟着内容走），拖动角保持指针像素（跟着鼠标）。
        const p0 = worldToPixel(mqa.t0, mqa.x0, cssW, cssH, curTime);
        marqueeRectRef.current = { x0: p0.px, y0: p0.py, x1: mqp.px, y1: mqp.py };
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
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      // Drop any live-drag override so the side panel doesn't show a frozen
      // value if this canvas unmounts mid-drag (e.g. switching to 3D).
      liveDragStore.clear();
    };
  }, [worldToPixel]);

  // ===== Pointer interaction =====
  const hitTest = (px: number, py: number): { id: string; beat: number; x: number; y: number; bx: number; by: number; layerId?: string } | null => {
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
    const chart = chartRef.current;
    const { bpm, offset, bpmlist } = chart.metadata;
    const wrap = wrapRef.current!;
    const r = wrap.getBoundingClientRect();
    const cssW = r.width;
    const cssH = r.height;
    /* 命中在屏幕坐标（显示位置）上比较；同时带回 base 坐标（bx/by）与图层 id，
     * 供拖拽的 offX / live / 提交换算使用。 */
    type Hit = { id: string; beat: number; x: number; y: number; bx: number; by: number; layerId?: string; d: number };
    let best: Hit | null = null;
    const candidates: Hit[] = [];
    const consider = (id: string, beat: number, bx: number, by: number, layerId?: string) => {
      const off = offAt(layerId, beat);
      const tb = beatToSecondsMultiBpm(beat, bpm, offset, bpmlist);
      const { px: ix, py: iy } = worldToPixel(tb, bx + off.x, cssW, cssH, curTime);
      const d = Math.hypot(ix - px, iy - py);
      if (d <= NOTE_R + 6) candidates.push({ id, beat, x: bx + off.x, y: by + off.y, bx, by, layerId, d });
    };
    for (const n of chart.notes) {
      consider(n.id, n.beat, n.x, n.y, n.layerId);
      if (n.nodes) {
        n.nodes.forEach((nd, i) => consider(`${n.id}#${i + 1}`, nd.beat, nd.x, nd.y, n.layerId));
      }
    }
    for (const c of candidates) {
      if (!best || c.d < best.d) best = c;
    }
    const result = best
      ? { id: best.id, beat: best.beat, x: best.x, y: best.y, bx: best.bx, by: best.by, layerId: best.layerId }
      : null;
    return result;
  };

  const getPos = (e: React.PointerEvent) => {
    const wrap = wrapRef.current!;
    const r = wrap.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top, w: r.width, h: r.height };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    /* 右键 = 取消选中（单选 / 放置工具），浏览器上下文菜单由 canvas 的
       onContextMenu 拦掉。在 setPointerCapture 之前返回：右键不进入放置 / 拖拽 /
       scrub 任何分支，也不该留下悬停捕获状态。 */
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

    /* 多选模式下，放置工具**命中已有音符**时也走这条多选分支（toggle 选中 /
     * 批量拖动），只有点空白才落到下方放置分支。quick-create 有独立手势，不参与。 */
    if (tool === 'select' || (tool !== 'quick-create' && multiSelectRef.current && hit)) {
      const isMulti = multiSelectRef.current;
      if (hit) {
        if (isMulti) {
          // 多选模式：点击音符。子节点与头节点独立选中（不带动整条链）。
          const alreadySelected = selectionStore.getSnapshot().ids.includes(hit.id);
          if (alreadySelected) {
            // 已选中 → 开始多选拖拽（只移动被选中的单位：头节点或子节点）。
            // 点击时暂不 toggle；若 pointerup 时未移动，则在 up 中 toggle 取消选中。
            const selSet = new Set(selectionStore.getSnapshot().ids);
            const snapshot: Array<{ id: string; beat: number; x: number; y: number; ox: number }> = [];
            const snapUnit = (id: string, beat: number, bx: number, by: number, layerId?: string) => {
              const o = offAt(layerId, beat);
              snapshot.push({ id, beat, x: bx, y: by, ox: o.x });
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
            // 初始化所有选中音符的 live-drag（用各自当前位置，后续 move 更新）。
            for (const s of snapshot) {
              liveDragStore.set({ id: s.id, x: s.x, y: s.y, beat: s.beat });
            }
          } else {
            // 未选中 → 加入多选集合（App 的 onSelectNote 会 toggle 添加）。
            onSelectRef.current(hit.id);
          }
        } else {
          // 单选模式：选中并开始拖拽。offX 基于屏幕坐标；live/提交均为 base。
          // 再点一次已选中的音符 → 松手未拖动即取消选中。
          const wasSelected = selectionStore.getSnapshot().ids.includes(hit.id);
          onSelectRef.current(hit.id);
          const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
          const hitSec = beatToSecondsMultiBpm(hit.beat, bpm, offset, bpmlist);
          dragRef.current = { id: hit.id, isNew: false, isScrub: false, isMarquee: false, isMultiDrag: false, offBeat: t - hitSec, offX: worldX - hit.x, y0: hit.by, moved: false, layerId: hit.layerId, deselectOnClick: wasSelected };
          dragLiveRef.current = { id: hit.id, x: hit.bx, y: hit.by, beat: hit.beat };
        }
      } else {
        // 空白处：
        // 框选仅在“音符编辑区域”（居中 playfield）内生效；区域外（左右空白）
        // 即使在多选模式也仍为移动时间轴（scrub）。
        const fr = fieldRect(w, h);
        const inField = px >= fr.left && px <= fr.left + fr.width;
        if (isMulti && inField) {
          // 多选模式 → 框选（不 scrub，不清除选中）。起始角锚定「时间 + 世界 x」。
          const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
          dragRef.current = { id: null, isNew: false, isScrub: false, isMarquee: true, isMultiDrag: false, offBeat: 0, offX: 0, y0: 0, moved: false };
          marqueeAnchorRef.current = { t0: t, x0: worldX };
          marqueePointerRef.current = { px, py };
          marqueeRectRef.current = { x0: px, y0: py, x1: px, y1: py };
        } else {
          // 区域外 / 单选模式 → 移动时间轴（scrub）。记下起点，拖动按总位移映射。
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

    // placement tools：先命中已有音符 —— 与选择工具一样「选中 + 拖拽」，
    // 只有点在空白处才真正放置新音符。（select 分支已提前 return；quick-create
    // 有自己的手势，不参与这里的命中。）
    if (tool !== 'quick-create' && hit) {
      // 放置工具命中已有音符：单选下再点一次同样取消选中。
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
      return;
    }

    // placement tools
    const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
    const beat = round9(snap(timeToBeat(t, segsRef.current), snapRef.current));
    // x 为**屏幕坐标**（所见即所得）；上层 onPlaceNote 按放置目标图层在该 beat
    // 的合成偏移反解 base（y=0 屏幕同样会被反解）。
    const x = roundCoord(clampPlaneX(snapLaneX(worldX, vlineRef.current)));
    // 放置音符；返回新 note/子节点 id，以便按住不放上下拖动调整 Y 值。
    const placed = onPlaceRef.current(x, 0, beat);
    if (placed) {
      // 进入 Y 调整模式：垂直拖动超过死区后按 0.1 步进调整 y。
      // 基准为 DSL 处理后的实际 x/y/beat（placed.*，base）——规则可能改写 x/beat，
      // 拖动调 Y 时保持规则结果不变，仅调整 y（屏幕 y 钳 ±1.5）。
      // placed.id 可能是子节点（`head#i`，slide 链追加即如此），图层要回到链头查。
      const headId = placed.id.split('#')[0];
      const pn = chartRef.current.notes.find((n) => n.id === headId);
      const placeOy = offAt(pn?.layerId, placed.beat).y;
      dragRef.current = {
        id: placed.id, isNew: true, isScrub: false, isMarquee: false, isMultiDrag: false,
        offBeat: 0, offX: 0, y0: placed.y, moved: false,
        isPlacing: true, placeStartPy: py, placeY: placed.y, placeX: placed.x, placeBeat: placed.beat,
        placeOy,
      };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { px, py, w, h } = getPos(e);
    const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;

    // Scrub mode: vertical drag on empty space moves the playhead.
    if (drag.isScrub) {
      const pxPerBeat = pxPerBeatRef.current;
      /* 绝对映射：从**按下点**算总位移，而不是逐帧累加"当前拍 + dy/pxPerBeat"。
       * 逐帧写法依赖 curTime 已经反映上一帧的 seek，而 `onSeekBeat` 走 React
       * setState（可能合并/延迟一帧）→ 部分增量被丢掉，画面滚得比手指慢（不跟手）。 */
      const startPy = drag.scrubStartPy ?? py;
      const startBeat = drag.scrubStartBeat ?? timeToBeat(curTime, segsRef.current);
      // Drag down = forward through the chart (playhead advances).
      /* 拖动过程中不做节拍吸附（大节拍步进下会「跳格」，难以微调），松手时再吸附。 */
      const targetBeat = roundCoord(startBeat + (py - startPy) / pxPerBeat);
      drag.lastScrubBeat = targetBeat;
      onSeekRef.current(targetBeat, { snap: false });
      drag.moved = true;
      return;
    }

    // Placing mode: dragging vertically after placing adjusts the note's Y.
    // A dead zone must be exceeded before any change takes effect; Y steps by 0.1.
    // Placement rules (DSL) are unaffected — they already ran when the note was
    // placed; this only nudges the resulting note's y.
    if (drag.isPlacing && drag.id) {
      const dy = py - (drag.placeStartPy ?? py);
      const DEAD_ZONE = 15; // px before Y adjustment kicks in
      const PX_PER_STEP = 20; // px of travel per 0.1 Y step
      // 方向：向下拖（dy>0）减小 y，向上拖（dy<0）增大 y（下减上增）。
      const effDy = dy > 0 ? Math.max(0, dy - DEAD_ZONE) : Math.min(0, dy + DEAD_ZONE);
      const steps = -Math.trunc(effDy / PX_PER_STEP);
      // 基准固定为放置时 DSL 处理后的实际 y（drag.y0，base），每次 move 计算
      // 绝对目标值，而非基于已更新的 placeY 累加（否则会犯与批量拖动相同的
      // 增量累积错误）。钳制在**屏幕 y** 上（±NOTE_Y_RANGE）：屏幕 = base + 图层偏移。
      const oy = drag.placeOy ?? 0;
      const y = roundCoord(clampDisplayToBaseY((drag.y0 ?? 0) + oy + steps * 0.1, oy));
      if (y !== drag.placeY) {
        drag.placeY = y;
        drag.moved = true;
        // Live-update visual + commit (throttled, same cadence as normal drag).
        // x / beat are kept at their placed values; only y changes.
        dragLiveRef.current = { id: drag.id, x: drag.placeX ?? 0, y, beat: drag.placeBeat ?? 0 };
        liveDragStore.set({ id: drag.id, x: drag.placeX ?? 0, y, beat: drag.placeBeat ?? 0 });
        const now = performance.now();
        if (now - lastCommitRef.current > 90) {
          lastCommitRef.current = now;
          commitMove();
        }
      }
      return;
    }

    // Marquee box-selection: 拖动角就是指针像素；起点角是时间轴锚点（每帧重投影）。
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

    // Multi-drag: move all selected notes by the same world-space delta.
    // Live positions are kept in multiLiveRef (drawn by the render loop) and
    // committed to React state ONCE on release with absolute positions — no
    // incremental commits, so deltas can never accumulate.
    if (drag.isMultiDrag && drag.multiSnapshot) {
      const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
      /* 拖动过程中即吸附节拍：以被抓取音符吸附后的位移作为统一增量，
       * 与松手时的处理一致（始终吸附）。 */
      const grabBeat = round9(snap(timeToBeat(t - drag.offBeat, segsRef.current), snapRef.current));
      const grabX = round9(clampPlaneX(snapLaneX(worldX - drag.offX, vlineRef.current)));
      // Delta from the grabbed note's original position (屏幕坐标增量).
      const grabSnap = drag.multiSnapshot.find((s) => s.id === drag.multiGrabId);
      if (!grabSnap) return;
      const dBeat = grabBeat - grabSnap.beat;
      const dx = grabX - (grabSnap.x + grabSnap.ox);
      drag.moved = true;
      // Update live positions for all selected notes (head + children).
      // 每个单位：屏幕目标 = base + 自身偏移 + dx，钳 ±2.4 后反解 base 提交。
      const liveMap = new Map<string, { x: number; y: number; beat: number }>();
      for (const s of drag.multiSnapshot) {
        const nx = roundCoord(clampDisplayToBaseX(s.x + s.ox + dx, s.ox));
        liveMap.set(s.id, { x: nx, y: s.y, beat: s.beat + dBeat });
      }
      multiLiveRef.current = liveMap;
      // Keep the side panel / external consumers in sync (dedup'd by the store).
      for (const [id, p] of liveMap) {
        liveDragStore.set({ id, x: p.x, y: p.y, beat: p.beat });
      }
      return;
    }

    if (!drag.id) return;
    const { t, worldX } = pixelToWorld(px, py, w, h, curTime);
    /* 拖动过程中即吸附节拍（与松手规则一致，始终吸附）。 */
    const beat = round9(snap(timeToBeat(t - drag.offBeat, segsRef.current), snapRef.current));
    /* 屏幕坐标钳 ±2.4 后，按被拖音符图层在**新 beat** 的偏移反解 base 提交。 */
    const x = roundCoord(clampDisplayToBaseX(snapLaneX(worldX - drag.offX, vlineRef.current), offAt(drag.layerId, beat).x));
    drag.moved = true;
    // Preserve the note's original y (2D ignores y, but keep it intact on drag).
    // Update the live-drag ref so the canvas draws the note in real time,
    // and commit to React state only at a throttled cadence (keeps the side
    // panel in sync without re-rendering the whole editor tree every move).
    dragLiveRef.current = { id: drag.id, x, y: drag.y0, beat };
    // Push live position to the editor side panel so its x/y/beat inputs update
    // in real time (the panel subscribes to this store; it does not re-render the
    // canvas). The authoritative chart state still commits at the throttled cadence.
    liveDragStore.set({ id: drag.id, x, y: drag.y0, beat });
    const now = performance.now();
    if (now - lastCommitRef.current > 90) {
      lastCommitRef.current = now;
      commitMove();
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    const drag = dragRef.current;

    // Scrub: 松手时把最终拍数吸附到网格（拖动过程中不吸附，见 onPointerMove）。
    if (drag && drag.isScrub) {
      if (drag.moved && drag.lastScrubBeat != null) {
        onSeekRef.current(drag.lastScrubBeat, { snap: true });
      }
      dragRef.current = null;
      return;
    }

    // Marquee: collect hit notes and apply via onMarqueeSelect.
    if (drag && drag.isMarquee && marqueeAnchorRef.current) {
      /* 先用最新播放位置把时间轴锚点投影成像素矩形：拖框期间可能刚滚轮步进过，
       * 绘制循环那一帧的矩形可能还没跟上。 */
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
        // Hit-test all notes against the rectangle.
        const curTime = isPlayingRef.current ? globalAudio.getCurrentTime() : gameTimeRef.current;
        const chart = chartRef.current;
        const { bpm, offset, bpmlist } = chart.metadata;
        const wrap = wrapRef.current!;
        const rect = wrap.getBoundingClientRect();
        const cssW = rect.width;
        const cssH = rect.height;
        const hitIds: string[] = [];
        for (const n of chart.notes) {
          // 头节点 + 每个子节点分别参与框选命中（独立单位，屏幕坐标）。
          const tb = beatToSecondsMultiBpm(n.beat, bpm, offset, bpmlist);
          const { px: ix, py: iy } = worldToPixel(tb, n.x + offAt(n.layerId, n.beat).x, cssW, cssH, curTime);
          if (ix >= x0 && ix <= x1 && iy >= y0 && iy <= y1) hitIds.push(n.id);
          if (n.nodes) {
            n.nodes.forEach((nd, k) => {
              const ctb = beatToSecondsMultiBpm(nd.beat, bpm, offset, bpmlist);
              const { px: cx, py: cy } = worldToPixel(ctb, nd.x + offAt(n.layerId, nd.beat).x, cssW, cssH, curTime);
              if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) hitIds.push(`${n.id}#${k + 1}`);
            });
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

    // Multi-drag: commit the final absolute positions ONCE and clear live overrides.
    if (drag && drag.isMultiDrag && drag.multiSnapshot) {
      if (drag.moved) {
        const liveMap = multiLiveRef.current;
        if (liveMap) {
          /* 松手收尾：拖动过程中已吸附，这里再吸附一次作兜底，并对全部选中项
           * 施加同一增量，保持多选之间的相对间距不变。 */
          const grabLive = drag.multiGrabId ? liveMap.get(drag.multiGrabId) : undefined;
          const dBeat = grabLive ? round9(snap(grabLive.beat, snapRef.current)) - grabLive.beat : 0;
          const positions: Array<{ id: string; x: number; y: number; beat: number }> = [];
          for (const [id, p] of liveMap) positions.push({ id, x: p.x, y: p.y, beat: round9(p.beat + dBeat) });
          if (positions.length > 0) onMoveNotesRef.current(positions);
        }
        multiLiveRef.current = null;
        liveDragStore.clear();
      } else {
        // No move = it was a click on an already-selected note → toggle it off.
        multiLiveRef.current = null;
        liveDragStore.clear();
        if (drag.multiGrabBaseId) onSelectRef.current(drag.multiGrabBaseId);
      }
      dragRef.current = null;
      return;
    }

    // Single-note drag: 提交最终位置并清除 live override
    //（拖动过程中已吸附，此处再吸附一次兜底）。
    if (dragLiveRef.current) {
      if (drag && drag.deselectOnClick && !drag.moved) {
        /* 单选：再次点击已选中的音符且没拖动 → 取消选中（不提交无变化的移动）。 */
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

  // Mouse wheel steps the playhead by one snap grid point.
  // Attached as a NATIVE non-passive listener: React (17+) binds synthetic wheel
  // events passively, so e.preventDefault() there throws
  // "Unable to preventDefault inside passive event listener invocation" — and
  // worse, the page/container would still scroll. `{ passive: false }` lets us
  // actually prevent default (blocks trackpad inertia / parent scrolling too).
  //
  // 步进本身交给 `onStepBeat`（与侧栏 ▲/▼、透视视口滚轮同一实现）：那里会先暂停
  // 预览播放、再按吸附格取相邻格点。原先在这里自己做「当前拍 ± 一格」再交给
  // onSeekBeat，既没有暂停、吸附口径也和按键不一致。
  // stopPropagation 保留：外层 App 的 onWheel 不再重复处理。
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onStepRef.current(e.deltaY > 0 ? 1 : -1); // scroll down = forward through chart
    };
    cv.addEventListener('wheel', onWheelNative, { passive: false });
    return () => cv.removeEventListener('wheel', onWheelNative);
  }, []);

  /**
   * 框选矩形**即时**跟随播放头。
   *
   * 拖框过程中滚轮步进只改播放位置、不产生 pointermove；绘制循环虽然每帧也会重算，
   * 但它依赖下一帧的 rAF（后台标签页/长帧会被节流），表现就是"框要等鼠标动一下才
   * 更新"。这里直接订阅播放头 store，在 seek 的同一拍就把像素矩形算好，下一帧绘制
   * 立即生效；没有框选时首行就返回，开销可忽略。
   */
  useEffect(() => playheadStore.subscribe(() => {
    const a = marqueeAnchorRef.current;
    const pt = marqueePointerRef.current;
    const wrap = wrapRef.current;
    if (!a || !pt || !wrap) return;
    const r = wrap.getBoundingClientRect();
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
        /* 编辑器内屏蔽浏览器右键菜单：右键已被赋予「取消选中」语义，
           系统菜单会打断制谱节奏（尤其放置工具连点时）。 */
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
};
