import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AlbumItem, SongItem } from '../../types/beatmap';

describe('beatmapLoader 本地按需懒加载与缓存拆分', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('assembleLocalManifest 仅预加载封面并保留未预热的 idb:// 音频/谱面引用', async () => {
    const preloadSpy = vi.fn(async () => {});
    const cachedMap = new Map<string, string>([['cov1', 'blob:cover-1']]);

    vi.doMock('../idb', () => ({
      getLibrary: vi.fn(async (): Promise<AlbumItem[]> => [
        {
          type: 'album',
          id: 'alb1',
          title: 'Local',
          artist: '',
          cover: 'idb://cov1',
          accentColor: '#22d3ee',
          basePath: '',
          songs: [
            {
              type: 'song',
              id: 's1',
              title: 'Song 1',
              artist: 'A',
              bpm: 120,
              cover: 'idb://cov1',
              accentColor: '#22d3ee',
              audio: 'idb://aud1',
              basePath: '',
              difficulties: [{ name: 'Normal', level: 5, chartFile: 'idb://cht1', noteCount: 10 }],
            },
          ],
        },
      ]),
      preloadIdbUrls: preloadSpy,
      getCachedIdbUrl: (id: string) => cachedMap.get(id) ?? null,
      resolveIdbUrl: vi.fn(async (r: string) => r),
    }));

    const { assembleLocalManifest } = await import('../beatmapLoader');
    const manifest = await assembleLocalManifest();

    expect(preloadSpy).toHaveBeenCalledTimes(1);
    expect(preloadSpy).toHaveBeenCalledWith(['idb://cov1', 'idb://cov1']);

    const localAlbum = manifest.items.find((it) => it.id === 'alb1') as AlbumItem;
    const song = localAlbum.songs[0] as SongItem;
    expect(localAlbum.cover).toBe('blob:cover-1');
    expect(song.audio).toBe('idb://aud1');
    expect(song.difficulties[0].chartFile).toBe('idb://cht1');
  });

  it('invalidateLocalManifestCache 不清空 onlineManifestCache', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: 1, items: [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.doMock('../onlineServers', () => ({
      getCurrentServer: () => ({ id: 'srv-1', name: 'S1', baseUrl: 'https://example.com' }),
      onServersChanged: () => () => {},
    }));
    vi.doMock('../idb', () => ({
      getLibrary: vi.fn(async () => []),
      preloadIdbUrls: vi.fn(async () => {}),
      getCachedIdbUrl: () => null,
      resolveIdbUrl: vi.fn(async (r: string) => r),
    }));

    const { assembleManifest, invalidateLocalManifestCache, hasOnlineManifestCache } =
      await import('../beatmapLoader');
    await assembleManifest();
    expect(hasOnlineManifestCache('srv-1')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    invalidateLocalManifestCache();
    expect(hasOnlineManifestCache('srv-1')).toBe(true);
    await assembleManifest();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
