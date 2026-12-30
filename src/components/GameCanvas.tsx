import React, { useEffect, useRef, useMemo } from 'react';
import * as THREE from 'three';
import type { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ChartData, ResolvedEvent, JudgementFeedback, SkinTextureSet } from '../types/game';
import type { JudgeProjector, StoryboardPointerBridge } from '../types/storyboard';
import { getScrollDistance, secondsToBeatMultiBpm } from '../utils/beatTime';
import { getChartRuntime, layerDistAt, type PreparedNote } from '../utils/chartRuntime';
import { buildLayerTree, layerOffsetAt, layerOffsetAtInto, applyLayerTransform, layerColorAt, noteLayerIdx, type LayerTree, type LayerOffset } from '../utils/layers';
import { WORLD_UNITS_PER_SECOND } from '../systems/judge';
import { isDepthInPickRange } from '../systems/editorViewportLogic';
import { JUDGE_Z } from '../gameplayConstants';
import { type TouchJudgeEnv, type TouchJudgeState } from '../systems/tapJudge';
// 快速制谱手势引擎：渲染器无关，3D 与 2D(GameCanvas2D / Lite 画质) 共用同一份实现。
import {
  createQuickCreateController,
  type QuickCreateDelta,
  type QuickCreateController,
} from '../systems/quickCreate';
import { type SceneGroups } from '../renderers/three/sceneGroups';
import { usePropRefs } from '../hooks/usePropRefs';
import { selectionStore } from '../stores/selectionStore';
import { timePlaneStore } from '../stores/timePlaneStore';
import { DEFAULT_BG_THEME, type BgThemeId } from '../stores/themeStore';
import { resolveStageBgMode, type StageBgController } from '../renderers/three/stageBg/types';
import type { JudgeSystemContext } from '../hooks/judgeContext';
import { useJudgeSystem } from '../hooks/useJudgeSystem';
import { useNoteEffects } from '../hooks/useNoteEffects';
import { useEditorGestures } from '../hooks/useEditorGestures';
import { shouldDeselectOnRightClick } from '../utils/editorPointer';
import type { PlacementGridHandle } from '../renderers/three/placementGrid';

import { globalAudio } from '../audio/AudioManager';
import {
  _unitGeo,
  _tapSkinGeo,
  _touchSkinGeo,
  makeSoftRingTexture,
  makeRingMesh,
  _tapOutlineGeo,
  _touchOutlineGeo,
  _slideOutlineGeo,
} from '../renderers/three/softShapeTextures';
import { getAllNodes } from '../renderers/three/slideGeometry';
import {
  ZERO_OFF,
  EMPTY_POINTERS,
  noopReleaseBindings,
  _layerOffTmp,
  type SlideRt,
  type SlideMeshSet,
} from '../renderers/three/canvasHelpers';
import {
  computeTimePlaneFrame as computeTimePlaneFrameHelper,
  updateBeatGuide as updateBeatGuideHelper,
  updateTimePlanePreview as updateTimePlanePreviewHelper,
  updatePlaneHintGizmos as updatePlaneHintGizmosHelper,
  type TimePlaneFrame,
} from '../renderers/three/timePlane';
import { setupThreeScene, syncStageBgLayer, setClassicBgColors, type BloomComposerState, type ClassicBgState } from '../renderers/three/sceneSetup';
import type { TimingBarOverlay } from '../renderers/three/timingBarOverlay';
import type { TimingMarker } from './timingBarShared';
import {
  resetAmbientBg as resetAmbientBgHelper,
  applyBgEvent as applyBgEventHelper,
} from '../renderers/three/ambientBg';
import {
  createNoteMeshFactory,
} from '../renderers/three/noteMeshFactory';
import { createRenderTick } from '../renderers/three/renderTick';
import {
  disposeNoteMeshEntry,
  disposeSlideMeshSet,
  createPlayStateController,
} from '../renderers/three/playStateEvents';
import { createCanvasPointerController } from '../renderers/three/pointerBridge';
import {
  createPointerTimeline,
  clearPointerTimeline,
  eventToChartTime,
  recordPointerSample,
  findPointerHitTimeInWindow,
  observeInputEventTimeStamp,
  isStaleInputEventTimeStamp,
} from '../shared/inputTimeline';
import { applyJudgeOffset } from '../stores/judgeOffsetStore';
import {
  installInputDebugGlobalEvents,
  isInputDebugEnabled,
  logInputDebug,
} from '../utils/inputDebug';
export type { SlideRt };
export { _unitGeo, makeSoftRingTexture };

// QuickCreateDelta 已迁至 ../systems/quickCreate（3D / 2D 共用同一份定义）。

interface GameCanvasProps {
  chart: ChartData;
  /** false → pause the render loop entirely (e.g. editor switched to 2D view):
   *  no tick, no renderer.render, no window update — zero background cost while
   *  keeping the WebGL scene + note meshes alive so switching back resumes
   *  instantly without the heavy rebuild hitch. Defaults to true. */
  viewportActive?: boolean;
  isPlaying: boolean;
  isPaused: boolean;
  gameTime: number;
  speedMultiplier: number;
  projectionLeadMs: number;
  noteRenderDistance?: number;
  noteSizeScale?: number;
  /** 抗锯齿开关：由 qualityStore 的 customAntialias 直接传入（预设已回填）。 */
  antialias?: boolean;
  /** 描边/管道泛光强度（0–1）：只对专属 Bloom 层生效。 */
  noteGlowStrength?: number;
  /** 是否允许动态背景（仍会受谱面 effectToggles.dynamicBg 进一步约束）。 */
  allowDynamicBackground?: boolean;
  /** 是否允许极高档的动态光照（音符点亮隧道墙体与光源池）。 */
  allowDynamicLighting?: boolean;
  /** 是否允许极高档的打击光粒碎裂特效。 */
  allowHitEffects?: boolean;
  /** 渲染倍率（分辨率缩放）：1.0 = 设备像素比上限，<1 降低分辨率，>1 超采样。 */
  renderScale?: number;
  autoPlay: boolean;
  playSession: number;
  isEditorMode?: boolean;
  activeEditorTool?: 'select' | 'place-tap' | 'place-touch' | 'place-slide' | 'quick-create';
  /* 选中态（`selectedNoteId` / `selectedNoteIds`）**不再是 prop**：
   * 它是模块级 `selectionStore` 的单一真相，本组件在 rAF / 指针处理器里按需
   * `getSnapshot()` 读取。这样选中变化不再触发整个 3D 子树的 React 重渲染
   * （`arePropsEqual` 对数组按身份比较，原先每次点选都会重渲染整棵子树）。
   * 选中高亮由常驻的 rAF 循环自然刷新，观感不变。
   * 注：`isMultiSelect` 是交互模式而非选中数据，仍走 prop。 */
  /** 是否处于多选模式（含 Ctrl 临时）。为 true 时绘制多选框。 */
  isMultiSelect?: boolean;
  snapSubdivision?: number;
  onJudgement?: (feedback: JudgementFeedback) => void;
  onSongEnd?: () => void;
  /** 本局第一次把画面渲染到屏幕时回调一次（每次 playSession/chart 变化后重新武装）。
   *  App 用它把音频时钟的启动推迟到首帧之后，消除"黑屏期间谱面时间已在走"。 */
  onFirstFrame?: () => void;
  onSelectEditorNote?: (id: string | null) => void;
  onMoveEditorNote?: (id: string, x: number, y: number) => void;
  /** 多选批量拖拽：一次性提交一组绝对 base 坐标。 */
  onMoveEditorNotes?: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  /** 放置音符；`beat` 为指定的落点拍（时间平面选择模式用），缺省走播放头。 */
  onPlaceEditorNote?: (x: number, y: number, beat?: number) => void;
  onApplyQuickCreateDelta?: (delta: QuickCreateDelta) => void;
  /** 预加载后的皮肤贴图集合；为 null 时走默认纯色外观。 */
  skinTextures?: SkinTextureSet | null;
  /** 默认皮肤（未选皮肤包时）自定义项：内框/外框/判定框。 */
  defaultSkinInnerEnabled?: boolean;
  defaultSkinOuterEnabled?: boolean;
  defaultSkinOuterWidth?: number;
  defaultSkinOuterColor?: string;
  defaultSkinOuterAlpha?: number;
  defaultSkinJudgeWidth?: number;
  /** 画布后方的环境背景 DOM 层（App 内 `ambientBgRef`）。bg_change 事件据此实时更新渐变。 */
  ambientBgRef?: React.RefObject<HTMLDivElement | null>;
  /**
   * 判定面→屏幕投影函数的回写目标（故事板宿主经 `api.toScreen` 消费）。
   */
  projectorRef?: React.RefObject<JudgeProjector | null>;
  /**
   * **游戏画布**回写目标（§3.7 v4 的 `api.scene` 依赖它）。
   *
   * 存在的理由：宿主原本用 `querySelector('canvas')` 去猜游戏画布，但渲染器重建
   * 时容器里可能残留旧画布（见 setup 里 `querySelector('canvas')?.remove()`），
   * 猜错就会把**故事板自己的画布**当成游戏画面抓回来 → 逐帧自我反馈累积
   * （实机症状：域内"大量历史帧糊成一块"，且越玩越亮）。
   * 由渲染器显式回写，宿主就不必猜。
   */
  gameCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  /**
   * 指针桥（§3.7 v3）：本组件是**唯一数据源**（每帧把 `pointersRef` 挂上去供宿主
   * 产出 `api.input` 快照），同时执行宿主下发的命令（`releaseBindings` 立即脱手）
   * 并同步读取 `blockedIds` 作为判定拦截依据。
   * 传对象本身而非 ref：桥的身份恒定、字段是活的，直接传更直白（ref 只为"延迟创建"
   * 才需要）。缺省 = 无故事板，零额外开销。
   */
  storyboardBridge?: StoryboardPointerBridge;
  /**
   * 背景媒体（歌曲目录约定 bg.jpg / bga.mp4，开局由 App 解析传入）。
   * 渲染优先级：video > image > 内置渐变；bg_change 事件只改渐变色，不再切换媒体。
   */
  bgMedia?: { image?: string; video?: string };
  /** 当前歌曲有外部 story.js（附加内容可见时优先于 3D 主题）。 */
  hasStoryboard?: boolean;
  /** 当前歌曲使用了自定义音频（非内置合成曲）时，不触发内置 3D 剧情 BGA。 */
  hasCustomAudio?: boolean;
  /** 玩家在「设置 - 主题」选择的循环动态背景主题。 */
  bgTheme?: BgThemeId;
  /** 勾选「禁用附加内容」时跳过内置曲目 3D 故事 BGA，改用所选循环主题。 */
  disableExtraContent?: boolean;
  /** 当前游玩曲目 ID（用于识别内置曲目）。 */
  songId?: string;
  /** 是否在主 WebGL 画布顶部叠加渲染 TimingBar（playing / paused）。 */
  showTimingBar?: boolean;
  /** 是否在 TimingBar 下层渲染顶部半透明黑色渐变（VisualSettings 标定模式下关闭）。 */
  showTimingBackdrop?: boolean;
  /** 注册/注销顶部判定条的命令式 push 回调。 */
  onRegisterJudgeSink?: (push: ((marker: TimingMarker) => void) | null) => void;
  appFrameTickRef?: React.RefObject<(() => void) | null>;
  threeLoopActiveRef?: React.MutableRefObject<boolean>;
}

// 共享游戏常数（TAP_SIZE/SLIDE_HALF/OUTLINE_BLOOM_LAYER/JUDGE_Z/判定窗口/ring 外观等）
// 已统一收敛到 ../gameplayConstants，此处仅保留本地派生项。
// Pipe cross-section is a diamond slightly smaller than the slide node itself.
// 常量、缓存与辅助函数已迁至 ../renderers/three/canvasHelpers

const GameCanvasImpl: React.FC<GameCanvasProps> = ({
  chart,
  bgMedia,
  hasStoryboard = false,
  hasCustomAudio = false,
  viewportActive = true,
  isPlaying,
  isPaused,
  gameTime,
  speedMultiplier,
  projectionLeadMs,
  noteRenderDistance = 70,
  noteSizeScale = 1.0,
  antialias = true,
  noteGlowStrength = 0,
  allowDynamicBackground = false,
  allowDynamicLighting = false,
  allowHitEffects = false,
  renderScale = 1.0,
  autoPlay,
  playSession,
  isEditorMode = false,
  activeEditorTool = 'select',
  isMultiSelect = false,
  snapSubdivision = 0.25,
  onJudgement,
  onSongEnd,
  onFirstFrame,
  onSelectEditorNote,
  onMoveEditorNote,
  onMoveEditorNotes,
  onPlaceEditorNote,
  onApplyQuickCreateDelta,
  skinTextures,
  ambientBgRef,
  projectorRef,
  gameCanvasRef,
  storyboardBridge,
  defaultSkinInnerEnabled = true,
  defaultSkinOuterEnabled = false,
  defaultSkinOuterWidth = 0.05,
  defaultSkinOuterColor = '#22d3ee',
  defaultSkinOuterAlpha = 1,
  defaultSkinJudgeWidth = 0.02,
  bgTheme = DEFAULT_BG_THEME,
  disableExtraContent = false,
  songId,
  showTimingBar = false,
  showTimingBackdrop = true,
  onRegisterJudgeSink,
  appFrameTickRef,
  threeLoopActiveRef,
}) => {
  const hasAuthoredBg = Boolean(hasStoryboard || bgMedia?.image || bgMedia?.video);
  const containerRef = useRef<HTMLDivElement>(null);
  // Renders only while the viewport is active (see viewportActive prop). Kept in
  // refs so the mount-effect loop can read/restart it without re-running setup.
  const viewportActiveRef = useRef(true);
  const startLoopRef = useRef<() => void>(() => {});
  /** One-shot render used to settle a clean frame before the loop freezes. */
  const renderOnceRef = useRef<() => void>(() => {});
  // Tracks whether the rAF render loop is currently scheduled. Lets re-arm
  // triggers (viewport re-activate / gameplay start) restart a stopped loop
  // without double-scheduling a second rAF chain.
  const runningRef = useRef(false);
  // Timestamp (performance.now) of the last successful tick. The frame
  // watchdog uses it to detect a stalled loop and force-restart it.
  const lastTickPerfRef = useRef(0);
  // Single rAF handle, shared across loop/startLoop/cleanup so the loop chain
  // can always be cancelled. A `runningRef` token guarantees at most ONE chain
  // ever exists — stale chains self-terminate instead of accumulating.
  const animIdRef = useRef(0);
  const pointersRef = useRef<Map<number, { x: number; y: number; down: boolean; active: boolean; type: string }>>(new Map());
  /** 按下时处于时间平面「选择阶段」的指针：仅这些指针抬起时才会锁定平面。 */
  const tpSelectPointersRef = useRef<Set<number>>(new Set());
  const dragPointerIdRef = useRef<number | null>(null);
  const pointerDownStartRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef(false);

  // Throttled editor-drag commit. The drag itself live-updates the dragged
  // note's mesh every frame (via liveMoveResolvedNote), but we only push the
  // authoritative position into React state at a reduced rate + on release.
  // This avoids resolveChart() over the full chart on every rAF frame.
  const dragLiveXRef = useRef<number>(NaN);
  const dragLiveYRef = useRef<number>(NaN);
  // The authoritative position is committed to React state ONCE, on pointer
  // release (see dragFinalCommitRef handling in tick) — never per-frame, so a
  // drag never re-resolves the full chart mid-move.
  const dragFinalCommitRef = useRef<boolean>(false);

  // ====== Quick-Create gesture tracking =========================================
  /** Per-pointer state used by the "quick-create" gesture mode. */
  interface QCTrack {
    pointerId: number;
    /** Audio-clock time at press (seconds). */
    pressTimeSec: number;
    /** Beat value derived from pressTimeSec. */
    pressBeat: number;
    /** Press start 2D pos on the note-plane (in game coords, ~[-2.4,2.4] x [-1.5,1.5]). */
    pressX: number;
    pressY: number;
    /** Full trajectory (pos + audio time) recorded during press. 1 entry per
     *  pointermove + the initial press. Used to detect fast swipes (touch
     *  stream) vs stationary holds (slide notes). */
    trajectory: Array<{ tSec: number; beat: number; x: number; y: number }>;
    /** The last beat for which we placed a note — used to honour the
     *  snapSubdivision minimum interval (no double notes at the same beat). */
    lastPlacedBeat: number | null;
    /** Gesture classification, locked ONCE at the end of the first beat (1 beat
     *  after press) based on the finger's displacement during that first beat:
     *    'undecided'  = still within the first beat, or not yet released
     *    'tap'        = released within the first beat with little movement
     *    'slide'      = first-beat displacement stayed under QC_STATIC_MOVE_PX → held slide
     *    'touch-stream' = first-beat displacement exceeded QC_STATIC_MOVE_PX → swipe of touches */
    gesture: 'undecided' | 'tap' | 'slide' | 'touch-stream';
  }
  const qcTracksRef = useRef<Map<number, QCTrack>>(new Map());
  /** Refs for the latest values of props used inside gesture callbacks.
   *  activeToolRef / chartRef are declared later alongside the other
   *  per-prop refs and shared between editor / QC logic. */
  const snapSubdivisionRef = useRef(snapSubdivision);
  const onApplyQuickCreateDeltaRef = useRef(onApplyQuickCreateDelta);
  const judgedNotesRef = useRef<Set<string>>(new Set());
  const judgeCursorRef = useRef(0);
  const pointerTimelineRef = useRef(createPointerTimeline());
  const songEndedRef = useRef(false);
  const songEndTimerRef = useRef<number | null>(null);
  /** 本局开始时的时间（秒）。从谱面中间试玩时>0，用于把起点之前的音符预先
   *  标记为已判定，避免开局瞬间刷出一排先前音符的 Miss 框。 */
  const playStartTimeRef = useRef(0);
  /** Incremented in commitJudgement / commitSlideNode so the song-end check
   *  is O(1) instead of iterating all notes every frame. */
  const judgedCountRef = useRef(0);
  /** Total playable note count (head + slide child nodes) — set in resetPlayState. */
  const totalNotesRef = useRef(0);
  /** Max timeSec across all notes (incl. slide children) — set in resetPlayState. */
  const lastNoteTimeRef = useRef(0);
  /** Event system state */
  const nextEventIdxRef = useRef(0);
  const currentTextRef = useRef<{ text: string; endTime: number | null; x?: number; y?: number; fontSize?: number; color?: string } | null>(null);
  const currentNoteColorRef = useRef<string | null>(null);
  const currentBgRef = useRef<{ gradientStart: string; gradientEnd: string } | null>(null);
  /** 环境背景媒体层（§3.6）：image/video 双槽叠放，换背景时旧槽淡出新槽淡入。
   *  命令式管理（不进 React state）——与该 DOM 层的既有用法一致。 */
  const bgMediaRef = useRef<{
    a: HTMLElement | null;
    b: HTMLElement | null;
    active: 'a' | 'b';
    key: string;
  }>({ a: null, b: null, active: 'a', key: '' });
  /** 背景媒体 prop 镜像（开局取值用，避免闭包过期）。 */
  const bgMediaPropRef = useRef(bgMedia);
  bgMediaPropRef.current = bgMedia;
  /** 媒体铺满方式 → CSS object-fit。 */
  const resetAmbientBg = () => {
    resetAmbientBgHelper({ ambientBgEl: ambientBgRef?.current, bgMediaState: bgMediaRef.current, chart: chartRef.current, bgMediaProp: bgMediaPropRef.current });
    const bg = chartRef.current?.metadata.bgScheme;
    if (bg) setClassicBgColors(classicBgRef.current, bg.gradientStart, bg.gradientEnd);
  };
  const applyBgEvent = (evt: { gradientStart?: string; gradientEnd?: string; duration?: number }) =>
    applyBgEventHelper({ ambientBgEl: ambientBgRef?.current, bgMediaState: bgMediaRef.current, chart: chartRef.current, currentBgRef, evt });
  const eventTextRef = useRef<HTMLDivElement>(null);
  // Cached last-applied text styles so we only touch the DOM when a value
  // actually changes (avoids redundant style recalcs at 144Hz).
  const lastTextStyleRef = useRef({ left: '', top: '', fs: '', color: '', op: '' });
  const lastTickTimeRef = useRef(0);
  /** Max (last_child_time - head_time) across all slides — used to expand the
   *  sliding window's pastBuffer so slides whose head is far in the past but
   *  whose children are still upcoming are not skipped from processing. */
  const maxSlideSpanRef = useRef(0);
  /** Previous frame's note window [firstIdx, lastIdx) over the current
   *  resolvedNotes array. The windowed render loop only visits notes inside
   *  [firstIdx, lastIdx), so a note that LEAVES the window (e.g. after a big
   *  seek while dragging the editor progress bar) is never visited and never
   *  gets `mesh.visible = false` → it lingers on screen as a ghost. Each frame
   *  we hide every note that was in last frame's window but is outside this
   *  frame's window. The notes array identity is stored so a chart change
   *  (which clears meshes via resetPlayState) invalidates the stale window. */
  const lastWindowRef = useRef<{ firstIdx: number; lastIdx: number; notes: PreparedNote[] | null }>({ firstIdx: 0, lastIdx: 0, notes: null });
  /** 负速单层快速窗口：候选下标缓冲、去重戳与候选集合（原地复用，零逐帧分配）。 */
  const negativeStampRef = useRef<Int32Array | null>(null);
  const negativeCandRef = useRef<Int32Array | null>(null);
  const negativeCandSetRef = useRef<Set<PreparedNote>>(new Set());
  const negativeFrameRef = useRef(0);
  const touchTrackRef = useRef<Map<string, TouchJudgeState>>(new Map());
  const slideStateRef = useRef<Map<string, SlideRt>>(new Map());

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  // 命名场景图分组句柄（setup 内创建并写入，运行时 ensure*/spawnBurst 经此挂载）。
  const groupsRef = useRef<SceneGroups | null>(null);
  /** 旧 EffectComposer 占位；当前选择性 Bloom 使用独立离屏管线。 */
  const composerRef = useRef<EffectComposer | null>(null);
  /** 描边专属 Bloom：半分辨率离屏 + 双向模糊 + 按强度加色合成。 */
  const bloomComposerRef = useRef<BloomComposerState | null>(null);
  const timingBarOverlayRef = useRef<TimingBarOverlay | null>(null);
  const showTimingBarRef = useRef(showTimingBar);
  showTimingBarRef.current = showTimingBar;
  const showTimingBackdropRef = useRef(showTimingBackdrop);
  showTimingBackdropRef.current = showTimingBackdrop;
  const onRegisterJudgeSinkRef = useRef(onRegisterJudgeSink);
  onRegisterJudgeSinkRef.current = onRegisterJudgeSink;
  /** Ambient particle field for allowDynamicBackground when chart.effectToggles.dynamicBg. */
  const particleFieldRef = useRef<THREE.Points | null>(null);
  /** Particle velocity buffer (one vec3 per point) for the ambient field. */
  const particleVelRef = useRef<Float32Array | null>(null);
  /** Shared soft-circle sprite texture used by both ambient particles and
   *  ultra-mode shatter bursts. Created once per scene rebuild. */
  const particleSpriteRef = useRef<THREE.CanvasTexture | null>(null);
  /** Last audio time seen by tick() — used to compute the true delta for
   *  particle z-advance so particles flow at exactly the same rate as notes
   *  (which are positioned from audio time, not frame count). */
  const lastCurTimeRef = useRef<number | null>(null);
  /** Tunnel wall planes for ultra mode — receive lighting from note PointLights. */
  const ultraWallsRef = useRef<THREE.Group | null>(null);
  /** Pool of N PointLights for ultra mode — repositioned each frame to follow
   *  the closest-to-judge-plane notes. Avoids per-note PointLight explosion. */
  const ultraLightPoolRef = useRef<THREE.PointLight[]>([]);
  /** Active light-burst particle systems emitted on note hit (ultra mode). */
  const shatterSystemsRef = useRef<Array<{
    points: THREE.Points;
    velocities: Float32Array;
    startMs: number;
    duration: number;
  }>>([]);

  const noteMeshesRef = useRef<Map<string, { group: THREE.Group; projectionGroup: THREE.Group }>>(new Map());
  const slideMeshesRef = useRef<Map<string, SlideMeshSet>>(new Map());
  const selectionGizmoRef = useRef<THREE.Line | null>(null);
  /** 非当前进度平面（z≠0）时的拍平面填充（颜色按拍数变换）。 */
  const beatPlaneFillRef = useRef<THREE.Mesh | null>(null);
  /** 时间平面选择模式：预览/已选平面的边缘线 + 半透明填充。 */
  const timePlaneEdgeRef = useRef<THREE.Line | null>(null);
  const timePlaneFillRef = useRef<THREE.Mesh | null>(null);
  /** 选择阶段：所有合法候选平面的半透明线框（单个 LineSegments2，无填充）。 */
  const timePlaneCandidatesRef = useRef<LineSegments2 | null>(null);
  /** 放置/拖动音符时的白色吸附网格。 */
  const placementGridRef = useRef<PlacementGridHandle | null>(null);
  /** 选择阶段：该平面已有音符的临时高亮框（只是视觉提示，确认平面后消失）。 */
  const planeHintGizmosRef = useRef<THREE.Line[]>([]);
  /** 每帧缓存的图层滚动距离 / 单位换算：点击发生在 tick 之外，命中时也要能算 z。 */
  const editorDepthRef = useRef<{ layerCurDist: ArrayLike<number>; unitPerSecond: number }>({
    layerCurDist: [0],
    unitPerSecond: WORLD_UNITS_PER_SECOND,
  });
  // 多选 gizmo 池：为每个选中的 note（头节点）绘制一个金色选中框。
  const multiGizmosRef = useRef<THREE.Line[]>([]);
  const isMultiSelectRef = useRef(isMultiSelect);
  useEffect(() => { isMultiSelectRef.current = isMultiSelect; }, [isMultiSelect]);
  /** 多选批量拖拽：起始 base 快照 / 被抓单位 id / 松手待提交的绝对位置。 */
  const multiDragUnitsRef = useRef<Array<{ id: string; x: number; y: number; beat: number }> | null>(null);
  const multiDragGrabIdRef = useRef<string | null>(null);
  const multiDragPositionsRef = useRef<Array<{ id: string; x: number; y: number; beat: number }> | null>(null);
  /** 单选：这次按下点在了已选中的音符上（松手不拖动即取消选中）。 */
  const clickSelectedRef = useRef(false);
  const activeBurstsRef = useRef<Array<{
    group: THREE.Group;
    startTime: number;
    duration: number;
    scaleTarget: number;
    baseScale: number;
  }>>([]);

  // 谱面运行时预处理层（见 utils/chartRuntime）：一次完成解析 + 预计算
  //  · 每个音符 / slide 子节点的滚动距离（替代每帧逐音符线性扫描变速点）
  //  · 变速点前缀和（使任意时刻的滚动距离可 O(log N) 求得）
  //  · 窗口所需的 hasNegativeSpeed / minSpeed / totalNotes / lastNoteTime / maxSlideSpan
  // 同一谱面重复进入（重试）命中 WeakMap 缓存，零重算；不做持久化。
  const chartRuntime = useMemo(() => getChartRuntime(chart), [chart]);
  const runtimeRef = useRef(chartRuntime);
  useEffect(() => { runtimeRef.current = chartRuntime; }, [chartRuntime]);

  const resolvedNotes = chartRuntime.notes;
  const resolvedRef = useRef(resolvedNotes);
  // id → PreparedNote 索引（P2-6）：把编辑器 gizmo 每帧的 O(N) notes.find 改为 O(1) 查表。
  // 仅在 resolvedNotes 变化时重建；in-place 编辑改的是同一 note 对象引用，Map 取到的是最新值。
  const noteIndexRef = useRef<Map<string, PreparedNote>>(new Map());
  useEffect(() => {
    resolvedRef.current = resolvedNotes;
    const idx = new Map<string, PreparedNote>();
    for (const n of resolvedNotes) idx.set(n.id, n);
    noteIndexRef.current = idx;
  }, [resolvedNotes]);

  // —— 图层（Layer）运行时 ——
  // 树随谱面重建；偏移数组按图层数预分配，tick 每帧原地更新（热路径零分配）。
  // note→图层下标按对象缓存（谱面重解析产生新对象时随树一起失效）。
  const layerTreeRef = useRef<LayerTree | null>(null);
  const layerOffsRef = useRef<LayerOffset[]>([ZERO_OFF]);
  const noteLayerCacheRef = useRef<WeakMap<object, number>>(new WeakMap());
  useEffect(() => {
    const tree = buildLayerTree(chart);
    layerTreeRef.current = tree;
    layerOffsRef.current = tree.nodes.map(() => ({ x: 0, y: 0, angle: 0 }));
    noteLayerCacheRef.current = new WeakMap();
  }, [chart]);
  /** 音符所属图层下标（带缓存）。 */
  const layerIdxOf = (n: object): number => {
    const cache = noteLayerCacheRef.current;
    let idx = cache.get(n);
    if (idx === undefined) {
      const tree = layerTreeRef.current;
      idx = tree ? noteLayerIdx(tree, n) : 0;
      cache.set(n, idx);
    }
    return idx;
  };
  /** 当前帧该音符所在图层的合成偏移 —— 统一按**当前播放时间**求值：
   *  播放中整列平移（动画）；编辑器暂停/擦洗时即「冻结在当前时间轴位置的一帧」。
   *  逐帧值由 tick 顶部统一写入 layerOffsRef（每图层一次，零分配）。
   *  放置/拖动的写回反解不在此处（App 放置包装与拖动块按「音符自己的时间」计算）。 */
  const offOf = (n: object): LayerOffset => {
    const offs = layerOffsRef.current;
    const idx = layerIdxOf(n);
    return idx >= 0 && idx < offs.length ? offs[idx] : ZERO_OFF;
  };
  /** 指定图层在时刻 t 的合成偏移（slide 子节点按各自 timeSec 取值时用）。 */
  const layerOffAtIdx = (idx: number, t: number): LayerOffset => {
    const tree = layerTreeRef.current;
    if (!tree) return ZERO_OFF;
    return layerOffsetAt(tree, idx, t);
  };
  /** 指定图层合成偏移，**写入 out**（零分配）——热路径（每可见音符每帧）专用。 */
  const layerOffAtIdxInto = (idx: number, t: number, out: LayerOffset): void => {
    const tree = layerTreeRef.current;
    if (!tree) { out.x = 0; out.y = 0; out.angle = 0; return; }
    layerOffsetAtInto(tree, idx, t, out);
  };
  /** 判定落点图层偏移，**写入 out**（零分配）。 */
  const landingOffOfInto = (n: object, out: LayerOffset): void => {
    const t = (n as { timeSec?: number }).timeSec;
    layerOffAtIdxInto(layerIdxOf(n), typeof t === 'number' ? t : 0, out);
  };

  const resolvedEvents = chartRuntime.events;
  const eventsRef = useRef(resolvedEvents);
  useEffect(() => { eventsRef.current = resolvedEvents; }, [resolvedEvents]);

  // Pre-computed speed change points for scroll distance calculation.
  // This ensures note spacing is visually correct BEFORE a speed change
  // reaches the judge line (no teleportation artifacts).
  // （取自预处理层：传已解析的 events，避免 extractSpeedPoints 内部再解析一遍全谱。）
  const speedPoints = chartRuntime.speedPoints;
  const speedPointsRef = useRef(speedPoints);

  const chartRef = useRef(chart);
  const isPlayingRef = useRef(isPlaying);
  const isPausedRef = useRef(isPaused);
  const gameTimeRef = useRef(gameTime);
  const speedRef = useRef(speedMultiplier);
  const projectionLeadRef = useRef(projectionLeadMs);
  const renderDistRef = useRef(noteRenderDistance);
  const sizeScaleRef = useRef(noteSizeScale);
  const skinTexturesRef = useRef<SkinTextureSet | null>(skinTextures ?? null);
  const defaultSkinInnerEnabledRef = useRef(defaultSkinInnerEnabled);
  const defaultSkinOuterEnabledRef = useRef(defaultSkinOuterEnabled);
  const defaultSkinOuterWidthRef = useRef(defaultSkinOuterWidth);
  const defaultSkinOuterColorRef = useRef(defaultSkinOuterColor);
  const defaultSkinOuterAlphaRef = useRef(defaultSkinOuterAlpha);
  const defaultSkinJudgeWidthRef = useRef(defaultSkinJudgeWidth);
  const antialiasRef = useRef(antialias);
  const renderScaleRef = useRef(renderScale);
  const noteGlowStrengthRef = useRef(noteGlowStrength);
  const allowDynamicBackgroundRef = useRef(allowDynamicBackground);
  const allowDynamicLightingRef = useRef(allowDynamicLighting);
  const allowHitEffectsRef = useRef(allowHitEffects);
  const bgThemeRef = useRef<BgThemeId>(bgTheme);
  const disableExtraContentRef = useRef<boolean>(disableExtraContent);
  const songIdRef = useRef<string | undefined>(songId);
  const classicBgRef = useRef<ClassicBgState | null>(null);
  const stageBgControllerRef = useRef<StageBgController | null>(null);
  /** Chart effect toggles mirror — when false, projection/gridLines are
   *  forcibly disabled regardless of `projectionLeadMs` / tunnel.visible.
   *  Default to all-true if the chart omits effectToggles (see chartParser). */
  const chartEffectToggles = chart.metadata.effectToggles;
  const effectTogglesRef = useRef({
    bloom: true, dynamicBg: true, projection: true, gridLines: true,
    ...((chartEffectToggles || {}) as Partial<NonNullable<ChartData['metadata']['effectToggles']>>),
  });
  useEffect(() => {
    effectTogglesRef.current = {
      bloom: true, dynamicBg: true, projection: true, gridLines: true,
      ...((chartEffectToggles || {}) as Partial<NonNullable<ChartData['metadata']['effectToggles']>>),
    };
  }, [chartEffectToggles]);
  const autoPlayRef = useRef(autoPlay);
  const isEditorModeRef = useRef(isEditorMode);
  const activeToolRef = useRef(activeEditorTool);
  const onSelectEditorNoteRef = useRef(onSelectEditorNote);
  const onMoveEditorNoteRef = useRef(onMoveEditorNote);
  const onMoveEditorNotesRef = useRef(onMoveEditorNotes);
  const onPlaceEditorNoteRef = useRef(onPlaceEditorNote);
  const onJudgementRef = useRef(onJudgement);
  const onSongEndRef = useRef(onSongEnd);
  const onFirstFrameRef = useRef(onFirstFrame);
  /** 本局是否已上报过首帧（playSession/chart 变化时复位，见 resetPlayState effect）。 */
  const firstFrameReportedRef = useRef(false);

  // R4-3：批量同步纯 prop→ref 镜像（带副作用的 skinTextures/defaultSkin/effectToggles 仍保留独立 effect）。
  usePropRefs(
    {
      isPlaying, isPaused, gameTime, speedMultiplier, projectionLeadMs, noteRenderDistance, noteSizeScale,
      antialias, renderScale, noteGlowStrength, allowDynamicBackground,
      allowDynamicLighting, allowHitEffects, bgTheme, disableExtraContent, songId, autoPlay, isEditorMode, activeEditorTool, snapSubdivision,
      chart, speedPoints,
      onSelectEditorNote, onMoveEditorNote, onMoveEditorNotes, onPlaceEditorNote, onApplyQuickCreateDelta, onJudgement, onSongEnd,
      onFirstFrame,
    },
    {
      isPlaying: isPlayingRef, isPaused: isPausedRef, gameTime: gameTimeRef, speedMultiplier: speedRef,
      projectionLeadMs: projectionLeadRef, noteRenderDistance: renderDistRef, noteSizeScale: sizeScaleRef,
      antialias: antialiasRef, renderScale: renderScaleRef, noteGlowStrength: noteGlowStrengthRef,
      allowDynamicBackground: allowDynamicBackgroundRef, allowDynamicLighting: allowDynamicLightingRef, allowHitEffects: allowHitEffectsRef,
      bgTheme: bgThemeRef, disableExtraContent: disableExtraContentRef, songId: songIdRef,
      autoPlay: autoPlayRef, isEditorMode: isEditorModeRef, activeEditorTool: activeToolRef, snapSubdivision: snapSubdivisionRef,
      chart: chartRef, speedPoints: speedPointsRef,
      onSelectEditorNote: onSelectEditorNoteRef, onMoveEditorNote: onMoveEditorNoteRef, onMoveEditorNotes: onMoveEditorNotesRef,
      onPlaceEditorNote: onPlaceEditorNoteRef,
      onApplyQuickCreateDelta: onApplyQuickCreateDeltaRef, onJudgement: onJudgementRef, onSongEnd: onSongEndRef,
      onFirstFrame: onFirstFrameRef,
    },
  );
  const eventByIdRef = useRef<Map<string, ResolvedEvent>>(new Map());
  const retireNoteMeshesRef = useRef<(note: PreparedNote) => void>(() => {});
  const clearPoolsRef = useRef<() => void>(() => {});
  const retireNoteMeshes = (note: PreparedNote) => retireNoteMeshesRef.current(note);
  const { rebuildEventState, resetPlayState, syncEditorChartState, handleEvent, dispatchNoteTrigger } = createPlayStateController({
    eventsRef, nextEventIdxRef, currentTextRef, currentNoteColorRef, currentBgRef,
    noteMeshesRef, slideMeshesRef, activeBurstsRef, judgedNotesRef, songEndedRef,
    resolvedRef, lastWindowRef, totalNotesRef, lastNoteTimeRef, maxSlideSpanRef,
    judgedCountRef, touchTrackRef, slideStateRef, playStartTimeRef, gameTimeRef,
    lastTickTimeRef, eventByIdRef, resetAmbientBg, applyBgEvent,
  });

  useEffect(() => {
    skinTexturesRef.current = skinTextures ?? null;
    // 贴图变更时移除并销毁已构建的 note / slide 网格，使其在下帧用新贴图重建；
    // 旧贴图纹理本身的释放由加载方（useAppSettings）统一管理。
    noteMeshesRef.current.forEach(disposeNoteMeshEntry);
    noteMeshesRef.current.clear();
    slideMeshesRef.current.forEach(disposeSlideMeshSet);
    slideMeshesRef.current.clear();
    clearPoolsRef.current();
  }, [skinTextures]);

  // 默认皮肤自定义项：同步到 ref（颜色/透明度/开关每帧实时读取，不销毁网格）。
  useEffect(() => {
    defaultSkinInnerEnabledRef.current = defaultSkinInnerEnabled;
    defaultSkinOuterEnabledRef.current = defaultSkinOuterEnabled;
    defaultSkinOuterWidthRef.current = defaultSkinOuterWidth;
    defaultSkinOuterColorRef.current = defaultSkinOuterColor;
    defaultSkinOuterAlphaRef.current = defaultSkinOuterAlpha;
    defaultSkinJudgeWidthRef.current = defaultSkinJudgeWidth;
  }, [defaultSkinInnerEnabled, defaultSkinOuterEnabled, defaultSkinOuterWidth, defaultSkinOuterColor, defaultSkinOuterAlpha, defaultSkinJudgeWidth]);

  // 仅几何/贴图烘培宽度变化且使用默认皮肤时才重建网格。
  useEffect(() => {
    if (!skinTexturesRef.current) {
      noteMeshesRef.current.forEach(disposeNoteMeshEntry);
      noteMeshesRef.current.clear();
      slideMeshesRef.current.forEach(disposeSlideMeshSet);
      slideMeshesRef.current.clear();
      clearPoolsRef.current();
    }
  }, [defaultSkinOuterWidth, defaultSkinJudgeWidth]);
  useEffect(() => {
    const m = new Map<string, ResolvedEvent>();
    const push = (list?: ResolvedEvent[]) => {
      if (!list) return;
      for (const e of list) if (e.id) m.set(e.id, e);
    };
    push(chartRuntime.events);
    const layers = chart.layers;
    if (layers) for (const l of layers) push(l.events as ResolvedEvent[] | undefined);
    eventByIdRef.current = m;
  }, [chart, chartRuntime]);

  const prevSessionRef = useRef<{ playSession: number; isEditorMode: boolean } | null>(null);
  const resetPlayStateRef = useRef(resetPlayState);
  resetPlayStateRef.current = resetPlayState;
  const syncEditorChartStateRef = useRef(syncEditorChartState);
  syncEditorChartStateRef.current = syncEditorChartState;
  useEffect(() => {
    const prev = prevSessionRef.current;
    const isEditorEditOnly =
      isEditorMode &&
      prev !== null &&
      prev.isEditorMode === true &&
      prev.playSession === playSession;
    prevSessionRef.current = { playSession, isEditorMode };
    if (isEditorEditOnly) {
      syncEditorChartStateRef.current(noteIndexRef.current);
      return;
    }
    /* 同一局内切谱（如校准向导第 3 步切纯 tap）时 gameTime prop 不会随游玩
     * 实时更新；必须用当前音频谱面时间预标记新谱面里已过去的音符，否则下一帧
     * 会把它们批量判成 Miss。新开局 playSession 已变化，仍走 gameTime 起点。 */
    const liveStart =
      prev !== null &&
      prev.playSession === playSession &&
      !isEditorMode &&
      isPlaying &&
      !isPaused &&
      globalAudio.isRunning()
        ? Math.max(0, globalAudio.getCurrentTime())
        : undefined;
    resetPlayStateRef.current(liveStart);
    timingBarOverlayRef.current?.reset();
    judgeCursorRef.current = 0;
    clearPointerTimeline(pointerTimelineRef.current);
    firstFrameReportedRef.current = false; // 新的一局：重新等待首帧上报
  }, [playSession, chart, isEditorMode]);

  // 返回菜单 / 结算（非 暂停、非编辑器）时保留最后一帧场景状态作为静态背景。
  // 不在这里 reset：新一局会在 playSession/chart 变化时清场。
  // 这一帧临时按“暂停”渲染：renderNotesFrame 的可见性门控是
  // playing || paused || editor，直接以 isPlaying=false 渲染会把 tap/touch 和
  // slide 节点隐藏（只有 slide pipe 没有这个门控，所以会留下）。
  // paused 只影响可见性：playing 仍为 false，不会推进判定/时间。
  useEffect(() => {
    if (!isPlaying && !isPaused && !isEditorMode) {
      const wasPaused = isPausedRef.current;
      isPausedRef.current = true;
      try {
        renderOnceRef.current();
      } finally {
        isPausedRef.current = wasPaused;
      }
    }
  }, [isPlaying, isPaused, isEditorMode]);

  // Pause/resume the render loop when the editor switches between 3D and 2D
  // view. While inactive the loop self-stops (see `loop` in the setup effect);
  // flipping back to active re-arms it. The WebGL scene + meshes are preserved
  // so the switch-back is instant instead of rebuilding everything.
  useEffect(() => {
    viewportActiveRef.current = viewportActive;
    if (viewportActive) startLoopRef.current();
  }, [viewportActive]);

  // Re-arm the render loop when gameplay actually starts. The single initial
  // rAF scheduled inside the heavy setup effect (WebGL context creation,
  // forceContextLoss/dispose, scene rebuild) can be dropped on low-end iOS
  // when the main thread is saturated at game start — and `viewportActive`
  // does NOT change at that moment (it is already true during play), so the
  // effect above never re-fires to recover it. That leaves the scene frozen
  // (incl. background particles) while audio/judge logic keep running off
  // audio.getCurrentTime(). Re-arming on `isPlaying` recovers a dropped loop
  // within the same session, without needing a pause/retry.
  useEffect(() => {
    if (isPlaying) startLoopRef.current();
  }, [isPlaying]);

  // 容器 rect 缓存：触摸事件处理器用此缓存代替每次 getBoundingClientRect()。
  // 原实现每次 touch/pointer 事件都强制同步 layout —— App 侧 HUD 每帧写 style 使
  // layout 树持续脏，点击时该调用触发完整 layout 计算（HarmonyOS 弱设备上数十 ms
  // 长任务），正是"每次点击停顿 + 音频/谱面连动停"的根因。此处仅在 ResizeObserver
  // 触发时低频更新（一次 layout 读），触摸路径零同步 layout。
  const containerRectRef = useRef<DOMRect | null>(null);
  /** 由 3D setup effect 注入：按当前容器尺寸重算 renderer/camera/composer。 */
  const resizeRendererRef = useRef<() => void>(() => {});
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let scheduled = false;
    const ro = new ResizeObserver(() => {
      if (scheduled) return;
      scheduled = true;
      // 合并高频 RO 回调到每帧一次，避免持续 resize 时反复读取 layout（P2-10）。
      requestAnimationFrame(() => {
        scheduled = false;
        containerRectRef.current = el.getBoundingClientRect();
        resizeRendererRef.current();
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stageBgMode = useMemo(
    () =>
      resolveStageBgMode({
        allowDynamicBackground,
        chartDynamicBackgroundToggle: chart.metadata.effectToggles?.dynamicBg !== false,
        disableExtraContent,
        hasAuthoredBg,
        hasCustomAudio,
        selectedTheme: bgTheme,
        synthScoreId: chart.metadata.synthScoreId,
        songId,
      }),
    [
      allowDynamicBackground,
      chart.metadata.effectToggles?.dynamicBg,
      disableExtraContent,
      hasAuthoredBg,
      hasCustomAudio,
      bgTheme,
      chart.metadata.synthScoreId,
      songId,
    ],
  );
  const stageBgModeKey = useMemo(() => JSON.stringify(stageBgMode), [stageBgMode]);

  useEffect(() => {
    if (!containerRef.current) return;
    const cleanup = setupThreeScene({
      container: containerRef.current,
      chart, projectorRef, storyboardBridge, gameCanvasRef, hasAuthoredBg, hasStoryboard, hasCustomAudio,
      sceneRef, cameraRef, rendererRef, groupsRef, composerRef, bloomComposerRef, timingBarOverlayRef, onRegisterJudgeSinkRef,
      particleFieldRef, particleVelRef, particleSpriteRef, classicBgRef, stageBgControllerRef, ultraWallsRef, ultraLightPoolRef,
      shatterSystemsRef, selectionGizmoRef, beatPlaneFillRef, timePlaneEdgeRef, timePlaneFillRef,
      timePlaneCandidatesRef, placementGridRef, multiGizmosRef, planeHintGizmosRef,
      antialiasRef, renderScaleRef, allowDynamicBackgroundRef, allowDynamicLightingRef,
      bgThemeRef, disableExtraContentRef, songIdRef,
      renderDistRef, containerRectRef, resizeRendererRef, viewportActiveRef, runningRef,
      animIdRef, lastTickPerfRef, startLoopRef, songEndTimerRef,
      appFrameTickRef, threeLoopActiveRef,
      tick, resetPlayState,
    });
    return () => {
      cleanup();
      clearPoolsRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [antialias, allowDynamicLighting, hasAuthoredBg, hasStoryboard]);

  useEffect(() => {
    const sink = timingBarOverlayRef.current?.push ?? null;
    onRegisterJudgeSink?.(sink);
    return () => {
      onRegisterJudgeSink?.(null);
    };
  }, [onRegisterJudgeSink]);

  // 3D 动态背景主题/开关热切换：仅替换背景层，不重建 WebGL 上下文。
  useEffect(() => {
    const groups = groupsRef.current;
    if (!groups) return;
    syncStageBgLayer({
      groups,
      chart: chartRef.current,
      stageBgMode,
      hasAuthoredBg,
      viewportWidth: containerRef.current?.clientWidth || 1,
      viewportHeight: containerRef.current?.clientHeight || 1,
      useBloom: false, /* Bloom 管线已移除；只保留描边高光 */
      allowDynamicLighting: allowDynamicLightingRef.current,
      renderDist: renderDistRef.current,
      particleSprite: particleSpriteRef.current,
      particleFieldRef,
      particleVelRef,
      classicBgRef,
      stageBgControllerRef,
      ultraWallsRef,
      ultraLightPoolRef,
    });
    const ctrl = stageBgControllerRef.current;
    if (ctrl && currentBgRef.current) {
      ctrl.setChartScheme?.({
        gradientStart: currentBgRef.current.gradientStart,
        gradientEnd: currentBgRef.current.gradientEnd,
        accentColor: chartRef.current.metadata.bgScheme.accentColor,
      });
    }
    if (classicBgRef.current && currentBgRef.current) {
      setClassicBgColors(
        classicBgRef.current,
        currentBgRef.current.gradientStart,
        currentBgRef.current.gradientEnd,
      );
    }
    // 热切换背景/内置曲目后预编译新挂载的着色器，避免开局首帧同步编译卡顿。
    if (rendererRef.current && sceneRef.current && cameraRef.current) {
      try {
        rendererRef.current.compile(sceneRef.current, cameraRef.current);
      } catch {
        /* ignore driver precompile errors; fallback to lazy compile */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageBgModeKey, hasAuthoredBg]);

  // 渲染倍率热更新：直接复用 applyViewportSize，不重建 WebGL 上下文。
  useEffect(() => {
    renderScaleRef.current = renderScale;
    resizeRendererRef.current();
  }, [renderScale]);

  // 隧道网格线开关热更新：直接切换可见性，不重建场景。
  const gridLinesEnabled = chart.metadata.effectToggles?.gridLines !== false;
  useEffect(() => {
    const tunnel = groupsRef.current?.gameplay.getObjectByName('tunnel-grid');
    if (tunnel) tunnel.visible = gridLinesEnabled;
  }, [gridLinesEnabled, antialias, allowDynamicLighting]);

  // 配色热更新（accentColor / gradientStart / gradientEnd / noteColor）：
  // 不重建 WebGL 场景，仅原地更新隧道线框、粒子颜色、StageBg 调色板与环境背景。
  const bgSchemeAccent = chart.metadata.bgScheme.accentColor;
  const bgSchemeStart = chart.metadata.bgScheme.gradientStart;
  const bgSchemeEnd = chart.metadata.bgScheme.gradientEnd;
  useEffect(() => {
    const accentHex = bgSchemeAccent || '#00f0ff';
    const tunnel = groupsRef.current?.gameplay.getObjectByName('tunnel-grid');
    if (tunnel) {
      tunnel.traverse((obj: THREE.Object3D) => {
        if (obj instanceof THREE.Line) {
          const mat = obj.material;
          if (mat instanceof THREE.LineBasicMaterial && mat.userData.isTunnelGrid) {
            mat.color.set(accentHex);
          }
        }
      });
    }
    const pf = particleFieldRef.current;
    if (pf && pf.material instanceof THREE.PointsMaterial) {
      pf.material.color.set(accentHex);
    }
    stageBgControllerRef.current?.setChartScheme?.({
      gradientStart: bgSchemeStart,
      gradientEnd: bgSchemeEnd,
      accentColor: bgSchemeAccent,
    });
    if (!currentBgRef.current) {
      resetAmbientBg();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgSchemeAccent, bgSchemeStart, bgSchemeEnd]);

  // ====== Quick-Create time/beat helpers =========================================
  /** Chart-clock timestamp -> beat, via the shared inverse in beatTime.ts.
   *  Handles bpmlist tempo changes, so mid-press beat interpolation stays
   *  correct through BPM shifts. */
  const chartTimeToBeat = (tSec: number): number => {
    const m = chartRef.current.metadata;
    return secondsToBeatMultiBpm(tSec, m.bpm, m.offset || 0, m.bpmlist);
  };
  const computeTimePlaneFrame = (curTime: number, layerCurDist: ArrayLike<number>, unitPerSecond: number): TimePlaneFrame | null =>
    computeTimePlaneFrameHelper({ cam: cameraRef.current, el: rendererRef.current?.domElement, rt: runtimeRef.current, chart: chartRef.current, snapSubdivision: snapSubdivisionRef.current, curTime, layerCurDist, unitPerSecond });
  const updateBeatGuide = (frame: TimePlaneFrame | null): void =>
    updateBeatGuideHelper(timePlaneCandidatesRef.current, isEditorModeRef.current, snapSubdivisionRef.current, frame);
  const updateTimePlanePreview = (frame: TimePlaneFrame | null): void =>
    updateTimePlanePreviewHelper({ edge: timePlaneEdgeRef.current, fill: timePlaneFillRef.current, isEditorMode: isEditorModeRef.current, activeTool: activeToolRef.current, frame, pointers: pointersRef.current });
  const updatePlaneHintGizmos = (layerCurDist: ArrayLike<number>, unitPerSecond: number): void =>
    updatePlaneHintGizmosHelper({ pool: planeHintGizmosRef.current, isEditorMode: isEditorModeRef.current, activeTool: activeToolRef.current, rt: runtimeRef.current, speedPoints: speedPointsRef.current, resolved: resolvedRef.current, layerCurDist, unitPerSecond, offOf });
  /* 吸附步长 / 轨迹插值 / 分类阈值已迁至 ../systems/quickCreate（3D 与 2D 共用）。 */

  /** Dispatch a QuickCreateDelta payload to the parent. If the parent hasn't
   *  wired up the callback, fall back to emulating the existing per-note
   *  placement callback so the user never gets stuck in "nothing happens". */
  const qcDispatchDelta = (delta: QuickCreateDelta) => {
    const cb = onApplyQuickCreateDeltaRef.current;
    if (cb) {
      try { cb(delta); } catch { /* swallow */ }
      return;
    }
    // Fallback: place each note individually via the existing single-note
    // callback. The parent's implementation snaps to currentBeat at call
    // time, so this is less precise than the full delta path — that's why we
    // ship the proper callback. But it keeps the feature functional on any
    // consumer that hasn't wired the new prop.
    const place = (type: 'tap' | 'touch', x: number, y: number) => {
      const oldTool = activeToolRef.current;
      activeToolRef.current = type === 'tap' ? 'place-tap' : 'place-touch';
      onPlaceEditorNoteRef.current?.(x, y);
      activeToolRef.current = oldTool;
      onSelectEditorNoteRef.current?.(null);
    };
    for (const t of delta.taps ?? []) place('tap', t.x, t.y);
    for (const t of delta.touches ?? []) place('touch', t.x, t.y);
  };

  /** 快速制谱手势控制器。分类与落音逻辑在 ../systems/quickCreate，与 2D 渲染器
   *  共用；本组件只负责喂指针坐标（世界坐标 + beat）并转发 delta。 */
  const qcControllerRef = useRef<QuickCreateController | null>(null);
  if (!qcControllerRef.current) {
    qcControllerRef.current = createQuickCreateController({
      getSnapSubdivision: () => snapSubdivisionRef.current,
      dispatch: qcDispatchDelta,
    });
  }
  const qc = qcControllerRef.current;

  // 触摸/指针数学缓存：复用 Raycaster/向量/平面，避免每次 pointer 事件分配对象
  // 并在 GC 压力下造成点击停顿（HarmonyOS 平板实测，见性能修复）。
  const pointerMathRef = useRef<{
    rc: THREE.Raycaster;
    ndc: THREE.Vector2;
    plane: THREE.Plane;
    hit: THREE.Vector3;
  } | null>(null);
  if (!pointerMathRef.current) {
    pointerMathRef.current = {
      rc: new THREE.Raycaster(),
      ndc: new THREE.Vector2(),
      plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
      hit: new THREE.Vector3(),
    };
  }
  // pointermove rAF 节流：合并同帧内多次 move，避免触摸拖动时的高频分配 + layout 读。
  const pendingMoveRef = useRef<Map<number, { cx: number; cy: number; pointerType: string }>>(new Map());
  const moveRafRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (moveRafRef.current !== null) cancelAnimationFrame(moveRafRef.current);
    moveRafRef.current = null;
  }, []);

  const { updatePointer, removePointer, isPointerBlocked, isAnyPointerInside } = createCanvasPointerController({
    containerRef, cameraRef, containerRectRef, pointerMathRef, pointersRef,
    dragPointerIdRef, pointerDownStartRef, dragLiveXRef, dragLiveYRef, dragFinalCommitRef,
    isDraggingRef, clickSelectedRef, multiDragUnitsRef, onSelectEditorNoteRef,
    isEditorModeRef, getStoryboardBridge: () => storyboardBridge,
  });

  /* ====== 指针桥（§3.7 v3）======
     宿主（StoryboardHost）需要两样东西：①每帧的指针集合（判定面坐标）②判定面→屏幕
     投影。二者都不是"每帧计算"的东西，所以这里把已有的 refs / 投影器**挂到桥上**，
     宿主每帧只做一次同步（零分配）。反向命令只有一条：releaseBindings（立即脱手）。 */
  useEffect(() => {
    const bridge = storyboardBridge;
    if (!bridge) return;
    bridge.pointers = pointersRef.current;
    bridge.releaseBindings = (pointerId: number) => {
      // 解除该指针在所有 slide 上的绑定 → 正在滑的滑条立即脱手（下一帧判 Miss）。
      // 幂等：Set.delete 对不存在的 id 无副作用；遍历期间不改 slideStateRef 的结构。
      slideStateRef.current.forEach((rt) => {
        rt.boundPointerIds.delete(pointerId);
      });
    };
    return () => {
      bridge.pointers = EMPTY_POINTERS;
      bridge.project = null;
      bridge.releaseBindings = noopReleaseBindings;
      bridge.blockedIds.clear();
    };
  }, [storyboardBridge]);

  // 默认皮肤：为音符添加 内框(紧贴音符、跟随音符色，Line 恒 1px) + 外框(软边纹理，
  // 颜色/粗细/透明度可调)。外框内径 = 内框外径（视觉上附着在内框上）；颜色/透明度
  // 逐帧由渲染循环设置，粗细在创建时烘焙纹理、设置变更时经 effect 重建网格。
  const { mkTap, mkTouch, pickProj, projSize, mkProj, ensureSlideMeshes, acquireNoteEntry, retireNoteMeshesPooled, clearPools } = createNoteMeshFactory({
    sceneRef, groupsRef, slideMeshesRef, skinTexturesRef,
    defaultSkinOuterWidthRef, defaultSkinOuterColorRef, defaultSkinJudgeWidthRef,
    isEditorModeRef, autoPlayRef,
  });
  retireNoteMeshesRef.current = (note: PreparedNote) =>
    retireNoteMeshesPooled(note, noteMeshesRef.current, slideMeshesRef.current);
  clearPoolsRef.current = clearPools;
  const getAllNodesEff = (note: PreparedNote) => {
    const arr = getAllNodes(note);
    const off = offOf(note);
    if (off.x !== 0 || off.y !== 0 || off.angle !== 0) {
      const angRad = off.angle * (Math.PI / 180);
      for (let i = 0; i < arr.length; i++) {
        applyLayerTransform(arr[i].x, arr[i].y, off, arr[i]);
        arr[i].angle += angRad;
      }
    }
    return arr;
  };

  /**
   * 把「z=0 判定面上的指针交点」沿相机射线重映射到深度 z 的平面。
   * `updatePointer` 求交的是固定 z=0 平面；3D 里音符分布在各自 z，直接拿 z=0
   * 交点去比位置，会与画面上「看到的」音符位置错位。相机、指针、目标点三点共线，
   * 线性外推/内插即可，不必再建一次 Raycaster：t = (cam.z − z)/(cam.z − 0)。
   */
  const pointerAtDepth = (x: number, y: number, z: number): { x: number; y: number } => {
    const cam = cameraRef.current?.position;
    if (!cam || Math.abs(cam.z) < 1e-6) return { x, y };
    const t = (cam.z - z) / cam.z;
    // 音符跑到相机背后时 t ≤ 0，线性外推会把坐标翻到另一侧；返回 NaN 让命中
    // 比较自然落空（这些音符本就在渲染窗口外，不该被点到）。
    if (!(t > 0) || !Number.isFinite(t)) return { x: NaN, y: NaN };
    return { x: cam.x + (x - cam.x) * t, y: cam.y + (y - cam.y) * t };
  };

  /** 音符（或其 slide 子节点在 timeSec）的深度 z，按其**所属图层**时间轴计算。
   *  图层有独立流速，同一时刻不同图层的 layerCurDist 不同 —— 不能简单用
   *  (note.timeSec − curTime) 代替，否则有图层变速时平面会画错深度。 */
  const noteDepthAt = (n: PreparedNote, timeSec: number): number => {
    const rt = runtimeRef.current;
    const li = n.layerIdx ?? 0;
    const noteDist = rt
      ? layerDistAt(rt, li, timeSec)
      : getScrollDistance(timeSec, speedPointsRef.current);
    const d = editorDepthRef.current;
    return JUDGE_Z - (noteDist - (d.layerCurDist[li] ?? 0)) * d.unitPerSecond;
  };

  /** 合成位置：图层偏移后的音符坐标。抽成具名函数供 judgeCtx 与 touchEnv 共用，
   *  避免从 `JudgeSystemContext`（该字段可选）读回时被 TS 推成 `| undefined`。 */
  const effectivePos = (n: PreparedNote): { x: number; y: number } => {
    const off = offOf(n);
    if (off.x === 0 && off.y === 0 && off.angle === 0) return n;
    const out = { x: 0, y: 0 };
    applyLayerTransform(n.x, n.y, off, out);
    return out;
  };

  const judgeCtx: JudgeSystemContext = {
    sceneRef, groupsRef, sizeScaleRef, defaultSkinJudgeWidthRef, activeBurstsRef,
    allowHitEffectsRef, speedRef, particleSpriteRef, shatterSystemsRef,
    isEditorModeRef, judgedNotesRef, judgedCountRef, totalNotesRef, chartRef,
    currentNoteColorRef,
    onJudgementRef, slideStateRef, playStartTimeRef, pointersRef, autoPlayRef,
    resolvedRef, isPlayingRef, isPausedRef, gameTimeRef, activeToolRef,
    onPlaceEditorNoteRef, onSelectEditorNoteRef, isDraggingRef,
    isMultiSelectRef, multiDragUnitsRef, multiDragGrabIdRef, clickSelectedRef,
    getAllNodes: getAllNodesEff,
    getEffectivePos: effectivePos,
    pointerAtDepth,
    noteDepthAt,
    isDepthInPickRange: (z: number) =>
      isDepthInPickRange(z, cameraRef.current?.position.z ?? 0),
    dispatchNoteTrigger,
    getLandingPos: (n: PreparedNote, childIdx?: number) => {
      // PreparedNote 本体不会被嵌入偏移（嵌入只发生在 getAllNodes 的缓存副本里），
      // 这里拿到的是原始 base，直接加「音符/子节点自己 timeSec」的图层偏移即落位。
      let bx = n.x;
      let by = n.y;
      let t = n.timeSec;
      if (childIdx != null && childIdx >= 1) {
        const c = n.resolvedNodes?.[childIdx - 1];
        if (c) {
          bx = c.x;
          by = c.y;
          t = c.timeSec;
        }
      }
      const off = layerOffAtIdx(layerIdxOf(n), t);
      const out = { x: 0, y: 0 };
      applyLayerTransform(bx, by, off, out);
      return out;
    },
    getLandingAngle: (n: PreparedNote, childIdx?: number) => {
      let baseAngle = n.angle ?? 0;
      let t = n.timeSec;
      if (childIdx != null && childIdx >= 1) {
        const c = n.resolvedNodes?.[childIdx - 1];
        if (c) {
          baseAngle = c.angle ?? baseAngle;
          t = c.timeSec;
        }
      }
      const off = layerOffAtIdx(layerIdxOf(n), t);
      return baseAngle + off.angle * (Math.PI / 180);
    },
    getNoteColor: (n: PreparedNote) => {
      const global = chartRef.current.metadata.noteColor || '#00f0ff';
      if (n.color) return n.color;
      const tree = layerTreeRef.current;
      if (!tree) return global;
      /* 色值按「判定落位时刻」取 —— 与投影框/特效钉落位一致 */
      return layerColorAt(tree, layerIdxOf(n), n.timeSec, global);
    },
    makeRingMesh, pickProj, projSize, chartTimeToBeat,
    // 故事板判定拦截（§3.7 v3）：与 tap 入口读同一判定源（指针桥的 blockedIds）。
    isPointerBlocked,
  };
  const spawnBurst = useNoteEffects(judgeCtx);
  const { commitJudgement, getSlideRt, processSlide } = useJudgeSystem(judgeCtx, spawnBurst);
  const handlePointerInteraction = useEditorGestures(judgeCtx, commitJudgement);

  /** touch 逐帧判定（processTouchCore）的环境面：合成位置 + 活跃指针查询（悬停触发）。 */
  const touchEnv: TouchJudgeEnv<PreparedNote> = {
    getEffectivePos: effectivePos,
    isAnyPointerInside,
    findHitTimeInWindow: (x, y, half, winStart, winEnd) =>
      findPointerHitTimeInWindow(pointerTimelineRef.current, x, y, half, winStart, winEnd, false),
  };

  const recordGameplaySample = (pointerId: number, timeStamp?: number) => {
    if (isEditorModeRef.current || !isPlayingRef.current || isPausedRef.current) return;
    const p = pointersRef.current.get(pointerId);
    if (!p) return;
    const rawT = eventToChartTime(
      timeStamp,
      performance.now(),
      globalAudio.getCurrentTime(),
      globalAudio.getPlaybackRate(),
    );
    recordPointerSample(
      pointerTimelineRef.current,
      pointerId,
      p.x,
      p.y,
      p.down,
      p.active,
      applyJudgeOffset(rawT),
    );
  };

  const tick = createRenderTick({
    lastTickPerfRef, sceneRef, cameraRef, rendererRef, containerRectRef,
    isPlayingRef, isPausedRef, gameTimeRef, lastTickTimeRef,
    eventsRef, nextEventIdxRef, runtimeRef, speedRef, editorDepthRef,
    isEditorModeRef, activeToolRef, resolvedRef, currentNoteColorRef, currentBgRef,
    chartRef, layerTreeRef, layerOffsRef, eventTextRef, currentTextRef,
    lastTextStyleRef, lastCurTimeRef, multiDragUnitsRef, multiDragGrabIdRef,
    multiDragPositionsRef, dragPointerIdRef, pointerDownStartRef,
    pointersRef, isDraggingRef, noteIndexRef, dragLiveXRef, dragLiveYRef,
    dragFinalCommitRef, onMoveEditorNotesRef, onSelectEditorNoteRef,
    onMoveEditorNoteRef, selectionGizmoRef, speedPointsRef, beatPlaneFillRef,
    sizeScaleRef, multiGizmosRef, isMultiSelectRef, renderDistRef,
    placementGridRef,
    maxSlideSpanRef, negativeStampRef, negativeCandRef, negativeCandSetRef,
    negativeFrameRef, lastWindowRef, autoPlayRef, judgedNotesRef, judgeCursorRef, pointerTimelineRef,
    slideMeshesRef, noteMeshesRef, slideStateRef, touchTrackRef, groupsRef,
    defaultSkinInnerEnabledRef, defaultSkinOuterEnabledRef,
    defaultSkinOuterColorRef, defaultSkinOuterAlphaRef, projectionLeadRef, noteGlowStrengthRef,
    effectTogglesRef, ultraWallsRef, ultraLightPoolRef, activeBurstsRef, particleFieldRef,
    particleVelRef, classicBgRef, stageBgControllerRef, shatterSystemsRef, bloomComposerRef, timingBarOverlayRef, showTimingBarRef, showTimingBackdropRef, songEndedRef,
    totalNotesRef, judgedCountRef, lastNoteTimeRef, songEndTimerRef,
    onSongEndRef, firstFrameReportedRef, onFirstFrameRef,
    rebuildEventState, handleEvent, computeTimePlaneFrame,
    updateBeatGuide, updateTimePlanePreview, updatePlaneHintGizmos,
    pointerAtDepth, noteDepthAt, layerIdxOf, offOf, layerOffAtIdx,
    landingOffOfInto, retireNoteMeshes, getAllNodesEff, processSlide,
    ensureSlideMeshes, getSlideRt, mkTap, mkTouch, mkProj, acquireNoteEntry, commitJudgement, touchEnv,
  });
  renderOnceRef.current = tick;

  // ====== Quick-Create gesture dispatcher =======================================


  /* 手势分类与落音已迁至 ../systems/quickCreate（3D/2D 共用）；本文件仅保留事件接线。 */

  // 高频指针事件直接绑定原生 DOM 监听器（绕开 React 合成事件派发开销），
  // 通过 ref 持有最新回调，避免频繁解绑/重绑。
  const pointerHandlersRef = useRef<{
    down: (e: PointerEvent, host: HTMLElement) => void;
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent, host: HTMLElement) => void;
    cancel: (e: PointerEvent, host: HTMLElement) => void;
    leave: (e: PointerEvent) => void;
  }>({
    down: () => {},
    move: () => {},
    up: () => {},
    cancel: () => {},
    leave: () => {},
  });

  pointerHandlersRef.current.down = (e: PointerEvent, host: HTMLElement) => {
    /* 编辑器右键 = 取消选中（单选 / 放置工具）；在 updatePointer 之前返回，
       右键既不进入判定/放置/quick-create 任何分支，也不写入 pointersRef
       （否则没有配对的 pointerup，悬停态与 QC 轨迹会残留）。 */
    if (shouldDeselectOnRightClick(e.button, !!isEditorModeRef.current, activeToolRef.current)) {
      e.preventDefault();
      /* 时间平面选择模式：没有选中音符时右键 = 退回「选择平面」阶段
       *（与点击平面右上角的 × 等效）。 */
      const tp = timePlaneStore.getSnapshot();
      if (tp.enabled && tp.beat !== null && selectionStore.getSnapshot().focus === null) {
        timePlaneStore.setBeat(null);
      }
      onSelectEditorNoteRef.current?.(null);
      return;
    }
    /* 触摸显式阻止默认行为（与 Lite 的 handleTapInput 同口径）：iOS Safari 里
     * pointerdown 的 preventDefault 能压掉「把后续手指识别成缩放手势」的分支，
     * 否则第二指落下时浏览器可能给触点发 pointercancel —— 该触点会立刻从判定表
     * 里消失，同样表现为双 slide 断一条。此处挂载为 { passive: false }。 */
    if (e.pointerType !== 'mouse') e.preventDefault();
    updatePointer(e.pointerId, e.clientX, e.clientY, true, e.pointerType);
    const p = pointersRef.current.get(e.pointerId);
    if (!p) return;
    recordGameplaySample(e.pointerId, e.timeStamp);
    const inQC = isEditorModeRef.current && activeToolRef.current === 'quick-create';
    if (inQC) {
      // Read audio time so the gesture beat is precise.
      const playing = isPlayingRef.current && !isPausedRef.current;
      const tSec = playing ? globalAudio.getCurrentTime() : gameTimeRef.current;
      const beat = chartTimeToBeat(tSec);
      const track: QCTrack = {
        pointerId: e.pointerId,
        pressTimeSec: tSec,
        pressBeat: beat,
        pressX: p.x,
        pressY: p.y,
        trajectory: [{ tSec, beat, x: p.x, y: p.y }],
        lastPlacedBeat: null,
        gesture: 'undecided',
      };
      qcTracksRef.current.set(e.pointerId, track);
      // capture the pointer so drags outside the viewport still produce
      // pointerup events on this element.
      host.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      return;
    }
    /* 捕获指针：编辑器拖拽 / 游玩手势可能在画布外的其它控件上松开，没有
     * capture 时 pointerup 不会回到本容器，pointersRef 里的 down 会一直残留
     * （表现为「还按着，要再点一下才恢复」）。QC 分支已单独捕获，这里补全。 */
    host.setPointerCapture?.(e.pointerId);
    /* 记录本次按下是否发生在时间平面「选择阶段」：放置阶段的点击可能因
       「每次放置后重选时间」立刻把 beat 清空，不能让同一次 pointerup 又误锁平面。 */
    {
      const tpDown = timePlaneStore.getSnapshot();
      if (
        isEditorModeRef.current && tpDown.enabled &&
        activeToolRef.current !== 'quick-create' &&
        tpDown.beat === null
      ) {
        tpSelectPointersRef.current.add(e.pointerId);
      }
    }
    /* pointerId 透传给判定层：故事板的判定拦截（§3.7 v3）在 tap 判定入口收口，
       指针本身仍留在 pointersRef 里（故事板要靠它画反馈），过滤只发生在判定侧。 */
    handlePointerInteraction(p.x, p.y, e.pointerId, e.timeStamp);
  };

  pointerHandlersRef.current.move = (e: PointerEvent) => {
    const inQC = isEditorModeRef.current && activeToolRef.current === 'quick-create';
    if (inQC) {
      // Quick-create 手势需要即时高精度采样（分类速度/位移），不走节流。
      const existing = pointersRef.current.get(e.pointerId);
      const down = existing ? existing.down : false;
      updatePointer(e.pointerId, e.clientX, e.clientY, down, e.pointerType);
      const track = qcTracksRef.current.get(e.pointerId);
      const p = pointersRef.current.get(e.pointerId);
      if (!track || !p) return;
      const playing = isPlayingRef.current && !isPausedRef.current;
      const tSec = playing ? globalAudio.getCurrentTime() : gameTimeRef.current;
      const beat = chartTimeToBeat(tSec);
      qc.pushSample(track, tSec, beat, p.x, p.y);
      qc.move(track, beat);
      return;
    }
    if (!isEditorModeRef.current && isPlayingRef.current && !isPausedRef.current) {
      // 游玩态立即记录带真实硬件时间戳的轨迹，避免 rAF 节流丢弃帧间扫过坐标。
      const existing = pointersRef.current.get(e.pointerId);
      const down = existing ? existing.down : false;
      updatePointer(e.pointerId, e.clientX, e.clientY, down, e.pointerType);
      recordGameplaySample(e.pointerId, e.timeStamp);
      return;
    }
    // 编辑器非 QC：rAF 节流合并同帧多次 move，避免触摸拖动时的高频分配 + layout 读。
    pendingMoveRef.current.set(e.pointerId, { cx: e.clientX, cy: e.clientY, pointerType: e.pointerType });
    if (moveRafRef.current === null) {
      moveRafRef.current = requestAnimationFrame(() => {
        moveRafRef.current = null;
        const pending = pendingMoveRef.current;
        if (pending.size === 0) return;
        for (const [pid, m] of pending) {
          const existing = pointersRef.current.get(pid);
          const down = existing ? existing.down : false;
          updatePointer(pid, m.cx, m.cy, down, m.pointerType);
        }
        pending.clear();
      });
    }
  };

  pointerHandlersRef.current.up = (e: PointerEvent, host: HTMLElement) => {
    /* 时间平面选择模式：抬起那一刻确定所指平面（抬起而非按下，兼容触屏）。
     * 只在该模式的选择阶段 + 放置工具下生效。 */
    {
      const tp = timePlaneStore.getSnapshot();
      if (
        isEditorModeRef.current && tp.enabled &&
        activeToolRef.current !== 'quick-create' &&
        tp.beat === null && tp.previewBeat !== null &&
        tpSelectPointersRef.current.has(e.pointerId)
      ) {
        timePlaneStore.setBeat(tp.previewBeat);
      }
      tpSelectPointersRef.current.delete(e.pointerId);
    }
    const inQC = isEditorModeRef.current && activeToolRef.current === 'quick-create';
    const track = inQC ? qcTracksRef.current.get(e.pointerId) : undefined;
    if (track) {
      // Append release-time sample for final classification.
      const playing = isPlayingRef.current && !isPausedRef.current;
      const tSec = playing ? globalAudio.getCurrentTime() : gameTimeRef.current;
      const beat = chartTimeToBeat(tSec);
      const p = pointersRef.current.get(e.pointerId);
      if (p) qc.pushSample(track, tSec, beat, p.x, p.y);
      qc.up(track);
      qcTracksRef.current.delete(e.pointerId);
    }
    if (isPlayingRef.current && !isPausedRef.current && !isEditorModeRef.current) {
      const p = pointersRef.current.get(e.pointerId);
      if (p) {
        const rawT = eventToChartTime(
          e.timeStamp,
          performance.now(),
          globalAudio.getCurrentTime(),
          globalAudio.getPlaybackRate(),
        );
        recordPointerSample(
          pointerTimelineRef.current,
          e.pointerId,
          p.x,
          p.y,
          false,
          e.pointerType === 'mouse',
          applyJudgeOffset(rawT),
        );
      }
    }
    removePointer(e.pointerId);
    // pointerup 后浏览器通常已自动释放；只在仍捕获时显式释放，避免抛 NotFoundError。
    if (host.hasPointerCapture?.(e.pointerId)) host.releasePointerCapture(e.pointerId);
  };

  pointerHandlersRef.current.cancel = (e: PointerEvent, host: HTMLElement) => {
    tpSelectPointersRef.current.delete(e.pointerId);
    qcTracksRef.current.delete(e.pointerId);
    if (isPlayingRef.current && !isPausedRef.current && !isEditorModeRef.current) {
      const p = pointersRef.current.get(e.pointerId);
      if (p) {
        const rawT = eventToChartTime(
          e.timeStamp,
          performance.now(),
          globalAudio.getCurrentTime(),
          globalAudio.getPlaybackRate(),
        );
        recordPointerSample(
          pointerTimelineRef.current,
          e.pointerId,
          p.x,
          p.y,
          false,
          e.pointerType === 'mouse',
          applyJudgeOffset(rawT),
        );
      }
    }
    removePointer(e.pointerId);
    if (host.hasPointerCapture?.(e.pointerId)) host.releasePointerCapture(e.pointerId);
  };

  pointerHandlersRef.current.leave = (e: PointerEvent) => {
    tpSelectPointersRef.current.delete(e.pointerId);
    /* 触摸/笔一律不靠 leave 收尾（防止多指触点间误判离开导致滑条断触）；
     * 鼠标只在「未按下」时清理悬停残留。 */
    if (e.pointerType !== 'mouse') return;
    if (pointersRef.current.get(e.pointerId)?.down) return;
    if (dragPointerIdRef.current === e.pointerId) return;
    qcTracksRef.current.delete(e.pointerId);
    if (isPlayingRef.current && !isPausedRef.current && !isEditorModeRef.current) {
      const p = pointersRef.current.get(e.pointerId);
      if (p) {
        const rawT = eventToChartTime(
          e.timeStamp,
          performance.now(),
          globalAudio.getCurrentTime(),
          globalAudio.getPlaybackRate(),
        );
        recordPointerSample(
          pointerTimelineRef.current,
          e.pointerId,
          p.x,
          p.y,
          false,
          e.pointerType === 'mouse',
          applyJudgeOffset(rawT),
        );
      }
    }
    removePointer(e.pointerId);
  };

  // iOS Safari 15+ shows a text-selection "loupe" (magnifier) on double-tap +
  // hold that CSS alone cannot suppress. The only reliable fix is preventDefault
  // on the native touchstart — and it MUST be non-passive, because React's
  // onTouchStart is registered passively and its preventDefault() is ignored.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    installInputDebugGlobalEvents();
    const stopInGameplay = (e: Event) => {
      if (!isEditorModeRef.current && isPlayingRef.current && !isPausedRef.current) {
        e.stopPropagation();
      }
    };
    const onTouchStart = (e: TouchEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      if (isInputDebugEnabled()) {
        logInputDebug('container-touchstart', {
          playing: isPlayingRef.current,
          paused: isPausedRef.current,
          editor: isEditorModeRef.current,
          changed: e.changedTouches.length,
          touches: e.touches.length,
        });
      }
      e.preventDefault();
      stopInGameplay(e);
    };
    const onTouchMove = (e: TouchEvent) => {
      stopInGameplay(e);
    };
    const onTouchEnd = (e: TouchEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      stopInGameplay(e);
    };
    const onDown = (e: PointerEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      if (isInputDebugEnabled()) {
        const cached = containerRectRef.current;
        const live = el.getBoundingClientRect();
        const raw = globalAudio.getCurrentTime();
        const chartTime = eventToChartTime(
          e.timeStamp,
          performance.now(),
          raw,
          globalAudio.getPlaybackRate(),
        );
        logInputDebug('container-pointerdown', {
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          isPrimary: e.isPrimary,
          clientX: e.clientX,
          clientY: e.clientY,
          rawChartTime: raw,
          eventChartTime: chartTime,
          judgeTime: applyJudgeOffset(chartTime),
          staleTimeStamp: isStaleInputEventTimeStamp(e.timeStamp),
          playing: isPlayingRef.current,
          paused: isPausedRef.current,
          editor: isEditorModeRef.current,
          rectDrift: cached
            ? { left: live.left - cached.left, top: live.top - cached.top, width: live.width - cached.width, height: live.height - cached.height }
            : null,
        });
      }
      stopInGameplay(e);
      pointerHandlersRef.current.down(e, el);
    };
    const onMove = (e: PointerEvent) => {
      stopInGameplay(e);
      pointerHandlersRef.current.move(e);
    };
    const onUp = (e: PointerEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      if (isInputDebugEnabled()) {
        logInputDebug('container-pointerup', {
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          rawChartTime: globalAudio.getCurrentTime(),
          playing: isPlayingRef.current,
          paused: isPausedRef.current,
        });
      }
      stopInGameplay(e);
      pointerHandlersRef.current.up(e, el);
    };
    const onCancel = (e: PointerEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      if (isInputDebugEnabled()) {
        logInputDebug('container-pointercancel', {
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          rawChartTime: globalAudio.getCurrentTime(),
          playing: isPlayingRef.current,
          paused: isPausedRef.current,
        });
      }
      stopInGameplay(e);
      pointerHandlersRef.current.cancel(e, el);
    };
    const onLeave = (e: PointerEvent) => {
      observeInputEventTimeStamp(e.timeStamp);
      if (isInputDebugEnabled() && e.pointerType !== 'mouse') {
        logInputDebug('container-pointerleave-ignored', {
          pointerId: e.pointerId,
          pointerType: e.pointerType,
        });
      }
      pointerHandlersRef.current.leave(e);
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('pointerdown', onDown, { passive: false });
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerup', onUp, { passive: true });
    el.addEventListener('pointercancel', onCancel, { passive: true });
    el.addEventListener('pointerover', stopInGameplay, { passive: true });
    el.addEventListener('pointerout', stopInGameplay, { passive: true });
    el.addEventListener('gotpointercapture', stopInGameplay, { passive: true });
    el.addEventListener('lostpointercapture', stopInGameplay, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('pointerover', stopInGameplay);
      el.removeEventListener('pointerout', stopInGameplay);
      el.removeEventListener('gotpointercapture', stopInGameplay);
      el.removeEventListener('lostpointercapture', stopInGameplay);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full select-none touch-none overflow-hidden ${
        isEditorMode ? (activeEditorTool === 'select' ? 'cursor-move' : activeEditorTool === 'quick-create' ? 'cursor-grab' : 'cursor-crosshair') : 'cursor-crosshair'
      }`}
      onContextMenu={(e) => {
        /* 编辑器内屏蔽系统右键菜单：右键已被赋予「取消选中」语义。
           非编辑（游玩）态仍放行系统菜单。 */
        if (isEditorModeRef.current) e.preventDefault();
      }}
    >
      <div
        ref={eventTextRef}
        className="pointer-events-none absolute font-bold opacity-0 whitespace-nowrap"
        style={{
          textShadow: '0 0 12px rgba(0,0,0,0.95), 0 0 24px rgba(0,0,0,0.8), 0 2px 4px rgba(0,0,0,0.8)',
          left: '50%',
          top: '33%',
          transform: 'translate(-50%, -50%)',
          zIndex: 100,
          transition: 'opacity 0.3s ease',
        }}
      />
    </div>
  );
};

/**
 * Memoized export. During playback, GameCanvas reads audio time directly
 * from `globalAudio.getCurrentTime()` (see tick), so the `gameTime` prop is
 * irrelevant while playing. Without this comparator, the parent's ~20fps
 * `setGameTime` state updates would re-render the entire GameCanvas
 * subtree (running all useEffect registrations + reconciliation) 20×/sec for
 * nothing. By skipping `gameTime` when playing, we eliminate those wasteful
 * re-renders entirely. When NOT playing (paused / editor scrubbing), gameTime
 * is still compared normally so seeks update the canvas.
 */
const arePropsEqual = (prev: GameCanvasProps, next: GameCanvasProps): boolean => {
  // Play-state change → must re-render (tick switches time source on this).
  if (prev.isPlaying !== next.isPlaying || prev.isPaused !== next.isPaused) return false;
  const playing = next.isPlaying && !next.isPaused;
  for (const key of Object.keys(next) as Array<keyof GameCanvasProps>) {
    // During playback, gameTime prop is read from globalAudio instead — skip it.
    if (playing && key === 'gameTime') continue;
    // quality 派生 props（antialias/allow*/renderScale）为低频稳定项，
    // 仅设置弹窗变更（R4-6 起经 qualityStore 驱动），此处浅比较已正确避免误重渲。
    if (prev[key] !== next[key]) return false;
  }
  return true;
};

export const GameCanvas = React.memo(GameCanvasImpl, arePropsEqual);
