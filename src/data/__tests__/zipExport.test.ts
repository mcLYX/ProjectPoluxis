import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import {
  allocateUniqueDir,
  audioExtOf,
  buildAlbumZip,
  buildInfoJson,
  buildSongZip,
  sanitizeZipName,
  specFromChart,
  type AlbumZipSpec,
  type SongZipSpec,
} from '../zipExport';
import type { SongItem } from '../../types/beatmap';

/**
 * zip 导出的核心契约：**产物必须能被本项目自己的 `importZip` 读回**。
 * 这些用例锁住 info.json 的字段形状与 zip 内布局 —— 改了就会静默丢资源。
 */

/** 组一个最小的 spec（音频/封面/故事板/两档谱面/一个 asset 齐全）。 */
function fullSpec(over: Partial<SongZipSpec> = {}): SongZipSpec {
  return {
    dir: '测试歌曲',
    title: '测试歌曲',
    artist: 'Someone',
    bpm: 238,
    accentColor: '#fa0407',
    audioPath: 'base.mp3',
    coverPath: 'cover.jpg',
    bgImagePath: '',
    bgVideoPath: '',
    storyboardPath: 'story.js',
    // 内联 blob：本组用例只关心布局与 info.json 形状，不依赖 idb
    // （从 idb 取引用是 specFromSong 的职责，另由其自身保证）。
    audio: new Blob(['ID3-audio']),
    cover: new Blob(['jpeg-bytes']),
    bgImage: null,
    bgVideo: null,
    storyboard: new Blob(['export default { create() {} }']),
    difficulties: [
      { name: 'Hard', level: 14, file: { path: '0.json', blob: new Blob(['{"notes":[]}']) } },
      { name: 'Easy', level: 3, file: { path: '1.json', blob: new Blob(['{"notes":[]}']) } },
    ],
    assets: [{ path: 'noise-domains.json', blob: new Blob(['{"version":1}']) }],
    ...over,
  };
}

describe('sanitizeZipName', () => {
  it('去掉文件系统敏感字符，保留中文', () => {
    expect(sanitizeZipName('Verrückt')).toBe('Verrückt');
    expect(sanitizeZipName('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j');
    expect(sanitizeZipName('trailing...')).toBe('trailing');
  });

  it('空/全非法 → 回落 fallback', () => {
    expect(sanitizeZipName('', 'fallback')).toBe('fallback');
    expect(sanitizeZipName('///', 'fallback')).toBe('fallback');
  });
});

describe('buildInfoJson', () => {
  it('字段形状与 zipImport.buildSongFromInfo 对齐', () => {
    const info = JSON.parse(
      buildInfoJson(fullSpec(), {
        audio: true,
        cover: true,
        storyboard: true,
        bgImage: false,
        bgVideo: false,
        assets: ['noise-domains.json'],
        difficulties: [
          { name: 'Hard', level: 14, path: '0.json' },
          { name: 'Easy', level: 3, path: '1.json' },
        ],
      }),
    );
    expect(info.title).toBe('测试歌曲');
    expect(info.artist).toBe('Someone');
    expect(info.bpm).toBe(238);
    expect(info.accentColor).toBe('#fa0407');
    expect(info.audio).toBe('base.mp3');
    expect(info.cover).toBe('cover.jpg');
    expect(info.storyboard).toBe('story.js');
    // 显式声明 assets（导入时优先于约定扫描）
    expect(info.assets).toEqual(['noise-domains.json']);
    expect(info.difficulties).toEqual([
      { name: 'Hard', level: 14, chartFile: '0.json' },
      { name: 'Easy', level: 3, chartFile: '1.json' },
    ]);
  });

  it('文件没落地时不写对应字段（避免导入后指向不存在的路径）', () => {
    const info = JSON.parse(
      buildInfoJson(fullSpec(), {
        audio: false,
        cover: false,
        storyboard: false,
        bgImage: false,
        bgVideo: false,
        assets: [],
        difficulties: [
          { name: 'Hard', level: 14, path: '0.json' },
          { name: 'Easy', level: 3, path: '1.json' },
        ],
      }),
    );
    expect(info.audio).toBeUndefined();
    expect(info.cover).toBeUndefined();
    expect(info.storyboard).toBeUndefined();
    expect(info.assets).toBeUndefined();
    // 难度列表始终写出（它是歌曲存在的前提）
    expect(info.difficulties).toHaveLength(2);
  });
});

describe('buildSongZip', () => {
  it('zip 内布局：<目录>/info.json + 各文件，且不含目录条目', async () => {
    const built = await buildSongZip(fullSpec());
    const entries = Object.keys(unzipSync(built.bytes)).sort();
    expect(entries).toEqual(
      [
        '测试歌曲/0.json',
        '测试歌曲/1.json',
        '测试歌曲/base.mp3',
        '测试歌曲/cover.jpg',
        '测试歌曲/info.json',
        '测试歌曲/noise-domains.json',
        '测试歌曲/story.js',
      ].sort(),
    );
    // info.json 是普通文件，不是以 / 结尾的目录条目
    expect(entries.some((e) => e.endsWith('/'))).toBe(false);
  });

  it('往返：info.json 里的每个引用都指向 zip 内真实存在的条目', async () => {
    const built = await buildSongZip(fullSpec());
    const files = unzipSync(built.bytes);
    const info = JSON.parse(new TextDecoder().decode(files['测试歌曲/info.json']));
    // 导入器正是按这些相对路径在 zip 内找文件，缺一个就是静默丢资源
    for (const p of [
      info.audio,
      info.cover,
      info.storyboard,
      ...info.assets,
      ...info.difficulties.map((d: { chartFile: string }) => d.chartFile),
    ]) {
      expect(files[`测试歌曲/${p}`]).toBeDefined();
    }
  });

  it('音频/封面/故事板缺失都属正常，只有谱面缺失才进 skipped', async () => {
    const built = await buildSongZip(fullSpec({ audio: null, storyboard: null }));
    // 可选资源缺失不该打扰用户 —— 导出"没挂 story.js 的歌"是完全正常的
    expect(built.skipped).toEqual([]);
    const files = unzipSync(built.bytes);
    expect(files['测试歌曲/base.mp3']).toBeUndefined();
    const info = JSON.parse(new TextDecoder().decode(files['测试歌曲/info.json']));
    expect(info.audio).toBeUndefined();
    expect(info.storyboard).toBeUndefined();
    // 内联 blob 的谱面仍在
    expect(info.difficulties).toHaveLength(2);
  });

  it('谱面缺失才进 skipped（那一档等于丢了，必须让用户知道）', async () => {
    const spec = fullSpec();
    spec.difficulties[1].file.blob = null;
    const built = await buildSongZip(spec);
    expect(built.skipped).toContain('1.json');
    expect(built.skipped).not.toContain('0.json');
  });

  it('info.json 不声明未落地的难度（回归：曾指向包内不存在的谱面）', async () => {
    const spec = fullSpec();
    spec.difficulties[1].file.blob = null;
    const built = await buildSongZip(spec);
    const files = unzipSync(built.bytes);
    const info = JSON.parse(new TextDecoder().decode(files['测试歌曲/info.json']));
    expect(info.difficulties).toEqual([{ name: 'Hard', level: 14, chartFile: '0.json' }]);
  });

  it('背景媒体缺失时不声明 bgImage/bgVideo（回归：曾恒为 true）', async () => {
    const built = await buildSongZip(
      fullSpec({ bgImagePath: 'bg.jpg', bgImage: null, bgVideoPath: 'bga.mp4', bgVideo: null }),
    );
    const files = unzipSync(built.bytes);
    const info = JSON.parse(new TextDecoder().decode(files['测试歌曲/info.json']));
    expect(info.bgImage).toBeUndefined();
    expect(info.bgVideo).toBeUndefined();
  });

  it('assets 只声明真正落地的文件', async () => {
    const built = await buildSongZip(
      fullSpec({
        assets: [
          { path: 'noise-domains.json', blob: new Blob(['{"version":1}']) },
          { path: 'missing.json', blob: null },
        ],
      }),
    );
    const files = unzipSync(built.bytes);
    const info = JSON.parse(new TextDecoder().decode(files['测试歌曲/info.json']));
    expect(info.assets).toEqual(['noise-domains.json']);
  });

  it('fileCount 必须等于 zip 里的实际条目数（回归：曾因重复写入多报）', async () => {
    // 背景：实现里一度把 bgVideo / difficulties 各写了两遍（批量替换 putOptional→put
    // 时旧行没删）。同名 key 覆盖 → 包里文件数不变，但计数累加了两次，
    // toast 报"9 个文件"而包里只有 6 个。计数改为直接取实际条目数来杜绝。
    const spec = fullSpec({
      bgVideoPath: 'bga.mp4',
      bgVideo: new Blob(['video']),
      difficulties: [
        { name: 'A', level: 1, file: { path: '0.json', blob: new Blob(['{}']) } },
        { name: 'B', level: 2, file: { path: '1.json', blob: new Blob(['{}']) } },
        { name: 'C', level: 3, file: { path: '2.json', blob: new Blob(['{}']) } },
      ],
    });
    const built = await buildSongZip(spec);
    const entries = Object.keys(unzipSync(built.bytes));
    expect(built.fileCount).toBe(entries.length);
  });

  it('目录名被净化后同时用于 zip 内路径', async () => {
    const built = await buildSongZip(fullSpec({ dir: 'a/b:c' }));
    expect(Object.keys(unzipSync(built.bytes)).every((k) => k.startsWith('a b c/'))).toBe(true);
  });
});

/* ---------------------------------------------------------------- editor 专用 */

/** 一首只有 idb 引用的本地歌曲（引用读不到 → 媒体会缺失，正是要覆盖的场景）。 */
function songStub(over: Partial<SongItem> = {}): SongItem {
  return {
    type: 'song',
    id: 's1',
    title: '库里的标题',
    artist: '库里的作者',
    bpm: 200,
    audio: 'idb://audio',
    cover: 'idb://cover',
    basePath: '',
    difficulties: [
      { name: 'Easy', level: 3, chartFile: 'idb://c0' },
      { name: 'Hard', level: 14, chartFile: 'idb://c1' },
    ],
    ...over,
  } as SongItem;
}

describe('specFromChart（编辑器「导出 zip」）', () => {
  it('不绑定歌曲也能导出：包里有谱面，且 info.json 不写媒体字段', async () => {
    const spec = await specFromChart({
      chartJson: '{"notes":[{"beat":1}],"marker":"LIVE"}',
      title: '自由编辑的谱面',
      artist: 'me',
      bpm: 120,
      diffName: 'Custom',
      diffLevel: 5,
      song: null,
      diffIndex: -1,
    });
    expect(spec.difficulties).toHaveLength(1);
    expect(spec.audio).toBeNull();

    const built = await buildSongZip(spec);
    const files = unzipSync(built.bytes);
    const dir = '自由编辑的谱面';
    const info = JSON.parse(new TextDecoder().decode(files[`${dir}/info.json`]));
    // 谱面内容必须是编辑器实时那份
    expect(new TextDecoder().decode(files[`${dir}/0.json`])).toContain('LIVE');
    expect(info.difficulties).toEqual([{ name: 'Custom', level: 5, chartFile: '0.json' }]);
    // 没绑定歌曲 → 不该凭空写出媒体/assets 字段
    expect(info.audio).toBeUndefined();
    expect(info.assets).toBeUndefined();
  });

  it('绑定歌曲时导出全部难度，且只有当前那一档（diffIndex）用实时内容', async () => {
    const spec = await specFromChart({
      chartJson: '{"marker":"LIVE-2"}',
      title: 'T',
      artist: 'A',
      bpm: 200,
      diffName: 'Hard',
      diffLevel: 14,
      song: songStub(),
      diffIndex: 1,
    });
    // 两档都在
    expect(spec.difficulties).toHaveLength(2);
    // 当前档（index 1）用的是实时内容
    const cur = await spec.difficulties[1].file.blob?.text();
    expect(cur).toContain('LIVE-2');
    // 另一档来自库里（此处 idb 读不到 → null），但**槽位仍在**，不会把别的难度覆盖掉
    expect(spec.difficulties[0].file.path).toBe('0.json');
    expect(spec.difficulties[0].file.blob).toBeNull();
  });

  it('diffIndex 越界/-1 → 退化为只导出当前这一份（不误覆盖第 0 档）', async () => {
    const spec = await specFromChart({
      chartJson: '{"marker":"LIVE"}',
      title: 'T',
      artist: 'A',
      bpm: 200,
      song: songStub(),
      diffIndex: -1,
    });
    expect(spec.difficulties).toHaveLength(1);
    expect(spec.difficulties[0].file.path).toBe('0.json');
    expect(await spec.difficulties[0].file.blob?.text()).toContain('LIVE');
  });
});

describe('specFromChart 音频覆盖（编辑器导入的音频要随包走）', () => {
  it('audioOverride 优先于 song.audio，且扩展名跟随实际内容', async () => {
    const live = new Blob(['OggS-new-audio'], { type: 'audio/ogg' });
    const spec = await specFromChart({
      chartJson: '{"notes":[]}',
      title: 'T',
      artist: 'A',
      bpm: 200,
      song: songStub(),
      diffIndex: 0,
      audioOverride: live,
      audioExtHint: 'ogg',
    });
    // 用的是新导入的音频，而不是库里的
    expect(await spec.audio?.text()).toBe('OggS-new-audio');
    // 扩展名跟着实际格式走，不能仍写成库里的 mp3
    expect(spec.audioPath).toBe('base.ogg');
  });

  it('不传 audioOverride 时沿用 song.audio（行为不变）', async () => {
    const spec = await specFromChart({
      chartJson: '{"notes":[]}',
      title: 'T',
      artist: 'A',
      bpm: 200,
      song: songStub({ audio: 'https://x.test/a.ogg' }),
      diffIndex: 0,
    });
    // songStub 的 audio 是 idb://（读不到）→ null，但 audioPath 仍按引用推断出 .ogg
    expect(spec.audioPath).toBe('base.ogg');
    expect(spec.audio).toBeNull();
  });
});

describe('audioExtOf', () => {
  it('优先用文件名，其次 MIME（含 .lms1）', () => {
    expect(audioExtOf(new File(['x'], 'song.FLAC'))).toBe('flac');
    expect(audioExtOf(new File(['#LMS1\n'], 'score.lms1'))).toBe('lms1');
    expect(audioExtOf(new Blob(['x'], { type: 'audio/mpeg' }))).toBe('mp3');
    expect(audioExtOf(new Blob(['x'], { type: 'audio/ogg' }))).toBe('ogg');
    expect(audioExtOf(new Blob(['#LMS1\n'], { type: 'text/x-lms1' }))).toBe('lms1');
    expect(audioExtOf(null)).toBeUndefined();
  });

  it('specFromChart 遇无后缀无 MIME 的 #LMS1 Blob 时仍嗅探导出为 base.lms1 (Route B)', async () => {
    const lms1Blob = new Blob(['#LMS1\nM|1.0|T|-|-|12000|4/4|-|1|T|t\n']);
    const spec = await specFromChart({
      chartJson: '{"notes":[]}',
      title: 'T',
      artist: 'A',
      bpm: 120,
      diffIndex: -1,
      audioOverride: lms1Blob,
    });
    expect(spec.audioPath).toBe('base.lms1');
  });
});

describe('buildAlbumZip', () => {
  it('生成根 beatmaps.json + 每首歌 info.json，支持嵌套子专辑与空专辑，且同名目录自动去重', async () => {
    const albumSpec: AlbumZipSpec = {
      id: 'alb-root',
      dir: 'My Pack',
      title: 'My Pack',
      artist: 'VA',
      accentColor: '#38bdf8',
      coverPath: 'cover.png',
      cover: new Blob(['png-cover'], { type: 'image/png' }),
      children: [
        { kind: 'song', spec: fullSpec({ id: 's1', dir: 'Track', title: 'Track' }) },
        { kind: 'song', spec: fullSpec({ id: 's2', dir: 'Track', title: 'Track', bpm: 150 }) },
        {
          kind: 'album',
          spec: {
            id: 'alb-sub',
            dir: 'Sub Pack',
            title: 'Sub Pack',
            artist: 'Sub Artist',
            coverPath: 'cover.jpg',
            cover: new Blob(['sub-cover'], { type: 'image/jpeg' }),
            children: [
              { kind: 'song', spec: fullSpec({ id: 's3', dir: 'Inner', title: 'Inner' }) },
            ],
          },
        },
        {
          kind: 'album',
          spec: {
            id: 'alb-empty',
            dir: 'Empty Album',
            title: 'Empty Album',
            coverPath: 'cover.jpg',
            cover: null,
            children: [],
          },
        },
      ],
    };

    const built = await buildAlbumZip(albumSpec);
    const files = unzipSync(built.bytes);
    const names = Object.keys(files);

    expect(built.fileCount).toBe(names.length);
    expect(built.skipped).toEqual([]);
    expect(files['beatmaps.json']).toBeDefined();
    expect(files['My Pack/cover.png']).toBeDefined();
    expect(files['My Pack/Track/info.json']).toBeDefined();
    expect(files['My Pack/Track (2)/info.json']).toBeDefined();
    expect(files['My Pack/Sub Pack/cover.jpg']).toBeDefined();
    expect(files['My Pack/Sub Pack/Inner/info.json']).toBeDefined();

    const manifest = JSON.parse(new TextDecoder().decode(files['beatmaps.json']));
    expect(manifest.version).toBe(1);
    expect(manifest.items).toHaveLength(1);
    const root = manifest.items[0];
    expect(root.type).toBe('album');
    expect(root.title).toBe('My Pack');
    expect(root.cover).toBe('My Pack/cover.png');
    expect(root.songs).toHaveLength(4);

    // 同名曲目目录自动编号去重，但清单元数据保留原标题且相对路径全部真实存在
    expect(root.songs[0].title).toBe('Track');
    expect(root.songs[0].audio).toBe('My Pack/Track/base.mp3');
    expect(root.songs[1].title).toBe('Track');
    expect(root.songs[1].audio).toBe('My Pack/Track (2)/base.mp3');
    expect(files[root.songs[1].difficulties[0].chartFile]).toBeDefined();

    // 子专辑与空子专辑均完整保留
    expect(root.songs[2].type).toBe('album');
    expect(root.songs[2].cover).toBe('My Pack/Sub Pack/cover.jpg');
    expect(root.songs[2].songs[0].difficulties[0].chartFile).toBe('My Pack/Sub Pack/Inner/0.json');
    expect(root.songs[3]).toMatchObject({ type: 'album', title: 'Empty Album', songs: [] });
  });

  it('allocateUniqueDir 大小写不敏感分配唯一目录名', () => {
    const used = new Set<string>();
    expect(allocateUniqueDir(used, 'Song', 'song')).toBe('Song');
    expect(allocateUniqueDir(used, 'song', 'song')).toBe('song (2)');
    expect(allocateUniqueDir(used, 'SONG', 'song')).toBe('SONG (3)');
  });
});
