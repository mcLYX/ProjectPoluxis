/**
 * 统一资源引用层：`idb://` / http(s) / blob: / 相对路径 四种引用在这里收口。
 *
 * 之前三套写法并存（`resolveIdbUrl` 异步、`getCachedIdbUrl || ref` 同步、
 * 各处手写 `startsWith + getFile`），导致缓存未命中时把裸 `idb://` 串交给
 * fetch / <img>，表现为 404 与「音频丢失回退合成音」。所有新增调用点都应走这里。
 */
import { getCachedIdbUrl, getFile, resolveIdbUrl, storeFileDedup } from './idb';
import { encodeUrlPath } from '../shared/urlPath';
import type { SongItem, SongMediaOverrides } from '../types/beatmap';

const BASE_URL = import.meta.env.BASE_URL;

/** 同步可用的加载地址：`idb://` 仅当缓存已命中时返回 URL，否则返回空串（不返回裸引用）。 */
export function refToFetchableUrl(ref?: string): string {
  if (!ref) return '';
  if (ref.startsWith('idb://')) return getCachedIdbUrl(ref.slice('idb://'.length)) || '';
  // `embedded://` 是打进 JS 的内置谱面，没有可 fetch 的地址
  if (ref.startsWith('embedded://')) return '';
  if (/^(https?:|blob:|data:)/.test(ref)) return encodeUrlPath(ref);
  return `${BASE_URL}${encodeUrlPath(ref.replace(/^\//, ''))}`;
}

/** 加载用：`idb://` → blob URL（异步读库），其余 → 可直接 fetch 的地址。 */
export async function resolveRefForUse(ref?: string): Promise<string> {
  if (!ref) return '';
  if (ref.startsWith('idb://')) {
    try {
      return await resolveIdbUrl(ref);
    } catch {
      return '';
    }
  }
  return refToFetchableUrl(ref);
}

/** 引用 → 原始字节。任何失败都收敛成 null，由调用方决定跳过还是报错。 */
export async function readRefBlob(ref?: string): Promise<Blob | null> {
  if (!ref) return null;
  if (ref.startsWith('idb://')) {
    try {
      return await getFile(ref.slice('idb://'.length));
    } catch {
      return null;
    }
  }
  const url = refToFetchableUrl(ref);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/** 同一引用在一次会话里只实体化一次（保存/导出可能连续触发）；失败不缓存，且限制上限。 */
const MAX_MATERIALIZE_CACHE = 256;
const materializeCache = new Map<string, Promise<string>>();

/**
 * 持久化用：任何引用 → `idb://`。已是 idb 引用时校验文件仍在，避免把悬空引用写进库。
 * 失败返回空串 —— 调用方必须跳过该字段，绝不能把裸 URL / 空串当资源写进本地库。
 */
export function materializeRef(ref?: string): Promise<string> {
  if (!ref) return Promise.resolve('');
  const cached = materializeCache.get(ref);
  if (cached) return cached;
  const task = (async () => {
    if (ref.startsWith('idb://')) {
      const blob = await readRefBlob(ref);
      return blob ? ref : '';
    }
    const blob = await readRefBlob(ref);
    if (!blob || blob.size === 0) return '';
    return storeFileDedup(blob);
  })().then(
    (res) => {
      if (!res) materializeCache.delete(ref);
      return res;
    },
    (err) => {
      materializeCache.delete(ref);
      throw err;
    },
  );
  if (materializeCache.size >= MAX_MATERIALIZE_CACHE) {
    const oldestKey = materializeCache.keys().next().value;
    if (oldestKey !== undefined) materializeCache.delete(oldestKey);
  }
  materializeCache.set(ref, task);
  return task;
}

/** 内存里的 Blob 优先（用户刚导入的音频/媒体），否则退回引用实体化。 */
export async function materializeBlob(blob: Blob | null | undefined, fallbackRef?: string): Promise<string> {
  if (blob && blob.size > 0) return storeFileDedup(blob);
  return materializeRef(fallbackRef);
}

/**
 * 把整首曲目的媒体与全部难度实体化为全 `idb://` 的本地曲目。
 *
 * - `overrides` 优先于 song 自身字段：编辑器刚导入的音频/媒体只在内存里，
 *   库中仍是旧引用。
 * - 无法实体化的资源保持缺省（不写裸引用），难度缺失时跳过该难度。
 */
export async function materializeSong(song: SongItem, overrides?: SongMediaOverrides): Promise<SongItem> {
  const ov = overrides ?? {};
  const [audio, cover, bgImage, bgVideo, storyboard] = await Promise.all([
    materializeBlob(ov.audio, song.audio),
    materializeBlob(ov.cover, song.cover),
    materializeBlob(ov.bgImage, song.bgImage),
    materializeBlob(ov.bgVideo, song.bgVideo),
    materializeBlob(ov.storyboard, song.storyboard),
  ]);

  const difficulties = [];
  for (let i = 0; i < song.difficulties.length; i++) {
    const d = song.difficulties[i];
    const live = ov.chartJson?.[i];
    const ref = live != null
      ? await materializeBlob(new Blob([live], { type: 'application/json' }))
      : await materializeRef(d.chartFile);
    if (!ref) continue;
    difficulties.push({ ...d, chartFile: ref });
  }

  const assets: Record<string, string> = {};
  for (const [rel, ref] of Object.entries(song.assets ?? {})) {
    const blob = ov.assets?.[rel];
    const out = blob ? await materializeBlob(blob) : await materializeRef(ref);
    if (out) assets[rel] = out;
  }

  return {
    ...song,
    audio,
    cover,
    bgImage: bgImage || undefined,
    bgVideo: bgVideo || undefined,
    storyboard: storyboard || undefined,
    assets: Object.keys(assets).length ? assets : undefined,
    difficulties,
    source: 'local',
    onlineId: song.onlineId ?? song.id,
    // 原始地址只作「重新下载」的溯源元数据，不再被加载链路使用
    onlineUrls: song.onlineUrls ?? {
      audio: song.audio || undefined,
      cover: song.cover || undefined,
      bgImage: song.bgImage,
      bgVideo: song.bgVideo,
      storyboard: song.storyboard,
      charts: song.difficulties.map((d) => d.chartFile),
    },
  };
}
