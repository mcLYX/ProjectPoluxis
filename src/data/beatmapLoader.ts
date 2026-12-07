import {
  BeatmapItem,
  BeatmapsManifest,
  AlbumItem,
  SongItem,
  DifficultyEntry,
} from '../types/beatmap';
import type { ChartData } from '../types/game';
import { parseAndValidateChart } from '../utils/chartParser';
import { decodeLc1Chart, isLc1Text } from '../utils/formatImport';
import { DEMO_CHARTS } from './demoCharts';
import {
  getLibrary,
  preloadIdbUrls,
  getCachedIdbUrl,
  resolveIdbUrl,
} from './idb';
import { getLibraryVersion } from './libraryStore';
import { readBodyWithProgress, type BodyProgress } from '../utils/bodyProgress';
import { isAbsoluteRef } from '../utils/refs';
import { encodeUrlPath } from '../shared/urlPath';
import { getCurrentServer, type OnlineServer } from './onlineServers';

// Local fallbacks (previously imported from removed modules)
const BACKUP_BG_SCHEME = { gradientStart: '#050c1e', gradientEnd: '#1b072c', accentColor: '#00f0ff' };
const BACKUP_BPMCONFIG = { min: 120, max: 200 };
const DEFAULT_NOTE_COLOR = '#22d3ee';

function getFallbackChartData(): ChartData {
  /* 深拷贝：正常加载路径（下方 `loadChartForDifficulty`）返回的就是深拷贝，回落路径
   * 若交出**共享引用**，游玩运行时 / 编辑器对谱面的就地修改会污染之后每一次回落
   * （审查文档第二节 #21 的相邻缺陷）。DEMO_CHARTS 是字面量常量表，必有元素。 */
  return structuredClone(Object.values(DEMO_CHARTS)[0]);
}

const BASE_URL = import.meta.env.BASE_URL;
const FALLBACK_SONG_ID = 'fallback-song';
const FALLBACK_BG = `${BASE_URL}backgrounds/fallback.jpg`;

export function isFallbackSong(songId: string): boolean {
  return songId === FALLBACK_SONG_ID || songId.startsWith('fallback');
}

export function getFallbackChart(_id?: string): ChartData {
  return getFallbackChartData();
}

/* ---------- 谱面 JSON 缓存（会话内） ----------
 * 键 = chartFile 原始引用。重试 / 暂停重来 / 换难度再切回 / 预览后开局都直接命中，
 * 不再重复 fetch（此前完整版没有谱面缓存，只靠浏览器 HTTP 缓存兜底）。
 * 命中与写入都返回深拷贝：游玩运行时与编辑器可能持有并修改谱面对象，共享同一
 * 实例会把上一局的修改泄漏进下一局。上限防长会话累积；加载失败不入缓存
 * （非 fallback 曲抛出、fallback 曲回落内置谱），故下次仍会真实重试。 */
const chartJsonCache = new Map<string, ChartData>();
const CHART_JSON_CACHE_MAX = 16;

export async function loadChartForDifficulty(
  item: SongItem,
  difficultyIndex: number,
  onProgress?: BodyProgress,
  signal?: AbortSignal,
): Promise<ChartData> {
  const diff = item.difficulties[difficultyIndex];
  if (!diff) throw new Error('难度索引无效');
  const raw = diff.chartFile;
  /* 失败收口：内置 DEMO 曲（`song.id` 是 fallback）本来就没有「真谱面」，回落内置谱
   * 是对的；**其余曲目一律抛出** —— 静默换成 DEMO 谱会让玩家在「原曲的歌名 / 音频 /
   * 封面」下玩到一份无关谱面，且成绩仍记在原曲名下（审查文档第二节 #21）。
   * 由调用方捕获后 toast 提示，不再无声降级。 */
  if (!raw) {
    if (isFallbackSong(item.id)) return getFallbackChart();
    throw new Error(`「${item.title}」该难度缺少谱面文件引用`);
  }
  // 内置谱面：直接返回打包进 JS 的 DEMO_CHARTS，不联网
  if (raw.startsWith('embedded://')) {
    const id = raw.slice('embedded://'.length);
    const chart = DEMO_CHARTS[id];
    if (chart) return structuredClone(chart);
    if (isFallbackSong(item.id)) return getFallbackChart();
    throw new Error(`内置谱面不存在：${id}`);
  }
  const cachedChart = chartJsonCache.get(raw);
  if (cachedChart) return structuredClone(cachedChart);
  try {
    const url = raw.startsWith('idb://') ? await resolveIdbUrl(raw) : resolveBeatmapUrl(raw);
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`谱面加载失败: ${res.status}`);
    /* 无进度回调时保留 res.json()（与既有行为一致）；需要进度时才把 body 当流读，
     * 再自行按 UTF-8 解码（body 只能被消费一次，二者互斥）。 */
    const rawText = onProgress
      ? new TextDecoder().decode(await readBodyWithProgress(res, onProgress))
      : await res.text();
    const json: unknown = isLc1Text(rawText) || /\.lc1(\?|$)/i.test(raw)
      ? decodeLc1Chart(rawText)
      : JSON.parse(rawText);
    const result = parseAndValidateChart(json);
    if (!result.valid || !result.chart) throw new Error(result.error || '谱面校验失败');
    if (result.warnings?.length) {
      console.warn(`谱面「${item.title}」已修补加载:`, result.warnings);
    }
    chartJsonCache.set(raw, result.chart);
    while (chartJsonCache.size > CHART_JSON_CACHE_MAX) {
      const oldest = chartJsonCache.keys().next().value;
      if (oldest === undefined) break;
      chartJsonCache.delete(oldest);
    }
    // 返回副本，缓存原件保持不被调用方修改
    return structuredClone(result.chart);
  } catch (e) {
    // 调用方主动中止（如玩家切走卡片）：向上抛出，不回落 fallback、不报错误日志。
    if (signal?.aborted) throw e;
    if (isFallbackSong(item.id)) return getFallbackChart();
    console.error('加载谱面出错', e);
    // 归一成 Error 后抛出：调用方（SongSelect）取 `message` 做 toast。（见上文失败收口）
    throw e instanceof Error ? e : new Error(`谱面加载失败：${String(e)}`);
  }
}

/**
 * 将难度名（可能形如 "Hard Lv.6" / "Easy Lv.3" / "Test Lv.0"）解析为
 * 纯净名称与等级数字。无 Lv 后缀时等级记为 0（即不强制显示等级）。
 */
export function parseDifficultyMeta(raw: string): { name: string; level: number } {
  const trimmed = raw.trim();
  const m = trimmed.match(/\s*[Ll]v\.?\s*(\d+(?:\.\d+)?)\s*$/);
  if (m) {
    return { name: trimmed.slice(0, m.index).trim(), level: Number(m[1]) };
  }
  return { name: trimmed, level: 0 };
}

export function resolveBeatmapUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('idb://')) {
    // 缓存未命中返回空串：把裸 idb:// 交给 fetch/<img> 只会得到 404。
    // 需要异步读库的调用方请用 resolveRefForUse。
    const id = url.slice('idb://'.length);
    return getCachedIdbUrl(id) || '';
  }
  if (/^https?:\/\//.test(url) || url.startsWith('blob:')) return encodeUrlPath(url);
  if (url.startsWith('embedded://')) return '';
  return `${BASE_URL}${encodeUrlPath(url.replace(/^\//, ''))}`;
}

/**
 * 解析可用于 <img>/canvas 绘制的封面地址。
 * - idb:// 资源同步缓存未命中时，走异步 resolveIdbUrl 读库生成 blob URL（封面通常
 *   不会被预取，resolveBeatmapUrl 会原样返回 idb:// 导致浏览器无法加载）。
 * - 远程 http(s)/blob 原样返回；相对路径按 BASE_URL 重写。
 */
export async function resolveCoverUrl(ref?: string): Promise<string> {
  if (!ref) return '';
  if (ref.startsWith('idb://')) {
    try {
      return await resolveIdbUrl(ref);
    } catch {
      return '';
    }
  }
  return resolveBeatmapUrl(ref);
}

const BUILTIN_SONG_ID_MAP: Record<string, string> = {
  'neon-cyberspace': 'neon',
  'nebula-drift': 'nebula',
  'cinder-to-crystal': 'cinder',
  tutorial: 'tutorial',
};

export function buildBuiltinAlbum(): AlbumItem {
  const entries = Object.entries(DEMO_CHARTS);
  const bySong = new Map<string, { id: string; chart: ChartData }[]>();
  entries.forEach(([id, chart]) => {
    const sid = BUILTIN_SONG_ID_MAP[id] ?? id;
    if (!bySong.has(sid)) bySong.set(sid, []);
    bySong.get(sid)!.push({ id, chart });
  });

  const songs: SongItem[] = [];
  bySong.forEach((charts, sid) => {
    const isFb = sid === 'fallback';
    const base = isFb ? '' : `${BASE_URL}beatmaps/${sid}/`;
    const difficulties = charts.map(({ id, chart }) => {
      const dmeta = parseDifficultyMeta(chart.metadata.difficulty);
      return {
        name: dmeta.name,
        level: dmeta.level,
        // 内置谱面直接引用打包进 JS 的 DEMO_CHARTS，避免联网 404 后再回退
        chartFile: isFb ? '' : `embedded://${id}`,
        noteCount: Array.isArray(chart.notes) ? chart.notes.length : 0,
      };
    });
    songs.push({
      type: 'song',
      id: isFb ? FALLBACK_SONG_ID : sid,
      title: isFb ? '敬请期待' : charts[0].chart.metadata.title,
      artist: isFb ? '' : charts[0].chart.metadata.artist,
      bpm: isFb ? 120 : charts[0].chart.metadata.bpm,
      // 内置谱面不随站部署封面文件，cover 留空 → UI 用音符强调色渐变占位，
      // 不向服务器发起任何请求（与音频同理，均为 embedded:// 内置内容）。
      cover: '',
      accentColor: isFb ? '#64748b' : charts[0].chart.metadata.bgScheme?.accentColor || DEFAULT_NOTE_COLOR,
      audio: '',
      basePath: base,
      difficulties,
    });
  });

  return {
    type: 'album',
    id: 'builtin-album',
    title: 'Built-in',
    artist: '',
    cover: '',
    accentColor: '#22d3ee',
    basePath: '',
    songs,
  };
}

/**
 * 解析歌曲的背景媒体为可直接加载的地址（开局传给渲染器）。
 * - idb:// → 读库生成 blob URL；相对路径 → 按索引根重写；http(s)/blob 原样。
 * - 渲染侧优先级：video > image > 内置渐变，这里两者都解析、由渲染器取舍。
 * - 没有任何背景媒体时返回 undefined。
 */
export async function resolveSongBgMedia(
  song: Pick<SongItem, 'bgImage' | 'bgVideo'>,
): Promise<{ image?: string; video?: string } | undefined> {
  if (!song.bgImage && !song.bgVideo) return undefined;
  const [image, video] = await Promise.all([
    song.bgImage ? resolveCoverUrl(song.bgImage) : Promise.resolve(''),
    song.bgVideo ? resolveCoverUrl(song.bgVideo) : Promise.resolve(''),
  ]);
  const out: { image?: string; video?: string } = {};
  if (video) out.video = video;
  else if (image) out.image = image;
  if (!out.video && !out.image) return undefined;
  return out;
}

/**
 * 解析故事板脚本（约定 `story.js`，§3.7）为可 `import()` 的地址。
 * idb:// → blob URL（zip 导入场景）；相对路径 → 按索引根重写。无故事板返回 undefined。
 */
export async function resolveStoryboardUrl(
  song: Pick<SongItem, 'storyboard'>,
): Promise<string | undefined> {
  if (!song.storyboard) return undefined;
  return (await resolveCoverUrl(song.storyboard)) || undefined;
}

// ---------- 在线服务器 / 清单规范化 ----------

/**
 * 将任意（可能损坏、结构不规则）的 JSON 规整为严格的递归树模型：
 * - 顶层 song / album 均支持
 * - album 可嵌套 album、可为空、可混排 album 与 song
 * - 损坏的字段会被安全兜底，绝不抛出异常
 * 同时把所有相对路径按 baseUrl 重写为绝对地址。
 */
function normalizeManifest(raw: unknown, baseUrl: string): BeatmapsManifest {
  const abs = (p?: unknown): string => {
    if (typeof p !== 'string' || !p) return '';
    if (isAbsoluteRef(p)) return encodeUrlPath(p);
    return `${baseUrl}/${encodeUrlPath(p.replace(/^\//, ''))}`;
  };
  const asStr = (v: unknown): string => (typeof v === 'string' ? v : '');

  const normDifficulty = (d: unknown): DifficultyEntry => {
    const o = (d ?? {}) as Record<string, unknown>;
    return {
      name: asStr(o.name) || 'Normal',
      // level 为可选键：beatmaps.json 未提供时不应默认 Lv.1，而是不显示难度
      level: typeof o.level === 'number' ? o.level : undefined,
      chartFile: abs(o.chartFile),
      noteCount: typeof o.noteCount === 'number' ? o.noteCount : undefined,
    };
  };

  /**
   * 故事板外部资源（"约定之外"的文件）：`相对路径 → 可 fetch 地址`。
   * 值同样过 `abs`（本地/在线补成绝对地址；zip 导入的 `idb://` 原样保留）。
   * 之前这里整个字段被丢弃，导致 info.json 显式声明的 assets 到不了运行时。
   */
  const normAssets = (v: unknown): Record<string, string> | undefined => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const p = abs(val);
      if (p) out[k] = p;
    }
    return Object.keys(out).length ? out : undefined;
  };

  const normSong = (o: Record<string, unknown>): SongItem | null => {
    const id = asStr(o.id);
    if (!id) return null; // 缺少 id 的脏数据直接丢弃
    return {
      type: 'song',
      id,
      title: asStr(o.title) || '未命名',
      artist: asStr(o.artist),
      bpm: typeof o.bpm === 'number' ? o.bpm : 0,
      cover: abs(o.cover),
      accentColor: asStr(o.accentColor) || undefined,
      audio: abs(o.audio),
      bgImage: abs(o.bgImage) || undefined,
      bgVideo: abs(o.bgVideo) || undefined,
      storyboard: abs(o.storyboard) || undefined,
      assets: normAssets(o.assets),
      basePath: asStr(o.basePath),
      difficulties: Array.isArray(o.difficulties) ? o.difficulties.map(normDifficulty) : [],
    };
  };

  const normNode = (rawNode: unknown): BeatmapItem | null => {
    if (!rawNode || typeof rawNode !== 'object') return null;
    const o = rawNode as Record<string, unknown>;
    const explicit = asStr(o.type);
    const childrenArr = Array.isArray(o.songs) ? o.songs : [];
    const looksLikeSong =
      Array.isArray(o.difficulties) || typeof o.audio === 'string' || typeof o.bpm === 'number';
    const isAlbum = explicit === 'album' || (childrenArr.length > 0 && !looksLikeSong);
    if (explicit === 'song' || (!isAlbum && looksLikeSong)) {
      return normSong(o);
    }
    // 当作文件夹（album）处理：递归规整子节点
    const id = asStr(o.id) || asStr(o.title) || `album-${Math.random().toString(36).slice(2, 8)}`;
    const children = childrenArr
      .map(normNode)
      .filter((n): n is BeatmapItem => n !== null);
    return {
      type: 'album',
      id,
      title: asStr(o.title) || '未命名专辑',
      artist: asStr(o.artist),
      cover: abs(o.cover),
      accentColor: asStr(o.accentColor) || undefined,
      basePath: asStr(o.basePath),
      songs: children,
    };
  };

  let items: BeatmapItem[] = [];
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const arr = Array.isArray(o.items) ? o.items : Array.isArray(raw) ? (raw as unknown[]) : [];
    items = arr.map(normNode).filter((n): n is BeatmapItem => n !== null);
  }
  const ver = (raw as Record<string, unknown> | null)?.version;
  return { version: typeof ver === 'number' ? ver : 1, items };
}

export async function loadOnlineManifest(baseUrl: string, timeoutMs = 8000): Promise<BeatmapsManifest | null> {
  // Strip FQDN trailing dot (host.:port) and trailing slashes defensively.
  const base = baseUrl.trim().replace(/\.+(?=\/|$)/g, '').replace(/\/+$/, '');
  // A "server" is a beatmaps directory; its index is <dir>/beatmaps.json and all
  // paths inside it are relative to <dir>. Also accept a full manifest.json URL.
  const candidates = [`${base}/beatmaps.json`, `${base}/manifest.json`, base];
  // 所有候选共享同一超时预算（而非各自独立 8s）：服务器连不上（连接被挂起、
  // 路由丢弃）时 fetch 可能数分钟不返回，在线清单是异步同步项，不应让本地谱面
  // 等待，且同步提示也不应长时间悬挂。
  const deadline = Date.now() + timeoutMs;
  for (const url of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const ctrl = new AbortController();
    const timer = globalThis.setTimeout(() => ctrl.abort(), remaining);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) continue;
      const data = await res.json();
      return normalizeManifest(data, base);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') {
        console.error(`加载在线清单超时（>${timeoutMs}ms）: ${url}`);
      } else {
        console.error('加载在线清单失败', url, e);
      }
    } finally {
      globalThis.clearTimeout(timer);
    }
  }
  return null;
}

// ---------- 装配主页面 manifest（内置 · 在线 · 本地） ----------

/**
 * 运行期视图：把曲目里的 `idb://` 换成已缓存的 blob URL，供「当前谱面来源快照」使用。
 * 与 `resolveNode` 的区别是**解析不到时保留原引用**而不是置空 —— 快照不能因为
 * 一次缓存未命中就丢掉音频/封面，否则再次进入编辑器会退化成无音频。
 */
export function resolveSongRefsForRuntime(song: SongItem): SongItem {
  const pick = (ref?: string): string | undefined => {
    if (!ref || !ref.startsWith('idb://')) return ref;
    return getCachedIdbUrl(ref.slice('idb://'.length)) || ref;
  };
  const assets = song.assets
    ? Object.fromEntries(Object.entries(song.assets).map(([k, v]) => [k, pick(v) ?? v]))
    : undefined;
  return {
    ...song,
    audio: pick(song.audio) ?? '',
    cover: pick(song.cover) ?? '',
    bgImage: pick(song.bgImage),
    bgVideo: pick(song.bgVideo),
    storyboard: pick(song.storyboard),
    assets,
    difficulties: song.difficulties.map((d) => ({ ...d, chartFile: pick(d.chartFile) ?? d.chartFile })),
  };
}

function resolveRef(url?: string): string {
  if (!url) return '';
  if (url.startsWith('idb://')) {
    const id = url.slice('idb://'.length);
    return getCachedIdbUrl(id) || '';
  }
  return url;
}

function resolveNode(n: BeatmapItem): BeatmapItem {
  if (n.type === 'album') {
    return { ...n, cover: resolveRef(n.cover), songs: n.songs.map(resolveNode) };
  }
  return {
    ...n,
    cover: resolveRef(n.cover),
    audio: resolveRef(n.audio),
    bgImage: n.bgImage ? resolveRef(n.bgImage) : undefined,
    bgVideo: n.bgVideo ? resolveRef(n.bgVideo) : undefined,
    storyboard: n.storyboard ? resolveRef(n.storyboard) : undefined,
    assets: n.assets
      ? Object.fromEntries(Object.entries(n.assets).map(([k, v]) => [k, resolveRef(v)]))
      : undefined,
    difficulties: n.difficulties.map((d) => ({ ...d, chartFile: resolveRef(d.chartFile) })),
  };
}

function resolveAlbum(a: AlbumItem): AlbumItem {
  return resolveNode(a) as AlbumItem;
}

function stampSource(nodes: BeatmapItem[], source: BeatmapItem['source']): BeatmapItem[] {
  return nodes.map((n) =>
    n.type === 'album'
      ? { ...n, source, songs: stampSource(n.songs, source) }
      : { ...n, source },
  );
}

function collectLocalRefs(albums: AlbumItem[]): string[] {
  const refs: string[] = [];
  const walk = (n: BeatmapItem) => {
    if (n.cover?.startsWith('idb://')) refs.push(n.cover);
    if (n.type === 'album') {
      n.songs.forEach(walk);
    } else {
      if (n.audio?.startsWith('idb://')) refs.push(n.audio);
      if (n.bgImage?.startsWith('idb://')) refs.push(n.bgImage);
      if (n.bgVideo?.startsWith('idb://')) refs.push(n.bgVideo);
      if (n.storyboard?.startsWith('idb://')) refs.push(n.storyboard);
      Object.values(n.assets ?? {}).forEach((ref) => {
        if (ref?.startsWith('idb://')) refs.push(ref);
      });
      n.difficulties.forEach((d) => {
        if (d.chartFile?.startsWith('idb://')) refs.push(d.chartFile);
      });
    }
  };
  albums.forEach(walk);
  return refs;
}

// ---------- 树遍历辅助（供 UI 使用） ----------

/** 统计一个节点下的叶子歌曲（song）总数，递归进入子专辑。 */
export function countLeafSongs(node: BeatmapItem): number {
  if (node.type === 'song') return 1;
  return node.songs.reduce((sum, c) => sum + countLeafSongs(c), 0);
}

/** 该节点（或任意后代）是否包含可游玩的歌曲。 */
export function albumHasPlayableSong(node: BeatmapItem): boolean {
  if (node.type === 'song') return (node.difficulties?.length ?? 0) > 0;
  return node.songs.some(albumHasPlayableSong);
}

/** 在整棵树中按 id 递归查找专辑（支持嵌套专辑）。 */
export function findAlbumById(nodes: BeatmapItem[], id: string): AlbumItem | null {
  for (const n of nodes) {
    if (n.type === 'album') {
      if (n.id === id) return n;
      const found = findAlbumById(n.songs, id);
      if (found) return found;
    }
  }
  return null;
}

/** 在整棵树中按 id 递归查找任意节点（专辑或曲目），用于剪贴板标题展示。 */
export function findItemById(nodes: BeatmapItem[], id: string): BeatmapItem | null {
  const stack: BeatmapItem[] = [...nodes];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.id === id) return n;
    if (n.type === 'album') stack.push(...n.songs);
  }
  return null;
}

let manifestCache: { key: string; value: BeatmapsManifest } | null = null;

// 在线清单会话级缓存：避免每次从游戏/编辑器返回选曲界面时都重新 fetch 在线谱面
// （服务器连不上时还会白等一个超时周期）。仅刷新网页（模块重载）或切换服务器
// （id 变化）才会重新同步；invalidateManifestCache 亦清空它。
let onlineManifestCache: { key: string; items: BeatmapItem[] } | null = null;

export function invalidateManifestCache() {
  manifestCache = null;
  onlineManifestCache = null;
}

/** 当前服务器是否有可复用的在线清单缓存（避免无谓的重新同步与“同步中”提示）。 */
export function hasOnlineManifestCache(serverId: string | null | undefined): boolean {
  return !!serverId && onlineManifestCache !== null && onlineManifestCache.key === serverId;
}

/**
 * 本地清单（内置谱面 + 本地库）：不依赖网络，毫秒级完成。选曲界面先以它渲染，
 * 让游戏进入不被"加载在线谱面"阻塞；在线段随后异步合并（见 assembleOnlineManifest）。
 */
export async function assembleLocalManifest(): Promise<BeatmapsManifest> {
  const builtin = buildBuiltinAlbum();
  const builtinItems: BeatmapItem[] = stampSource([{ ...builtin }], 'builtin');

  const localRaw = (await getLibrary()) as AlbumItem[];
  const refs = collectLocalRefs(localRaw);
  await preloadIdbUrls(refs);
  const localItems: BeatmapItem[] = localRaw.map((a) => stampSource([resolveAlbum(a)], 'local')[0]);

  return { version: 1, items: [...builtinItems, ...localItems] };
}

/**
 * 在线谱面清单：异步同步项，内部带超时（loadOnlineManifest 默认 8s）。
 * 服务器连不上时返回空数组——绝不让选曲主界面等待。
 */
export async function assembleOnlineManifest(cur: OnlineServer | null): Promise<BeatmapItem[]> {
  if (!cur) return [];
  if (onlineManifestCache && onlineManifestCache.key === cur.id) return onlineManifestCache.items;
  const m = await loadOnlineManifest(cur.baseUrl);
  const items = m ? stampSource(m.items, 'online') : [];
  onlineManifestCache = { key: cur.id, items };
  return items;
}

export async function assembleManifest(): Promise<BeatmapsManifest> {
  const cur = getCurrentServer();
  const key = `${cur?.id ?? 'none'}@${getLibraryVersion()}`;
  if (manifestCache && manifestCache.key === key) return manifestCache.value;

  // 展示顺序：内置 → 在线 → 本地。
  const local = await assembleLocalManifest();
  const onlineItems = await assembleOnlineManifest(cur);
  const builtinItems = local.items.filter((it) => it.source === 'builtin');
  const localItems = local.items.filter((it) => it.source !== 'builtin');
  const value: BeatmapsManifest = { version: 1, items: [...builtinItems, ...onlineItems, ...localItems] };
  manifestCache = { key, value };
  return value;
}

export { FALLBACK_SONG_ID, FALLBACK_BG, BACKUP_BG_SCHEME, BACKUP_BPMCONFIG };
