/**
 * GameCanvas2D — 2D Canvas 渲染器，用于画质档 'lite' 时替代 Three.js 3D 场景。
 *
 * 目的：让「现代浏览器但 3D/WebGL 性能差」的设备也能流畅游玩——完全不触碰 WebGL，
 * 用一块 2D canvas 画出音符流（透视投影数学与 3D 场景逐行等价）。
 *
 * 移植来源：Lite 版 `src/lite/components/08-renderer.js`（绘制/投影）与
 * `09-engine.js`（判定/输入/主循环）。差异：
 *  - 纯逻辑（谱面解析/计分）复用完整版的共享模块 `utils/beatTime` + `utils/scoring`
 *    + `shared/gameplaySpec`，不再自带一份。
 *  - 帧时间直接读 `globalAudio.getCurrentTime()`（与 GameCanvas 一致，保证音画同步）。
 *  - 判定结果经 `onJudgement` 回传 App，复用其既有的 stats/HUD 管线。
 *  - angle 由完整版 `resolveChart` 输出为 **弧度**，故绘制时直接 `ctx.rotate(angle)`。
 *
 * 设计约束：所有逐帧状态放在闭包/ref 里，绝不触发 React 重渲染（与 GameCanvas 同范式）。
 * 性能：默认 DPR=1（低负载优先），可由设置里的渲染倍率在 0.25–2 间调整；
 * 指针移动走每帧合并缓冲（弱机多指不炸）。
 */

import React, { useEffect, useRef } from 'react';
import type {
  ChartData,
  EasingType,
  EventData,
  JudgementFeedback,
  JudgementType,
  NoteType,
  SkinImageSet,
} from '../types/game';
import {
  clampPlaneX, clampPlaneY, normalizePlaceBeat, beatPlaneColor, isFreeSnap, roundCoord,
  resolveMultiHit, collectMultiDragUnits, shiftMultiDragUnits,
  collectTimePlaneCandidates, pickTimePlaneTarget, type TimePlaneCandidate,
} from '../utils/editorCoords';
import { secondsToBeatMultiBpm, beatToSecondsMultiBpm, type SpeedPoint } from '../utils/beatTime';
import { getChartRuntime, updateLayerCurDist, layerDistAt, appendVisibleLayerCandidates, type ChartRuntime, type PreparedNote } from '../utils/chartRuntime';
import { resolveTriggerEvents, isTriggerEventUnsupported } from '../shared/triggers';
import { calculateNoteScore, JUDGEMENT_COLORS } from '../utils/scoring';
import {
  BAR_HEIGHT_PX, BAND_STOPS, hexToRgb, markerT, mixWhite, type TimingMarker,
} from './timingBarShared';
import {
  processSlideCore,
  recordBinding,
  type SlideJudgePointer,
  type SlideJudgeState,
} from '../systems/slideJudge';
import { buildLayerTree, layerOffsetAt, layerOffsetAtInto, layerColorAt, noteLayerIdx, type LayerTree } from '../utils/layers';
import { EASING_FNS, easingXY } from '../shared/easing';
import { JUDGE_COLORS, JUDGE_SCALE } from '../shared/gameplaySpec';
import {
  HIT_WINDOW_MS,
  SLIDE_HALF,
  SLIDE_HIT_HALF,
  SLIDE_SIZE,
  TAP_SIZE,
  TOUCH_SIZE,
} from '../shared/gameplaySpec';
// tap 命中检索 / touch 逐帧判定已下沉 shared/tapJudge，环境面在此注入。
import {
  createTouchJudgeState,
  judgeTapCore,
  processTouchCore,
  tapJudgeDeps,
  type TapHitEnv,
  type TouchJudgeEnv,
} from '../systems/tapJudge';
import { globalAudio } from '../audio/AudioManager';
import { playheadStore } from '../playheadStore';
import { timePlaneStore } from '../timePlaneStore';
import { beatGuideStore } from '../beatGuideStore';
import { selectionStore } from '../selectionStore';
import { liveDragStore } from '../liveDragStore';
import { noteAnchorStore } from '../noteAnchorStore';
// 快速制谱手势引擎：与 3D 渲染器共用同一份实现（渲染器只负责喂坐标 + 转发 delta）。
import {
  createQuickCreateController,
  type QuickCreateDelta,
  type QCTrack,
} from '../systems/quickCreate';
import { createFrameGate } from '../utils/frameLimiter';
import { shouldDeselectOnRightClick } from '../utils/editorPointer';
import { qualityStore } from '../qualityStore';

/* ------------------------------------------------------------------ *
 * 相机 / 投影常量（镜像 Three.js PerspectiveCamera 与 GameCanvas）。
 * 与 Lite 版 03-constants.js 保持一致；改动需同时核对该文件。
 * ------------------------------------------------------------------ */
const CAMERA_VFOV = 52;
const FIT_HALF = 2.42;
const CAMERA_AXIS_Y = 0;
const TAN_HALF_FOV = Math.tan((CAMERA_VFOV * Math.PI) / 180 / 2); // ≈0.4877
const FADE_ZONE = 12;
const PLANE_HALF_X = 3.8;
const PLANE_HALF_Y = 2.5;
/** 时间平面可选范围：最远平面的屏幕尺度不低于判定面的 1/16（与 3D 一致）。 */
const TIME_PLANE_MIN_SCALE = 1 / 16;
/** 候选档位枚举上限（与 collectTimePlaneCandidates 的 maxSteps 一致）。 */
const TIME_PLANE_MAX_STEPS = 512;
/** 2D-lite 候选线框的实际绘制上限：lite 优先性能，更远的平面看不清也无意义。 */
const TIME_PLANE_DRAW_MAX = 96;
const SLIDE_PIPE_HALF = SLIDE_HALF * 0.82;
const SLIDE_RED = '#ff0000';
const JUDGE_Z = 0;
const WORLD_UNITS_PER_SECOND = 36;

/* ------------------------------------------------------------------
 * slide 判定入参复用缓冲：调用点是「每个活跃 slide 每帧」，原实现每次
 * 新建 pointers 数组 + 每指一个对象（外加 Object.keys 快照）。processSlideCore
 * 同步消费、从不保留入参，各 slide 顺序处理 —— 故可安全复用。
 * ------------------------------------------------------------------ */
const _slidePtrs: SlideJudgePointer<string>[] = [];
const _slidePtrPool: SlideJudgePointer<string>[] = [];
function pushSlidePtrStr(id: string, x: number, y: number, down: boolean): void {
  const i = _slidePtrs.length;
  let o = _slidePtrPool[i];
  if (o) { o.id = id; o.x = x; o.y = y; o.down = down; }
  else { o = { id, x, y, down }; _slidePtrPool[i] = o; }
  _slidePtrs.push(o);
}

/** 屏幕空间投影点 */
interface P2 {
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

/* ------------------------------------------------------------------
 * 每帧复用的渲染缓冲（消除 2D 主循环里的临时对象分配）。
 * projectInto 写入式投影 + 复用 P2；toDraw / samples 用池化的条目对象。
 * 单渲染器、单帧顺序消费 —— 复用安全。
 * ------------------------------------------------------------------ */
function _mkP2(): P2 { return { x: 0, y: 0, scale: 0, alpha: 0 }; }
/** 判定面四角（drawJudgePlane）。 */
const _planePts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
/** 通用两个 scratch 投影点（即用即弃的调用点）。 */
const _p2a: P2 = _mkP2();
const _p2b: P2 = _mkP2();
/** 隧道四角的世界坐标（常量，避免每帧重建嵌套数组）。 */
const _TUNNEL_CORNERS: [number, number][] = [
  [-PLANE_HALF_X, -PLANE_HALF_Y],
  [PLANE_HALF_X, -PLANE_HALF_Y],
  [PLANE_HALF_X, PLANE_HALF_Y],
  [-PLANE_HALF_X, PLANE_HALF_Y],
];

/** toDraw 条目：每个音符一个（池化，避免每帧对象字面量）。 */
interface ToDrawEntry {
  p: P2;
  kind: NoteType;
  color: string;
  id: string;
  noteId: string;
  nodeIdx: number;
  isHead: boolean;
  angle: number;
}
const _toDraw: ToDrawEntry[] = [];
const _toDrawPool: ToDrawEntry[] = [];
/** 取第 i 个池化 toDraw 条目（不 push；投影成功后再 push）。 */
function toDrawAt(i: number): ToDrawEntry {
  let e = _toDrawPool[i];
  if (!e) {
    e = { p: _mkP2(), kind: 'tap', color: '', id: '', noteId: '', nodeIdx: 0, isHead: false, angle: 0 };
    _toDrawPool[i] = e;
  }
  return e;
}

/** slide 管道采样点池（每根管线重置；drawPipeCurve 即时消费）。 */
const _samples: P2[] = [];
const _samplePool: P2[] = [];
function sampleAt(i: number): P2 {
  let o = _samplePool[i];
  if (!o) { o = _mkP2(); _samplePool[i] = o; }
  return o;
}
/** drawPipeCurve 的左右边界/half-width 复用缓冲：避免每段每帧 new 数组与点对象。 */
const _pipeHw: number[] = [];
const _pipeLX: number[] = [];
const _pipeLY: number[] = [];
const _pipeRX: number[] = [];
const _pipeRY: number[] = [];

/** drawProjection 用的 slide 头合成参数（复用对象）。 */
const _projArg: { type: NoteType; timeSec: number; x: number; y: number; angle?: number; layerId?: string } = {
  type: 'tap', timeSec: 0, x: 0, y: 0, angle: 0,
};

/** 打击特效 */
interface Burst {
  x: number;
  y: number;
  start: number;
  dur: number;
  color: string;
  kind: NoteType;
  /** 判定面处的整幅像素尺寸（未乘动画倍率）。 */
  sizePx: number;
  /** 默认外观判定框环的线宽（像素，未乘动画倍率）。 */
  lineWidthPx: number;
  scaleTarget: number;
  angle: number;
}

/** slide 单节点运行态（镜像 GameCanvas slideStateRef / Lite getSlideRt） */
interface SlideNodeRt {
  judged: boolean;
  missLocked: boolean;
  everInZone: boolean;
  lastInsideTime: number | null;
  lastInsidePointerId: string | null;
  arrivalChecked: boolean;
  tailLockedSPerfect: boolean;
  /** Pre-window early S-Perfect lock (mirror of GameCanvas SlideNodeRt). */
  earlySPLocked: boolean;
  /** Head only: recorded pre-window finger ids (mirror of GameCanvas SlideNodeRt). */
  earlyTouchIds: string[];
}
interface SlideRt {
  boundPointerIds: Record<string, boolean>;
  nodes: SlideNodeRt[];
  /** 头节点特殊窗口内发生过「全松手」但尚未裁定（由判定核心就地改写）。 */
  headReleasePending: boolean;
}
interface TouchRt {
  lastInsideTime: number | null;
  arrivalChecked: boolean;
}
interface PointerState {
  x: number;
  y: number;
  down: boolean;
  active: boolean;
  type: string;
}

/** 频闪渐变色的桥段（slide 管道 fill/stroke 需要在多个 alpha 带之间插值） */
type ResolvedEventEntry = EventData & { timeSec: number };

export type EditorToolKind = 'select' | 'place-tap' | 'place-touch' | 'place-slide' | 'quick-create';

/** hex + alpha → rgba 字符串（canvas 径向渐变需要逐档 alpha 做长过渡）。 */
function rgbaHex(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

export interface GameCanvas2DProps {
  chart: ChartData;
  /** 背景媒体（歌曲目录约定 bg.jpg / bga.mp4，开局由 App 解析传入）；优先级 video > image。 */
  bgMedia?: { image?: string; video?: string };
  /** 编辑器切到 2D 俯视模式时暂停本渲染器（与 3D 的 viewportActive 同义）。 */
  viewportActive?: boolean;
  /** 分辨率缩放：1.0 = 原 Lite 的 CSS 像素分辨率，<1 降采样换帧率，>1 超采样。
   *  只改 canvas backing store，CSS 仍铺满容器。 */
  renderScale?: number;
  isPlaying: boolean;
  isPaused: boolean;
  /** 每次开始游玩自增，用于重置本局状态。 */
  playSession: number;
  speedMultiplier: number;
  projectionLeadMs: number;
  noteRenderDistance: number;
  noteSizeScale: number;
  autoPlay: boolean;
  onJudgement: (fb: JudgementFeedback) => void;
  onSongEnd: () => void;
  /** 本局第一次把画面渲染到屏幕时回调一次（playSession/chart 变化后重新武装）。
   *  App 用它把音频时钟的启动推迟到首帧之后，消除"黑屏期间谱面时间已在走"。 */
  onFirstFrame?: () => void;
  /* ---- 编辑器模式（quality 'lite' 时替代 3D 编辑器视口） ---- */
  isEditorMode?: boolean;
  activeEditorTool?: EditorToolKind;
  /* 选中态（`selectedNoteId` / `selectedNoteIds`）**不再是 prop**：
   * 与 GameCanvas 一致，直接读模块级 `selectionStore`（rAF 内按需
   * getSnapshot()），于是点选不再触发本组件的 React 重渲染。
   * `isMultiSelect` 是交互模式而非选中数据，仍走 prop。 */
  /** 是否处于多选模式（含 Ctrl 临时）。为 true 时才绘制多选框。 */
  isMultiSelect?: boolean;
  /** 快速制谱的吸附细分（拍）。 */
  snapSubdivision?: number;
  /** 快速制谱手势产出的一批音符（与 3D 视图同一 payload）。 */
  onApplyQuickCreateDelta?: (delta: QuickCreateDelta) => void;
  /** 编辑器非播放态的时间轴位置（秒）。 */
  gameTime?: number;
  onSelectEditorNote?: (id: string | null) => void;
  onMoveEditorNote?: (id: string, x: number, y: number) => void;
  /** 多选批量拖拽：一次性提交一组绝对 base 坐标。 */
  onMoveEditorNotes?: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  /** `beat` 来自时间平面选择模式：放置落到所选平面；缺省 = 播放头。 */
  onPlaceEditorNote?: (x: number, y: number, beat?: number) => void;
  /* ---- 皮肤：自定义贴图 + 默认内外框 ---- */
  skinImages?: SkinImageSet | null;
  defaultSkinInnerEnabled?: boolean;
  defaultSkinOuterEnabled?: boolean;
  defaultSkinOuterWidth?: number;
  defaultSkinOuterColor?: string;
  defaultSkinOuterAlpha?: number;
  defaultSkinJudgeWidth?: number;
  /**
   * 顶部判定条（Lite 画质）直接画在本画布上，不占 DOM。
   * 父级在此注册一个 push 接收判定回传；卸载时以 null 注销。
   */
  onRegisterJudgeSink?: (push: ((marker: TimingMarker) => void) | null) => void;
}

function GameCanvas2DImpl(props: GameCanvas2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** 始终指向最新 props，供 rAF 闭包读取（避免重建 effect）。 */
  const propsRef = useRef(props);
  propsRef.current = props;
  /** 由 mount effect 注入的重置函数，供 playSession 变化时调用。 */
  const resetRef = useRef<((chart: ChartData) => void) | null>(null);
  /** mount effect 注入的 resize；渲染倍率变化时单独重算 backing store，不重建渲染器。 */
  const resizeRef = useRef<(() => void) | null>(null);
  /** 本局是否已上报过首帧（resetGame 内复位）。 */
  const firstFrameReportedRef = useRef(false);

  /* playSession / chart 变化 → 重开一局。 */
  useEffect(() => {
    resetRef.current?.(props.chart);
  }, [props.playSession, props.chart]);

  /* 渲染倍率是低频设置项：只重算 canvas 尺寸与 transform，不重建整个 2D 渲染器。 */
  useEffect(() => {
    resizeRef.current?.();
  }, [props.renderScale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    /*
     * `desynchronized: true` —— 低延迟 canvas 呈现路径。
     *
     * 性能依据（Chrome trace，CPU 受限设备）：换到 2D 渲染器后 JS 只占墙钟
     * 4.08%，但 `Commit`（把本帧图层内容交给合成线程）涨到 **8.17%**，且前 6 个
     * 长任务里 89~97% 的时间是纯 Commit —— 其中三次达 190~224ms。全屏 canvas
     * 每帧要搬约 10MB 位图，弱 SoC 的内存带宽扛不住。
     *
     * 该 hint 让 canvas 走自己的缓冲区直接呈现，绕过合成器那份拷贝，
     * 正是给 canvas 游戏准备的路径（Chrome 支持；不支持的浏览器会忽略）。
     * 与 `alpha: false`（不透明，省一次混合）配合效果最好。
     *
     * 代价：低延迟呈现可能带来轻微撕裂（tearing）。如真机观察到撕裂，
     * 把 desynchronized 去掉即可回到原行为（其余优化不受影响）。
     */
    //  调试开关：URL 加 `?nodesync=1` 可临时关掉低延迟路径，便于同机 A/B 对比，
    //  无需改代码重新构建（默认开启）。
    const desyncDisabled =
      typeof window !== 'undefined' && /[?&]nodesync=1/.test(window.location.search);
    const ctx = canvas.getContext('2d', {
      alpha: false,
      desynchronized: !desyncDisabled,
    });
    if (!ctx) return;
    // 测试用：完全禁用图像缩放平滑（贴图放大不再双线性插值）。矢量填充的
    // 抗锯齿 2D Canvas 无法关闭，此项只影响皮肤贴图等 drawImage 缩放。
    ctx.imageSmoothingEnabled = false;

    /* ---------------- 视图 / 投影 ---------------- */
    const view = { w: 0, h: 0, aspect: 1, cd: 4.96, dpr: 1, pxPerUnit: 0 };
    /** 按需渲染的脏标记：任何「画面内容已变」的来源（尺寸 / 谱面 / 时间 / 选中）
     *  都会置位，主循环据此决定是否真的重画一帧。 */
    const renderState = { dirty: true };

    /* ---------------- 顶部判定条（画在本画布上，Lite 专用） ----------------
     * 3D 画质用 DOM + WebGL 的 TimingBar；Lite 本来就只有一个 canvas，
     * 再叠一层 DOM 光效是纯粹的合成开销，所以这里直接用 canvas 2D 画。
     * 语义断点 / 范围 / marker 位置换算与 3D 版同源（timingBarShared），
     * 所以切画质时判定读数是连续的。 */
    const JUDGE_MARK_LIFE = 0.7; // 秒，与 3D 版 shader 的 HIT_LIFE 一致
    const judgeMarks: Array<{ x: number; birth: number; color: string }> = [];
    /** 语义色带缓存（横向渐变 × 垂直羽化），仅宽度变化时重建。 */
    let judgeBarCache: HTMLCanvasElement | null = null;
    let judgeBarCacheW = 0;
    let judgeRimCache: CanvasGradient | null = null;
    let judgeRimW = 0;
    /** 命中光点预渲染精灵：按判定色缓存，避免每帧每 marker 重建径向渐变。 */
    const judgeMarkSpriteCache = new Map<string, HTMLCanvasElement>();
    /** HUD 上下黑边渐变：只随画布尺寸变化，缓存后每帧只 fillRect。 */
    let hudShadeKey = '';
    let hudShadeTop: CanvasGradient | null = null;
    let hudShadeBottom: CanvasGradient | null = null;

    const pushJudgeMark = (m: TimingMarker): void => {
      judgeMarks.push({
        x: markerT(m),
        birth: performance.now(),
        color: JUDGEMENT_COLORS[m.type]?.hex ?? '#ffffff',
      });
      if (judgeMarks.length > 12) judgeMarks.splice(0, judgeMarks.length - 12);
      renderState.dirty = true;
    };

    function fitCameraDistance(aspect: number): number {
      const dV = FIT_HALF / TAN_HALF_FOV;
      const dH = FIT_HALF / (TAN_HALF_FOV * Math.max(aspect, 0.2));
      return Math.max(dV, dH, 4.4);
    }

    function resize(): void {
      const w = canvas!.clientWidth || window.innerWidth;
      const h = canvas!.clientHeight || window.innerHeight;
      /* 1.0 = 原 Lite 的 CSS 像素分辨率（不跟随 devicePixelRatio），保持默认低负载；
       * 设置里的渲染倍率直接作为 backing-store 倍率，CSS 尺寸仍由 h-full/w-full 铺满。
       * 低倍率用 nearest 放大，成本最低；高倍率仍走浏览器缩放以保留超采样收益。 */
      const scale = propsRef.current.renderScale;
      view.dpr = Math.min(2, Math.max(0.25, typeof scale === 'number' && Number.isFinite(scale) ? scale : 1));
      const sizeChanged = view.w !== w || view.h !== h;
      view.w = w;
      view.h = h;
      view.aspect = w / h;
      if (sizeChanged) renderState.dirty = true;
      view.cd = fitCameraDistance(view.aspect);
      view.pxPerUnit = h / (2 * TAN_HALF_FOV * view.cd);
      const nw = Math.round(w * view.dpr);
      const nh = Math.round(h * view.dpr);
      if (canvas!.width !== nw || canvas!.height !== nh) {
        canvas!.width = nw;
        canvas!.height = nh;
        /* 改 canvas.width/height 会重置全部 2D context 状态，必须补回这两项。 */
        ctx!.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
        ctx!.imageSmoothingEnabled = false;
        renderState.dirty = true; // 画布被清空，必须补画一帧
      }
    }
    resizeRef.current = resize;
    let viewportDisposed = false;
    /* 旋屏/回前台时 resize 可能早于最终布局或不发；事件后同步测一次，再延迟补测两次。 */
    const onViewportChanged = () => {
      resize();
      requestAnimationFrame(() => { if (!viewportDisposed) resize(); });
      window.setTimeout(() => { if (!viewportDisposed) resize(); }, 80);
    };
    window.addEventListener('resize', onViewportChanged);
    window.addEventListener('orientationchange', onViewportChanged);
    window.addEventListener('pageshow', onViewportChanged);
    window.addEventListener('focus', onViewportChanged);
    document.addEventListener('visibilitychange', onViewportChanged);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => resize());
      ro.observe(canvas);
    }

    /** 世界坐标 (nx,ny,nz) → 写入 `out`（复用缓冲，避免每帧分配）；超出近/远裁剪返回 false。 */
    function projectInto(out: P2, nx: number, ny: number, nz: number, spawnLimit: number): boolean {
      if (nz < spawnLimit) return false;
      const depth = view.cd - nz;
      if (depth <= 0.1) return false;
      const ndcX = nx / (TAN_HALF_FOV * view.aspect * depth);
      const ndcY = (ny - CAMERA_AXIS_Y) / (TAN_HALF_FOV * depth);
      out.x = view.w * 0.5 * (1 + ndcX);
      out.y = view.h * 0.5 * (1 - ndcY);
      out.scale = view.cd / depth;
      out.alpha = Math.max(0, Math.min(1, (nz - spawnLimit) / FADE_ZONE));
      return true;
    }

    /** 每帧缓存的深度参数：编辑器点击/拖拽发生在 render 之外，命中时也要能按音符
     *  真实 z 换算坐标（与 3D 的 editorDepthRef 同构）。 */
    const editorDepth2D: { layerCurDist: ArrayLike<number>; baseSpeed: number; rt: ChartRuntime | null } = {
      layerCurDist: [0], baseSpeed: 36, rt: null,
    };

    /** 把 z=0 判定面上的世界坐标沿视线重映射到 nz 平面（projectInto 的逆运算）。
     *  projectInto 用 depth = view.cd − nz，screenToWorld 用 depth = view.cd，
     *  故同一点在 nz 平面上的世界坐标 = 原坐标 × (view.cd − nz)/view.cd。 */
    function worldAtDepth(wx: number, wy: number, nz: number): { x: number; y: number } {
      const k = (view.cd - nz) / view.cd;
      // 音符跑到相机背后时比例 ≤ 0，返回 NaN 让命中自然落空 / 拖拽回退 z=0 坐标。
      if (!(k > 0) || !Number.isFinite(k)) return { x: NaN, y: NaN };
      return { x: wx * k, y: (wy - CAMERA_AXIS_Y) * k + CAMERA_AXIS_Y };
    }

    /** 音符（或 slide 子节点在 timeSec）的透视深度，按**所属图层**时间轴计算。 */
    function noteDepth2D(n: PreparedNote, timeSec: number): number {
      const li = n.layerIdx ?? 0;
      const rt = editorDepth2D.rt;
      const nd = rt ? layerDistAt(rt, li, timeSec) : (n.scrollDist ?? 0);
      return JUDGE_Z - (nd - (editorDepth2D.layerCurDist[li] ?? 0)) * editorDepth2D.baseSpeed;
    }

    /** 选中音符所在拍平面的四角投影缓冲（与 drawJudgePlane 的 _planePts 分开）。 */
    const _beatPlanePts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
    /** 只画拍平面的极浅同色填充：不再描边，避免与音符自身的选中线框混在一起。 */
    function drawBeatPlaneFill2D(gz: number, color: string): void {
      // spawnLimit 传极小值 = 不做远裁剪：选中的音符可能还在较远处，平面仍应可见。
      const lim = -1e9;
      for (let i = 0; i < 4; i++) {
        if (!projectInto(_beatPlanePts[i], _TUNNEL_CORNERS[i][0], _TUNNEL_CORNERS[i][1], gz, lim)) return;
      }
      ctx!.save();
      ctx!.beginPath();
      ctx!.moveTo(_beatPlanePts[0].x, _beatPlanePts[0].y);
      for (let i = 1; i < 4; i++) ctx!.lineTo(_beatPlanePts[i].x, _beatPlanePts[i].y);
      ctx!.closePath();
      ctx!.globalAlpha = 0.05; // 非常浅的一层，只提示「不在判定面」
      ctx!.fillStyle = color;
      ctx!.fill();
      ctx!.restore();
    }

    /* ---------------- 时间平面选择模式（3D 同款逻辑，2D 伪透视绘制） ------------- */

    /** 编辑器里最近一次的指针世界坐标（z=0 判定面）。非播放态 `flushPointerMoves`
     *  不跑，故单独记录，供选择阶段实时预览平面。 */
    let tpPointerWorld: { x: number; y: number } | null = null;
    /** 时间平面矩形四角投影缓冲（候选线框与预览平面共用）。 */
    const _tpPts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
    /** 把某深度平面矩形投影到 `_tpPts`；任一角不可见返回 false。 */
    function projectPlaneRect(z: number): boolean {
      // spawnLimit 传极小值 = 不做远裁剪：候选平面本来就在很远处。
      for (let i = 0; i < 4; i++) {
        if (!projectInto(_tpPts[i], _TUNNEL_CORNERS[i][0], _TUNNEL_CORNERS[i][1], z, -1e9)) return false;
      }
      return true;
    }

    /** 时间平面相关的每帧可视数据（候选档位 + z 换算），两个功能共用一份。 */
    interface TimePlaneFrame2D {
      curBeat: number;
      snap: number;
      zAt: (b: number) => number;
      candidates: TimePlaneCandidate[];
    }

    /**
     * 每帧算一次候选档位与深度换算，供「节拍辅助线」与「时间平面选择模式」复用
     * （与 3D `computeTimePlaneFrame` 同口径）。返回 null = 非编辑器 / 缺谱面。
     */
    function computeTimePlaneFrame2D(curTime: number): TimePlaneFrame2D | null {
      const p = propsRef.current;
      const chart = game.chart;
      const rt = game.runtime;
      if (!p.isEditorMode || !chart || !rt) return null;
      const md = chart.metadata;
      const snap = Math.max(0.001, p.snapSubdivision || 0.25);
      const curBeat = Math.round(
        secondsToBeatMultiBpm(curTime, md.bpm, md.offset || 0, md.bpmlist) / snap,
      ) * snap;
      const timeAt = (b: number): number => beatToSecondsMultiBpm(b, md.bpm, md.offset || 0, md.bpmlist);
      const lcd = editorDepth2D.layerCurDist;
      const zAt = (b: number): number =>
        JUDGE_Z - (layerDistAt(rt, 0, timeAt(b)) - (lcd[0] ?? 0)) * editorDepth2D.baseSpeed;
      const scaleAt = (z: number): number => {
        const d = view.cd - z;
        return d > 0.05 ? view.cd / d : 0;
      };
      const candidates = collectTimePlaneCandidates(
        curBeat, snap, zAt, scaleAt, TIME_PLANE_MIN_SCALE, TIME_PLANE_MAX_STEPS,
      );
      return { curBeat, snap, zAt, candidates };
    }

    /**
     * 「节拍辅助线」：与时间平面选择模式**完全无关**，只看手动开关（与 3D 同）。
     * 自由吸附没有离散档位（画出来是一整片密线），不绘制；每档用**各自拍数**的
     * 配色。lite 按 `TIME_PLANE_DRAW_MAX` 截断以控成本。
     */
    function updateBeatGuide2D(frame: TimePlaneFrame2D | null): void {
      if (!frame || !beatGuideStore.getSnapshot().enabled || isFreeSnap(frame.snap)) return;
      const n = Math.min(frame.candidates.length, TIME_PLANE_DRAW_MAX);
      if (n <= 0) return;
      ctx!.save();
      ctx!.globalAlpha = 0.22;
      ctx!.lineWidth = 1;
      for (let i = 0; i < n; i++) {
        const c = frame.candidates[i];
        if (!projectPlaneRect(c.z)) continue;
        ctx!.beginPath();
        ctx!.moveTo(_tpPts[0].x, _tpPts[0].y);
        for (let k = 1; k < 4; k++) ctx!.lineTo(_tpPts[k].x, _tpPts[k].y);
        ctx!.closePath();
        ctx!.strokeStyle = beatPlaneColor(c.beat);
        ctx!.stroke();
      }
      ctx!.restore();
    }

    /**
     * 时间平面选择模式：画指针所指 / 已选平面，并把拍数标签与 × 的屏幕锚点写回
     * `timePlaneStore`（DOM 浮层读取）。候选线框归「节拍辅助线」管，这里不再画。
     * 与 3D `updateTimePlanePreview` 同口径：z=0 不叠填充。
     */
    function updateTimePlane2D(frame: TimePlaneFrame2D | null): void {
      const st = timePlaneStore.getSnapshot();
      const p = propsRef.current;
      if (!p.isEditorMode || !st.enabled || p.activeEditorTool === 'quick-create') {
        if (st.previewBeat !== null) timePlaneStore.setPreview(null);
        return;
      }
      if (!frame) return;
      const { curBeat, zAt, candidates } = frame;

      let targetBeat: number;
      if (st.beat !== null) {
        // 平面固定在所选拍，不随播放头变化（与 3D 一致，避免位置来回跳）。
        targetBeat = st.beat;
      } else {
        if (!tpPointerWorld) {
          timePlaneStore.setPreview(null);
          return;
        }
        const t0 = Math.max(
          Math.abs(tpPointerWorld.x) / PLANE_HALF_X,
          Math.abs(tpPointerWorld.y) / PLANE_HALF_Y,
        );
        targetBeat = pickTimePlaneTarget(candidates, t0) ?? curBeat;
      }

      const planeZ = zAt(targetBeat);
      const color = beatPlaneColor(targetBeat);
      if (projectPlaneRect(planeZ)) {
        ctx!.save();
        ctx!.beginPath();
        ctx!.moveTo(_tpPts[0].x, _tpPts[0].y);
        for (let k = 1; k < 4; k++) ctx!.lineTo(_tpPts[k].x, _tpPts[k].y);
        ctx!.closePath();
        // z=0 时判定面本身已有网格，不再叠填充（边缘线仍留作「已对准当前平面」提示）。
        if (Math.abs(planeZ - JUDGE_Z) > 1e-3) {
          ctx!.globalAlpha = 0.08;
          ctx!.fillStyle = color;
          ctx!.fill();
        }
        ctx!.globalAlpha = 0.9;
        ctx!.strokeStyle = color;
        ctx!.lineWidth = 1.5;
        ctx!.stroke();
        ctx!.restore();
      }

      /* 拍数标签与 × 组成一行，钉在平面右上角上方；平面过时 / 投影失效时固定到
       * 屏幕右上角（与 3D 同一套夹取），避免跟着翻转的投影飞回画面中间。 */
      const pad = 12;
      const BTN_W = 24;      // × 按钮边长（w-6 / h-6）
      const BTN_H = 24;
      const GAP = 6;         // 标签与按钮的间距
      const LABEL_W = 112;   // 标签估算宽度，仅用于左边界夹取
      const outdated = targetBeat < curBeat - 1e-6;
      let anchorX = view.w - pad;
      let anchorY = pad + BTN_H;
      if (!outdated && projectPlaneRect(planeZ)) {
        // _tpPts[2] 正是平面右上角 (PLANE_HALF_X, PLANE_HALF_Y)。
        anchorX = _tpPts[2].x;
        anchorY = _tpPts[2].y - 6;
      }
      anchorX = Math.min(view.w - pad, Math.max(BTN_W + GAP + LABEL_W + pad, anchorX));
      anchorY = Math.min(view.h - pad, Math.max(BTN_H + pad, anchorY));

      timePlaneStore.setPreview({
        beat: targetBeat,
        refBeat: curBeat,
        planeZ,
        labelX: anchorX - BTN_W - GAP,
        labelY: anchorY,
        handleX: anchorX,
        handleY: anchorY,
      });
    }

    const now = (): number => performance.now();

    /* ---------------- 颜色工具 ---------------- */
    /** 从 '#rrggbb' 拆出 rgb 分量（slide 管道渐变用）。
     *  复用同一个三元组：原实现每个 slide 段每帧都 new 一个数组。
     *  调用方必须立即使用（解构），不要长期持有该引用。 */
    const _rgbParts: [number, number, number] = [0, 0, 0];
    function rgbParts(color: string): [number, number, number] {
      _rgbParts[0] = parseInt(color.substr(1, 2), 16);
      _rgbParts[1] = parseInt(color.substr(3, 2), 16);
      _rgbParts[2] = parseInt(color.substr(5, 2), 16);
      return _rgbParts;
    }

    /* ---------------- 皮肤（默认内外框 + 自定义贴图） ----------------
     * 镜像 GameCanvas：无贴图时画 内框(音符色) + 外框(自定义色/宽/透明) + 半透明填充；
     * 有贴图时整块替换为该类型的灰度贴图（按音符色染色）。 */
    const skin = {
      images: null as SkinImageSet | null,
      innerEnabled: true,
      outerEnabled: false,
      outerWidth: 0.05,
      outerColor: '#22d3ee',
      outerAlpha: 1,
      judgeWidth: 0.05,
    };

    /* 灰度贴图按音符色染色：multiply 保留明暗，destination-in 用原图 alpha 复原遮罩。
     * 结果按 (图源, 颜色) 缓存，避免每帧重建。 */
    const tintCache = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>();
    function tintedImage(src: CanvasImageSource, color: string): HTMLCanvasElement {
      let byColor = tintCache.get(src);
      if (!byColor) {
        byColor = new Map<string, HTMLCanvasElement>();
        tintCache.set(src, byColor);
      }
      const hit = byColor.get(color);
      if (hit) return hit;
      const size = 128;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const c = cv.getContext('2d');
      if (c) {
        c.imageSmoothingEnabled = false; // 染色离屏画布同样禁用缩放平滑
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

    /** 以 (cx,cy) 为中心绘制一张按 `color` 染色、尺寸 sizePx、可旋转的贴图。 */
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
      ctx!.save();
      ctx!.translate(cx, cy);
      if (angle) ctx!.rotate(angle);
      ctx!.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx!.drawImage(img, -sizePx / 2, -sizePx / 2, sizePx, sizePx);
      ctx!.restore();
    }

    /** 投影引导贴图（按音符类型取；缺失回退到全局 projection）。 */
    function pickProjImage(nt: NoteType): CanvasImageSource | undefined {
      const s = skin.images;
      if (!s) return undefined;
      if (nt === 'tap') return s.projTap ?? s.projection;
      if (nt === 'touch') return s.projTouch ?? s.projection;
      return s.projSlide ?? s.projection;
    }

    /* ---------------- 形状绘制（与 GameCanvas 的 tap/touch/slide 形状同口径） ---------------- */
    function drawTap(p: P2, color: string, vScale: number, angle: number, fade: number): void {
      const scale = view.pxPerUnit * p.scale * vScale;
      const tex = skin.images?.tap;
      if (tex) {
        drawSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, fade, angle);
        return;
      }
      const half = (TAP_SIZE / 2) * scale;
      if (half < 1) return;
      const w = Math.max(1, skin.outerWidth * scale);
      ctx!.save();
      const rotated = angle !== 0;
      if (rotated) {
        ctx!.translate(p.x, p.y);
        ctx!.rotate(angle); // angle 已是弧度
      }
      const ox = rotated ? 0 : p.x;
      const oy = rotated ? 0 : p.y;
      if (skin.outerEnabled && skin.outerAlpha > 0) {
        ctx!.globalAlpha = skin.outerAlpha * fade;
        ctx!.strokeStyle = skin.outerColor;
        ctx!.lineWidth = w;
        const s = 2 * (half + w / 2);
        ctx!.strokeRect(ox - s / 2, oy - s / 2, s, s);
      }
      ctx!.globalAlpha = 0.18 * fade;
      ctx!.fillStyle = color;
      const f = half * 0.94;
      ctx!.fillRect(ox - f, oy - f, f * 2, f * 2);
      if (skin.innerEnabled) {
        ctx!.globalAlpha = 0.85 * fade;
        ctx!.strokeStyle = color;
        ctx!.lineWidth = 2;
        ctx!.strokeRect(ox - half, oy - half, half * 2, half * 2);
      }
      ctx!.restore();
    }

    function drawTouch(p: P2, color: string, vScale: number, fade: number): void {
      const scale = view.pxPerUnit * p.scale * vScale;
      const tex = skin.images?.touch;
      if (tex) {
        drawSkinImage(tex, p.x, p.y, TOUCH_SIZE * scale, color, fade, 0);
        return;
      }
      const r = (TOUCH_SIZE / 2) * scale;
      if (r < 1) return;
      const w = Math.max(1, skin.outerWidth * scale);
      ctx!.save();
      ctx!.translate(p.x, p.y);
      if (skin.outerEnabled && skin.outerAlpha > 0) {
        ctx!.globalAlpha = skin.outerAlpha * fade;
        ctx!.strokeStyle = skin.outerColor;
        ctx!.lineWidth = w;
        ctx!.beginPath();
        ctx!.arc(0, 0, r + w / 2, 0, Math.PI * 2);
        ctx!.stroke();
      }
      ctx!.globalAlpha = 0.22 * fade;
      ctx!.fillStyle = color;
      ctx!.beginPath();
      ctx!.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx!.fill();
      if (skin.innerEnabled) {
        ctx!.globalAlpha = 0.85 * fade;
        ctx!.strokeStyle = color;
        ctx!.lineWidth = 2;
        ctx!.beginPath();
        ctx!.arc(0, 0, r, 0, Math.PI * 2);
        ctx!.stroke();
      }
      ctx!.restore();
    }

    function drawSlideNode(p: P2, color: string, vScale: number, isHead: boolean, angle: number, fade: number): void {
      const scale = view.pxPerUnit * p.scale * vScale;
      const tex = skin.images?.slide;
      if (tex) {
        /* slide 皮肤贴图为 TAP_SIZE 见方、不旋转（内部自绘菱形），镜像 3D。 */
        drawSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, fade, 0);
        return;
      }
      const half = SLIDE_HALF * scale;
      if (half < 1) return;
      const w = Math.max(1, skin.outerWidth * scale);
      ctx!.save();
      const rotated = angle !== 0;
      if (rotated) {
        ctx!.translate(p.x, p.y);
        ctx!.rotate(angle);
      }
      const ox = rotated ? 0 : p.x;
      const oy = rotated ? 0 : p.y;
      /* 外框（仅头节点，镜像 3D i===0） */
      if (isHead && skin.outerEnabled && skin.outerAlpha > 0) {
        const e = half + w / 2;
        ctx!.globalAlpha = skin.outerAlpha * fade;
        ctx!.strokeStyle = skin.outerColor;
        ctx!.lineWidth = w;
        ctx!.beginPath();
        ctx!.moveTo(ox, oy - e);
        ctx!.lineTo(ox + e, oy);
        ctx!.lineTo(ox, oy + e);
        ctx!.lineTo(ox - e, oy);
        ctx!.closePath();
        ctx!.stroke();
      }
      /* 半透明填充（头 0.2 / 子 0.26，镜像 3D） */
      const f = half * 0.94;
      ctx!.globalAlpha = (isHead ? 0.2 : 0.26) * fade;
      ctx!.fillStyle = color;
      ctx!.beginPath();
      ctx!.moveTo(ox, oy - f);
      ctx!.lineTo(ox + f, oy);
      ctx!.lineTo(ox, oy + f);
      ctx!.lineTo(ox - f, oy);
      ctx!.closePath();
      ctx!.fill();
      /* 内框：头节点 2px、子节点 1px。2D 管道是一整片 ribbon，子节点若无描边
       * 就看不出节点间的连接关系（3D 是立体 mesh，故不需要描边）。 */
      if (skin.innerEnabled) {
        ctx!.globalAlpha = 0.85 * fade;
        ctx!.strokeStyle = color;
        ctx!.lineWidth = isHead ? 2 : 1;
        ctx!.beginPath();
        ctx!.moveTo(ox, oy - half);
        ctx!.lineTo(ox + half, oy);
        ctx!.lineTo(ox, oy + half);
        ctx!.lineTo(ox - half, oy);
        ctx!.closePath();
        ctx!.stroke();
      }
      ctx!.restore();
    }

    function drawPipeCap(p: P2, color: string, alpha: number, scale: number, vScale: number): void {
      if (!p) return;
      const half = Math.max(1.5, SLIDE_HALF * view.pxPerUnit * scale * vScale);
      ctx!.save();
      ctx!.globalAlpha = Math.min(1, alpha * 0.35);
      ctx!.fillStyle = color;
      ctx!.beginPath();
      ctx!.moveTo(p.x, p.y - half);
      ctx!.lineTo(p.x + half, p.y);
      ctx!.lineTo(p.x, p.y + half);
      ctx!.lineTo(p.x - half, p.y);
      ctx!.closePath();
      ctx!.fill();
      ctx!.restore();
    }

    /** 沿任意折线（eased 曲线采样）绘制锥形 ribbon 管道；两端独立按 alpha 渐隐。 */
    function drawPipeCurve(
      samples: { x: number; y: number; scale: number; alpha: number }[],
      color: string,
      brightness: number,
      vScale: number,
    ): void {
      if (!samples || samples.length < 2) return;
      brightness = brightness || 1.0;
      const [cr, cg, cb] = rgbParts(color);
      const n = samples.length;
      _pipeHw.length = n;
      _pipeLX.length = n;
      _pipeLY.length = n;
      _pipeRX.length = n;
      _pipeRY.length = n;
      const baseHW = SLIDE_PIPE_HALF * view.pxPerUnit * vScale;
      for (let i = 0; i < n; i++) {
        _pipeHw[i] = Math.max(1.5, baseHW * samples[i].scale);
      }
      for (let i = 0; i < n; i++) {
        const pa = samples[Math.max(0, i - 1)];
        const pb = samples[Math.min(n - 1, i + 1)];
        const tx = pb.x - pa.x;
        const ty = pb.y - pa.y;
        const tl = Math.sqrt(tx * tx + ty * ty) || 1;
        const nx = -ty / tl;
        const ny = tx / tl;
        const hw = _pipeHw[i];
        _pipeLX[i] = samples[i].x + nx * hw;
        _pipeLY[i] = samples[i].y + ny * hw;
        _pipeRX[i] = samples[i].x - nx * hw;
        _pipeRY[i] = samples[i].y - ny * hw;
      }
      ctx!.save();
      /* 退化（管道几乎被消费殆尽）时 createLinearGradient 会变成零长渐变 →
       * 某些浏览器会在全透明/全不透明之间闪烁，改用纯色填充。 */
      const gDegenerate =
        Math.abs(samples[n - 1].x - samples[0].x) < 0.5 && Math.abs(samples[n - 1].y - samples[0].y) < 0.5;
      /* 渐变不需要每个采样点一个 stop：低分辨率 Lite 下 5 个已足够，
       * 同时把每段的 addColorStop 从 2n 降到最多 10，减少原生分配。 */
      const stopCount = Math.min(4, n - 1);
      /* 只建一个渐变：描边用 0.6α，填充通过 globalAlpha=0.75 得到原来的
       * 0.45α（0.6 × 0.75 = 0.45）。视觉基本等价，但每段少一个 gradient
       * 和一组 color stop —— 长 slide 的 16 段能省一半渐变对象。 */
      let pipeStyle: string | CanvasGradient;
      if (gDegenerate) {
        const midA = Math.min(1, samples[Math.floor(n / 2)].alpha * 0.6 * brightness);
        pipeStyle = `rgba(${cr},${cg},${cb},${midA})`;
      } else {
        const grad = ctx!.createLinearGradient(samples[0].x, samples[0].y, samples[n - 1].x, samples[n - 1].y);
        for (let s = 0; s <= stopCount; s++) {
          const k = Math.round((s / stopCount) * (n - 1));
          const sa = Math.min(1, samples[k].alpha * 0.6 * brightness);
          grad.addColorStop(s / stopCount, `rgba(${cr},${cg},${cb},${sa})`);
        }
        pipeStyle = grad;
      }
      ctx!.fillStyle = pipeStyle;
      ctx!.globalAlpha = 0.75;
      ctx!.beginPath();
      ctx!.moveTo(_pipeLX[0], _pipeLY[0]);
      for (let i = 1; i < n; i++) ctx!.lineTo(_pipeLX[i], _pipeLY[i]);
      for (let i = n - 1; i >= 0; i--) ctx!.lineTo(_pipeRX[i], _pipeRY[i]);
      ctx!.closePath();
      ctx!.fill();
      ctx!.globalAlpha = 1;
      /* 左右两条边合并成一次 stroke：样式相同，视觉与分两次描边一致，
       * 但每段少一次 beginPath/stroke。 */
      ctx!.strokeStyle = pipeStyle;
      ctx!.lineWidth = 1.5;
      ctx!.beginPath();
      for (let i = 0; i < n; i++) {
        if (i === 0) ctx!.moveTo(_pipeLX[i], _pipeLY[i]);
        else ctx!.lineTo(_pipeLX[i], _pipeLY[i]);
      }
      for (let i = 0; i < n; i++) {
        if (i === 0) ctx!.moveTo(_pipeRX[i], _pipeRY[i]);
        else ctx!.lineTo(_pipeRX[i], _pipeRY[i]);
      }
      ctx!.stroke();
      ctx!.restore();
    }

    /** 编辑器选中高亮（黄色外框）。 */
    function drawEditorSelection(p: P2, kind: NoteType, vScale: number, angle: number): void {
      ctx!.save();
      ctx!.translate(p.x, p.y);
      if (angle) ctx!.rotate(angle);
      ctx!.strokeStyle = '#ffd700';
      ctx!.lineWidth = 3;
      ctx!.globalAlpha = 0.95;
      if (kind === 'touch') {
        const r = (TOUCH_SIZE / 2) * view.pxPerUnit * p.scale * vScale * 1.18;
        ctx!.beginPath();
        ctx!.arc(0, 0, r, 0, Math.PI * 2);
        ctx!.stroke();
      } else if (kind === 'slide') {
        const h = SLIDE_HALF * view.pxPerUnit * p.scale * vScale * 1.18;
        ctx!.beginPath();
        ctx!.moveTo(0, -h);
        ctx!.lineTo(h, 0);
        ctx!.lineTo(0, h);
        ctx!.lineTo(-h, 0);
        ctx!.closePath();
        ctx!.stroke();
      } else {
        const s = TAP_SIZE * view.pxPerUnit * p.scale * vScale * 1.18;
        ctx!.strokeRect(-s / 2, -s / 2, s, s);
      }
      ctx!.restore();
    }

    function drawJudgePlane(): void {
      const ok = projectInto(_planePts[0], -PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
      projectInto(_planePts[1], PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
      projectInto(_planePts[2], PLANE_HALF_X, PLANE_HALF_Y, 0, -1000);
      projectInto(_planePts[3], -PLANE_HALF_X, PLANE_HALF_Y, 0, -1000);
      if (!ok) return;
      ctx!.save();
      ctx!.globalAlpha = 0.4;
      ctx!.strokeStyle = '#ffffff';
      ctx!.lineWidth = 2;
      ctx!.beginPath();
      ctx!.moveTo(_planePts[0].x, _planePts[0].y);
      for (let i = 1; i < 4; i++) ctx!.lineTo(_planePts[i].x, _planePts[i].y);
      ctx!.closePath();
      ctx!.stroke();
      ctx!.restore();
    }

    function drawTunnel(spawnLimit: number): void {
      const farZ = spawnLimit;
      ctx!.save();
      ctx!.globalAlpha = 0.18;
      ctx!.strokeStyle = game.accent;
      ctx!.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const c = _TUNNEL_CORNERS[i];
        const okN = projectInto(_p2a, c[0], c[1], 0, -1000);
        const okF = projectInto(_p2b, c[0], c[1], farZ, -100000);
        if (!okN || !okF) continue;
        ctx!.beginPath();
        ctx!.moveTo(_p2b.x, _p2b.y);
        ctx!.lineTo(_p2a.x, _p2a.y);
        ctx!.stroke();
      }
      ctx!.restore();
    }

    /* 背景渐变对象缓存：颜色/高度不变时复用同一个 CanvasGradient，
     * 避免每帧 createLinearGradient + addColorStop。 */
    let bgGrad: CanvasGradient | null = null;
    let bgGradKey = '';
    function drawBackground(): void {
      const key = `${view.h}|${game.bgStart}|${game.bgEnd}`;
      if (!bgGrad || bgGradKey !== key) {
        const g = ctx!.createLinearGradient(0, 0, 0, view.h);
        g.addColorStop(0, game.bgStart);
        g.addColorStop(1, game.bgEnd);
        bgGrad = g;
        bgGradKey = key;
      }
      ctx!.fillStyle = bgGrad;
      ctx!.fillRect(0, 0, view.w, view.h);
      /* 背景媒体层（§3.6）：图片/视频按 bgFit 叠在渐变之上。视频仅取已解码帧。 */
      const mEl = game.bgVideoEl ?? game.bgImgEl;
      if (mEl) {
        const vw = game.bgVideoEl ? game.bgVideoEl.videoWidth : (game.bgImgEl?.naturalWidth ?? 0);
        const vh = game.bgVideoEl ? game.bgVideoEl.videoHeight : (game.bgImgEl?.naturalHeight ?? 0);
        const ready = game.bgVideoEl ? game.bgVideoEl.readyState >= 2 : (game.bgImgEl?.complete && vw > 0);
        if (ready && vw > 0 && vh > 0) {
          let dx = 0, dy = 0, dw = view.w, dh = view.h;
          if (game.bgFit !== 'stretch') {
            const s = game.bgFit === 'contain'
              ? Math.min(view.w / vw, view.h / vh)
              : Math.max(view.w / vw, view.h / vh);
            dw = vw * s; dh = vh * s;
            dx = (view.w - dw) / 2; dy = (view.h - dh) / 2;
          }
          ctx!.save();
          ctx!.globalAlpha = game.bgOpacity;
          ctx!.drawImage(mEl, dx, dy, dw, dh);
          ctx!.restore();
        }
      }
    }

    /* ---------------- 运行时状态（全部在闭包里，不进 React） ---------------- */
    const game = {
      chart: null as ChartData | null,
      /** 谱面运行时预处理结果（滚动距离 / 变速前缀和 / 统计量）。 */
      runtime: null as ChartRuntime | null,
      notes: [] as PreparedNote[],
      events: [] as ResolvedEventEntry[],
      speedPoints: [] as SpeedPoint[],
      nextEventIdx: 0,
      currentSpeedMul: 1,
      currentNoteColor: null as string | null,
      currentText: null as string | null,
      currentTextTimeout: 0,
      /* 背景媒体层（§3.6）：图片/视频经 drawImage 叠在渐变之上。 */
      bgImage: null as string | null,
      bgImgEl: null as HTMLImageElement | null,
      bgVideoEl: null as HTMLVideoElement | null,
      bgFit: 'cover' as string,
      bgOpacity: 1,
      speed: WORLD_UNITS_PER_SECOND,
      speedMul: 1,
      renderDist: 70,
      sizeScale: 1,
      autoPlay: false,
      curTime: 0,
      judged: {} as Record<string, boolean>,
      judgedCount: 0,
      totalNotes: 0,
      lastNoteTime: 0,
      maxSlideSpan: 0,
      score: 0,
      combo: 0,
      maxCombo: 0,
      counts: { 'S-Perfect': 0, Perfect: 0, Good: 0, Miss: 0 } as Record<JudgementType, number>,
      bursts: [] as Burst[],
      songEnded: false,
      pointers: {} as Record<string, PointerState>,
      slideStates: {} as Record<string, SlideRt>,
      touchStates: {} as Record<string, TouchRt>,
      accent: '#06b6d4',
      bgStart: '#050816',
      bgEnd: '#02040c',
      /* bg_change duration 渐变过渡（§3.6）：过渡起始色 + 起始时刻/时长（秒）。 */
      bgFromStart: '#050816',
      bgFromEnd: '#02040c',
      bgTransT0: 0,
      bgTransDur: 0,
      bgTransEase: 'linear' as EasingType,
      noteColor: '#00f0ff',
    };

    function resetGame(chart: ChartData): void {
      // 谱面 / 局次变化 → 画面内容变了，按需渲染需补画一帧。
      renderState.dirty = true;
      firstFrameReportedRef.current = false; // 新的一局：重新等待首帧上报
      judgeMarks.length = 0; // 上一局的判定光点不能残留到新局
      const md = chart.metadata as ChartData['metadata'] & {
        noteColor?: string;
        bgScheme?: { gradientStart?: string; gradientEnd?: string; accentColor?: string };
      };
      game.chart = chart;
      // 谱面运行时预处理层（见 utils/chartRuntime）：解析 + 预计算滚动距离 /
      // 变速前缀和 / 统计量。同一谱面重复进入（重试）命中 WeakMap 缓存，零重算。
      const rt = getChartRuntime(chart);
      game.runtime = rt;
      game.notes = rt.notes;
      /* 图层（Layer）运行时：树随谱面重建；id→音符表供 commitJudge 查 noScore。 */
      layerTree = buildLayerTree(chart);
      layerOffs = layerTree.nodes.map(() => ({ x: 0, y: 0 }));
      noteLayerCache = new WeakMap();
      noteById.clear();
      for (const nn of rt.notes) noteById.set(nn.id, nn);
      game.events = rt.events as ResolvedEventEntry[];
      game.speedPoints = rt.speedPoints;
      game.nextEventIdx = 0;
      game.currentSpeedMul = 1;
      game.currentNoteColor = null;
      game.currentText = null;
      game.currentTextTimeout = 0;
      /* 触发器 { ref } 查找表：顶层 events + 各图层事件轴。 */
      eventById2D.clear();
      for (const ev of rt.events as ResolvedEventEntry[]) if (ev.id) eventById2D.set(ev.id, ev);
      const lyrs = chart.layers;
      if (lyrs) {
        for (const l of lyrs) {
          for (const ev of (l.events ?? []) as ResolvedEventEntry[]) {
            if (ev.id) eventById2D.set(ev.id, ev);
          }
        }
      }
      /* 背景媒体层：来自歌曲目录约定文件（bg.jpg / bga.mp4，App 经 bgMedia 传入）。
       * 优先级 video > image；铺满 cover、不透明 1。谱面不再携带媒体背景。 */
      const _bm = propsRef.current.bgMedia;
      game.bgFit = 'cover';
      game.bgOpacity = 1;
      if (_bm?.video) setBgMedia2D('video', _bm.video);
      else if (_bm?.image) setBgMedia2D('image', _bm.image);
      else setBgMedia2D(null);
      game.totalNotes = rt.totalNotes;
      game.lastNoteTime = rt.lastNoteTime;
      /* maxSlideSpan：slide 头离开窗口 pastBuffer 后，其子节点仍可能未判定 →
       * 用最大 slide 跨度扩展过去窗口，避免子节点被漏判（移植自完整版 9f04e42）。
       * 已由预处理层一并算好。 */
      game.maxSlideSpan = rt.maxSlideSpan;
      game.judged = {};
      game.judgedCount = 0;
      game.score = 0;
      game.combo = 0;
      game.maxCombo = 0;
      game.counts = { 'S-Perfect': 0, Perfect: 0, Good: 0, Miss: 0 };
      game.bursts = [];
      game.songEnded = false;
      game.curTime = 0;
      game.pointers = {};
      game.slideStates = {};
      game.touchStates = {};
      const p = propsRef.current;
      game.speedMul = p.speedMultiplier;
      game.renderDist = p.noteRenderDistance;
      game.sizeScale = p.noteSizeScale;
      game.autoPlay = p.autoPlay;
      const bg = md.bgScheme;
      game.bgStart = (bg && bg.gradientStart) || '#050816';
      game.bgEnd = (bg && bg.gradientEnd) || '#02040c';
      game.accent = (bg && bg.accentColor) || '#06b6d4';
      game.noteColor = md.noteColor || '#00f0ff';
      game.bgTransDur = 0; // 清掉上一局的渐变过渡
    }
    resetRef.current = resetGame;

    /* —— 图层（Layer）运行时（与 3D GameCanvas 同构）——
     * 树随谱面在 resetGame 里重建；偏移每帧每图层一次（render 顶部统一求值）；
     * 音符→图层下标按对象缓存。编辑器与游玩都用**合成后坐标**（所见即所得，
     * 与 3D 编辑器/游玩一致）：渲染、命中、放置、拖拽全部走 base + 合成偏移。 */
    let layerTree: LayerTree | null = null;
    let layerOffs: Array<{ x: number; y: number }> = [{ x: 0, y: 0 }];
    let noteLayerCache = new WeakMap<object, number>();
    const noteById = new Map<string, PreparedNote>();
    function layerIdxOf2D(n: object): number {
      let idx = noteLayerCache.get(n);
      if (idx === undefined) {
        idx = layerTree ? noteLayerIdx(layerTree, n) : 0;
        noteLayerCache.set(n, idx);
      }
      return idx;
    }
    const ZERO_OFF2D = { x: 0, y: 0 };
    /** 当前帧该音符图层的合成偏移（offsetAt(curTime)）—— 编辑器与游玩一致（不再特判 0）。 */
    function offOf2D(n: object): { x: number; y: number } {
      const idx = layerIdxOf2D(n);
      return idx >= 0 && idx < layerOffs.length ? layerOffs[idx] : ZERO_OFF2D;
    }
    function layerOffAtIdx2D(idx: number, t: number): { x: number; y: number } {
      return layerTree ? layerOffsetAt(layerTree, idx, t) : ZERO_OFF2D;
    }
    /** 判定落位偏移（按音符自己 timeSec）——投影引导/打击特效钉落位用（编辑器一致）。 */
    function landingOffOf2D(n: { timeSec?: number }): { x: number; y: number } {
      const t = typeof n.timeSec === 'number' ? n.timeSec : 0;
      return layerOffAtIdx2D(layerIdxOf2D(n), t);
    }
    /* 写入式落位偏移的复用缓冲（热路径：每可见音符每帧）。
     * 各调用点用**各自的** scratch，避免被中途调用（如 commitJudge）串改。 */
    const _projOff2DScratch = { x: 0, y: 0 };
    /** 判定落位偏移 — **写入 out**（零分配）。 */
    function landingOffOf2DInto(n: { timeSec?: number }, out: { x: number; y: number }): void {
      if (!layerTree) { out.x = 0; out.y = 0; return; }
      const t = typeof n.timeSec === 'number' ? n.timeSec : 0;
      layerOffsetAtInto(layerTree, layerIdxOf2D(n), t, out);
    }

    /* ---------------- 打击特效 ---------------- */
    /* burst 对象池：drawBursts 回收失效特效至此，spawnBurst 复用，降低每命中 new 对象
     * 与 GC 抖动（弱机多指连打时尤为明显）。 */
    const burstPool: Burst[] = [];
    function spawnBurst(wx: number, wy: number, j: JudgementType, nt: NoteType, angle: number): void {
      if (!projectInto(_p2a, wx, wy, 0, -1000)) return;
      const vs = game.sizeScale;
      /* 镜像 3D：特效平面 = projSize(nt) 见方；默认环线宽 = defaultSkinJudgeWidth。
       * z=0 处 p.scale 恒为 1。 */
      /* slide 用「菱形对角跨度」= SLIDE_HALF*2（数值等于 TAP_SIZE）而非 SLIDE_SIZE：
       * SLIDE_SIZE 是菱形的一条边（0.707×tap），而 slide 音符本体按对角跨度绘制
       * （贴图 TAP_SIZE 见方 / 无贴图时半对角线 SLIDE_HALF），用 SLIDE_SIZE 会让
       * 特效比音符小 0.707 倍。touch 不受影响：TOUCH_SIZE 在音符侧是直径、在特效
       * 侧是边长，数值恰好相同。落点指示（下面 drawProjection）保持 SLIDE_SIZE 不变。 */
      const sizeWorld = nt === 'touch' ? TOUCH_SIZE : nt === 'slide' ? SLIDE_HALF * 2 : TAP_SIZE;
      const sizePx = sizeWorld * view.pxPerUnit * _p2a.scale * vs;
      const lineWidthPx = Math.max(1, skin.judgeWidth * view.pxPerUnit * _p2a.scale * vs);
      /* 复用池对象（字段全部重写，无需担心残留）。 */
      const b: Burst = burstPool.pop() ?? { x: 0, y: 0, start: 0, dur: 0, color: '', kind: 'tap', sizePx: 0, lineWidthPx: 0, scaleTarget: 1, angle: 0 };
      b.x = _p2a.x; b.y = _p2a.y; b.start = now(); b.dur = 300;
      b.color = JUDGE_COLORS[j]; b.kind = nt; b.sizePx = sizePx; b.lineWidthPx = lineWidthPx;
      b.scaleTarget = JUDGE_SCALE[j] || 1.0; b.angle = typeof angle === 'number' ? angle : 0;
      game.bursts.push(b);
    }

    function drawBursts(): void {
      const t = now();
      /* 原地压缩（代替每帧 new kept 数组）——无 burst 时也零分配。 */
      const bursts = game.bursts;
      let write = 0;
      for (let bi = 0; bi < bursts.length; bi++) {
        const b = bursts[bi];
        const prog = (t - b.start) / b.dur;
        if (prog >= 1) { burstPool.push(b); continue; }
        const multiplier = 1 + (b.scaleTarget - 1) * Math.sin(prog * Math.PI * 0.5);
        const size = b.sizePx * multiplier;
        const alpha = 1 - prog;
        /* 镜像 3D spawnBurst：有 projection 贴图时用贴图（按判定色染色），
         * 否则用默认判定框环（线宽 = defaultSkinJudgeWidth）。 */
        const tex = pickProjImage(b.kind);
        if (tex) {
          drawSkinImage(tex, b.x, b.y, size, b.color, alpha, b.angle);
        } else {
          const half = size / 2;
          ctx!.save();
          ctx!.globalAlpha = alpha;
          ctx!.strokeStyle = b.color;
          ctx!.lineWidth = b.lineWidthPx * multiplier;
          ctx!.translate(b.x, b.y);
          if (b.angle) ctx!.rotate(b.angle);
          if (b.kind === 'touch') {
            ctx!.beginPath();
            ctx!.arc(0, 0, half, 0, Math.PI * 2);
            ctx!.stroke();
          } else if (b.kind === 'slide') {
            ctx!.beginPath();
            ctx!.moveTo(0, -half);
            ctx!.lineTo(half, 0);
            ctx!.lineTo(0, half);
            ctx!.lineTo(-half, 0);
            ctx!.closePath();
            ctx!.stroke();
          } else {
            ctx!.strokeRect(-half, -half, half * 2, half * 2);
          }
          ctx!.restore();
        }
        bursts[write++] = b;
      }
      bursts.length = write;
    }

    /* ---------------- 音符触发器（§3.4）---------------- */
    /* { ref } 形式需要 id → 事件表（顶层 + 各图层事件轴）。 */
    const eventById2D = new Map<string, ResolvedEventEntry>();
    /** 执行触发器事件：只支持运行时可即时生效的类型（变速/偏移已预先积分，忽略）。 */
    function dispatchTrigger2D(note: PreparedNote, j: JudgementType): void {
      if (!note.trigger) return;
      const evts = resolveTriggerEvents(note, j, (id) => eventById2D.get(id));
      const t = game.curTime;
      for (const e of evts) {
        if (isTriggerEventUnsupported(e)) continue;
        if (e.eventType === 'text_display') {
          game.currentText = e.text || '';
          const dur = typeof e.textDuration === 'number' ? e.textDuration : 2;
          game.currentTextTimeout = t + dur;
        } else if (e.eventType === 'note_color_change' && e.noteColor) {
          game.currentNoteColor = e.noteColor;
        } else if (e.eventType === 'bg_change') {
          // 背景渐变缓存键含 bgStart|bgEnd，修改后自动重建；duration 过渡同样生效。
          applyBgChange(e.gradientStart, e.gradientEnd, e.duration, e.easing, t);
        }
      }
    }

    /* ---------------- 背景媒体层（§3.6）---------------- */
    /* 图片按 URL 缓存，避免 bg_change 反复切换时重复下载/解码。 */
    const bgImgCache = new Map<string, HTMLImageElement>();
    function setBgMedia2D(kind: 'image' | 'video' | null, src?: string): void {
      if (!kind || !src) {
        game.bgImage = null;
        game.bgImgEl = null;
        if (game.bgVideoEl) { game.bgVideoEl.pause(); game.bgVideoEl = null; }
        return;
      }
      game.bgImage = src;
      if (kind === 'video') {
        let v = game.bgVideoEl;
        if (!v) { v = document.createElement('video'); game.bgVideoEl = v; }
        if (v.getAttribute('src') !== src) {
          v.src = src; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true;
        }
        v.play().catch(() => { /* 自动播放被拒：静默 */ });
      } else {
        if (game.bgVideoEl) { game.bgVideoEl.pause(); game.bgVideoEl = null; }
        let img = bgImgCache.get(src);
        if (!img) { img = new Image(); img.src = src; bgImgCache.set(src, img); }
        game.bgImgEl = img;
      }
    }

    /* ---------------- 判定提交 ---------------- */
    function commitJudge(
      id: string,
      j: JudgementType,
      dt: number,
      wx?: number,
      wy?: number,
      nt?: NoteType,
      angle?: number,
    ): void {
      if (game.judged[id]) return;
      game.judged[id] = true;
      /* 不计分音符（noScore）：参与判定，但不计分 / 不计数量（judgedCount）/ 不计连击。
       * id 形如 `headId` 或 `headId#idx`，按头节点查旗标（slide 子节点继承头语义）。 */
      const noScore = noteById.get(id.split('#')[0])?.noScore === true;
      if (!noScore) game.judgedCount++;
      const sc = noScore ? 0 : calculateNoteScore(j, game.totalNotes);
      if (!noScore) {
        game.score += sc;
        if (j === 'Miss') game.combo = 0;
        else {
          game.combo++;
          if (game.combo > game.maxCombo) game.maxCombo = game.combo;
        }
        game.counts[j]++;
      }
      if (typeof wx === 'number' && typeof wy === 'number' && nt) {
        spawnBurst(wx, wy, j, nt, angle ?? 0);
      }
      /* 音符触发器（§3.4）：slide 子节点沿用头节点的 trigger。 */
      const trigNote = noteById.get(id.split('#')[0]);
      if (trigNote) dispatchTrigger2D(trigNote, j);
      /* 回流 App：驱动其 stats/HUD（与 GameCanvas onJudgement 语义一致）。 */
      propsRef.current.onJudgement({
        id,
        type: j,
        x: wx ?? 0,
        y: wy ?? 0,
        deltaT: dt,
        scoreGained: sc,
        createdAt: now(),
        noteType: nt ?? 'tap',
        noScore: noScore || undefined,
      });
    }

    /* ---------------- 窗口搜索 / z 推导（镜像 GameCanvas） ---------------- */
    /**
     * 未来窗秒数：必须按谱面**最小流速**扩宽（与 GameCanvas 正流速分支同构）。
     * 慢速 / 冻结（speed → 0）段里，同样的 Δz 对应更长的 Δt —— 用常数流速
     * (`game.speed * game.speedMul`) 算窗会把仍然可见的音符排除在窗口外
     * （表现为「编辑器内音符消失」）。`minSpeed = 0` 得到 +Infinity，恰好覆盖
     * 到谱面末尾，正是冻结段的正确语义。负流速不走这里（渲染改走距离窗），
     * 保守取 1，避免误把窗口收窄。
     */
    function futureBufferSec(spawnLimit: number): number {
      const baseSpeed = game.speed * game.speedMul;
      const ms = game.runtime ? game.runtime.minSpeed : 1;
      const minSpeed = ms >= 0 ? ms : 1;
      return -spawnLimit / (baseSpeed * minSpeed) + 0.3;
    }

    /**
     * 时间窗（**判定语义**，与流速符号无关）：音符按 timeSec 升序 → 二分。
     * 判定天然是时间事件（命中窗 / 迟 Miss / slide 跨度），故含负流速时也用它。
     */
    function timeWindow(curTime: number, spawnLimit: number): { first: number; last: number } {
      const pastBuffer = 0.3 + (game.maxSlideSpan || 0);
      const futureBuffer = futureBufferSec(spawnLimit);
      const pastTh = curTime - pastBuffer;
      const futureTh = curTime + futureBuffer;
      let lo = 0;
      let hi = game.notes.length;
      let mid = 0;
      while (lo < hi) {
        mid = (lo + hi) >> 1;
        if (game.notes[mid].timeSec < pastTh) lo = mid + 1;
        else hi = mid;
      }
      const first = lo;
      lo = first;
      hi = game.notes.length;
      while (lo < hi) {
        mid = (lo + hi) >> 1;
        if (game.notes[mid].timeSec <= futureTh) lo = mid + 1;
        else hi = mid;
      }
      return { first, last: lo };
    }

    /** 负速候选缓冲（原地复用，零逐帧分配）。 */
    let negStamp: Int32Array | null = null;
    let negCand: Int32Array | null = null;
    let negFrame = 0;

    /**
     * 渲染窗。正常流速（无负速事件）沿用时间窗，`order` 为 null（按 notes 原序）。
     *
     * 含负流速时时间序与空间序不一致：逐层用各自的 `scrollDist` 索引二分出可见
     * 区间，合并成候选下标表。判定仍由 `processAllNotes` 的时间窗负责。
     */
    function renderWindow(
      curTime: number,
      spawnLimit: number
    ): { first: number; last: number; order: Int32Array | null } {
      const rt = game.runtime;
      if (!rt || !rt.hasNegativeSpeed) {
        const w = timeWindow(curTime, spawnLimit);
        return { first: w.first, last: w.last, order: null };
      }
      const u = game.speed * game.speedMul;
      if (rt.notesByLayerDist && u > 0) {
        if (!negStamp || negStamp.length !== game.notes.length) {
          negStamp = new Int32Array(game.notes.length);
        }
        if (!negCand || negCand.length < game.notes.length) {
          negCand = new Int32Array(game.notes.length);
        }
        const frame = ++negFrame;
        const n = appendVisibleLayerCandidates(
          rt, rt.layerCurDist, u, spawnLimit, 6, negCand, negStamp, frame, 0,
        );
        if (n >= 0) return { first: 0, last: n, order: negCand };
      }
      /* 理论兜底：索引未建立或流速尺度非法时才回全谱。 */
      return { first: 0, last: game.notes.length, order: null };
    }

    /**
     * 音符 z（透视深度）。
     * `noteDist` = 预处理层算好的该音符滚动距离；`curDist` = 该音符**所属图层**在
     * 当前时刻的滚动距离（图层流速已积分在内，由每帧 `updateLayerCurDist` 求得）。
     * 二者均由调用方无条件提供（PreparedNote / layerCurDist 已保证必填），
     * 判定时刻两者相等 → z = JUDGE_Z。
     */
    function noteZPos(baseSpeed: number, noteDist: number, curDist: number): number {
      return JUDGE_Z - (noteDist - curDist) * baseSpeed;
    }

    /* ---------------- slide 运行态助手 ---------------- */
    /** slide 节点视图（head + 子节点）。自带 `scrollDist`（预处理层预计算的滚动距离），
     *  使 noteZPos 不必再对每个节点线性扫描变速点。 */
    type SlideNodeView = { x: number; y: number; timeSec: number; angle: number; easing?: EasingType; scrollDist: number };

    /**
     * 节点视图缓存：原实现每帧调用两次（processSlide + render），每次为
     * 每个 slide 重新构造 N+1 个对象 → 密集 slide 谱面下 GC 压力大。
     * 以 note 对象为键缓存（WeakMap）：谱面被替换（切歌 / 编辑器改动生成新对象）
     * 时自然失效，返回的是最新值。与 3D 侧 `getAllNodes` 的缓存策略一致。
     */
    const slideNodesCache = new WeakMap<PreparedNote, SlideNodeView[]>();

    function getAllSlideNodes(note: PreparedNote): SlideNodeView[] {
      let nodes = slideNodesCache.get(note);
      if (!nodes) {
        nodes = [
          { x: note.x, y: note.y, timeSec: note.timeSec, angle: note.angle ?? 0, easing: note.easing, scrollDist: note.scrollDist },
        ];
        if (note.resolvedNodes) {
          for (const rn of note.resolvedNodes) {
            nodes.push({ x: rn.x, y: rn.y, timeSec: rn.timeSec, angle: rn.angle ?? 0, easing: rn.easing, scrollDist: rn.scrollDist });
          }
        }
        slideNodesCache.set(note, nodes);
      }
      /* 每帧重同步：base + 当前帧图层偏移（与 3D getAllNodesEff 同构——
       * 渲染（节点/管线采样/截面/端帽）与判定共用同一份「合成后坐标」）。 */
      const off = offOf2D(note);
      nodes[0].x = note.x + off.x;
      nodes[0].y = note.y + off.y;
      if (note.resolvedNodes) {
        for (let i = 0; i < note.resolvedNodes.length; i++) {
          nodes[i + 1].x = note.resolvedNodes[i].x + off.x;
          nodes[i + 1].y = note.resolvedNodes[i].y + off.y;
        }
      }
      return nodes;
    }

    function getSlideRt(noteId: string, nodeCount: number): SlideRt {
      let rt = game.slideStates[noteId];
      if (!rt || rt.nodes.length !== nodeCount) {
        rt = { boundPointerIds: {}, nodes: [], headReleasePending: false };
        for (let i = 0; i < nodeCount; i++) {
          rt.nodes.push({
            judged: false,
            missLocked: false,
            everInZone: false,
            lastInsideTime: null,
            lastInsidePointerId: null,
            arrivalChecked: false,
            tailLockedSPerfect: false,
            earlySPLocked: false,
            earlyTouchIds: [],
          });
        }
        game.slideStates[noteId] = rt;
      }
      return rt;
    }

    /* ---------------- 事件处理 ---------------- */
    /* bg_change 的 duration 过渡（与 3D applyBgEvent 同规）：把渐变色在 duration
     * 秒内按 easing 从旧值缓动到新值。实现为每帧把插值色写回 game.bgStart/bgEnd
     * （背景渐变缓存键含色值 → 过渡期间每帧重建一次渐变，成本可忽略）；
     * 过渡结束/重开局自然落定。 */
    function parseHexColor(s: string): [number, number, number] | null {
      const t = s.trim();
      let m = /^#([0-9a-f]{6})$/i.exec(t);
      if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
      m = /^#([0-9a-f]{3})$/i.exec(t);
      if (m) return [parseInt(m[1][0] + m[1][0], 16), parseInt(m[1][1] + m[1][1], 16), parseInt(m[1][2] + m[1][2], 16)];
      return null;
    }
    function lerpHexColor(a: string, b: string, k: number): string {
      const pa = parseHexColor(a);
      const pb = parseHexColor(b);
      if (!pa || !pb) return k < 0.5 ? a : b;
      const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * k));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }
    /** 应用一条 bg_change：duration > 0 记录过渡，随后直接落目标色。 */
    function applyBgChange(start: unknown, end: unknown, duration: unknown, easing: unknown, tNow: number): void {
      const dur = typeof duration === 'number' && duration > 0 ? duration : 0;
      if (dur > 0) {
        game.bgFromStart = game.bgStart;
        game.bgFromEnd = game.bgEnd;
        game.bgTransT0 = tNow;
        game.bgTransDur = dur;
        game.bgTransEase = (typeof easing === 'string' ? easing : 'linear') as EasingType;
      }
      if (typeof start === 'string') game.bgStart = start;
      if (typeof end === 'string') game.bgEnd = end;
    }
    /** 每帧调用（drawBackground 之前）：过渡期间把插值色写回 bgStart/bgEnd。 */
    function tickBgTransition(curTime: number): void {
      if (game.bgTransDur <= 0) return;
      const tau = (curTime - game.bgTransT0) / game.bgTransDur;
      if (tau <= 0 || tau >= 1) { game.bgTransDur = 0; return; }
      const e = (EASING_FNS as Record<string, (t: number) => number>)[game.bgTransEase] ?? EASING_FNS.linear;
      const k = e(tau);
      game.bgStart = lerpHexColor(game.bgFromStart, game.bgStart, k);
      game.bgEnd = lerpHexColor(game.bgFromEnd, game.bgEnd, k);
    }
    function processEvents(curTime: number): void {
      const evts = game.events;
      while (game.nextEventIdx < evts.length && evts[game.nextEventIdx].timeSec <= curTime) {
        const evt = evts[game.nextEventIdx];
        if (evt.eventType === 'speed_change' && typeof evt.speed === 'number') {
          game.currentSpeedMul = evt.speed;
        } else if (evt.eventType === 'text_display') {
          game.currentText = evt.text || '';
          const dur = typeof evt.textDuration === 'number' ? evt.textDuration : 2;
          game.currentTextTimeout = curTime + dur;
        } else if (evt.eventType === 'note_color_change' && evt.noteColor) {
          game.currentNoteColor = evt.noteColor;
        } else if (evt.eventType === 'bg_change') {
          // 背景渐变缓存键含 game.bgStart|game.bgEnd，修改后会自动重建渐变。
          // duration > 0 时按秒缓动过渡；媒体层由歌曲文件决定（旧 bgImage/bgVideo 忽略）。
          applyBgChange(evt.gradientStart, evt.gradientEnd, evt.duration, evt.easing, curTime);
        }
        game.nextEventIdx++;
      }
      if (game.currentText && curTime > game.currentTextTimeout) game.currentText = null;
    }

    /* ---------------- slide 判定 ----------------
     * 判定规则统一走纯逻辑核心 systems/slideJudge.processSlideCore（3D / 2D / Lite 共用
     * 同一套语义，消除此前三份实现各自复制导致的行为分叉）。这里只做适配：
     * Record<string, PointerState> 指针 + Record<string, boolean> 绑定容器 → 核心的中立入参，
     * 并把提交回调接到本端的计分 / 音效 / 特效上。 */
    function processSlide(note: PreparedNote, curTime: number): void {
      if (note.fake) return; /* 假音符：整条 slide 链不判定、不产生 Miss */
      const allNodes = getAllSlideNodes(note);
      const rt = getSlideRt(note.id, allNodes.length);

      /* 复用缓冲：去掉每帧新建数组 + 每指对象 + Object.keys 快照。 */
      _slidePtrs.length = 0;
      for (const pid in game.pointers) {
        if (!Object.prototype.hasOwnProperty.call(game.pointers, pid)) continue;
        const p = game.pointers[pid];
        pushSlidePtrStr(pid, p.x, p.y, p.down);
      }

      processSlideCore<string>({
        nodes: allNodes,
        rt: rt as unknown as SlideJudgeState<string>,
        bound: recordBinding(rt.boundPointerIds),
        pointers: _slidePtrs,
        curTime,
        autoPlay: game.autoPlay,
        commit: (idx, j, dtMs) => {
          const nd = allNodes[idx];
          commitJudge(note.id + '#' + idx, j, dtMs);
          // 与原本 2D 行为一致：Miss 不出音效 / 特效。
          if (j !== 'Miss') {
            globalAudio.playHitSound('slide');
            /* 特效钉落位：反解 base（allNodes 已嵌入 curTime 偏移）再加该节点
             * 自己 timeSec 的落点偏移。 */
            const hd = offOf2D(note);
            const lo = layerOffAtIdx2D(layerIdxOf2D(note), nd.timeSec);
            spawnBurst(nd.x - hd.x + lo.x, nd.y - hd.y + lo.y, j, 'slide', nd.angle);
          }
        },
      });
    }

    /* ---------------- touch 判定（悬停触发） ---------------- */
    function isAnyPointerInside(x: number, y: number, half: number): boolean {
      for (const pid in game.pointers) {
        if (!Object.prototype.hasOwnProperty.call(game.pointers, pid)) continue;
        const p = game.pointers[pid];
        if (!p.active) continue;
        if (Math.abs(p.x - x) < half && Math.abs(p.y - y) < half) return true;
      }
      return false;
    }

    /* tap / touch 判定核心的环境面：合成立即位置（offset 为 0 时直接返回音符本体，
     * 零分配）+ 已判定集合 / 指针查询。 */
    function effectivePos2D(n: PreparedNote): { x: number; y: number } {
      const o = offOf2D(n);
      return o.x === 0 && o.y === 0 ? n : { x: n.x + o.x, y: n.y + o.y };
    }
    const tapEnv2D: TapHitEnv<PreparedNote> = {
      getEffectivePos: effectivePos2D,
      isJudged: (n) => !!game.judged[n.id],
    };
    const touchEnv2D: TouchJudgeEnv<PreparedNote> = {
      getEffectivePos: effectivePos2D,
      isAnyPointerInside,
    };

    function processTouchNote(note: PreparedNote, curTime: number): void {
      if (note.fake) return; /* 假音符：完全不参与判定 */
      /* touch 逐帧判定（悬停触发）已下沉 shared/tapJudge.processTouchCore：
       * 早扫记账 / 到面结算 / 超窗 Miss 的状态机由核心负责，状态就地写回
       * game.touchStates（跨帧保留），判定结论在此提交（音效 / 特效 / 反馈）。 */
      let track = game.touchStates[note.id];
      if (!track) {
        track = createTouchJudgeState();
        game.touchStates[note.id] = track;
      }
      const dec = processTouchCore(note, curTime, game.autoPlay, track, touchEnv2D, tapJudgeDeps);
      if (!dec) return;
      // 落点 = 自身 timeSec 的图层偏移：音效 / 特效 / 反馈一律钉落位。
      const lo = landingOffOf2D(note);
      if (dec.judgement === 'Miss') {
        // 超窗 Miss：带落点提交，不播音效、不爆花（与抽出前一致）。
        commitJudge(note.id, 'Miss', dec.dtMs, note.x + lo.x, note.y + lo.y, 'touch', note.angle ?? 0);
        return;
      }
      commitJudge(note.id, dec.judgement, dec.dtMs);
      globalAudio.playHitSound('touch');
      spawnBurst(note.x + lo.x, note.y + lo.y, dec.judgement, 'touch', note.angle ?? 0);
    }

    /* ---------------- 每帧判定遍历 ---------------- */
    function processAllNotes(curTime: number): void {
      // 判定用时间窗（与流速符号无关）。
      const win = timeWindow(curTime, -game.renderDist);
      for (let i = win.first; i < win.last; i++) {
        const n = game.notes[i];
        if (n.fake) continue; /* 假音符：不判定（仍渲染） */
        if (n.type === 'slide') {
          processSlide(n, curTime);
        } else if (n.type === 'touch') {
          if (!game.judged[n.id]) processTouchNote(n, curTime);
        } else {
          if (!game.autoPlay && !game.judged[n.id] && curTime > n.timeSec + HIT_WINDOW_MS / 1000) {
            const lo = landingOffOf2D(n);
            commitJudge(n.id, 'Miss', 0, n.x + lo.x, n.y + lo.y, 'tap', n.angle ?? 0);
          } else if (game.autoPlay && !game.judged[n.id] && curTime >= n.timeSec) {
            const dt = (curTime - n.timeSec) * 1000;
            const lo = landingOffOf2D(n);
            commitJudge(n.id, 'S-Perfect', dt);
            globalAudio.playHitSound('tap');
            spawnBurst(n.x + lo.x, n.y + lo.y, 'S-Perfect', 'tap', n.angle ?? 0);
          }
        }
      }
    }

    /* ---------------- 渲染 ---------------- */
    function drawProjection(note: { type: NoteType; timeSec: number; x: number; y: number; angle?: number; layerId?: string }, color: string, vScale: number, curTime: number): void {
      /* 编辑器同样画落点提示：3D 版从未按 isEditorMode 屏蔽投影，此前 2D-lite
       * 在这里提前 return，导致编辑器内投影框消失、与 3D 不一致。可见性仍统一由
       * effectToggles.projection / projectionLeadMs / 时间窗决定。 */
      const md = (game.chart && game.chart.metadata) as
        | (ChartData['metadata'] & { effectToggles?: { projection?: boolean } })
        | null;
      const toggles: { projection?: boolean } = (md && md.effectToggles) || {};
      if (toggles.projection === false) return;
      /* 投影引导 = 落点提示，钉在「最终落位」（base + 音符自己 timeSec 的图层偏移），
       * 不随播放中的整列平移跑动（与 3D 行为一致）。 */
      landingOffOf2DInto(note, _projOff2DScratch);
      const loff = _projOff2DScratch; // 复用缓冲（零分配）
      const leadMs = propsRef.current.projectionLeadMs;
      if (leadMs <= 0) return;
      const timeToHitMs = (note.timeSec - curTime) * 1000;
      if (timeToHitMs < 0 || timeToHitMs > leadMs) return;
      const po = Math.max(0, Math.min(0.95, 1 - timeToHitMs / leadMs));
      if (po <= 0.01) return;
      if (!projectInto(_p2a, note.x + loff.x, note.y + loff.y, 0, -1000)) return;
      const projTex = pickProjImage(note.type);
      if (projTex) {
        const szWorld = note.type === 'tap' ? TAP_SIZE : note.type === 'touch' ? TOUCH_SIZE : SLIDE_SIZE;
        drawSkinImage(projTex, _p2a.x, _p2a.y, szWorld * view.pxPerUnit * _p2a.scale * vScale, color, po, note.angle ?? 0);
        return;
      }
      ctx!.save();
      ctx!.globalAlpha = po;
      ctx!.strokeStyle = color;
      ctx!.lineWidth = Math.max(1, skin.judgeWidth * view.pxPerUnit * _p2a.scale * vScale);
      ctx!.translate(_p2a.x, _p2a.y);
      if (note.angle) ctx!.rotate(note.angle);
      if (note.type === 'tap') {
        const sz = TAP_SIZE * view.pxPerUnit * _p2a.scale * vScale;
        ctx!.strokeRect(-sz / 2, -sz / 2, sz, sz);
      } else if (note.type === 'touch') {
        const r = (TOUCH_SIZE / 2) * view.pxPerUnit * _p2a.scale * vScale;
        ctx!.beginPath();
        ctx!.arc(0, 0, r * 0.92, 0, Math.PI * 2);
        ctx!.stroke();
      } else {
        const half = SLIDE_HALF * view.pxPerUnit * _p2a.scale * vScale;
        ctx!.beginPath();
        ctx!.moveTo(0, -half);
        ctx!.lineTo(half, 0);
        ctx!.lineTo(0, half);
        ctx!.lineTo(-half, 0);
        ctx!.closePath();
        ctx!.stroke();
      }
      ctx!.restore();
    }

    /**
     * 顶部 / 底部的渐变黑边。Lite 下这两层原本由 React 的 HUD 容器绘制，
     * 但它们在 canvas 之上，会把判定条和命中光压暗。改到画布内先画，
     * 顺序就对了：黑边 → 色带 → 光点（光还能溢出到色带之外）。
     */
    function drawHudShade(): void {
      if (propsRef.current.isEditorMode) return;
      const g = ctx;
      const w = view.w;
      const h = view.h;
      if (!g || w <= 0 || h <= 0) return;
      g.save();
      const topH = Math.min(96, h * 0.2);
      const botH = Math.min(76, h * 0.16);
      const key = `${w}|${h}`;
      if (hudShadeKey !== key) {
        const tg = g.createLinearGradient(0, 0, 0, topH);
        tg.addColorStop(0, 'rgba(0,0,0,0.55)');
        tg.addColorStop(0.45, 'rgba(0,0,0,0.15)');
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        const bg = g.createLinearGradient(0, h - botH, 0, h);
        bg.addColorStop(0, 'rgba(0,0,0,0)');
        bg.addColorStop(0.45, 'rgba(0,0,0,0.25)');
        bg.addColorStop(1, 'rgba(0,0,0,0.75)');
        hudShadeKey = key;
        hudShadeTop = tg;
        hudShadeBottom = bg;
      }
      if (hudShadeTop && hudShadeBottom) {
        g.fillStyle = hudShadeTop;
        g.fillRect(0, 0, w, topH);
        g.fillStyle = hudShadeBottom;
        g.fillRect(0, h - botH, w, botH);
      }
      g.restore();
    }

    /** 语义色带（横向渐变 × 垂直羽化），按宽度缓存 —— 宽度不变时零成本。 */
    function getJudgeBarCache(w: number): HTMLCanvasElement | null {
      if (judgeBarCache && judgeBarCacheW === w) return judgeBarCache;
      const c = judgeBarCache ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(w));
      c.height = BAR_HEIGHT_PX;
      const g = c.getContext('2d');
      if (!g) return null;
      g.clearRect(0, 0, c.width, c.height);
      const lg = g.createLinearGradient(0, 0, c.width, 0);
      for (let i = 0; i < BAND_STOPS.length; i++) lg.addColorStop(BAND_STOPS[i][0], BAND_STOPS[i][1]);
      g.fillStyle = lg;
      g.fillRect(0, 0, c.width, c.height);
      /* 顶边高光：对应 shader 的 hot = exp(-22·y) / rim = exp(-110·y)。
       * 3D 那边是**加法**（col += white * rim），语义色只是被提亮、并没有被盖成白，
       * 所以这里也必须用 'lighter' 而不是 source-over 覆盖，且范围收窄到顶部 10%。 */
      g.globalCompositeOperation = 'lighter';
      const hg = g.createLinearGradient(0, 0, 0, BAR_HEIGHT_PX * 0.22);
      hg.addColorStop(0, 'rgba(255,255,255,0.42)');
      hg.addColorStop(0.35, 'rgba(255,255,255,0.2)');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hg;
      g.fillRect(0, 0, c.width, BAR_HEIGHT_PX * 0.22);
      g.globalCompositeOperation = 'source-over';
      /* 垂直羽化：顶部实、向下化成雾，曲线按 exp(-4.2·y) × 底部溶解拟合，
       * 与 3D 版同一量级（尾部拖得比纯线性更远，视觉高度才对得上）。 */
      const vg = g.createLinearGradient(0, 0, 0, BAR_HEIGHT_PX);
      vg.addColorStop(0, 'rgba(0,0,0,1)');
      vg.addColorStop(0.10, 'rgba(0,0,0,0.70)');
      vg.addColorStop(0.25, 'rgba(0,0,0,0.40)');
      vg.addColorStop(0.45, 'rgba(0,0,0,0.20)');
      vg.addColorStop(0.70, 'rgba(0,0,0,0.06)');
      vg.addColorStop(0.90, 'rgba(0,0,0,0.01)');
      vg.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = vg;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-over';
      judgeBarCache = c;
      judgeBarCacheW = c.width;
      return c;
    }

    /**
     * 顶部判定条 + 命中光点（画在所有内容之上）。
     * 光点用单条连续径向渐变：白 → 混白判定色 → 判定色 → 透明，
     * 圆心在顶边之上（只露下半圈），叠加方式用 'lighter'（对应 3D 的加光混合）。
     */
    function getJudgeMarkSprite(color: string): HTMLCanvasElement | null {
      const cached = judgeMarkSpriteCache.get(color);
      if (cached) return cached;
      const R = 48;
      const c = document.createElement('canvas');
      c.width = R * 2;
      c.height = R * 2;
      const g = c.getContext('2d');
      if (!g) return null;
      /* 圆心放在顶边中点：调用方只画下半圈，和原代码的 fillRect(-R, 0, ...) 同形。 */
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
      if (propsRef.current.isEditorMode) return;
      const g = ctx;
      const w = view.w;
      if (!g || w <= 0) return;
      g.save();

      /* 缓存按 backstore 宽度生成，绘制时再映射回 CSS 宽；避免在 50% 倍率下
       * 仍维护一张 2× 宽的离屏位图。 */
      const cache = getJudgeBarCache(Math.max(1, Math.round(w * view.dpr)));
      if (cache) {
        /* 0.78：3D 版 shader 的 body 项最高约 base × 0.9，0.55 会明显偏暗，
         * 叠上 HUD 那层黑之后就显得又暗又窄。 */
        g.globalAlpha = 0.78;
        g.drawImage(cache, 0, 0, w, BAR_HEIGHT_PX);
        g.globalAlpha = 1;
      }
      /* 顶边亮脊：同样走加法 —— 只把语义色提亮一点，不能盖成纯白。 */
      if (!judgeRimCache || judgeRimW !== w) {
        const rim = g.createLinearGradient(0, 0, w, 0);
        rim.addColorStop(0, 'rgba(255,255,255,0)');
        rim.addColorStop(0.24, 'rgba(255,255,255,0.24)');
        rim.addColorStop(0.5, 'rgba(255,255,255,0.32)');
        rim.addColorStop(0.76, 'rgba(255,255,255,0.24)');
        rim.addColorStop(1, 'rgba(255,255,255,0)');
        judgeRimCache = rim;
        judgeRimW = w;
      }
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.5;
      g.fillStyle = judgeRimCache;
      g.fillRect(0, 0, w, 1);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';

      if (judgeMarks.length > 0) {
        const now = performance.now();
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < judgeMarks.length; i++) {
          const mk = judgeMarks[i];
          const t = (now - mk.birth) / 1000 / JUDGE_MARK_LIFE;
          if (t > 1) continue;
          /* 与 GL 的 shader 完全同形：命中瞬间就最亮（fade = 1），之后按
           * (1 - t)² 单调衰减，尺寸固定不变 —— GL 里是
           * `fade = 1 - age / HIT_LIFE; fade *= fade`，没有"冲大"这一步。 */
          const fade = 1 - t;
          const alpha = Math.min(1, fade * fade * 1.05);
          const scale = 1;
          const cx = mk.x * w;
          const R = 48 * scale;
          /* 纵向略压扁（不是 0.46 那种"扁平椭圆"）：横向高斯 ~64px，
           * 纵向覆盖到色带下方约 10px —— 与 3D 版一样，光会略微溢出色带，
           * 而不是被闷在 32px 里。 */
          const sy = 0.74;
          const CY = -12;
          const sprite = getJudgeMarkSprite(mk.color);
          if (!sprite) continue;
          g.save();
          g.translate(cx, CY);
          g.scale(1, sy);
          g.globalAlpha = alpha;
          /* 预渲染精灵只含下半圈，高度按原 fillRect 的覆盖范围缩放。 */
          g.drawImage(sprite, -R, 0, R * 2, (BAR_HEIGHT_PX + 24 - CY) / sy);
          g.restore();
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        /* 过期清理放在画完之后：本帧已把它衰减到 0，下一帧自然不再需要补画。 */
        for (let i = judgeMarks.length - 1; i >= 0; i--) {
          if ((now - judgeMarks[i].birth) / 1000 > JUDGE_MARK_LIFE) judgeMarks.splice(i, 1);
        }
      }
      g.restore();
    }

    function render(): void {
      const chart = game.chart;
      const rtNow = game.runtime;
      // chart 与 runtime 在 resetGame 中同处赋值，二者同真同假。
      if (!chart || !rtNow) return;
      const curTime = game.curTime;
      const baseSpeed = game.speed * game.speedMul;
      // 各图层「当前时刻」的滚动距离（图层流速已按图层积分；与 3D 同构，原地更新）。
      const layerCurDist = updateLayerCurDist(rtNow, curTime);
      // 编辑器点击/拖拽发生在 render 之外，缓存本帧深度参数供命中与线框复用。
      editorDepth2D.layerCurDist = layerCurDist;
      editorDepth2D.baseSpeed = baseSpeed;
      editorDepth2D.rt = rtNow;
      const spawnLimit = -game.renderDist;
      /* 编辑器态完全忽略游玩判定状态：`game.judged` 只在 resetGame 清空，而
       * 进入/退出编辑器试玩都不改 playSession → 上一局（或正式试玩）的 Miss /
       * 命中标记会残留，若用它跳过渲染，当前时间之前的音符会「永久消失」。
       * 与 3D 一致：编辑器按时间决定可见性，游玩态才按 judged 退役音符。 */
      const useJudged = !propsRef.current.isEditorMode;
      const vScale = game.sizeScale;
      const colorHex = game.currentNoteColor || game.noteColor;

      /* 图层偏移：每帧每图层一次（与 3D 同构）。编辑器与游玩一致，均用合成后坐标。 */
      if (layerTree && layerOffs.length === layerTree.nodes.length) {
        for (let li = 0; li < layerTree.nodes.length; li++) {
          layerOffsetAtInto(layerTree, li, curTime, layerOffs[li]);
        }
      }

      processEvents(curTime);
      if (!propsRef.current.isEditorMode) processAllNotes(curTime);
      tickBgTransition(curTime);

      drawBackground();
      const toggles = ((chart.metadata as ChartData['metadata'] & { effectToggles?: { gridLines?: boolean } }).effectToggles) || {};
      if (toggles.gridLines !== false) drawTunnel(spawnLimit);

      const win = renderWindow(curTime, spawnLimit);
      const winOrder = win.order;
      /* toDraw 使用模块级条目池：每帧清空重填，复用条目对象与其内嵌 P2。 */
      const toDraw = _toDraw;
      toDraw.length = 0;

      for (let k = win.first; k < win.last; k++) {
        const note = winOrder === null ? game.notes[k] : game.notes[winOrder[k]];
        /* 有效音符色：note.color → 图层色（就近继承 / 图层内 note_color_change）→ 全局 */
        const nc = note.color || (layerTree ? layerColorAt(layerTree, layerIdxOf2D(note), curTime, colorHex) : colorHex);

        if (note.type === 'slide') {
          const allNodes = getAllSlideNodes(note);
          for (let pi = 0; pi < allNodes.length - 1; pi++) {
            const nodeA = allNodes[pi];
            const nodeB = allNodes[pi + 1];
            const cdSlide = layerCurDist[note.layerIdx];
            const zA = noteZPos(baseSpeed, nodeA.scrollDist, cdSlide);
            const zB = noteZPos(baseSpeed, nodeB.scrollDist, cdSlide);
            const judgedA = useJudged && !!game.judged[note.id + '#' + pi];
            const judgedB = useJudged && !!game.judged[note.id + '#' + (pi + 1)];
            if (judgedA && judgedB) continue;
            if (zA < spawnLimit && zB < spawnLimit) continue;
            if (zA > 0 && zB > 0) continue;

            const ex = nodeB.x - nodeA.x;
            const ey = nodeB.y - nodeA.y;
            const dz = zB - zA;
            const segDur = Math.max(1e-4, nodeB.timeSec - nodeA.timeSec);
            let tau = (curTime - nodeA.timeSec) / segDur;
            if (tau < 0) tau = 0;
            else if (tau > 1) tau = 1;
            if (tau >= 0.999) continue;
            /* 二维轨迹缓动：x/y 各自独立曲线，二者不同时 (x,y) 轨迹为弧线。
             * 采样、按住判定点、两端 cap 必须全部走同一对曲线。 */
            const segPair = easingXY(nodeB.easing || 'linear');
            const easeX = segPair.x, easeY = segPair.y;

            // 用该音符**所属图层**的时间轴采样（含图层自身的 speed_change）。
            const nli2 = note.layerIdx;
            const lpts = (rtNow.layerDist[nli2] && rtNow.layerDist[nli2].points) || game.speedPoints;
            let midSpeed = false;
            for (const s of lpts) {
              if (s.timeSec > nodeA.timeSec && s.timeSec < nodeB.timeSec) {
                midSpeed = true;
                break;
              }
            }
            const distAtT = (tt: number): number => layerDistAt(rtNow, nli2, tt);
            const scrollDistA = midSpeed ? distAtT(nodeA.timeSec) : 0;
            const zAtTau = (tt: number): number => {
              if (!midSpeed) return zA + tt * dz;
              return zA - (distAtT(nodeA.timeSec + tt * segDur) - scrollDistA) * baseSpeed;
            };

            let tauBandLo: number;
            let tauBandHi: number;
            if (!midSpeed) {
              if (Math.abs(dz) > 1e-6) {
                const tf = (spawnLimit - zA) / dz;
                const tj = (0 - zA) / dz;
                tauBandLo = Math.min(tf, tj);
                tauBandHi = Math.max(tf, tj);
              } else {
                tauBandLo = -Infinity;
                tauBandHi = Infinity;
              }
            } else {
              let blo = Infinity;
              let bhi = -Infinity;
              for (let bq = 0; bq <= 24; bq++) {
                const bzq = zAtTau(bq / 24);
                if (bzq >= spawnLimit && bzq <= 0) {
                  if (bq / 24 < blo) blo = bq / 24;
                  if (bq / 24 > bhi) bhi = bq / 24;
                }
              }
              if (blo === Infinity) continue;
              tauBandLo = blo;
              tauBandHi = bhi;
            }
            const visLo = Math.max(tau, tauBandLo, 0);
            const visHi = Math.min(1, tauBandHi);
            if (visLo >= visHi) continue;

            /* 采样数按该段在屏幕上的长度自适应：短段少采样、长段仍 16 段。
             * 不做全局降质，近处/长 slide 的平滑度保持原样。 */
            let SEGS = 16;
            if (
              projectInto(_p2a, nodeA.x, nodeA.y, zA, spawnLimit)
              && projectInto(_p2b, nodeB.x, nodeB.y, zB, spawnLimit)
            ) {
              const sdx = _p2b.x - _p2a.x;
              const sdy = _p2b.y - _p2a.y;
              SEGS = Math.max(6, Math.min(16, Math.round(Math.sqrt(sdx * sdx + sdy * sdy) / 14)));
            }
            /* 采样复用缓冲：每根管线重置（drawPipeCurve 即时消费，可跨管线复用）。 */
            const samples = _samples;
            samples.length = 0;
            for (let sk = 0; sk <= SEGS; sk++) {
              const tt = visLo + (visHi - visLo) * (sk / SEGS);
              const wx = nodeA.x + easeX(tt) * ex;
              const wy = nodeA.y + easeY(tt) * ey;
              const wz = zAtTau(tt);
              /* 尾节点尚未出现时，可见带上端止于远平面 spawnLimit；此处
               * zAtTau(visHi) 的浮点误差会让样本(不)满足 nz<spawnLimit 而
               * 被 project 拒掉 → 样本数在 16/17 间抖动 → drawPipeCurve 里
               * 按 k/(n-1) 均布的渐变 stops 整体错位 → 整条管道渐变闪烁。
               * 故越界样本夹到平面重投，保持样本数恒定（不 continue）。 */
              const sp = sampleAt(samples.length);
              if (!projectInto(sp, wx, wy, wz, spawnLimit)
                && !projectInto(sp, wx, wy, Math.max(spawnLimit, wz), spawnLimit)) continue;
              sp.alpha = Math.max(0.1, Math.min(1, (wz - spawnLimit) / FADE_ZONE));
              samples.push(sp);
            }
            if (samples.length < 2) continue;

            /* 管道颜色/亮度：红锁/按住高亮 */
            const slideRt = getSlideRt(note.id, allNodes.length);
            const nextNodeRt = slideRt.nodes[pi + 1];
            const isRed = !!nextNodeRt && nextNodeRt.missLocked && !judgedB;
            let isHolding = false;
            if (!isRed) {
              let hasAnyBound = false;
              const straddles = (zA > 0 && zB < 0) || (zA < 0 && zB > 0);
              let tCross: number | null = null;
              if (straddles) {
                if (!midSpeed) tCross = (0 - zA) / dz;
                else {
                  let ca = 0;
                  let cb = 1;
                  for (let bi = 0; bi < 20; bi++) {
                    const bm = (ca + cb) / 2;
                    if ((zAtTau(bm) > 0) === (zA > 0)) ca = bm;
                    else cb = bm;
                  }
                  tCross = (ca + cb) / 2;
                }
              }
              for (const hbpid in slideRt.boundPointerIds) {
                if (!Object.prototype.hasOwnProperty.call(slideRt.boundPointerIds, hbpid)) continue;
                hasAnyBound = true;
                const hbp = game.pointers[hbpid];
                if (hbp && hbp.down && tCross !== null) {
                  const cx = nodeA.x + easeX(tCross) * ex;
                  const cy = nodeA.y + easeY(tCross) * ey;
                  if (Math.abs(hbp.x - cx) < SLIDE_HIT_HALF && Math.abs(hbp.y - cy) < SLIDE_HIT_HALF) {
                    isHolding = true;
                    break;
                  }
                }
              }
              if (!hasAnyBound) isHolding = false;
            }
            let brightness = 1.0;
            if (isHolding) brightness = isRed ? 2.7 : 2.3;
            else if (isRed) brightness = 1.7;
            const pipeColor = isRed ? SLIDE_RED : nc;
            drawPipeCurve(samples, pipeColor, brightness, vScale);

            /* 两端截面 cap，靠近判定面时平滑淡入 */
            const capZ = 0.4;
            const wz0 = zAtTau(visLo);
            const wzN = zAtTau(visHi);
            const capA0 = Math.max(0, 1 - Math.abs(wz0) / capZ);
            const capAN = Math.max(0, 1 - Math.abs(wzN) / capZ);
            if (capA0 > 0.01
              && projectInto(_p2a, nodeA.x + easeX(visLo) * ex, nodeA.y + easeY(visLo) * ey, wz0, spawnLimit)) {
              drawPipeCap(_p2a, pipeColor, capA0 * Math.min(1, brightness), _p2a.scale, vScale);
            }
            if (capAN > 0.01
              && projectInto(_p2b, nodeA.x + easeX(visHi) * ex, nodeA.y + easeY(visHi) * ey, wzN, spawnLimit)) {
              drawPipeCap(_p2b, pipeColor, capAN * Math.min(1, brightness), _p2b.scale, vScale);
            }
          }
          /* slide 节点 + 落地投影引导 */
          for (let nj = 0; nj < allNodes.length; nj++) {
            if (useJudged && game.judged[note.id + '#' + nj]) continue;
            const nz = noteZPos(baseSpeed, allNodes[nj].scrollDist, layerCurDist[note.layerIdx]);
            const ent = toDrawAt(toDraw.length);
            if (projectInto(ent.p, allNodes[nj].x, allNodes[nj].y, nz, spawnLimit)) {
              ent.kind = 'slide';
              ent.color = nc;
              ent.id = nj === 0 ? note.id : note.id + '#' + nj;
              ent.noteId = note.id;
              ent.nodeIdx = nj;
              ent.isHead = nj === 0;
              ent.angle = allNodes[nj].angle;
              toDraw.push(ent);
            }
            if (nj === 0) {
              /* 传头节点原始 base（allNodes 已嵌入 curTime 偏移），由 drawProjection 内部钉落位。
                 复用 _projArg 合成参数，避免每 slide 每帧一个对象字面量。 */
              _projArg.type = 'slide';
              _projArg.timeSec = note.timeSec;
              _projArg.x = note.x;
              _projArg.y = note.y;
              _projArg.angle = note.angle;
              _projArg.layerId = note.layerId;
              drawProjection(_projArg, nc, vScale, curTime);
            }
          }
        } else {
          if (useJudged && game.judged[note.id]) continue;
          const tz = noteZPos(baseSpeed, note.scrollDist, layerCurDist[note.layerIdx]);
          const off = offOf2D(note);
          const ent = toDrawAt(toDraw.length);
          if (projectInto(ent.p, note.x + off.x, note.y + off.y, tz, spawnLimit)) {
            ent.kind = note.type;
            ent.color = nc;
            ent.id = note.id;
            ent.noteId = note.id;
            ent.nodeIdx = 0;
            ent.isHead = true;
            ent.angle = note.angle ?? 0;
            toDraw.push(ent);
            drawProjection(note, nc, vScale, curTime);
          }
        }
      }

      if (toggles.gridLines !== false) drawJudgePlane();
      /* 时间平面相关：候选档位换算一次，分别驱动两个互不依赖的功能。
       * 都画在判定面之上、音符之下（不遮挡音符本体）。 */
      const pr2d = propsRef.current;
      const needTpFrame = pr2d.isEditorMode && (
        beatGuideStore.getSnapshot().enabled ||
        (timePlaneStore.getSnapshot().enabled && pr2d.activeEditorTool !== 'quick-create')
      );
      const tpFrame2d = needTpFrame ? computeTimePlaneFrame2D(curTime) : null;
      updateBeatGuide2D(tpFrame2d);
      updateTimePlane2D(tpFrame2d);

      const inEditor = propsRef.current.isEditorMode;
      for (const item of toDraw) {
        const fade = inEditor ? 1 : item.p.alpha;
        if (item.kind === 'tap') drawTap(item.p, item.color, vScale, item.angle, fade);
        else if (item.kind === 'touch') drawTouch(item.p, item.color, vScale, fade);
        else {
          drawSlideNode(item.p, item.color, vScale, item.isHead, item.angle, fade);
        }
      }

      /* 编辑器：选中音符高亮（单选焦点）。选中态读模块级 store 而非 props，
       * 故点选不再触发本组件的 React 重渲染。 */
      const selSnap = selectionStore.getSnapshot();
      const selFocus = selSnap.focus;
      /* 顺带把选中单位的屏幕像素位置回写给 DOM 浮层（item.p 已是画布 CSS 像素）。 */
      let focusAnchorWritten = false;
      if (propsRef.current.isEditorMode && selFocus) {
        /* 非判定面时只画极浅的拍平面填充（不描边，避免与音符选中框混淆）：
         * 颜色按选中单位自己的拍数，深度按所属图层时间轴算，与 3D 同构。 */
        const selHash = selFocus.indexOf('#');
        const selHead = noteById.get(selHash >= 0 ? selFocus.slice(0, selHash) : selFocus);
        if (selHead) {
          const selUnit = selHash >= 0
            ? selHead.resolvedNodes?.[parseInt(selFocus.slice(selHash + 1), 10) - 1]
            : selHead;
          const selT = selUnit && typeof selUnit.timeSec === 'number' ? selUnit.timeSec : selHead.timeSec;
          const selBeat = selUnit && typeof selUnit.beat === 'number' ? selUnit.beat : selHead.beat;
          const selZ = noteDepth2D(selHead, selT);
          /* 拍平面填充只在**单选**（集合恰好 1 个）时显示：多选时多个平面会互相
           * 叠色，反而看不清；多选本身已有逐个音符的黄色框做提示。 */
          /* 「就在当前拍」按**拍数**判断（与 3D 同口径）：放置拍规整到 0.001，
           * 渲染时钟却是连续值，比 z 深度会把这点舍入误差放大成假平面。
           * 当前拍取自 playheadStore —— 与放置用的是同一个源、同一精度。 */
          const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
          if (selSnap.ids.length === 1 && Math.abs(normalizePlaceBeat(selBeat) - playheadBeat) > 1e-3) {
            drawBeatPlaneFill2D(selZ, beatPlaneColor(selBeat));
          }
        }
        for (const item of toDraw) {
          if (item.id === selFocus) {
            drawEditorSelection(item.p, item.kind, vScale, item.angle);
            /* 2D 伪透视同样随深度放大（p.scale）：按与绘制同源的公式回写音符
             * 屏幕宽度，让浮层左右两列随 Z 分得更开。 */
            const noteW = TAP_SIZE * view.pxPerUnit * item.p.scale * vScale;
            noteAnchorStore.set('perspective', { id: item.id, x: item.p.x, y: item.p.y, noteW });
            focusAnchorWritten = true;
          }
        }
      }
      if (!focusAnchorWritten) noteAnchorStore.set('perspective', null);

      /* 编辑器：多选高亮。与 3D 一致 —— 仅在多选模式下绘制，且跳过焦点音符
       * （它已由上面的单选高亮绘制，避免双框重叠）。 */
      if (propsRef.current.isEditorMode && propsRef.current.isMultiSelect) {
        const selIds = selSnap.ids;
        if (selIds && selIds.length > 0) {
          const selSet = new Set(selIds);
          for (const item of toDraw) {
            if (item.id === selFocus) continue;
            if (selSet.has(item.id)) drawEditorSelection(item.p, item.kind, vScale, item.angle);
          }
        }
      }

      drawBursts();

      /* 上下渐变黑边：Lite 下由画布自己画，替代 React HUD 那两层
       * （它们在 canvas 之上，会把判定条和命中光压暗）。 */
      drawHudShade();

      /* 事件文字（镜像 GameCanvas 事件文本叠层） */
      if (game.currentText) {
        ctx!.save();
        const fontSize = Math.round(view.h * 0.05);
        ctx!.font = `bold ${fontSize}px "Rajdhani", sans-serif`;
        ctx!.textAlign = 'center';
        ctx!.textBaseline = 'middle';
        ctx!.fillStyle = game.accent;
        ctx!.shadowColor = 'rgba(0,0,0,0.8)';
        ctx!.shadowBlur = 10;
        ctx!.fillText(game.currentText, view.w / 2, view.h * 0.35);
        ctx!.restore();
      }

      /* 判定条画在最上层（HUD 文字由 DOM 覆盖在上面，这里只管光）。 */
      drawJudgeBar();

      /* 歌曲结束检测 */
      if (!propsRef.current.isEditorMode && propsRef.current.isPlaying && !game.songEnded && game.totalNotes > 0) {
        if (game.judgedCount >= game.totalNotes || curTime > game.lastNoteTime + 1.5) {
          game.songEnded = true;
          window.setTimeout(() => propsRef.current.onSongEnd(), 600);
        }
      }
    }

    /* ---------------- 输入：屏幕 → 世界（project 的逆运算） ---------------- */
    function screenToWorld(sx: number, sy: number): { x: number; y: number } {
      const depth = view.cd;
      const ndcX = (2 * sx) / view.w - 1;
      const ndcY = 1 - (2 * sy) / view.h;
      return {
        x: ndcX * TAN_HALF_FOV * view.aspect * depth,
        y: ndcY * TAN_HALF_FOV * depth + CAMERA_AXIS_Y,
      };
    }

    /** tap 命中（pointerdown 即时判定）；含同刻重叠合并（方案二）。 */
    /* tap 音符子集（按 timeSec 升序，与 game.notes 同源）。findHitTapNote 只扫这个子集，
     * 不再逐音符跳过非 tap。按 game.notes 引用缓存，换谱时自动失效重建。 */
    let tapNotesCache: PreparedNote[] | null = null;
    let tapNotesCacheKey: PreparedNote[] | null = null;
    function getTapNotes(): PreparedNote[] {
      if (tapNotesCache && tapNotesCacheKey === game.notes) return tapNotesCache;
      tapNotesCache = game.notes.filter((n) => n.type === 'tap');
      tapNotesCacheKey = game.notes;
      return tapNotesCache;
    }

    /* 通用时间窗二分（对任意按 timeSec 升序的数组），供 tap 子集复用。 */
    function timeWindowOf(notes: PreparedNote[], curTime: number, spawnLimit: number): { first: number; last: number } {
      const pastBuffer = 0.3 + (game.maxSlideSpan || 0);
      const futureBuffer = futureBufferSec(spawnLimit);
      const pastTh = curTime - pastBuffer;
      const futureTh = curTime + futureBuffer;
      let lo = 0, hi = notes.length, mid = 0;
      while (lo < hi) { mid = (lo + hi) >> 1; if (notes[mid].timeSec < pastTh) lo = mid + 1; else hi = mid; }
      const first = lo; lo = first; hi = notes.length;
      while (lo < hi) { mid = (lo + hi) >> 1; if (notes[mid].timeSec <= futureTh) lo = mid + 1; else hi = mid; }
      return { first, last: lo };
    }

    function handleTapInput(sx: number, sy: number, pid: string, type: string): void {
      if (propsRef.current.isEditorMode) {
        handleEditorDown(sx, sy, pid);
        return;
      }
      if (!propsRef.current.isPlaying || game.autoPlay) return;
      const w = screenToWorld(sx, sy);
      game.pointers[pid] = { x: w.x, y: w.y, down: true, active: true, type };
      const curTime = game.curTime;
      /* tap 命中（pointerdown 即时判定，含方案二同刻重叠合并）已下沉
       * shared/tapJudge.judgeTapCore。候选仍取 tap 子集 + 二分时间窗，
       * 保持「只扫窗口内 tap」的既有优化。 */
      const tapNotes = getTapNotes();
      const win = timeWindowOf(tapNotes, curTime, -game.renderDist);
      const dec = judgeTapCore(tapNotes.slice(win.first, win.last), w.x, w.y, curTime, tapEnv2D, tapJudgeDeps);
      if (!dec) return;
      commitJudge(dec.note.id, dec.judgement, dec.dtMs);
      globalAudio.playHitSound('tap');
      /* 特效钉落位：`note.x/note.y` 是裸 base，必须补上该音符**自己 timeSec** 的图层偏移
       * （与 3D 的 getLandingPos、以及本文件其余 8 处 spawnBurst 口径一致）——
       * 漏掉会让命中的环出现在 base 处，与渲染中的音符（base+offset）错位。 */
      const lo = landingOffOf2D(dec.note);
      spawnBurst(dec.note.x + lo.x, dec.note.y + lo.y, dec.judgement, 'tap', dec.note.angle ?? 0);
    }

    function handleReleaseInput(pid: string): void {
      delete game.pointers[pid];
    }

    /* 每帧合并的指针移动缓冲（IE11/弱机多指不炸主线程）。 */
    const pendingMoves: Record<string, { sx: number; sy: number; down: boolean; active: boolean; type: string }> = {};
    function flushPointerMoves(): void {
      // for...in：避免每帧分配键数组（对齐 Lite 版写法）。
      for (const pid in pendingMoves) {
        const pm = pendingMoves[pid];
        const w = screenToWorld(pm.sx, pm.sy);
        const ex = game.pointers[pid];
        if (ex) {
          ex.x = w.x;
          ex.y = w.y;
          ex.down = pm.down;
          ex.active = pm.active;
          ex.type = pm.type;
        } else {
          game.pointers[pid] = { x: w.x, y: w.y, down: pm.down, active: pm.active, type: pm.type };
        }
      }
    }

    /* ---------------- 编辑器交互（镜像 GameCanvas 的 useEditorGestures） ---------------- */
    let editorDragging = false;
    let editorDragPid: string | null = null;
    /* 命中即记住拖拽目标 id（不依赖 props.selectedNoteId —— 后者要等 React 更新，
     * 首个 pointermove 可能仍读到旧值，导致拖动错误音符）。 */
    let editorDragTargetId: string | null = null;
    /* 拖拽期间只做**即时视觉覆盖**（直改 runtime 音符坐标），权威提交推迟到拖拽结束
     * （松手/取消）一次性落地 —— 与 3D `liveMoveResolvedNote` + `liveDragStore` 的约定一致。
     * 原先每次 pointermove 都 `onMoveEditorNote` → `setCurrentChart` → 整局 `resetGame`
     *（含全谱重预处理），是编辑器拖动卡顿的主因。 */
    let editorDragLiveX = 0;
    let editorDragLiveY = 0;
    /** 本次拖拽是否真的移动过（纯点击不产生提交，避免无谓重建）。 */
    let editorDragMoved = false;
    /** 多选批量拖拽：起始 base 快照 / 被抓单位 / 松手待提交的绝对位置。 */
    let editorMultiDragUnits: Array<{ id: string; x: number; y: number; beat: number }> | null = null;
    let editorMultiDragGrabId: string | null = null;
    let editorMultiDragPositions: Array<{ id: string; x: number; y: number; beat: number }> | null = null;
    /** 单选：这次按下点在了已选中的音符上（松手不拖动即取消选中）。 */
    let editorClickSelected = false;

    /**
     * 拖拽实时跟随：直接改写 runtime 音符的 base 坐标，使下一帧的窗口化渲染循环即按
     * 新位置绘制（渲染读的正是这些对象），无需任何 React 提交。与 3D
     * `liveMoveResolvedNote`（GameCanvas.tsx）同构。
     *
     * ⚠️ 本组件「按需渲染」（见 loop 的 needRender）：非播放态下只改坐标**不会**触发重绘，
     * 必须显式置脏，否则拖拽画面不动（这正是实时跟随一度失效的原因）。
     */
    function liveMoveResolvedNote2D(id: string, x: number, y: number): void {
      renderState.dirty = true;
      const hashIdx = id.indexOf('#');
      if (hashIdx < 0) {
        const n = noteById.get(id);
        if (n) { n.x = x; n.y = y; }
        return;
      }
      /* tap/touch 链已摊平为独立音符（id 自带 "#i"），优先精确匹配；否则落到 slide 子节点。 */
      const exact = noteById.get(id);
      if (exact) { exact.x = x; exact.y = y; return; }
      const base = id.slice(0, hashIdx);
      const childIdx = parseInt(id.slice(hashIdx + 1), 10) - 1;
      const n = noteById.get(base);
      if (n && n.resolvedNodes && childIdx >= 0 && childIdx < n.resolvedNodes.length) {
        n.resolvedNodes[childIdx].x = x;
        n.resolvedNodes[childIdx].y = y;
      }
    }

    /** 编辑器当前时间轴（播放态读音频时钟，否则读 gameTime）。 */
    function editorCurTime(): number {
      const p = propsRef.current;
      return p.isPlaying ? globalAudio.getCurrentTime() : (p.gameTime ?? 0);
    }

    /** 编辑器当前拍（含 bpmlist 变速，与 3D 的 chartTimeToBeat 同一算法）。 */
    function editorCurBeat(): number {
      const md = game.chart?.metadata;
      if (!md) return 0;
      return secondsToBeatMultiBpm(editorCurTime(), md.bpm, md.offset || 0, md.bpmlist);
    }

    /* ---- 快速制谱：与 3D 渲染器共用 ../systems/quickCreate 的同一份手势引擎，
     *      本文件只负责喂 (beat, x, y) 并转发 delta ---- */
    const qcTracks: Record<string, QCTrack> = {};
    const qc = createQuickCreateController({
      getSnapSubdivision: () => propsRef.current.snapSubdivision ?? 0.25,
      dispatch: (delta: QuickCreateDelta) => {
        try { propsRef.current.onApplyQuickCreateDelta?.(delta); } catch { /* swallow */ }
      },
    });

    /** 命中最近的音符/子节点 id（判定面世界坐标）。比较的是**合成后位置**
     *  （base + 当前帧图层偏移），与渲染/拖拽同一口径。
     *  `placeBeat` 非空 = 放置工具：只接受「放置后会落在同一拍」的候选（与 3D
     *  同口径，防重复落音）；为空 = 选择工具：沿用 [curBeat-0.1, curBeat+0.5]。 */
    function hitTestEditorNote(wx: number, wy: number, placeBeat?: number | null): string | null {
      const chart = game.chart;
      if (!chart) return null;
      const md = chart.metadata;
      const curBeat = secondsToBeatMultiBpm(editorCurTime(), md.bpm, md.offset || 0, md.bpmlist);
      let bestId: string | null = null;
      let bestDist = Infinity;
      for (const n of game.notes) {
        const off = offOf2D(n); // 子节点沿用头节点图层，故头/子共用同一份偏移
        const cands =
          n.type === 'slide'
            ? [
                { id: n.id, x: n.x + off.x, y: n.y + off.y, beat: n.beat, timeSec: n.timeSec, r: 0.7 },
                ...(n.resolvedNodes ?? []).map((sn, i) => ({
                  id: `${n.id}#${i + 1}`,
                  x: sn.x + off.x,
                  y: sn.y + off.y,
                  beat: sn.beat,
                  timeSec: sn.timeSec,
                  r: 0.7,
                })),
              ]
            : [{ id: n.id, x: n.x + off.x, y: n.y + off.y, beat: n.beat, timeSec: n.timeSec, r: n.type === 'tap' ? 0.85 : 0.65 }];
        for (const c of cands) {
          if (placeBeat != null) {
            if (Math.abs(normalizePlaceBeat(c.beat) - placeBeat) > 1e-9) continue;
          } else if (c.beat < curBeat - 0.1 || c.beat > curBeat + 0.5) continue;
          /* 用「看到的实际位置」命中：把 z=0 判定面上的指针重映射到该音符
           * 自身深度的平面，再与合成后位置比较（与 3D pointerAtDepth 同构）。 */
          const at = worldAtDepth(wx, wy, noteDepth2D(n, c.timeSec));
          const d = Math.hypot(at.x - c.x, at.y - c.y);
          if (d < c.r && d < bestDist) {
            bestId = c.id;
            bestDist = d;
          }
        }
      }
      return bestId;
    }

    /** pointerdown：放置工具就放置，否则选择（选中即进入拖拽）。 */
    function handleEditorDown(sx: number, sy: number, pid: string): void {
      const p = propsRef.current;
      const w = screenToWorld(sx, sy);
      const tool = p.activeEditorTool || 'select';
      if (tool === 'quick-create') {
        // 与 3D 一致：按下不落音，等移动/抬起时按手势分类产出音符。
        qcTracks[pid] = qc.createTrack(editorCurTime(), editorCurBeat(), w.x, w.y);
        return;
      }
      const placing = tool === 'place-tap' || tool === 'place-touch' || tool === 'place-slide';
      /* 时间平面选择模式（与 3D useEditorGestures 同口径）：
       * - 选择阶段（beat === null）：点击只确定平面（松手时写入），不选中、不放置。
       * - 放置阶段（beat !== null）：指针落在所选平面矩形内 → 落点拍 = 平面拍
       *   （时间轴已滚过则回落到当前拍），xy 还要重映射到该平面深度；框外沿用当前拍。 */
      const tp = timePlaneStore.getSnapshot();
      // 快速制谱已在上方提前返回，这里不必再排除。
      const tpActive = tp.enabled;
      if (tpActive && tp.beat === null) {
        // 选择阶段顺手清掉可能残留的拖拽状态，避免已选中音符被这次点击拖动。
        editorMultiDragUnits = null;
        editorMultiDragGrabId = null;
        editorMultiDragPositions = null;
        editorDragging = false;
        return;
      }
      const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
      let inPlane = false;
      if (tpActive && tp.beat !== null) {
        const expired = normalizePlaceBeat(tp.beat) < playheadBeat - 1e-6;
        const at = expired ? { x: NaN, y: NaN } : worldAtDepth(w.x, w.y, tp.planeZ);
        inPlane = Number.isFinite(at.x) && Number.isFinite(at.y) &&
          Math.abs(at.x) <= PLANE_HALF_X && Math.abs(at.y) <= PLANE_HALF_Y;
      }
      const planeBeat = tp.beat !== null ? normalizePlaceBeat(tp.beat) : null;
      const targetBeat = inPlane && planeBeat !== null
        ? Math.max(planeBeat, playheadBeat)
        : playheadBeat;
      // 待放置拍与 3D / App 放置函数同源（playheadStore）、同精度（0.001 拍）。
      const placeBeat = placing ? targetBeat : (inPlane ? planeBeat : null);
      let id = hitTestEditorNote(w.x, w.y, placeBeat);
      // 选择工具在平面框内先按平面拍命中；没找到再退回常规时间窗（与 3D 同）。
      if (!id && !placing && inPlane) id = hitTestEditorNote(w.x, w.y, null);
      const selIds = selectionStore.getSnapshot().ids;
      const multiAction = resolveMultiHit(id, selIds, !!p.isMultiSelect);
      editorClickSelected = false;
      if (multiAction === 'grab-multi' && id) {
        /* 已选中：不动集合（无条件 onSelectEditorNote 会把它 toggle 掉），建立
         * 批量拖拽快照；「单击取消」留到松手且确实没移动时补做。 */
        editorMultiDragUnits = collectMultiDragUnits(p.chart, selIds);
        editorMultiDragGrabId = id;
        editorMultiDragPositions = null;
        editorDragging = true;
        editorDragPid = pid;
        editorDragTargetId = id;
        editorDragMoved = false;
        return;
      }
      editorMultiDragUnits = null;
      editorMultiDragGrabId = null;
      editorMultiDragPositions = null;
      if (multiAction === 'toggle-add' && id) {
        p.onSelectEditorNote?.(id); // 未选中 → toggle 加入，本次不拖拽
        return;
      }
      if (placing) {
        // 点/拖同拍已有音符时与选择工具一致：选中并进入拖拽，不再叠加一个新音符。
        if (!id) {
          /* 平面内：把判定面上的指针重映射到平面深度（与 3D 同），落点拍 = 平面拍；
           * 无解时回退原坐标，绝不写 NaN。 */
          let sx2 = w.x;
          let sy2 = w.y;
          if (inPlane) {
            const at = worldAtDepth(w.x, w.y, tp.planeZ);
            if (Number.isFinite(at.x) && Number.isFinite(at.y)) { sx2 = at.x; sy2 = at.y; }
          }
          const cx = roundCoord(clampPlaneX(sx2));
          const cy = roundCoord(clampPlaneY(sy2));
          p.onPlaceEditorNote?.(cx, cy, inPlane ? targetBeat : undefined);
          return;
        }
      }
      // 单选（含放置工具）：再点一次已选中音符，松手不拖动即取消选中。
      editorClickSelected = !!id && !p.isMultiSelect &&
        selectionStore.getSnapshot().ids.includes(id);
      p.onSelectEditorNote?.(id);
      if (id) {
        editorDragging = true;
        editorDragPid = pid;
        editorDragTargetId = id;
        editorDragMoved = false; // 新一次拖拽：待移动后才产生提交
      }
    }

    /** 绑定指针/触摸/鼠标输入；返回解绑函数。
     *  StrictMode 下 effect 会执行两次（mount→cleanup→mount）。若不在 cleanup 里解绑，
     *  同一 canvas 上会叠加两份监听 → 一次点击触发两次（编辑器表现为"一次放两个音符"）。 */
    function bindInput(el: HTMLCanvasElement): () => void {
      const removers: Array<() => void> = [];
      const add = (
        target: EventTarget,
        type: string,
        fn: EventListener,
        opts?: AddEventListenerOptions | boolean,
      ): void => {
        target.addEventListener(type, fn, opts);
        removers.push(() => target.removeEventListener(type, fn, opts));
      };

      let cachedRect: DOMRect | null = null;
      const rect = (): DOMRect => {
        if (!cachedRect) cachedRect = el.getBoundingClientRect();
        return cachedRect;
      };
      const invalidate = (): void => {
        cachedRect = null;
      };
      add(window, 'resize', invalidate);
      add(window, 'scroll', invalidate, true);
      add(window, 'orientationchange', invalidate);

      /* iOS：压掉"同一处双击并按住"弹出的放大镜气泡（loupe）。
         与 3D 画布（GameCanvas.tsx）同一套做法，三条缺一不可：
         1) `-webkit-touch-callout: none` —— 关掉长按气泡；
         2) **非被动** touchstart + preventDefault —— passive 监听器里 preventDefault
            是空操作（浏览器会警告并忽略），而这一脚才是真正让 loupe 不弹的关键；
            只靠 CSS 在部分 iOS 版本上仍会弹。必须显式 `{ passive: false }`，
            否则 Chrome/Safari 对 touchstart 默认按 passive 处理。
         3) touch-action / user-select 写在 canvas **自身**：触摸真正落点是 canvas，
            而这两个属性都不从父级继承（父级写 `touch-action: none` 只影响它自己的命中区域）。
         用 add() 登记，StrictMode 双挂载时随 cleanup 正确解绑。 */
      el.style.touchAction = 'none';
      el.style.userSelect = 'none';
      el.style.webkitUserSelect = 'none';
      (el.style as CSSStyleDeclaration & { webkitTouchCallout?: string }).webkitTouchCallout = 'none';
      add(el, 'touchstart', (e) => { e.preventDefault(); }, { passive: false });
      const offset = (e: PointerEvent | MouseEvent): { x: number; y: number } => {
        const r = rect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      /** 记录指针世界坐标：时间平面选择阶段靠它实时预览；编辑器静态「按需渲染」
       *  下还必须显式置脏，否则移动指针时平面不跟着走。 */
      const trackTpPointer = (sx: number, sy: number): void => {
        if (!propsRef.current.isEditorMode) return;
        const w = screenToWorld(sx, sy);
        tpPointerWorld = { x: w.x, y: w.y };
        if (timePlaneStore.getSnapshot().enabled) renderState.dirty = true;
      };
      /** 选择阶段结束：抬起那一刻把预览平面定为放置平面（与 3D 一致）。 */
      const commitTimePlaneSelection = (): void => {
        const tpS = timePlaneStore.getSnapshot();
        const prS = propsRef.current;
        if (prS.isEditorMode && tpS.enabled && prS.activeEditorTool !== 'quick-create' &&
            tpS.beat === null && tpS.previewBeat !== null) {
          timePlaneStore.setBeat(tpS.previewBeat);
          renderState.dirty = true;
        }
      };

      if (window.PointerEvent) {
        add(el, 'pointerdown', (e) => {
          const ev = e as PointerEvent;
          /* 编辑器右键 = 取消选中（单选 / 放置工具），与 3D/2D 画布同一判据。
             在 setPointerCapture / handleTapInput 之前返回：右键不进放置、拖拽、
             判定任何分支，也不写入 pendingMoves（无配对 pointerup 会残留）。 */
          if (shouldDeselectOnRightClick(ev.button, !!propsRef.current.isEditorMode, propsRef.current.activeEditorTool)) {
            if (ev.preventDefault) ev.preventDefault();
            /* 时间平面选择模式：没有选中音符时右键 = 退回「选择平面」阶段
             *（与点击平面右上角的 × 等效，和 3D 一致）。 */
            const tpR = timePlaneStore.getSnapshot();
            if (tpR.enabled && tpR.beat !== null && selectionStore.getSnapshot().focus === null) {
              timePlaneStore.setBeat(null);
              renderState.dirty = true;
            }
            propsRef.current.onSelectEditorNote?.(null);
            return;
          }
          const p = offset(ev);
          trackTpPointer(p.x, p.y);
          if (ev.preventDefault) ev.preventDefault();
          try {
            el.setPointerCapture(ev.pointerId);
          } catch {
            /* ignore */
          }
          handleTapInput(p.x, p.y, String(ev.pointerId), ev.pointerType || 'mouse');
          pendingMoves[String(ev.pointerId)] = {
            sx: p.x,
            sy: p.y,
            down: true,
            active: true,
            type: ev.pointerType || 'mouse',
          };
        });
        add(el, 'contextmenu', (e) => {
          const ev = e as MouseEvent;
          if (ev.preventDefault) ev.preventDefault();
        });
        add(el, 'pointermove', (e) => {
          const ev = e as PointerEvent;
          const p = offset(ev);
          trackTpPointer(p.x, p.y);
          const pr = propsRef.current;
          /* 快速制谱：手势分类依赖即时的速度/位移采样，不走 pendingMoves 的每帧
           * 合并（等价 3D 版 onPointerMove 的 inQC 分支）。 */
          const qcTrack = qcTracks[String(ev.pointerId)];
          if (qcTrack) {
            const qcW = screenToWorld(p.x, p.y);
            qc.pushSample(qcTrack, editorCurTime(), editorCurBeat(), qcW.x, qcW.y);
            qc.move(qcTrack, editorCurBeat());
            return;
          }
          /* 编辑器拖拽：仅发起拖拽的那个指针可移动选中音符。
           * 与 3D 版一致（GameCanvas.tsx 的 drag 分支）：先按**显示坐标**钳制到
           * ±NOTE_X_RANGE / ±NOTE_Y_RANGE 并 0.1 取整，再反解成存储坐标 base
           * （减去被拖单元**自己 timeSec** 的图层偏移）——否则有图层偏移时「指哪不打哪」。 */
          if (pr.isEditorMode && editorDragging && editorDragPid === String(ev.pointerId) && editorDragTargetId) {
            const dragSelId = editorDragTargetId;
            const dragHash = dragSelId.indexOf('#');
            const dragHead = noteById.get(dragHash >= 0 ? dragSelId.slice(0, dragHash) : dragSelId);
            const dragUnit = dragHead
              ? (dragHash >= 0
                  ? dragHead.resolvedNodes?.[parseInt(dragSelId.slice(dragHash + 1), 10) - 1]
                  : dragHead)
              : undefined;
            const dragT = dragUnit && typeof dragUnit.timeSec === 'number'
              ? dragUnit.timeSec
              : (dragHead?.timeSec ?? 0);
            /* 与命中同口径：把 z=0 判定面上的指针重映射到被拖音符所在深度，
             * 否则远处音符拖起来会明显跳位。深度无解时回退 z=0 坐标，绝不写 NaN。 */
            const w = screenToWorld(p.x, p.y);
            const at = dragHead ? worldAtDepth(w.x, w.y, noteDepth2D(dragHead, dragT)) : w;
            const safeX = Number.isFinite(at.x) ? at.x : w.x;
            const safeY = Number.isFinite(at.y) ? at.y : w.y;
            /* 夹取后只抹浮点噪声：不再量化到 0.1，保证按吸附列对齐的落点仍压在竖线上。 */
            const cx = roundCoord(clampPlaneX(safeX));
            const cy = roundCoord(clampPlaneY(safeY));
            let dragOffX = 0;
            let dragOffY = 0;
            if (dragHead) {
              const dragOff = layerOffAtIdx2D(layerIdxOf2D(dragHead), dragT);
              dragOffX = dragOff.x;
              dragOffY = dragOff.y;
            }
            const bx = roundCoord(cx - dragOffX);
            const by = roundCoord(cy - dragOffY);
            /* 即时视觉跟随：直改 runtime 音符坐标（本帧渲染即按新位置），不触发 React
             * 提交；权威位置在拖拽结束时统一落地（见 release）。避免每帧 setCurrentChart
             * → 整局 resetGame（含全谱重预处理）。 */
            if (editorMultiDragUnits && editorMultiDragUnits.length > 0) {
              /* 多选批量：以被抓单位的起始显示位置算统一增量，逐个按自身图层偏移
               * 反解 base 并钳制，使选中项之间保持相对间距（与俯视批量拖动同构）。 */
              const grab = editorMultiDragUnits.find((u) => u.id === editorMultiDragGrabId) ?? editorMultiDragUnits[0];
              const dx = cx - (grab.x + dragOffX);
              const dy = cy - (grab.y + dragOffY);
              const shifted = shiftMultiDragUnits(editorMultiDragUnits, dx, dy, (u) => {
                const head = noteById.get(u.id.split('#')[0]);
                return head ? offOf2D(head) : { x: 0, y: 0 };
              });
              for (const u of shifted) {
                liveMoveResolvedNote2D(u.id, u.x, u.y);
                liveDragStore.set({ id: u.id, x: u.x, y: u.y });
              }
              editorMultiDragPositions = shifted;
            } else {
              liveMoveResolvedNote2D(dragSelId, bx, by);
              liveDragStore.set({ id: dragSelId, x: bx, y: by });
            }
            editorDragLiveX = bx;
            editorDragLiveY = by;
            editorDragMoved = true;
            return;
          }
          const prev = pendingMoves[String(ev.pointerId)];
          if (prev) {
            prev.sx = p.x;
            prev.sy = p.y;
          } else {
            const type = ev.pointerType || 'mouse';
            pendingMoves[String(ev.pointerId)] = { sx: p.x, sy: p.y, down: false, active: type === 'mouse', type };
          }
        });
        const release = (pid: number): void => {
          try {
            el.releasePointerCapture(pid);
          } catch {
            /* ignore */
          }
          // cancel / leave：丢弃手势，不落音（与 3D 的 onPointerCancel/Leave 一致）。
          delete qcTracks[String(pid)];
          if (editorDragPid === String(pid)) {
            /* 拖拽权威提交：整个拖拽只在结束（松手/取消）时落一次 —— 实时位置已由
             * liveMoveResolvedNote2D 上屏，这里把最终 base 写回 React chart 状态。 */
            if (editorDragMoved && editorMultiDragPositions && editorMultiDragPositions.length > 0) {
              propsRef.current.onMoveEditorNotes?.(editorMultiDragPositions);
            } else if (!editorDragMoved && editorMultiDragGrabId) {
              // 多选单击已选中音符且没拖动 → toggle 取消选中。
              propsRef.current.onSelectEditorNote?.(editorMultiDragGrabId);
            } else if (!editorDragMoved && editorClickSelected) {
              // 单选单击已选中音符且没拖动 → 取消选中。
              propsRef.current.onSelectEditorNote?.(null);
            } else if (editorDragMoved && editorDragTargetId) {
              propsRef.current.onMoveEditorNote?.(editorDragTargetId, editorDragLiveX, editorDragLiveY);
            }
            editorMultiDragUnits = null;
            editorMultiDragGrabId = null;
            editorMultiDragPositions = null;
            editorClickSelected = false;
            editorDragging = false;
            editorDragPid = null;
            editorDragTargetId = null;
            editorDragMoved = false;
            liveDragStore.clear();
          }
          delete pendingMoves[String(pid)];
          handleReleaseInput(String(pid));
        };
        add(el, 'pointerup', (e) => {
          const pid = (e as PointerEvent).pointerId;
          const qcTrack = qcTracks[String(pid)];
          if (qcTrack) {
            // 补一个释放时刻的采样后结算手势（位置沿用最后一个采样点）。
            const last = qcTrack.trajectory[qcTrack.trajectory.length - 1];
            if (last) qc.pushSample(qcTrack, editorCurTime(), editorCurBeat(), last.x, last.y);
            qc.up(qcTrack);
            delete qcTracks[String(pid)];
          }
          commitTimePlaneSelection();
          release(pid);
        });
        add(el, 'pointercancel', (e) => release((e as PointerEvent).pointerId));
        add(el, 'pointerleave', (e) => {
          const pid = (e as PointerEvent).pointerId;
          /* 拖拽中的指针离开元素不释放（与 GameCanvas 的 onPointerLeave 一致）：最终提交
             在 pointerup 发生；若在此提前 release，会丢掉这次未提交的实时位移而使画面
             与谱面不一致。pointerdown 已 setPointerCapture，正常拖拽本就不会收到 leave。 */
          if (editorDragPid === String(pid)) return;
          release(pid);
        });
        return () => removers.forEach((r) => r());
      }

      /* 旧 Safari 的 Touch 回退 */
      add(el, 'touchstart', (e) => {
        const ev = e as TouchEvent;
        ev.preventDefault();
        for (let i = 0; i < ev.changedTouches.length; i++) {
          const t = ev.changedTouches[i];
          const r = rect();
          trackTpPointer(t.clientX - r.left, t.clientY - r.top);
          handleTapInput(t.clientX - r.left, t.clientY - r.top, String(t.identifier), 'touch');
        }
      });
      add(el, 'touchmove', (e) => {
        const ev = e as TouchEvent;
        ev.preventDefault();
        for (let i = 0; i < ev.changedTouches.length; i++) {
          const t = ev.changedTouches[i];
          const r = rect();
          trackTpPointer(t.clientX - r.left, t.clientY - r.top);
          pendingMoves[String(t.identifier)] = {
            sx: t.clientX - r.left,
            sy: t.clientY - r.top,
            down: true,
            active: true,
            type: 'touch',
          };
        }
      });
      add(el, 'touchend', (e) => {
        const ev = e as TouchEvent;
        commitTimePlaneSelection();
        for (let i = 0; i < ev.changedTouches.length; i++) {
          delete pendingMoves[String(ev.changedTouches[i].identifier)];
          handleReleaseInput(String(ev.changedTouches[i].identifier));
        }
      });
      add(el, 'touchcancel', (e) => {
        const ev = e as TouchEvent;
        for (let i = 0; i < ev.changedTouches.length; i++) {
          delete pendingMoves[String(ev.changedTouches[i].identifier)];
          handleReleaseInput(String(ev.changedTouches[i].identifier));
        }
      });
      /* 鼠标回退（hover 触发 touch note） */
      add(el, 'mousedown', (e) => {
        const ev = e as MouseEvent;
        const r = rect();
        trackTpPointer(ev.clientX - r.left, ev.clientY - r.top);
        handleTapInput(ev.clientX - r.left, ev.clientY - r.top, 'mouse', 'mouse');
      });
      add(el, 'mousemove', (e) => {
        const ev = e as MouseEvent;
        const r = rect();
        trackTpPointer(ev.clientX - r.left, ev.clientY - r.top);
        pendingMoves['mouse'] = {
          sx: ev.clientX - r.left,
          sy: ev.clientY - r.top,
          down: false,
          active: true,
          type: 'mouse',
        };
      });
      add(el, 'mouseleave', () => handleReleaseInput('mouse'));
      add(document, 'mouseup', () => handleReleaseInput('mouse'));
      return () => removers.forEach((r) => r());
    }

    /* ---------------- 主循环 ---------------- */
    resize();
    const unbindInput = bindInput(canvas);
    resetGame(propsRef.current.chart);
    /* 判定回传：Lite 不再渲染 DOM 判定条，改由本画布绘制。 */
    propsRef.current.onRegisterJudgeSink?.(pushJudgeMark);

    /* 勾选 / 取消「节拍辅助线」「时间平面选择模式」都不经过画布 props；订阅 store
     * 主动置脏补画一帧。预览回写走 setPreview 且 store 内部去重，不会形成重绘死循环。 */
    const unsubscribeTp = timePlaneStore.subscribe(() => { renderState.dirty = true; });
    const unsubscribeBg = beatGuideStore.subscribe(() => { renderState.dirty = true; });

    let raf = 0;
    let lastRenderedTime = Number.NaN;
    let lastRenderedSelection: string | null = null;
    let lastRenderedMode = '';
    /** 上次绘制用的音符速度：编辑器侧栏调整后需要补画一帧（按需渲染）。 */
    let lastRenderedSpeed = Number.NaN;
    // 帧率上限门控（设置-图形）：绘制工作量按目标帧率线性下降。
    const frameGate = createFrameGate();

    function loop(): void {
      const p = propsRef.current;
      const renderDirty = renderState.dirty;
      const modeTag = p.isPlaying ? 'play' : p.isPaused ? 'pause' : p.isEditorMode ? 'edit' : 'idle';
      if (p.viewportActive === false) {
        // 视口被 2D 俯视图接管：收起时间平面浮层，避免残留标签挂在画布上。
        if (timePlaneStore.getSnapshot().previewBeat !== null) timePlaneStore.setPreview(null);
        raf = requestAnimationFrame(loop);
        return;
      }
      // 帧率上限：跳过超出的帧，rAF 链继续。
      if (!frameGate(performance.now(), qualityStore.getSnapshot().maxFps)) {
        raf = requestAnimationFrame(loop);
        return;
      }
      game.autoPlay = p.autoPlay;
      game.speedMul = p.speedMultiplier;
      game.renderDist = p.noteRenderDistance;
      game.sizeScale = p.noteSizeScale;
      /* 皮肤状态同步（每帧，开销可忽略）。 */
      skin.images = p.skinImages ?? null;
      skin.innerEnabled = p.defaultSkinInnerEnabled ?? true;
      skin.outerEnabled = p.defaultSkinOuterEnabled ?? false;
      skin.outerWidth = p.defaultSkinOuterWidth ?? 0.05;
      skin.outerColor = p.defaultSkinOuterColor ?? '#22d3ee';
      skin.outerAlpha = p.defaultSkinOuterAlpha ?? 1;
      skin.judgeWidth = p.defaultSkinJudgeWidth ?? 0.05;
      /* ---- 按需渲染（对齐 Lite：只有画面真的会变时才重画）----
       * 原实现在暂停态 / 编辑器静态预览下仍以 60fps 全速重绘，而画面是静止的；
       * 这些帧全部是纯浪费。Lite 版仅在 STATE.PLAYING 渲染（09-engine.js:686）。
       * 这里保留「播放中满帧」，非播放态改为：进入该状态时画一帧，
       * 之后仅在输入（时间轴 / 选中项 / 尺寸）变化时补画。
       */
      let needRender = false;
      let timeSource: number;
      /* 与 3D 同口径：音频时钟**真正在走**才算在播。开局 App 会先把 gameState 置为
       * 'playing'、等首帧与（故事板）预热完成才 play()，这段等待期 getCurrentTime()
       * 返回陈旧的 0 —— 若按 isPlaying 直接用会在 t=0 闪帧上跑判定（0 拍前的音符掉、
       * autoplay 打掉这一帧）。此时改用宿主 gameTime（App 置为 -leadIn 的预滚动位）。 */
      const running = globalAudio.isRunning();
      if (p.isEditorMode) {
        timeSource = p.isPlaying && running ? globalAudio.getCurrentTime() : (p.gameTime ?? 0);
      } else {
        timeSource = p.isPlaying
          ? (running ? globalAudio.getCurrentTime() : (p.gameTime ?? 0))
          : game.curTime;
      }

      if (p.isPlaying) {
        needRender = true;
      } else if (timeSource !== lastRenderedTime) {
        needRender = true; // 编辑器拖动时间轴 / 试玩定位
      } else if (selectionStore.getSnapshot().focus !== lastRenderedSelection) {
        needRender = true; // 编辑器选中高亮变化
      } else if (renderDirty) {
        needRender = true; // 尺寸变化等外部请求
      } else if (modeTag !== lastRenderedMode) {
        needRender = true; // 刚进入暂停 / 编辑器：补一帧
      } else if (p.speedMultiplier !== lastRenderedSpeed) {
        needRender = true; // 编辑器内临时调整「音符速度」
      } else if (judgeMarks.length > 0) {
        needRender = true; // 判定光点还在衰减：临时进入连续绘制
      }

      if (needRender) {
        game.curTime = timeSource;
        lastRenderedTime = timeSource;
        lastRenderedSelection = selectionStore.getSnapshot().focus;
        lastRenderedMode = modeTag;
        lastRenderedSpeed = p.speedMultiplier;
        renderState.dirty = false;
        if (p.isPlaying) flushPointerMoves();
        render();
        // 首帧上报：本局第一次真正画到屏幕。App 以此为锚点启动音频时钟。
        if (!firstFrameReportedRef.current) {
          firstFrameReportedRef.current = true;
          p.onFirstFrame?.();
        }
      }
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    return () => {
      viewportDisposed = true;
      cancelAnimationFrame(raf);
      unsubscribeTp();
      unsubscribeBg();
      unbindInput();
      propsRef.current.onRegisterJudgeSink?.(null);
      window.removeEventListener('resize', onViewportChanged);
      window.removeEventListener('orientationchange', onViewportChanged);
      window.removeEventListener('pageshow', onViewportChanged);
      window.removeEventListener('focus', onViewportChanged);
      document.removeEventListener('visibilitychange', onViewportChanged);
      if (ro) ro.disconnect();
      resetRef.current = null;
      resizeRef.current = null;
      // 卸载后不再有人逐帧回写锚点，清掉预览避免 DOM 浮层残留（与 3D 卸载同）。
      timePlaneStore.setPreview(null);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none"
      data-renderer="2d"
      /* <100% 低分辨率放大：nearest-neighbor 最便宜；>=100% 保持浏览器默认缩放，
       * 避免超采样时被 pixelated 降采样破坏清晰度。 */
      style={{ imageRendering: (props.renderScale ?? 1) < 1 ? 'pixelated' : 'auto' }}
    />
  );
}

/**
 * Memoized export（与 GameCanvas 的 arePropsEqual 同范式）。
 *
 * 原实现没有 memo：判定回传触发 App 重渲染时，即便判定已被节流到 ~30Hz，
 * GameCanvas2D 的函数体（含 render / noteZPos 等一大堆闭包定义）仍会每帧重建
 * 并走一遍 reconciliation。Lite 版根本不存在 React，这是完整版 2D 多出的开销。
 *
 * 播放期间 `gameTime` 由 `globalAudio.getCurrentTime()` 直读（见 loop），
 * 故跳过该 prop 比较，避免父级时间更新穿透。
 */
const areProps2DEqual = (prev: GameCanvas2DProps, next: GameCanvas2DProps): boolean => {
  // 播放/暂停状态变化必须重渲染（主循环据此切换时间源）。
  if (prev.isPlaying !== next.isPlaying || prev.isPaused !== next.isPaused) return false;
  const playing = next.isPlaying && !next.isPaused;
  for (const key of Object.keys(next) as Array<keyof GameCanvas2DProps>) {
    if (playing && key === 'gameTime') continue;
    if (prev[key] !== next[key]) return false;
  }
  return true;
};

export const GameCanvas2D = React.memo(GameCanvas2DImpl, areProps2DEqual);
