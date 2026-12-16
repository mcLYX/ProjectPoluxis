import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 资源层契约：`idb://` 只做存在性校验并原样复用，其它引用实体化一次并去重，
 * 失败的资源一律收敛成空串（调用方据此跳过，不会把裸 URL 写进本地库）。
 */
const mocks = vi.hoisted(() => ({
  getFile: vi.fn(),
  storeFileDedup: vi.fn(),
}));

vi.mock('../idb', () => ({
  getFile: mocks.getFile,
  storeFileDedup: mocks.storeFileDedup,
  getCachedIdbUrl: () => null,
  resolveIdbUrl: async () => '',
}));

async function load() {
  return await import('../resourceRefs');
}

beforeEach(() => {
  vi.resetModules();
  mocks.getFile.mockReset();
  mocks.storeFileDedup.mockReset();
  vi.unstubAllGlobals();
});

describe('materializeRef', () => {
  it('已存在的 idb 引用原样复用（不重复入库）', async () => {
    mocks.getFile.mockResolvedValue(new Blob(['audio']));
    const { materializeRef } = await load();
    expect(await materializeRef('idb://exists')).toBe('idb://exists');
    expect(mocks.storeFileDedup).not.toHaveBeenCalled();
  });

  it('悬空的 idb 引用收敛成空串（避免写进库后再 404）', async () => {
    mocks.getFile.mockResolvedValue(null);
    const { materializeRef } = await load();
    expect(await materializeRef('idb://missing')).toBe('');
  });

  it('远程引用实体化一次，同一 ref 命中缓存', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob(['bytes'])));
    vi.stubGlobal('fetch', fetchMock);
    mocks.storeFileDedup.mockResolvedValue('idb://stored');

    const { materializeRef } = await load();
    expect(await materializeRef('https://cdn.test/a.mp3')).toBe('idb://stored');
    expect(await materializeRef('https://cdn.test/a.mp3')).toBe('idb://stored');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.storeFileDedup).toHaveBeenCalledTimes(1);
  });

  it('抓取失败返回空串，不产生半截条目', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    const { materializeRef } = await load();
    expect(await materializeRef('https://cdn.test/gone.mp3')).toBe('');
    expect(mocks.storeFileDedup).not.toHaveBeenCalled();
  });

  it('空引用直接返回空串', async () => {
    const { materializeRef } = await load();
    expect(await materializeRef(undefined)).toBe('');
    expect(await materializeRef('')).toBe('');
  });
});

describe('materializeBlob', () => {
  it('内存 Blob 优先于原引用', async () => {
    mocks.storeFileDedup.mockResolvedValue('idb://fresh');
    const { materializeBlob } = await load();
    expect(await materializeBlob(new Blob(['new']), 'idb://old')).toBe('idb://fresh');
  });
});
