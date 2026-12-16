import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileArchive,
  FileText,
  FileWarning,
  FolderOpen,
  HardDrive,
  Music,
  Palette,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  cleanOrphanFiles,
  clearAllCustomSkins,
  clearEditorAutosave,
  deleteSelectedLibraryItems,
  estimateReclaimBytes,
  exportSelectedLibraryItems,
  formatBytes,
  scanStorageUsage,
  type StorageAlbumNode,
  type StorageOverview,
  type StorageSongNode,
} from '../data/storageManager';
import { ConfirmDialog } from './ConfirmDialog';

interface StorageSettingsProps {
  /** 已启用皮肤 id 列表（清空自定义皮肤时要把被删掉的 id 一并剔除）。 */
  enabledSkinIds: readonly string[];
  onEnabledSkinIdsChange: (ids: string[]) => void;
}

type ConfirmState =
  | { kind: 'library'; itemCount: number; reclaimBytes: number }
  | { kind: 'orphans'; fileCount: number; reclaimBytes: number }
  | { kind: 'skins'; skinCount: number; reclaimBytes: number }
  | { kind: 'draft'; reclaimBytes: number }
  | null;

function collectAlbumSubtreeIds(album: StorageAlbumNode, albumIds: string[], songIds: string[]): void {
  albumIds.push(album.id);
  for (const s of album.songs) songIds.push(s.id);
  for (const sub of album.subAlbums) collectAlbumSubtreeIds(sub, albumIds, songIds);
}

export const StorageSettings: React.FC<StorageSettingsProps> = ({ enabledSkinIds, onEnabledSkinIdsChange }) => {
  const { t } = useI18n();
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedAlbums, setSelectedAlbums] = useState<Set<string>>(() => new Set());
  const [selectedSongs, setSelectedSongs] = useState<Set<string>>(() => new Set());
  const [expandedAlbums, setExpandedAlbums] = useState<Set<string>>(() => new Set());
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await scanStorageUsage();
      setOverview(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const estimatedReclaim = useMemo(() => {
    if (!overview) return 0;
    return estimateReclaimBytes(overview, selectedAlbums, selectedSongs);
  }, [overview, selectedAlbums, selectedSongs]);

  const selectedCount = useMemo(() => {
    if (!overview) return 0;
    let count = 0;
    const walkAlbum = (album: StorageAlbumNode) => {
      if (selectedAlbums.has(album.id)) {
        count += Math.max(1, album.songCount);
        return;
      }
      for (const s of album.songs) {
        if (selectedSongs.has(s.id)) count += 1;
      }
      for (const sub of album.subAlbums) walkAlbum(sub);
    };
    overview.albums.forEach(walkAlbum);
    for (const s of overview.rootSongs) {
      if (selectedSongs.has(s.id)) count += 1;
    }
    return count;
  }, [overview, selectedAlbums, selectedSongs]);

  const hasAnyLibraryItem = Boolean(overview && (overview.albums.length > 0 || overview.rootSongs.length > 0));
  const allTopSelected = useMemo(() => {
    if (!overview || !hasAnyLibraryItem) return false;
    return (
      overview.albums.every((a) => selectedAlbums.has(a.id)) &&
      overview.rootSongs.every((s) => selectedSongs.has(s.id))
    );
  }, [overview, hasAnyLibraryItem, selectedAlbums, selectedSongs]);

  const toggleSelectAll = () => {
    if (!overview) return;
    if (allTopSelected) {
      setSelectedAlbums(new Set());
      setSelectedSongs(new Set());
      return;
    }
    const nextAlbums = new Set<string>();
    const collectAllAlbums = (album: StorageAlbumNode) => {
      nextAlbums.add(album.id);
      album.subAlbums.forEach(collectAllAlbums);
    };
    overview.albums.forEach(collectAllAlbums);
    setSelectedAlbums(nextAlbums);
    setSelectedSongs(new Set(overview.rootSongs.map((s) => s.id)));
  };

  const toggleExpand = (albumId: string) => {
    setExpandedAlbums((prev) => {
      const next = new Set(prev);
      if (next.has(albumId)) next.delete(albumId);
      else next.add(albumId);
      return next;
    });
  };

  const toggleAlbum = (album: StorageAlbumNode) => {
    const subAlbumIds: string[] = [];
    const subSongIds: string[] = [];
    collectAlbumSubtreeIds(album, subAlbumIds, subSongIds);

    const nextAlbums = new Set(selectedAlbums);
    const nextSongs = new Set(selectedSongs);
    if (nextAlbums.has(album.id)) {
      subAlbumIds.forEach((id) => nextAlbums.delete(id));
      subSongIds.forEach((id) => nextSongs.delete(id));
    } else {
      subAlbumIds.forEach((id) => nextAlbums.add(id));
      subSongIds.forEach((id) => nextSongs.delete(id));
    }
    setSelectedAlbums(nextAlbums);
    setSelectedSongs(nextSongs);
  };

  const toggleSongInAlbum = (album: StorageAlbumNode, songId: string) => {
    const nextAlbums = new Set(selectedAlbums);
    const nextSongs = new Set(selectedSongs);

    if (nextAlbums.has(album.id)) {
      // 从整张专辑全选拆分为除当前歌之外的其它歌曲
      nextAlbums.delete(album.id);
      for (const s of album.songs) {
        if (s.id !== songId) nextSongs.add(s.id);
      }
      for (const sub of album.subAlbums) {
        nextAlbums.add(sub.id);
      }
    } else if (nextSongs.has(songId)) {
      nextSongs.delete(songId);
    } else {
      nextSongs.add(songId);
    }

    setSelectedAlbums(nextAlbums);
    setSelectedSongs(nextSongs);
  };

  const toggleRootSong = (songId: string) => {
    setSelectedSongs((prev) => {
      const next = new Set(prev);
      if (next.has(songId)) next.delete(songId);
      else next.add(songId);
      return next;
    });
  };

  const handleExportSelected = async () => {
    if (busy || exporting || selectedCount === 0) return;
    setBusy(true);
    setExporting(true);
    setFeedback(null);
    try {
      const { built, name } = await exportSelectedLibraryItems(selectedAlbums, selectedSongs);
      setFeedback(
        built.skipped.length
          ? t('songcard.exportZipPartial', { name })
          : t('songcard.exportZipDone', { name, n: built.fileCount }),
      );
    } catch (err) {
      console.error('导出选中项 zip 失败', err);
      setFeedback(t('songcard.exportZipFailed'));
    } finally {
      setExporting(false);
      setBusy(false);
    }
  };

  const runConfirmAction = async (choice: string) => {
    const target = confirmState;
    setConfirmState(null);
    if (!target || choice !== 'confirm') return;

    setBusy(true);
    setFeedback(null);
    try {
      if (target.kind === 'library') {
        const res = await deleteSelectedLibraryItems(selectedAlbums, selectedSongs);
        setSelectedAlbums(new Set());
        setSelectedSongs(new Set());
        setFeedback(
          t('settings.storage.reclaimedMsg', {
            size: formatBytes(res.reclaimedBytes),
            count: res.deletedFiles,
          }),
        );
      } else if (target.kind === 'orphans') {
        const res = await cleanOrphanFiles();
        setFeedback(
          t('settings.storage.reclaimedMsg', {
            size: formatBytes(res.reclaimedBytes),
            count: res.deletedFiles,
          }),
        );
      } else if (target.kind === 'skins') {
        const res = await clearAllCustomSkins();
        const remaining = enabledSkinIds.filter((id) => !res.deletedIds.includes(id));
        if (remaining.length !== enabledSkinIds.length) {
          onEnabledSkinIdsChange(remaining);
        }
        setFeedback(
          t('settings.storage.reclaimedMsg', {
            size: formatBytes(res.reclaimedBytes),
            count: res.deletedSkins,
          }),
        );
      } else if (target.kind === 'draft') {
        await clearEditorAutosave();
        setFeedback(
          t('settings.storage.reclaimedMsg', {
            size: formatBytes(target.reclaimBytes),
            count: 1,
          }),
        );
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const renderSongRow = (song: StorageSongNode, parentAlbum: StorageAlbumNode | null, depth: number) => {
    const checked = parentAlbum
      ? selectedAlbums.has(parentAlbum.id) || selectedSongs.has(song.id)
      : selectedSongs.has(song.id);

    return (
      <label
        key={`${parentAlbum?.id ?? 'root'}:${song.id}`}
        style={{ paddingLeft: `${12 + depth * 18}px` }}
        className="flex items-center justify-between gap-2 py-2 pr-3 rounded-lg hover:bg-white/[0.04] cursor-pointer transition text-xs"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <input
            type="checkbox"
            checked={checked}
            disabled={busy}
            onChange={() => (parentAlbum ? toggleSongInAlbum(parentAlbum, song.id) : toggleRootSong(song.id))}
            className="w-4 h-4 rounded border-white/30 bg-white/10 accent-cyan-400 shrink-0 cursor-pointer"
          />
          <Music size={13} className="text-cyan-300/70 shrink-0" />
          <div className="min-w-0">
            <div className="text-white/85 truncate font-medium">{song.title}</div>
            <div className="text-[11px] text-white/40 truncate">
              {song.artist ? `${song.artist} · ` : ''}
              {t('settings.storage.diffCount', { count: song.difficultyCount })}
            </div>
          </div>
        </div>
        <span className="font-mono text-[11px] text-cyan-200/80 shrink-0">{formatBytes(song.totalBytes)}</span>
      </label>
    );
  };

  const renderAlbumRow = (album: StorageAlbumNode, depth = 0) => {
    const isExpanded = expandedAlbums.has(album.id);
    const isAlbumChecked = selectedAlbums.has(album.id);
    const hasPartial = !isAlbumChecked && (
      album.songs.some((s) => selectedSongs.has(s.id)) ||
      album.subAlbums.some((sub) => selectedAlbums.has(sub.id))
    );
    const hasChildren = album.songs.length > 0 || album.subAlbums.length > 0;

    return (
      <div key={album.id} className="rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden">
        <div
          style={{ paddingLeft: `${10 + depth * 16}px` }}
          className="flex items-center justify-between gap-2 py-2.5 pr-3 hover:bg-white/[0.04] transition"
        >
          <div className="flex items-center gap-2 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(album.id)}
                className="p-0.5 rounded hover:bg-white/10 text-white/50 hover:text-white cursor-pointer shrink-0"
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
              >
                {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <input
              type="checkbox"
              checked={isAlbumChecked}
              ref={(el) => {
                if (el) el.indeterminate = hasPartial;
              }}
              disabled={busy}
              onChange={() => toggleAlbum(album)}
              className="w-4 h-4 rounded border-white/30 bg-white/10 accent-cyan-400 shrink-0 cursor-pointer"
            />
            <FolderOpen size={15} className="text-amber-300/80 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white/90 truncate">{album.title}</div>
              <div className="text-[11px] text-white/45">
                {t('settings.storage.songCount', { count: album.songCount })}
              </div>
            </div>
          </div>
          <span className="font-mono text-xs text-cyan-200 shrink-0">{formatBytes(album.totalBytes)}</span>
        </div>

        {isExpanded && hasChildren && (
          <div className="border-t border-white/10 bg-black/20 px-1 py-1 space-y-0.5">
            {album.subAlbums.map((sub) => renderAlbumRow(sub, depth + 1))}
            {album.songs.map((song) => renderSongRow(song, album, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const quotaRatio = overview?.browserUsage != null && overview?.browserQuota
    ? Math.min(100, Math.round((overview.browserUsage / overview.browserQuota) * 1000) / 10)
    : null;

  return (
    <div className="space-y-6">
      {/* 顶部总览 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <HardDrive size={16} />
            {t('settings.storage.overviewTitle')}
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading || busy}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer transition"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {t('settings.storage.refresh')}
          </button>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <div>
            <div className="text-2xl font-bold font-mono text-white">
              {overview ? formatBytes(overview.totalIdbBytes) : '—'}
            </div>
            <div className="text-[11px] text-white/50">
              {overview
                ? t('settings.storage.totalFiles', { count: overview.totalFileCount })
                : t('settings.storage.scanning')}
            </div>
          </div>
          {overview?.browserQuota != null && overview.browserUsage != null && (
            <div className="text-right text-[11px] text-white/55 font-mono">
              <div>{t('settings.storage.quotaLabel')}</div>
              <div>
                {formatBytes(overview.browserUsage)} / {formatBytes(overview.browserQuota)}
                {quotaRatio != null ? ` (${quotaRatio}%)` : ''}
              </div>
            </div>
          )}
        </div>

        {quotaRatio != null && (
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-cyan-400/80 transition-all"
              style={{ width: `${Math.max(1, quotaRatio)}%` }}
            />
          </div>
        )}

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <div className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2">
              <div className="text-[11px] text-white/50">{t('settings.storage.catLibrary')}</div>
              <div className="font-mono text-xs text-cyan-200 mt-0.5">{formatBytes(overview.libraryBytes)}</div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2">
              <div className="text-[11px] text-white/50">{t('settings.storage.catSkins')}</div>
              <div className="font-mono text-xs text-cyan-200 mt-0.5">{formatBytes(overview.skinBytes)}</div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2">
              <div className="text-[11px] text-white/50">{t('settings.storage.catDraftAvatar')}</div>
              <div className="font-mono text-xs text-cyan-200 mt-0.5">
                {formatBytes(overview.draftBytes + overview.avatarBytes)}
              </div>
            </div>
            <div className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2">
              <div className="text-[11px] text-white/50">{t('settings.storage.catOrphans')}</div>
              <div className={`font-mono text-xs mt-0.5 ${overview.orphanBytes > 0 ? 'text-amber-300' : 'text-white/60'}`}>
                {formatBytes(overview.orphanBytes)}
              </div>
            </div>
          </div>
        )}

        {feedback && (
          <div className="rounded-lg bg-cyan-500/15 border border-cyan-400/40 px-3 py-2 text-xs text-cyan-200">
            {feedback}
          </div>
        )}
      </section>

      {/* 本地专辑 / 曲目批量管理 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <Database size={16} />
            {t('settings.storage.librarySection')}
          </div>
          {hasAnyLibraryItem && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                disabled={busy}
                className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-white/75 hover:bg-white/10 disabled:opacity-40 cursor-pointer transition"
              >
                {allTopSelected ? t('settings.storage.deselectAll') : t('settings.storage.selectAll')}
              </button>
              <button
                type="button"
                disabled={busy || exporting || selectedCount === 0}
                onClick={() => void handleExportSelected()}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
              >
                <FileArchive size={13} />
                {exporting ? t('fab.exportingZip') : t('songcard.exportZip')}
              </button>
              <button
                type="button"
                disabled={busy || selectedCount === 0}
                onClick={() =>
                  setConfirmState({
                    kind: 'library',
                    itemCount: selectedCount,
                    reclaimBytes: estimatedReclaim,
                  })
                }
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-500/15 border border-red-400/40 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
              >
                <Trash2 size={13} />
                {t('settings.storage.deleteBtn')}
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] text-white/50 leading-relaxed">{t('settings.storage.libraryHint')}</p>

        {overview && !hasAnyLibraryItem && (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-center text-xs text-white/45">
            {t('settings.storage.libraryEmpty')}
          </div>
        )}

        {overview && hasAnyLibraryItem && (
          <div className="space-y-2">
            {overview.albums.map((album) => renderAlbumRow(album))}
            {overview.rootSongs.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-1 space-y-0.5">
                {overview.rootSongs.map((song) => renderSongRow(song, null, 0))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 其他缓存与专项清理 */}
      {overview && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <Sparkles size={16} />
            {t('settings.storage.otherSection')}
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white/85">
                <FileWarning size={14} className="text-cyan-300/80 shrink-0" />
                {t('settings.storage.orphanTitle')}
              </div>
              <div className="text-[11px] text-white/50">
                {overview.orphanFileIds.length > 0
                  ? t('settings.storage.orphanDesc', {
                      count: overview.orphanFileIds.length,
                      size: formatBytes(overview.orphanBytes),
                    })
                  : t('settings.storage.orphanEmpty')}
              </div>
            </div>
            <button
              type="button"
              disabled={busy || overview.orphanFileIds.length === 0}
              onClick={() =>
                setConfirmState({
                  kind: 'orphans',
                  fileCount: overview.orphanFileIds.length,
                  reclaimBytes: overview.orphanBytes,
                })
              }
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              {t('settings.storage.cleanBtn')}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white/85">
                <FileText size={14} className="text-cyan-300/80 shrink-0" />
                {t('settings.storage.draftTitle')}
              </div>
              <div className="text-[11px] text-white/50">
                {overview.draftBytes > 0
                  ? t('settings.storage.draftDesc', {
                      size: formatBytes(overview.draftBytes),
                      time: overview.draftSavedAt ? new Date(overview.draftSavedAt).toLocaleString() : '—',
                    })
                  : t('settings.storage.draftEmpty')}
              </div>
            </div>
            <button
              type="button"
              disabled={busy || overview.draftBytes === 0}
              onClick={() => setConfirmState({ kind: 'draft', reclaimBytes: overview.draftBytes })}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              {t('settings.storage.cleanBtn')}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white/85">
                <Palette size={14} className="text-cyan-300/80 shrink-0" />
                {t('settings.storage.skinsTitle')}
              </div>
              <div className="text-[11px] text-white/50">
                {overview.skins.length > 0
                  ? t('settings.storage.skinsDesc', {
                      count: overview.skins.length,
                      size: formatBytes(overview.skinBytes),
                    })
                  : t('settings.storage.skinsEmpty')}
              </div>
            </div>
            <button
              type="button"
              disabled={busy || overview.skins.length === 0}
              onClick={() =>
                setConfirmState({
                  kind: 'skins',
                  skinCount: overview.skins.length,
                  reclaimBytes: overview.skinBytes,
                })
              }
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              {t('settings.storage.clearAllBtn')}
            </button>
          </div>
        </section>
      )}

      {confirmState && (
        <ConfirmDialog
          title={t('settings.storage.confirmTitle')}
          message={
            confirmState.kind === 'library'
              ? t('settings.storage.confirmLibraryMsg', {
                  count: confirmState.itemCount,
                  size: formatBytes(confirmState.reclaimBytes),
                })
              : confirmState.kind === 'orphans'
                ? t('settings.storage.confirmOrphansMsg', {
                    count: confirmState.fileCount,
                    size: formatBytes(confirmState.reclaimBytes),
                  })
                : confirmState.kind === 'skins'
                  ? t('settings.storage.confirmSkinsMsg', {
                      count: confirmState.skinCount,
                      size: formatBytes(confirmState.reclaimBytes),
                    })
                  : t('settings.storage.confirmDraftMsg', {
                      size: formatBytes(confirmState.reclaimBytes),
                    })
          }
          actions={[
            { value: 'cancel', label: t('common.cancel'), tone: 'ghost' },
            { value: 'confirm', label: t('settings.storage.confirmAction'), tone: 'danger' },
          ]}
          onChoose={(v) => void runConfirmAction(v)}
        />
      )}
    </div>
  );
};
