import { beforeEach, describe, expect, it } from 'vitest';
import { idbUrlCache } from '../idb';
import { buildBuiltinAlbum, resolveSongRefsForRuntime } from '../beatmapLoader';
import type { SongItem } from '../../types/beatmap';

/** 来源快照的引用视图：命中的 idb 引用换成 blob URL，未命中的必须保留原引用。 */
function songStub(over: Partial<SongItem> = {}): SongItem {
  return {
    type: 'song',
    id: 's1',
    title: 'T',
    artist: 'A',
    bpm: 120,
    audio: 'idb://audio',
    cover: 'idb://cover',
    bgImage: 'idb://bg',
    basePath: '',
    difficulties: [{ name: 'Easy', chartFile: 'idb://chart' }],
    ...over,
  } as SongItem;
}

beforeEach(() => {
  idbUrlCache.clear();
});

describe('resolveSongRefsForRuntime', () => {
  it('缓存命中 → 换成 blob URL', () => {
    idbUrlCache.set('audio', 'blob:audio');
    idbUrlCache.set('cover', 'blob:cover');
    idbUrlCache.set('chart', 'blob:chart');
    const s = resolveSongRefsForRuntime(songStub());
    expect(s.audio).toBe('blob:audio');
    expect(s.cover).toBe('blob:cover');
    expect(s.difficulties[0].chartFile).toBe('blob:chart');
  });

  it('缓存未命中 → 保留原 idb 引用（不能退化成空值）', () => {
    const s = resolveSongRefsForRuntime(songStub({ bgImage: 'idb://bg-missing' }));
    expect(s.bgImage).toBe('idb://bg-missing');
    expect(s.audio).toBe('idb://audio');
  });

  it('外部 URL / 相对路径原样保留', () => {
    const s = resolveSongRefsForRuntime(
      songStub({ audio: 'https://x.test/a.mp3', cover: 'covers/1.jpg', storyboard: undefined }),
    );
    expect(s.audio).toBe('https://x.test/a.mp3');
    expect(s.cover).toBe('covers/1.jpg');
    expect(s.storyboard).toBeUndefined();
  });

  it('assets 同样逐项解析，命中项替换、未命中项保留', () => {
    idbUrlCache.set('asset-a', 'blob:asset-a');
    const s = resolveSongRefsForRuntime(
      songStub({ assets: { 'a.json': 'idb://asset-a', 'b.json': 'idb://asset-b' } }),
    );
    expect(s.assets).toEqual({ 'a.json': 'blob:asset-a', 'b.json': 'idb://asset-b' });
  });
});

describe('buildBuiltinAlbum (P0-3)', () => {
  it('returns all 4 built-in songs with explicit ids and embedded chartFile refs', () => {
    const album = buildBuiltinAlbum();
    const songs = album.songs.filter((s): s is SongItem => s.type === 'song');
    expect(songs.map((s) => s.id)).toEqual(['neon', 'nebula', 'cinder', 'tutorial']);
    for (const song of songs) {
      expect(song.difficulties.length).toBeGreaterThanOrEqual(1);
      expect(song.difficulties[0].chartFile.startsWith('embedded://')).toBe(true);
    }
    const tutorialSong = songs.find((s) => s.id === 'tutorial');
    expect(tutorialSong?.title).toBe('Poluxis Tutorial');
    expect(tutorialSong?.difficulties[0].chartFile).toBe('embedded://tutorial');
  });
});
