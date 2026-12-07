import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
// 重度/非首屏组件按需懒加载，降低菜单首屏 JS 体积（three 等仅在使用时下载）。
/* 渲染器代码块加载器：lazy 挂载与开局预热共用同一 promise（模块去重），
 * 开局流程用它确保 chunk 下载+解析完成后才启动游戏时钟，消除首局黑屏竞走。 */
const VisualChartEditor = lazy(() => import('./components/VisualChartEditor').then(m => ({ default: m.VisualChartEditor })));
const VisualSettingsSidebar = lazy(() => import('./components/VisualSettingsSidebar').then(m => ({ default: m.VisualSettingsSidebar })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
import { createVisualSettingsChart } from './utils/visualSettingsChart';
import type { EditorTool, BatchSelection, MarqueeMode } from './components/VisualChartEditor';
import { GameStageViewports, loadRenderer2D, loadRenderer3D } from './components/GameStageViewports';
import { GameplayHud, ClearBannerOverlay, WaitingEndButton } from './components/GameplayOverlay';
import type { StoryboardHostHandle } from './components/StoryboardHost';
import { createPointerBridge } from './utils/storyboardPointerBridge';
import { dirOfUrl, isFetchableAssetBase, resolveAssetPath } from './utils/storyboardAssets';
import { SongSelect, SongSelectNavState, ResultInfo } from './components/SongSelect';
import { OrientationHint } from './components/OrientationHint';
import { ConfirmDialog } from './components/ConfirmDialog';
import { OnboardingModal } from './tutorial/OnboardingModal';
import { createTutorialChart, TUTORIAL_SECTIONS } from './tutorial/tutorialChart';
import { IntroCinematic } from './tutorial/IntroCinematic';
import { CalibrationFlow } from './tutorial/CalibrationFlow';
import { GameplayCoach } from './tutorial/GameplayCoach';
import { TutorialHandoff } from './tutorial/TutorialHandoff';
import { TutorialOutro } from './tutorial/TutorialOutro';
import { TUTORIAL_DEFINITION } from './tutorial/tutorialDefinition';
import { validateTutorialDefinition } from './tutorial/validateTutorialDefinition';
import type {
  TutorialCheckpoint,
  TutorialJudgementStats,
} from './tutorial/types';
import {
  isOnboardingDone,
  markOnboardingCompleted,
  resetOnboardingStatus,
  type OnboardingStep,
} from './tutorial/onboarding';
import type { TimingBarHandle, TimingMarker } from './components/TimingBar';
import { DEMO_CHARTS } from './data/demoCharts';
import { clearEditorDraft } from './data/editorDraft';
import { qualityStore, useQuality } from './stores/qualityStore';
import { playheadStore } from './stores/playheadStore';
import { selectionStore, useSelection } from './stores/selectionStore';
import { ChartData, GameStats, JudgementFeedback } from './types/game';
import type { ChartOrigin, EditorLaunchInfo, SongItem } from './types/beatmap';
import { calculateNoteScore, calculateRank } from './utils/scoring';
import { chartHistoryStore } from './stores/chartHistoryStore';
import { inferChartEdit, filterValidSelectionIds } from './utils/chartHistory';
import { createFrameGate } from './utils/frameLimiter';
import { getChartDuration, secondsToBeatMultiBpm, beatToSecondsMultiBpm, countPlayableNotes, getFirstNoteTime } from './utils/beatTime';
import { exportChartJson } from './utils/chartParser';
import { mergeCloudHighScores, type HighScoreMap } from './utils/scoreStore';
import { getPlatform, hasPlatformIdentity } from './platform';
import { usePlatform } from './platform/PlatformContext';
import { accountStore } from './stores/accountStore';
import { globalAudio } from './audio/AudioManager';
import { AnswerSoundScheduler, isAnswerSoundEnabled, setAnswerSoundEnabled, useAnswerSound } from './utils/answerSound';
import { getJudgeOffsetMs, setJudgeOffsetMs, useJudgeOffsetMs } from './utils/judgeOffset';
// 失焦后暂停开关：模块级 focusPause store；App 仅读取 getter 判定是否自动暂停。
import { isFocusPauseEnabled } from './utils/focusPause';
import { setActiveJudgeMode } from './utils/scoring';
import { applyFlipModToChart, getEffectiveMods, isModsRanked, modsStore, useMods } from './stores/modsStore';
import { useI18n } from './i18n';
import { loadEditorDsl, saveEditorDsl } from './utils/editorRules';
import { TEXT_SAFETY_ERROR_EVENT } from './components/SafeTextInput';
import {
  PROGRESS_REFRESH_MS,
  setProgressScale,
  type EditorDialogState,
  type EditorResumeSnapshot,
} from './utils/appHelpers';
import { useAppSettings } from './hooks/useAppSettings';
import { useEditorActions } from './hooks/useEditorActions';
import { useEditorProject } from './hooks/useEditorProject';
import { useGameplaySession } from './hooks/useGameplaySession';

export function App() {
  const { t } = useI18n();
  const { platform, ready } = usePlatform();
  // R4-6: quality 渲染设置切片下沉到模块级 qualityStore（App 根 state 之外）。
  // 幂等初始化 + 自持久化（见 qualityStore）；SettingsModal/App 经 useQuality
  // 订阅，GameCanvas 仍以 props 接收。
  qualityStore.init();
  const quality = useQuality();
  // 当前正在进行的谱面加载请求（用于防快速切歌覆盖 / 卸载取消，P2-9）。
  const loadChartAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => loadChartAbortRef.current?.abort(), []);

  const [currentChart, setChartState] = useState<ChartData>(DEMO_CHARTS['neon-cyberspace']);
  /** 当前局的背景媒体（歌曲目录约定 bg.jpg / bga.mp4；编辑器预览恒为空 → 纯渐变）。 */
  const [bgMedia, setBgMedia] = useState<{ image?: string; video?: string } | undefined>(undefined);
  /** 当前局的故事板脚本地址（歌曲目录约定 story.js，§3.7；仅 3D 渲染器挂载）。 */
  const [storyUrl, setStoryUrl] = useState<string | undefined>(undefined);
  // 故事板宿主挂点：bg/overlay 占位（z 序由 App 树决定）+ 3D 画布容器（game.style 目标）+ 句柄。
  const storyBgRef = useRef<HTMLDivElement | null>(null);
  const storyOverlayRef = useRef<HTMLDivElement | null>(null);
  const gameViewportRef = useRef<HTMLDivElement | null>(null);
  /** HUD / UI 层容器（`api.hud.style` 的作用目标；overlay 层恒在其之下，z-10）。 */
  const hudLayerRef = useRef<HTMLDivElement | null>(null);
  /** 判定面→屏幕投影（GameCanvas 挂载时写入；StoryboardHost 经 api.toScreen 消费）。 */
  const gameProjectorRef = useRef<((x: number, y: number) => { sx: number; sy: number }) | null>(null);
  /**
   * 游戏画布（GameCanvas 挂载时回写；`api.scene` 抓画面用）。
   * ⚠️ 必须显式回写而不能靠 `querySelector('canvas')` 猜 —— 渲染器重建时容器里
   * 可能残留旧画布，猜错会把故事板自己的画布抓回来 → 逐帧自我反馈累积。
   */
  const gameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /**
   * 指针桥（§3.7 v3）：3D 画布写入指针/投影，故事板宿主读并回写 `blockedIds`。
   * 身份必须稳定 —— 用惰性 state（而非 useRef 每次新建），否则两端会拿到不同的桥。
   */
  const [storyboardPointerBridge] = useState(createPointerBridge);
  /**
   * 当前局歌曲目录的**绝对**地址前缀（供故事板 `api.assets` 解析相对资源）。
   * 由开局时该难度的 `chartFile`（清单规范化阶段已重写成绝对地址）反推目录得到；
   * zip 导入的本地库歌曲没有可用基址 → 留空，`api.assets` 会以明确原因 reject。
   */
  const [songAssetBase, setSongAssetBase] = useState('');
  /** 当前歌曲的外部资源映射（相对路径 → idb:// 或 URL）；zip/离线导入时非空。 */
  const [songAssets, setSongAssets] = useState<Record<string, string> | undefined>(undefined);
  const storyboardHostRef = useRef<StoryboardHostHandle | null>(null);
  /**
   * 编辑器内挂载的歌曲媒体（bg.jpg / bga.mp4 / story.js 的 idb 引用，§3.7）。
   * 挂载即实时预览；已知目标歌曲（editorTarget.songId）时立即写回库，
   * 尚无歌曲上下文（自由编辑器首次保存）时暂存于此，随「保存到本地」落到新歌曲上。
   */
  const editorMediaRef = useRef<Partial<SongItem>>({});
  /** 由卡片发起谱面编辑/新建时的上下文；为 null 表示自由编辑器（保存至 Editor 专辑）。 */
  const [editorTarget, setEditorTarget] = useState<EditorLaunchInfo | null>(null);
  /**
   * 会话级来源快照：游玩或编辑器入口写入，保存/导出读取。
   * 用 ref 而非 state：它只在动作发生时要读，不参与渲染。
   */
  const chartOriginRef = useRef<ChartOrigin | null>(null);

  /** 退出编辑器时保留的内存快照，供同来源再次进入时恢复旧行为。 */
  const editorResumeRef = useRef<EditorResumeSnapshot | null>(null);
  const bgMediaRef = useRef(bgMedia); bgMediaRef.current = bgMedia;
  const storyUrlRef = useRef(storyUrl); storyUrlRef.current = storyUrl;
  const editorTargetRef = useRef(editorTarget); editorTargetRef.current = editorTarget;

  /** 编辑器自动暂存：基线是最近一次手动保存/导出的谱面，自动暂存不清除脏标记。 */
  const editorActiveRef = useRef(false);
  const editorDirtyRef = useRef(false);
  const editorBaselineJsonRef = useRef<string | null>(null);
  const editorLastDraftJsonRef = useRef<string | null>(null);
  const autosavingRef = useRef(false);
  const [editorDialog, setEditorDialog] = useState<EditorDialogState | null>(null);
  const dialogResolveRef = useRef<((value: string) => void) | null>(null);

  const [appToast, setAppToast] = useState<string | null>(null);
  const appToastTimer = useRef<number | null>(null);
  const showAppToast = useCallback((msg: string) => {
    setAppToast(msg);
    // 必须先清掉上一个定时器：否则连续两次toast 时，先前那个仍会按时把状态置空，
    // 导致后一条消息**只显示了很短时间就消失**（SongSelect 侧一直有做，这里漏了）。
    if (appToastTimer.current) window.clearTimeout(appToastTimer.current);
    appToastTimer.current = window.setTimeout(() => setAppToast(null), 2600);
  }, []);

  const dismissAppToast = useCallback(() => {
    if (appToastTimer.current) {
      window.clearTimeout(appToastTimer.current);
      appToastTimer.current = null;
    }
    setAppToast(null);
  }, []);

  useEffect(() => {
    const onUnsafe = (e: Event) => showAppToast((e as CustomEvent<string>).detail);
    window.addEventListener(TEXT_SAFETY_ERROR_EVENT, onUnsafe);
    return () => window.removeEventListener(TEXT_SAFETY_ERROR_EVENT, onUnsafe);
  }, [showAppToast]);

  const askEditorDialog = useCallback((state: EditorDialogState): Promise<string> => {
    dialogResolveRef.current?.('cancel');
    return new Promise((resolve) => {
      dialogResolveRef.current = resolve;
      setEditorDialog(state);
    });
  }, []);
  const chooseEditorDialog = useCallback((value: string) => {
    const resolve = dialogResolveRef.current;
    dialogResolveRef.current = null;
    setEditorDialog(null);
    resolve?.(value);
  }, []);
  useEffect(() => () => dialogResolveRef.current?.('cancel'), []);

  const [gameState, setGameState] = useState<'menu' | 'playing' | 'paused' | 'editor'>('menu');
  const gameStateRef = useRef(gameState);
  useEffect(() => { gameStateRef.current = gameState; }, [gameState]);
  const [gameTime, setGameTime] = useState(0);
  const mods = useMods();
  const prevModsRankedRef = useRef(isModsRanked(mods));
  useEffect(() => {
    const rankedNow = isModsRanked(mods);
    if (prevModsRankedRef.current && !rankedNow) {
      showAppToast(t('mods.unrankedToast'));
    }
    prevModsRankedRef.current = rankedNow;
  }, [mods, showAppToast, t]);
  const [isPlayTestMode, setIsPlayTestMode] = useState(false);
  const [isVisualSettingsMode, setIsVisualSettingsMode] = useState(false);
  const isVisualSettingsModeRef = useRef(false);
  isVisualSettingsModeRef.current = isVisualSettingsMode;
  const [visualAutoDemo, setVisualAutoDemo] = useState(false);
  const [wizardStep, setWizardStep] = useState<'idle' | 'audio' | 'speed' | 'hit'>('idle');
  const wizardStepRef = useRef<'idle' | 'audio' | 'speed' | 'hit'>('idle');
  wizardStepRef.current = wizardStep;
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(() =>
    isOnboardingDone() ? 'idle' : 'welcome'
  );
  const onboardingStepRef = useRef<OnboardingStep>(onboardingStep);
  onboardingStepRef.current = onboardingStep;
  const onboardingShouldEnterTutorialRef = useRef(false);
  const [calibrationReady, setCalibrationReady] = useState(false);
  const [tutorialHandoffOpen, setTutorialHandoffOpen] = useState(false);
  const [tutorialSceneReady, setTutorialSceneReady] = useState(false);
  const tutorialHandoffOpenRef = useRef(false);
  const tutorialHandoffPreparedRef = useRef(false);
  tutorialHandoffOpenRef.current = tutorialHandoffOpen;
  const [wizardDts, setWizardDts] = useState<number[]>([]);
  const judgeOffsetMs = useJudgeOffsetMs();
  const [tutorialSectionIndex, setTutorialSectionIndex] = useState(0);
  const tutorialSectionIndexRef = useRef(0);
  const [tutorialHits, setTutorialHits] = useState<TutorialJudgementStats>({ tap: 0, touch: 0, slide: 0 });
  const tutorialHitsRef = useRef<TutorialJudgementStats>({ tap: 0, touch: 0, slide: 0 });
  /** 判定 flush 后的真实分数快照，避免教程任务读到上一拍的 statsRef。 */
  const [tutorialScore, setTutorialScore] = useState(0);
  const [tutorialRetryOpen, setTutorialRetryOpen] = useState(false);
  const tutorialRetryOpenRef = useRef(false);
  const tutorialCheckpointRef = useRef<TutorialCheckpoint | null>(null);
  const tutorialContinuedSectionsRef = useRef<Set<string>>(new Set());
  const tutorialRestartRef = useRef<{ startBeat: number; stats: GameStats } | null>(null);
  const tutorialSongEndHoldRef = useRef(false);
  const tutorialOutroStartedRef = useRef(false);
  const [tutorialOutroOpen, setTutorialOutroOpen] = useState(false);
  const wizardSavedRef = useRef<{
    answerSound: boolean;
    effectVolume: number;
    autoDemo: boolean;
    audioOffsetMs: number;
    judgeOffsetMs: number;
  } | null>(null);
  const step2SavedRef = useRef<{ audioOffsetMs: number; judgeOffsetMs: number } | null>(null);
  const tutorialModsDisabled = onboardingStep === 'tutorial' || tutorialHandoffPreparedRef.current;
  const effectiveMods = getEffectiveMods(
    mods,
    gameState === 'editor' || isVisualSettingsMode || tutorialModsDisabled,
    isPlayTestMode,
  );
  const autoPlay = isVisualSettingsMode ? visualAutoDemo : effectiveMods.auto;
  const {
    speedMultiplier, setSpeedMultiplier,
    audioOffsetMs, setAudioOffsetMs,
    compatMode, setCompatMode,
    fullSynthAudio, setFullSynthAudio,
    disableExtraContent, setDisableExtraContent,
    projectionLeadMs, setProjectionLeadMs,
    noteRenderDistance, setNoteRenderDistance,
    noteSizeScale, setNoteSizeScale,
    musicVolume, setMusicVolume,
    effectVolume, setEffectVolume,
    selectedSkinId, setSelectedSkinId,
    skinTextures, skinImages, ensureSkinAssets,
    defaultSkinInnerEnabled, setDefaultSkinInnerEnabled,
    defaultSkinOuterEnabled, setDefaultSkinOuterEnabled,
    defaultSkinOuterWidth, setDefaultSkinOuterWidth,
    defaultSkinOuterColor, setDefaultSkinOuterColor,
    defaultSkinOuterAlpha, setDefaultSkinOuterAlpha,
    defaultSkinJudgeWidth, setDefaultSkinJudgeWidth,
  } = useAppSettings(gameState, quality.qualityMode);
  const [playSession, setPlaySession] = useState(0);
  // 渲染器"预热"标记：一旦进过游戏/编辑器就记住，返回菜单时保持挂载，使菜单的
  // 模糊背景仍能透视后面的场景；首屏菜单仍不加载 three（未预热 → 不挂载）。
  const [rendererWarmed, setRendererWarmed] = useState<{ d3: boolean; d2: boolean }>({ d3: false, d2: false });
  const [hasCustomAudio, setHasCustomAudio] = useState(false);
  const hasCustomAudioRef = useRef(hasCustomAudio); hasCustomAudioRef.current = hasCustomAudio;
  const [songSelectState, setSongSelectState] = useState<SongSelectNavState | null>(null);
  // Stable identity so SongSelect's state-sync useEffect doesn't loop on every
  // render (an inline arrow here would change every render → infinite updates).
  const handleSongSelectStateChange = useCallback((state: SongSelectNavState) => {
    setSongSelectState(state);
  }, []);
  const [transitionPhase, setTransitionPhase] = useState<'idle' | 'fade-out' | 'fade-in'>('idle');
  const transitionTimerRef = useRef<number | null>(null);

  // Countdown State for Resuming Gameplay
  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  // Editor State
  const [editorTool, setEditorTool] = useState<EditorTool>('select');
  // ref 镜像当前工具：R 键等事件闭包中读取最新值。
  const editorToolRef = useRef<EditorTool>('select');
  useEffect(() => { editorToolRef.current = editorTool; }, [editorTool]);
  const [batchSelection, setBatchSelection] = useState<BatchSelection>({ startBeat: null, endBeat: null });
  // 多选模式：双击“选择/移动”工具、双击 R 键、或按住 Ctrl 临时进入。
  const [isMultiSelect, setIsMultiSelect] = useState(false);
  // —— 编辑选中态：单一真相源是模块级 selectionStore（App 只是订阅方）——
  // 原实现为「集合 state + 单选焦点 state + ref 镜像 + 散落各处的双写清空」，
  // 三者一致性只靠注释维持（新增写入点必须记得同步，漏一处就分叉）。
  // 现收口到 store：集合与焦点同处一个快照，写入只有 setIds / setFocus / clear
  // 三个入口，清空不再需要「记得同时清两处」。
  // 订阅后仍把值原样以 props 下发给画布，故 3D / 2D / 编辑器的 props 契约与
  // React.memo 特性零改动 —— 收口只改变「谁拥有这个状态」，不波及下游渲染链路。
  const selection = useSelection();
  const selectedNoteIds = selection.ids;
  const selectedNoteId = selection.focus;
  // 2D 框选合并方式（仅多选 + 2D 生效）。
  const [marqueeMode, setMarqueeMode] = useState<MarqueeMode>('normal');
  // Ctrl 临时切换：按住时生效，松开恢复。用 state 而非 ref，以在按住/松开时
  // 触发 re-render，让子组件及时感知多选状态。
  const [ctrlHeld, setCtrlHeld] = useState(false);
  /** 当前是否处于多选模式（含 Ctrl 临时切换）。供子组件判断交互分支。
   *  规则：Ctrl 按住时对持久多选状态取反——
   *    - 非多选（含其他工具）下按 Ctrl → 临时多选；
   *    - 多选模式下按 Ctrl → 临时变回单选；
   *  松开 Ctrl 恢复持久状态（isMultiSelect）。 */
  const effectiveMultiSelect = ctrlHeld ? !isMultiSelect : isMultiSelect;

  /** 实际生效的工具：任何工具下按 Ctrl → 临时变为多选工具（select）。
   *  多选模式下按 Ctrl（effectiveMultiSelect=false）时工具仍为 select，
   *  无需切换；其余情况沿用当前工具。 */
  const effectiveEditorTool: EditorTool =
    ctrlHeld && !isMultiSelect ? 'select' : editorTool;
  const [snapSubdivision, setSnapSubdivision] = useState<number>(0.25);
  const [editorPreviewPlaying, setEditorPreviewPlaying] = useState(false);
  const [editorPlaybackRate, setEditorPlaybackRate] = useState<number>(1);
  const editorPlaybackRateRef = useRef(editorPlaybackRate);
  editorPlaybackRateRef.current = editorPlaybackRate;
  const [editorVlineCount, setEditorVlineCount] = useState<number>(13);
  const [editorPxPerBeat, setEditorPxPerBeat] = useState<number>(100);
  const [editorViewMode, setEditorViewMode] = useState<'3d' | '2d'>('3d');
  const [editorPreview3D, setEditorPreview3D] = useState(false);
  /**
   * 编辑器内的临时「音符速度」覆盖值（null = 未调整，跟随设置）。
   * 只影响编辑器视口，不写回设置；退出编辑器后视口按设置值渲染。
   */
  const [editorSpeedOverride, setEditorSpeedOverride] = useState<number | null>(null);
  const editorNoteSpeed = editorSpeedOverride ?? speedMultiplier;
  /** 2D 编辑器画布上是否叠加音频波形（需已加载真实音频，非自带合成器）。 */
  const [editorShowWaveform, setEditorShowWaveform] = useState(false);
  const isPlayTestModeRef = useRef(false);
  isPlayTestModeRef.current = isPlayTestMode;
  const playTestStartBeatRef = useRef(0);
  // 试玩起点（秒 / 拍）与“是否从当前位置开始”，用于暂停后重试时回到
  // 记录到的试玩起点，而不是整首曲子从头开始。
  const playTestStartSecRef = useRef(0);
  const playTestFromCurrentRef = useRef(false);

  // 编辑器“高级功能”：放置新音符时套用的规则（仅编辑器本地配置，存 localStorage）。
  const [editorDsl, setEditorDsl] = useState<string>(() => loadEditorDsl());
  const editorDslRef = useRef<string>(editorDsl);
  editorDslRef.current = editorDsl;

  // 编辑器加载/上传的音频引用：上传时写入 idb 得到 idb:// 引用；保存至 Editor 专辑时一并写入。
  // customAudioFileRef 持有上传的二进制（用于保存），currentAudioRefRef 持有最终要保存的引用
  // （可为上传得到的 idb://，或来自内置/在线的 URL，或重编辑时已存在的 idb://）。
  const customAudioFileRef = useRef<File | null>(null);
  const currentAudioRefRef = useRef<string | null>(null);

  // Current song info for high score tracking. scoreKey 已含来源命名空间
  // （local:/online:/ 或不加前缀的 builtin），避免同一在线曲目下载前后的成绩互通。
  const [currentSongInfo, setCurrentSongInfo] = useState<
    { songId: string; scoreKey: string; diffName: string } | null
  >(null);
  // Post-play result shown on the song-select "result card" (null = normal menu)
  const [resultInfo, setResultInfo] = useState<ResultInfo | null>(null);
  const [clearBanner, setClearBanner] = useState<'FC' | 'AP' | 'AP+' | null>(null);

  // Modals
  const [showSettings, setShowSettings] = useState(false);

  const [stats, setStats] = useState<GameStats>({
    score: 0, combo: 0, maxCombo: 0, sPerfectCount: 0, perfectCount: 0, perfectEarly: 0, perfectLate: 0, goodEarly: 0, goodLate: 0,
    goodCount: 0, missCount: 0, totalNotes: countPlayableNotes(currentChart), accuracy: 100, rank: calculateRank(0),
  });
  // R4-5: stats 镜像 ref。handleSongEnd 需读取最新 stats，但不能把 stats 放进其
  // useCallback 依赖——否则每次判定 setStats 都会让 onSongEnd 换新身份，穿透
  // GameCanvas 的 React.memo，导致每次判定整体重渲染。镜像 ref 解耦此问题。
  const statsRef = useRef(stats);
  /** stats 被重置（开局/重开）时置位：让 HUD 在下一帧补写一次初始值。 */
  const hudDirtyRef = useRef(false);
  useEffect(() => {
    statsRef.current = stats;
    hudDirtyRef.current = true;
  }, [stats]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const errors = validateTutorialDefinition(TUTORIAL_DEFINITION);
    if (errors.length > 0) console.error('[tutorial] definition errors', errors);
  }, []);

  // 判定精度条 marker 现由 TimingBar 组件内部维护（经 ref 的命令式接口 push），
  // 不再经过 App 的 React state —— 否则每 ~33ms 一次 setTimingMarkers 仍会让
  // App 全树重渲染（见下方 P0 说明）。comboBurst 同样改为常驻 DOM + 命令式动画：
  // 密集段每 10 连击一次 setState 仍会整树重渲染，并反复挂载 10rem 描边文字。
  const comboBurstRef = useRef<HTMLDivElement | null>(null);
  const comboBurstNumRef = useRef<HTMLDivElement | null>(null);
  const comboBurstAnimRef = useRef<Animation | null>(null);
  const lastComboBurstRef = useRef(0);
  // 判定回传：同一任务内的多条判定先入缓冲，再用 microtask 在当前帧绘制前
  // 批量应用并写 HUD。既避免每条判定触发 React 重渲染，也不额外等一个 rAF。
  // 计分语义不变：缓冲按到达顺序逐条应用，最终状态逐位一致。
  const judgementQueueRef = useRef<JudgementFeedback[]>([]);
  const judgementFlushScheduledRef = useRef(false);
  // Ambient background is a STATIC radial gradient applied imperatively (set
  // once per chart, see the effect below) — never via React state and never per
  // frame. (Its old loudness/beat pulse was removed: it was mid-quality only and
  // didn't fit the current music.)
  const ambientBgRef = useRef<HTMLDivElement | null>(null);
  // Live mirror of the current chart so editor callbacks can read fresh notes
  // without adding `currentChart` to their dependency arrays (which would make
  // the place handler stale between rapid placements).
  const currentChartRef = useRef(currentChart);
  currentChartRef.current = currentChart;

  const markEditorDirty = useCallback(() => {
    if (!editorActiveRef.current || !editorBaselineJsonRef.current) return;
    editorDirtyRef.current = exportChartJson(currentChartRef.current) !== editorBaselineJsonRef.current;
  }, []);
  /** 手动保存/导出成功后调用：重置脏标记与自动暂存基线，并删除暂存文件。 */
  const markChartPersisted = useCallback((json?: string) => {
    const next = json ?? exportChartJson(currentChartRef.current);
    editorBaselineJsonRef.current = next;
    editorLastDraftJsonRef.current = next;
    editorDirtyRef.current = false;
    return clearEditorDraft().catch((err) => console.warn('清除自动暂存失败', err));
  }, []);

  /* ---------------- 谱面修改的撤销 / 重做 ----------------
   * 把 `setCurrentChart` 包装成**唯一的谱面提交入口**：它在写 React state 的同时
   * 把修改后的完整谱面记进历史。于是已有的 9 处写入点几乎无需改动也不会漏。
   * DSL、播放头、选中态、视图/吸附/画质、保存导出都不写 currentChart，天然不进历史。
   *
   * 用 `currentChartRef` 同步算 next（而不是在函数式 updater 里做副作用）是为了
   * 规避 React 批处理：同一 tick 内多次提交能读到上一次的结果，不会丢中间步骤。 */
  interface ChartCommitOptions {
    labelKey?: string;
    coalesceKey?: string | null;
    breakCoalesce?: boolean;
    detail?: string;
    /** 由 prev/next 自动推断标签（默认开启，覆盖 VCE 的几十种写入）。 */
    infer?: boolean;
    /** 换谱面 / 导入：重置为新基线，不能撤销到上一张谱面。 */
    reset?: boolean;
  }
  const setCurrentChart = useCallback((
    arg: ChartData | ((prev: ChartData) => ChartData),
    opts: ChartCommitOptions = {},
  ): void => {
    const prev = currentChartRef.current;
    const next = typeof arg === 'function' ? (arg as (p: ChartData) => ChartData)(prev) : arg;
    if (next === prev) return;
    currentChartRef.current = next;
    setChartState(next);
    markEditorDirty();
    if (opts.reset) {
      chartHistoryStore.reset(next, opts.labelKey);
      return;
    }
    const info = opts.infer !== false ? inferChartEdit(prev, next) : undefined;
    // 推断出「谱面其实没变」且没有显式标签：只更新 state，不记这一步。
    if (opts.infer !== false && info === null && !opts.labelKey) return;
    chartHistoryStore.commit(next, opts.labelKey ?? info?.labelKey ?? 'editor.historyEdit', {
      coalesceKey: opts.coalesceKey !== undefined ? opts.coalesceKey : info?.coalesceKey,
      detail: opts.detail ?? info?.detail,
      breakCoalesce: opts.breakCoalesce,
    });
  }, [markEditorDirty]);

  /** 撤销/重做/跳转时把目标谱面写回 React，并清掉已失效的选中项。 */
  useEffect(() => {
    chartHistoryStore.setApplyHandler((chart) => {
      currentChartRef.current = chart;
      setChartState(chart);
      markEditorDirty();
      const ids = filterValidSelectionIds(chart, selectionStore.getSnapshot().ids);
      selectionStore.setIds(ids);
      selectionStore.setFocus(ids.length === 1 ? ids[0] : null);
    });
    // 进入编辑器时若无历史，以当前谱面建立基线（覆盖所有进入路径）。
    if (gameState === 'editor' && chartHistoryStore.getSnapshot().steps.length === 0) {
      chartHistoryStore.reset(currentChartRef.current);
    }
  }, [gameState, markEditorDirty]);
  useEffect(() => () => chartHistoryStore.setApplyHandler(null), []);

  // —— 图层（Layer）编辑态 ——
  // editorLayerId：null = 总览（合成视图）；'' = 默认根图层；其它 = 显式图层 id。
  const [editorLayerId, setEditorLayerId] = useState<string | null>(null);
  // 放置音符 / 新增事件的目标图层：隔离某图层 → 该图层；总览与默认根图层 → 默认根
  // （不写 layerId 的旧形态）。
  const placeTargetLayerId = editorLayerId ?? '';
  // 编辑器画布只看当前隔离图层的音符（总览 = 全部）。游玩 / 试玩始终用完整谱面。
  const editorChart = useMemo(() => {
    if (gameState !== 'editor' || editorLayerId === null) return currentChart;
    const lid = editorLayerId;
    /* 防御：隔离的图层在当前谱面里已不存在（换谱面 / 图层被删）→ 退回总览。
       否则 filter 会滤掉全部音符，表现为"谱面没有显示"。'' = 默认根图层，恒存在。 */
    const exists = lid === '' || (currentChart.layers ?? []).some((l) => l.id === lid);
    if (!exists) return currentChart;
    return { ...currentChart, notes: currentChart.notes.filter((n) => (n.layerId ?? '') === lid) };
  }, [currentChart, editorLayerId, gameState]);
  // Gameplay HUD is driven imperatively (no React re-render during play):
  const progressRef = useRef<HTMLDivElement | null>(null);
  // P0：连击 / 分数 / 精度+排名 也改为 ref 直写（原先绑定 React state，导致每次
  // 判定回传 setStats 都会让 App 全树重渲染 —— 这是完整版 2D 比 Lite 更耗电的主因）。
  const comboNumRef = useRef<HTMLDivElement | null>(null);
  const comboWrapRef = useRef<HTMLDivElement | null>(null);
  const scoreRef = useRef<HTMLDivElement | null>(null);
  const accRankRef = useRef<HTMLDivElement | null>(null);
  const timingBarRef = useRef<TimingBarHandle | null>(null);
  /** Lite 画质的判定条画在游戏画布上：由 GameCanvas2D 注册接收函数（3D 下为 null）。 */
  const judgeSinkRef = useRef<((marker: TimingMarker) => void) | null>(null);
  /** 引用稳定：GameCanvas2D 是 memo 组件，回调每次新建会破坏其 props 比较。 */
  const registerJudgeSink = useCallback((push: ((marker: TimingMarker) => void) | null) => {
    judgeSinkRef.current = push;
  }, []);
  /** HUD rAF 的帧率上限门控（见 utils/frameLimiter）。 */
  const hudGateRef = useRef(createFrameGate());
  /** HUD 文本缓存：数值未变时跳过 toLocaleString / calculateRank / DOM 比较。 */
  const hudTextCacheRef = useRef({ scoreInt: Number.NaN, acc: Number.NaN, judged: -1, total: -1 });
  const chartDurationRef = useRef(0);
  const gameTimerRef = useRef<number | null>(null);

  /**
   * 把 statsRef 的最新数值直写进 HUD DOM（带变更守卫，避免无谓的样式/布局）。
   *
   * P0：这些元素（连击 / 分数 / ACC+RANK）原先绑定 React state，每次判定回传
   * setStats 都会触发 App 全树重渲染 —— 完整版 2D 比 Lite 更耗电的主因。
   * 现改为游玩热路径零 React：判定只写 statsRef，本函数在 HUD rAF（~60fps）
   * 里刷新 DOM；暂停前再补写一次（用于暂停浮层显示最新成绩）。
   */
  const writeHudFromStats = useCallback(() => {
    hudDirtyRef.current = false;
    const s = statsRef.current;
    const cache = hudTextCacheRef.current;
    const wrap = comboWrapRef.current;
    if (wrap && comboNumRef.current) {
      if (s.combo > 0) {
        const txt = String(s.combo);
        if (comboNumRef.current.textContent !== txt) comboNumRef.current.textContent = txt;
        if (wrap.style.visibility !== 'visible') wrap.style.visibility = 'visible';
      } else if (wrap.style.visibility !== 'hidden') {
        wrap.style.visibility = 'hidden';
      }
    }
    const scoreEl = scoreRef.current;
    if (scoreEl) {
      const scoreInt = Math.round(s.score);
      if (scoreInt !== cache.scoreInt) {
        cache.scoreInt = scoreInt;
        const txt = scoreInt.toLocaleString().padStart(8, '0');
        if (scoreEl.textContent !== txt) scoreEl.textContent = txt;
      }
      if (onboardingStepRef.current === 'tutorial') setTutorialScore(scoreInt);
    }
    const accEl = accRankRef.current;
    if (accEl) {
      const judged = s.sPerfectCount + s.perfectCount + s.goodCount + s.missCount;
      if (s.accuracy !== cache.acc || judged !== cache.judged || s.totalNotes !== cache.total) {
        cache.acc = s.accuracy;
        cache.judged = judged;
        cache.total = s.totalNotes;
        const remaining = Math.max(0, s.totalNotes - judged);
        const rank = calculateRank(
          s.score + remaining * calculateNoteScore('S-Perfect', Math.max(1, s.totalNotes))
        );
        const txt = `ACC: ${s.accuracy.toFixed(2)}% | RANK: ${rank}`;
        if (accEl.textContent !== txt) accEl.textContent = txt;
      }
    }
  }, []);

  /** 清掉当前 combo 爆点（开局/重开时调用，不触发 React 更新）。 */
  const resetComboBurst = useCallback(() => {
    comboBurstAnimRef.current?.cancel();
    comboBurstAnimRef.current = null;
    lastComboBurstRef.current = 0;
    if (comboBurstRef.current) comboBurstRef.current.style.display = 'none';
  }, []);

  /**
   * 每 10 连击的爆点：常驻元素 + Web Animations API。
   *
   * 原来走 `setComboBurst`：每次触发都重渲染 App 整棵树，并重新挂载一个 10rem
   * 描边文字节点。密集段每 10 连击可能不到 200ms，React commit + 大字栅格化会
   * 造成可感知的间歇卡顿。这里改为只改 textContent 并重启动画；250ms 内多次
   * 触发合并，避免动画层反复重建（视觉上仍是连续爆点）。
   */
  const triggerComboBurst = useCallback((value: number) => {
    const el = comboBurstRef.current;
    const num = comboBurstNumRef.current;
    if (!el || !num) return;
    const now = performance.now();
    if (now - lastComboBurstRef.current < 250) return;
    lastComboBurstRef.current = now;

    num.textContent = String(value);
    el.style.display = 'flex';
    comboBurstAnimRef.current?.cancel();
    if (typeof el.animate !== 'function') {
      el.style.display = 'none';
      return;
    }
    const anim = el.animate(
      [
        { transform: 'scale(1)', opacity: 0.7 },
        { transform: 'scale(1.8)', opacity: 0 },
      ],
      { duration: 600, easing: 'ease-out', fill: 'forwards' },
    );
    comboBurstAnimRef.current = anim;
    anim.onfinish = () => {
      if (comboBurstAnimRef.current === anim) comboBurstAnimRef.current = null;
      if (comboBurstRef.current === el) el.style.display = 'none';
    };
  }, []);
  // Set to true the instant the song finishes (handleSongEnd fires). This
  // prevents any subsequent ESC / pause-button presses from triggering the
  // paused overlay while the clear-banner / audio fade-out is running (which
  // would otherwise leave the state stuck in "paused" right before flipping
  // to the menu/result screen).
  const songEndedRef = useRef(false);
  const [isSongEnded, setIsSongEnded] = useState(false);
  /* 谱面结束但音频未结束：保持游玩画面，显示“结束”按钮；音频自然播完自动结算。 */
  const waitingForAudioRef = useRef(false);
  const [waitingForAudio, setWaitingForAudio] = useState(false);
  const [showEndButton, setShowEndButton] = useState(false);
  const [clearBannerExiting, setClearBannerExiting] = useState(false);
  const endButtonTimerRef = useRef<number | null>(null);
  const bannerExitTimerRef = useRef<number | null>(null);
  const finishWaitingRef = useRef<() => void>(() => {});

  useEffect(() => {
    globalAudio.setMusicVolume(musicVolume);
  }, [musicVolume]);

  useEffect(() => {
    globalAudio.setEffectVolume(effectVolume);
  }, [effectVolume]);

  useEffect(() => {
    globalAudio.setOffset(audioOffsetMs / 1000);
  }, [audioOffsetMs]);

  // ====== Result-screen music volume ducking ====================================
  // When the result card is shown, duck the BGM to 50% of the user-set volume.
  // This makes the post-play music feel less intrusive while the player reads
  // their score / badge. When the result card is closed, restore the full volume.
  useEffect(() => {
    if (resultInfo) {
      // Entering result screen — duck to 50%
      globalAudio.setMusicVolume(musicVolume * 0.5);
    } else {
      // Exiting result screen (or initial mount) — restore full volume
      globalAudio.setMusicVolume(musicVolume);
    }
    // Cleanup on unmount: restore volume in case the component is torn down
    // while still in result mode (e.g. user navigates away).
    return () => {
      globalAudio.setMusicVolume(musicVolume);
    };
  }, [resultInfo, musicVolume]);

  // ====== Global UI click sound ==================================================
  // Capture-phase `click` listener on document. Click is deliberately used
  // instead of pointerdown so that drag gestures (card carousel, scroll
  // dragging, window resizing, etc.) never fire a UI plink — the browser
  // only dispatches `click` after a press-release pair with no significant
  // pointer movement. We also use a POSITIVE selector to match ONLY actual
  // interactive elements, so clicking empty background / modal backdrops /
  // HUD dead zones stays silent.
  useEffect(() => {
    // Elements that count as a "UI click" target / ancestor:
    //   - Semantic HTML controls (button, a[href], select, details/summary,
    //     label wrapping an input, etc.)
    //   - ARIA roles that imply clickability
    //   - Explicit opt-in via `data-ui-click="1"` attribute (for cards /
    //     custom widgets whose clickability is not obvious from the tag).
    const INTERACTIVE_SELECTOR = [
      'button',
      'a[href]',
      'summary',
      'select',
      'option',
      'label',
      '[role="button"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="menuitemradio"]',
      '[role="menuitemcheckbox"]',
      '[role="link"]',
      '[role="option"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[data-ui-click]',
    ].join(',');
    // Input subtypes that are "click activated" rather than typed/dragged.
    // Anything not on this list (text / password / range / date / number /
    // file etc.) is skipped so typing and scrubbing don't spam the plink.
    const CLICKY_INPUT_TYPES = new Set([
      'button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'color',
    ]);

    const handler = (e: MouseEvent) => {
      if (typeof e.button === 'number' && e.button !== 0) return;
      const target = e.target as Node | null;
      if (!target || target.nodeType !== 1) return;
      const tEl = target as HTMLElement;

      // Exclude the 3D game viewport entirely. Even if someone drops a
      // <button> inside it in the future, game-area events should never
      // trigger the DOM UI plink (we have note-type sfx for that).
      if (tEl.closest?.('[data-viewport="3d"]')) return;

      // Fast path: is the target itself, or any ancestor, one of the
      // whitelisted interactive selectors? If yes → proceed; otherwise this
      // is background / whitespace → skip.
      const interactive = tEl.closest?.(INTERACTIVE_SELECTOR);
      if (!interactive) return;

      // INPUT handling: only whitelisted click-subtypes produce a plink.
      if (tEl.tagName === 'INPUT') {
        const typeAttr = (tEl as HTMLInputElement).type?.toLowerCase() || '';
        if (!CLICKY_INPUT_TYPES.has(typeAttr)) return;
      }
      // TEXTAREA and non-click SELECT subtypes (e.g. when expanding a
      // dropdown the "click on the dropdown body" case) are already filtered
      // out by INTERACTIVE_SELECTOR — but let's be explicit for textarea.
      if (tEl.tagName === 'TEXTAREA') return;

      try {
        globalAudio.playUiSound();
      } catch { /* swallow */ }
    };
    document.addEventListener('click', handler, { capture: true, passive: true });
    return () => {
      document.removeEventListener('click', handler, { capture: true } as unknown as EventListenerOptions);
    };
  }, []);



  // 标记渲染器已预热（按当前画质种类分别记录，避免 Lite 会话后返回菜单时误加载 three）。
  useEffect(() => {
    if (gameState === 'menu') return;
    const lite = quality.qualityMode === 'lite';
    setRendererWarmed((w) => {
      if (lite) return w.d2 ? w : { ...w, d2: true };
      return w.d3 ? w : { ...w, d3: true };
    });
  }, [gameState, quality.qualityMode]);

  // Calculate current beat from gameTime. Uses the shared inverse so charts
  // with a bpmlist stay accurate (a plain bpm*t/60 would drift after the first
  // tempo change).
  const currentBeat = secondsToBeatMultiBpm(
    gameTime,
    currentChart.metadata.bpm,
    currentChart.metadata.offset || 0,
    currentChart.metadata.bpmlist
  );
  // 编辑器处理器读取「当前播放头」一律走 playheadStore（见下方 effect 与 HUD rAF）：
  // 预览播放时它由 rAF 实时写入，非预览时与 gameTime 同步；读取方无需依赖会每帧变化的
  // currentBeat，从而保持 useCallback 身份稳定（避免 GameCanvas 被无谓重渲染）。

  // 把（低频的）gameTime 变化同步进编辑器时间源：seek / 暂停 / 进出编辑器时让编辑器
  // 显示立即跟上。预览播放期间由 HUD rAF 直接写 store，本 effect 不参与（gameTime 不变）。
  useEffect(() => {
    playheadStore.set({ timeSec: gameTime, beat: currentBeat });
  }, [gameTime, currentBeat]);

  /* ===== 首帧后才启动音频时钟 =====
   * 开局把 play() 挂起为 pending，等画布上报第一帧（GameCanvas/GameCanvas2D 的
   * onFirstFrame）再真正起走 —— 挂载、WebGL/2D 初始化、首帧渲染的耗时全部落在
   * 时钟启动之前，黑屏期间谱面时间不再竞走。等待期间画布以 t=0 渲染场景
   * （AudioManager.resetClock 保证 getCurrentTime 回退值为 0）。
   * 5s 兜底：画布万一异常未上报，也要保证游戏能开局。 */
  const pendingAudioStartRef = useRef<{ startSec: number; leadIn: number } | null>(null);
  const audioStartFallbackRef = useRef<number | null>(null);
  /** 本局画布是否已上报首帧（playSession 变化时复位）。 */
  const firstFrameRef = useRef(false);
  /** 本局故事板是否已完成重型初始化（api.markReady）；无故事板时立即为 true。 */
  const storyboardReadyRef = useRef(true);
  const clearPendingAudioStart = useCallback(() => {
    pendingAudioStartRef.current = null;
    if (audioStartFallbackRef.current) {
      window.clearTimeout(audioStartFallbackRef.current);
      audioStartFallbackRef.current = null;
    }
  }, []);
  const startPendingAudio = useCallback(() => {
    const p = pendingAudioStartRef.current;
    if (!p) return;
    clearPendingAudioStart();
    globalAudio.play(p.startSec, p.leadIn);
  }, [clearPendingAudioStart]);
  /**
   * 音频时钟的启动有两个前置条件：① 画布渲染出首帧；② 故事板重型初始化完成
   * （弱机上故事板初始化会阻塞主线程 ~10s，若不等它，音频时钟会在阻塞期间照走，
   * 解码一结束谱面就从中段开始）。两者满足（或兜底超时）才真正 play()。
   */
  const maybeStartAudio = useCallback(() => {
    if (firstFrameRef.current && storyboardReadyRef.current) startPendingAudio();
  }, [startPendingAudio]);
  const handleFirstFrame = useCallback(() => {
    firstFrameRef.current = true;
    maybeStartAudio();
    if (tutorialHandoffOpenRef.current && tutorialHandoffPreparedRef.current) {
      setTutorialSceneReady(true);
    }
  }, [maybeStartAudio]);
  const handleStoryboardReady = useCallback(() => {
    storyboardReadyRef.current = true;
    maybeStartAudio();
  }, [maybeStartAudio]);

  /**
   * 故事板歌曲目录相对资源解析（§3.7 v3 `api.assets`）。
   * 只接受 http(s)/blob 基址：`idb://`（zip 导入的本地库歌曲）不可 fetch，
   * 那类歌曲打包时也不会收录约定外的额外文件，故以明确原因 reject 让故事板降级。
   */
  const resolveStoryboardAsset = useCallback(async (relPath: string): Promise<string> => {
    // 基址来源有优先级：
    //   ① `songAssetBase` —— 由所选难度的 chartFile反推（在线/自建部署）。
    //   ② **story.js 自身 URL 的目录** —— 这才是"相对路径"的正确锚点：
    //      story.js 在 `http://localhost:61616/beatmaps/From_Phigros/Verrückt/story.js`，
    //      就应当去读**同目录**的 noise-domains.json。chartFile 为空/无斜杠时
    //      ① 会给出空串（实测症状：base="" → 判据直接拒绝），此时靠 ② 兜住。
    //      dev / build / 任意静态托管下都成立，且与部署方的目录结构无关。
    //   ③ blob:（zip 导入）—— story.js 是 blob URL，其"目录"无意义，
    //      这类歌曲应由宿主从 idb 取文件（见 StoryboardHost.assetsHandle）。
    const fromStory = dirOfUrl(storyUrl);
    const base = songAssetBase || fromStory;
    if (!isFetchableAssetBase(base)) {
      throw new Error(
        '[storyboard.assets] 当前歌曲没有可用的目录基址（zip 导入的本地库歌曲需从 idb 读取）',
      );
    }
    return resolveAssetPath(relPath, base);
  }, [songAssetBase, storyUrl]);

  const handleStartGame = useCallback((chartData: ChartData = currentChart, useCustomAudio = hasCustomAudio, songId?: string, scoreKey?: string, diffName?: string, bgMedia?: { image?: string; video?: string }, storyboardUrl?: string, assetBase?: string, assets?: Record<string, string>, origin?: ChartOrigin) => {
    tutorialSongEndHoldRef.current = false;
    tutorialOutroStartedRef.current = false;
    setTutorialOutroOpen(false);
    const tutorialRestart = tutorialRestartRef.current;
    tutorialRestartRef.current = null;
    const startSec = tutorialRestart
      ? beatToSecondsMultiBpm(
          tutorialRestart.startBeat,
          chartData.metadata.bpm,
          chartData.metadata.offset || 0,
          chartData.metadata.bpmlist,
        )
      : 0;
    const leadIn = tutorialRestart ? 0 : Math.max(0, 2 - getFirstNoteTime(chartData));
    setIsVisualSettingsMode(false);
    setVisualAutoDemo(false);
    // 记下来源快照：游玩退出后经头像/FAB 进入编辑器时，据此加载同一首谱面与音频。
    // 重开/试玩等「同一首继续」的调用不带 origin，此时保留既有快照。
    if (origin) chartOriginRef.current = origin;
    // Reset the end-of-song lock BEFORE the fade-out timer starts, so the
    // player can pause during the lead-in of the *next* song if they want.
    songEndedRef.current = false;
    setIsSongEnded(false);
    waitingForAudioRef.current = false;
    setWaitingForAudio(false);
    setShowEndButton(false);
    setClearBanner(null);
    setClearBannerExiting(false);
    if (endButtonTimerRef.current !== null) {
      window.clearTimeout(endButtonTimerRef.current);
      endButtonTimerRef.current = null;
    }
    if (bannerExitTimerRef.current !== null) {
      window.clearTimeout(bannerExitTimerRef.current);
      bannerExitTimerRef.current = null;
    }
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    // 背景媒体（约定命名 bg.jpg / bga.mp4，随歌曲走；重开局未传时清空）。
    setBgMedia(bgMedia);
    // 故事板脚本（约定命名 story.js，§3.7；仅 3D 渲染器；重开局未传时清空）。
    setStoryUrl(storyboardUrl);
    // 歌曲目录绝对基址（故事板 api.assets 解析相对资源用；重开局未传时清空）。
    setSongAssetBase(assetBase ?? '');
    setSongAssets(assets);
    /* 并行预热（与 200ms 淡出重叠进行）：渲染器代码块（首局需下载+解析 three /
     * 2D 渲染器）+ 皮肤资产。预热完成前不启动音频时钟 —— 否则弱机/慢网下画布
     * 尚未挂载、黑屏期间谱面时间已在走，玩家会白丢开头的判定窗口。 */
    const lite = quality.qualityMode === 'lite';
    const rendererReady = (lite ? loadRenderer2D() : loadRenderer3D()).catch((e) => {
      console.error('渲染器加载失败，仍尝试进入游戏', e);
    });
    const skinReady = ensureSkinAssets(lite).catch(() => { /* 皮肤加载失败：回退纯色渲染 */ });
    setTransitionPhase('fade-out');
    transitionTimerRef.current = window.setTimeout(() => {
      void (async () => {
      await Promise.all([rendererReady, skinReady]);
      globalAudio.stop();
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdownVal(null);
      const tutorialRun = tutorialHandoffPreparedRef.current
        || onboardingStepRef.current === 'tutorial';
      globalAudio.setPlaybackRate(tutorialRun ? 1 : modsStore.getSnapshot().speed);
      globalAudio.setOffset(audioOffsetMs / 1000);
      if (!useCustomAudio) {
        globalAudio.setSynthesizedTrack(
          chartData.metadata.bpm,
          chartData.metadata.synthScoreId,
        );
      }

      // Lead-in is a pure wall-clock delay before the song starts; the audio
      // offset is not part of it (AudioManager applies the offset internally).
      // 时钟不在这里启动：挂起为 pending，等「画布首帧 + 故事板预热完成」再 play()
      // （见 maybeStartAudio）。resetClock 让等待期的 getCurrentTime() 回退到 0；
      // 画布据此以 gameTime 渲染——下面把 gameTime 置为预滚动位，于是等待期画面
      // 停在 lead-in 起点、且完全不做判定（不再闪一帧被judge 的 t=0 帧）。
      globalAudio.resetClock();
      firstFrameRef.current = false;
      // 无故事板、或 lite 渲染器（不挂载故事板宿主）→ 没有预热，立即可启动。
      storyboardReadyRef.current = !storyboardUrl || lite;
      pendingAudioStartRef.current = { startSec, leadIn };
      audioStartFallbackRef.current = window.setTimeout(startPendingAudio, 5000);

      setCurrentChart(chartData, { reset: true, labelKey: 'editor.historyLoadChart' });
      setHasCustomAudio(useCustomAudio);
      setStats(
        tutorialRestart
          ? { ...tutorialRestart.stats }
          : {
              score: 0, combo: 0, maxCombo: 0, sPerfectCount: 0, perfectCount: 0, perfectEarly: 0, perfectLate: 0, goodEarly: 0, goodLate: 0,
              goodCount: 0, missCount: 0, totalNotes: countPlayableNotes(chartData), accuracy: 100, rank: calculateRank(0),
            },
      );
      setTutorialScore(tutorialRestart ? tutorialRestart.stats.score : 0);
      resetComboBurst();
      // 丢弃上一局可能尚未 flush 的判定缓冲，避免开局后被追加到新一局的 stats 上。
      judgementQueueRef.current.length = 0;
      setResultInfo(null);
      if (songId && scoreKey && diffName) {
        setCurrentSongInfo({ songId, scoreKey, diffName });
      } else {
        setCurrentSongInfo(null);
      }
      // 预滚动位（lead-in 起点）：等待期画布以它渲染；音频一旦启动 getCurrentTime()
      // 也正好从同一位置开始 —— 两者无缝衔接，不再闪一帧 t=0 的帧。
      setGameTime(tutorialRestart ? startSec - leadIn : -leadIn);
      setPlaySession((s) => s + 1);
      setGameState('playing');
      setTransitionPhase('fade-in');
      transitionTimerRef.current = window.setTimeout(() => {
        setTransitionPhase('idle');
        transitionTimerRef.current = null;
      }, 300);
      })();
    }, 200);
  }, [currentChart, hasCustomAudio, audioOffsetMs, quality.qualityMode, ensureSkinAssets, resetComboBurst, setCurrentChart, startPendingAudio]);

  /* Stable SongSelect callbacks: inline arrows here change identity on every
     App render (notably the songSelectState sync after a card expands), which
     invalidates SongSelect's useCallback chain and every memoized SongCard. */
  const handleSongSelectClearResult = useCallback(() => setResultInfo(null), []);
  const handleSongSelectRetryCustom = useCallback(() => {
    handleStartGame(currentChart, hasCustomAudio);
  }, [handleStartGame, currentChart, hasCustomAudio]);
  const handleSongSelectOpenSettings = useCallback(() => setShowSettings(true), []);
  const handleSongSelectSwitchLite = useCallback(() => {
    window.location.href = 'lite/index.html';
  }, []);

  /**
   * Start play-test mode from the editor.
   * @param fromCurrentBeat - if true, start at the current editor playhead position;
   *                         if false, start from the beginning (beat 0).
   * @param restartFromRecorded - if true, ignore `fromCurrentBeat` and restart from
   *                         the position where the CURRENT play-test began (recorded
   *                         in playTestStart*Ref). Used by the pause→retry button so
   *                         retrying a "play from current position" test returns to
   *                         that recorded point rather than the song's very beginning.
   */
  const handleStartPlayTest = useCallback((fromCurrentBeat: boolean, restartFromRecorded = false) => {
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    // Reset the end-of-song lock so the pause button isn't stuck disabled
    // from a previous play-test that ended.
    songEndedRef.current = false;
    setIsSongEnded(false);
    setCountdownVal(null);
    setEditorPreviewPlaying(false);
    // Apply Mods playback speed for playtest without overwriting editorPlaybackRate.
    const testSpeed = modsStore.getSnapshot().speed;
    globalAudio.setPlaybackRate(testSpeed);

    // Resolve the start position. On a recorded restart this is the point where
    // the current play-test started; otherwise it's the live editor playhead (or 0).
    // 编辑器播放头时间源（预览播放期间由 HUD rAF 实时写入；非预览时与 gameTime 同步）。
    // 用它而非 gameTime：预览播放时 gameTime 不再每帧更新。
    const editorTime = playheadStore.getSnapshot();
    const startBeat = restartFromRecorded
      ? playTestStartBeatRef.current
      : (fromCurrentBeat ? editorTime.beat : 0);
    const startSec = restartFromRecorded
      ? playTestStartSecRef.current
      : (fromCurrentBeat ? editorTime.timeSec : 0);
    playTestStartBeatRef.current = startBeat;
    playTestStartSecRef.current = startSec;
    playTestFromCurrentRef.current = restartFromRecorded ? playTestFromCurrentRef.current : fromCurrentBeat;

    setTransitionPhase('fade-out');
    transitionTimerRef.current = window.setTimeout(() => {
      globalAudio.stop();
      globalAudio.setOffset(audioOffsetMs / 1000);
      if (!hasCustomAudio) {
        globalAudio.setSynthesizedTrack(
          currentChart.metadata.bpm,
          currentChart.metadata.synthScoreId,
        );
      }

      const startTimeSec = startSec;

      setStats({
        score: 0, combo: 0, maxCombo: 0, sPerfectCount: 0, perfectCount: 0, perfectEarly: 0, perfectLate: 0, goodEarly: 0, goodLate: 0,
        goodCount: 0, missCount: 0, totalNotes: countPlayableNotes(currentChart), accuracy: 100, rank: calculateRank(0),
      });
      resetComboBurst();
      // 同上：重开试玩时丢弃残留缓冲。
      judgementQueueRef.current.length = 0;
      setGameTime(startTimeSec);
      setPlaySession((s) => s + 1);
      setIsPlayTestMode(true);
      setGameState('playing');

      // 重头试玩：给首音之前的 lead-in；从当前位置 / 记录起点重试：无 lead-in。
      const noLeadIn = restartFromRecorded ? playTestFromCurrentRef.current : fromCurrentBeat;
      const leadIn = noLeadIn ? 0 : Math.max(0, 2 - getFirstNoteTime(currentChart));
      globalAudio.play(startTimeSec, leadIn);

      setTransitionPhase('fade-in');
      transitionTimerRef.current = window.setTimeout(() => {
        setTransitionPhase('idle');
        transitionTimerRef.current = null;
      }, 300);
    }, 200);
  }, [currentChart, hasCustomAudio, audioOffsetMs, resetComboBurst]);

  /**
   * Exit play-test mode and return to the editor.
   */
  const handleExitPlayTest = useCallback(() => {
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownVal(null);
    setTransitionPhase('fade-out');
    transitionTimerRef.current = window.setTimeout(() => {
      globalAudio.stop();
      globalAudio.setPlaybackRate(editorPlaybackRateRef.current);
      setIsPlayTestMode(false);
      setGameState('editor');
      // Clear the end-of-song lock (set when the play-test finished) so the
      // pause button is re-enabled for the next play-test.
      songEndedRef.current = false;
      setIsSongEnded(false);
      setEditorPreviewPlaying(false);
      setTransitionPhase('fade-in');
      transitionTimerRef.current = window.setTimeout(() => {
        setTransitionPhase('idle');
        transitionTimerRef.current = null;
      }, 300);
    }, 200);
  }, []);

  const handleStartVisualSettings = useCallback((deferAudio = false) => {
    setCalibrationReady(false);
    songEndedRef.current = false;
    setIsSongEnded(false);
    waitingForAudioRef.current = false;
    setWaitingForAudio(false);
    setShowEndButton(false);
    setClearBanner(null);
    setClearBannerExiting(false);
    if (endButtonTimerRef.current !== null) {
      window.clearTimeout(endButtonTimerRef.current);
      endButtonTimerRef.current = null;
    }
    if (bannerExitTimerRef.current !== null) {
      window.clearTimeout(bannerExitTimerRef.current);
      bannerExitTimerRef.current = null;
    }
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownVal(null);
    setIsPlayTestMode(false);
    setVisualAutoDemo(false);
    setWizardStep('idle');
    setWizardDts([]);
    wizardSavedRef.current = null;
    step2SavedRef.current = null;
    setIsVisualSettingsMode(true);
    setBgMedia(undefined);
    setStoryUrl(undefined);
    setSongAssetBase('');
    setSongAssets(undefined);

    const lite = quality.qualityMode === 'lite';
    const rendererReady = (lite ? loadRenderer2D() : loadRenderer3D()).catch((e) => {
      console.error('渲染器加载失败，仍尝试进入可视化设置', e);
    });
    const skinReady = ensureSkinAssets(lite).catch(() => {});
    const visualChart = createVisualSettingsChart();

    void (async () => {
      await Promise.all([rendererReady, skinReady]);
      globalAudio.stop();
      globalAudio.setPlaybackRate(1);
      globalAudio.setOffset(audioOffsetMs / 1000);
      globalAudio.setSynthesizedTrack(visualChart.metadata.bpm);
      globalAudio.resetClock();
      firstFrameRef.current = false;
      storyboardReadyRef.current = true;
      if (!deferAudio) {
        pendingAudioStartRef.current = { startSec: 0, leadIn: 0 };
        audioStartFallbackRef.current = window.setTimeout(startPendingAudio, 5000);
      }

      setCurrentChart(visualChart, { reset: true, labelKey: 'editor.historyLoadChart' });
      setHasCustomAudio(false);
      setStats({
        score: 0, combo: 0, maxCombo: 0, sPerfectCount: 0, perfectCount: 0,
        perfectEarly: 0, perfectLate: 0, goodEarly: 0, goodLate: 0,
        goodCount: 0, missCount: 0, totalNotes: countPlayableNotes(visualChart), accuracy: 100, rank: calculateRank(0),
      });
      resetComboBurst();
      judgementQueueRef.current.length = 0;
      setResultInfo(null);
      setCurrentSongInfo(null);
      setGameTime(0);
      setPlaySession((s) => s + 1);
      setGameState('playing');
      setTransitionPhase('idle');
      setCalibrationReady(true);
    })();
  }, [audioOffsetMs, quality.qualityMode, ensureSkinAssets, resetComboBurst, setCurrentChart, startPendingAudio]);

  const handleExitVisualSettings = useCallback(() => {
    clearPendingAudioStart();
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownVal(null);
    if (wizardSavedRef.current) {
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      setEffectVolume(wizardSavedRef.current.effectVolume);
      wizardSavedRef.current = null;
    }
    step2SavedRef.current = null;
    setWizardStep('idle');
    setWizardDts([]);
    globalAudio.stop();
    songEndedRef.current = false;
    setIsSongEnded(false);
    setIsVisualSettingsMode(false);
    setVisualAutoDemo(false);
    setGameState('menu');
    if (onboardingStepRef.current === 'calibrating') {
      markOnboardingCompleted();
      onboardingShouldEnterTutorialRef.current = false;
      setOnboardingStep('idle');
    } else {
      setShowSettings(true);
    }
  }, [clearPendingAudioStart, setEffectVolume]);

  const resetTutorialProgress = useCallback(() => {
    tutorialSectionIndexRef.current = 0;
    setTutorialSectionIndex(0);
    const zeroHits: TutorialJudgementStats = { tap: 0, touch: 0, slide: 0 };
    tutorialHitsRef.current = zeroHits;
    setTutorialHits(zeroHits);
    setTutorialScore(0);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    tutorialCheckpointRef.current = null;
    tutorialContinuedSectionsRef.current.clear();
    tutorialRestartRef.current = null;
    tutorialSongEndHoldRef.current = false;
    tutorialOutroStartedRef.current = false;
    setTutorialOutroOpen(false);
  }, []);

  const beginTutorialGameplay = useCallback(() => {
    resetTutorialProgress();
    setResultInfo(null);
    setOnboardingStep('tutorial');
    handleStartGame(createTutorialChart(), false);
  }, [resetTutorialProgress, handleStartGame]);

  const handleTutorialHandoffPrepare = useCallback(() => {
    tutorialHandoffPreparedRef.current = true;
    beginTutorialGameplay();
  }, [beginTutorialGameplay]);

  const handleTutorialHandoffComplete = useCallback(() => {
    tutorialHandoffPreparedRef.current = false;
    setTutorialSceneReady(false);
    setTutorialHandoffOpen(false);
  }, []);

  const handleStartWizard = useCallback(() => {
    wizardSavedRef.current = {
      answerSound: isAnswerSoundEnabled(),
      effectVolume,
      autoDemo: visualAutoDemo,
      audioOffsetMs,
      judgeOffsetMs: getJudgeOffsetMs(),
    };
    setAnswerSoundEnabled(true);
    setEffectVolume(1.0);
    setVisualAutoDemo(true);
    setWizardDts([]);
    setWizardStep('audio');
  }, [effectVolume, visualAutoDemo, audioOffsetMs, setEffectVolume]);

  const handleWizardNext = useCallback(() => {
    if (wizardStepRef.current === 'audio') {
      if (Math.abs(audioOffsetMs) <= 100 && wizardSavedRef.current) {
        setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      }
      setWizardDts([]);
      setWizardStep('speed');
      return;
    }
    if (wizardStepRef.current !== 'speed') return;
    step2SavedRef.current = {
      audioOffsetMs,
      judgeOffsetMs: getJudgeOffsetMs(),
    };
    setVisualAutoDemo(false);
    setWizardDts([]);
    setWizardStep('hit');
    const tapChart = createVisualSettingsChart(300, 'tapOnly');
    setCurrentChart(tapChart, { reset: true, labelKey: 'editor.historyLoadChart' });
  }, [audioOffsetMs, setCurrentChart]);

  const handleWizardResetStep2 = useCallback(() => {
    if (step2SavedRef.current) {
      setAudioOffsetMs(step2SavedRef.current.audioOffsetMs);
      setJudgeOffsetMs(step2SavedRef.current.judgeOffsetMs);
    }
    setWizardDts([]);
  }, [setAudioOffsetMs]);

  const handleWizardFinish = useCallback(() => {
    if (wizardSavedRef.current) {
      setEffectVolume(wizardSavedRef.current.effectVolume);
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      wizardSavedRef.current = null;
    }
    step2SavedRef.current = null;
    const mixedChart = createVisualSettingsChart(300, 'mixed');
    setCurrentChart(mixedChart, { reset: true, labelKey: 'editor.historyLoadChart' });
    setVisualAutoDemo(false);
    setWizardStep('idle');
    setWizardDts([]);
    if (onboardingStepRef.current === 'calibrating') {
      const goTutorial = onboardingShouldEnterTutorialRef.current;
      onboardingShouldEnterTutorialRef.current = false;
      clearPendingAudioStart();
      globalAudio.stop();
      setIsVisualSettingsMode(false);
      if (goTutorial) {
        tutorialHandoffPreparedRef.current = false;
        setTutorialSceneReady(false);
        setTutorialHandoffOpen(true);
      } else {
        setGameState('menu');
        markOnboardingCompleted();
        setOnboardingStep('idle');
      }
    }
  }, [setEffectVolume, setCurrentChart, clearPendingAudioStart]);

  const handleWizardCancel = useCallback(() => {
    if (wizardSavedRef.current) {
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      setEffectVolume(wizardSavedRef.current.effectVolume);
      setVisualAutoDemo(wizardSavedRef.current.autoDemo);
      setAudioOffsetMs(wizardSavedRef.current.audioOffsetMs);
      setJudgeOffsetMs(wizardSavedRef.current.judgeOffsetMs);
      wizardSavedRef.current = null;
    }
    step2SavedRef.current = null;
    if (wizardStepRef.current === 'hit' || wizardStepRef.current === 'speed') {
      const mixedChart = createVisualSettingsChart(300, 'mixed');
      setCurrentChart(mixedChart, { reset: true, labelKey: 'editor.historyLoadChart' });
    }
    setWizardStep('idle');
    setWizardDts([]);
  }, [setEffectVolume, setAudioOffsetMs, setCurrentChart]);

  const handleWizardApplyAudio = useCallback((avgDt: number) => {
    const next = Math.max(-600, Math.min(400, Math.round(audioOffsetMs - avgDt)));
    setAudioOffsetMs(next);
    setWizardDts([]);
  }, [audioOffsetMs, setAudioOffsetMs]);

  const handleWizardApplyJudge = useCallback((avgDt: number) => {
    setJudgeOffsetMs(getJudgeOffsetMs() + Math.round(avgDt));
    setWizardDts([]);
  }, []);

  const handleValidHitDelta = useCallback((dtMs: number) => {
    if (!isVisualSettingsModeRef.current || wizardStepRef.current !== 'hit') return;
    setWizardDts((prev) => [...prev.slice(-3), dtMs]);
  }, []);

  const handleWizardClearDts = useCallback(() => {
    setWizardDts([]);
  }, []);

  const handleOnboardingStartFullGuide = useCallback(() => {
    onboardingShouldEnterTutorialRef.current = true;
    setCalibrationReady(false);
    setTutorialHandoffOpen(false);
    setTutorialSceneReady(false);
    setOnboardingStep('intro');
  }, []);

  const handleOnboardingPreloadCalibration = useCallback(() => {
    setCalibrationReady(false);
    handleStartVisualSettings(true);
    handleStartWizard();
  }, [handleStartVisualSettings, handleStartWizard]);

  const handleOnboardingIntroComplete = useCallback(() => {
    setOnboardingStep('calibrating');
    pendingAudioStartRef.current = { startSec: 0, leadIn: 0 };
    audioStartFallbackRef.current = window.setTimeout(startPendingAudio, 5000);
    maybeStartAudio();
  }, [maybeStartAudio, startPendingAudio]);

  const handleOnboardingSkip = useCallback(() => {
    markOnboardingCompleted();
    onboardingShouldEnterTutorialRef.current = false;
    setOnboardingStep('idle');
  }, []);

  const handleReplayOnboardingFromSettings = useCallback(() => {
    resetOnboardingStatus();
    onboardingShouldEnterTutorialRef.current = false;
    setShowSettings(false);
    setGameState('menu');
    setOnboardingStep('welcome');
  }, []);

  const handleReturnToMenu = useCallback(() => {
    // 离开编辑器时留一份内存快照：同来源再次进入可直接恢复旧行为。
    if (editorActiveRef.current && currentChartRef.current) {
      const chartJson = exportChartJson(currentChartRef.current);
      editorResumeRef.current = {
        origin: chartOriginRef.current ?? { source: 'local', selectedDiffIndex: -1 },
        chart: currentChartRef.current,
        baselineJson: editorBaselineJsonRef.current ?? chartJson,
        lastDraftJson: editorLastDraftJsonRef.current ?? chartJson,
        dirty: editorDirtyRef.current,
        audioRef: currentAudioRefRef.current,
        customAudioFile: customAudioFileRef.current,
        hasCustomAudio: hasCustomAudioRef.current,
        bg: bgMediaRef.current,
        story: storyUrlRef.current,
        media: { ...editorMediaRef.current },
        target: editorTargetRef.current,
      };
    }
    editorActiveRef.current = false;
    if (onboardingStepRef.current === 'tutorial') {
      markOnboardingCompleted();
      tutorialSongEndHoldRef.current = false;
      tutorialOutroStartedRef.current = false;
      setTutorialOutroOpen(false);
      setOnboardingStep('idle');
    }
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownVal(null);
    setEditorPreviewPlaying(false);
    // Reset editor playback speed so it never leaks into gameplay.
    setEditorPlaybackRate(1);
    globalAudio.setPlaybackRate(1);
    setTransitionPhase('fade-out');
    transitionTimerRef.current = window.setTimeout(() => {
      globalAudio.stop();
      clearPendingAudioStart();
      setGameState('menu');
      setTransitionPhase('fade-in');
      transitionTimerRef.current = window.setTimeout(() => {
        setTransitionPhase('idle');
        transitionTimerRef.current = null;
      }, 300);
    }, 200);
  }, [clearPendingAudioStart]);

  const {
    handleLaunchChartEditor,
    handleOpenVisualEditor,
    handleAttachEditorMedia,
    handleExportEditorZip,
    handleExportEditorJson,
    handleDetachEditorMedia,
    handleSaveChartToLocal,
    handleEditorImportFile,
    handleAutoDetectBpm,
    detectingBpm,
    handleGenerateBrainwave,
    generatingBrainwave,
    brainwaveProgress,
    requestExitEditor,
  } = useEditorProject({
    t,
    gameState,
    setGameState,
    currentChart,
    currentChartRef,
    setCurrentChart,
    editorTarget,
    editorTargetRef,
    setEditorTarget,
    setEditorLayerId,
    setHasCustomAudio,
    setBgMedia,
    bgMediaRef,
    setStoryUrl,
    storyUrlRef,
    loadChartAbortRef,
    chartOriginRef,
    editorMediaRef,
    currentAudioRefRef,
    customAudioFileRef,
    editorBaselineJsonRef,
    editorLastDraftJsonRef,
    editorDirtyRef,
    editorActiveRef,
    editorResumeRef,
    autosavingRef,
    askEditorDialog,
    showAppToast,
    setAppToast,
    markChartPersisted,
    handleReturnToMenu,
  });

  const {
    handleSongEnd,
    finishWaitingSong,
    handleJudgementStable,
    pauseGame,
    handleTogglePause,
  } = useGameplaySession({
    gameState,
    gameStateRef,
    setGameState,
    gameTime,
    setGameTime,
    isPlayTestMode,
    setIsPlayTestMode,
    isVisualSettingsMode,
    currentSongInfo,
    autoPlay,
    currentChart,
    hasCustomAudioRef,
    statsRef,
    storyboardHostRef,
    timingBarRef,
    judgeSinkRef,
    judgementQueueRef,
    judgementFlushScheduledRef,
    songEndedRef,
    setIsSongEnded,
    waitingForAudioRef,
    setWaitingForAudio,
    setClearBanner,
    setClearBannerExiting,
    setShowEndButton,
    endButtonTimerRef,
    bannerExitTimerRef,
    finishWaitingRef,
    setResultInfo,
    setTransitionPhase,
    transitionTimerRef,
    countdownVal,
    setCountdownVal,
    countdownTimerRef,
    progressRef,
    chartDurationRef,
    triggerComboBurst,
    writeHudFromStats,
    clearPendingAudioStart,
    onValidHitDelta: handleValidHitDelta,
    songEndHoldRef: tutorialSongEndHoldRef,
    modsDisabled: onboardingStep === 'tutorial' || tutorialHandoffPreparedRef.current,
  });

  const handleSongEndWithTutorial = useCallback(() => {
    if (onboardingStepRef.current === 'tutorial' && !tutorialOutroStartedRef.current) {
      tutorialOutroStartedRef.current = true;
      tutorialSongEndHoldRef.current = true;
      setTutorialOutroOpen(true);
    }
    handleSongEnd();
  }, [handleSongEnd]);

  const handleTutorialOutroDone = useCallback(() => {
    tutorialSongEndHoldRef.current = false;
    setTutorialOutroOpen(false);
    markOnboardingCompleted();
    setOnboardingStep('idle');
    finishWaitingSong();
  }, [finishWaitingSong]);

  const handleJudgementWithTutorial = useCallback((fb: JudgementFeedback) => {
    if (onboardingStepRef.current === 'tutorial' && !fb.noScore && fb.type !== 'Miss') {
      const key = fb.noteType;
      if (key === 'tap' || key === 'touch' || key === 'slide') {
        setTutorialHits((prev) => {
          const next = { ...prev, [key]: prev[key] + 1 };
          tutorialHitsRef.current = next;
          return next;
        });
      }
    }
    handleJudgementStable(fb);
  }, [handleJudgementStable]);

  useEffect(() => {
    if (onboardingStep !== 'tutorial') return;

    const update = () => {
      if (gameStateRef.current !== 'playing' || tutorialRetryOpenRef.current) return;
      if (currentChartRef.current.metadata.title !== TUTORIAL_DEFINITION.song.title) return;
      const beat = playheadStore.getSnapshot().beat;
      let index = TUTORIAL_SECTIONS.findIndex(
        (section) => beat >= section.startBeat && beat < section.endBeat,
      );
      if (index < 0) index = TUTORIAL_SECTIONS.length - 1;

      if (index !== tutorialSectionIndexRef.current) {
        const next = TUTORIAL_SECTIONS[index];
        tutorialSectionIndexRef.current = index;
        setTutorialSectionIndex(index);
        if (next.checkpoint) {
          const checkpointHits = { ...tutorialHitsRef.current };
          if (next.task?.kind === 'hit') checkpointHits[next.task.noteType] = 0;
          tutorialCheckpointRef.current = {
            sectionId: next.id,
            stats: { ...statsRef.current },
            hits: checkpointHits,
          };
          if (next.task?.kind === 'hit') {
            tutorialHitsRef.current = checkpointHits;
            setTutorialHits(checkpointHits);
          }
        }
      }

      const section = TUTORIAL_SECTIONS[tutorialSectionIndexRef.current];
      if (
        section.task?.kind === 'hit'
        && beat >= section.endBeat - 0.2
        && beat < section.endBeat + 0.8
        && !tutorialContinuedSectionsRef.current.has(section.id)
      ) {
        const hits = tutorialHitsRef.current[section.task.noteType];
        if (hits < section.task.target) {
          tutorialRetryOpenRef.current = true;
          setTutorialRetryOpen(true);
          pauseGame();
        }
      }
    };

    const unsubscribe = playheadStore.subscribe(update);
    update();
    return unsubscribe;
  }, [onboardingStep, pauseGame]);

  const handleTutorialRetry = useCallback(() => {
    const checkpoint = tutorialCheckpointRef.current;
    if (!checkpoint) return;
    const index = TUTORIAL_SECTIONS.findIndex((section) => section.id === checkpoint.sectionId);
    if (index < 0) return;
    tutorialRestartRef.current = {
      startBeat: TUTORIAL_SECTIONS[index].startBeat,
      stats: checkpoint.stats,
    };
    tutorialHitsRef.current = { ...checkpoint.hits };
    setTutorialHits({ ...checkpoint.hits });
    tutorialSectionIndexRef.current = index;
    setTutorialSectionIndex(index);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    setOnboardingStep('tutorial');
    handleStartGame(createTutorialChart(), false);
  }, [handleStartGame]);

  const handleTutorialContinue = useCallback(() => {
    const section = TUTORIAL_SECTIONS[tutorialSectionIndexRef.current];
    if (section) tutorialContinuedSectionsRef.current.add(section.id);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    handleTogglePause();
  }, [handleTogglePause]);

  // 账号：具备平台账号能力的构建，每次启动（且用户未手动登出）尝试拉取平台身份
  // 刷新头像与昵称。公开版 getIdentity() 恒返回 null，天然走本地账号分支；失败静默回落。
  useEffect(() => {
    if (!ready || !hasPlatformIdentity()) return;
    if (accountStore.getSnapshot().optOut) return;
    let cancelled = false;
    platform
      ?.getIdentity()
      .then((identity) => {
        if (cancelled || !identity) return;
        accountStore.linkPlatform({
          id: identity.id,
          nickname: identity.nickname,
          avatar: identity.avatar ?? null,
        });
      })
      .catch((e) => console.error('failed to load platform identity', e));
    return () => {
      cancelled = true;
    };
  }, [ready, platform]);

  // 启动时从平台拉回跨设备进度（支持云存储的构建走云端；否则本地，无网络）。
  // 合并策略只升不降，不影响本地已有更好成绩。失败静默。
  useEffect(() => {
    getPlatform()
      .then((plat) => plat.loadProgress<HighScoreMap>('highscores'))
      .then((cloud) => {
        if (cloud) mergeCloudHighScores(cloud);
      })
      .catch(() => {});
  }, []);

  // 网页失焦 / 切到后台时自动暂停游戏。受「设置-游戏」里的「失焦后暂停」开关控制：
  // 勾选（默认）时失焦自动暂停；取消勾选后失焦不再触发暂停，游玩继续。仅当游戏进行中
  // （gameState==='playing'）生效：暂停浮层已显示、在菜单、编辑器或曲终阶段都不会触发。
  // 开关值在事件触发时实时读取（模块级 store），取消/勾选即时生效，无需 App 重渲染。
  // pauseGame 本身幂等，visibilitychange 与 blur 同时触发时第二次调用直接返回。
  // 注意这里刻意**只暂停不恢复**——回到前台需玩家手动点"继续"（与常规游戏手感一致）。
  useEffect(() => {
    const onVisibility = () => { if (document.hidden && isFocusPauseEnabled() && !isVisualSettingsModeRef.current) pauseGame(); };
    const onBlur = () => { if (isFocusPauseEnabled() && !isVisualSettingsModeRef.current) pauseGame(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [pauseGame]);

  const {
    handleEditorTogglePlay,
    handleSeekBeat,
    handleEditorStepBeat,
    handleEditorWheel,
    handlePlaceEditorNote,
    handleMoveEditorNote,
    handleSelectEditorNote,
    handleToggleMultiSelect,
    handleSetEditorTool,
    handleSelectNotes,
    handleMarqueeSelect,
    handleMoveEditorNotes,
    handleApplyQuickCreateDelta,
    handlePlaceEditorNoteFromViewport,
  } = useEditorActions({
    gameState,
    currentChart,
    currentChartRef,
    setCurrentChart,
    gameTime,
    setGameTime,
    audioOffsetMs,
    hasCustomAudio,
    editorPreviewPlaying,
    setEditorPreviewPlaying,
    snapSubdivision,
    editorTool,
    setEditorTool,
    editorToolRef,
    setIsMultiSelect,
    effectiveMultiSelect,
    selectedNoteId,
    placeTargetLayerId,
    editorDslRef,
  });

  // 编辑器放置工具快捷键：q=tap, w=touch, e=slide, r=select(移动)
  useEffect(() => {
    if (gameState !== 'editor') return;
    let lastRTime = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;

      // Ctrl 临时多选：按住 Control 时进入多选，松开恢复。
      // 无条件 set 以规避 effect 闭包中 ctrlHeld 的过期值（React 对相同值会跳过重渲染）。
      if (e.key === 'Control') {
        setCtrlHeld(true);
        return;
      }

      // 撤销 / 重做：只作用于谱面修改历史（输入框内保留浏览器原生文本撤销）。
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) chartHistoryStore.redo();
          else chartHistoryStore.undo();
          return;
        }
        if (k === 'y') {
          e.preventDefault();
          chartHistoryStore.redo();
          return;
        }
      }

      let next: EditorTool | null = null;
      switch (e.key.toLowerCase()) {
        case 'q': next = 'place-tap'; break;
        case 'w': next = 'place-touch'; break;
        case 'e': next = 'place-slide'; break;
        case 'r': {
          // 双击 R 切换多选 / 单选模式。单击 R 仍切到 select 工具。
          const now = performance.now();
          if (now - lastRTime < 300) {
            // 双击：切换多选模式。
            lastRTime = 0;
            setIsMultiSelect((v) => !v);
            setEditorTool('select');
            e.preventDefault();
            return;
          }
          lastRTime = now;
          // 单击 R 从放置工具切回 select → 退出多选（双击 R 才保留多选）。
          if (editorToolRef.current !== 'select') setIsMultiSelect(false);
          next = 'select';
          break;
        }
        default: return;
      }
      e.preventDefault();
      setEditorTool(next);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        setCtrlHeld(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gameState]);

  // 不满足批量编辑条件时，框选方式重置为“正常”（默认）。
  // 批量编辑条件：多选模式下选中 ≥1；或非多选模式下选中 ≥2（回到单选不清除已选）。
  useEffect(() => {
    const batchActive = effectiveMultiSelect
      ? selectedNoteIds.length >= 1
      : selectedNoteIds.length >= 2;
    if (!batchActive) setMarqueeMode('normal');
  }, [effectiveMultiSelect, selectedNoteIds]);

  const answerSoundRef = useRef(new AnswerSoundScheduler());
  const useAnswerSoundFlag = useAnswerSound();

  useEffect(() => {
    const curAudioTime = globalAudio.isRunning()
      ? globalAudio.toAudioTime(globalAudio.getCurrentTime())
      : undefined;
    answerSoundRef.current.setChart(currentChart, curAudioTime);
  }, [currentChart, playSession]);

  useEffect(() => {
    if (gameState === 'playing' || (gameState === 'editor' && editorPreviewPlaying)) {
      if (useAnswerSoundFlag) {
        const initAudioTime = globalAudio.toAudioTime(globalAudio.getCurrentTime());
        answerSoundRef.current.seek(initAudioTime, globalAudio.getSeekSerial());
      }
      // Throttle HUD updates to ~20fps. The 3D canvas (GameCanvas) reads audio
      // time DIRECTLY from globalAudio in its own rAF, so it is completely
      // independent of this throttle.
      // Progress bar is the only thing polled here at ~60fps. Combo / score /
      // ACC/RANK are judgement-driven: handleJudgementStable writes one HUD
      // update after applying each queued batch, so there is no second polling
      // delay and no per-frame text formatting while nothing changes.
      // No React state is involved, so App does not reconcile during play.
      // Time-based throttling replaces the old frame%3 counter. On a 144Hz
      // display the rAF fires ~144x/sec, so a frame-count throttle silently
      // became ~48fps of updates — the main mobile CPU hog.
      //   progress bar   → ~60fps (imperative DOM write, no React re-render)
      //   combo/score/ACC/RANK → on judgement flush (one write per batch)
      // During pure gameplay we never call setGameTime/setStats, so App never
      // reconciles while playing. Editor preview still needs reactive time for
      // its timeline. The rAF is additionally gated by the user's frame cap.
      let lastHud = 0;
      // 兼容模式校准：每 5000ms 检测一次谱面墙钟与音频真实位置的偏差。
      // 节流到 5s 保持音频完整性——只有持续落后才重建 buffer，避免频繁 seek 噪声。
      let lastCompatCheck = 0;

      const tick = () => {
        if (isAnswerSoundEnabled() && globalAudio.isRunning()) {
          const audioTime = globalAudio.toAudioTime(globalAudio.getCurrentTime());
          answerSoundRef.current.update(
            audioTime,
            (noteType) => globalAudio.playHitSound(noteType),
            {
              playbackRate: globalAudio.getPlaybackRate(),
              seekSerial: globalAudio.getSeekSerial(),
            },
          );
        }
        const nowMs = performance.now();
        // 帧率上限（设置-图形）：超出的帧直接跳过，但 rAF 链继续。
        if (!hudGateRef.current(nowMs, quality.maxFps)) {
          gameTimerRef.current = requestAnimationFrame(tick);
          return;
        }
        const doHud = nowMs - lastHud >= PROGRESS_REFRESH_MS;
        if (doHud) lastHud = nowMs;

        // 兼容模式校准（仅 playing 且开启时）：音频时钟停滞时，把音频 buffer
        // 跳到谱面当前点（音频跟随谱面，谱面绝不跳）。
        if (compatMode && gameState === 'playing' && nowMs - lastCompatCheck >= 5000) {
          lastCompatCheck = nowMs;
          const chartTime = globalAudio.getCurrentTime();
          const audioActual = globalAudio.getRawAudioTime();
          // 阈值 150ms：仅在音频明显落后时校准，微差（正常 jitter）不动作。
          if (audioActual < chartTime - 0.15) {
            globalAudio.nudgeAudio(chartTime);
          }
        }

        const inEditorPreview = gameState === 'editor';

        if (doHud) {
          const t = globalAudio.getCurrentTime();
          if (inEditorPreview || onboardingStepRef.current === 'tutorial') {
            // 编辑器预览与新手教程：时间经 store 下发，只有订阅它的微型组件重渲染 ——
            // 不再 setGameTime，从而消除「整个 App 每 30fps 全树重渲染」。
            const md = currentChartRef.current.metadata;
            playheadStore.set({
              timeSec: t,
              beat: secondsToBeatMultiBpm(t, md.bpm, md.offset || 0, md.bpmlist),
            });
          }
          setProgressScale(progressRef.current, t / (chartDurationRef.current || 1));
        }
        /* combo/分数/ACC 只在判定 flush 时写入；这里只处理开局/重置的首帧补写。
         * 进度条仍需按 60Hz 独立推进。 */
        if (hudDirtyRef.current) writeHudFromStats();

        gameTimerRef.current = requestAnimationFrame(tick);
      };
      gameTimerRef.current = requestAnimationFrame(tick);
    } else {
      if (gameTimerRef.current) cancelAnimationFrame(gameTimerRef.current);
    }
    return () => {
      if (gameTimerRef.current) cancelAnimationFrame(gameTimerRef.current);
    };
  }, [gameState, editorPreviewPlaying, quality, compatMode, useAnswerSoundFlag, writeHudFromStats]);



  const chartDuration = useMemo(() => getChartDuration(currentChart), [currentChart]);
  chartDurationRef.current = chartDuration;
  const stageChart = useMemo(
    () => applyFlipModToChart(editorChart, effectiveMods.flip),
    [editorChart, effectiveMods.flip],
  );

  useEffect(() => {
    const inRun = gameState === 'playing' || gameState === 'paused';
    setActiveJudgeMode(inRun ? effectiveMods.judge : 'standard');
    if (gameState === 'editor') {
      globalAudio.setPlaybackRate(editorPlaybackRateRef.current);
    }
  }, [gameState, effectiveMods.judge]);

  // Paint the ambient background for the current chart. It is a STATIC radial
  // gradient (set once per chart, never touched per frame), so it costs nothing
  // during play. Because the element has no `style` prop, React never resets this
  // imperative write on re-renders.
  useEffect(() => {
    const bg = currentChart.metadata.bgScheme;
    if (ambientBgRef.current) {
      ambientBgRef.current.style.background =
        `radial-gradient(circle at 50% 50%, ${bg.gradientEnd} 21.6%, ${bg.gradientStart} 90%)`;
    }
  }, [currentChart]);

  // Quality routing (see QualityMode in types/game.ts):
  //  - 'lite': the editor AND gameplay both use the 2D canvas renderer
  //    (GameCanvas2D) — three.js is never loaded.
  //  - otherwise: the Three.js scene (GameCanvas) is used for both.
  //  - 画面特效不再按 named 档位(low/standard/high/ultra)分派，统一由 qualityStore
  //    的 custom* 标志驱动（预设已在 qualityStore 内回填这些标志），故 3D 渲染
  //    直接消费 custom*，无需再把档位名映射成各项开关。
  const isLiteRenderer = quality.qualityMode === 'lite';
  // Lazy mount: the renderer is only pulled in when entering the editor or a chart
  // — never on a cold start at the menu. Once it has been warmed (played/edited at
  // least once) it stays mounted so the menu's blurred backdrop still shows the
  // scene behind. 'lite' never loads three (uses GameCanvas2D instead).
  const show3D = !isLiteRenderer && (gameState !== 'menu' || rendererWarmed.d3);
  const show2D = isLiteRenderer && (gameState !== 'menu' || rendererWarmed.d2);
  // Whether the perspective viewport is the active surface. In the menu the
  // warmed 3D canvas stays mounted only as a static backdrop for the full-screen
  // blur; freeze its rAF loop so backdrop-filter is not sampling a live canvas.
  // In the editor the top-down 2D canvas takes over when viewMode === '2d' and
  // 3D preview is off.
  const viewportActive = gameState !== 'menu' &&
    !(gameState === 'editor' && editorViewMode === '2d' && !editorPreview3D);

  const activeTutorialSection = TUTORIAL_SECTIONS[tutorialSectionIndex];
  const activeTutorialHitCount = activeTutorialSection.task?.kind === 'hit'
    ? tutorialHits[activeTutorialSection.task.noteType]
    : 0;

  return (
    <div className="relative w-full app-viewport overflow-hidden bg-[#0a0d12] select-none text-white font-rajdhani">
      <GameStageViewports
        quality={quality}
        show3D={show3D}
        show2D={show2D}
        viewportActive={viewportActive}
        gameState={gameState}
        editorViewMode={editorViewMode}
        editorPreview3D={editorPreview3D}
        editorShowWaveform={editorShowWaveform}
        editorPreviewPlaying={editorPreviewPlaying}
        editorChart={stageChart}
        currentChartRef={currentChartRef}
        bgMedia={bgMedia}
        hasCustomAudio={hasCustomAudio}
        disableExtraContent={disableExtraContent}
        songId={currentSongInfo?.songId}
        ambientBgRef={ambientBgRef}
        storyBgRef={storyBgRef}
        storyOverlayRef={storyOverlayRef}
        gameViewportRef={gameViewportRef}
        gameCanvasRef={gameCanvasRef}
        gameProjectorRef={gameProjectorRef}
        hudLayerRef={hudLayerRef}
        storyboardHostRef={storyboardHostRef}
        statsRef={statsRef}
        storyboardPointerBridge={storyboardPointerBridge}
        resolveStoryboardAsset={resolveStoryboardAsset}
        songAssetBase={songAssetBase}
        songAssets={songAssets}
        storyUrl={storyUrl}
        onStoryboardReady={handleStoryboardReady}
        gameTime={gameTime}
        speedMultiplier={speedMultiplier}
        editorNoteSpeed={editorNoteSpeed}
        projectionLeadMs={projectionLeadMs}
        noteRenderDistance={noteRenderDistance}
        noteSizeScale={noteSizeScale}
        autoPlay={autoPlay}
        playSession={playSession}
        effectiveEditorTool={effectiveEditorTool}
        effectiveMultiSelect={effectiveMultiSelect}
        marqueeMode={marqueeMode}
        snapSubdivision={snapSubdivision}
        editorVlineCount={editorVlineCount}
        editorPxPerBeat={editorPxPerBeat}
        placeTargetLayerId={placeTargetLayerId}
        skinTextures={skinTextures}
        skinImages={skinImages}
        defaultSkinInnerEnabled={defaultSkinInnerEnabled}
        defaultSkinOuterEnabled={defaultSkinOuterEnabled}
        defaultSkinOuterWidth={defaultSkinOuterWidth}
        defaultSkinOuterColor={defaultSkinOuterColor}
        defaultSkinOuterAlpha={defaultSkinOuterAlpha}
        defaultSkinJudgeWidth={defaultSkinJudgeWidth}
        onJudgement={handleJudgementWithTutorial}
        onSongEnd={handleSongEndWithTutorial}
        onFirstFrame={handleFirstFrame}
        onRegisterJudgeSink={registerJudgeSink}
        onSelectEditorNote={handleSelectEditorNote}
        onMoveEditorNote={handleMoveEditorNote}
        onMoveEditorNotes={handleMoveEditorNotes}
        onPlaceEditorNote={handlePlaceEditorNote}
        onPlaceEditorNoteFromViewport={handlePlaceEditorNoteFromViewport}
        onApplyQuickCreateDelta={handleApplyQuickCreateDelta}
        onSeekBeat={handleSeekBeat}
        onStepBeat={handleEditorStepBeat}
        onSelectNotes={handleSelectNotes}
        onMarqueeSelect={handleMarqueeSelect}
        onEditorWheel={handleEditorWheel}
      />

      {/* ── UI 层：游戏内 / 编辑器 UI 全屏铺满，仅靠 safe-area 避开刘海/灵动岛；不再有 2:1 强行限制 ── */}
      <div
        ref={hudLayerRef}
        className="absolute inset-0 z-10 pointer-events-none"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
      >

      {/* Visual Chart Editor Overlay when in Editor Mode */}
      {gameState === 'editor' && (
        <Suspense fallback={null}>
        <VisualChartEditor
          chart={currentChart}
          isPlaying={editorPreviewPlaying}
          activeTool={effectiveEditorTool}
          selectedNoteId={selectedNoteId}
          batchSelection={batchSelection}
          isMultiSelect={effectiveMultiSelect}
          selectedNoteIds={selectedNoteIds}
          marqueeMode={marqueeMode}
          snapSubdivision={snapSubdivision}
          viewMode={editorViewMode}
          preview3D={editorPreview3D}
          onTogglePreview3D={() => setEditorPreview3D((v) => !v)}
          showWaveform={editorShowWaveform}
          onToggleShowWaveform={() => setEditorShowWaveform((v) => !v)}
          onSetViewMode={(mode) => {
            setEditorViewMode(mode);
            if (mode === '2d' && editorTool === 'quick-create') {
              // Quick-create is unavailable in 2D mode.
              setEditorTool('select');
              selectionStore.setFocus(null);
              setBatchSelection({ startBeat: null, endBeat: null });
            }
          }}
          onUpdateChart={(updated, opts) => setCurrentChart((prev) => ({ ...prev, ...updated }), opts)}
          editorLayerId={editorLayerId}
          onEditorLayerChange={setEditorLayerId}
          onSeekBeat={handleSeekBeat}
          onStepBeat={handleEditorStepBeat}
          onTogglePlay={handleEditorTogglePlay}
          onSetActiveTool={(tool) => {
            handleSetEditorTool(tool);
            if (tool === 'quick-create') {
              // Quick-create mode must not show the floating edit panel, even
              // for a note that a prior "select" tool left highlighted.
              selectionStore.setFocus(null);
              setBatchSelection({ startBeat: null, endBeat: null });
            }
          }}
          onSelectNote={handleSelectEditorNote}
          onSetBatchSelection={(sel) => setBatchSelection(sel)}
          onToggleMultiSelect={handleToggleMultiSelect}
          onSelectNotes={handleSelectNotes}
          onMarqueeSelect={handleMarqueeSelect}
          onSetMarqueeMode={(m) => setMarqueeMode(m)}
          onMoveEditorNotes={handleMoveEditorNotes}
          onSetSnapSubdivision={(snap) => setSnapSubdivision(snap)}
          vlineCount={editorVlineCount}
          onSetVlineCount={(n) => setEditorVlineCount(n)}
          pxPerBeat={editorPxPerBeat}
          onSetPxPerBeat={(n) => setEditorPxPerBeat(n)}
          noteSpeed={editorNoteSpeed}
          onSetNoteSpeed={(n) => setEditorSpeedOverride(n)}
          playbackRate={editorPlaybackRate}
          onSetPlaybackRate={(rate) => {
            setEditorPlaybackRate(rate);
            globalAudio.setPlaybackRate(rate);
          }}
          onImportFile={handleEditorImportFile}
          onAutoDetectBpm={handleAutoDetectBpm}
          detectingBpm={detectingBpm}
          hasAudio={hasCustomAudio && !!globalAudio.getBgmBuffer()}
          audioDurationSec={globalAudio.getBgmBuffer()?.duration ?? 0}
          generatingBrainwave={generatingBrainwave}
          brainwaveProgress={brainwaveProgress}
          onGenerateBrainwave={handleGenerateBrainwave}
          onExitEditor={requestExitEditor}
          onSaveToLocal={handleSaveChartToLocal}
          onAttachMedia={handleAttachEditorMedia}
          onExportZip={async (json) => { await handleExportEditorZip(json); }}
          onExportJson={handleExportEditorJson}
          onDetachMedia={handleDetachEditorMedia}
          onStartPlayTest={handleStartPlayTest}
          onApplyQuickCreateDelta={handleApplyQuickCreateDelta}
          editorDsl={editorDsl}
          onEditorDslChange={(dsl: string) => { setEditorDsl(dsl); saveEditorDsl(dsl); }}
        />
        </Suspense>
      )}

      {/* Visual Settings Sidebar */}
      {gameState === 'playing' && isVisualSettingsMode
        && onboardingStep !== 'calibrating' && onboardingStep !== 'intro' && (
        <Suspense fallback={null}>
          <VisualSettingsSidebar
            onExit={handleExitVisualSettings}
            autoDemo={visualAutoDemo}
            onToggleAutoDemo={() => setVisualAutoDemo((v) => !v)}
            speedMultiplier={speedMultiplier}
            setSpeedMultiplier={setSpeedMultiplier}
            audioOffsetMs={audioOffsetMs}
            setAudioOffsetMs={setAudioOffsetMs}
            projectionLeadMs={projectionLeadMs}
            setProjectionLeadMs={setProjectionLeadMs}
            noteRenderDistance={noteRenderDistance}
            setNoteRenderDistance={setNoteRenderDistance}
            noteSizeScale={noteSizeScale}
            setNoteSizeScale={setNoteSizeScale}
            musicVolume={musicVolume}
            setMusicVolume={setMusicVolume}
            effectVolume={effectVolume}
            setEffectVolume={setEffectVolume}
            compatMode={compatMode}
            setCompatMode={setCompatMode}
            selectedSkinId={selectedSkinId}
            setSelectedSkinId={setSelectedSkinId}
            defaultSkinInnerEnabled={defaultSkinInnerEnabled}
            setDefaultSkinInnerEnabled={setDefaultSkinInnerEnabled}
            defaultSkinOuterEnabled={defaultSkinOuterEnabled}
            setDefaultSkinOuterEnabled={setDefaultSkinOuterEnabled}
            defaultSkinOuterWidth={defaultSkinOuterWidth}
            setDefaultSkinOuterWidth={setDefaultSkinOuterWidth}
            defaultSkinOuterColor={defaultSkinOuterColor}
            setDefaultSkinOuterColor={setDefaultSkinOuterColor}
            defaultSkinOuterAlpha={defaultSkinOuterAlpha}
            setDefaultSkinOuterAlpha={setDefaultSkinOuterAlpha}
            defaultSkinJudgeWidth={defaultSkinJudgeWidth}
            setDefaultSkinJudgeWidth={setDefaultSkinJudgeWidth}
            wizardStep={wizardStep}
            wizardDts={wizardDts}
            onStartWizard={handleStartWizard}
            onWizardNext={handleWizardNext}
            onWizardResetStep2={handleWizardResetStep2}
            onWizardFinish={handleWizardFinish}
            onWizardCancel={handleWizardCancel}
            onWizardApplyAudio={handleWizardApplyAudio}
            onWizardApplyJudge={handleWizardApplyJudge}
            onWizardClearDts={handleWizardClearDts}
          />
        </Suspense>
      )}

      {/* Normal Gameplay In-Game HUD: mounted only after calibration/black handoff. */}
      {(gameState === 'playing' || gameState === 'paused')
        && !tutorialHandoffOpen
        && onboardingStep !== 'intro'
        && onboardingStep !== 'calibrating' && (
        <GameplayHud
          gameState={gameState}
          transitionPhase={transitionPhase}
          isLiteRenderer={isLiteRenderer}
          isPlayTestMode={isPlayTestMode}
          isVisualSettingsMode={isVisualSettingsMode}
          tutorialMode={onboardingStep === 'tutorial'}
          tutorialRetryOpen={tutorialRetryOpen}
          tutorialCanRetry={onboardingStep === 'tutorial' ? activeTutorialSection.checkpoint : true}
          isSongEnded={isSongEnded}
          countdownVal={countdownVal}
          playSession={playSession}
          currentChart={currentChart}
          speedMultiplier={speedMultiplier}
          autoPlay={autoPlay}
          comboWrapRef={comboWrapRef}
          comboNumRef={comboNumRef}
          comboBurstRef={comboBurstRef}
          comboBurstNumRef={comboBurstNumRef}
          timingBarRef={timingBarRef}
          scoreRef={scoreRef}
          accRankRef={accRankRef}
          progressRef={progressRef}
          onTogglePause={handleTogglePause}
          onExit={isPlayTestMode ? handleExitPlayTest : handleReturnToMenu}
          onRetry={() => {
            if (onboardingStep === 'tutorial') {
              handleTutorialRetry();
              return;
            }
            if (isPlayTestMode) handleStartPlayTest(false, true);
            else handleStartGame(currentChart, hasCustomAudio, currentSongInfo?.songId, currentSongInfo?.scoreKey, currentSongInfo?.diffName, bgMedia, storyUrl);
          }}
        />
      )}

      {onboardingStep === 'tutorial' && !tutorialOutroOpen && (gameState === 'playing' || gameState === 'paused') && (
        <GameplayCoach
          key={playSession}
          section={activeTutorialSection}
          hitCount={activeTutorialHitCount}
          score={tutorialScore}
          pausedForRetry={tutorialRetryOpen}
          onRetry={handleTutorialRetry}
          onContinue={handleTutorialContinue}
        />
      )}

      </div>{/* /UI 框 */}

      {/* Main Menu Screen — Vertical Card Carousel (封面背景全屏；卡片 UI 全屏铺满，靠 safe-area 避让刘海，无 2:1 限制) */}
      {gameState === 'menu' && (
        <div className={`absolute inset-0 z-20 transition-opacity duration-300 ${
          transitionPhase === 'fade-out' ? 'opacity-0' : 'opacity-100'
        } ${transitionPhase === 'fade-in' ? 'animate-fade-in' : ''}`}>
          <SongSelect
            initialState={songSelectState ?? undefined}
            result={resultInfo}
            onClearResult={handleSongSelectClearResult}
            onRetryCustom={handleSongSelectRetryCustom}
            onOpenSettings={handleSongSelectOpenSettings}
            onOpenEditor={handleOpenVisualEditor}
            onLaunchChartEditor={handleLaunchChartEditor}
            onSwitchLite={handleSongSelectSwitchLite}
            onStartGame={handleStartGame}
            onStateChange={handleSongSelectStateChange}
          />
        </div>
      )}

      <Suspense fallback={null}>
      {onboardingStep === 'welcome' && gameState === 'menu' && (
        <OnboardingModal
          onStartFullGuide={handleOnboardingStartFullGuide}
          onSkip={handleOnboardingSkip}
        />
      )}

      {onboardingStep === 'intro' && (
        <IntroCinematic
          onComplete={handleOnboardingIntroComplete}
          onPreloadCalibration={handleOnboardingPreloadCalibration}
          ready={calibrationReady}
        />
      )}

      {tutorialHandoffOpen && (
        <TutorialHandoff
          ready={tutorialSceneReady}
          onPrepare={handleTutorialHandoffPrepare}
          onComplete={handleTutorialHandoffComplete}
        />
      )}

      {onboardingStep === 'calibrating' && gameState === 'playing' && wizardStep !== 'idle' && (
        <CalibrationFlow
          step={wizardStep}
          audioOffsetMs={audioOffsetMs}
          judgeOffsetMs={judgeOffsetMs}
          setAudioOffsetMs={setAudioOffsetMs}
          speedMultiplier={speedMultiplier}
          setSpeedMultiplier={setSpeedMultiplier}
          hits={wizardDts}
          onNext={handleWizardNext}
          onFinish={handleWizardFinish}
          onCancel={handleExitVisualSettings}
          onResetHits={handleWizardResetStep2}
          onClearSamples={handleWizardClearDts}
          onApplyAudio={handleWizardApplyAudio}
          onApplyJudge={handleWizardApplyJudge}
          onSkipStep={handleWizardFinish}
          variant="tutorial"
        />
      )}

      {tutorialOutroOpen && (
        <TutorialOutro
          stats={statsRef.current}
          onDone={handleTutorialOutroDone}
        />
      )}

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        onReplayOnboarding={handleReplayOnboardingFromSettings}
        speedMultiplier={speedMultiplier}
        setSpeedMultiplier={setSpeedMultiplier}
        audioOffsetMs={audioOffsetMs}
        setAudioOffsetMs={setAudioOffsetMs}
        projectionLeadMs={projectionLeadMs}
        setProjectionLeadMs={setProjectionLeadMs}
        noteRenderDistance={noteRenderDistance}
        setNoteRenderDistance={setNoteRenderDistance}
        noteSizeScale={noteSizeScale}
        setNoteSizeScale={setNoteSizeScale}
        musicVolume={musicVolume}
        setMusicVolume={setMusicVolume}
        effectVolume={effectVolume}
        setEffectVolume={setEffectVolume}
        compatMode={compatMode}
        setCompatMode={setCompatMode}
        fullSynthAudio={fullSynthAudio}
        setFullSynthAudio={setFullSynthAudio}
        disableExtraContent={disableExtraContent}
        setDisableExtraContent={setDisableExtraContent}
        selectedSkinId={selectedSkinId}
        setSelectedSkinId={setSelectedSkinId}
        defaultSkinInnerEnabled={defaultSkinInnerEnabled}
        setDefaultSkinInnerEnabled={setDefaultSkinInnerEnabled}
        defaultSkinOuterEnabled={defaultSkinOuterEnabled}
        setDefaultSkinOuterEnabled={setDefaultSkinOuterEnabled}
        defaultSkinOuterWidth={defaultSkinOuterWidth}
        setDefaultSkinOuterWidth={setDefaultSkinOuterWidth}
        defaultSkinOuterColor={defaultSkinOuterColor}
        setDefaultSkinOuterColor={setDefaultSkinOuterColor}
        defaultSkinOuterAlpha={defaultSkinOuterAlpha}
        setDefaultSkinOuterAlpha={setDefaultSkinOuterAlpha}
        defaultSkinJudgeWidth={defaultSkinJudgeWidth}
        setDefaultSkinJudgeWidth={setDefaultSkinJudgeWidth}
        onOpenVisualSettings={handleStartVisualSettings}
      />
      </Suspense>
      <ClearBannerOverlay
        clearBanner={clearBanner}
        waitingForAudio={waitingForAudio}
        clearBannerExiting={clearBannerExiting}
      />

      {showEndButton && gameState === 'playing' && (
        <WaitingEndButton bgScheme={currentChart.metadata.bgScheme} onFinish={finishWaitingSong} />
      )}

      {/* 横竖屏提示：竖屏游玩时建议横屏，切横屏自动消失，可手动关闭 */}
      <OrientationHint />

      {editorDialog && (
        <ConfirmDialog
          title={editorDialog.title}
          message={editorDialog.message}
          actions={editorDialog.actions}
          onChoose={chooseEditorDialog}
        />
      )}

      {/* 轻量 Toast（谱面保存反馈等） */}
      {appToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] pl-4 pr-2.5 py-2 rounded-xl glass-panel-strong text-sm font-bold text-white/90 shadow-2xl border border-white/15 flex items-center gap-2.5 pointer-events-none">
          <span>{appToast}</span>
          <button
            type="button"
            onClick={dismissAppToast}
            aria-label="Close"
            className="pointer-events-auto p-0.5 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

    </div>
  );
}

export default App;
