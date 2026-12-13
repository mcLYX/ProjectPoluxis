import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp, GripVertical, ImageOff, Plus, Trash2, X } from 'lucide-react';
import type { SkinMeta } from '../../types/game';
import { SkinTags } from './SkinTags';

/** 翻译函数（与 useI18n 的 t 兼容，本文件保持纯展示）。 */
type TFn = (key: string, vars?: Record<string, string | number>) => string;

/** 所有动作按钮共用：hover / active / focus-visible 齐全，禁用态不发光。 */
const ICON_BTN =
  'shrink-0 cursor-pointer rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white active:bg-white/15 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/80 ' +
  'disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400';

const DANGER_BTN = `${ICON_BTN} hover:bg-red-500/80 hover:text-white`;

/** 行内所有动作回调（由 SkinManager 提供，行本身不持有任何状态）。 */
export interface SkinRowHandlers {
  /** 拖动把手 pointerdown；index = 该行当前优先级下标。 */
  onHandlePointerDown: (e: ReactPointerEvent<HTMLButtonElement>, id: string, index: number) => void;
  onHandlePointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onHandlePointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onHandleCancel: () => void;
  onHandleLostCapture: () => void;
  onHandleKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onMove: (id: string, delta: number) => void;
  onDisable: (skin: SkinMeta) => void;
  onDelete: (skin: SkinMeta) => void;
  onEnable: (skin: SkinMeta) => void;
}

/** 皮肤包预览缩略图（无预览时给占位图标）。 */
export function SkinPreview({ src }: { src?: string }) {
  return (
    <div className="h-7 w-7 shrink-0 overflow-hidden rounded-md bg-white/10">
      {src ? (
        <img src={src} alt="" draggable={false} className="h-full w-full object-contain" />
      ) : (
        <div className="grid h-full w-full place-items-center">
          <ImageOff size={13} className="text-slate-500" />
        </div>
      )}
    </div>
  );
}

/** 已启用行：把手 + 优先级序号 + 预览 + 名称/作者/资源标签 + 上下移 / 停用 / 删除。 */
export function EnabledSkinRow({
  skin,
  index,
  total,
  preview,
  dragging,
  dropClass,
  handlers,
  t,
}: {
  skin: SkinMeta;
  index: number;
  total: number;
  preview?: string;
  dragging: boolean;
  /** 落点高亮 class（由拖拽计算给出，空串 = 非落点）。 */
  dropClass: string;
  handlers: SkinRowHandlers;
  t: TFn;
}) {
  return (
    <li
      data-skin-row={skin.id}
      className={`flex items-center gap-1 rounded-xl border px-1.5 py-1.5 transition-colors ${
        dragging ? 'border-dashed border-cyan-300/70 bg-cyan-400/[0.06] opacity-60' : 'border-cyan-400/30 bg-cyan-400/[0.05]'
      } ${dropClass}`}
    >
      {/* 拖动把手：只有这里吃 pointer 事件、touch-action 与用户选择禁用，
          行本身仍可正常滚动/选中，触屏不会「一碰就拖」。 */}
      <button
        type="button"
        data-action="handle"
        disabled={total < 2}
        aria-label={t('skin.dragHandle')}
        title={t('skin.dragHandle')}
        onPointerDown={(e) => handlers.onHandlePointerDown(e, skin.id, index)}
        onPointerMove={handlers.onHandlePointerMove}
        onPointerUp={handlers.onHandlePointerUp}
        onPointerCancel={handlers.onHandleCancel}
        onLostPointerCapture={handlers.onHandleLostCapture}
        onKeyDown={handlers.onHandleKeyDown}
        className={`${ICON_BTN} cursor-grab touch-none select-none active:cursor-grabbing ${
          dragging ? 'text-cyan-200' : 'text-slate-500 hover:text-cyan-200'
        }`}
      >
        <GripVertical size={14} />
      </button>

      <SkinPreview src={preview} />

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="min-w-0">
          {/* 优先级序号与名称同一行：窄侧栏里少一列更耐用。 */}
          <div className="flex min-w-0 items-center gap-1">
            <span
              className="shrink-0 rounded bg-cyan-500/15 px-1 font-mono text-[10px] leading-4 text-cyan-200"
              title={t('skin.priorityHint')}
            >
              {index + 1}
            </span>
            <span className="min-w-0 truncate text-xs font-semibold text-slate-100" title={skin.name}>
              {skin.name}
            </span>
          </div>
          {skin.author && (
            <div className="truncate text-[10px] text-slate-400" title={skin.author}>
              {t('skin.author')}: {skin.author}
            </div>
          )}
        </div>
        <SkinTags skin={skin} t={t} />
      </div>

      <div className="flex shrink-0 flex-col">
        <button
          type="button"
          data-action="up"
          disabled={index === 0}
          onClick={() => handlers.onMove(skin.id, -1)}
          aria-label={t('skin.moveUp')}
          title={t('skin.moveUp')}
          className={ICON_BTN}
        >
          <ArrowUp size={12} />
        </button>
        <button
          type="button"
          data-action="down"
          disabled={index === total - 1}
          onClick={() => handlers.onMove(skin.id, 1)}
          aria-label={t('skin.moveDown')}
          title={t('skin.moveDown')}
          className={ICON_BTN}
        >
          <ArrowDown size={12} />
        </button>
      </div>

      <button
        type="button"
        data-action="disable"
        onClick={() => handlers.onDisable(skin)}
        aria-label={t('skin.disable')}
        title={t('skin.disable')}
        className={ICON_BTN}
      >
        <X size={13} />
      </button>
      <button
        type="button"
        data-action="delete"
        onClick={() => handlers.onDelete(skin)}
        aria-label={t('skin.delete')}
        title={t('skin.delete')}
        className={DANGER_BTN}
      >
        <Trash2 size={13} />
      </button>
    </li>
  );
}

/** 记录已丢失的启用项占位行：只允许移除（保证行数与 id 列表一致）。 */
export function MissingSkinRow({
  id,
  index,
  onRemove,
  t,
}: {
  id: string;
  index: number;
  onRemove: (id: string) => void;
  t: TFn;
}) {
  return (
    <li
      data-skin-row={id}
      className="flex items-center gap-1 rounded-xl border border-dashed border-amber-400/40 bg-amber-400/[0.06] px-1.5 py-1.5"
    >
      <span className="shrink-0 rounded bg-cyan-500/15 px-1 font-mono text-[10px] leading-4 text-cyan-200">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs text-amber-200/90">{t('skin.missing')}</div>
        <div className="truncate text-[10px] text-slate-500" title={id}>
          {id}
        </div>
      </div>
      <button
        type="button"
        data-action="disable"
        onClick={() => onRemove(id)}
        aria-label={t('skin.disable')}
        title={t('skin.disable')}
        className={ICON_BTN}
      >
        <X size={13} />
      </button>
    </li>
  );
}

/** 未启用行：预览 + 名称/作者/资源标签 + 一键启用 / 删除。 */
export function AvailableSkinRow({
  skin,
  preview,
  handlers,
  t,
}: {
  skin: SkinMeta;
  preview?: string;
  handlers: SkinRowHandlers;
  t: TFn;
}) {
  return (
    <li
      data-skin-row={skin.id}
      className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-1.5 py-1.5 transition-colors hover:border-white/20 hover:bg-white/[0.06]"
    >
      <SkinPreview src={preview} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-slate-100" title={skin.name}>
            {skin.name}
          </div>
          {skin.author && (
            <div className="truncate text-[10px] text-slate-400" title={skin.author}>
              {t('skin.author')}: {skin.author}
            </div>
          )}
        </div>
        <SkinTags skin={skin} t={t} />
      </div>
      <button
        type="button"
        data-action="enable"
        onClick={() => handlers.onEnable(skin)}
        aria-label={t('skin.enable')}
        title={t('skin.enable')}
        className={`${ICON_BTN} text-cyan-300 hover:bg-cyan-500/20 hover:text-cyan-100`}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        data-action="delete"
        onClick={() => handlers.onDelete(skin)}
        aria-label={t('skin.delete')}
        title={t('skin.delete')}
        className={DANGER_BTN}
      >
        <Trash2 size={13} />
      </button>
    </li>
  );
}
