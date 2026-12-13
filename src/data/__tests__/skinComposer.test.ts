import { describe, expect, it, vi } from 'vitest';
import type { SkinMeta } from '../../types/game';

/** `skinStore` 负责 IDB / three 加载，这里只验证「组合 + 调度」逻辑，故整体替换。 */
const storeMock = vi.hoisted(() => ({
  getSkin: vi.fn(),
  loadSkinImagesFromMaps: vi.fn(async () => null),
  loadSkinTexturesFromMaps: vi.fn(async () => null),
}));

vi.mock('../skinStore', () => storeMock);

import {
  composeSkinAssets,
  getEnabledSkinMetas,
  loadComposedSkinImages,
  loadComposedSkinTextures,
} from '../skinComposer';

function meta(id: string, patch: Partial<SkinMeta> = {}): SkinMeta {
  return { id, name: id, createdAt: 0, maps: {}, ...patch };
}

describe('composeSkinAssets', () => {
  it('returns empty maps and no sound candidates for an empty input', () => {
    expect(composeSkinAssets([])).toEqual({ maps: {}, soundCandidates: {} });
  });

  it('takes the first available ref per slot, highest priority (index 0) first', () => {
    const high = meta('high', { maps: { tap: 'idb://high-tap' } });
    const mid = meta('mid', { maps: { tap: 'idb://mid-tap', touch: 'idb://mid-touch', projTap: 'idb://mid-projTap' } });
    const low = meta('low', {
      maps: {
        tap: 'idb://low-tap',
        touch: 'idb://low-touch',
        slide: 'idb://low-slide',
        projTap: 'idb://low-projTap',
        projTouch: 'idb://low-projTouch',
        projSlide: 'idb://low-projSlide',
        projection: 'idb://low-projection',
      },
    });

    expect(composeSkinAssets([high, mid, low]).maps).toEqual({
      // 每个槽位独立按优先级取第一个存在的 ref。
      tap: 'idb://high-tap',
      touch: 'idb://mid-touch',
      slide: 'idb://low-slide',
      projTap: 'idb://mid-projTap',
      projTouch: 'idb://low-projTouch',
      projSlide: 'idb://low-projSlide',
      projection: 'idb://low-projection',
    });
  });

  it('falls back past missing metas and empty slots', () => {
    const a = meta('a', { maps: { touch: 'idb://a-touch' } });
    const b = meta('b', { maps: { slide: 'idb://b-slide' } });
    const assets = composeSkinAssets([undefined, a, undefined, b]);
    expect(assets.maps).toEqual({ touch: 'idb://a-touch', slide: 'idb://b-slide' });
    // 完全没有 ref 的槽位不会出现在结果里（渲染层据此回退默认外观）。
    expect(assets.maps.tap).toBeUndefined();
    expect(assets.maps.projection).toBeUndefined();
  });

  it('keeps sound candidates in priority order (all of them, for decode fallback)', () => {
    const a = meta('a', { sounds: { tap: 'idb://a-tap', slide: 'idb://a-slide' } });
    const b = meta('b', { sounds: { tap: 'idb://b-tap', touch: 'idb://b-touch' } });
    const c = meta('c', { sounds: { tap: 'idb://c-tap', touch: 'idb://c-touch' } });

    const { soundCandidates } = composeSkinAssets([a, undefined, b, c]);
    expect(soundCandidates).toEqual({
      tap: ['idb://a-tap', 'idb://b-tap', 'idb://c-tap'],
      touch: ['idb://b-touch', 'idb://c-touch'],
      slide: ['idb://a-slide'],
    });
  });

  it('de-duplicates identical sound refs while preserving first occurrence order', () => {
    const a = meta('a', { sounds: { tap: 'idb://shared-tap' } });
    const b = meta('b', { sounds: { tap: 'idb://shared-tap' } });
    const c = meta('c', { sounds: { tap: 'idb://c-tap' } });
    expect(composeSkinAssets([a, b, c]).soundCandidates.tap).toEqual(['idb://shared-tap', 'idb://c-tap']);
  });

  it('omits slots that no skin provides', () => {
    const onlyMaps = meta('maps-only', { maps: { tap: 'idb://t' } });
    const { soundCandidates } = composeSkinAssets([onlyMaps]);
    expect(soundCandidates).toEqual({});
    expect(soundCandidates.tap).toBeUndefined();
  });
});

describe('getEnabledSkinMetas', () => {
  it('reads metas in id order and drops ids that no longer exist', async () => {
    const metas: Record<string, SkinMeta> = {
      a: meta('a'),
      c: meta('c'),
    };
    storeMock.getSkin.mockImplementation(async (id: string) => metas[id]);
    await expect(getEnabledSkinMetas(['a', 'missing', 'c'])).resolves.toEqual([metas.a, metas.c]);
    expect(storeMock.getSkin.mock.calls.map(([id]) => id)).toEqual(['a', 'missing', 'c']);
  });

  it('keeps going when one lookup throws', async () => {
    const b = meta('b');
    storeMock.getSkin.mockImplementation(async (id: string) => {
      if (id === 'boom') throw new Error('idb closed');
      return b;
    });
    await expect(getEnabledSkinMetas(['boom', 'b'])).resolves.toEqual([b]);
  });

  it('returns an empty list for an empty id list', async () => {
    await expect(getEnabledSkinMetas([])).resolves.toEqual([]);
  });
});

describe('composed loading entry points', () => {
  it('delegates composited maps to the 3D / 2D loaders', async () => {
    const maps = { tap: 'idb://t' };
    await loadComposedSkinTextures(maps);
    expect(storeMock.loadSkinTexturesFromMaps).toHaveBeenCalledWith(maps);
    await loadComposedSkinImages(maps);
    expect(storeMock.loadSkinImagesFromMaps).toHaveBeenCalledWith(maps);
  });
});
