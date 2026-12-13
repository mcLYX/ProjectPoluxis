import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Upload } from 'lucide-react';
import { useI18n } from '../i18n';
import { confirmAction } from '../stores/confirmStore';
import { resolveIdbUrl } from '../data/idb';
import { deleteSkin, importSkinZip, listSkins } from '../data/skinStore';
import type { SkinMeta } from '../types/game';
import {
  AvailableSkinRow,
  EnabledSkinRow,
  MissingSkinRow,
  type SkinRowHandlers,
} from './skin/SkinRow';

interface SkinManagerProps {
  /** 已启用皮肤 id 列表，index 0 优先级最高；空数组 = 只用默认皮肤。 */
  enabledSkinIds: readonly string[];
  onEnabledSkinIdsChange: (ids: string[]) => void;
}

/** Resolve an `idb://` preview ref into an object URL for <img>. */
async function resolvePreview(ref: string): Promise<string | null> {
  try {
    return await resolveIdbUrl(ref);
  } catch {
    return null;
  }
}

/**
 * 皮肤管理：导入 / 多选启用 / 拖动排序 / 删除。
 *
 * 优先级语义：`enabledSkinIds` 的顺序**就是**优先级（index 0 最高），
 * 合成时逐槽位取第一个提供该资源的皮肤包（见 `data/skinComposer`）。
 * 本组件只负责编辑这个顺序，不参与合成。
 */
export function SkinManager({ enabledSkinIds, onEnabledSkinIdsChange }: SkinManagerProps) {
  const { t } = useI18n();
  const [skins, setSkins] = useState<SkinMeta[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* 拖动排序：dragRef 存按下时的指针与起始下标（一次性数据），dragId / dropAt 仅驱动视觉。
   * 拖动过程中**不重排列表**，否则行位置（getBoundingClientRect）会跟着漂移。 */
  const dragRef = useRef<{ id: string; pointerId: number; from: number } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  /* 重排/启用/停用后把焦点还给对应按钮（enabledKey / skins 变化时触发一次）。 */
  const pendingFocus = useRef<{ id: string; action: string } | null>(null);
  /* 读屏播报：seq 变化会重建 <span>，保证同样文案也能再读一次。 */
  const [announcement, setAnnouncement] = useState({ seq: 0, text: '' });
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const importBtnRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enabledIds = enabledSkinIds;
  const byId = new Map(skins.map((s) => [s.id, s]));
  /* 已启用行按 id 列表逐项渲染（连记录已丢失的 id 也占一行）：
   * 这样「行下标 === enabledIds 下标」，拖动排序的下标换算不会错位。 */
  const enabledRows = enabledIds.map((id) => ({ id, meta: byId.get(id) }));
  const availableSkins = skins.filter((s) => !enabledIds.includes(s.id));
  const enabledKey = enabledIds.join('|');

  const announce = (text: string) => setAnnouncement((prev) => ({ seq: prev.seq + 1, text }));

  const refresh = () => {
    listSkins().then(async (list) => {
      setSkins(list);
      setLoaded(true);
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

  /* 焦点归还：上移/下移/启用/停用后，让同一个按钮（或新位置上的等价按钮）重新获得焦点。
   * 依赖里带上 skins：导入新皮肤时 id 列表先变、皮肤元数据后到，行要到下一次渲染才存在。 */
  useEffect(() => {
    const want = pendingFocus.current;
    if (!want) return;
    const rows = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-skin-row]') ?? []);
    const row = rows.find((el) => el.dataset.skinRow === want.id);
    if (!row) return;
    pendingFocus.current = null;
    const target = row.querySelector<HTMLButtonElement>(`[data-action="${want.action}"]`);
    // 目标按钮可能刚好变成 disabled（例如上移到首位后「上移」不可用）→ 退回把手。
    if (target && !target.disabled) target.focus({ preventScroll: true });
    else row.querySelector<HTMLButtonElement>('[data-action="handle"]')?.focus({ preventScroll: true });
  }, [enabledKey, skins]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setImporting(true);
    try {
      const meta = await importSkinZip(file, t);
      refresh();
      // 新导入的皮肤插到最前（= 最高优先级），与「刚导入就想看到效果」一致。
      onEnabledSkinIdsChange([meta.id, ...enabledIds.filter((id) => id !== meta.id)]);
      pendingFocus.current = { id: meta.id, action: 'disable' };
      announce(t('skin.enableAnnounce', { name: meta.name, index: 1 }));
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
    if (enabledIds.includes(skin.id)) {
      onEnabledSkinIdsChange(enabledIds.filter((id) => id !== skin.id));
    }
    await deleteSkin(skin.id);
    refresh();
    // 行被删掉后焦点无处可去，回到「导入」按钮（比掉到 body 上更可控）。
    importBtnRef.current?.focus({ preventScroll: true });
  };

  const enableSkin = (skin: SkinMeta) => {
    if (enabledIds.includes(skin.id)) return;
    onEnabledSkinIdsChange([skin.id, ...enabledIds.filter((id) => id !== skin.id)]);
    pendingFocus.current = { id: skin.id, action: 'disable' };
    announce(t('skin.enableAnnounce', { name: skin.name, index: 1 }));
  };

  const disableSkin = (skin: SkinMeta) => {
    if (!enabledIds.includes(skin.id)) return;
    onEnabledSkinIdsChange(enabledIds.filter((id) => id !== skin.id));
    // 行移到「可用皮肤」区，焦点跟到它的启用按钮上。
    pendingFocus.current = { id: skin.id, action: 'enable' };
    announce(t('skin.disableAnnounce', { name: skin.name }));
  };

  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  /** 上移 / 下移：触屏与键盘都可用的排序替代路径。 */
  const moveBy = (id: string, delta: number) => {
    const from = enabledIds.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= enabledIds.length) return;
    const next = enabledIds.slice();
    next.splice(from, 1);
    next.splice(to, 0, id);
    pendingFocus.current = { id, action: delta < 0 ? 'up' : 'down' };
    onEnabledSkinIdsChange(next);
    announce(t('skin.reorderAnnounce', { name: nameOf(id), index: to + 1 }));
  };

  /** 用行元素的中线判定插入位置：返回插到第几个（含被拖行自身，提交时再换算）。 */
  const computeDropIndex = (clientY: number): number => {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-skin-row]') ?? []);
    for (let i = 0; i < rows.length; i += 1) {
      const rect = rows[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return rows.length;
  };

  const applyDrop = (id: string, from: number, insert: number) => {
    const rest = enabledIds.filter((x) => x !== id);
    // insert 是在「含被拖行」的坐标里算的：移除自身后，其后的位置整体左移一格。
    const to = Math.max(0, Math.min(rest.length, from < insert ? insert - 1 : insert));
    if (to === from) return;
    const next = rest.slice();
    next.splice(to, 0, id);
    pendingFocus.current = { id, action: 'handle' };
    onEnabledSkinIdsChange(next);
    announce(t('skin.reorderAnnounce', { name: nameOf(id), index: to + 1 }));
  };

  const cancelDrag = () => {
    dragRef.current = null;
    setDragId(null);
    setDropAt(null);
  };

  /* ---- 行内动作（通过 handlers 注入给 SkinRow 子组件） ---- */
  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>, id: string, index: number) => {
    if (e.button !== 0 || !e.isPrimary) return; // 仅主键（触屏/笔的唯一指针也满足）
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { id, pointerId: e.pointerId, from: index };
    setDragId(id);
    setDropAt(index);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    setDropAt(computeDropIndex(e.clientY));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const insert = computeDropIndex(e.clientY);
    cancelDrag();
    applyDrop(drag.id, drag.from, insert);
  };

  const handleHandleKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Escape' || !dragRef.current) return;
    e.stopPropagation();
    const { pointerId } = dragRef.current;
    cancelDrag();
    try {
      e.currentTarget.releasePointerCapture(pointerId);
    } catch {
      /* 已释放 */
    }
  };

  /** 落点高亮：被拖行加虚线环，落点画一条 2px 青色内阴影线（不改布局，避免抖动）。 */
  const dropHint = (index: number, total: number): string => {
    if (dropAt === null || dragId === null) return '';
    if (dropAt === index) return 'border-cyan-300/70 shadow-[inset_0_2px_0_0_#67e8f9]';
    if (dropAt === total && index === total - 1) return 'border-cyan-300/70 shadow-[inset_0_-2px_0_0_#67e8f9]';
    return '';
  };

  const handlers: SkinRowHandlers = {
    onHandlePointerDown: handlePointerDown,
    onHandlePointerMove: handlePointerMove,
    onHandlePointerUp: handlePointerUp,
    onHandleCancel: cancelDrag,
    onHandleLostCapture: () => {
      // 捕获被系统收走（来电 / 手势取消）时兜底清理，避免卡在拖动态。
      if (dragRef.current) cancelDrag();
    },
    onHandleKeyDown: handleHandleKeyDown,
    onMove: moveBy,
    onDisable: disableSkin,
    onDelete: handleDelete,
    onEnable: enableSkin,
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {/* 导入区 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            ref={importBtnRef}
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-lg shadow-cyan-500/30 transition hover:from-cyan-400 hover:to-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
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
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>
      )}

      {/* A. 已启用（列表顺序 = 优先级，index 0 最高） */}
      <section className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/90">{t('skin.enabled')}</span>
          <span className="text-[10px] leading-snug text-slate-400">{t('skin.priorityHint')}</span>
        </div>

        {enabledRows.length > 0 && (
          <ul ref={listRef} className="flex flex-col gap-1">
            {enabledRows.map(({ id, meta }, index) =>
              meta ? (
                <EnabledSkinRow
                  key={id}
                  skin={meta}
                  index={index}
                  total={enabledRows.length}
                  preview={previews[id]}
                  dragging={dragId === id}
                  dropClass={dropHint(index, enabledRows.length)}
                  handlers={handlers}
                  t={t}
                />
              ) : (
                <MissingSkinRow
                  key={id}
                  id={id}
                  index={index}
                  onRemove={(skinId) => onEnabledSkinIdsChange(enabledIds.filter((x) => x !== skinId))}
                  t={t}
                />
              ),
            )}
          </ul>
        )}

        {loaded && enabledIds.length === 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] leading-relaxed text-slate-400">
            {t('skin.noneEnabled')}
          </div>
        )}
      </section>

      {/* B. 可用皮肤（未启用） */}
      <section className="flex flex-col gap-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">{t('skin.available')}</span>
        <ul className="flex flex-col gap-1">
          {availableSkins.map((skin) => (
            <AvailableSkinRow key={skin.id} skin={skin} preview={previews[skin.id]} handlers={handlers} t={t} />
          ))}
        </ul>
        {loaded && skins.length === 0 && !error && (
          <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-[11px] text-slate-400">
            {t('skin.empty')}
          </div>
        )}
        {loaded && skins.length > 0 && availableSkins.length === 0 && (
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-center text-[11px] text-slate-400">
            {t('skin.allEnabled')}
          </div>
        )}
      </section>

      {/* 读屏播报（不挂在列表上，避免每次重排整段重读） */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        <span key={announcement.seq}>{announcement.text}</span>
      </div>
    </div>
  );
}

export default SkinManager;
