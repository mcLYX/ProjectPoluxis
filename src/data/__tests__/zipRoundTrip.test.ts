import { beforeEach, describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import type { AlbumItem, SongItem } from '../../types/beatmap';

const idbStore = new Map<string, Blob>();
const idbHashToId = new Map<string, string>();
let idSeq = 0;

vi.mock('../idb', () => ({
  generateId: (prefix = 'id') => `${prefix}-${++idSeq}`,
  storeFileDedup: async (file: Blob) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    const textKey = `${file.type}:${buf.length}:${Array.from(buf).join(',')}`;
    const existing = idbHashToId.get(textKey);
    if (existing) return `idb://${existing}`;
    const id = `f-${++idSeq}`;
    idbHashToId.set(textKey, id);
    idbStore.set(id, file);
    return `idb://${id}`;
  },
  getFile: async (id: string) => idbStore.get(id) ?? null,
  getCachedIdbUrl: () => undefined,
  resolveIdbUrl: async (ref: string) => ref,
}));

vi.mock('../../platform', () => ({
  getPlatform: async () => ({
    name: 'test',
    checkTextSafety: async () => ({ safe: true }),
  }),
}));

import { importZip, importLooseFiles, inspectZip } from '../zipImport';
import {
  buildAlbumZip,
  buildItemsZip,
  buildSongZip,
  specFromAlbum,
  specFromSong,
  type AlbumZipNode,
  type AlbumZipSpec,
  type SongZipSpec,
} from '../zipExport';

function zipFileFromEntries(entries: Record<string, string | Uint8Array>, fileName = 'pack.zip'): File {
  const data = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, val]) => [name, typeof val === 'string' ? strToU8(val) : val]),
    ),
  );
  return new File([data as unknown as BlobPart], fileName, { type: 'application/zip' });
}

function makeChartJson(title: string, difficulty: string, notesCount = 2): string {
  const notes = Array.from({ length: notesCount }, (_, i) => ({
    id: `n${i + 1}`,
    beat: i + 1,
    x: 0,
    y: 0,
    type: 'tap',
  }));
  return JSON.stringify({
    metadata: { title, artist: 'Tester', bpm: 140, difficulty },
    notes,
  });
}

const SAMPLE_LMS1 = '#LMS1\nM|1.0|Synth|-|-|15000|4/4|-|1|Synth|synth\nS|s|-|-|1|1|-\nP|p|1|-\nn|0|C4|4n|100|0|-\nT|t|Lead|neonLead|-\nA|1|p|-|-|-|-\n';
const SAMPLE_LC1 = [
  '#LC1',
  'P|#050c1e,#1b072c,#00f0ff|0|1|2',
  'C|LC1 Track|Composer|Hard Lv.7|15000|0|-|-|-|15|0|1|2',
  'N|100|0|0|t|2|-|-|-|-|0',
].join('\n');

beforeEach(() => {
  idbStore.clear();
  idbHashToId.clear();
  idSeq = 0;
});

describe('ZIP unified round-trip & import normalization', () => {
  it('单曲 buildSongZip -> importZip 导回为直接 SongItem（不套专辑壳），保留 noteCount / 媒体 / assets / .lms1', async () => {
    const spec: SongZipSpec = {
      id: 'neon-cyberspace', // 与内置 ID 同名，导回后应分配全新本地 ID
      dir: 'Solo Track',
      title: 'Solo Track',
      artist: 'Solo Artist',
      bpm: 165,
      accentColor: '#22d3ee',
      audioPath: 'base.lms1',
      coverPath: 'cover.png',
      bgImagePath: 'bg.png',
      bgVideoPath: '',
      storyboardPath: 'story.js',
      audio: new Blob([SAMPLE_LMS1], { type: 'text/x-lms1' }),
      cover: new Blob(['png-bytes'], { type: 'image/png' }),
      bgImage: new Blob(['bg-bytes'], { type: 'image/png' }),
      bgVideo: null,
      storyboard: new Blob(['export default {}'], { type: 'text/javascript' }),
      difficulties: [
        { name: 'Normal Lv.5', level: 5, file: { path: '0.json', blob: new Blob([makeChartJson('Solo Track', 'Normal Lv.5', 3)]) } },
      ],
      assets: [{ path: 'data.json', blob: new Blob(['{"x":1}']) }],
    };

    const built = await buildSongZip(spec);
    const zipFile = new File([built.bytes as unknown as BlobPart], 'Solo Track.zip', { type: 'application/zip' });
    const imported = await importZip(zipFile);

    expect(imported.albumCount).toBe(0);
    expect(imported.songCount).toBe(1);
    expect(imported.items).toHaveLength(1);
    expect(imported.items[0].type).toBe('song');

    const song = imported.items[0] as SongItem;
    expect(song.id).not.toBe('neon-cyberspace');
    expect(song.title).toBe('Solo Track');
    expect(song.bpm).toBe(165);
    expect(song.audio.startsWith('idb://')).toBe(true);
    expect(song.cover.startsWith('idb://')).toBe(true);
    expect(song.bgImage?.startsWith('idb://')).toBe(true);
    expect(song.storyboard?.startsWith('idb://')).toBe(true);
    expect(song.assets?.['data.json']?.startsWith('idb://')).toBe(true);
    expect(song.difficulties).toEqual([
      expect.objectContaining({ name: 'Normal', level: 5, noteCount: 3 }),
    ]);

    // 再经 specFromSong 导出一次，确认 .lms1 / cover / assets 无损往返
    const reSpec = await specFromSong(song);
    expect(reSpec.audioPath).toBe('base.lms1');
    expect(await reSpec.audio?.text()).toContain('#LMS1');
    expect(reSpec.coverPath).toBe('cover.png');
    expect(reSpec.assets).toHaveLength(1);
    expect(reSpec.assets[0].path).toBe('data.json');
  });

  it('嵌套+空子专辑 buildAlbumZip -> importZip 导回为原样组织 AlbumItem（含同名去重、封面与新 ID）', async () => {
    const albumSpec: AlbumZipSpec = {
      id: 'existing-album-id',
      dir: 'Root Album',
      title: 'Root Album',
      artist: 'VA',
      accentColor: '#f59e0b',
      coverPath: 'cover.jpg',
      cover: new Blob(['alb-cover'], { type: 'image/jpeg' }),
      children: [
        {
          kind: 'song',
          spec: {
            id: 's-dup-1',
            dir: 'Duplicate',
            title: 'Duplicate',
            artist: 'A',
            bpm: 120,
            audioPath: 'base.mp3',
            coverPath: 'cover.jpg',
            bgImagePath: '',
            bgVideoPath: '',
            storyboardPath: '',
            audio: new Blob(['mp3-1'], { type: 'audio/mpeg' }),
            cover: new Blob(['c-1'], { type: 'image/jpeg' }),
            bgImage: null,
            bgVideo: null,
            storyboard: null,
            difficulties: [{ name: 'Easy', level: 2, file: { path: '0.json', blob: new Blob([makeChartJson('Duplicate', 'Easy Lv.2', 2)]) } }],
            assets: [],
          },
        },
        {
          kind: 'song',
          spec: {
            id: 's-dup-2',
            dir: 'Duplicate',
            title: 'Duplicate',
            artist: 'B',
            bpm: 180,
            audioPath: 'base.mp3',
            coverPath: 'cover.jpg',
            bgImagePath: '',
            bgVideoPath: '',
            storyboardPath: '',
            audio: new Blob(['mp3-2'], { type: 'audio/mpeg' }),
            cover: new Blob(['c-2'], { type: 'image/jpeg' }),
            bgImage: null,
            bgVideo: null,
            storyboard: null,
            difficulties: [{ name: 'Hard', level: 9, file: { path: '0.json', blob: new Blob([makeChartJson('Duplicate', 'Hard Lv.9', 4)]) } }],
            assets: [],
          },
        },
        {
          kind: 'album',
          spec: {
            id: 'sub-album-id',
            dir: 'Nested Chapter',
            title: 'Nested Chapter',
            coverPath: 'cover.png',
            cover: new Blob(['sub-png'], { type: 'image/png' }),
            children: [
              {
                kind: 'song',
                spec: {
                  id: 's-inner',
                  dir: 'Inner Song',
                  title: 'Inner Song',
                  artist: 'C',
                  bpm: 200,
                  audioPath: 'base.ogg',
                  coverPath: 'cover.jpg',
                  bgImagePath: '',
                  bgVideoPath: '',
                  storyboardPath: '',
                  audio: new Blob(['ogg-3'], { type: 'audio/ogg' }),
                  cover: null,
                  bgImage: null,
                  bgVideo: null,
                  storyboard: null,
                  difficulties: [{ name: 'Insane', level: 13, file: { path: '0.json', blob: new Blob([makeChartJson('Inner Song', 'Insane Lv.13', 5)]) } }],
                  assets: [],
                },
              },
            ],
          },
        },
        {
          kind: 'album',
          spec: {
            id: 'empty-sub-id',
            dir: 'Empty Folder',
            title: 'Empty Folder',
            coverPath: 'cover.jpg',
            cover: null,
            children: [],
          },
        },
      ],
    };

    const built = await buildAlbumZip(albumSpec);
    const file = new File([built.bytes as unknown as BlobPart], 'Root Album.zip', { type: 'application/zip' });
    const imported = await importZip(file);

    expect(imported.albumCount).toBe(3); // Root + Nested + Empty
    expect(imported.songCount).toBe(3);
    expect(imported.items).toHaveLength(1);

    const root = imported.items[0] as AlbumItem;
    expect(root.type).toBe('album');
    expect(root.id).not.toBe('existing-album-id');
    expect(root.title).toBe('Root Album');
    expect(root.cover.startsWith('idb://')).toBe(true);
    expect(root.songs).toHaveLength(4);

    const firstSong = root.songs[0] as SongItem;
    const secondSong = root.songs[1] as SongItem;
    expect(firstSong.title).toBe('Duplicate');
    expect(secondSong.title).toBe('Duplicate');
    expect(firstSong.audio).not.toBe(secondSong.audio);
    expect(secondSong.difficulties[0].noteCount).toBe(4);

    const nested = root.songs[2] as AlbumItem;
    expect(nested.type).toBe('album');
    expect(nested.title).toBe('Nested Chapter');
    expect(nested.cover.startsWith('idb://')).toBe(true);
    expect(nested.songs).toHaveLength(1);
    expect((nested.songs[0] as SongItem).title).toBe('Inner Song');

    const emptySub = root.songs[3] as AlbumItem;
    expect(emptySub).toMatchObject({ type: 'album', title: 'Empty Folder', songs: [] });

    // 验证导回后再通过 specFromAlbum 仍能完整读取
    const nextSpec = await specFromAlbum(root);
    expect(nextSpec.children).toHaveLength(4);
    expect(nextSpec.cover).not.toBeNull();
  });

  it('带外层目录的服务器 beatmaps.json 包：剥离单外层、ID 全量重置、assets 不跨歌串台且无 storyboard 不乱抓', async () => {
    const manifest = {
      version: 1,
      items: [
        {
          type: 'album',
          id: 'builtin-collision',
          title: 'Server Pack',
          cover: 'Album/cover.jpg',
          songs: [
            {
              type: 'song',
              id: 'neon-cyberspace',
              title: 'With Storyboard',
              artist: 'A',
              bpm: 120,
              audio: 'Album/WithSB/base.mp3',
              storyboard: 'Album/WithSB/story.js',
              difficulties: [{ name: 'Hard', chartFile: 'Album/WithSB/0.json' }],
            },
            {
              type: 'song',
              id: 'another-song',
              title: 'Plain Song',
              artist: 'B',
              bpm: 130,
              audio: 'Album/Plain/base.mp3',
              difficulties: [{ name: 'Normal', chartFile: 'Album/Plain/0.json' }],
            },
          ],
        },
      ],
    };

    const file = zipFileFromEntries({
      'beatmaps/beatmaps.json': JSON.stringify(manifest),
      'beatmaps/Album/cover.jpg': 'alb-jpg',
      'beatmaps/Album/WithSB/base.mp3': 'a1',
      'beatmaps/Album/WithSB/story.js': 'export default {}',
      'beatmaps/Album/WithSB/fx.json': '{"fx":1}',
      'beatmaps/Album/WithSB/0.json': makeChartJson('With Storyboard', 'Hard', 2),
      'beatmaps/Album/Plain/base.mp3': 'a2',
      'beatmaps/Album/Plain/extra-config.json': '{"unused":true}',
      'beatmaps/Album/Plain/0.json': makeChartJson('Plain Song', 'Normal', 2),
    });

    const res = await importZip(file);
    expect(res.items).toHaveLength(1);
    const alb = res.items[0] as AlbumItem;
    expect(alb.id).not.toBe('builtin-collision');
    const withSb = alb.songs[0] as SongItem;
    const plain = alb.songs[1] as SongItem;

    expect(withSb.id).not.toBe('neon-cyberspace');
    // 只有 WithSB 同目录的 fx.json 被收录，不会把 Plain 目录的 extra-config.json 或 beatmaps.json 串进来
    expect(Object.keys(withSb.assets ?? {})).toEqual(['fx.json']);
    // 没有 storyboard 的歌不乱抓目录里的额外 .json
    expect(plain.assets).toBeUndefined();
  });

  it('无 beatmaps.json 的手打 2 级目录 + macOS 垃圾项 + cover.png + bg.png + bga.webm + chart.json 兜底 + 拒绝坏谱面', async () => {
    const file = zipFileFromEntries({
      '__MACOSX/Album/._cover.png': 'junk',
      'Album/.DS_Store': 'junk',
      'Album/cover.png': 'album-png',
      'Album/Song1/0.json': makeChartJson('One', 'Easy Lv.3', 2),
      'Album/Song1/cover.png': 'song1-png',
      'Album/Song1/bg.png': 'song1-bg',
      'Album/Song1/bga.webm': 'video-bytes',
      'Album/Sub/Song2/chart.json': makeChartJson('Two', 'Hard Lv.8', 6),
      'Album/Sub/Song2/bgm.ogg': 'ogg-bytes',
      'Album/Broken/0.json': '{"not": "a chart"}',
      'Album/Broken/readme.txt': 'hello',
    });

    const res = await importZip(file);
    expect(res.songCount).toBe(2);
    expect(res.items).toHaveLength(1);
    const root = res.items[0] as AlbumItem;
    expect(root.title).toBe('Album');
    expect(root.cover.startsWith('idb://')).toBe(true);

    const song1 = root.songs.find((s) => s.type === 'song') as SongItem;
    expect(song1.title).toBe('One');
    expect(song1.cover.startsWith('idb://')).toBe(true);
    expect(song1.bgImage?.startsWith('idb://')).toBe(true);
    expect(song1.bgVideo?.startsWith('idb://')).toBe(true);
    // bga.webm 绝不能被误拾取为音频
    expect(song1.audio).toBe('');

    const sub = root.songs.find((s) => s.type === 'album') as AlbumItem;
    expect(sub.title).toBe('Sub');
    const song2 = sub.songs[0] as SongItem;
    expect(song2.title).toBe('Two');
    expect(song2.audio.startsWith('idb://')).toBe(true);
    expect(song2.difficulties[0]).toMatchObject({ name: 'Hard', level: 8, noteCount: 6 });

    // Broken 文件夹的 0 难度空壳不得入库，且 warnings 有跳过提示
    expect(res.warnings?.some((w) => w.includes('Broken'))).toBe(true);
  });

  it('inspectZip：兼容嵌套专辑、损坏的 info.json 回退、大小写不敏感 chartFile，并保留原始 zip 路径', async () => {
    const file = zipFileFromEntries({
      '__MACOSX/._x': 'junk',
      'Outer/TrackA/info.json': '{bad-json',
      'Outer/TrackA/0.json': makeChartJson('Track A', 'Normal', 2),
      'Outer/TrackA/base.mp3': 'mp3',
      'Outer/TrackB/info.json': JSON.stringify({
        title: 'Track B',
        audio: 'Audio.OGG',
        difficulties: [{ name: 'Insane', level: 12, chartFile: 'Charts/Main.JSON' }],
      }),
      'Outer/TrackB/charts/main.json': makeChartJson('Track B', 'Insane Lv.12', 3),
      'Outer/TrackB/audio.ogg': 'ogg',
    });

    const res = await inspectZip(file);
    expect(res.candidates).toHaveLength(2);
    expect(res.candidates[0]).toMatchObject({
      chartPath: 'Outer/TrackA/0.json',
      audioPath: 'Outer/TrackA/base.mp3',
    });
    expect(res.candidates[1]).toMatchObject({
      chartPath: 'Outer/TrackB/charts/main.json',
      audioPath: 'Outer/TrackB/audio.ogg',
    });
    expect(res.candidates[1].label).toContain('Insane Lv.12');
  });

  it('importLooseFiles：多选多个谱面（含 .lc1 + .json）合并为多难度并支持真音频 > .lms1', async () => {
    const f0 = new File([makeChartJson('Loose Multi', 'Easy Lv.3', 2)], '0.json', { type: 'application/json' });
    const f1 = new File([SAMPLE_LC1], '1.lc1', { type: 'text/plain' });
    const fLms1 = new File([SAMPLE_LMS1], 'score.lms1', { type: 'text/x-lms1' });
    const fMp3 = new File(['real-mp3'], 'song.mp3', { type: 'audio/mpeg' });
    const fCover = new File(['cover'], 'cover.png', { type: 'image/png' });

    const res = await importLooseFiles([f0, f1, fLms1, fMp3, fCover]);
    expect(res.songCount).toBe(1);
    expect(res.albumCount).toBe(0);
    expect(res.items).toHaveLength(1);
    const song = res.items[0] as SongItem;
    expect(song.difficulties).toHaveLength(2);
    expect(song.difficulties[0]).toMatchObject({ name: 'Easy', level: 3 });
    expect(song.difficulties[1]).toMatchObject({ name: 'Hard', level: 7 });
    // 真音频优先
    const audioId = song.audio.replace('idb://', '');
    expect(await idbStore.get(audioId)?.text()).toBe('real-mp3');
  });

  it('批量混合导出 buildItemsZip -> importZip 原样还原多个专辑与独立曲目（不额外套壳）', async () => {
    const mkSongSpec = (id: string, title: string): SongZipSpec => ({
      id,
      dir: title,
      title,
      artist: 'VA',
      bpm: 128,
      audioPath: 'base.mp3',
      coverPath: 'cover.jpg',
      bgImagePath: '',
      bgVideoPath: '',
      storyboardPath: '',
      audio: new Blob([`audio-${id}`], { type: 'audio/mpeg' }),
      cover: null,
      bgImage: null,
      bgVideo: null,
      storyboard: null,
      difficulties: [
        { name: 'Normal', level: 5, file: { path: '0.json', blob: new Blob([makeChartJson(title, 'Normal Lv.5', 2)]) } },
      ],
      assets: [],
    });

    const nodes: AlbumZipNode[] = [
      {
        kind: 'album',
        spec: {
          id: 'alb-a',
          dir: 'Pack A',
          title: 'Pack A',
          coverPath: 'cover.jpg',
          cover: null,
          children: [{ kind: 'song', spec: mkSongSpec('s-a1', 'Song A1') }],
        },
      },
      {
        kind: 'album',
        spec: {
          id: 'alb-b',
          dir: 'Pack B',
          title: 'Pack B',
          coverPath: 'cover.jpg',
          cover: null,
          children: [{ kind: 'song', spec: mkSongSpec('s-b1', 'Song B1') }],
        },
      },
      {
        kind: 'song',
        spec: mkSongSpec('s-solo', 'Root Solo'),
      },
    ];

    const built = await buildItemsZip(nodes);
    const file = new File([built.bytes as unknown as BlobPart], 'backup.zip', { type: 'application/zip' });
    const imported = await importZip(file);

    expect(imported.albumCount).toBe(2);
    expect(imported.songCount).toBe(3);
    expect(imported.items.map((it) => `${it.type}:${it.title}`)).toEqual([
      'album:Pack A',
      'album:Pack B',
      'song:Root Solo',
    ]);
  });
});
