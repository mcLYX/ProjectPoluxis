import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

function createFakeIdb(files: Record<string, Blob>) {
  let getCalls = 0;
  let getKeyCalls = 0;
  const open = () => {
    const req: Record<string, unknown> = {};
    const db = {
      objectStoreNames: { contains: () => true },
      transaction: () => ({
        objectStore: () => ({
          get: (id: string) => {
            getCalls += 1;
            const r: Record<string, unknown> = {};
            queueMicrotask(() => {
              r.result = files[id] ? { id, blob: files[id], mime: files[id].type } : undefined;
              (r.onsuccess as (() => void) | undefined)?.();
            });
            return r;
          },
          getKey: (id: string) => {
            getKeyCalls += 1;
            const r: Record<string, unknown> = {};
            queueMicrotask(() => {
              r.result = files[id] ? id : undefined;
              (r.onsuccess as (() => void) | undefined)?.();
            });
            return r;
          },
        }),
      }),
    };
    queueMicrotask(() => {
      req.result = db;
      (req.onsuccess as (() => void) | undefined)?.();
    });
    return req;
  };
  return {
    open,
    getGetCalls: () => getCalls,
    getGetKeyCalls: () => getKeyCalls,
  };
}

describe('idb 并发去重与 hasFile', () => {
  const origIdb = globalThis.indexedDB;
  const origCreateObjectUrl = URL.createObjectURL;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    globalThis.indexedDB = origIdb;
    URL.createObjectURL = origCreateObjectUrl;
    vi.restoreAllMocks();
  });

  it('resolveIdbUrl 并发调用只触发一次 getFile 并共享同一 blob URL', async () => {
    const fake = createFakeIdb({ f1: new Blob(['hello'], { type: 'text/plain' }) });
    globalThis.indexedDB = { open: fake.open } as unknown as IDBFactory;
    let urlSeq = 0;
    URL.createObjectURL = vi.fn(() => `blob:test-${++urlSeq}`);

    const { resolveIdbUrl } = await import('../idb');
    const [u1, u2, u3] = await Promise.all([
      resolveIdbUrl('idb://f1'),
      resolveIdbUrl('idb://f1'),
      resolveIdbUrl('idb://f1'),
    ]);

    expect(u1).toBe('blob:test-1');
    expect(u2).toBe('blob:test-1');
    expect(u3).toBe('blob:test-1');
    expect(fake.getGetCalls()).toBe(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('hasFile 通过 getKey 判定文件存在性且不读取 Blob', async () => {
    const fake = createFakeIdb({ exists: new Blob(['ok']) });
    globalThis.indexedDB = { open: fake.open } as unknown as IDBFactory;

    const { hasFile } = await import('../idb');
    expect(await hasFile('idb://exists')).toBe(true);
    expect(await hasFile('idb://missing')).toBe(false);
    expect(fake.getGetKeyCalls()).toBe(2);
    expect(fake.getGetCalls()).toBe(0);
  });
});
