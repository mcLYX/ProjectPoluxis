import type { AlbumItem } from '../types/beatmap';
import type { SkinMeta } from '../types/game';

/**
 * 通用构建开关：禁用一切 IndexedDB 读写（平台合规用），公开源码不含平台名。
 * 读函数返回安全空值、写函数 no-op，使内置曲目等纯内存路径照常工作，
 * 同时保证运行期不会调用 indexedDB.open / 事务。
 */
const NO_IDB = import.meta.env.VITE_NO_IDB === 'true';

const DB_NAME = 'poluxis-filemanager';
const DB_VERSION = 3;
const STORE_FILES = 'files';
const STORE_LIBRARY = 'library';
const STORE_HASHES = 'fileHashes';
const STORE_SKINS = 'skins';

export interface StoredFile {
  id: string;
  blob: Blob;
  mime: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (NO_IDB) return Promise.reject(new Error('[no-idb] IndexedDB disabled in this build'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        db.createObjectStore(STORE_LIBRARY, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_HASHES)) {
        db.createObjectStore(STORE_HASHES, { keyPath: 'hash' });
      }
      if (!db.objectStoreNames.contains(STORE_SKINS)) {
        db.createObjectStore(STORE_SKINS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export function generateId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function stripIdbPrefix(ref: string): string {
  return ref.startsWith('idb://') ? ref.slice('idb://'.length) : ref;
}

export interface FileEntryMeta {
  id: string;
  size: number;
  mime: string;
}

export async function listFileEntries(): Promise<FileEntryMeta[]> {
  if (NO_IDB) return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const out: FileEntryMeta[] = [];
    const t = db.transaction(STORE_FILES, 'readonly');
    const req = t.objectStore(STORE_FILES).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      const val = cursor.value as StoredFile | undefined;
      if (val && typeof val.id === 'string') {
        out.push({
          id: val.id,
          size: val.blob && typeof val.blob.size === 'number' ? val.blob.size : 0,
          mime: val.mime || val.blob?.type || 'application/octet-stream',
        });
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function putFile(id: string, blob: Blob, mime = blob.type || 'application/octet-stream'): Promise<void> {
  if (NO_IDB) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_FILES, 'readwrite');
    t.objectStore(STORE_FILES).put({ id, blob, mime });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  registerBlobUrl(id, blob);
}

export async function hasFile(id: string): Promise<boolean> {
  if (NO_IDB) return false;
  const cleanId = stripIdbPrefix(id);
  if (!cleanId) return false;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_FILES, 'readonly');
    const store = t.objectStore(STORE_FILES);
    const req = typeof store.getKey === 'function' ? store.getKey(cleanId) : store.count(cleanId);
    req.onsuccess = () => resolve(Boolean(req.result));
    req.onerror = () => reject(req.error);
  });
}

export async function getFile(id: string): Promise<Blob | null> {
  if (NO_IDB) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_FILES, 'readonly');
    const r = t.objectStore(STORE_FILES).get(id);
    r.onsuccess = () => resolve((r.result as StoredFile | undefined)?.blob ?? null);
    r.onerror = () => reject(r.error);
  });
}

export async function deleteFile(id: string): Promise<void> {
  return deleteFiles([id]);
}

export async function deleteFiles(ids: string[]): Promise<void> {
  if (NO_IDB) return;
  const cleanIds = Array.from(new Set(ids.map(stripIdbPrefix).filter(Boolean)));
  if (cleanIds.length === 0) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([STORE_FILES, STORE_HASHES], 'readwrite');
    const fileStore = t.objectStore(STORE_FILES);
    const hashStore = t.objectStore(STORE_HASHES);
    for (const id of cleanIds) {
      fileStore.delete(id);
    }
    const targetRefs = new Set(cleanIds.map((id) => `idb://${id}`));
    const cursorReq = hashStore.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const val = cursor.value as { hash?: string; ref?: string } | undefined;
      if (val?.ref && targetRefs.has(val.ref)) {
        cursor.delete();
      }
      cursor.continue();
    };
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  for (const id of cleanIds) {
    const cached = idbUrlCache.get(id);
    if (cached) {
      idbUrlCache.delete(id);
      try { URL.revokeObjectURL(cached); } catch { /* 已失效 */ }
    }
  }
}

export async function pruneDanglingHashes(): Promise<number> {
  if (NO_IDB) return 0;
  const db = await openDB();
  const entries = await listFileEntries();
  const validRefs = new Set(entries.map((e) => `idb://${e.id}`));
  return new Promise((resolve, reject) => {
    let removed = 0;
    const t = db.transaction(STORE_HASHES, 'readwrite');
    const cursorReq = t.objectStore(STORE_HASHES).openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const val = cursor.value as { ref?: string } | undefined;
      if (!val?.ref || !validRefs.has(val.ref)) {
        cursor.delete();
        removed += 1;
      }
      cursor.continue();
    };
    t.oncomplete = () => resolve(removed);
    t.onerror = () => reject(t.error);
  });
}

// ---- Object URL cache (idb://<fileId> -> blob: URL) ----
export const idbUrlCache: Map<string, string> = new Map();
const inFlightUrlLoads = new Map<string, Promise<string>>();

export function getCachedIdbUrl(fileId: string): string | null {
  return idbUrlCache.get(fileId) ?? null;
}

/** 写入后立刻登记 blob URL：同步读取方（封面 / <img>）无需等下一次清单预热。 */
function registerBlobUrl(id: string, blob: Blob): void {
  if (idbUrlCache.has(id)) return;
  try {
    idbUrlCache.set(id, URL.createObjectURL(blob));
  } catch {
    // 老内核不支持 createObjectURL 时保持无缓存，调用方退回异步解析
  }
}

export async function resolveIdbUrl(ref: string): Promise<string> {
  const fileId = ref.replace(/^idb:\/\//, '');
  const cached = idbUrlCache.get(fileId);
  if (cached) return cached;
  const existing = inFlightUrlLoads.get(fileId);
  if (existing) return existing;
  const task = (async () => {
    const blob = await getFile(fileId);
    if (!blob) return ref;
    const again = idbUrlCache.get(fileId);
    if (again) return again;
    const url = URL.createObjectURL(blob);
    idbUrlCache.set(fileId, url);
    return url;
  })();
  inFlightUrlLoads.set(fileId, task);
  try {
    return await task;
  } finally {
    inFlightUrlLoads.delete(fileId);
  }
}

export async function preloadIdbUrls(refs: string[]): Promise<void> {
  const unique = Array.from(new Set(refs.filter(Boolean)));
  if (unique.length === 0) return;
  await Promise.all(unique.map((r) => resolveIdbUrl(r).catch(() => null)));
}

// Store a File/Blob and return an idb:// reference usable in beatmap fields.
export async function storeFile(file: Blob): Promise<string> {
  const id = generateId('file');
  await putFile(id, file as Blob, (file as File).type || 'application/octet-stream');
  return `idb://${id}`;
}

// ---- Content-hash dedup index ----
// Maps a SHA-256 of file bytes to an existing idb:// reference so identical
// files (e.g. the same audio reused across songs, or re-imports) are stored once.
async function sha256Hex(data: ArrayBuffer): Promise<string | null> {
  // Web Crypto 的 crypto.subtle 仅在安全上下文（HTTPS / localhost）可用；
  // 在 HTTP 下（如 iOS Safari 通过 IP 访问）crypto.subtle 为 undefined，
  // 此时返回 null，由调用方退化为“不去重”的普通存储，避免崩溃。
  const c = globalThis.crypto as Crypto | undefined;
  if (!c || !c.subtle) return null;
  const buf = await c.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getHashRef(hash: string): Promise<string | null> {
  if (NO_IDB) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_HASHES, 'readonly');
    const r = t.objectStore(STORE_HASHES).get(hash);
    r.onsuccess = () => resolve((r.result as { ref?: string } | undefined)?.ref ?? null);
    r.onerror = () => reject(r.error);
  });
}

async function putHashRef(hash: string, ref: string): Promise<void> {
  if (NO_IDB) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_HASHES, 'readwrite');
    t.objectStore(STORE_HASHES).put({ hash, ref });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/** Store a blob, reusing an existing idb:// ref if identical content was stored before. */
export async function storeFileDedup(file: Blob): Promise<string> {
  try {
    const buf = await file.arrayBuffer();
    const hash = await sha256Hex(buf);
    if (hash) {
      const existing = await getHashRef(hash);
      if (existing) {
        const exists = await hasFile(existing);
        if (exists) return existing;
      }
      const ref = await storeFile(new Blob([buf], { type: file.type || 'application/octet-stream' }));
      await putHashRef(hash, ref);
      return ref;
    }
  } catch {
    // 哈希去重失败（如非安全上下文下 crypto.subtle 不可用）时忽略，退化为普通存储
  }
  return storeFile(file);
}

// ---- Library (local album list) ----
export async function saveLibrary(albums: AlbumItem[]): Promise<void> {
  if (NO_IDB) return;
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_LIBRARY, 'readwrite');
    t.objectStore(STORE_LIBRARY).put({ key: 'localLibrary', value: albums });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function getLibrary(): Promise<AlbumItem[]> {
  if (NO_IDB) return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_LIBRARY, 'readonly');
    const r = t.objectStore(STORE_LIBRARY).get('localLibrary');
    r.onsuccess = () => resolve((r.result as { value?: AlbumItem[] } | undefined)?.value ?? []);
    r.onerror = () => reject(r.error);
  });
}

// ---------- Skins store ----------

export async function putSkin(meta: SkinMeta): Promise<void> {
  if (NO_IDB) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_SKINS, 'readwrite');
    t.objectStore(STORE_SKINS).put(meta);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function getSkin(id: string): Promise<SkinMeta | undefined> {
  if (NO_IDB) return undefined;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_SKINS, 'readonly');
    const r = t.objectStore(STORE_SKINS).get(id);
    r.onsuccess = () => resolve(r.result as SkinMeta | undefined);
    r.onerror = () => reject(r.error);
  });
}

export async function listSkins(): Promise<SkinMeta[]> {
  if (NO_IDB) return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_SKINS, 'readonly');
    const r = t.objectStore(STORE_SKINS).getAll();
    r.onsuccess = () => {
      const list = ((r.result as SkinMeta[] | undefined) ?? []).sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    r.onerror = () => reject(r.error);
  });
}

export async function deleteSkin(id: string): Promise<void> {
  if (NO_IDB) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_SKINS, 'readwrite');
    t.objectStore(STORE_SKINS).delete(id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
