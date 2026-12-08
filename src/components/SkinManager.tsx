import { useEffect, useRef, useState } from 'react';
import { Upload, Trash2, Palette, ImageOff } from 'lucide-react';
import { useI18n } from '../i18n';
import { confirmAction } from '../stores/confirmStore';
import { resolveIdbUrl } from '../data/idb';
import { deleteSkin, importSkinZip, listSkins } from '../data/skinStore';
import type { SkinMeta } from '../types/game';

interface SkinManagerProps {
  selectedSkinId: string | null;
  onSelect: (id: string | null) => void;
}

/** Resolve an `idb://` preview ref into an object URL for <img>. */
async function resolvePreview(ref: string): Promise<string | null> {
  try {
    return await resolveIdbUrl(ref);
  } catch {
    return null;
  }
}

export function SkinManager({ selectedSkinId, onSelect }: SkinManagerProps) {
  const { t } = useI18n();
  const [skins, setSkins] = useState<SkinMeta[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = () => {
    listSkins().then(async (list) => {
      setSkins(list);
      const urls: Record<string, string> = {};
      await Promise.all(
        list.map(async (s) => {
          if (s.preview) {
            const url = await resolvePreview(s.preview);
            if (url) urls[s.id] = url;
          }
        }),
      );
      setPreviews(urls);
    });
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setImporting(true);
    try {
      const meta = await importSkinZip(file, t);
      refresh();
      onSelect(meta.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (skin: SkinMeta) => {
    const ok = await confirmAction({
      title: t('common.delete'),
      message: t('skin.deleteConfirm').replace('{name}', skin.name),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!ok) return;
    if (selectedSkinId === skin.id) onSelect(null);
    await deleteSkin(skin.id);
    refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 导入区 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-lg shadow-cyan-500/30 transition hover:from-cyan-400 hover:to-cyan-300 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            <Upload size={14} />
            {importing ? t('skin.importing') : t('skin.import')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>
        <span className="text-[11px] leading-relaxed text-slate-400">{t('skin.hint')}</span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* 皮肤列表 */}
      <div className="flex flex-col gap-1.5">
        {/* 默认（纯色）行 */}
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
            selectedSkinId === null
              ? 'border-cyan-400 bg-cyan-400/10 shadow-md shadow-cyan-500/20'
              : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/[0.08]'
          }`}
        >
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              selectedSkinId === null ? 'bg-gradient-to-br from-cyan-400/30 to-fuchsia-400/30' : 'bg-white/10'
            }`}
          >
            <Palette size={17} className={selectedSkinId === null ? 'text-cyan-300' : 'text-slate-400'} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-slate-100">{t('skin.default')}</div>
            <div className="truncate text-[11px] text-slate-400">{t('skin.defaultDesc')}</div>
          </div>
        </button>

        {skins.map((skin) => {
          const isSelected = selectedSkinId === skin.id;
          const preview = previews[skin.id];
          return (
            <div
              key={skin.id}
              className={`group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-all ${
                isSelected
                  ? 'border-cyan-400 bg-cyan-400/10 shadow-md shadow-cyan-500/20'
                  : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/[0.08]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(skin.id)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/10">
                  {preview ? (
                    <img src={preview} alt={skin.name} className="h-full w-full object-contain" />
                  ) : (
                    <ImageOff size={16} className="text-slate-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-slate-100" title={skin.name}>
                    {skin.name}
                  </div>
                  {skin.author && (
                    <div className="truncate text-[11px] text-slate-400" title={skin.author}>
                      {t('skin.author')}: {skin.author}
                    </div>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(skin)}
                title={t('skin.delete')}
                className="shrink-0 rounded-md p-1.5 text-slate-400 transition hover:bg-red-500/80 hover:text-white cursor-pointer"
              >
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
      </div>

      {!importing && skins.length === 0 && !error && (
        <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-xs text-slate-400">
          {t('skin.empty')}
        </div>
      )}
    </div>
  );
}

export default SkinManager;
