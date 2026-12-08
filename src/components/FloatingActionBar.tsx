import { useRef, useState, type ReactNode } from 'react';
import {
  Plus,
  Pencil,
  Download,
  Trash2,
  Copy,
  Save,
  X,
  FolderPlus,
  Music,
  FileUp,
  FileJson,
  FileArchive,
} from 'lucide-react';
import type { BeatmapItem } from '../types/beatmap';
import { useI18n } from '../i18n';
import { GlassDropdown } from './GlassDropdown';
import { confirmAction } from '../stores/confirmStore';

export interface ClipboardItem {
  id: string;
  kind: 'song' | 'album';
  fromAlbumId: string | null;
}

export interface FloatingActionBarProps {
  visible: boolean;
  mode: 'add' | 'edit' | 'download' | 'none';
  expandedItem: BeatmapItem | null;
  inEditMode: boolean;
  onPickFiles: (files: File[], kind: 'import' | 'chart' | 'audio' | 'cover') => void;
  onNewAlbum: () => void;
  onNewSong: () => void;
  onEdit: () => void;
  onEditChart: () => void;
  onNewChart: () => void;
  onMove: () => void;
  onDelete: () => void;
  onSave: () => void;
  onCancelEdit: () => void;
  onDownload: () => void;
  /** 导出整首歌曲为 zip；仅本地库歌曲可用（在线曲资源在远端，打包无意义）。 */
  onExportZip?: () => void;
  /** 正在打包（菜单项显示转圈并禁用）。 */
  exportingZip?: boolean;
}

export function FloatingActionBar(props: FloatingActionBarProps) {
  const {
    visible,
    mode,
    expandedItem,
    inEditMode,
    onPickFiles,
    onNewAlbum,
    onNewSong,
    onEdit,
    onEditChart,
    onNewChart,
    onMove,
    onDelete,
    onSave,
    onCancelEdit,
    onDownload,
  onExportZip,
  exportingZip,
  } = props;

  const { t } = useI18n();
  const [pickKind, setPickKind] = useState<'import' | 'chart' | 'audio' | 'cover' | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!visible) return null;

  const pick = (kind: 'import' | 'chart' | 'audio' | 'cover') => {
    setPickKind(kind);
    // GlassDropdown 选中后自动关闭面板；等一帧再触发文件选择，避免点击被吞掉。
    requestAnimationFrame(() => fileRef.current?.click());
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    const kind = pickKind;
    e.target.value = '';
    setPickKind(null);
    if (kind && files.length) onPickFiles(files, kind);
  };

  // 编辑态：直接显示保存 / 取消，不显示菜单。
  if (inEditMode) {
    return (
      <>
        <input ref={fileRef} type="file" multiple className="hidden" onChange={onFileChange} />
        <div className="flex items-center gap-2">
          <button
            data-ui-click="1"
            onClick={onCancelEdit}
            className="glass-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold"
          >
            <X size={16} /> {t('fab.cancelEdit')}
          </button>
          <button
            data-ui-click="1"
            onClick={onSave}
            className="glass-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-cyan-200"
          >
            <Save size={16} /> {t('fab.save')}
          </button>
        </div>
      </>
    );
  }

  type Item = { key: string; label: string; icon: ReactNode; onClick: () => void; danger?: boolean };

  let items: Item[] = [];
  if (mode === 'add') {
    items = [
      { key: 'import', label: t('fab.import'), icon: <FileUp size={18} />, onClick: () => pick('import') },
      { key: 'newAlbum', label: t('fab.newAlbum'), icon: <FolderPlus size={18} />, onClick: onNewAlbum },
      { key: 'newSong', label: t('fab.newSong'), icon: <Music size={18} />, onClick: onNewSong },
    ];
  } else if (mode === 'edit') {
    if (expandedItem && expandedItem.type === 'song') {
      items = [
        { key: 'importChart', label: t('fab.importChart'), icon: <FileJson size={18} />, onClick: () => pick('chart') },
        // 卡片级导出只给本地库歌曲/专辑：在线曲要先把远端媒体逐个抓成 Blob，
        // 代价高且易受跨域限制；编辑器内的「导出 zip」已能带上已加载的媒体。
        ...(onExportZip
          ? [{ key: 'exportZip', label: exportingZip ? t('fab.exportingZip') : t('songcard.exportZip'), icon: <FileArchive size={18} />, onClick: onExportZip }]
          : []),
        { key: 'editChart', label: t('fab.editChart'), icon: <FileJson size={18} />, onClick: onEditChart },
        { key: 'newChart', label: t('fab.newChart'), icon: <Plus size={18} />, onClick: onNewChart },
      ];
    } else if (expandedItem && expandedItem.type === 'album' && onExportZip) {
      items = [
        { key: 'exportZip', label: exportingZip ? t('fab.exportingZip') : t('songcard.exportZip'), icon: <FileArchive size={18} />, onClick: onExportZip },
      ];
    } else {
      items = [];
    }
    items.push(
      { key: 'edit', label: t('fab.editInfo'), icon: <Pencil size={18} />, onClick: onEdit },
      { key: 'move', label: t('fab.move'), icon: <Copy size={18} />, onClick: onMove },
      { key: 'delete', label: t('fab.delete'), icon: <Trash2 size={18} />, onClick: () => {
        void confirmAction({
          title: t('fab.confirmDeleteTitle'),
          message: expandedItem?.type === 'album' ? t('fab.confirmDeleteAlbum') : t('fab.confirmDeleteSong'),
          confirmLabel: t('common.delete'),
          cancelLabel: t('common.cancel'),
          danger: true,
        }).then((ok) => {
          if (ok) onDelete();
        });
      }, danger: true },
    );
  }

  const triggerLabel =
    mode === 'add' ? t('fab.triggerAdd') : mode === 'edit' ? t('fab.triggerEdit') : t('fab.download');
  const triggerIcon =
    mode === 'add' ? <Plus size={16} /> : mode === 'edit' ? <Pencil size={16} /> : <Download size={16} />;

  return (
    <>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={onFileChange} />

      <div className="relative flex items-center">
        {mode === 'add' || mode === 'edit' ? (
          <GlassDropdown<string>
            options={items.map((it) => ({
              value: it.key,
              label: it.label,
              icon: it.icon,
              danger: it.danger,
            }))}
            onChange={(key) => items.find((it) => it.key === key)?.onClick()}
            trigger={
              <>
                {triggerIcon}
                <span>{triggerLabel}</span>
              </>
            }
            triggerClassName="glass-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
            direction="up"
            align="right"
            panelClassName="rounded-2xl p-2 min-w-[210px] max-h-80 space-y-1 shadow-2xl"
            itemClassName="gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold"
            dataUiClick
          />
        ) : (
          <button
            data-ui-click="1"
            onClick={mode === 'download' ? onDownload : undefined}
            className="glass-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            {triggerIcon}
            <span>{triggerLabel}</span>
          </button>
        )}
      </div>
    </>
  );
}

export default FloatingActionBar;
