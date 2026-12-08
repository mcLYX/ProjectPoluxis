// 与游戏共用同一份 three（打包器去重，零额外体积）：经 importmap shim 注入给
// story.js（three external 构建）+ api.three 命名空间，消除双实例与相关警告。
// 故事板自建 renderer/canvas，游戏的 scene/renderer 不暴露 —— 渲染管线互不干扰。
import { PRESET_VALUES, type QualityState } from '../stores/qualityStore';
import { beatToSecondsMultiBpm, countPlayableNotes, secondsToBeatMultiBpm } from '../utils/beatTime';
import { JUDGEMENT_THRESHOLDS } from '../utils/scoring';
import { SCORE_BASE } from '../shared/gameplaySpec';
import type { ChartData, GameStats } from '../types/game';
import {
  type JudgeProjector,
  type StoryboardChartMeta,
  type StoryboardNote,
  type StoryboardPalette,
  type StoryboardPointer,
  type StoryboardPointerFilter,
  type StoryboardRawPointer,
  type StoryboardQuality,
  type StoryboardScene,  type StoryboardSafeZone,
  type StoryboardGameStylePatch,
  type StoryboardSnapshot,
} from '../types/storyboard';

/** 时间不连续阈值（秒）：正常播放每帧推进 ~16ms，超过即视为 seek。 */
export const SEEK_JUMP_SEC = 0.75;

/** 画布受控样式的复位值（seek / 重开局 / dispose 时应用）。 */
export const GAME_STYLE_RESET = { opacity: '1', filter: '', transform: '' } as const;

/** HUD 受控样式的复位值（与画布同一套白名单，故复位值也相同）。 */
/**
 * 把受控样式补丁写进一个元素（game / hud 共用）。
 * 纯函数之外的最小封装：调用方保证元素非空。
 */
export function applyStylePatch(
  el: HTMLElement | null | undefined,
  patch: StoryboardGameStylePatch,
): void {
  if (!el) return;
  const resolved = resolveGameStylePatch(patch);
  if (resolved.opacity !== undefined) el.style.opacity = resolved.opacity;
  if (resolved.filter !== undefined) el.style.filter = resolved.filter;
  if (resolved.transform !== undefined) el.style.transform = resolved.transform;
}

/** 受控样式的复位（game / hud 共用）。 */
export function resetStyle(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.style.opacity = GAME_STYLE_RESET.opacity;
  el.style.filter = GAME_STYLE_RESET.filter;
  el.style.transform = GAME_STYLE_RESET.transform;
}

/**
 * `api.scene.scale` 的钳制（纯函数，便于单测）。
 * 下限 0.05：再小快照就没有足够像素表达"块量化"了。
 * 上限 1：放大没有意义（源只有原生分辨率）。
 */
export function clampSceneScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1 / 6;
  return Math.min(1, Math.max(0.05, scale));
}

/** `api.scene` 的复位（dispose 时调用：停复制 + 丢弃画布）。 */
export function resetScene(scene: StoryboardScene): void {
  scene.enabled = false;
  scene.canvas = null;
  scene.width = 0;
  scene.height = 0;
}

/**
 * 把游戏画布复制进快照画布。
 *
 * ⚠️ 必须用 `'copy'`：3D 渲染器是 `alpha: true`，画布大片区域**透明**；而
 * `drawImage` 默认 `source-over`（结果 = src + dst·(1-srcAlpha)）**不会用透明
 * 像素覆盖目标** → 上一帧内容残留、逐帧累积。`'copy'` 连透明区域一起替换。
 *
 * 抽成函数是为了能单测（jsdom 的 canvas 没有真实 2D 上下文）。
 */
export function copyCanvas(
  ctx: { globalCompositeOperation: string; drawImage(...a: unknown[]): void },
  src: CanvasImageSource,
  dw: number,
  dh: number,
): void {
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(src, 0, 0, dw, dh);
  // 复位：留着 'copy' 会让后续（若有人扩展）绘制语义变怪
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * 这个画布是不是**故事板自己**挂上去的？（bg / overlay 层里的 canvas）
 *
 * `api.scene` 必须排除它们：`drawImage` 抓到自己 → 下一帧把上帧的域内画面当成
 * "游戏画面"再画进域内 → **逐帧自我反馈累积**（域内糊成一块、越玩越亮）。
 *
 * 纯函数：给定候选画布与两个层容器即可判定，便于单测。
 */
export function isStoryboardCanvas(
  canvas: HTMLCanvasElement | null | undefined,
  layers?: { bg: HTMLElement | null; overlay: HTMLElement | null },
): boolean {
  if (!canvas || !layers) return false;
  return !!(
    (layers.bg && layers.bg.contains(canvas)) ||
    (layers.overlay && layers.overlay.contains(canvas))
  );
}

/**
 * 纯函数（便于单测）：把游戏侧原始指针同步进宿主对象池，产出故事板看到的快照。
 *
 * - 对象池：同一 id 复用同一对象（跨帧只写字段），避免逐帧分配；
 * - 消失的指针从池与列表中剔除（否则池会无界增长）；
 * - `blocked` 由拦截器现算，并**仅标记、不剔除** —— 被拦截的指针仍要能被故事板
 *   看见（画反馈），真正的过滤发生在游戏的判定侧。
 * - `project` 为 null 时用调用方给的兜底（宿主用图层尺寸做线性近似）。
 *
 * @returns 复用的列表（引用恒定，内容与长度按本帧刷新）
 */
export function syncPointers(
  pool: Map<number, StoryboardPointer>,
  list: StoryboardPointer[],
  raw: ReadonlyMap<number, StoryboardRawPointer> | null | undefined,
  project: ((x: number, y: number) => { sx: number; sy: number }) | null,
  filters: ReadonlySet<StoryboardPointerFilter>,
  onFilterError: (err: unknown) => void,
): StoryboardPointer[] {
  list.length = 0;
  if (!raw || raw.size === 0) {
    if (pool.size > 0) pool.clear();
    return list;
  }
  raw.forEach((p, id) => {
    let rec = pool.get(id);
    if (!rec) {
      rec = { id, x: 0, y: 0, sx: 0, sy: 0, down: false, active: false, type: '', blocked: false };
      pool.set(id, rec);
    }
    rec.x = p.x;
    rec.y = p.y;
    const s = project ? project(p.x, p.y) : null;
    rec.sx = s ? s.sx : 0;
    rec.sy = s ? s.sy : 0;
    rec.down = p.down;
    rec.active = p.active;
    rec.type = p.type;
    rec.blocked = isPointerBlocked(filters, rec, onFilterError);
    list.push(rec);
  });
  // 清理已消失的指针（池必须与本帧 raw 一致，否则 id 复用时会读到脏对象）。
  if (pool.size > raw.size) {
    pool.forEach((_rec, id) => {
      if (!raw.has(id)) pool.delete(id);
    });
  }
  return list;
}

/**
 * 纯函数（便于单测）：判定某指针是否应被拦截。
 *
 * 语义：多个拦截器按注册顺序 AND 串联，**任一返回 false 即拦截**；
 * 回调抛异常按"放行"处理（故事板 bug 不该让玩家打不出音），并由宿主打一条 warn。
 *
 * @param filters 拦截器集合（Set，插入序 = 注册序）
 * @param pointer  已填好坐标/状态的指针快照对象（过滤器和故事板看到的是同一批对象）
 * @param onError  回调抛异常时的通知（宿主接 console.warn；单测可传 spy）
 */
export function isPointerBlocked(
  filters: ReadonlySet<StoryboardPointerFilter>,
  pointer: StoryboardPointer,
  onError?: (err: unknown) => void,
): boolean {
  if (filters.size === 0) return false;
  for (const fn of filters) {
    let ok: boolean;
    try {
      ok = fn(pointer) !== false;
    } catch (e) {
      onError?.(e);
      continue;
    }
    if (!ok) return true;
  }
  return false;
}

/**
 * 纯函数（便于单测）：本帧故事板的时间源。
 *
 * ## 为什么需要 `sessionActive` 而不只看 `audioRunning`
 * `globalAudio.isRunning()` 描述的是**音频引擎的时钟是否在推进**，它**不等价于**
 * 「本局仍在进行」。曲终时走的 `fadeOutAndStop()` 会**故意**把 `isPlaying` 保持为
 * true（见其 NOTE：置 false 会让 `getCurrentTime()` 回退到陈旧的 `pauseTime`，把整段
 * 曲终窗口的画面与粒子冻住）。若只按 `audioRunning` 选时间源，那么「试玩结束后回到
 * 编辑器」时音频时钟仍在推进，故事板就会**继续自己跑**一段。
 *
 * 因此这里把判据收紧为「音频时钟在推进 **且** 本局仍在进行」：一旦回到编辑器
 * （`gameState` 离开 playing/paused），立即改用播放头（编辑器的单一真相），故事板
 * 立刻停住 —— 同时音频仍能把自己的淡出正常播完，两者互不牵制。
 *
 * @param audioRunning  `globalAudio.isRunning()`：音频时钟是否实时。
 * @param audioTime     `globalAudio.getCurrentTime()`。
 * @param fallbackTime  宿主播放头（未在局中 / 未运行时的时间源）。
 * @param sessionActive 本局是否仍在进行（playing 或 paused）。
 */
export function resolveStoryboardTime(
  audioRunning: boolean,
  audioTime: number,
  fallbackTime: number | undefined,
  sessionActive: boolean = true,
): number {
  return audioRunning && sessionActive ? audioTime : (fallbackTime ?? 0);
}

/**
 * 白名单解析 `api.game.style(patch)`：只接受 opacity（数字，截断 0~1）/
 * filter / transform（字符串），其余键忽略。未提供的键不会被修改。
 * 纯函数（便于单测）；宿主把返回值逐键写入画布容器元素。
 */
export function resolveGameStylePatch(
  patch: StoryboardGameStylePatch,
): Partial<Record<'opacity' | 'filter' | 'transform', string>> {
  const out: Partial<Record<'opacity' | 'filter' | 'transform', string>> = {};
  if (patch && typeof patch === 'object') {
    if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
      out.opacity = String(Math.min(1, Math.max(0, patch.opacity)));
    }
    if (typeof patch.filter === 'string') out.filter = patch.filter;
    if (typeof patch.transform === 'string') out.transform = patch.transform;
  }
  return out;
}

/** 判定面坐标范围（与游戏判定面一致；音符只会出现在这个矩形内）。 */
export const JUDGE_PLANE = { x: 2.4, y: 1.5 } as const;

/**
 * 纯函数：谱面 → 故事板元数据（§3.7 v2）。
 * 拍→秒换算走 `beatToSecondsMultiBpm`，因此变速谱也正确。
 */
export function buildChartMeta(
  chart: ChartData | null | undefined,
  prebuiltTimeline?: ReturnType<typeof buildNoteTimeline>,
): StoryboardChartMeta {
  const md = chart?.metadata;
  const bpm = md?.bpm ?? 120;
  const offset = md?.offset ?? 0;
  const bpmlist = md?.bpmlist;
  const timeline = prebuiltTimeline ?? buildNoteTimeline(chart);
  const noteCount = chart ? countPlayableNotes(chart) : 0;
  const firstNoteSec = timeline.length ? timeline[0].t : 0;
  const lastNoteSec = timeline.length ? timeline[timeline.length - 1].t : 0;
  // 时长只是"估计"（末音符 + 尾奏余量）：用于密度换算，不是权威曲长。
  const durationSec = Math.max(lastNoteSec + 6, firstNoteSec + 1, 1);
  return {
    title: md?.title ?? '',
    artist: md?.artist ?? '',
    difficulty: md?.difficulty ?? '',
    bpm,
    offset,
    bpmlist,
    noteCount,
    noteDensity: noteCount / Math.max(1, durationSec),
    durationSec,
    firstNoteSec,
  };
}

/** 纯函数：整谱音符 → 秒坐标时间线（升序）。开局一次性构建，不进热路径。 */
export function buildNoteTimeline(chart: ChartData | null | undefined): StoryboardNote[] {
  const notes = chart?.notes;
  if (!notes || notes.length === 0) return [];
  const md = chart.metadata;
  const bpm = md?.bpm ?? 120;
  const offset = md?.offset ?? 0;
  const bpmlist = md?.bpmlist;
  const out: StoryboardNote[] = [];
  for (const n of notes) {
    const t = beatToSecondsMultiBpm(n.beat, bpm, offset, bpmlist);
    out.push({
      t,
      x: n.x,
      y: n.y,
      type: n.type as StoryboardNote['type'],
      ...(n.fake ? { fake: true } : null),
      ...(n.noScore ? { noScore: true } : null),
    });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** 纯函数：由元数据生成 秒↔拍 互转（含变速）。 */
export function makeBeatConverters(meta: StoryboardChartMeta): {
  timeAtBeat: (beat: number) => number;
  beatAt: (t: number) => number;
} {
  const { bpm, offset, bpmlist } = meta;
  return {
    timeAtBeat: (beat: number) => beatToSecondsMultiBpm(beat, bpm, offset, bpmlist),
    beatAt: (t: number) => secondsToBeatMultiBpm(t, bpm, offset, bpmlist),
  };
}

/** 纯函数：升序时间线的二分下界。 */
function lowerBound(arr: StoryboardNote[], t: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 纯函数：取 `[fromSec, toSec]` 内的音符切片。 */
export function sliceNotes(
  timeline: StoryboardNote[],
  fromSec: number,
  toSec: number,
): StoryboardNote[] {
  if (!timeline.length || toSec < fromSec) return [];
  const out: StoryboardNote[] = [];
  for (let i = lowerBound(timeline, fromSec); i < timeline.length; i++) {
    const n = timeline[i];
    if (n.t > toSec) break;
    out.push(n);
  }
  return out;
}

/**
 * 纯函数：中央判定区在画布上的包围盒（CSS px）。
 * 有主相机投影时精确；无投影时退回"判定面铺满画布"的线性近似（与 toScreen 一致）。
 */
export function computeSafeZone(
  project: JudgeProjector | null | undefined,
  width: number,
  height: number,
  margin = 0,
): StoryboardSafeZone {
  let left = 0;
  let top = 0;
  let right = width;
  let bottom = height;
  if (project) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const sx of [-JUDGE_PLANE.x, JUDGE_PLANE.x]) {
      for (const sy of [-JUDGE_PLANE.y, JUDGE_PLANE.y]) {
        const p = project(sx, sy);
        xs.push(p.sx);
        ys.push(p.sy);
      }
    }
    left = Math.min(...xs);
    right = Math.max(...xs);
    top = Math.min(...ys);
    bottom = Math.max(...ys);
  }
  left = Math.max(0, left - margin);
  top = Math.max(0, top - margin);
  right = Math.min(width, right + margin);
  bottom = Math.min(height, bottom + margin);
  return {
    left,
    top,
    right: Math.max(left, right),
    bottom: Math.max(top, bottom),
    width: Math.max(0, Math.max(left, right) - Math.max(0, left)),
    height: Math.max(0, Math.max(top, bottom) - top),
  };
}

/** 纯函数：把画质设置解析成故事板可读的快照（预设档位已回填为有效值）。 */
export function resolveStoryboardQuality(state: QualityState): StoryboardQuality {
  const mode = state.qualityMode;
  const preset = mode === 'custom' ? undefined : PRESET_VALUES[mode];
  const antialias = preset ? preset.customAntialias : state.customAntialias;
  const bloom = preset ? preset.customBloom : state.customBloom;
  const particles = preset ? preset.customDynamicBackground : state.customDynamicBackground;
  const lighting = preset ? preset.customDynamicLighting : state.customDynamicLighting;
  const hitEffects = preset ? preset.customHitEffects : state.customHitEffects;
  const renderScale = preset ? preset.customRenderScale : state.customRenderScale;
  let tier: 0 | 1 | 2;
  if (preset) {
    tier = mode === 'lite' || mode === 'low' ? 0 : mode === 'standard' ? 1 : 2;
  } else {
    const score = (bloom ? 1 : 0) + (particles ? 1 : 0) + (lighting ? 1 : 0);
    tier = score >= 2 ? 2 : score === 1 || antialias ? 1 : 0;
  }
  return { mode, antialias, bloom, particles, lighting, hitEffects, renderScale, tier };
}

/** 纯函数：谱面 → 曲目配色（让故事板与画面统一）。 */
export function buildPalette(chart: ChartData | null | undefined): StoryboardPalette {
  const md = chart?.metadata;
  return {
    noteColor: md?.noteColor,
    accent: md?.bgScheme?.accentColor,
    bgStart: md?.bgScheme?.gradientStart,
    bgEnd: md?.bgScheme?.gradientEnd,
  };
}

/** 把 GameStats + 时钟状态写入 `out`（原地刷新，返回同一引用；api.snapshot 的稳定性由此保证）。 */
export function buildSnapshotInto(
  out: StoryboardSnapshot,
  stats: GameStats | undefined,
  timeSec: number,
  playing: boolean,
  paused: boolean,
): StoryboardSnapshot {
  out.timeSec = timeSec;
  out.playing = playing;
  out.paused = paused;
  out.score = stats?.score ?? 0;
  out.combo = stats?.combo ?? 0;
  out.maxCombo = stats?.maxCombo ?? 0;
  out.accuracy = stats?.accuracy ?? 100;
  out.counts.sPerfect = stats?.sPerfectCount ?? 0;
  out.counts.perfect = stats?.perfectCount ?? 0;
  out.counts.good = stats?.goodCount ?? 0;
  out.counts.miss = stats?.missCount ?? 0;
  out.totalNotes = stats?.totalNotes ?? 0;
  out.judged =
    (stats?.sPerfectCount ?? 0) +
    (stats?.perfectCount ?? 0) +
    (stats?.goodCount ?? 0) +
    (stats?.missCount ?? 0);
  out.progress = out.totalNotes > 0 ? out.judged / out.totalNotes : 0;
  out.rank = stats?.rank ?? '';
  out.scoreFull = SCORE_BASE;
  out.judgeWindows.sPerfect = JUDGEMENT_THRESHOLDS.S_PERFECT;
  out.judgeWindows.perfect = JUDGEMENT_THRESHOLDS.PERFECT;
  out.judgeWindows.good = JUDGEMENT_THRESHOLDS.GOOD;
  return out;
}

/** 纯函数版（单测用）：新建快照对象。 */
export function buildSnapshot(
  stats: GameStats | undefined,
  timeSec: number,
  playing: boolean,
  paused: boolean,
): StoryboardSnapshot {
  return buildSnapshotInto(
    {
      timeSec: 0,
      playing: false,
      paused: false,
      score: 0,
      combo: 0,
      maxCombo: 0,
      accuracy: 100,
      counts: { sPerfect: 0, perfect: 0, good: 0, miss: 0 },
      totalNotes: 0,
      judged: 0,
      progress: 0,
      rank: '',
      scoreFull: SCORE_BASE,
      judgeWindows: { sPerfect: 40, perfect: 80, good: 160 },
    },
    stats,
    timeSec,
    playing,
    paused,
  );
}
