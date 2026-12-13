import type {
  HitSoundSlot,
  SkinImageSet,
  SkinMaps,
  SkinMeta,
  SkinTextureSet,
} from '../types/game';
import {
  getSkin,
  loadSkinImagesFromMaps,
  loadSkinTexturesFromMaps,
} from './skinStore';

/** `SkinMaps` 的键全序：合成时按此顺序逐槽位取第一个存在的 ref。 */
const MAP_KEYS = ['tap', 'touch', 'slide', 'projTap', 'projTouch', 'projSlide', 'projection'] as const;

/** 有皮肤音效的槽位（与 `HitSoundSlot` 一一对应）。 */
const SOUND_SLOTS: readonly HitSoundSlot[] = ['tap', 'touch', 'slide'];

/**
 * 每个槽位的**音效候选列表**，按皮肤优先级从高到低排列。
 *
 * 设计意图：纹理合成是「取第一个存在的」（低优先级皮肤完全被覆盖即可），但音效
 * 不行 —— 高优先级皮肤提供的文件可能解码失败（浏览器不支持的编码 / 文件损坏 /
 * 被清理）。因此这里保留**全部**候选，交给 `AudioManager` 逐个尝试，全部失败才
 * 回退内置 / 合成打击音。
 */
export type SkinSoundCandidates = Partial<Record<HitSoundSlot, string[]>>;

/** 多皮肤合成结果：已按优先级塌陷成单套资源。 */
export interface ComposedSkinAssets {
  /** 逐槽位优先级合成后的 `idb://` 贴图引用。缺省键 = 所有皮肤都没提供该槽位。 */
  maps: SkinMaps;
  /** 逐槽位按优先级排列的音效候选（见 `SkinSoundCandidates`）。 */
  soundCandidates: SkinSoundCandidates;
}

/**
 * 按优先级合成多套皮肤资源。
 *
 * @param metas 皮肤元数据，**index 0 优先级最高**；允许出现 `undefined`
 *              （列表里的 id 已失效 / 读取失败），直接跳过即可。
 *
 * 规则：
 * - `maps`：逐槽位取**第一个**存在的 ref（`tap` / `touch` / `slide` /
 *   `projTap` / `projTouch` / `projSlide` / `projection` 各自独立判断 —— 某个皮肤
 *   只提供 tap 时，其余槽位继续由后面的皮肤补上）。
 * - `soundCandidates`：逐槽位收集**所有**皮肤提供的 ref，保持优先级顺序；
 *   同一 ref 重复出现时只保留第一次（避免无意义的重复解码尝试）。
 */
export function composeSkinAssets(metas: readonly (SkinMeta | undefined)[]): ComposedSkinAssets {
  const maps: SkinMaps = {};
  for (const key of MAP_KEYS) {
    for (const meta of metas) {
      const ref = meta?.maps?.[key];
      if (ref) {
        maps[key] = ref;
        break;
      }
    }
  }

  const soundCandidates: SkinSoundCandidates = {};
  for (const slot of SOUND_SLOTS) {
    const refs: string[] = [];
    for (const meta of metas) {
      const ref = meta?.sounds?.[slot];
      if (ref && !refs.includes(ref)) refs.push(ref);
    }
    if (refs.length > 0) soundCandidates[slot] = refs;
  }

  return { maps, soundCandidates };
}

/**
 * 按 `ids` 的顺序读取皮肤元数据，缺失 / 读取失败的 id 直接过滤掉
 * （结果数组顺序 = 优先级顺序）。
 *
 * 顺序读取而非 `Promise.all`：皮肤数量是个位数量级，串行能让「优先级顺序」
 * 与错误处理保持线性可读，也避免一次打开过多 IDB 事务。
 */
export async function getEnabledSkinMetas(ids: readonly string[]): Promise<SkinMeta[]> {
  const out: SkinMeta[] = [];
  for (const id of ids) {
    if (!id) continue;
    let meta: SkinMeta | undefined;
    try {
      meta = await getSkin(id);
    } catch {
      meta = undefined;
    }
    if (meta) out.push(meta);
  }
  return out;
}

/** 合成入口（3D）：把合成后的 maps 直接灌进 GPU 贴图，失败/缺失的槽位静默省略。 */
export async function loadComposedSkinTextures(maps: SkinMaps): Promise<SkinTextureSet | null> {
  return loadSkinTexturesFromMaps(maps);
}

/** 合成入口（2D / lite）：把合成后的 maps 直接灌进可直接 drawImage 的图源。 */
export async function loadComposedSkinImages(maps: SkinMaps): Promise<SkinImageSet | null> {
  return loadSkinImagesFromMaps(maps);
}
