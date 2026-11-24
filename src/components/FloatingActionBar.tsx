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
  AudioLines,
  Image as ImageIcon,
  FileJson,
  FileArchive,
} from 'lucide-react';
import type { BeatmapItem } from '../types/beatmap';
import { SafeTextInput, waitForTextSafety } from './SafeTextInput';
import { TEXT_SAFETY_SCENES } from '../utils/textSafety';
import { useI18n } from '../i18n';
import { GlassDropdown } from './GlassDropdown';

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
  onNewAlbum: (name: string) => void;
  onNewSong: (name: string) => void;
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

export default function FloatingActionBar(props: FloatingActionBarProps) {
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
  const [promptKind, setPromptKind] = useState<'album' | 'song' | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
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

  const openPrompt = (kind: 'album' | 'song') => {
    setPromptKind(kind);
    setPromptValue('');
  };

  const submitPrompt = async (audited?: string) => {
    await waitForTextSafety();
    const name = (audited ?? promptValue).trim() || (promptKind === 'album' ? t('fab.newAlbum') : t('fab.newSong'));
    if (promptKind === 'album') onNewAlbum(name);
    else onNewSong(name);
    setPromptKind(null);
    setPromptValue('');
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
      { key: 'newAlbum', label: t('fab.newAlbum'), icon: <FolderPlus size={18} />, onClick: () => openPrompt('album') },
      { key: 'newSong', label: t('fab.newSong'), icon: <Music size={18} />, onClick: () => openPrompt('song') },
    ];
  } else if (mode === 'edit') {
    if (expandedItem && expandedItem.type === 'song') {
      items = [
        { key: 'importChart', label: t('fab.importChart'), icon: <FileJson size={18} />, onClick: () => pick('chart') },
        // 卡片级导出只给本地库歌曲：在线曲要先把远端媒体逐个抓成 Blob，
        // 代价高且易受跨域限制；编辑器内的「导出 zip」已能带上已加载的媒体。
        ...(onExportZip
          ? [{ key: 'exportZip', label: exportingZip ? t('fab.exportingZip') : t('songcard.exportZip'), icon: <FileArchive size={18} />, onClick: onExportZip }]
          : []),
        { key: 'changeAudio', label: t('fab.changeAudio'), icon: <AudioLines size={18} />, onClick: () => pick('audio') },
        { key: 'changeCover', label: t('fab.changeCover'), icon: <ImageIcon size={18} />, onClick: () => pick('cover') },
        { key: 'editChart', label: t('fab.editChart'), icon: <FileJson size={18} />, onClick: onEditChart },
        { key: 'newChart', label: t('fab.newChart'), icon: <Plus size={18} />, onClick: onNewChart },
      ];
    } else {
      items = [
        { key: 'changeCover', label: t('fab.changeCover'), icon: <ImageIcon size={18} />, onClick: () => pick('cover') },
      ];
    }
    items.push(
      { key: 'edit', label: t('fab.editInfo'), icon: <Pencil size={18} />, onClick: onEdit },
      { key: 'move', label: t('fab.move'), icon: <Copy size={18} />, onClick: onMove },
      { key: 'delete', label: t('fab.delete'), icon: <Trash2 size={18} />, onClick: () => setConfirmDelete(true), danger: true },
    );
  }

  const triggerLabel =
    mode === 'add' ? t('fab.triggerAdd') : mode === 'edit' ? t('fab.triggerEdit') : t('fab.download');
  const triggerIcon =
    mode === 'add' ? <Plus size={16} /> : mode === 'edit' ? <Pencil size={16} /> : <Download size={16} />;

  return (
    <>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={onFileChange} />

      {promptKind && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" data-ui-click="1" onClick={() => setPromptKind(null)}>
          <div className="glass-panel-strong rounded-2xl p-5 w-[300px] flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-bold text-white/90">
              {promptKind === 'album' ? t('fab.nameAlbum') : t('fab.nameSong')}
            </div>
            <SafeTextInput
              autoFocus
              value={promptValue}
              scene={promptKind === 'album' ? TEXT_SAFETY_SCENES.albumName : TEXT_SAFETY_SCENES.songTitle}
              label={promptKind === 'album' ? t('fab.nameAlbum') : t('fab.nameSong')}
              onChange={setPromptValue}
              onCommit={(v) => submitPrompt(v)}
              placeholder={promptKind === 'album' ? t('fab.newAlbum') : t('fab.newSong')}
              className="glass-input rounded-xl px-3 py-2 text-sm text-white/90 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                data-ui-click="1"
                onClick={() => setPromptKind(null)}
                className="glass-btn px-3 py-1.5 rounded-xl text-xs font-bold"
              >
                {t('common.cancel')}
              </button>
              <button
                data-ui-click="1"
                onClick={() => submitPrompt()}
                className="glass-btn px-3 py-1.5 rounded-xl text-xs font-bold text-cyan-200"
              >
                {t('fab.create')}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" data-ui-click="1" onClick={() => setConfirmDelete(false)}>
          <div className="glass-panel-strong rounded-2xl p-5 w-[300px] flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-bold text-white/90">{t('fab.confirmDeleteTitle')}</div>
            <div className="text-xs text-white/60">
              {expandedItem?.type === 'album' ? t('fab.confirmDeleteAlbum') : t('fab.confirmDeleteSong')}
            </div>
            <div className="flex justify-end gap-2">
              <button
                data-ui-click="1"
                onClick={() => setConfirmDelete(false)}
                className="glass-btn px-3 py-1.5 rounded-xl text-xs font-bold"
              >
                {t('common.cancel')}
              </button>
              <button
                data-ui-click="1"
                onClick={() => { setConfirmDelete(false); onDelete(); }}
                className="glass-btn px-3 py-1.5 rounded-xl text-xs font-bold text-red-300"
              >
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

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
