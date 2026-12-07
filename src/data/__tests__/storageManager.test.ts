import { describe, expect, it } from 'vitest';
import type { AlbumItem, SongItem } from '../../types/beatmap';
import type { SkinMeta } from '../../types/game';
import { countRefUsage } from '../libraryStore';
import {
  analyzeStorageSnapshot,
  EDITOR_DRAFT_FILE_ID,
  estimateReclaimBytes,
  formatBytes,
} from '../storageManager';

function makeSong(id: string, overrides: Partial<SongItem> = {}): SongItem {
  return {
    type: 'song',
    id,
    title: `Song ${id}`,
    artist: 'Artist',
    bpm: 120,
    basePath: '',
    cover: '',
    audio: `idb://audio-${id}`,
    difficulties: [{ name: 'Normal', chartFile: `idb://chart-${id}` }],
    ...overrides,
  };
}

describe('storageManager', () => {
  it('formats byte sizes across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.50 MB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.00 GB');
  });

  it('analyzes library, skins, draft, avatar, and orphan files without double-counting shared blobs', () => {
    const sharedAudio = 'idb://shared-audio';
    const album: AlbumItem = {
      type: 'album',
      id: 'alb-1',
      title: 'Album 1',
      artist: '',
      cover: 'idb://alb-cover',
      accentColor: '#22d3ee',
      basePath: '',
      songs: [
        makeSong('s1', {
          audio: sharedAudio,
          bgVideo: 'idb://video-s1',
          assets: { sprite: 'idb://asset-s1' },
        }),
        makeSong('s2', {
          audio: sharedAudio,
        }),
      ],
    };
    const rootSong = makeSong('root-1', { audio: 'idb://audio-root' });
    const skin: SkinMeta = {
      id: 'skin-1',
      name: 'Neon',
      createdAt: 1000,
      preview: 'idb://skin-prev',
      maps: { tap: 'idb://skin-tap' },
    };

    const overview = analyzeStorageSnapshot({
      fileEntries: [
        { id: 'alb-cover', size: 100, mime: 'image/png' },
        { id: 'shared-audio', size: 5000, mime: 'audio/mpeg' },
        { id: 'chart-s1', size: 200, mime: 'application/json' },
        { id: 'video-s1', size: 3000, mime: 'video/mp4' },
        { id: 'asset-s1', size: 400, mime: 'image/png' },
        { id: 'chart-s2', size: 300, mime: 'application/json' },
        { id: 'audio-root', size: 2000, mime: 'audio/ogg' },
        { id: 'chart-root-1', size: 250, mime: 'application/json' },
        { id: 'skin-prev', size: 500, mime: 'image/png' },
        { id: 'skin-tap', size: 600, mime: 'image/png' },
        { id: 'avatar-1', size: 700, mime: 'image/png' },
        { id: EDITOR_DRAFT_FILE_ID, size: 800, mime: 'application/json' },
        { id: 'orphan-old-skin', size: 900, mime: 'image/png' },
      ],
      albums: [album, rootSong],
      skins: [skin],
      avatarRef: 'idb://avatar-1',
      draftSavedAt: 123456,
    });

    expect(overview.totalFileCount).toBe(13);
    expect(overview.libraryBytes).toBe(100 + 5000 + 200 + 3000 + 400 + 300 + 2000 + 250);
    expect(overview.skinBytes).toBe(1100);
    expect(overview.avatarBytes).toBe(700);
    expect(overview.draftBytes).toBe(800);
    expect(overview.orphanFileIds).toEqual(['orphan-old-skin']);
    expect(overview.orphanBytes).toBe(900);
    expect(overview.albums[0].totalBytes).toBe(100 + 5000 + 200 + 3000 + 400 + 300);
    expect(overview.rootSongs).toHaveLength(1);
    expect(overview.rootSongs[0].totalBytes).toBe(2250);
  });

  it('estimates reclaimable bytes accurately when files are shared across songs', () => {
    const album: AlbumItem = {
      type: 'album',
      id: 'alb-1',
      title: 'Album 1',
      artist: '',
      cover: '',
      accentColor: '#22d3ee',
      basePath: '',
      songs: [
        makeSong('s1', { audio: 'idb://shared-audio' }),
        makeSong('s2', { audio: 'idb://shared-audio' }),
      ],
    };

    const overview = analyzeStorageSnapshot({
      fileEntries: [
        { id: 'shared-audio', size: 5000, mime: 'audio/mpeg' },
        { id: 'chart-s1', size: 200, mime: 'application/json' },
        { id: 'chart-s2', size: 300, mime: 'application/json' },
      ],
      albums: [album],
      skins: [],
      avatarRef: null,
      draftSavedAt: null,
    });

    // 只选 s1 时，shared-audio 仍被 s2 引用，只释放 chart-s1 (200)
    expect(estimateReclaimBytes(overview, new Set(), new Set(['s1']))).toBe(200);
    // 两首都选（或选整个专辑）时，shared-audio 也一起释放 (5500)
    expect(estimateReclaimBytes(overview, new Set(), new Set(['s1', 's2']))).toBe(5500);
    expect(estimateReclaimBytes(overview, new Set(['alb-1']), new Set())).toBe(5500);
  });

  it('countRefUsage strips idb:// prefix and tracks media/assets across albums', () => {
    const albums: AlbumItem[] = [
      {
        type: 'album',
        id: 'a1',
        title: 'A1',
        artist: '',
        cover: 'idb://cov-a1',
        accentColor: '#fff',
        basePath: '',
        songs: [
          makeSong('s1', {
            audio: 'idb://aud',
            bgImage: 'idb://bg1',
            assets: { fx: 'idb://fx1' },
          }),
        ],
      },
      {
        type: 'album',
        id: 'a2',
        title: 'A2',
        artist: '',
        cover: '',
        accentColor: '#fff',
        basePath: '',
        songs: [makeSong('s2', { audio: 'idb://aud' })],
      },
    ];

    const usageWithoutS1 = countRefUsage(albums, 's1');
    expect(usageWithoutS1.get('aud')).toBe(1);
    expect(usageWithoutS1.get('cov-a1')).toBe(1);
    expect(usageWithoutS1.get('bg1')).toBeUndefined();
    expect(usageWithoutS1.get('fx1')).toBeUndefined();
  });
});
