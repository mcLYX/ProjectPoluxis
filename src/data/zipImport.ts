import { unzip } from 'fflate';
import type { AlbumItem, BeatmapItem, SongItem, DifficultyEntry } from '../types/beatmap';
import { storeFileDedup, generateId } from './idb';
import { isAbsoluteRef } from '../utils/refs';
import { getPlatform } from '../platform';
import { chartTextFields, checkTextsSafe, TEXT_SAFETY_SCENES, type TextSafetyField } from '../utils/textSafety';
import { decodeLc1 } from '../formats/lc1';
import {
  LMS1_MIME,
  isLc1File,
  isLc1Text,
  isLms1File,
  lc1TextToJson,
  normalizeLms1File,
} from '../utils/formatImport';

const AUDIO_EXT = ['mp3', 'ogg', 'wav', 'm4a', 'flac', 'webm', 'aac'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
const CHART_EXT = ['json', 'chart', 'lc1'];
const SYNTH_SCORE_EXT = ['lms1'];

// 歌曲目录约定命名（与 update-beatmaps.mjs / info.json 文档一致）。
const CONV_AUDIO = 'base.mp3';
const CONV_COVER_RE = /^cover\.(jpg|jpeg|png|webp)$/i;
const CONV_BG_IMAGE_RE = /^bg\.(jpg|jpeg|png|webp)$/i;
const CONV_BG_VIDEO_RE = /^bga\.(mp4|webm)$/i;
const CONV_CHART_RE = /^\d+\.json$/;
const DIFFICULTY_NAMES = ['Easy', 'Normal', 'Hard', 'Insane', 'Another'];

const IGNORED_BASENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

/** 规范化 ZIP 路径并过滤目录占位条目与 macOS / Windows 系统垃圾文件。 */
function normalizeZipEntries(files: Record<string, Uint8Array>): ZipEntry[] {
  const out: ZipEntry[] = [];
  for (const [rawName, data] of Object.entries(files)) {
    const clean = rawName.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!clean || clean.endsWith('/')) continue;
    const parts = clean.split('/').filter(Boolean);
    if (parts.length === 0) continue;
    if (parts.some((p) => p.toLowerCase() === '__macosx')) continue;
    const base = parts[parts.length - 1];
    if (base.startsWith('._') || IGNORED_BASENAMES.has(base.toLowerCase())) continue;
    out.push({ name: parts.join('/'), data });
  }
  return out;
}

/** 如果所有条目共享同一顶层目录，则剥离这层前缀，同时保留原始顶层目录名。 */
function stripSingleRootDir(entries: ZipEntry[]): { entries: ZipEntry[]; strippedRoot?: string } {
  if (!entries.length) return { entries };
  const firstSlash = entries[0].name.indexOf('/');
  if (firstSlash <= 0) return { entries };
  const candidate = entries[0].name.slice(0, firstSlash);
  const prefix = `${candidate}/`;
  if (!entries.every((e) => e.name.startsWith(prefix))) return { entries };
  return {
    entries: entries.map((e) => ({ name: e.name.slice(prefix.length), data: e.data })),
    strippedRoot: candidate,
  };
}

// ---- Robustness limits ----
const MAX_SONGS_PER_IMPORT = 200;
const MAX_LOOSE_FILES = 50;
const MAX_ZIP_BYTES = 600 * 1024 * 1024; // 600MB
const ALLOWED_LOOSE_EXT = [...CHART_EXT, ...AUDIO_EXT, ...SYNTH_SCORE_EXT, ...IMAGE_EXT];

type TranslateFn = (key: string, params?: Record<string, string>) => string;

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

function mimeFromExt(ext: string): string {
  if (AUDIO_EXT.includes(ext)) return `audio/${ext === 'mp3' ? 'mpeg' : ext}`;
  if (IMAGE_EXT.includes(ext)) return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  if (ext === 'json' || ext === 'chart' || ext === 'lc1') return 'application/json';
  if (ext === 'lms1') return LMS1_MIME;
  return 'application/octet-stream';
}

function unzipAsync(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(data, (err, files) => (err ? reject(err) : resolve(files)));
  });
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

interface ChartMeta {
  title?: string;
  artist?: string;
  bpm?: number;
  difficulty?: string;
  accentColor?: string;
  noteCount?: number;
}

/**
 * 将 metadata.difficulty 解析为纯难度名 + 等级数字：
 *  - 字符串形如 "Hard Lv.6" → { name: 'Hard', level: 6 }
 *  - 纯字符串 "Hard"（未显式使用 Lv.x 格式）→ { name: 'Hard' }（不解析等级，不显示 Lv.）
 *  - 数字只作为整体难度名，不再单独解析为等级
 *  - 空 / 未定义 → { name: 'NORMAL' }
 * 这是修复“把整段难度数据当难度名并补上 Lv.1”的核心逻辑。
 */
export function resolveDifficulty(raw: unknown): { name: string; level?: number } {
  if (typeof raw === 'number') {
    return { name: String(raw) };
  }
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { name: 'NORMAL' };
  const m = s.match(/\s*[Ll]v\.?\s*(\d+(?:\.\d+)?)\s*$/);
  if (m) {
    return { name: s.slice(0, m.index).trim() || 'NORMAL', level: Number(m[1]) };
  }
  return { name: s };
}

export function parseChartMeta(text: string): ChartMeta | null {
  try {
    let obj: Record<string, unknown> & {
      metadata?: Record<string, unknown>;
      notes?: unknown[];
      noteCount?: number;
      bgScheme?: Record<string, unknown>;
    };
    if (/^\s*#LC1(?:\r?\n|$)/.test(text)) {
      const charts = decodeLc1(text);
      obj = charts[Object.keys(charts)[0]] as typeof obj;
    } else {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      obj = parsed as typeof obj;
      if (!Array.isArray(obj.notes) && typeof obj.noteCount !== 'number') return null;
    }
    const meta = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, unknown>;
    const notes = Array.isArray(obj.notes) ? obj.notes.length : typeof obj.noteCount === 'number' ? obj.noteCount : 0;
    const metaBg = meta.bgScheme && typeof meta.bgScheme === 'object' ? (meta.bgScheme as Record<string, unknown>) : undefined;
    const accentColor = (obj.bgScheme?.accentColor ?? metaBg?.accentColor ?? meta.color) as string | undefined;
    return {
      title: typeof meta.title === 'string' ? meta.title : undefined,
      artist: typeof meta.artist === 'string' ? meta.artist : undefined,
      bpm: typeof meta.bpm === 'number' ? meta.bpm : undefined,
      difficulty: typeof meta.difficulty === 'string' || typeof meta.difficulty === 'number' ? String(meta.difficulty) : undefined,
      accentColor,
      noteCount: notes,
    };
  } catch {
    return null;
  }
}

/** 检查 JSON 文本是否可能是谱面（要求包含 notes 数组或 noteCount 数字，避免把 config.json 当成谱面）。 */
function isLikelyChartJson(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return Array.isArray(parsed.notes) || typeof parsed.noteCount === 'number';
  } catch {
    return false;
  }
}

/** 编辑器导入用的只读 zip 候选项：不写 idb，由调用方决定加载哪一个。 */
export interface ZipImportCandidate {
  chartPath: string;
  label: string;
  meta: ChartMeta | null;
  chartData: Uint8Array;
  audioPath?: string;
  audioName?: string;
  audioData?: Uint8Array;
}

export interface ZipInspection {
  candidates: ZipImportCandidate[];
  entryNames: string[];
}

function pickGroupAudio(
  group: GroupedSong,
  filesByName?: Record<string, Uint8Array>,
  explicitRef?: unknown,
): ZipEntry | undefined {
  if (typeof explicitRef === 'string' && explicitRef && !isAbsoluteRef(explicitRef)) {
    const clean = explicitRef.replace(/^\.?\//, '');
    const explicitPath = group.folder ? `${group.folder}/${clean}` : clean;
    if (filesByName?.[explicitPath]) {
      return { name: explicitPath, data: filesByName[explicitPath] };
    }
    const lowerClean = clean.toLowerCase();
    const matched = group.entries.find((e) => tailName(group, e.name).toLowerCase() === lowerClean);
    if (matched) return matched;
  }
  const realAudio = group.entries
    .filter((e) => {
      const tail = tailName(group, e.name);
      // 排除 bga.webm 等背景视频，避免缺音频时把视频误认成音轨
      if (CONV_BG_VIDEO_RE.test(tail)) return false;
      return AUDIO_EXT.includes(extOf(tail));
    })
    .sort((a, b) => {
      const ar = tailName(group, a.name).toLowerCase() === CONV_AUDIO ? 0 : 1;
      const br = tailName(group, b.name).toLowerCase() === CONV_AUDIO ? 0 : 1;
      return ar - br || a.name.localeCompare(b.name);
    });
  if (realAudio[0]) return realAudio[0];

  const synthScores = group.entries
    .filter((e) => SYNTH_SCORE_EXT.includes(extOf(tailName(group, e.name))))
    .sort((a, b) => {
      const at = tailName(group, a.name).toLowerCase();
      const bt = tailName(group, b.name).toLowerCase();
      const ar = at === 'base.lms1' || at === 'score.lms1' ? 0 : 1;
      const br = bt === 'base.lms1' || bt === 'score.lms1' ? 0 : 1;
      return ar - br || a.name.localeCompare(b.name);
    });
  return synthScores[0];
}

function findGroupEntry(group: GroupedSong, relPath: unknown): ZipEntry | undefined {
  if (typeof relPath !== 'string' || !relPath || isAbsoluteRef(relPath)) return undefined;
  const clean = relPath.replace(/^\.?\//, '').toLowerCase();
  return group.entries.find((e) => tailName(group, e.name).toLowerCase() === clean);
}

/** 从歌曲目录拾取可识别的谱面条目：优先 N.json / *.lc1，缺省时兜底合法的直属 .json / .chart。 */
function pickGroupChartEntries(group: GroupedSong): ZipEntry[] {
  const direct = group.entries.filter((e) => !tailName(group, e.name).includes('/'));
  const primary = direct
    .filter((e) => {
      const tail = tailName(group, e.name);
      return CONV_CHART_RE.test(tail) || extOf(tail) === 'lc1';
    })
    .sort((a, b) => tailName(group, a.name).localeCompare(tailName(group, b.name), undefined, { numeric: true }));
  if (primary.length > 0) return primary;

  const decoder = new TextDecoder();
  return direct
    .filter((e) => {
      const tail = tailName(group, e.name);
      const lower = tail.toLowerCase();
      if (lower === 'info.json' || lower === 'beatmaps.json') return false;
      const ext = extOf(tail);
      if (ext !== 'json' && ext !== 'chart') return false;
      const text = decoder.decode(e.data);
      return (isLikelyChartJson(text) || isLc1Text(text)) && !!parseChartMeta(text);
    })
    .sort((a, b) => tailName(group, a.name).localeCompare(tailName(group, b.name), undefined, { numeric: true }));
}

function isSongLeafDir(folder: string, directEntries: ZipEntry[]): boolean {
  if (directEntries.some((e) => baseOf(e.name).toLowerCase() === 'info.json')) return true;
  if (directEntries.some((e) => {
    const base = baseOf(e.name);
    return CONV_CHART_RE.test(base) || extOf(base) === 'lc1';
  })) {
    return true;
  }
  const decoder = new TextDecoder();
  for (const e of directEntries) {
    const base = baseOf(e.name);
    const lower = base.toLowerCase();
    if (lower === 'info.json' || lower === 'beatmaps.json') continue;
    const ext = extOf(base);
    if (ext !== 'json' && ext !== 'chart') continue;
    const text = decoder.decode(e.data);
    if ((isLikelyChartJson(text) || isLc1Text(text)) && parseChartMeta(text)) return true;
  }
  void folder;
  return false;
}

function dirOf(name: string): string {
  const i = name.lastIndexOf('/');
  return i >= 0 ? name.slice(0, i) : '';
}

function baseOf(name: string): string {
  const i = name.lastIndexOf('/');
  return i >= 0 ? name.slice(i + 1) : name;
}

/** 递归收集所有歌曲叶目录（兼容任意嵌套层级，且保留原始条目路径）。 */
function collectSongLeafGroups(entries: ZipEntry[]): GroupedSong[] {
  const out: GroupedSong[] = [];

  const walk = (folder: string, scoped: ZipEntry[]) => {
    const direct = scoped.filter((e) => dirOf(e.name) === folder);
    if (isSongLeafDir(folder, direct)) {
      out.push({ folder, entries: scoped });
      return;
    }
    const prefix = folder ? `${folder}/` : '';
    const subMap = new Map<string, ZipEntry[]>();
    for (const e of scoped) {
      if (dirOf(e.name) === folder) continue;
      const rel = prefix ? e.name.slice(prefix.length) : e.name;
      const slash = rel.indexOf('/');
      if (slash < 0) continue;
      const subName = rel.slice(0, slash);
      const subFolder = prefix ? `${prefix}${subName}` : subName;
      if (!subMap.has(subFolder)) subMap.set(subFolder, []);
      subMap.get(subFolder)!.push(e);
    }
    const subFolders = Array.from(subMap.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    for (const sf of subFolders) {
      walk(sf, subMap.get(sf)!);
    }
  };

  walk('', entries);
  return out;
}

/** 只读列出 zip 内可导入的谱面/音频候选，供编辑器弹窗选择。 */
export async function inspectZip(file: File): Promise<ZipInspection> {
  const rawFiles = await unzipAsync(new Uint8Array(await file.arrayBuffer()));
  const entries = normalizeZipEntries(rawFiles);
  const entryNames = entries.map((e) => e.name);
  const filesByName: Record<string, Uint8Array> = Object.fromEntries(entries.map((e) => [e.name, e.data]));
  const groups = collectSongLeafGroups(entries);
  const candidates: ZipImportCandidate[] = [];

  for (const group of groups) {
    const infoEntry = findByName(group, 'info.json');
    let info: Record<string, unknown> | null = null;
    if (infoEntry) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(infoEntry.data));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          info = parsed as Record<string, unknown>;
        }
      } catch {
        info = null;
      }
    }
    const pairs: Array<{ chartPath: string; data: Uint8Array; diffName?: string; level?: number }> = [];
    if (Array.isArray(info?.difficulties)) {
      for (const rawDiff of info.difficulties as unknown[]) {
        const d = (rawDiff && typeof rawDiff === 'object' ? rawDiff : {}) as Record<string, unknown>;
        const matched = findGroupEntry(group, d.chartFile);
        if (matched) {
          const rawName = typeof d.name === 'string' && d.name ? d.name : d.difficulty;
          const diff = resolveDifficulty(rawName);
          pairs.push({
            chartPath: matched.name,
            data: matched.data,
            diffName: diff.name,
            level: typeof d.level === 'number' ? d.level : diff.level,
          });
        }
      }
    }
    if (pairs.length === 0) {
      for (const ce of pickGroupChartEntries(group)) {
        pairs.push({ chartPath: ce.name, data: ce.data });
      }
    }

    for (const pair of pairs) {
      const chartData = pair.data;
      const meta = parseChartMeta(new TextDecoder().decode(chartData));
      const audio = pickGroupAudio(group, filesByName, info?.audio);
      const diffLabel = pair.diffName || resolveDifficulty(meta?.difficulty).name;
      const level = pair.level ?? resolveDifficulty(meta?.difficulty).level;
      candidates.push({
        chartPath: pair.chartPath,
        label: [group.folder && groups.length > 1 ? group.folder : '', `${meta?.title || 'Untitled'} · ${diffLabel}${level != null ? ` Lv.${level}` : ''}`]
          .filter(Boolean).join(' / '),
        meta,
        chartData,
        audioPath: audio?.name,
        audioName: audio?.name.split('/').pop(),
        audioData: audio?.data,
      });
    }
  }
  return { candidates, entryNames };
}

interface GroupedSong {
  folder: string;
  entries: ZipEntry[];
}

function tailName(group: GroupedSong, fullName: string): string {
  return group.folder ? fullName.slice(group.folder.length + 1) : fullName;
}

/** 按歌曲目录内的相对文件名（大小写不敏感）找条目。 */
function findByName(group: GroupedSong, lowerName: string): ZipEntry | undefined {
  return group.entries.find((e) => tailName(group, e.name).toLowerCase() === lowerName);
}

/** 按正则查找目录内直属文件，并用规则偏好（如 jpg > jpeg > png > webp）稳定排序。 */
function findDirectByRegex(entries: ZipEntry[], re: RegExp, folder = ''): ZipEntry | undefined {
  const prefix = folder ? `${folder}/` : '';
  const hits = entries.filter((e) => {
    const rel = prefix ? (e.name.startsWith(prefix) ? e.name.slice(prefix.length) : '') : e.name;
    return rel && !rel.includes('/') && re.test(rel);
  });
  if (!hits.length) return undefined;
  const rank = (name: string) => {
    const ext = extOf(name);
    if (ext === 'jpg' || ext === 'mp4') return 0;
    if (ext === 'jpeg') return 1;
    if (ext === 'png') return 2;
    if (ext === 'webp' || ext === 'webm') return 3;
    return 4;
  };
  hits.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  return hits[0];
}

/** 把组内条目存进 idb，返回 idb:// 引用。 */
async function storeEntry(entry: ZipEntry): Promise<string> {
  return storeFileDedup(
    new File([entry.data as unknown as BlobPart], entry.name, { type: mimeFromExt(extOf(entry.name)) }),
  );
}

/** 谱面条目入库：若是 `.lc1`（扩展名或 `#LC1` 头），自动转为标准 JSON 后入库。 */
async function storeChartEntry(entry: ZipEntry): Promise<string> {
  const rawText = new TextDecoder().decode(entry.data);
  if (extOf(entry.name) === 'lc1' || isLc1Text(rawText)) {
    const json = lc1TextToJson(rawText);
    const jsonName = /\.lc1$/i.test(entry.name) ? entry.name.replace(/\.lc1$/i, '.json') : `${entry.name}.json`;
    return storeFileDedup(new File([json], jsonName, { type: 'application/json' }));
  }
  return storeEntry(entry);
}

/**
 * 约定缺省：与故事板（如 `story.js`）**同目录**的额外 `.json`（排除 `info.json`、`beatmaps.json` 与谱面本身）。
 * 显式 `assets` 声明时不用这个。
 */
function conventionalAssetEntries(
  group: GroupedSong,
  storyboardRel: string,
  usedChartRels?: Set<string>,
): ZipEntry[] {
  const sbDir = (() => {
    const sb = storyboardRel
      ? group.entries.find((e) => tailName(group, e.name).toLowerCase() === storyboardRel.toLowerCase())
      : findByName(group, 'story.js');
    if (!sb) return '';
    const n = tailName(group, sb.name);
    const i = n.lastIndexOf('/');
    return i >= 0 ? n.slice(0, i + 1) : '';
  })();
  return group.entries.filter((e) => {
    const rel = tailName(group, e.name);
    if (sbDir) {
      if (!rel.startsWith(sbDir)) return false;
      const inSbDir = rel.slice(sbDir.length);
      if (!/^[^/]+\.json$/i.test(inSbDir)) return false;
    } else if (!/^[^/]+\.json$/i.test(rel)) {
      return false;
    }
    const lower = rel.toLowerCase();
    if (lower === 'info.json' || lower === 'beatmaps.json') return false;
    if (CONV_CHART_RE.test(baseOf(lower)) || usedChartRels?.has(lower)) return false;
    return true;
  });
}

/**
 * 故事板外部资源 → `相对路径 → idb:// 引用` 的部分字段（可直接展开进 SongItem）。
 *
 * 规则：
 * - `info.json` 的 `assets: [...]` **显式声明为准**；
 * - 未声明（或声明为空）时，**仅当存在 `storyboard`** 才回落扫描同目录额外 `.json`（排除 info.json、beatmaps.json 与谱面）。
 */
async function extraAssetsSuffix(
  group: GroupedSong,
  declared: unknown,
  storyboardRef: string,
  storyboardRel = '',
  usedChartRels?: Set<string>,
): Promise<{ assets?: Record<string, string> }> {
  const list = Array.isArray(declared)
    ? (declared as unknown[]).filter((v): v is string => typeof v === 'string' && !!v)
    : [];
  if (!list.length && !storyboardRef) return {};
  const entries = list.length
    ? // 显式声明：按声明的相对路径在组内找条目
      (list
        .map((rel) => {
          const clean = rel.replace(/^\.?\//, '').toLowerCase();
          return group.entries.find((e) => tailName(group, e.name).toLowerCase() === clean);
        })
        .filter((e): e is ZipEntry => !!e))
    : conventionalAssetEntries(group, storyboardRel, usedChartRels);
  const assets: Record<string, string> = {};
  for (const e of entries) {
    const rel = tailName(group, e.name);
    const lower = rel.toLowerCase();
    if (lower === 'info.json' || lower === 'beatmaps.json') continue;
    if (list.length === 0 && (CONV_CHART_RE.test(baseOf(lower)) || usedChartRels?.has(lower))) continue;
    const ref = await storeEntry(e);
    if (ref) assets[rel] = ref;
  }
  return Object.keys(assets).length ? { assets } : {};
}

/**
 * 按 info.json / 约定命名里相对歌曲目录的路径 → 组内条目的 idb:// 引用。
 * 远程地址（http/blob/idb）原样保留；找不到返回 ''。
 */
async function resolveGroupRef(group: GroupedSong, relPath: string): Promise<string> {
  if (!relPath) return '';
  if (/^(https?:|blob:|idb:)/i.test(relPath)) return relPath;
  const entry = findGroupEntry(group, relPath);
  return entry ? storeEntry(entry) : '';
}

async function resolveGroupChartRef(
  group: GroupedSong,
  relPath: string,
): Promise<{ ref: string; entry?: ZipEntry }> {
  if (!relPath) return { ref: '' };
  if (/^(https?:|blob:|idb:)/i.test(relPath)) return { ref: relPath };
  const entry = findGroupEntry(group, relPath);
  if (!entry) return { ref: '' };
  return { ref: await storeChartEntry(entry), entry };
}

/**
 * 按 info.json 构建歌曲（格式与 beatmaps.json 的 "type":"song" 条目类似，
 * 路径相对歌曲目录）。无有效难度时返回 null（调用方回落约定命名）。
 */
async function buildSongFromInfo(group: GroupedSong, info: Record<string, unknown>, fallbackTitle: string): Promise<SongItem | null> {
  const rel = (v: unknown): string => (typeof v === 'string' && v ? v : '');
  const diffArr = Array.isArray(info.difficulties) ? (info.difficulties as unknown[]) : [];
  const difficulties: DifficultyEntry[] = [];
  const usedChartRels = new Set<string>();
  const decoder = new TextDecoder();

  for (let i = 0; i < diffArr.length; i++) {
    const d = (diffArr[i] ?? {}) as Record<string, unknown>;
    let resolved: { ref: string; entry?: ZipEntry };
    try {
      resolved = await resolveGroupChartRef(group, rel(d.chartFile));
    } catch {
      continue;
    }
    if (!resolved.ref) continue;
    let parsedMeta: ChartMeta | null = null;
    if (resolved.entry) {
      usedChartRels.add(tailName(group, resolved.entry.name).toLowerCase());
      parsedMeta = parseChartMeta(decoder.decode(resolved.entry.data));
    }
    const rawDiffLabel = typeof d.name === 'string' && d.name ? d.name : d.difficulty;
    const dmeta = resolveDifficulty(rawDiffLabel);
    const level = typeof d.level === 'number' ? (d.level as number) : dmeta.level;
    const noteCount = typeof d.noteCount === 'number' ? (d.noteCount as number) : parsedMeta?.noteCount;
    difficulties.push({
      name: dmeta.name && dmeta.name !== 'NORMAL' ? dmeta.name : typeof d.name === 'string' && d.name ? d.name : DIFFICULTY_NAMES[i] || `D${i + 1}`,
      ...(typeof level === 'number' ? { level } : {}),
      chartFile: resolved.ref,
      ...(typeof noteCount === 'number' ? { noteCount } : {}),
    });
  }
  if (!difficulties.length) return null;

  const fallbackAudioEntry = pickGroupAudio(group);
  const storyboardRel = rel(info.storyboard);
  const [explicitAudioRef, coverRef, bgImageRef, bgVideoRef, storyboardRef] = await Promise.all([
    resolveGroupRef(group, rel(info.audio)),
    resolveGroupRef(group, rel(info.cover)),
    resolveGroupRef(group, rel(info.bgImage)),
    resolveGroupRef(group, rel(info.bgVideo)),
    resolveGroupRef(group, storyboardRel),
  ]);
  const audioRef = explicitAudioRef || (fallbackAudioEntry ? await storeEntry(fallbackAudioEntry) : '');

  return {
    type: 'song',
    id: generateId('song'),
    title: typeof info.title === 'string' && info.title ? info.title : fallbackTitle,
    artist: typeof info.artist === 'string' ? info.artist : '',
    bpm: typeof info.bpm === 'number' ? (info.bpm as number) : 120,
    cover: coverRef,
    accentColor: typeof info.accentColor === 'string' ? info.accentColor : undefined,
    audio: audioRef,
    ...(bgImageRef ? { bgImage: bgImageRef } : {}),
    ...(bgVideoRef ? { bgVideo: bgVideoRef } : {}),
    ...(storyboardRef ? { storyboard: storyboardRef } : {}),
    ...(await extraAssetsSuffix(group, info.assets, storyboardRef, storyboardRel, usedChartRels)),
    basePath: '',
    difficulties,
  };
}

/**
 * 按约定命名构建歌曲：info.json 优先，否则 base.mp3/.lms1 + cover.{jpg,png,webp} + N.json/.lc1 + bg.* + bga.*。
 * 无可用谱面（且 info.json 无有效难度）时返回 null。
 */
async function buildSong(group: GroupedSong, fallbackTitle: string): Promise<SongItem | null> {
  // info.json 优先
  const infoEntry = findByName(group, 'info.json');
  if (infoEntry) {
    try {
      const info = JSON.parse(new TextDecoder().decode(infoEntry.data));
      if (info && typeof info === 'object' && !Array.isArray(info)) {
        const song = await buildSongFromInfo(group, info as Record<string, unknown>, fallbackTitle);
        if (song) return song;
      }
    } catch {
      /* 解析失败回落约定命名 */
    }
  }

  const chartEntries = pickGroupChartEntries(group);
  if (!chartEntries.length) return null;

  // 真音频优先（base.mp3 > 其它真音频）；无真音频时回退 .lms1
  const audio = pickGroupAudio(group);
  const cover = findDirectByRegex(group.entries, CONV_COVER_RE, group.folder);
  const bgImage = findDirectByRegex(group.entries, CONV_BG_IMAGE_RE, group.folder);
  const bgVideo = findDirectByRegex(group.entries, CONV_BG_VIDEO_RE, group.folder);
  const storyboard = findByName(group, 'story.js');

  const difficulties: DifficultyEntry[] = [];
  const usedChartRels = new Set<string>();
  let firstMeta: ChartMeta | null = null;
  const decoder = new TextDecoder();

  for (let i = 0; i < chartEntries.length; i++) {
    const ce = chartEntries[i];
    const text = decoder.decode(ce.data);
    const meta = parseChartMeta(text);
    if (!meta) continue;
    if (!firstMeta) firstMeta = meta;
    let ref: string;
    try {
      ref = await storeChartEntry(ce);
    } catch {
      continue;
    }
    usedChartRels.add(tailName(group, ce.name).toLowerCase());
    const d = resolveDifficulty(meta.difficulty);
    difficulties.push({
      name: d.name && d.name !== 'NORMAL' ? d.name : DIFFICULTY_NAMES[i] || `D${i + 1}`,
      level: d.level,
      chartFile: ref,
      noteCount: meta.noteCount,
    });
  }
  if (!difficulties.length) return null;

  const audioRef = audio ? await storeEntry(audio) : '';
  const coverRef = cover ? await storeEntry(cover) : '';
  const bgImageRef = bgImage ? await storeEntry(bgImage) : '';
  const bgVideoRef = bgVideo ? await storeEntry(bgVideo) : '';
  const storyboardRef = storyboard ? await storeEntry(storyboard) : '';

  return {
    type: 'song',
    id: generateId('song'),
    title: firstMeta?.title || fallbackTitle,
    artist: firstMeta?.artist || '',
    bpm: firstMeta?.bpm || 120,
    cover: coverRef,
    accentColor: firstMeta?.accentColor || '#22d3ee',
    audio: audioRef,
    ...(bgImageRef ? { bgImage: bgImageRef } : {}),
    ...(bgVideoRef ? { bgVideo: bgVideoRef } : {}),
    ...(storyboardRef ? { storyboard: storyboardRef } : {}),
    ...(await extraAssetsSuffix(group, undefined, storyboardRef, storyboard ? 'story.js' : '', usedChartRels)),
    basePath: '',
    difficulties,
  };
}

export interface ZipImportResult {
  /** 顶层导入结果：单曲 ZIP 为 [SongItem]，专辑/服务器 ZIP 为 [AlbumItem, ...]。 */
  items: BeatmapItem[];
  songCount: number;
  albumCount: number;
  difficultyCount: number;
  /** Non-fatal issues encountered while importing (skipped folders, missing audio, etc.). */
  warnings?: string[];
}

export interface ChartMetaLite {
  difficulty?: string;
  level?: number;
  noteCount?: number;
}

function findEntryInMaps(
  raw: string,
  entryMap: Map<string, ZipEntry>,
  lowerEntryMap: Map<string, ZipEntry>,
): ZipEntry | undefined {
  const clean = raw.replace(/^\.?\//, '').replace(/^\/+/, '');
  return entryMap.get(clean) ?? lowerEntryMap.get(clean.toLowerCase());
}

/** 将 beatmaps.json 中的相对文件路径解析为 zip 内对应文件的 idb:// 引用。 */
async function resolveZipFileRef(
  raw: unknown,
  entryMap: Map<string, ZipEntry>,
  lowerEntryMap: Map<string, ZipEntry>,
  convertLc1 = false,
): Promise<{ ref: string; entry?: ZipEntry }> {
  if (typeof raw !== 'string' || !raw) return { ref: '' };
  if (isAbsoluteRef(raw)) return { ref: raw };
  const entry = findEntryInMaps(raw, entryMap, lowerEntryMap);
  if (!entry) return { ref: '' };
  if (convertLc1) return { ref: await storeChartEntry(entry), entry };
  const ext = extOf(entry.name);
  const file = new File([entry.data as unknown as BlobPart], entry.name, { type: mimeFromExt(ext) });
  return { ref: await storeFileDedup(file), entry };
}

function firstAlbumAccent(nodes: BeatmapItem[]): string {
  for (const n of nodes) {
    if (n.accentColor) return n.accentColor;
    if (n.type === 'album') {
      const nested = firstAlbumAccent(n.songs);
      if (nested) return nested;
    }
  }
  return '';
}

function firstCoverInNodes(nodes: BeatmapItem[]): string {
  for (const n of nodes) {
    if (n.cover) return n.cover;
    if (n.type === 'album') {
      const nested = firstCoverInNodes(n.songs);
      if (nested) return nested;
    }
  }
  return '';
}

function countImportTree(items: BeatmapItem[]): { songCount: number; albumCount: number; difficultyCount: number } {
  let songCount = 0;
  let albumCount = 0;
  let difficultyCount = 0;
  const walk = (n: BeatmapItem) => {
    if (n.type === 'song') {
      songCount++;
      difficultyCount += n.difficulties.length;
    } else {
      albumCount++;
      n.songs.forEach(walk);
    }
  };
  items.forEach(walk);
  return { songCount, albumCount, difficultyCount };
}

/** 将 beatmaps.json 的任意结构规整为本地 BeatmapItem 树，文件引用落到 idb（全部重新分配本地 ID 防止碰撞）。 */
async function normalizeZipManifest(
  raw: unknown,
  entries: ZipEntry[],
  entryMap: Map<string, ZipEntry>,
  lowerEntryMap: Map<string, ZipEntry>,
): Promise<BeatmapItem[]> {
  const asStr = (v: unknown): string => (typeof v === 'string' ? v : '');
  const decoder = new TextDecoder();

  const normDifficulty = async (
    d: unknown,
    usedChartPaths: Set<string>,
  ): Promise<DifficultyEntry | null> => {
    const o = (d ?? {}) as Record<string, unknown>;
    const resolved = await resolveZipFileRef(o.chartFile, entryMap, lowerEntryMap, true);
    if (!resolved.ref) return null;
    let parsedMeta: ChartMeta | null = null;
    if (resolved.entry) {
      usedChartPaths.add(resolved.entry.name.toLowerCase());
      parsedMeta = parseChartMeta(decoder.decode(resolved.entry.data));
    }
    const noteCount = typeof o.noteCount === 'number' ? (o.noteCount as number) : parsedMeta?.noteCount;
    return {
      name: asStr(o.name) || 'Normal',
      level: typeof o.level === 'number' ? (o.level as number) : undefined,
      chartFile: resolved.ref,
      ...(typeof noteCount === 'number' ? { noteCount } : {}),
    };
  };

  const normSong = async (o: Record<string, unknown>): Promise<SongItem | null> => {
    const rawDiffs = Array.isArray(o.difficulties) ? (o.difficulties as unknown[]) : [];
    const usedChartPaths = new Set<string>();
    const [coverRes, audioRes, bgImageRes, bgVideoRes, storyboardRes, diffResults] = await Promise.all([
      resolveZipFileRef(o.cover, entryMap, lowerEntryMap),
      resolveZipFileRef(o.audio, entryMap, lowerEntryMap),
      resolveZipFileRef(o.bgImage, entryMap, lowerEntryMap),
      resolveZipFileRef(o.bgVideo, entryMap, lowerEntryMap),
      resolveZipFileRef(o.storyboard, entryMap, lowerEntryMap),
      Promise.all(rawDiffs.map((d) => normDifficulty(d, usedChartPaths))),
    ]);
    const difficulties = diffResults.filter((d): d is DifficultyEntry => d !== null);
    if (!asStr(o.id) && difficulties.length === 0) return null;

    // 故事板外部资源：显式声明优先；缺省仅在存在 storyboard 时扫描“该歌曲目录直属”的额外 .json。
    let assets: Record<string, string> | undefined;
    if (o.assets && typeof o.assets === 'object' && !Array.isArray(o.assets)) {
      assets = {};
      for (const [rel, v] of Object.entries(o.assets as Record<string, unknown>)) {
        const res = await resolveZipFileRef(v, entryMap, lowerEntryMap);
        if (res.ref) assets[rel] = res.ref;
      }
      if (!Object.keys(assets).length) assets = undefined;
    } else if (Array.isArray(o.assets)) {
      assets = {};
      const songDirPrefix = (() => {
        const bp = asStr(o.basePath).replace(/^\.?\//, '').replace(/^\/+|\/+$/g, '');
        if (bp) return `${bp}/`;
        const hint = asStr(o.storyboard) || asStr(o.audio);
        const dir = dirOf(hint.replace(/^\.?\//, ''));
        return dir ? `${dir}/` : '';
      })();
      for (const item of o.assets as unknown[]) {
        if (typeof item !== 'string' || !item) continue;
        const relClean = item.replace(/^\.?\//, '');
        const res = await resolveZipFileRef(`${songDirPrefix}${relClean}`, entryMap, lowerEntryMap);
        const directRes = res.ref ? res : await resolveZipFileRef(relClean, entryMap, lowerEntryMap);
        if (directRes.ref) assets[relClean] = directRes.ref;
      }
      if (!Object.keys(assets).length) assets = undefined;
    } else if (storyboardRes.ref) {
      const songDir = (() => {
        const bp = asStr(o.basePath).replace(/^\.?\//, '').replace(/^\/+|\/+$/g, '');
        if (bp) return bp;
        if (storyboardRes.entry) return dirOf(storyboardRes.entry.name);
        if (audioRes.entry) return dirOf(audioRes.entry.name);
        const firstChart = Array.from(usedChartPaths)[0];
        return firstChart ? dirOf(firstChart) : '';
      })();
      const sbDir = storyboardRes.entry ? dirOf(storyboardRes.entry.name) : songDir;
      const prefix = sbDir ? `${sbDir}/` : '';
      const picked = entries.filter((e) => {
        if (prefix && !e.name.startsWith(prefix)) return false;
        const rel = prefix ? e.name.slice(prefix.length) : e.name;
        if (!/^[^/]+\.json$/i.test(rel)) return false;
        const baseLower = rel.toLowerCase();
        if (baseLower === 'info.json' || baseLower === 'beatmaps.json') return false;
        if (CONV_CHART_RE.test(baseLower) || usedChartPaths.has(e.name.toLowerCase())) return false;
        return true;
      });
      if (picked.length) {
        assets = {};
        for (const e of picked) {
          const ref = await storeEntry(e);
          const rel = prefix ? e.name.slice(prefix.length) : e.name;
          if (ref) assets[rel] = ref;
        }
        if (!Object.keys(assets).length) assets = undefined;
      }
    }

    return {
      type: 'song',
      id: generateId('song'),
      title: asStr(o.title) || '未命名',
      artist: asStr(o.artist),
      bpm: typeof o.bpm === 'number' ? (o.bpm as number) : 0,
      cover: coverRes.ref,
      accentColor: asStr(o.accentColor) || undefined,
      audio: audioRes.ref,
      ...(bgImageRes.ref ? { bgImage: bgImageRes.ref } : {}),
      ...(bgVideoRes.ref ? { bgVideo: bgVideoRes.ref } : {}),
      ...(storyboardRes.ref ? { storyboard: storyboardRes.ref } : {}),
      ...(assets ? { assets } : {}),
      basePath: '',
      difficulties,
    };
  };

  const normNode = async (rawNode: unknown): Promise<BeatmapItem | null> => {
    if (!rawNode || typeof rawNode !== 'object') return null;
    const o = rawNode as Record<string, unknown>;
    const explicit = asStr(o.type);
    const childrenArr = Array.isArray(o.songs) ? (o.songs as unknown[]) : [];
    const looksLikeSong =
      Array.isArray(o.difficulties) || typeof o.audio === 'string' || typeof o.bpm === 'number';
    const isAlbum = explicit === 'album' || (childrenArr.length > 0 && !looksLikeSong);
    if (explicit === 'song' || (!isAlbum && looksLikeSong)) {
      return normSong(o);
    }
    const children = (await Promise.all(childrenArr.map(normNode))).filter(
      (n): n is BeatmapItem => n !== null,
    );
    const coverRes = await resolveZipFileRef(o.cover, entryMap, lowerEntryMap);
    return {
      type: 'album',
      id: generateId('album'),
      title: asStr(o.title) || '未命名专辑',
      artist: asStr(o.artist),
      cover: coverRes.ref,
      accentColor: asStr(o.accentColor) || undefined,
      basePath: '',
      songs: children,
    };
  };

  const items: BeatmapItem[] = [];
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const arr = Array.isArray(o.items)
      ? (o.items as unknown[])
      : Array.isArray(raw)
        ? (raw as unknown[])
        : [];
    const norm = await Promise.all(arr.map(normNode));
    items.push(...(norm.filter((n): n is BeatmapItem => n !== null)));
  }
  return items;
}

function collectNodeTextFields(node: unknown, fields: TextSafetyField[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectNodeTextFields(item, fields);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.title === 'string') {
    fields.push({ text: obj.title, scene: TEXT_SAFETY_SCENES.songTitle, label: '标题' });
  }
  if (typeof obj.artist === 'string') {
    fields.push({ text: obj.artist, scene: TEXT_SAFETY_SCENES.artist, label: '作者' });
  }
  if (Array.isArray(obj.difficulties)) {
    for (const rawDiff of obj.difficulties) {
      const d = rawDiff && typeof rawDiff === 'object' ? (rawDiff as Record<string, unknown>) : null;
      if (d && typeof d.name === 'string') {
        fields.push({ text: d.name, scene: TEXT_SAFETY_SCENES.difficulty, label: '难度名' });
      }
    }
  }
  if (Array.isArray(obj.items)) collectNodeTextFields(obj.items, fields);
  if (Array.isArray(obj.songs)) collectNodeTextFields(obj.songs, fields);
}

/** 非输入框来源（ZIP / 散文件里的 JSON）也走同一个平台文本审核。 */
async function assertImportedTextsSafe(rawTexts: string[], t?: TranslateFn): Promise<void> {
  const fields: TextSafetyField[] = [];
  for (const rawText of rawTexts) {
    let raw: unknown;
    try { raw = JSON.parse(rawText); } catch { continue; }
    fields.push(...chartTextFields(raw));
    collectNodeTextFields(raw, fields);
  }
  const result = await checkTextsSafe(await getPlatform(), fields);
  if (!result.safe) throw new Error(result.reason || (t ? t('textSafety.rejected') : '内容安全审核未通过'));
}

export async function importZip(
  file: File,
  opts?: { targetAlbumId?: string | null; t?: TranslateFn },
): Promise<ZipImportResult> {
  const t = opts?.t;
  if (extOf(file.name) !== 'zip') {
    throw new Error(t ? t('import.errorNotZip') : '请选择 .zip 压缩包进行导入');
  }
  if (file.size > MAX_ZIP_BYTES) {
    throw new Error(t ? t('import.errorTooLarge') : '压缩包过大（上限 600MB）');
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const rawFiles = await unzipAsync(buffer);
  const cleanEntries = normalizeZipEntries(rawFiles);
  const { entries, strippedRoot } = stripSingleRootDir(cleanEntries);

  const safetyTexts: string[] = [];
  const decoder = new TextDecoder();
  for (const e of entries) {
    const ext = extOf(e.name);
    if (ext === 'json') {
      safetyTexts.push(decoder.decode(e.data));
    } else if (ext === 'lc1') {
      try {
        safetyTexts.push(lc1TextToJson(decoder.decode(e.data)));
      } catch {
        // 损坏的 .lc1 会在构建歌曲时被跳过，不在此阻塞整包。
      }
    }
  }
  await assertImportedTextsSafe(safetyTexts, t);

  const warnings: string[] = [];
  const zipBaseTitle = file.name.replace(/\.zip$/i, '') || 'Imported Pack';

  // 顶层（或单外层剥离后的）beatmaps.json：原样还原完整树（不额外包外壳）。
  const manifestEntry = entries.find((e) => e.name.toLowerCase() === 'beatmaps.json');
  if (manifestEntry) {
    try {
      const raw = JSON.parse(decoder.decode(manifestEntry.data));
      const entryMap = new Map(entries.map((e) => [e.name, e]));
      const lowerEntryMap = new Map(entries.map((e) => [e.name.toLowerCase(), e]));
      const items = await normalizeZipManifest(raw, entries, entryMap, lowerEntryMap);
      if (items.length) {
        const counts = countImportTree(items);
        return {
          items,
          songCount: counts.songCount,
          albumCount: counts.albumCount,
          difficultyCount: counts.difficultyCount,
          warnings: [],
        };
      }
      warnings.push(
        `「${file.name}」beatmaps.json 为空或结构无法识别，已按文件夹结构导入`,
      );
    } catch {
      warnings.push(
        `「${file.name}」beatmaps.json 解析失败，已按文件夹结构导入`,
      );
    }
  }

  // 无有效 beatmaps.json：递归扫描目录树（支持单曲叶目录与多层嵌套专辑）。
  const state = { count: 0, reachedLimit: false };

  const buildFolderItems = async (
    folder: string,
    scoped: ZipEntry[],
  ): Promise<{ children: BeatmapItem[]; rootCoverRef: string }> => {
    const direct = scoped.filter((e) => dirOf(e.name) === folder);
    if (isSongLeafDir(folder, direct)) {
      if (state.count >= MAX_SONGS_PER_IMPORT) {
        if (!state.reachedLimit) {
          state.reachedLimit = true;
          warnings.push(
            t ? t('import.warnTooMany', { max: String(MAX_SONGS_PER_IMPORT) }) : `超过单次导入上限（${MAX_SONGS_PER_IMPORT}）`,
          );
        }
        return { children: [], rootCoverRef: '' };
      }
      const fallbackTitle = folder ? baseOf(folder) : strippedRoot || zipBaseTitle;
      const song = await buildSong({ folder, entries: scoped }, fallbackTitle);
      if (!song) {
        warnings.push(
          t
            ? t('import.warnNoChart', { name: folder || strippedRoot || file.name })
            : `已跳过「${folder || strippedRoot || file.name}」：缺少可用谱面`,
        );
        return { children: [], rootCoverRef: '' };
      }
      if (!song.audio) {
        warnings.push(t ? t('import.warnNoAudio', { name: song.title }) : `「${song.title}」缺少音频文件（约定名 base.mp3）`);
      }
      state.count++;
      return { children: [song], rootCoverRef: '' };
    }

    const prefix = folder ? `${folder}/` : '';
    const subMap = new Map<string, ZipEntry[]>();
    for (const e of scoped) {
      if (dirOf(e.name) === folder) continue;
      const rel = prefix ? e.name.slice(prefix.length) : e.name;
      const slash = rel.indexOf('/');
      if (slash < 0) continue;
      const subName = rel.slice(0, slash);
      const subFolder = prefix ? `${prefix}${subName}` : subName;
      if (!subMap.has(subFolder)) subMap.set(subFolder, []);
      subMap.get(subFolder)!.push(e);
    }
    const subFolders = Array.from(subMap.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );

    const directCoverEntry = findDirectByRegex(scoped, CONV_COVER_RE, folder);
    const directCoverRef = directCoverEntry ? await storeEntry(directCoverEntry) : '';

    if (subFolders.length === 0) {
      if (folder || !directCoverRef) {
        warnings.push(
          t ? t('import.warnNoChart', { name: folder || file.name }) : `已跳过「${folder || file.name}」：缺少谱面文件`,
        );
      }
      return { children: [], rootCoverRef: directCoverRef };
    }

    const children: BeatmapItem[] = [];
    for (const sf of subFolders) {
      const subRes = await buildFolderItems(sf, subMap.get(sf)!);
      children.push(...subRes.children);
    }

    if (folder === '') {
      return { children, rootCoverRef: directCoverRef };
    }
    if (!children.length && !directCoverRef) {
      return { children: [], rootCoverRef: '' };
    }
    const album: AlbumItem = {
      type: 'album',
      id: generateId('album'),
      title: baseOf(folder),
      artist: '',
      cover: directCoverRef || firstCoverInNodes(children),
      accentColor: firstAlbumAccent(children) || '#22d3ee',
      basePath: '',
      songs: children,
    };
    return { children: [album], rootCoverRef: directCoverRef };
  };

  const { children: rootChildren, rootCoverRef } = await buildFolderItems('', entries);
  let items: BeatmapItem[];
  if (rootChildren.length === 0 && !rootCoverRef) {
    items = [];
  } else if (rootChildren.length === 1 && rootChildren[0].type === 'song' && !strippedRoot && !rootCoverRef) {
    // 根目录直铺单曲（或单个子目录里仅有一首歌且根目录无额外封面/兄弟目录）
    items = rootChildren;
  } else if (rootChildren.length === 1 && rootChildren[0].type === 'song' && isSongLeafDir('', entries.filter((e) => !e.name.includes('/')))) {
    // 单曲目录被 strippedRoot 剥离后，根目录本身就是该曲目
    items = rootChildren;
  } else if (strippedRoot) {
    // 包外唯一一层是一个专辑文件夹：按原名恢复为 AlbumItem
    items = [
      {
        type: 'album',
        id: generateId('album'),
        title: strippedRoot,
        artist: '',
        cover: rootCoverRef || firstCoverInNodes(rootChildren),
        accentColor: firstAlbumAccent(rootChildren) || '#22d3ee',
        basePath: '',
        songs: rootChildren,
      },
    ];
  } else if (rootChildren.length === 1 && !rootCoverRef) {
    items = rootChildren;
  } else {
    items = [
      {
        type: 'album',
        id: generateId('album'),
        title: zipBaseTitle,
        artist: '',
        cover: rootCoverRef || firstCoverInNodes(rootChildren),
        accentColor: firstAlbumAccent(rootChildren) || '#22d3ee',
        basePath: '',
        songs: rootChildren,
      },
    ];
  }

  const counts = countImportTree(items);
  return {
    items,
    songCount: counts.songCount,
    albumCount: counts.albumCount,
    difficultyCount: counts.difficultyCount,
    warnings,
  };
}

/**
 * Import loose files (multiple chart json/lc1 + audio + cover) as a single song.
 */
export async function importLooseFiles(
  files: File[],
  opts?: { targetAlbumId?: string | null; t?: TranslateFn },
): Promise<ZipImportResult> {
  const t = opts?.t;
  if (!files.length) throw new Error(t ? t('import.errorNoFiles') : '未选择文件');
  if (files.length > MAX_LOOSE_FILES) {
    throw new Error(
      t ? t('import.errorTooManyFiles', { max: String(MAX_LOOSE_FILES) }) : `一次最多选择 ${MAX_LOOSE_FILES} 个文件`,
    );
  }

  const invalid = files.filter((f) => !ALLOWED_LOOSE_EXT.includes(extOf(f.name)));
  if (invalid.length) {
    const exts = [...new Set(invalid.map((f) => extOf(f.name) || f.name))].join(', ');
    throw new Error(t ? t('import.errorInvalidType', { exts }) : `不支持的文件类型：${exts}`);
  }

  const rawChartFiles = files
    .filter((f) => {
      const lower = f.name.toLowerCase();
      if (lower === 'info.json' || lower === 'beatmaps.json') return false;
      return CHART_EXT.includes(extOf(f.name));
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!rawChartFiles.length) {
    throw new Error(t ? t('import.errorNoChart') : '未找到谱面文件（.json / .chart / .lc1）');
  }

  // 真音频优先于 .lms1
  const audio =
    files.find((f) => AUDIO_EXT.includes(extOf(f.name))) ??
    files.find((f) => SYNTH_SCORE_EXT.includes(extOf(f.name)));
  const cover = files.find((f) => IMAGE_EXT.includes(extOf(f.name)));

  const preparedCharts: Array<{ file: File; text: string; meta: ChartMeta; isLc1: boolean }> = [];
  for (const cf of rawChartFiles) {
    const rawText = await cf.text();
    const isLc1 = isLc1File(cf) || isLc1Text(rawText);
    const storedText = isLc1 ? lc1TextToJson(rawText) : rawText;
    const meta = parseChartMeta(storedText);
    if (!meta) continue;
    preparedCharts.push({ file: cf, text: storedText, meta, isLc1 });
  }
  if (!preparedCharts.length) {
    throw new Error(t ? t('import.errorNoChart') : '未找到可用的谱面文件（.json / .chart / .lc1）');
  }

  await assertImportedTextsSafe(
    preparedCharts.map((c) => c.text),
    t,
  );

  const firstMeta = preparedCharts[0].meta;
  const fallbackName = preparedCharts[0].file.name.replace(/\.[^.]+$/, '') || 'New Track';
  const title = firstMeta.title || fallbackName;
  const artist = firstMeta.artist || '';
  const bpm = firstMeta.bpm || 120;
  const accentColor = firstMeta.accentColor || '#22d3ee';

  const storedAudioFile = audio
    ? isLms1File(audio)
      ? normalizeLms1File(audio)
      : audio
    : null;
  const audioRef = storedAudioFile ? await storeFileDedup(storedAudioFile) : '';
  const coverRef = cover ? await storeFileDedup(cover) : '';
  const difficulties: DifficultyEntry[] = [];

  for (let i = 0; i < preparedCharts.length; i++) {
    const item = preparedCharts[i];
    const storedChartFile = item.isLc1
      ? new File([item.text], item.file.name.replace(/\.lc1$/i, '.json'), { type: 'application/json' })
      : item.file;
    const chartRef = await storeFileDedup(storedChartFile);
    const d = resolveDifficulty(item.meta.difficulty);
    difficulties.push({
      name: d.name && d.name !== 'NORMAL' ? d.name : DIFFICULTY_NAMES[i] || `D${i + 1}`,
      level: d.level,
      chartFile: chartRef,
      noteCount: item.meta.noteCount,
    });
  }

  const song: SongItem = {
    type: 'song',
    id: generateId('song'),
    title,
    artist,
    bpm,
    cover: coverRef,
    accentColor,
    audio: audioRef,
    basePath: '',
    difficulties,
  };

  const warnings = audio
    ? []
    : [t ? t('import.warnNoAudio', { name: title }) : `「${title}」缺少音频文件`];

  return {
    items: [song],
    songCount: 1,
    albumCount: 0,
    difficultyCount: difficulties.length,
    warnings,
  };
}
