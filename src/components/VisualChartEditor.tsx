import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { editorLayoutStore, useEditorLayout } from '../stores/editorLayoutStore';
import { GlassDropdown } from './GlassDropdown';
import { ChartData, NoteData, NoteType, SlideNodeData, NOTE_X_RANGE, NOTE_Y_RANGE, NoteTrigger, TriggerAction } from '../types/game';
import { exportChartJson } from '../utils/chartParser';
import { countPlayableNotes, getMaxBeat, beatToSecondsMultiBpm, extractSpeedPoints } from '../utils/beatTime';
import { buildLayerTree, layerOffsetAt, applyLayerTransform, unapplyLayerTransform, noteLayerIdx, layerSpeedTimeline } from '../utils/layers';
import { isFreeSnap, roundCoord } from '../utils/editorCoords';
import { runBatchOp, resolveSelectedUnits, type BatchOp, type SelectedUnit } from '../utils/batchOps';
import {
  Play,
  Pause,
  Move,
  Compass,
  Zap,
  Music,
  Box,
  Wand2,
  MousePointer2,
  Settings2,
  Clock,
  BoxSelect,
  FileDown,
  Layers,
  LayoutGrid,
  Paperclip,
  History,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { lintDsl } from '../utils/editorRules';
import { useLiveDrag } from '../stores/liveDragStore';
import { playheadStore } from '../stores/playheadStore';
import { EditorHeatScrubber } from './EditorHeatScrubber';
import {
  SNAP_CHOICES,
  LiveBeatInput,
  LiveTime,
  LiveBeatGate,
  LayerWatermark,
} from './editor/EditorControls';
import { EditorSectionHost } from './editor/FloatingSectionHost';
import { CollapsibleGlassSidebar } from './CollapsibleGlassSidebar';
import { HistoryPanel } from './editor/HistoryPanel';
import { TimePlaneOverlay } from './editor/TimePlaneWidgets';
import { ExtraFunctionSectionBody } from './editor/ExtraFunctionSection';
import { NoteFloatingToolbar } from './editor/NoteFloatingToolbar';
import {
  applyOffsetFixToChart,
  computeOffsetIssues,
  runChartIntegrityCheck,
  snapshotChartLandings,
  type CheckIssue,
  type OffsetIssue,
} from './editor/chartIntegrity';
import { useEditorMutations } from './editor/useEditorMutations';
import { BrainwaveSectionBody } from './editor/BrainwaveSectionBody';
import type { BrainwaveOptions, BrainwaveResolvedSummary } from '../audio/brainwaveGenerator';
import {
  NoteChainPanel,
  BatchEditPanel,
  type BatchAction,
  type BatchParam,
  type TriggerEvt,
} from './editor/FloatingInspectorPanels';
import {
  BatchSectionBody,
  ChartCheckPanel,
  EventsSectionBody,
  ExtraContentSectionBody,
  ImportExportSectionBody,
  LayersSectionBody,
  MetadataSectionBody,
  OffsetRecheckPanel,
  PlaytestSectionBody,
  RulesSectionBody,
  TimingSectionBody,
  ToolsSectionBody,
  ViewSectionBody,
} from './editor/SidebarSections';
import type { EditorTool, BatchSelection, MarqueeMode, QuickCreateDelta } from './editor/types';
export type { EditorTool, BatchSelection, MarqueeMode, QuickCreateDelta, BatchOp };

interface VisualChartEditorProps {
  chart: ChartData;
  isPlaying: boolean;
  activeTool: EditorTool;
  selectedNoteId: string | null;
  batchSelection: BatchSelection;
  /** 多选模式是否开启（双击工具 / Ctrl 临时 / 双击 R 切换）。 */
  isMultiSelect: boolean;
  /** 当前多选集合（note 的 base id，不含子节点 # 后缀）。 */
  selectedNoteIds: string[];
  /** 2D 框选合并方式。 */
  marqueeMode: MarqueeMode;
  snapSubdivision: number;
  playbackRate: number;
  onSetPlaybackRate: (rate: number) => void;
  /** 可选第二参数用于给撤销历史标注语义（导入谱面时 reset 基线）。 */
  onUpdateChart: (updated: ChartData, opts?: { labelKey?: string; coalesceKey?: string | null; reset?: boolean }) => void;
  /** 图层编辑态：null = 总览（合成视图）；'' = 默认根图层；其它 = 显式图层 id。 */
  editorLayerId: string | null;
  onEditorLayerChange: (id: string | null) => void;
  onSeekBeat: (beat: number, opts?: { snap?: boolean }) => void;
  /**
   * 时间步进（滚轮 与 右侧浮窗 ▲/▼ 共用）：先暂停预览播放，再按吸附格前后跳一格。
   * 拖动画布 / 进度条不走这里，因此不会暂停播放。
   */
  onStepBeat: (dir: 1 | -1) => void;
  onTogglePlay: () => void;
  onSetActiveTool: (tool: EditorTool) => void;
  onSelectNote: (id: string | null) => void;
  onSetBatchSelection: (sel: BatchSelection) => void;
  /** 翻转多选模式（双击工具 / 双击 R 触发）。 */
  onToggleMultiSelect: () => void;
  /** 覆盖式设置多选集合（null = 清空）。 */
  onSelectNotes: (ids: string[] | null) => void;
  /** 按当前 marqueeMode 合并框选命中的 note id 到多选集合。 */
  onMarqueeSelect: (hitIds: string[], mode: MarqueeMode) => void;
  onSetMarqueeMode: (mode: MarqueeMode) => void;
  /** 批量移动：写入一组绝对位置（头节点与子节点 id 均可）。 */
  onMoveEditorNotes: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  onSetSnapSubdivision: (snap: number) => void;
  /** 2D editor: number of vertical grid lines (incl. edges) -> X snap columns. */
  vlineCount: number;
  onSetVlineCount: (n: number) => void;
  /** 2D editor: vertical pixels between adjacent integer beats (time-axis zoom). */
  pxPerBeat: number;
  onSetPxPerBeat: (n: number) => void;
  /**
   * 编辑器内「音符速度」：语义与设置里的同名项一致（0.5x~4x），但**只在编辑器
   * 视口内生效、不写回设置**，退出编辑器/试玩即恢复设置值。
   */
  noteSpeed: number;
  onSetNoteSpeed: (n: number) => void;
  /** 统一导入入口：音频 / JSON / zip 的类型识别与后续弹窗由 App 负责。 */
  onImportFile: (file: File) => Promise<void>;
  onAutoDetectBpm?: () => void;
  detectingBpm?: boolean;
  hasAudio?: boolean;
  audioDurationSec?: number;
  generatingBrainwave?: boolean;
  brainwaveProgress?: number | null;
  onGenerateBrainwave?: (
    req: Omit<BrainwaveOptions, 'layerId'> & { replaceInRange: boolean },
  ) => Promise<BrainwaveResolvedSummary | null>;
  onExitEditor: () => void;
  /** 保存到本地：将当前谱面写入本地库（覆盖原谱面或存入 Editor 专辑）。 */
  onSaveToLocal?: () => void;
  /**
   * 「附加内容」：把 bg.jpg / bga.mp4 / story.js 挂到当前编辑目标歌曲（§3.7）。
   * App 侧负责存储、实时预览与写回库；此处只透传文件。抛错时显示在 mediaError。
   */
  onAttachMedia?: (kind: 'bgImage' | 'bgVideo' | 'storyboard', file: File) => Promise<void> | void;
  /**
   * 「导出 zip」：把当前编辑目标歌曲整包导出（谱面/音频/封面/背景/故事板/外部资源）。
   * App 侧负责读 idb、拼 info.json 并触发下载；此处只透传当前谱面内容。
   * 抛错时显示在 fileError。
   */
  onExportZip?: (chartJson: string) => Promise<void> | void;
  /** 导出 JSON：由 App 负责下载并清除自动暂存；缺省时退回组件内直接下载。 */
  onExportJson?: (chartJson: string) => Promise<void> | void;
  /** 卸载已挂载的背景/故事板（实时预览同步清除 + 写回库）。错误由实现方兜底。 */
  onDetachMedia?: (kind: 'bgImage' | 'bgVideo' | 'storyboard') => void;
  onStartPlayTest: (fromCurrentBeat: boolean) => void;
  /** '3d' = default perspective view; '2d' = top-down falling-editor view. */
  viewMode: '3d' | '2d';
  onSetViewMode: (mode: '3d' | '2d') => void;
  onApplyQuickCreateDelta?: (delta: QuickCreateDelta) => void;
  /** 编辑器"高级功能"放置规则 DSL（仅本地配置，不写入谱面）。 */
  editorDsl: string;
  onEditorDslChange: (dsl: string) => void;
  /** Live 3D preview behind the 2D editor (2D 背景半透明, 透出背后 3D 舞台). */
  preview3D?: boolean;
  /** 切换 3D 预览开关。 */
  onTogglePreview3D?: () => void;
  /** 2D 画布上叠加半透明音频波形（仅在已加载真实音频、而非自带合成器时生效）。 */
  showWaveform?: boolean;
  /** 切换音频波形开关。 */
  onToggleShowWaveform?: () => void;
}

/** Numeric field that allows an EMPTY state (commits `null` on empty). The
 *  displayed text is decoupled from the committed value so deleting all digits
 *  does not force an immediate "0" — the chart gets the default (0) while the
 *  field stays empty for easy retyping. Syncs from props only while not focused.
 *  ⚠️ 0 是合法值，不是「缺省」：只有 undefined/null 才显示 placeholder。
 *  旧实现把 `value === 0` 也当空值，导致坐标/角度为 0 时显示成「—」。 */
// 子组件已迁至 ./editor/*
export const VisualChartEditor: React.FC<VisualChartEditorProps> = React.memo(({
  chart,
  isPlaying,
  activeTool,
  selectedNoteId,
  batchSelection,
  isMultiSelect,
  selectedNoteIds,
  marqueeMode,
  snapSubdivision,
  playbackRate,
  onSetPlaybackRate,
  onUpdateChart,
  editorLayerId,
  onEditorLayerChange,
  onSeekBeat,
  onStepBeat,
  onTogglePlay,
  onSetActiveTool,
  onSelectNote,
  onSetBatchSelection,
  onToggleMultiSelect,
  onSelectNotes,
  onMarqueeSelect: _onMarqueeSelect,
  onSetMarqueeMode,
  onMoveEditorNotes: _onMoveEditorNotes,
  onSetSnapSubdivision,
  vlineCount,
  onSetVlineCount,
  pxPerBeat,
  onSetPxPerBeat,
  noteSpeed,
  onSetNoteSpeed,
  onImportFile,
  onAutoDetectBpm,
  detectingBpm,
  hasAudio = false,
  audioDurationSec = 0,
  generatingBrainwave = false,
  brainwaveProgress = null,
  onGenerateBrainwave,
  onExitEditor,
  onSaveToLocal,
  onAttachMedia,
  onExportZip,
  onExportJson,
  onDetachMedia,
  onStartPlayTest,
  viewMode,
  onSetViewMode,
  preview3D,
  onTogglePreview3D,
  showWaveform,
  onToggleShowWaveform,
  onApplyQuickCreateDelta: _onApplyQuickCreateDelta,
  editorDsl,
  onEditorDslChange,
}) => {
  const { t, lang } = useI18n();
  const beatUnit = lang === 'en' ? 'beat' : '拍';
  const ruleErrors = useMemo(() => lintDsl(editorDsl), [editorDsl]);
  // onApplyQuickCreateDelta is wired up from the parent so GameCanvas can
  // push its batch-note payloads through the same prop surface even though
  // the overlay component itself never fires it. Silence "unused variable".
  void _onApplyQuickCreateDelta;
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(true);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  /** 「附加内容」挂载错误：与导入/导出的 fileError 分开，错误显示在各自板块内。 */
  const [mediaError, setMediaError] = useState<string | null>(null);
  // 链面板「链属性」栏（默认收起）与坐标参考系（默认屏幕坐标 = 所见即所得）。
  const [chainPropsOpen, setChainPropsOpen] = useState(false);
  const [coordFrame, setCoordFrame] = useState<'screen' | 'base'>('screen');
  /** 单选的两种互斥模式：贴身 8 控件（默认）/ 原「音符链编辑」浮窗。
   *  点「更多」进入链编辑模式后**一直保持**，切换选中音符也不退出；只有手动
   *  点浮窗的 x 关闭才回到贴身控件。 */
  const [chainPanelOpen, setChainPanelOpen] = useState(false);

  /** Playback rate options for the editor (chart-making aid only). */
  const RATE_OPTIONS: Array<{ value: number; label: string }> = [
    { value: 0.25, label: '0.25x' },
    { value: 0.5, label: '0.5x' },
    { value: 1, label: '1x' },
    { value: 2, label: '2x' },
  ];
  // 初次打开仅展开"视图"与"编辑模式/放置工具"，其余面板默认收起。
  const [sectionOpen, setSectionOpen] = useState({
    view: true,
    tools: true,
    extraFunction: false,
    brainwave: false,
    playtest: false,
    layers: false,
    events: false,
    rules: false,
    metadata: false,
    timing: false,
    batch: false,
    importExport: false,
    extraContent: false,
    history: false,
  });

  // ----- 音符触发器（§3.4）编辑：MVP 每条一个内联动作 -----
  const triggerEventOf = (n: NoteData | undefined, kind: 'hit' | 'miss'): TriggerEvt | undefined => {
    if (!n || !n.trigger) return undefined;
    const list = kind === 'miss' ? n.trigger.onMiss : n.trigger.onHit?.default;
    const a = (list && list.length > 0 ? list[0] : undefined) as TriggerAction | undefined;
    if (!a || typeof (a as { ref?: string }).ref === 'string') return undefined;
    return a as TriggerEvt;
  };
  const setTriggerEvent = (kind: 'hit' | 'miss', evt: TriggerEvt | undefined) => {
    if (!selectedNote) return;
    const acts: TriggerAction[] = evt ? [evt as TriggerAction] : [];
    const next: NoteTrigger = { ...(selectedNote.trigger ?? {}) };
    if (kind === 'miss') next.onMiss = acts;
    else next.onHit = { ...(next.onHit ?? {}), default: acts };
    const has = (next.onHit?.default?.length ?? 0) > 0 || (next.onMiss?.length ?? 0) > 0;
    handleModifySelected({ trigger: has ? next : undefined });
  };

  // ----- Chart integrity check -----
  const X_MIN = -NOTE_X_RANGE, X_MAX = NOTE_X_RANGE, Y_MIN = -NOTE_Y_RANGE, Y_MAX = NOTE_Y_RANGE;
  /** 当前谱面的图层树（随谱面重建）。链面板与批量取反共用，避免逐次重建。 */
  const layerTreeNow = useMemo(() => buildLayerTree(chart), [chart]);
  /** 链面板/批量操作：头节点图层在给定拍的**合成偏移**（屏幕参考系 = base + 此值）。
   *  子节点无 layerId，沿用头节点图层；时间取子节点自己的 beat（偏移随拍变化）。 */
  const chainOffsetAt = (layerId: string | undefined, beat: number) => {
    const t = beatToSecondsMultiBpm(beat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist);
    return layerOffsetAt(layerTreeNow, noteLayerIdx(layerTreeNow, { layerId }), t);
  };

  /** base → 面板显示值（屏幕参考系下应用该单位自己时刻的图层变换）。 */
  const toFramePos = (bx: number, by: number, layerId: string | undefined, beat: number) => {
    if (coordFrame === 'base') return { x: bx, y: by };
    const out = { x: 0, y: 0 };
    applyLayerTransform(bx, by, chainOffsetAt(layerId, beat), out);
    return { x: roundCoord(out.x) || 0, y: roundCoord(out.y) || 0 };
  };
  const toFrameX = (bx: number, layerId: string | undefined, beat: number, by = 0) =>
    toFramePos(bx, by, layerId, beat).x;
  const toFrameY = (by: number, layerId: string | undefined, beat: number, bx = 0) =>
    toFramePos(bx, by, layerId, beat).y;
  /** 面板输入 → base（屏幕参考系下逆变换；与放置同口径：全精度，仅抹浮点噪声）。 */
  const toBasePos = (sx: number, sy: number, layerId: string | undefined, beat: number) => {
    if (coordFrame === 'base') return { x: roundCoord(sx), y: roundCoord(sy) };
    const out = { x: 0, y: 0 };
    unapplyLayerTransform(sx, sy, chainOffsetAt(layerId, beat), out);
    return { x: roundCoord(out.x), y: roundCoord(out.y) };
  };
  const toBaseX = (v: number, layerId: string | undefined, beat: number, curScreenY = 0) =>
    toBasePos(v, curScreenY, layerId, beat).x;
  const toBaseY = (v: number, layerId: string | undefined, beat: number, curScreenX = 0) =>
    toBasePos(curScreenX, v, layerId, beat).y;
  // 最新谱面引用：偏移复检在防抖回调里执行，不能闭包捕获旧的 chart。
  const chartRef = useRef(chart);
  chartRef.current = chart;
  const [checkIssues, setCheckIssues] = useState<CheckIssue[]>([]);
  const [showCheck, setShowCheck] = useState(false);
  const [checkRan, setCheckRan] = useState(false);

  const runChartCheck = () => {
    setCheckIssues(runChartIntegrityCheck(chart, t));
    setCheckRan(true);
    setShowCheck(true);
  };
  const jumpToIssue = (issue: CheckIssue) => {
    onSeekBeat(issue.targetBeat);
    if (issue.targetId) onSelectNote(issue.targetId);
    // 跳转后保留问题列表，便于逐条核对（关闭由「关闭」按钮负责）。
  };

  // ----- 偏移变更的全量复检（设计 §4.4）-----
  //
  // 新增/修改/删除任一 `offset_change`，都会**追溯性**改变既有音符的落点
  // （base 不动，偏移变了 → 落点变了）。所以必须在事件变更后防抖重算一遍，
  // 把越界的音符列出来并提供两种修复：
  //   - 保持原显示位置：反算 base，让落点回到**变更前**的位置；
  //   - 夹取到边界内：改 base，让落点正好落在边界上。
  const [offsetIssues, setOffsetIssues] = useState<OffsetIssue[]>([]);
  const [showOffsetIssues, setShowOffsetIssues] = useState(false);
  const offsetSnapshotRef = useRef<{ [key: string]: { x: number; y: number } }>({});
  const offsetRecheckTimerRef = useRef<number | null>(null);
  const runOffsetRecheck = () => {
    const issues = computeOffsetIssues(chartRef.current, offsetSnapshotRef.current);
    setOffsetIssues(issues);
    setShowOffsetIssues(issues.length > 0);
  };
  const scheduleOffsetRecheck = () => {
    const pending = offsetRecheckTimerRef.current !== null || offsetIssues.length > 0;
    if (!pending) offsetSnapshotRef.current = snapshotChartLandings(chartRef.current);
    if (offsetRecheckTimerRef.current !== null) window.clearTimeout(offsetRecheckTimerRef.current);
    offsetRecheckTimerRef.current = window.setTimeout(() => {
      offsetRecheckTimerRef.current = null;
      runOffsetRecheck();
    }, 350);
  };
  const applyOffsetFix = (issue: OffsetIssue, mode: 'keep' | 'clamp') => {
    const updated = applyOffsetFixToChart(chartRef.current, issue, mode);
    if (!updated) return;
    onUpdateChart(updated);
    if (offsetRecheckTimerRef.current !== null) window.clearTimeout(offsetRecheckTimerRef.current);
    offsetRecheckTimerRef.current = window.setTimeout(() => {
      offsetRecheckTimerRef.current = null;
      runOffsetRecheck();
    }, 50);
  };
  useEffect(() => () => { if (offsetRecheckTimerRef.current !== null) window.clearTimeout(offsetRecheckTimerRef.current); }, []);
  // Dragging State for Floating Quick Edit and Snapping Panels
  const [panelPos, setPanelPos] = useState({ x: 0, y: 0 });
  const [snappingPos, setSnappingPos] = useState({ x: 0, y: 0 });

  // 批量删除二次确认：第一次点击"删除"进入武装状态，第二次才真正删除。
  const [deleteArmed, setDeleteArmed] = useState(false);
  // 选中变化时自动解除删除确认状态。
  useEffect(() => { setDeleteArmed(false); }, [selectedNoteIds, isMultiSelect]);

  // 批量编辑的动作/参数：持久 state，多选集合变化（面板重新挂载）时仍保留选择。
  const [batchAction, setBatchAction] = useState<BatchAction>('ChangeType');
  const [batchParam, setBatchParam] = useState<BatchParam>('Tap');

  // 手动双击检测（iOS Safari 的 onDoubleClick 不可靠）：两次 click 间隔
  // <300ms 视为双击，用于切换多选模式。
  const lastSelectTapRef = useRef(0);
  const handleSelectToolClick = () => {
    const now = performance.now();
    if (now - lastSelectTapRef.current < 300) {
      lastSelectTapRef.current = 0;
      onToggleMultiSelect();
    } else {
      lastSelectTapRef.current = now;
      onSetActiveTool('select');
    }
  };

  const selectedBaseId = selectedNoteId ? selectedNoteId.split('#')[0] : null;
  // O(n)：仅在 chart / 选中项变化时重算（预览播放不再每帧触发重渲染）。
  const selectedNote = useMemo(
    () => chart.notes.find((n) => n.id === selectedBaseId),
    [chart.notes, selectedBaseId]
  );

  // O(n) 全谱遍历：仅在 chart 变化时重算。
  const chartMaxBeat = useMemo(() => getMaxBeat(chart), [chart]);
  const maxBeat = useMemo(() => Math.max(16, chartMaxBeat) + 4, [chartMaxBeat]);
  const playableCount = useMemo(() => countPlayableNotes(chart), [chart]);

  const validBatchRange =
    batchSelection.startBeat !== null && batchSelection.endBeat !== null
      ? {
          start: Math.min(batchSelection.startBeat, batchSelection.endBeat),
          end: Math.max(batchSelection.startBeat, batchSelection.endBeat),
        }
      : null;

  // O(n)：依赖用原始值（validBatchRange 每次渲染都是新对象，不能作为 useMemo 依赖）。
  const notesInBatch = useMemo(() => {
    if (batchSelection.startBeat === null || batchSelection.endBeat === null) return [];
    const lo = Math.min(batchSelection.startBeat, batchSelection.endBeat) - 0.001;
    const hi = Math.max(batchSelection.startBeat, batchSelection.endBeat) + 0.001;
    return chart.notes.filter((n) => n.beat >= lo && n.beat <= hi);
  }, [chart.notes, batchSelection.startBeat, batchSelection.endBeat]);

  const handleUpdateMeta = (field: 'bpm' | 'offset', value: number) => {
    onUpdateChart({ ...chart, metadata: { ...chart.metadata, [field]: value } });
  };

  const {
    getBpmList, getBpmAtBeatLocal, handleAddBpmPoint, handleUpdateBpmPoint, handleDeleteBpmPoint,
    layerList, layerNoteCount, handleAddLayer, handleDeleteLayer, handleRenameLayer, layerTreeRows,
    eventTargetName, getEvents, handleAddEvent, handleUpdateEvent, handleDeleteEvent,
    handleBatchClone, handleBatchDelete, handleBatchFlipX, handleBatchFlipY, handleBatchApplyRule,
  } = useEditorMutations({
    chart, snapSubdivision, editorLayerId, editorDsl, validBatchRange, notesInBatch, t,
    chainOffsetAt, scheduleOffsetRecheck, onUpdateChart, onEditorLayerChange,
    onSetBatchSelection, onSelectNote, setConfirmBatchDelete,
  });
  const handleSetBatchStart = () => {
    const newStart = Math.round(playheadStore.getSnapshot().beat * 100) / 100;
    onSetBatchSelection({ startBeat: newStart, endBeat: batchSelection.endBeat });
  };

  const handleSetBatchEnd = () => {
    const newEnd = Math.round(playheadStore.getSnapshot().beat * 100) / 100;
    onSetBatchSelection({ startBeat: batchSelection.startBeat, endBeat: newEnd });
  };

  const selectedUnits: SelectedUnit[] = useMemo(
    () => resolveSelectedUnits(chart, selectedNoteIds),
    [chart, selectedNoteIds],
  );

  // 批量编辑弹窗显示条件：多选模式（含 Ctrl 临时）下选中 ≥1；或不论模式选中 ≥2。
  // （修改要求：多选模式下选中单个也弹出批量编辑框。）
  const batchEditActive = (isMultiSelect && selectedUnits.length >= 1) || selectedUnits.length >= 2;

  /** 对多选集合执行批量操作；纯计算在 utils/batchOps，这里只提交 chart/selection。 */
  const applyBatchOp = (op: BatchOp, targetLayerId?: string, easing?: string) => {
    if (selectedUnits.length < 1) return;
    const snap = isFreeSnap(snapSubdivision) ? 1 / 16 : snapSubdivision;
    const result = runBatchOp({
      chart,
      selectedNoteIds,
      selectedUnits,
      snap,
      currentBeat: playheadStore.getSnapshot().beat,
      offsetAt: chainOffsetAt,
      dsl: editorDsl,
      targetLayerId,
      easing,
    }, op);
    if (!result) return;
    onUpdateChart({ ...chart, notes: result.notes });
    if (result.selection !== undefined) onSelectNotes(result.selection);
  };
  /** 批量编辑弹窗的删除按钮：需二次确认。第一次点击武装，第二次执行。 */
  const handlePanelBatchDelete = () => {
    if (selectedUnits.length < 1) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setDeleteArmed(false);
    applyBatchOp('Delete');
  };

  // Delete / Backspace：删除当前选中的音符（按所选单位处理，支持链式子节点）。
  const applyBatchOpRef = useRef(applyBatchOp);
  applyBatchOpRef.current = applyBatchOp;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || el.tagName === 'SELECT')) return;
      if (selectedUnits.length < 1) return;
      e.preventDefault();
      applyBatchOpRef.current('Delete');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedUnits.length]);

  const handleModifySelected = (patch: Partial<NoteData>) => {
    if (!selectedBaseId) return;
    const updatedNotes = chart.notes.map((n) => (n.id === selectedBaseId ? { ...n, ...patch } : n));
    onUpdateChart({ ...chart, notes: updatedNotes });
  };

  const handlePatchSlideNode = (childIdx: number, patch: Partial<SlideNodeData>) => {
    if (!selectedNote || !selectedNote.nodes) return;
    const nodes = selectedNote.nodes.map((sn, i) => (i === childIdx ? { ...sn, ...patch } : sn));
    handleModifySelected({ nodes });
  };

  // Click a node box in the chain editor (only on blank area — see row onClick):
  // first click selects the node, a second click on the already-selected node
  // seeks the playhead to its beat.
  const handleNodeClick = (subId: string, beat: number) => {
    if (selectedNoteId === subId) {
      onSeekBeat(beat);
    } else {
      onSelectNote(subId);
    }
  };

  // Cycle the note type through Tap → Touch → Slide (and back) in a single button.
  const TYPE_CYCLE: NoteType[] = ['tap', 'touch', 'slide'];
  const cycleType = () => {
    const idx = TYPE_CYCLE.indexOf(selectedNote!.type);
    const next = TYPE_CYCLE[(idx + 1) % TYPE_CYCLE.length];
    handleModifySelected({ type: next });
  };

  const handleAddSlideNode = () => {
    if (!selectedNote) return;
    const nodes = selectedNote.nodes ?? [];
    const last = nodes.length > 0 ? nodes[nodes.length - 1] : { beat: selectedNote.beat, x: selectedNote.x, y: selectedNote.y };
    const newNode = { beat: Math.round((last.beat + 1) * 1000) / 1000, x: last.x, y: last.y };
    handleModifySelected({ nodes: [...nodes, newNode] });
  };

  const handleRemoveSlideNode = (childIdx: number) => {
    if (!selectedNote || !selectedNote.nodes) return;
    const nodes = selectedNote.nodes.filter((_, i) => i !== childIdx);
    handleModifySelected({ nodes });
    onSelectNote(selectedNote.id);
  };

  const handleDeleteSelected = () => {
    if (!selectedBaseId) return;
    const updatedNotes = chart.notes.filter((n) => n.id !== selectedBaseId);
    onUpdateChart({ ...chart, notes: updatedNotes });
    onSelectNote(null);
  };

  // Remove the head node: promote the first child to become the new head (its
  // explicit angle/easing win, otherwise it inherits the old head's effective
  // values so behavior is unchanged). If there are no children, deleting the
  // head deletes the entire chain.
  const handleRemoveHeadNode = () => {
    if (!selectedNote) return;
    const nodes = selectedNote.nodes ?? [];
    if (nodes.length === 0) {
      handleDeleteSelected();
      return;
    }
    const [newHead, ...rest] = nodes;
    handleModifySelected({
      beat: newHead.beat,
      x: newHead.x,
      y: newHead.y,
      angle: newHead.angle ?? selectedNote.angle,
      easing: newHead.easing ?? selectedNote.easing,
      nodes: rest,
    });
    // A child node was selected → its index shifts down by one (node #1 became head).
    if (selectedNoteId && selectedNoteId !== selectedNote.id) {
      const hashIdx = selectedNoteId.indexOf('#');
      if (hashIdx >= 0) {
        const k = parseInt(selectedNoteId.slice(hashIdx + 1), 10);
        if (!Number.isNaN(k)) {
          onSelectNote(k <= 1 ? selectedNote.id : `${selectedNote.id}#${k - 1}`);
        }
      }
    }
  };

  /**
   * 单选选中音符时的贴身 8 控件。选中的可能是头节点，也可能是 `id#i` 子节点：
   * 两者字段名同构，统一走 head / node 两条 patch 通道。链编辑模式下不渲染，
   * 直到浮窗被 x 关闭（模式由 chainPanelOpen 持有，不随选中项重置）。
   */
  const renderNoteToolbar = () => {
    if (!selectedNote || batchEditActive || chainPanelOpen || !selectedNoteId) return null;
    return (
      <NoteToolbarHost
        key={selectedNoteId}
        chart={chart}
        selectedNote={selectedNote}
        selectedNoteId={selectedNoteId}
        viewMode={viewMode}
        coordFrame={coordFrame}
        snapSubdivision={snapSubdivision}
        xMin={X_MIN}
        xMax={X_MAX}
        yMin={Y_MIN}
        yMax={Y_MAX}
        toFramePos={toFramePos}
        toBasePos={toBasePos}
        handleModifySelected={handleModifySelected}
        handlePatchSlideNode={handlePatchSlideNode}
        handleRemoveSlideNode={handleRemoveSlideNode}
        handleDeleteSelected={handleDeleteSelected}
        onOpenMore={() => setChainPanelOpen(true)}
      />
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 允许再次选同一个文件；弹窗取消后 input 也不会卡住。
    e.target.value = '';
    if (!file) return;
    try {
      await onImportFile(file);
      setFileError(null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : t('editor.fileParseError'));
    }
  };

  /** 歌曲媒体挂载（bg.jpg / bga.mp4 / story.js）：透传给 App 侧存储与预览。 */
  const handleMediaUpload = async (
    kind: 'bgImage' | 'bgVideo' | 'storyboard',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onAttachMedia) return;
    try {
      await onAttachMedia(kind, file);
      setMediaError(null);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadJson = async () => {
    const json = exportChartJson(chart);
    if (onExportJson) {
      try {
        await onExportJson(json);
        setFileError(null);
      } catch (err) {
        setFileError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${chart.metadata.title.toLowerCase().replace(/\s+/g, '_')}_chart.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * 「导出 zip」：把**当前未保存**的谱面交给 App 整包导出。
   * 传exportChartJson(chart) 而非让App 从 idb 读 —— 编辑器里的改动可能还没落盘，
   * 导出的包理应是"我眼前这份"。
   */
  const [exportingZip, setExportingZip] = useState(false);
  const handleExportZip = async () => {
    if (!onExportZip || exportingZip) return;
    setExportingZip(true);
    try {
      await onExportZip(exportChartJson(chart));
      setFileError(null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingZip(false);
    }
  };

  // Panel drag via window listeners — robust in WebViews where
  // setPointerCapture is dropped when the element re-renders mid-drag.
  const onPanelPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const posX = panelPos.x;
    const posY = panelPos.y;
    const move = (ev: PointerEvent) => {
      setPanelPos({ x: posX + (ev.clientX - startX), y: posY + (ev.clientY - startY) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Snapping Panel Drag Handlers
  const onSnapPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const posX = snappingPos.x;
    const posY = snappingPos.y;
    const move = (ev: PointerEvent) => {
      setSnappingPos({ x: posX + (ev.clientX - startX), y: posY + (ev.clientY - startY) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const toolBtnCls = (tool: EditorTool) =>
    `py-2 px-1 rounded-lg border font-bold text-center transition cursor-pointer flex flex-col items-center gap-1 ${
      activeTool === tool
        ? (tool === 'select' && isMultiSelect
            // 多选模式：select 工具高亮由青色变为金色发光
            ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 shadow-[0_0_16px_rgba(251,191,36,0.3),inset_0_1px_0_rgba(255,255,255,0.14)]'
            : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.25),inset_0_1px_0_rgba(255,255,255,0.14)]')
        : 'glass-sub border-white/10 text-white/70 hover:text-white hover:bg-white/[0.08]'
    }`;

  const toggleSection = (key: keyof typeof sectionOpen) => {
    setSectionOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // View-mode buttons highlight by viewMode (independent of the editor tool).
  const viewBtnCls =
    'py-2 px-1 rounded-lg border font-bold text-center transition cursor-pointer flex flex-col items-center gap-1 glass-sub border-white/10 text-white/70 hover:text-white hover:bg-white/[0.08]';
  const viewBtnSelectedCls =
    'py-2 px-1 rounded-lg border font-bold text-center transition cursor-pointer flex flex-col items-center gap-1 bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.25),inset_0_1px_0_rgba(255,255,255,0.14)]';

  const sectionClass = 'rounded-xl glass-sub border-white/10 overflow-hidden';
  const sectionHeaderClass = 'w-full px-3 py-2 flex items-center justify-between text-left font-bold text-white/85 hover:bg-white/[0.06] transition cursor-pointer';

  // Collapsed Tool Selector Icons
  const collapsedToolIcon = (tool: EditorTool) => {
    const isSelected = activeTool === tool;
    // 多选模式下 select 工具高亮金色发光（其余工具仍青色）。
    const selectGold = tool === 'select' && isMultiSelect;
    const baseCls = `w-8 h-8 rounded-lg flex items-center justify-center border transition cursor-pointer ${
      isSelected
        ? (selectGold
            ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.3)]'
            : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.25)]')
        : 'border-transparent text-white/55 hover:bg-white/[0.08] hover:text-white'
    }`;

    switch (tool) {
      case 'select':
        return (
          <button
            key={tool}
            onClick={handleSelectToolClick}
            className={baseCls}
            title={t('editor.select') + ' (R) · ' + t('editor.multiSelect')}
          >
            <Move size={16} />
          </button>
        );
      case 'place-tap':
        return (
          <button key={tool} onClick={() => onSetActiveTool(tool)} className={baseCls} title={t('editor.placeTap') + ' (Q)'}>
            <span className="w-3.5 h-3.5 border-2 border-cyan-300 block" />
          </button>
        );
      case 'place-touch':
        return (
          <button key={tool} onClick={() => onSetActiveTool(tool)} className={baseCls} title={t('editor.placeTouch') + ' (W)'}>
            <span className="w-3.5 h-3.5 rounded-full border-2 border-sky-300 block" />
          </button>
        );
      case 'place-slide':
        return (
          <button key={tool} onClick={() => onSetActiveTool(tool)} className={baseCls} title={t('editor.placeSlide') + ' (E)'}>
            <span className="w-3 h-3 border-2 border-cyan-300 block rotate-45" />
          </button>
        );
      case 'quick-create':
        return (
          <button key={tool} onClick={() => onSetActiveTool(tool)} className={baseCls} title={t('editor.quickCreate')}>
            <Zap size={15} />
          </button>
        );
    }
  };

  /* 图层隔离水印：只有「非总览」才显示当前图层名。
   * editorLayerId：null = 总览；'' = 默认根图层；其它 = 显式图层 id。 */
  const isolatedLayerName =
    editorLayerId === null
      ? null
      : editorLayerId === ''
        ? t('editor.layer.defaultRoot')
        : layerList.find((l) => l.id === editorLayerId)?.name || editorLayerId;

  const layerWatermarkData = useMemo(() => {
    if (editorLayerId === null) return null;
    const idx = noteLayerIdx(layerTreeNow, { layerId: editorLayerId || undefined });
    return { idx, speedPoints: layerSpeedTimeline(layerTreeNow, idx, extractSpeedPoints(chart)) };
  }, [chart, editorLayerId, layerTreeNow]);

  return (
    <div className="absolute inset-0 pointer-events-none z-20 font-rajdhani select-none">
      {/* 当前隔离图层水印：右上角高透明大字，3D / 2D 视图共用（属于编辑器 UI 层，
          与具体画布无关）。不拦截任何指针事件。 */}
      {/* leading 必须 ≥ 1：本元素带 overflow-hidden（ellipsis 需要），行高小于字号
          时中文字形上下会被裁掉——之前水印顶部缺一块就是这个原因。 */}
      {isolatedLayerName && layerWatermarkData && (
        <div
          className="absolute z-0 pointer-events-none select-none"
          style={{
            top: 'calc(0.75rem + var(--safe-top-bar) + var(--safe-top-corner))',
            right: 'calc(1.25rem + var(--safe-right))',
          }}
        >
          <LayerWatermark
            name={isolatedLayerName}
            tree={layerTreeNow}
            layerIdx={layerWatermarkData.idx}
            speedPoints={layerWatermarkData.speedPoints}
          />
        </div>
      )}
      {/* 1. Collapsible Left Sidebar */}
      <CollapsibleGlassSidebar
        expanded={isSidebarExpanded}
        onToggle={() => setIsSidebarExpanded(!isSidebarExpanded)}
        expandedWidthClass="w-80"
        keepChildrenMounted
        icon={<span className="font-bold text-xs">ED</span>}
        title={t('editor.editorTitle')}
        collapseTitle={t('editor.collapseSidebar')}
        expandTitle={t('editor.expandSidebar')}
        collapsedContent={
          <div
            className={`absolute inset-0 flex flex-col items-center py-4 gap-4 transition-opacity duration-200 ${
              isSidebarExpanded ? 'opacity-0 pointer-events-none invisible' : 'opacity-100 delay-100'
            }`}
          >
            <div className="text-[9px] font-bold text-cyan-300 font-orbitron uppercase tracking-widest leading-none rotate-90 my-2">
              TOOLS
            </div>
            {['select', 'place-tap', 'place-touch', 'place-slide', ...(viewMode === '2d' ? [] : (['quick-create'] as EditorTool[]))].map((t) =>
              collapsedToolIcon(t as EditorTool)
            )}
          </div>
        }
      >

          {/* 滚动区始终挂载、收起时保持 w-80 随外层 overflow-hidden 平滑裁切并淡出 */}
          <div
            className={`h-full overflow-y-auto p-4 space-y-4 text-xs w-80 transition-[opacity,visibility] duration-300 ${
              isSidebarExpanded ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'
            }`}
          >
            <EditorSectionHost sectionClass={sectionClass}>
            {/* Beat HUD */}
            <div className="p-3 rounded-xl glass-sub border-white/12" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)' }}>
              <div className="text-[10px] uppercase font-bold text-white/50">{t('editor.curBeat')}</div>
              <LiveBeatInput onCommitBeat={(b) => onSeekBeat(b, { snap: false })} />
              <div className="flex justify-between items-center text-[11px] text-white/70 mt-1 font-mono">
                <span>{t('editor.time')}: <LiveTime /></span>
                <span>{playableCount} {t('editor.notes')}</span>
              </div>
            </div>

            {/* === View Section (3D / 2D) === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('view')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Box size={12} /> {t('editor.view')}</span>
                <span className="text-cyan-300/80">{sectionOpen.view ? '−' : '+'}</span>
              </button>
              {sectionOpen.view && (
                <ViewSectionBody
                  viewMode={viewMode}
                  onSetViewMode={onSetViewMode}
                  noteSpeed={noteSpeed}
                  onSetNoteSpeed={onSetNoteSpeed}
                  vlineCount={vlineCount}
                  onSetVlineCount={onSetVlineCount}
                  pxPerBeat={pxPerBeat}
                  onSetPxPerBeat={onSetPxPerBeat}
                  preview3D={preview3D}
                  onTogglePreview3D={onTogglePreview3D}
                  showWaveform={showWaveform}
                  onToggleShowWaveform={onToggleShowWaveform}
                  viewBtnCls={viewBtnCls}
                  viewBtnSelectedCls={viewBtnSelectedCls}
                />
              )}
            </div>

            <div className={sectionClass}>
              <button onClick={() => toggleSection('tools')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><MousePointer2 size={12} /> {t('editor.modeTools')}</span>
                <span className="text-cyan-300/80">{sectionOpen.tools ? '−' : '+'}</span>
              </button>
              {sectionOpen.tools && (
                <ToolsSectionBody
                  activeTool={activeTool}
                  isMultiSelect={isMultiSelect}
                  viewMode={viewMode}
                  toolBtnCls={toolBtnCls}
                  onSelectToolClick={handleSelectToolClick}
                  onSetActiveTool={onSetActiveTool}
                />
              )}
            </div>

            {/* === 额外功能（仅编辑器本地设置，不写入谱面） === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('extraFunction')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><LayoutGrid size={12} /> {t('editor.extraFunction')}</span>
                <span className="text-cyan-300/80">{sectionOpen.extraFunction ? '−' : '+'}</span>
              </button>
              {sectionOpen.extraFunction && <ExtraFunctionSectionBody />}
            </div>

            {/* === Play Test Section === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('playtest')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Zap size={12} /> {t('editor.playTestMode')}</span>
                <span className="text-cyan-300/80">{sectionOpen.playtest ? '−' : '+'}</span>
              </button>
              {sectionOpen.playtest && <PlaytestSectionBody onStartPlayTest={onStartPlayTest} />}
            </div>

            {/* === Layers Section（图层） === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('layers')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Layers size={12} /> {t('editor.layers')}</span>
                <span className="text-cyan-300/80">{sectionOpen.layers ? '−' : '+'}</span>
              </button>
              {sectionOpen.layers && (
                <LayersSectionBody
                  chart={chart}
                  editorLayerId={editorLayerId}
                  onEditorLayerChange={onEditorLayerChange}
                  layerTreeRows={layerTreeRows}
                  layerNoteCount={layerNoteCount}
                  handleAddLayer={handleAddLayer}
                  handleRenameLayer={handleRenameLayer}
                  handleDeleteLayer={handleDeleteLayer}
                />
              )}
            </div>

            {/* === Events Section === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('events')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Music size={12} /> {t('editor.events')}</span>
                <span className="text-cyan-300/80">{sectionOpen.events ? '−' : '+'}</span>
              </button>
              {sectionOpen.events && (
                <EventsSectionBody
                  eventTargetName={eventTargetName}
                  events={getEvents()}
                  bpm={chart.metadata.bpm}
                  offset={chart.metadata.offset || 0}
                  bpmlist={chart.metadata.bpmlist}
                  onAddEvent={handleAddEvent}
                  onSeekBeat={onSeekBeat}
                  onUpdateEvent={handleUpdateEvent}
                  onDeleteEvent={handleDeleteEvent}
                />
              )}
            </div>

            {/* === 高级功能：放置规则 === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('rules')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Wand2 size={12} /> {t('editor.rules')}</span>
                <span className="text-cyan-300/80">{sectionOpen.rules ? '−' : '+'}</span>
              </button>
              {sectionOpen.rules && (
                <RulesSectionBody
                  editorDsl={editorDsl}
                  onEditorDslChange={onEditorDslChange}
                  ruleErrors={ruleErrors}
                />
              )}
            </div>

            <div className={sectionClass}>
              <button onClick={() => toggleSection('metadata')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Settings2 size={12} /> {t('editor.metadata')}</span>
                <span className="text-cyan-300/80">{sectionOpen.metadata ? '−' : '+'}</span>
              </button>
              {sectionOpen.metadata && (
                <MetadataSectionBody chart={chart} onUpdateChart={onUpdateChart} />
              )}
            </div>

            <div className={sectionClass}>
              <button onClick={() => toggleSection('timing')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Clock size={12} /> {t('editor.timing')}</span>
                <span className="text-cyan-300/80">{sectionOpen.timing ? '−' : '+'}</span>
              </button>
              {sectionOpen.timing && (
                <TimingSectionBody
                  chart={chart}
                  snapSubdivision={snapSubdivision}
                  chartMaxBeat={chartMaxBeat}
                  bpmList={getBpmList()}
                  getBpmAtBeat={getBpmAtBeatLocal}
                  onUpdateMeta={handleUpdateMeta}
                  onAddBpmPoint={handleAddBpmPoint}
                  onUpdateBpmPoint={handleUpdateBpmPoint}
                  onDeleteBpmPoint={handleDeleteBpmPoint}
                  onAutoDetectBpm={onAutoDetectBpm}
                  detectingBpm={detectingBpm}
                />
              )}
            </div>

            <div className={sectionClass}>
              <button onClick={() => toggleSection('batch')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><BoxSelect size={12} /> {t('editor.rangeOp')}</span>
                <span className="text-cyan-300/80">{sectionOpen.batch ? '−' : '+'}</span>
              </button>
              {sectionOpen.batch && (
                <BatchSectionBody
                  batchSelection={batchSelection}
                  validBatchRange={validBatchRange}
                  notesInBatch={notesInBatch}
                  confirmBatchDelete={confirmBatchDelete}
                  setConfirmBatchDelete={setConfirmBatchDelete}
                  handleSetBatchStart={handleSetBatchStart}
                  handleSetBatchEnd={handleSetBatchEnd}
                  handleBatchClone={handleBatchClone}
                  handleBatchDelete={handleBatchDelete}
                  handleBatchFlipX={handleBatchFlipX}
                  handleBatchFlipY={handleBatchFlipY}
                  onSelectNotes={onSelectNotes}
                  handleBatchApplyRule={handleBatchApplyRule}
                />
              )}
            </div>

            {/* === Brainwave Section（脑电波写谱），位于区间操作下方 === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('brainwave')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Sparkles size={12} /> {t('editor.brainwave.title')}</span>
                <span className="text-cyan-300/80">{sectionOpen.brainwave ? '−' : '+'}</span>
              </button>
              {sectionOpen.brainwave && (
                <BrainwaveSectionBody
                  chart={chart}
                  hasAudio={hasAudio}
                  audioDurationSec={audioDurationSec}
                  generating={generatingBrainwave}
                  progress={brainwaveProgress}
                  onGenerate={onGenerateBrainwave}
                />
              )}
            </div>

            {/* === History Section（撤销/重做 + 步骤列表） === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('history')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><History size={12} /> {t('editor.history')}</span>
                <span className="text-cyan-300/80">{sectionOpen.history ? '−' : '+'}</span>
              </button>
              {sectionOpen.history && (
                <div className="p-3 border-t border-white/10">
                  <HistoryPanel chart={chart} />
                </div>
              )}
            </div>

            <div className={sectionClass}>
              <button onClick={() => toggleSection('importExport')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><FileDown size={12} /> {t('editor.importExport')}</span>
                <span className="text-cyan-300/80">{sectionOpen.importExport ? '−' : '+'}</span>
              </button>
              {sectionOpen.importExport && (
                <ImportExportSectionBody
                  fileError={fileError}
                  exportingZip={exportingZip}
                  hasExportZip={!!onExportZip}
                  handleImportFile={handleImportFile}
                  handleDownloadJson={handleDownloadJson}
                  handleExportZip={handleExportZip}
                />
              )}
            </div>

            {/* === 附加内容（图片 / 视频 / 故事板挂载，原属「导入与导出」） === */}
            <div className={sectionClass}>
              <button onClick={() => toggleSection('extraContent')} className={sectionHeaderClass}>
                <span className="flex items-center gap-1.5"><Paperclip size={12} /> {t('editor.extraContent')}</span>
                <span className="text-cyan-300/80">{sectionOpen.extraContent ? '−' : '+'}</span>
              </button>
              {sectionOpen.extraContent && (
                <ExtraContentSectionBody
                  mediaError={mediaError}
                  handleMediaUpload={handleMediaUpload}
                  onDetachMedia={onDetachMedia}
                />
              )}
            </div>

            <ChartCheckPanel
              showCheck={showCheck}
              checkRan={checkRan}
              checkIssues={checkIssues}
              onRunCheck={() => { runChartCheck(); setShowCheck(true); }}
              onJumpToIssue={jumpToIssue}
              onClose={() => setShowCheck(false)}
            />
            {/* 偏移变更的全量复检结果（§4.4）：防抖自动重算，列出越界音符与两种修复 */}
            {showOffsetIssues && offsetIssues.length > 0 && (
              <OffsetRecheckPanel
                offsetIssues={offsetIssues}
                onSeekAndSelect={(beat, noteId) => { onSeekBeat(beat); onSelectNote(noteId); }}
                onApplyFix={applyOffsetFix}
                onClose={() => setShowOffsetIssues(false)}
              />
            )}
            <button
              onClick={onSaveToLocal}
              className="glass-btn w-full py-2.5 rounded-xl text-cyan-200 font-bold"
            >
              {t('editor.saveToLocal')}
            </button>
            <button onClick={onExitEditor} className="glass-btn w-full py-2.5 rounded-xl text-white/80 font-bold">
              {t('editor.exitEditor')}
            </button>
            </EditorSectionHost>
          </div>
      </CollapsibleGlassSidebar>

      {/* 2. 单选：默认只在音符周围显示贴身 8 控件（不弹窗，尽量少占画布）。
          点「更多」进入链编辑模式并保持（切换音符也不退出），点浮窗 x 才回到
          贴身控件；多选仍显示批量编辑弹窗。 */}
      {/* 时间平面选择模式浮层：选择阶段显示拍数标签，放置阶段显示 ×。 */}
      {viewMode === '3d' && <TimePlaneOverlay />}
      {renderNoteToolbar()}
      {selectedNote && !batchEditActive && chainPanelOpen && (
        <NoteChainPanel
          chart={chart} selectedNote={selectedNote} selectedNoteId={selectedNoteId}
          panelPos={panelPos} onPanelPointerDown={onPanelPointerDown}
          chainPropsOpen={chainPropsOpen} setChainPropsOpen={setChainPropsOpen} setChainPanelOpen={setChainPanelOpen}
          layerList={layerList} coordFrame={coordFrame} setCoordFrame={setCoordFrame}
          snapSubdivision={snapSubdivision}
          toFrameX={toFrameX} toFrameY={toFrameY} toBaseX={toBaseX} toBaseY={toBaseY}
          cycleType={cycleType} handleModifySelected={handleModifySelected}
          handleDeleteSelected={handleDeleteSelected} handleRemoveHeadNode={handleRemoveHeadNode}
          handleNodeClick={handleNodeClick} handlePatchSlideNode={handlePatchSlideNode}
          handleRemoveSlideNode={handleRemoveSlideNode} handleAddSlideNode={handleAddSlideNode}
          triggerEventOf={triggerEventOf} setTriggerEvent={setTriggerEvent}
        />
      )}
      {batchEditActive && (
        <BatchEditPanel
          chart={chart} viewMode={viewMode} panelPos={panelPos} onPanelPointerDown={onPanelPointerDown}
          selectedUnits={selectedUnits} batchAction={batchAction} setBatchAction={setBatchAction}
          batchParam={batchParam} setBatchParam={setBatchParam} deleteArmed={deleteArmed}
          marqueeMode={marqueeMode} onSelectNotes={onSelectNotes} onSetMarqueeMode={onSetMarqueeMode}
          applyBatchOp={applyBatchOp} handlePanelBatchDelete={handlePanelBatchDelete}
        />
      )}
      {/* 3. Draggable & Semi-Transparent Right Scrub & Snap Panel */}
      <FloatingSnappingPortal snappingPos={snappingPos}>
        <div
          onPointerDown={onSnapPointerDown}
          className="w-full h-3 flex items-center justify-center text-cyan-400/40 hover:text-cyan-400 active:text-cyan-300 cursor-grab active:cursor-grabbing border-b border-white/10 pb-1 select-none shrink-0"
          style={{ touchAction: 'none' }}
          title={t('editor.snapFine')}
        >
          <Compass size={12} />
        </div>

        <div className="relative w-full flex flex-col items-center">
          <GlassDropdown<string>
            value={String(RATE_OPTIONS.find((o) => Math.abs(o.value - playbackRate) < 0.00001)?.value ?? '1')}
            options={RATE_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
            onChange={(v) => onSetPlaybackRate(parseFloat(v))}
            trigger={RATE_OPTIONS.find((o) => Math.abs(o.value - playbackRate) < 0.00001)?.label ?? '1x'}
            triggerClassName={`min-w-16 px-3 py-2 rounded-xl glass-btn border-cyan-400/40 text-cyan-200 font-mono font-black text-sm hover:text-cyan-100 transition cursor-pointer shadow-lg shadow-cyan-500/10 ${playbackRate !== 1 ? 'ring-1 ring-cyan-400/60' : ''}`}
            triggerTitle={t('editor.rateBtn')}
            align="right"
            panelClassName="w-28 p-1.5 space-y-1"
          />
        </div>

        <div className="relative w-full flex flex-col items-center mt-2">
          <GlassDropdown<string>
            value={String(SNAP_CHOICES.find((o) => Math.abs(o.val - snapSubdivision) < 0.00001)?.val ?? '')}
            options={SNAP_CHOICES.map((o) => ({
              value: String(o.val),
              label: isFreeSnap(o.val) ? t('editor.free') : `${o.label} ${beatUnit}`,
            }))}
            onChange={(v) => onSetSnapSubdivision(parseFloat(v))}
            trigger={SNAP_CHOICES.find((o) => Math.abs(o.val - snapSubdivision) < 0.00001)?.label ?? t('editor.snap')}
            triggerClassName="min-w-16 px-3 py-2 rounded-xl glass-btn border-cyan-400/40 text-cyan-200 font-mono font-black text-sm hover:text-cyan-100 transition cursor-pointer shadow-lg shadow-cyan-500/10"
            triggerTitle={t('editor.snapBtn')}
            align="right"
            panelClassName="w-28 p-1.5 space-y-1"
          />
        </div>

        <div className="text-[9px] text-white/40 font-mono leading-none mt-0.5">{t('editor.tune')}</div>
        <button
          onClick={() => onStepBeat(-1)}
          className="w-10 h-10 rounded-xl glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 flex items-center justify-center font-bold text-sm transition cursor-pointer"
          title={t('editor.snapPrev')}
        >
          ▲ -
        </button>

        <div className="text-xs font-mono font-bold text-amber-300 py-0.5">
          <LiveBeatGate>{(beat) => beat.toFixed(2)}</LiveBeatGate>
        </div>

        <button
          onClick={() => onStepBeat(1)}
          className="w-10 h-10 rounded-xl glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 flex items-center justify-center font-bold text-sm transition cursor-pointer"
          title={t('editor.snapNext')}
        >
          ▼ +
        </button>
      </FloatingSnappingPortal>

      {/* 4. Bottom Timeline Scrub Bar (Adjusts left offset based on expanded sidebar state to avoid overlap) */}
      {/* 左偏移用内联样式而非 left-[21rem] 任意值类：避免 Tailwind JIT 未编译
       * 新增任意值类时 left 失效（退化为右锚定+内容收缩宽度）。21rem=20rem(w-80)+1rem，
       * 4rem=3rem(w-12)+1rem，两种状态下与侧边栏的间隙恒为 1rem。 */}
      <div
        className="glass-panel-strong absolute pointer-events-auto border-white/15 rounded-2xl px-3 py-1.5 z-30 flex items-center gap-3 transition-all duration-300"
        style={{
          left: isSidebarExpanded ? 'calc(21rem + var(--safe-left))' : 'calc(4rem + var(--safe-left))',
          right: 'calc(4rem + var(--safe-right))',
          bottom: 'calc(1rem + var(--safe-bottom))',
        }}
      >
        <button
          onClick={onTogglePlay}
          className="w-10 h-10 rounded-xl glass-btn-primary flex items-center justify-center hover:scale-105 active:scale-95 transition cursor-pointer shrink-0"
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        {/* 拍数与总长已画进条内，此处不再占独立信息行（见 EditorHeatScrubber）。 */}
        <div className="flex-1 min-w-0 self-stretch">
          <EditorHeatScrubber
            chart={chart}
            maxBeat={maxBeat}
            snapSubdivision={snapSubdivision}
            onSeek={onSeekBeat}
          />
        </div>
      </div>
    </div>
  );
});

const NoteToolbarHost: React.FC<{
  chart: ChartData;
  selectedNote: NoteData;
  selectedNoteId: string;
  viewMode: '3d' | '2d';
  coordFrame: 'screen' | 'base';
  snapSubdivision: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  toFramePos: (bx: number, by: number, layerId: string | undefined, beat: number) => { x: number; y: number };
  toBasePos: (sx: number, sy: number, layerId: string | undefined, beat: number) => { x: number; y: number };
  handleModifySelected: (patch: Partial<NoteData>) => void;
  handlePatchSlideNode: (childIdx: number, patch: Partial<SlideNodeData>) => void;
  handleRemoveSlideNode: (childIdx: number) => void;
  handleDeleteSelected: () => void;
  onOpenMore: () => void;
}> = ({
  chart,
  selectedNote,
  selectedNoteId,
  viewMode,
  coordFrame,
  snapSubdivision,
  xMin,
  xMax,
  yMin,
  yMax,
  toFramePos,
  toBasePos,
  handleModifySelected,
  handlePatchSlideNode,
  handleRemoveSlideNode,
  handleDeleteSelected,
  onOpenMore,
}) => {
  const { t } = useI18n();
  const liveDrag = useLiveDrag();
  const hashIdx = selectedNoteId.indexOf('#');
  const childIdx = hashIdx >= 0 ? parseInt(selectedNoteId.slice(hashIdx + 1), 10) - 1 : -1;
  const child = childIdx >= 0 ? (selectedNote.nodes ?? [])[childIdx] : undefined;
  const live = liveDrag && liveDrag.id === selectedNoteId ? liveDrag : null;
  const unitBeat = child ? child.beat : selectedNote.beat;
  const shownBeat = live && live.beat !== undefined ? live.beat : unitBeat;
  const rawX = live ? live.x : child ? child.x : selectedNote.x;
  const rawY = live ? live.y : child ? child.y : selectedNote.y;
  const patch = (p: Partial<NoteData> | Partial<SlideNodeData>) => {
    if (child) handlePatchSlideNode(childIdx, p as Partial<SlideNodeData>);
    else handleModifySelected(p as Partial<NoteData>);
  };
  const scr = coordFrame === 'screen';
  const framePos = toFramePos(rawX, rawY, selectedNote.layerId, unitBeat);
  return (
    <NoteFloatingToolbar
      viewMode={viewMode}
      selectedId={selectedNoteId}
      beat={shownBeat}
      x={framePos.x}
      y={framePos.y}
      angle={(child ? child.angle : selectedNote.angle) ?? null}
      easing={(child ? child.easing : selectedNote.easing) ?? 'default'}
      inheritedEasing={child ? selectedNote.easing : undefined}
      color={selectedNote.color || chart.metadata.noteColor || '#00f0ff'}
      coordLabel={scr ? t('editor.coordScreen') : t('editor.coordBase')}
      snap={snapSubdivision}
      minX={scr ? xMin : undefined}
      maxX={scr ? xMax : undefined}
      minY={scr ? yMin : undefined}
      maxY={scr ? yMax : undefined}
      onBeat={(v) => patch({ beat: v ?? 0 })}
      onX={(v) => patch(scr ? toBasePos(v ?? 0, framePos.y, selectedNote.layerId, unitBeat) : { x: roundCoord(v ?? 0) })}
      onY={(v) => patch(scr ? toBasePos(framePos.x, v ?? 0, selectedNote.layerId, unitBeat) : { y: roundCoord(v ?? 0) })}
      onAngle={(v) => patch({ angle: v ?? undefined })}
      onEasing={(v) => patch({ easing: v === 'default' ? undefined : v })}
      onColor={(v) => handleModifySelected({ color: v })}
      onDelete={() => {
        if (child) handleRemoveSlideNode(childIdx);
        else handleDeleteSelected();
      }}
      onMore={onOpenMore}
    />
  );
};

const FloatingSnappingPortal: React.FC<{
  snappingPos: { x: number; y: number };
  children: React.ReactNode;
}> = ({ snappingPos, children }) => {
  useEditorLayout();
  const zIndex = editorLayoutStore.getZIndex('panel:snapping');
  return createPortal(
    <div
      className="glass-panel fixed pointer-events-auto border-white/15 rounded-2xl p-2.5 flex flex-col items-center gap-2 font-rajdhani transition-colors select-none"
      style={{
        transform: `translate(${snappingPos.x}px, ${snappingPos.y}px)`,
        right: 'calc(1rem + var(--safe-right))',
        top: '25%',
        zIndex,
      }}
      onPointerDownCapture={() => editorLayoutStore.bringToFront('panel:snapping')}
    >
      {children}
    </div>,
    document.body,
  );
};

