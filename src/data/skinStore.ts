import { unzip } from 'fflate';
// 仅类型导入，避免把 three 拽入首屏主链；运行时按需动态 import('three')。
import type * as THREE from 'three';
import type {
  HitSoundSlot,
  SkinImageSet,
  SkinMaps,
  SkinMeta,
  SkinSoundRefs,
  SkinTextureSet,
} from '../types/game';

/** Translation function injected by the caller (keeps this module React-free). */
type TFunc = (key: string, vars?: Record<string, string | number>) => string;
import {
  deleteFiles as dbDeleteFiles,
  deleteSkin as dbDeleteSkin,
  generateId,
  getFile as dbGetFile,
  getSkin as dbGetSkin,
  listSkins as dbListSkins,
  putSkin,
  resolveIdbUrl,
  storeFile,
  stripIdbPrefix,
} from './idb';

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
/** 皮肤包内允许的打击音格式；顺序仅用于导入校验，播放顺序由 skin.json 引用决定。 */
const AUDIO_EXT = ['mp3', 'ogg', 'm4a', 'wav'];
/** skin.json `sounds` 支持的槽位（与 NoteType 一一对应）。 */
const SOUND_KEYS = ['tap', 'touch', 'slide'] as const;

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
};

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

function mimeFromExt(ext: string): string {
  const audio = AUDIO_MIME[ext];
  if (audio) return audio;
  if (ext === 'svg') return 'image/svg+xml';
  if (IMAGE_EXT.includes(ext)) return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  return 'application/octet-stream';
}

interface SkinManifest {
  name?: unknown;
  author?: unknown;
  preview?: unknown;
  maps?: unknown;
  sounds?: unknown;
}

interface NormalizedManifest {
  name: string;
  author?: string;
  preview?: string;
  maps: SkinMaps;
  sounds: SkinSoundRefs;
}

/** Validate and normalise a parsed skin.json into a usable manifest.
 *
 *  `maps` 与 `sounds` 都是可选的（旧皮肤包只有 maps；纯音效包可以只有
 *  sounds），但两者不能同时为空 —— 那样的包没有任何可用的东西，直接报错。 */
function normalizeManifest(raw: SkinManifest, t: TFunc): NormalizedManifest {
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new Error(t('skin.error.noName'));
  }
  if (
    raw.sounds !== undefined &&
    raw.sounds !== null &&
    (typeof raw.sounds !== 'object' || Array.isArray(raw.sounds))
  ) {
    throw new Error(t('skin.error.badSounds'));
  }
  const mapsRaw = (raw.maps ?? {}) as Record<string, unknown>;
  const maps: SkinMaps = {};
  // Preserve every known map key — including the three per-note-type
  // projection guides (projTap/projTouch/projSlide) and the legacy shared
  // `projection`. Dropping the per-type keys would silently strip a skin's
  // custom projections, causing projection / hit-burst to fall back to the
  // default outline even though the skin is "active".
  for (const key of ['tap', 'touch', 'slide', 'projTap', 'projTouch', 'projSlide', 'projection'] as const) {
    const v = mapsRaw[key];
    if (typeof v === 'string' && v.trim()) maps[key] = v.trim();
  }
  const soundsRaw = (raw.sounds ?? {}) as Record<string, unknown>;
  const sounds: SkinSoundRefs = {};
  for (const key of SOUND_KEYS) {
    const v = soundsRaw[key];
    if (typeof v === 'string' && v.trim()) sounds[key] = v.trim();
  }
  if (Object.keys(maps).length === 0 && Object.keys(sounds).length === 0) {
    throw new Error(t('skin.error.noContent'));
  }
  const preview = typeof raw.preview === 'string' && raw.preview.trim() ? raw.preview.trim() : undefined;
  return {
    name: raw.name.trim(),
    author: typeof raw.author === 'string' && raw.author.trim() ? raw.author.trim() : undefined,
    preview,
    maps,
    sounds,
  };
}

/** Import a skin ZIP: parse skin.json, store referenced images, persist meta. */
export async function importSkinZip(file: File, t: TFunc): Promise<SkinMeta> {
  if (extOf(file.name) !== 'zip') {
    throw new Error(t('skin.error.notZip'));
  }
  const buffer = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(buffer, (err, out) => (err ? reject(err) : resolve(out)));
  });

  // locate skin.json (case-insensitive, allow leading folders)
  const jsonKey = Object.keys(entries).find((k) => k.toLowerCase().split('/').pop() === 'skin.json');
  if (!jsonKey) {
    throw new Error(t('skin.error.noJson'));
  }
  let manifest: SkinManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(entries[jsonKey])) as SkinManifest;
  } catch {
    throw new Error(t('skin.error.badJson'));
  }
  const norm = normalizeManifest(manifest, t);

  const entryKeys = Object.keys(entries);
  const findEntry = (ref: string): string | undefined =>
    entryKeys.find((k) => k === ref || k.endsWith('/' + ref));

  // every referenced file (image or sound) must exist inside the zip
  const imageRefs = [...Object.values(norm.maps), ...(norm.preview ? [norm.preview] : [])];
  const soundRefs = SOUND_KEYS.map((k) => norm.sounds[k]).filter((r): r is string => Boolean(r));
  const missing = [...imageRefs, ...soundRefs].filter((ref) => !findEntry(ref));
  if (missing.length) {
    throw new Error(`${t('skin.error.missingFile')} ${missing.join(', ')}`);
  }

  /** 把 zip 内某个条目复制进共享文件存储，返回 `idb://` 引用。
   *  图片与音频走同一条路径，仅扩展名白名单与错误文案不同。 */
  const storeEntry = async (ref: string, allowed: readonly string[], errKey: string): Promise<string> => {
    const key = findEntry(ref)!;
    const ext = extOf(key);
    if (!allowed.includes(ext)) {
      throw new Error(`${t(errKey)} ${key}`);
    }
    const blob = new File([entries[key] as unknown as BlobPart], key.split('/').pop()!, { type: mimeFromExt(ext) });
    return storeFile(blob);
  };

  const maps: SkinMaps = {};
  for (const key of Object.keys(norm.maps) as (keyof SkinMaps)[]) {
    maps[key] = await storeEntry(norm.maps[key]!, IMAGE_EXT, 'skin.error.unsupportedImage');
  }
  const preview = norm.preview ? await storeEntry(norm.preview, IMAGE_EXT, 'skin.error.unsupportedImage') : undefined;

  const sounds: SkinSoundRefs = {};
  for (const slot of SOUND_KEYS) {
    const ref = norm.sounds[slot];
    if (ref) sounds[slot] = await storeEntry(ref, AUDIO_EXT, 'skin.error.unsupportedAudio');
  }

  const meta: SkinMeta = {
    id: generateId(),
    name: norm.name,
    author: norm.author,
    createdAt: Date.now(),
    preview,
    maps,
  };
  if (Object.keys(sounds).length > 0) meta.sounds = sounds;
  await putSkin(meta);
  return meta;
}

export async function listSkins(): Promise<SkinMeta[]> {
  return dbListSkins();
}

export async function getSkin(id: string): Promise<SkinMeta | undefined> {
  return dbGetSkin(id);
}

/** Delete a skin and (cascade) the files it referenced — maps, preview and
 *  hit sounds all live in the shared file store. */
export async function deleteSkin(id: string): Promise<void> {
  const skin = await dbGetSkin(id);
  if (!skin) return;
  const soundRefs = skin.sounds ? Object.values(skin.sounds) : [];
  const refs = [...Object.values(skin.maps), ...soundRefs, ...(skin.preview ? [skin.preview] : [])].filter(
    (r): r is string => typeof r === 'string',
  );
  if (refs.length > 0) {
    try {
      await dbDeleteFiles(refs);
    } catch {
      /* ignore missing files */
    }
  }
  await dbDeleteSkin(id);
}

/* --------------------------------------------------------------------------- *
 * 打击音（skin sounds）—— 供 AudioManager 取到可解码的数据。
 * --------------------------------------------------------------------------- */

/** 读取皮肤音效的原始 Blob（`decodeAudioData` 的输入）。
 *  文件不存在（被清理 / 旧数据引用失效）时返回 null，由调用方回退内置音效。 */
export async function getSkinSoundBlob(ref: string): Promise<Blob | null> {
  const fileId = stripIdbPrefix(ref);
  if (!fileId) return null;
  return dbGetFile(fileId);
}

/** 取皮肤音效可直接 fetch 的 object URL（复用 idb 的 blob URL 缓存）。
 *  与 `resolveIdbUrl` 的区别：文件缺失时返回 null，而不是把 `idb://` 原样返回。 */
export async function getSkinSoundUrl(ref: string): Promise<string | null> {
  const fileId = stripIdbPrefix(ref);
  if (!fileId) return null;
  const blob = await dbGetFile(fileId);
  if (!blob) return null;
  return resolveIdbUrl(ref);
}

/** 一次性解析皮肤的整套打击音 URL —— 只包含 skin.json 里声明过、且文件仍在的槽位。
 *  未出现的槽位由调用方回退到内置 / 合成打击音。 */
export async function resolveSkinSoundUrls(
  meta: SkinMeta | null | undefined,
): Promise<Partial<Record<HitSoundSlot, string>>> {
  const out: Partial<Record<HitSoundSlot, string>> = {};
  const sounds = meta?.sounds;
  if (!sounds) return out;
  for (const slot of SOUND_KEYS) {
    const ref = sounds[slot];
    if (!ref) continue;
    const url = await getSkinSoundUrl(ref);
    if (url) out[slot] = url;
  }
  return out;
}

/** Rasterise an SVG (from an object URL) into a THREE.CanvasTexture so it can be
 *  tinted (color × map) and alpha-tested like a normal bitmap. Falls back to a
 *  256px square when the SVG declares no intrinsic size. */
async function loadSvgTexture(url: string): Promise<THREE.Texture> {
  const THREE = await import('three');
  return new Promise((resolve, reject) => {
    void (async () => {
      try {
        const resp = await fetch(url);
        let svg = await resp.text();
        // Derive a render size from width/height attrs, else viewBox, else default.
        const dim = svg.match(/<svg[^>]*\b(?:width|viewBox)=/i);
        let size = 256;
        if (dim) {
          const vb = svg.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)/i);
          const wh = svg.match(/\bwidth=["']([\d.]+)/i);
          if (vb) size = Math.max(1, Math.round(parseFloat(vb[1])));
          else if (wh) size = Math.max(1, Math.round(parseFloat(wh[1])));
        }
        // Guarantee intrinsic size so the browser rasterises the SVG.
        if (!/\b(?:width|height)=/.test(svg)) {
          svg = svg.replace(/<svg/i, `<svg width="${size}" height="${size}"`);
        }
        const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || size;
          const h = img.naturalHeight || size;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('svg canvas unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const tex = new THREE.CanvasTexture(canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          resolve(tex);
        };
        img.onerror = () => reject(new Error('svg decode failed'));
        img.src = dataUrl;
      } catch (e) {
        reject(e);
      }
    })();
  });
}

/** Preload a **resolved map set** (already composited from several skins) into
 *  THREE.Texture objects. Missing/failed maps are silently omitted so the caller
 *  can fall back to the default solid look.
 *
 *  与 `loadSkinTextures` 的分工：单皮肤走前者（薄包装），多皮肤优先级合成后走这里，
 *  避免重复实现加载逻辑。 */
export async function loadSkinTexturesFromMaps(maps: SkinMaps): Promise<SkinTextureSet | null> {
  const THREE = await import('three');
  const textureLoader = new THREE.TextureLoader();
  const loadOne = async (ref?: string): Promise<THREE.Texture | undefined> => {
    if (!ref) return undefined;
    try {
      const url = await resolveIdbUrl(ref);
      if (ref.toLowerCase().endsWith('.svg')) {
        return await loadSvgTexture(url);
      }
      const tex = await textureLoader.loadAsync(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    } catch {
      return undefined;
    }
  };
  const [tap, touch, slide, projTap, projTouch, projSlide, projection] = await Promise.all([
    loadOne(maps.tap),
    loadOne(maps.touch),
    loadOne(maps.slide),
    loadOne(maps.projTap),
    loadOne(maps.projTouch),
    loadOne(maps.projSlide),
    loadOne(maps.projection),
  ]);
  const set: SkinTextureSet = {};
  if (tap) set.tap = tap;
  if (touch) set.touch = touch;
  if (slide) set.slide = slide;
  if (projTap) set.projTap = projTap;
  if (projTouch) set.projTouch = projTouch;
  if (projSlide) set.projSlide = projSlide;
  if (projection) set.projection = projection;
  return Object.keys(set).length ? set : null;
}

/** Preload a single skin's textures. Thin wrapper over `loadSkinTexturesFromMaps`
 *  so single-skin and composited multi-skin loads share one code path. */
export async function loadSkinTextures(meta: SkinMeta | null | undefined): Promise<SkinTextureSet | null> {
  if (!meta) return null;
  return loadSkinTexturesFromMaps(meta.maps);
}

/* --------------------------------------------------------------------------- *
 * 2D 皮肤图集（quality 'lite'）—— 不依赖 three.js。
 * --------------------------------------------------------------------------- */

/** Load a bitmap URL into an HTMLImageElement. */
function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = url;
  });
}

/** Rasterise an SVG URL into a canvas. Mirrors loadSvgTexture's sizing logic so
 *  the 2D and 3D paths see the same intrinsic dimensions. */
async function rasterizeSvg(url: string): Promise<HTMLCanvasElement> {
  const resp = await fetch(url);
  let svg = await resp.text();
  const dim = svg.match(/<svg[^>]*\b(?:width|viewBox)=/i);
  let size = 256;
  if (dim) {
    const vb = svg.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)/i);
    const wh = svg.match(/\bwidth=["']([\d.]+)/i);
    if (vb) size = Math.max(1, Math.round(parseFloat(vb[1])));
    else if (wh) size = Math.max(1, Math.round(parseFloat(wh[1])));
  }
  if (!/\b(?:width|height)=/.test(svg)) {
    svg = svg.replace(/<svg/i, `<svg width="${size}" height="${size}"`);
  }
  const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImageElement(dataUrl);
  const w = img.naturalWidth || size;
  const h = img.naturalHeight || size;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cx = canvas.getContext('2d');
  if (cx) cx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/**
 * Preload a **resolved map set** as plain images for the 2D canvas renderer.
 * Same refs as `loadSkinTexturesFromMaps` but WITHOUT importing three.js, so the
 * Lite build never pulls three in. Missing/failed maps are silently omitted.
 */
export async function loadSkinImagesFromMaps(maps: SkinMaps): Promise<SkinImageSet | null> {
  const loadOne = async (ref?: string): Promise<CanvasImageSource | undefined> => {
    if (!ref) return undefined;
    try {
      const url = await resolveIdbUrl(ref);
      if (ref.toLowerCase().endsWith('.svg')) return await rasterizeSvg(url);
      return await loadImageElement(url);
    } catch {
      return undefined;
    }
  };
  const [tap, touch, slide, projTap, projTouch, projSlide, projection] = await Promise.all([
    loadOne(maps.tap),
    loadOne(maps.touch),
    loadOne(maps.slide),
    loadOne(maps.projTap),
    loadOne(maps.projTouch),
    loadOne(maps.projSlide),
    loadOne(maps.projection),
  ]);
  const set: SkinImageSet = {};
  if (tap) set.tap = tap;
  if (touch) set.touch = touch;
  if (slide) set.slide = slide;
  if (projTap) set.projTap = projTap;
  if (projTouch) set.projTouch = projTouch;
  if (projSlide) set.projSlide = projSlide;
  if (projection) set.projection = projection;
  return Object.keys(set).length ? set : null;
}

/** Preload a single skin's maps as 2D images. Thin wrapper over
 *  `loadSkinImagesFromMaps` (shared code path with composited multi-skin loads). */
export async function loadSkinImages(meta: SkinMeta | null | undefined): Promise<SkinImageSet | null> {
  if (!meta) return null;
  return loadSkinImagesFromMaps(meta.maps);
}
