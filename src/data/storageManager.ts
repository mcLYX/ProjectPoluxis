import { accountStore } from '../stores/accountStore';
import type { AlbumItem, BeatmapItem, SongItem } from '../types/beatmap';
import type { SkinMeta } from '../types/game';
import { clearEditorDraft } from './editorDraft';
import {
  deleteFiles,
  getFile,
  listFileEntries,
  pruneDanglingHashes,
  stripIdbPrefix,
  type FileEntryMeta,
} from './idb';
import { collectRefs, collectSongRefs, mutateLibrary } from './libraryStore';
import { getLibrary } from './idb';
import { deleteSkin, listSkins } from './skinStore';
import { downloadItemsZip, type BuiltZip } from './zipExport';

export const EDITOR_DRAFT_FILE_ID = 'editor-autosave-v1';

export interface StorageSongNode {
  id: string;
  albumId: string | null;
  title: string;
  artist: string;
  difficultyCount: number;
  fileIds: string[];
  totalBytes: number;
  audioBytes: number;
  chartBytes: number;
  mediaBytes: number;
}

export interface StorageAlbumNode {
  id: string;
  title: string;
  coverRef?: string;
  songCount: number;
  fileIds: string[];
  totalBytes: number;
  songs: StorageSongNode[];
  subAlbums: StorageAlbumNode[];
}

export interface StorageSkinSummary {
  id: string;
  name: string;
  totalBytes: number;
  fileCount: number;
}

export interface StorageOverview {
  totalIdbBytes: number;
  totalFileCount: number;
  libraryBytes: number;
  skinBytes: number;
  avatarBytes: number;
  draftBytes: number;
  draftSavedAt: number | null;
  orphanBytes: number;
  orphanFileIds: string[];
  browserUsage: number | null;
  browserQuota: number | null;
  albums: StorageAlbumNode[];
  rootSongs: StorageSongNode[];
  skins: StorageSkinSummary[];
  fileSizes: Record<string, number>;
  protectedNonLibraryIds: string[];
}

export interface SnapshotInput {
  fileEntries: FileEntryMeta[];
  albums: BeatmapItem[];
  skins: SkinMeta[];
  avatarRef: string | null;
  draftSavedAt: number | null;
  browserUsage?: number | null;
  browserQuota?: number | null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function sumUniqueBytes(ids: Iterable<string>, sizeMap: Map<string, number>): number {
  const seen = new Set<string>();
  let total = 0;
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    total += sizeMap.get(id) ?? 0;
  }
  return total;
}

function buildSongNode(song: SongItem, albumId: string | null, sizeMap: Map<string, number>): StorageSongNode {
  const fileIds = Array.from(new Set(collectSongRefs(song)));
  const audioIds = song.audio?.startsWith('idb://') ? [stripIdbPrefix(song.audio)] : [];
  const chartIds = song.difficulties
    .map((d) => d.chartFile)
    .filter((r): r is string => typeof r === 'string' && r.startsWith('idb://'))
    .map(stripIdbPrefix);
  const audioSet = new Set(audioIds);
  const chartSet = new Set(chartIds);
  const mediaIds = fileIds.filter((id) => !audioSet.has(id) && !chartSet.has(id));

  return {
    id: song.id,
    albumId,
    title: song.title || song.id,
    artist: song.artist || '',
    difficultyCount: song.difficulties.length,
    fileIds,
    totalBytes: sumUniqueBytes(fileIds, sizeMap),
    audioBytes: sumUniqueBytes(audioIds, sizeMap),
    chartBytes: sumUniqueBytes(chartIds, sizeMap),
    mediaBytes: sumUniqueBytes(mediaIds, sizeMap),
  };
}

function buildAlbumNode(album: AlbumItem, sizeMap: Map<string, number>): StorageAlbumNode {
  const songs: StorageSongNode[] = [];
  const subAlbums: StorageAlbumNode[] = [];
  let songCount = 0;

  for (const item of album.songs) {
    if (item.type === 'song') {
      songs.push(buildSongNode(item, album.id, sizeMap));
      songCount += 1;
    } else if (item.type === 'album') {
      const sub = buildAlbumNode(item, sizeMap);
      subAlbums.push(sub);
      songCount += sub.songCount;
    }
  }

  const fileIds = Array.from(new Set(collectRefs(album)));
  return {
    id: album.id,
    title: album.title || album.id,
    coverRef: album.cover || undefined,
    songCount,
    fileIds,
    totalBytes: sumUniqueBytes(fileIds, sizeMap),
    songs,
    subAlbums,
  };
}

function collectSkinFileIds(skin: SkinMeta): string[] {
  // 打击音（sounds）同样是皮肤占用的文件；漏掉它们会让"孤立文件"清理误删音效。
  const soundRefs = skin.sounds ? Object.values(skin.sounds) : [];
  const refs = [...Object.values(skin.maps), ...soundRefs, ...(skin.preview ? [skin.preview] : [])];
  return Array.from(
    new Set(
      refs
        .filter((r): r is string => typeof r === 'string' && r.startsWith('idb://'))
        .map(stripIdbPrefix),
    ),
  );
}

/** 纯计算快照分析：给定文件清单与库元数据，算出各分类占用与孤立文件列表。 */
export function analyzeStorageSnapshot(input: SnapshotInput): StorageOverview {
  const sizeMap = new Map<string, number>();
  let totalIdbBytes = 0;
  for (const entry of input.fileEntries) {
    sizeMap.set(entry.id, entry.size);
    totalIdbBytes += entry.size;
  }

  const albums: StorageAlbumNode[] = [];
  const rootSongs: StorageSongNode[] = [];
  const libraryFileIds = new Set<string>();

  for (const item of input.albums) {
    if (item.type === 'album') {
      const node = buildAlbumNode(item, sizeMap);
      albums.push(node);
      node.fileIds.forEach((id) => libraryFileIds.add(id));
    } else if (item.type === 'song') {
      const node = buildSongNode(item, null, sizeMap);
      rootSongs.push(node);
      node.fileIds.forEach((id) => libraryFileIds.add(id));
    }
  }

  const skinFileIds = new Set<string>();
  const skins: StorageSkinSummary[] = input.skins.map((skin) => {
    const ids = collectSkinFileIds(skin);
    ids.forEach((id) => skinFileIds.add(id));
    return {
      id: skin.id,
      name: skin.name,
      totalBytes: sumUniqueBytes(ids, sizeMap),
      fileCount: ids.length,
    };
  });

  const protectedNonLibrary = new Set<string>(skinFileIds);
  let avatarBytes = 0;
  if (input.avatarRef && input.avatarRef.startsWith('idb://')) {
    const avatarId = stripIdbPrefix(input.avatarRef);
    protectedNonLibrary.add(avatarId);
    avatarBytes = sizeMap.get(avatarId) ?? 0;
  }

  const draftBytes = sizeMap.get(EDITOR_DRAFT_FILE_ID) ?? 0;
  if (sizeMap.has(EDITOR_DRAFT_FILE_ID)) {
    protectedNonLibrary.add(EDITOR_DRAFT_FILE_ID);
  }

  const orphanFileIds: string[] = [];
  for (const entry of input.fileEntries) {
    if (!libraryFileIds.has(entry.id) && !protectedNonLibrary.has(entry.id)) {
      orphanFileIds.push(entry.id);
    }
  }

  const fileSizes: Record<string, number> = {};
  sizeMap.forEach((v, k) => {
    fileSizes[k] = v;
  });

  return {
    totalIdbBytes,
    totalFileCount: input.fileEntries.length,
    libraryBytes: sumUniqueBytes(libraryFileIds, sizeMap),
    skinBytes: sumUniqueBytes(skinFileIds, sizeMap),
    avatarBytes,
    draftBytes,
    draftSavedAt: input.draftSavedAt,
    orphanBytes: sumUniqueBytes(orphanFileIds, sizeMap),
    orphanFileIds,
    browserUsage: input.browserUsage ?? null,
    browserQuota: input.browserQuota ?? null,
    albums,
    rootSongs,
    skins,
    fileSizes,
    protectedNonLibraryIds: Array.from(protectedNonLibrary),
  };
}

function collectRemainingLibraryIds(
  albums: StorageAlbumNode[],
  rootSongs: StorageSongNode[],
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
  out: Set<string>,
): void {
  const walkAlbum = (album: StorageAlbumNode) => {
    if (selectedAlbumIds.has(album.id)) return;
    if (album.coverRef?.startsWith('idb://')) {
      out.add(stripIdbPrefix(album.coverRef));
    }
    for (const s of album.songs) {
      if (!selectedSongIds.has(s.id)) {
        s.fileIds.forEach((id) => out.add(id));
      }
    }
    for (const sub of album.subAlbums) {
      walkAlbum(sub);
    }
  };
  albums.forEach(walkAlbum);
  for (const s of rootSongs) {
    if (!selectedSongIds.has(s.id)) {
      s.fileIds.forEach((id) => out.add(id));
    }
  }
}

/** 估算勾选指定专辑/曲目并删除后，实际可释放的去重字节数（保留仍被未选项或皮肤/头像引用的共享资源）。 */
export function estimateReclaimBytes(
  overview: StorageOverview,
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
): number {
  if (selectedAlbumIds.size === 0 && selectedSongIds.size === 0) return 0;

  const candidateIds = new Set<string>();
  const walkCandidateAlbum = (album: StorageAlbumNode) => {
    if (selectedAlbumIds.has(album.id)) {
      album.fileIds.forEach((id) => candidateIds.add(id));
      return;
    }
    for (const s of album.songs) {
      if (selectedSongIds.has(s.id)) s.fileIds.forEach((id) => candidateIds.add(id));
    }
    for (const sub of album.subAlbums) walkCandidateAlbum(sub);
  };
  overview.albums.forEach(walkCandidateAlbum);
  for (const s of overview.rootSongs) {
    if (selectedSongIds.has(s.id)) s.fileIds.forEach((id) => candidateIds.add(id));
  }

  const protectedIds = new Set<string>(overview.protectedNonLibraryIds);
  collectRemainingLibraryIds(overview.albums, overview.rootSongs, selectedAlbumIds, selectedSongIds, protectedIds);

  let reclaim = 0;
  for (const id of candidateIds) {
    if (!protectedIds.has(id)) {
      reclaim += overview.fileSizes[id] ?? 0;
    }
  }
  return reclaim;
}

export async function scanStorageUsage(): Promise<StorageOverview> {
  const [fileEntries, albums, skins, draftBlob, estimate] = await Promise.all([
    listFileEntries(),
    getLibrary(),
    listSkins(),
    getFile(EDITOR_DRAFT_FILE_ID).catch(() => null),
    typeof navigator !== 'undefined' && navigator.storage?.estimate
      ? navigator.storage.estimate().catch(() => null)
      : Promise.resolve(null),
  ]);

  let draftSavedAt: number | null = null;
  if (draftBlob) {
    try {
      const raw = JSON.parse(await draftBlob.text()) as { savedAt?: unknown };
      if (typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt)) {
        draftSavedAt = raw.savedAt;
      }
    } catch {
      /* ignore invalid draft JSON */
    }
  }

  const avatarRef = accountStore.getSnapshot().custom.avatarRef;
  return analyzeStorageSnapshot({
    fileEntries,
    albums: albums as unknown as BeatmapItem[],
    skins,
    avatarRef,
    draftSavedAt,
    browserUsage: typeof estimate?.usage === 'number' ? estimate.usage : null,
    browserQuota: typeof estimate?.quota === 'number' ? estimate.quota : null,
  });
}

function pruneLibraryNodes(
  nodes: BeatmapItem[],
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
): BeatmapItem[] {
  const out: BeatmapItem[] = [];
  for (const node of nodes) {
    if (node.type === 'album') {
      if (selectedAlbumIds.has(node.id)) continue;
      out.push({
        ...node,
        songs: pruneLibraryNodes(node.songs, selectedAlbumIds, selectedSongIds),
      });
    } else if (!selectedSongIds.has(node.id)) {
      out.push(node);
    }
  }
  return out;
}

/** 按复选框选中集提取顶层导出条目（已选中整张专辑时不重复收集其内部子项）。 */
export function extractSelectedLibraryItems(
  nodes: BeatmapItem[],
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
): BeatmapItem[] {
  const out: BeatmapItem[] = [];
  for (const node of nodes) {
    if (node.type === 'album') {
      if (selectedAlbumIds.has(node.id)) {
        out.push(node);
      } else {
        out.push(...extractSelectedLibraryItems(node.songs, selectedAlbumIds, selectedSongIds));
      }
    } else if (selectedSongIds.has(node.id)) {
      out.push(node);
    }
  }
  return out;
}

/** 将设置-存储里勾选的专辑与曲目打包导出为 zip。 */
export async function exportSelectedLibraryItems(
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
): Promise<{ built: BuiltZip; name: string }> {
  const library = await getLibrary();
  const selected = extractSelectedLibraryItems(
    library as unknown as BeatmapItem[],
    selectedAlbumIds,
    selectedSongIds,
  );
  if (selected.length === 0) {
    throw new Error('No library items selected');
  }
  return downloadItemsZip(selected);
}

/** 批量删除选中的本地专辑与曲目，并安全回收不再被引用的 IDB 文件与哈希索引。 */
export async function deleteSelectedLibraryItems(
  selectedAlbumIds: Set<string>,
  selectedSongIds: Set<string>,
): Promise<{ deletedFiles: number; reclaimedBytes: number }> {
  if (selectedAlbumIds.size === 0 && selectedSongIds.size === 0) {
    return { deletedFiles: 0, reclaimedBytes: 0 };
  }

  const before = await scanStorageUsage();
  const candidateIds = new Set<string>();
  const collectSelected = (album: StorageAlbumNode) => {
    if (selectedAlbumIds.has(album.id)) {
      album.fileIds.forEach((id) => candidateIds.add(id));
      return;
    }
    for (const s of album.songs) {
      if (selectedSongIds.has(s.id)) s.fileIds.forEach((id) => candidateIds.add(id));
    }
    for (const sub of album.subAlbums) collectSelected(sub);
  };
  before.albums.forEach(collectSelected);
  for (const s of before.rootSongs) {
    if (selectedSongIds.has(s.id)) s.fileIds.forEach((id) => candidateIds.add(id));
  }

  await mutateLibrary((current) =>
    pruneLibraryNodes(current as unknown as BeatmapItem[], selectedAlbumIds, selectedSongIds) as AlbumItem[],
  );

  // 重新读取剩余活跃引用（剩余曲库 + 皮肤 + 头像 + 暂存），仅删除真正无主的文件
  const afterTree = await getLibrary();
  const remainingProtected = new Set<string>(before.protectedNonLibraryIds);
  const walkRemaining = (nodes: BeatmapItem[]) => {
    for (const n of nodes) {
      if (n.type === 'album') {
        collectRefs(n).forEach((id) => remainingProtected.add(id));
      } else {
        collectSongRefs(n).forEach((id) => remainingProtected.add(id));
      }
    }
  };
  walkRemaining(afterTree as unknown as BeatmapItem[]);

  const toDelete = Array.from(candidateIds).filter((id) => !remainingProtected.has(id));
  let reclaimedBytes = 0;
  for (const id of toDelete) {
    reclaimedBytes += before.fileSizes[id] ?? 0;
  }
  await deleteFiles(toDelete);
  return { deletedFiles: toDelete.length, reclaimedBytes };
}

/** 清理未被任何曲库、皮肤、头像或编辑器暂存引用的孤立文件与悬空哈希。 */
export async function cleanOrphanFiles(): Promise<{
  deletedFiles: number;
  reclaimedBytes: number;
  prunedHashes: number;
}> {
  const overview = await scanStorageUsage();
  const orphanIds = overview.orphanFileIds;
  await deleteFiles(orphanIds);
  const prunedHashes = await pruneDanglingHashes();
  return {
    deletedFiles: orphanIds.length,
    reclaimedBytes: overview.orphanBytes,
    prunedHashes,
  };
}

/** 清空所有已导入的自定义皮肤及其贴图。 */
export async function clearAllCustomSkins(): Promise<{ deletedSkins: number; reclaimedBytes: number; deletedIds: string[] }> {
  const overview = await scanStorageUsage();
  const ids = overview.skins.map((s) => s.id);
  for (const id of ids) {
    await deleteSkin(id);
  }
  return {
    deletedSkins: ids.length,
    reclaimedBytes: overview.skinBytes,
    deletedIds: ids,
  };
}

/** 清除编辑器自动暂存。 */
export async function clearEditorAutosave(): Promise<void> {
  await clearEditorDraft();
}
