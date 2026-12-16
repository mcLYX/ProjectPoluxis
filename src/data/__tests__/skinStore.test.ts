import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type { SkinMeta } from '../../types/game';

/** 共享文件存储 / 皮肤表 / 哈希索引都活在 IndexedDB 里，单测用内存替身整体替换。 */
const env = vi.hoisted(() => {
  const files = new Map<string, Blob>();
  const skins = new Map<string, SkinMeta>();
  /** 每次 deleteFiles 的入参，用来断言「级联删了哪些引用」。 */
  const deletedRefs: string[][] = [];
  let seq = 0;
  return {
    files,
    skins,
    deletedRefs,
    nextId(prefix = 'f'): string {
      seq += 1;
      return `${prefix}-${seq}`;
    },
    reset(): void {
      files.clear();
      skins.clear();
      deletedRefs.length = 0;
      seq = 0;
    },
  };
});

vi.mock('../idb', () => ({
  generateId: (prefix = 'id') => env.nextId(prefix),
  storeFile: async (blob: Blob) => {
    const id = env.nextId('file');
    env.files.set(id, blob);
    return `idb://${id}`;
  },
  deleteFiles: async (refs: string[]) => {
    env.deletedRefs.push([...refs]);
    for (const ref of refs) env.files.delete(ref.startsWith('idb://') ? ref.slice('idb://'.length) : ref);
  },
  deleteSkin: async (id: string) => {
    env.skins.delete(id);
  },
  getSkin: async (id: string) => env.skins.get(id),
  getFile: async (id: string) => env.files.get(id) ?? null,
  listSkins: async () => Array.from(env.skins.values()),
  putSkin: async (meta: SkinMeta) => {
    env.skins.set(meta.id, meta);
  },
  resolveIdbUrl: async (ref: string) => ref,
  stripIdbPrefix: (ref: string) => (ref.startsWith('idb://') ? ref.slice('idb://'.length) : ref),
}));

import {
  deleteSkin,
  getSkinSoundBlob,
  getSkinSoundUrl,
  importSkinZip,
  resolveSkinSoundUrls,
} from '../skinStore';

/** 只回显 key 的 t()：错误文案在断言里用 key 前缀比对，避免锁死具体措辞。 */
const t = (key: string) => key;

function makeZip(entries: Record<string, string | Uint8Array>, fileName = 'skin.zip'): File {
  const data = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, val]) => [name, typeof val === 'string' ? strToU8(val) : val]),
    ),
  );
  return new File([data as unknown as BlobPart], fileName, { type: 'application/zip' });
}

/** 任意占位字节（内容不参与校验，只有扩展名与是否存在有意义）。 */
const PNG = strToU8('png-bytes');
const MP3 = strToU8('mp3-bytes');

const manifest = (patch: Record<string, unknown>): string => JSON.stringify({ name: '测试皮肤', ...patch });

beforeEach(() => {
  env.reset();
});

describe('importSkinZip —— skin.json 的 maps / sounds 组合', () => {
  it('接受只有贴图映射的旧皮肤包', async () => {
    const file = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png', touch: 'touch.png' } }),
      'tap.png': PNG,
      'touch.png': PNG,
    });

    const meta = await importSkinZip(file, t);

    expect(Object.keys(meta.maps).sort()).toEqual(['tap', 'touch']);
    for (const ref of Object.values(meta.maps)) expect(ref.startsWith('idb://')).toBe(true);
    // 旧包没有 sounds → 字段整体缺省（而不是空对象），音效槽位全部回退内置合成音。
    expect(meta.sounds).toBeUndefined();
  });

  it('接受只有打击音的纯音效包', async () => {
    const file = makeZip({
      'skin.json': manifest({ sounds: { tap: 'tap.mp3', slide: 'slide.ogg' } }),
      'tap.mp3': MP3,
      'slide.ogg': MP3,
    });

    const meta = await importSkinZip(file, t);

    expect(meta.maps).toEqual({});
    expect(Object.keys(meta.sounds ?? {}).sort()).toEqual(['slide', 'tap']);
  });

  it('接受 maps + sounds 同时存在的包', async () => {
    const file = makeZip({
      'skin.json': manifest({
        author: 'someone',
        preview: 'preview.jpg',
        maps: { tap: 'tap.png', projTap: 'projTap.png', projection: 'guide.png' },
        sounds: { tap: 'tap.wav', touch: 'touch.m4a', slide: 'slide.ogg' },
      }),
      'tap.png': PNG,
      'projTap.png': PNG,
      'guide.png': PNG,
      'preview.jpg': PNG,
      'tap.wav': MP3,
      'touch.m4a': MP3,
      'slide.ogg': MP3,
    });

    const meta = await importSkinZip(file, t);

    expect(meta.author).toBe('someone');
    expect(meta.preview?.startsWith('idb://')).toBe(true);
    expect(Object.keys(meta.maps).sort()).toEqual(['projTap', 'projection', 'tap']);
    expect(Object.keys(meta.sounds ?? {}).sort()).toEqual(['slide', 'tap', 'touch']);
    // 每个引用都指向共享文件存储里真实存在的 blob。
    for (const ref of [...Object.values(meta.maps), ...Object.values(meta.sounds ?? {})]) {
      expect(ref.startsWith('idb://')).toBe(true);
      expect(env.files.has(ref.slice('idb://'.length))).toBe(true);
    }
  });

  it('maps 与 sounds 都为空时报错', async () => {
    const bothEmpty = makeZip({ 'skin.json': manifest({ maps: {}, sounds: {} }) });
    await expect(importSkinZip(bothEmpty, t)).rejects.toThrow('skin.error.noContent');

    // 两个字段都缺省同样没有任何内容可用。
    const neither = makeZip({ 'skin.json': manifest({}) });
    await expect(importSkinZip(neither, t)).rejects.toThrow('skin.error.noContent');

    // 只有空字符串 / 非字符串值也不算声明。
    const blank = makeZip({ 'skin.json': manifest({ maps: { tap: '   ' }, sounds: { tap: 42 } }) });
    await expect(importSkinZip(blank, t)).rejects.toThrow('skin.error.noContent');
  });

  it('sounds 是数组 / 字符串 / 数字时报错，null 视作未声明', async () => {
    for (const bad of [[], ['tap.mp3'], 'tap.mp3', 42, true]) {
      const zip = makeZip({ 'skin.json': manifest({ maps: { tap: 'tap.png' }, sounds: bad }), 'tap.png': PNG });
      await expect(importSkinZip(zip, t)).rejects.toThrow('skin.error.badSounds');
    }

    // null 与 undefined 等价（旧包可能写了 "sounds": null），只校验 maps。
    const legacyNull = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png' }, sounds: null }),
      'tap.png': PNG,
    });
    const meta = await importSkinZip(legacyNull, t);
    expect(meta.maps.tap?.startsWith('idb://')).toBe(true);
    expect(meta.sounds).toBeUndefined();
  });

  it('未声明的音频文件存在于包内也没关系，声明了却缺失才报错', async () => {
    // 包内多出未被引用的音频：合法。
    const extra = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png' } }),
      'tap.png': PNG,
      'unused.mp3': MP3,
    });
    await expect(importSkinZip(extra, t)).resolves.toBeTruthy();

    // sounds 声明了但包内没有：报错并指出缺哪个文件。
    const missingSound = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png' }, sounds: { tap: 'nope.mp3' } }),
      'tap.png': PNG,
    });
    await expect(importSkinZip(missingSound, t)).rejects.toThrow(/skin\.error\.missingFile.*nope\.mp3/);

    // preview 缺失同样算缺失文件。
    const missingPreview = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png' }, preview: 'missing.jpg' }),
      'tap.png': PNG,
    });
    await expect(importSkinZip(missingPreview, t)).rejects.toThrow(/missing\.jpg/);
  });

  it('sounds 引用了非音频扩展名时报错（图片同规则）', async () => {
    const badAudio = makeZip({
      'skin.json': manifest({ sounds: { tap: 'tap.txt' } }),
      'tap.txt': MP3,
    });
    await expect(importSkinZip(badAudio, t)).rejects.toThrow(/skin\.error\.unsupportedAudio.*tap\.txt/);

    const badImage = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.mp3' } }),
      'tap.mp3': MP3,
    });
    await expect(importSkinZip(badImage, t)).rejects.toThrow(/skin\.error\.unsupportedImage.*tap\.mp3/);
  });

  it('skin.json 位于子目录时，按包内相对路径解析引用', async () => {
    const file = makeZip({
      'my-skin/skin.json': manifest({ maps: { tap: 'tap.png' }, sounds: { tap: 'tap.mp3' } }),
      'my-skin/tap.png': PNG,
      'my-skin/tap.mp3': MP3,
    });
    const meta = await importSkinZip(file, t);
    expect(Object.keys(meta.maps)).toEqual(['tap']);
    expect(Object.keys(meta.sounds ?? {})).toEqual(['tap']);
  });

  it('导入后 SkinMeta.sounds 保存的是 idb:// 引用，且能读回原始 blob', async () => {
    const file = makeZip({
      'skin.json': manifest({ sounds: { tap: 'tap.mp3', touch: 'touch.mp3' } }),
      'tap.mp3': MP3,
      'touch.mp3': MP3,
    });

    const meta = await importSkinZip(file, t);
    const tapRef = meta.sounds?.tap;
    expect(tapRef).toMatch(/^idb:\/\//);

    const blob = await getSkinSoundBlob(tapRef as string);
    expect(blob).not.toBeNull();
    expect(new TextDecoder().decode(await (blob as Blob).arrayBuffer())).toBe('mp3-bytes');
    // 存进共享文件存储时带了正确的 MIME，解码器才能识别。
    expect((blob as Blob).type).toBe('audio/mpeg');

    await expect(getSkinSoundUrl(tapRef as string)).resolves.toBe(tapRef);
    // 文件被清理后不再返回 url，由调用方回退内置合成音。
    env.files.delete((tapRef as string).slice('idb://'.length));
    await expect(getSkinSoundUrl(tapRef as string)).resolves.toBeNull();
    await expect(getSkinSoundBlob(tapRef as string)).resolves.toBeNull();
  });
});

describe('resolveSkinSoundUrls', () => {
  function metaWithSounds(sounds?: SkinMeta['sounds']): SkinMeta {
    return { id: 's1', name: 's1', createdAt: 0, maps: {}, ...(sounds ? { sounds } : {}) };
  }

  it('只返回「声明过且文件仍在」的槽位', async () => {
    env.files.set('live', new Blob([MP3 as unknown as BlobPart], { type: 'audio/mpeg' }));
    const meta = metaWithSounds({ tap: 'idb://live', touch: 'idb://gone', slide: 'idb://live' });

    const urls = await resolveSkinSoundUrls(meta);
    expect(Object.keys(urls).sort()).toEqual(['slide', 'tap']);
    expect(urls.touch).toBeUndefined();
  });

  it('没有 sounds / 传 null 时返回空对象', async () => {
    await expect(resolveSkinSoundUrls(metaWithSounds())).resolves.toEqual({});
    await expect(resolveSkinSoundUrls(null)).resolves.toEqual({});
    await expect(resolveSkinSoundUrls(undefined)).resolves.toEqual({});
  });
});

describe('deleteSkin —— 级联删除引用文件', () => {
  it('删除 maps + sounds + preview 的全部引用', async () => {
    const file = makeZip({
      'skin.json': manifest({
        preview: 'preview.jpg',
        maps: { tap: 'tap.png', projSlide: 'projSlide.png' },
        sounds: { tap: 'tap.mp3', slide: 'slide.mp3' },
      }),
      'preview.jpg': PNG,
      'tap.png': PNG,
      'projSlide.png': PNG,
      'tap.mp3': MP3,
      'slide.mp3': MP3,
    });
    const meta = await importSkinZip(file, t);
    expect(env.files.size).toBe(5);

    await deleteSkin(meta.id);

    const expected = [
      meta.maps.tap,
      meta.maps.projSlide,
      meta.preview,
      meta.sounds?.tap,
      meta.sounds?.slide,
    ] as string[];
    expect(env.deletedRefs).toHaveLength(1);
    expect(new Set(env.deletedRefs[0])).toEqual(new Set(expected));
    // 皮肤记录本身也被删掉，且共享文件存储里不再残留这些 blob。
    expect(env.skins.has(meta.id)).toBe(false);
    expect(env.files.size).toBe(0);
  });

  it('只有贴图的旧包删除时不会因为缺少 sounds 而抛错', async () => {
    const file = makeZip({
      'skin.json': manifest({ maps: { tap: 'tap.png' } }),
      'tap.png': PNG,
    });
    const meta = await importSkinZip(file, t);

    await expect(deleteSkin(meta.id)).resolves.toBeUndefined();
    expect(env.deletedRefs[0]).toHaveLength(1);
    expect(env.files.size).toBe(0);
  });

  it('id 不存在时是空操作', async () => {
    await expect(deleteSkin('nope')).resolves.toBeUndefined();
    expect(env.deletedRefs).toHaveLength(0);
  });
});
