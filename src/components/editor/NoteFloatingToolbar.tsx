import { useState } from 'react';
import { MoreHorizontal, Palette, Trash2 } from 'lucide-react';
import type { EasingType } from '../../types/game';
import { EASING_TYPES } from '../../utils/easing';
import { useI18n } from '../../i18n';
import { useNoteAnchor } from '../../stores/noteAnchorStore';
import { NumField } from './EditorControls';

const TB_ROW = 24;
const TB_GAP = 4;
const TB_LEFT_W = 96;
const TB_CENTER_W = 38;
const TB_MAX_GAP = 280;
const TB_RIGHT_W = 28;
const TB_H = TB_ROW * 4 + TB_GAP * 3;
const TB_ROW_CLS =
  'h-6 flex items-center gap-1 rounded-md glass-panel px-1 pointer-events-auto';
const TB_NUM_CLS =
  'w-full min-w-0 h-[18px] glass-input rounded px-1 py-0 text-[10px] font-mono placeholder:text-white/25';
const TB_BTN_CLS =
  'h-6 w-7 flex items-center justify-center rounded-md glass-btn cursor-pointer pointer-events-auto';

const EASING_ABBR: Record<EasingType, string> = {
  linear: 'L',
  'sine-in': 'SI',
  'sine-out': 'SO',
  'sine-io': 'B',
  xiyo: 'IO',
  xoyi: 'OI',
  'xsine-in': 'XI',
  'xsine-out': 'XO',
  'ysine-in': 'YI',
  'ysine-out': 'YO',
};

function easingBadgeOf(easing: EasingType | 'default', inherited?: EasingType): string {
  if (easing !== 'default') return EASING_ABBR[easing] ?? 'D';
  return inherited && inherited !== 'linear' ? 'D*' : 'D';
}

export function NoteFloatingToolbar({
  viewMode,
  selectedId,
  beat,
  x,
  y,
  angle,
  easing,
  inheritedEasing,
  color,
  coordLabel,
  snap,
  minX,
  maxX,
  minY,
  maxY,
  onBeat,
  onX,
  onY,
  onAngle,
  onEasing,
  onColor,
  onDelete,
  onMore,
}: {
  viewMode: '3d' | '2d';
  selectedId: string;
  beat: number;
  x: number;
  y: number;
  angle: number | null;
  easing: EasingType | 'default';
  inheritedEasing?: EasingType;
  color: string;
  coordLabel: string;
  snap: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  onBeat: (v: number | null) => void;
  onX: (v: number | null) => void;
  onY: (v: number | null) => void;
  onAngle: (v: number | null) => void;
  onEasing: (v: EasingType | 'default') => void;
  onColor: (v: string | undefined) => void;
  onDelete: () => void;
  onMore: () => void;
}) {
  const { t } = useI18n();
  const anchors = useNoteAnchor();
  const anchor =
    viewMode === '2d'
      ? (anchors.topdown ?? anchors.perspective)
      : (anchors.perspective ?? anchors.topdown);
  const pt = anchor && anchor.id === selectedId ? anchor : null;
  const [easingOpen, setEasingOpen] = useState(false);
  const easingBadge = easingBadgeOf(easing, inheritedEasing);
  const easingName = easing === 'default' ? (inheritedEasing ?? 'linear') : easing;

  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 720 : window.innerHeight;
  const wantedGap = pt && pt.noteW !== undefined ? pt.noteW + 12 : TB_CENTER_W;
  const gap = Math.max(
    TB_CENTER_W,
    Math.min(wantedGap, TB_MAX_GAP, Math.max(TB_CENTER_W, vw * 0.45)),
  );
  const barW = TB_LEFT_W + TB_GAP + gap + TB_GAP + TB_RIGHT_W;
  const left = pt
    ? Math.max(8, Math.min(pt.x - (TB_LEFT_W + TB_GAP + gap / 2), vw - barW - 8))
    : Math.max(8, Math.min(384, vw - barW - 8));
  const top = Math.max(8, Math.min(pt ? pt.y - TB_H / 2 : 16, vh - TB_H - 8));
  const easingItems: Array<EasingType | 'default'> = ['default', ...EASING_TYPES];

  return (
    <div
      className="absolute z-40 pointer-events-none select-none"
      style={{ left, top, width: barW, height: TB_H }}
    >
      <div className="flex items-start" style={{ gap: TB_GAP }}>
        <div className="flex flex-col" style={{ width: TB_LEFT_W, gap: TB_GAP }}>
          <div className={TB_ROW_CLS} title={t('editor.beat')}>
            <span className="w-4 shrink-0 text-center text-[9px] font-mono text-white/45">B</span>
            <NumField value={beat} onCommit={onBeat} step={snap} placeholder="—" className={TB_NUM_CLS} />
          </div>
          <div className={TB_ROW_CLS} title={`X · ${coordLabel}`}>
            <span className="w-4 shrink-0 text-center text-[9px] font-mono text-white/45">X</span>
            <NumField
              value={x}
              onCommit={onX}
              step={0.1}
              min={minX}
              max={maxX}
              placeholder="—"
              className={TB_NUM_CLS}
            />
          </div>
          <div className={TB_ROW_CLS} title={`Y · ${coordLabel}`}>
            <span className="w-4 shrink-0 text-center text-[9px] font-mono text-white/45">Y</span>
            <NumField
              value={y}
              onCommit={onY}
              step={0.1}
              min={minY}
              max={maxY}
              placeholder="—"
              className={TB_NUM_CLS}
            />
          </div>
          <div className={TB_ROW_CLS} title={t('editor.angle')}>
            <span className="w-4 shrink-0 text-center text-[9px] font-mono text-white/45">∠</span>
            <NumField value={angle} onCommit={onAngle} step={5} placeholder="—" className={TB_NUM_CLS} />
          </div>
        </div>

        <div className="shrink-0" style={{ width: gap, height: TB_H }} />

        <div className="relative flex flex-col" style={{ width: TB_RIGHT_W, gap: TB_GAP }}>
          <label
            className={`${TB_BTN_CLS} relative overflow-hidden`}
            title={t('editor.color')}
            style={{ backgroundColor: color, backgroundImage: 'none', transition: 'none' }}
          >
            <Palette size={12} className="text-white/90 mix-blend-difference" />
            <input
              type="color"
              value={color}
              onChange={(e) => onColor(e.target.value)}
              onDoubleClick={() => onColor(undefined)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </label>
          <button
            className={TB_BTN_CLS}
            title={`${t('editor.easing')}: ${easingName}`}
            onClick={() => setEasingOpen(!easingOpen)}
          >
            <span className="text-[10px] font-mono font-semibold leading-none tracking-tight">
              {easingBadge}
            </span>
          </button>
          <button
            className={TB_BTN_CLS}
            title={t('editor.delete')}
            onClick={onDelete}
            style={{ color: '#fca5a5' }}
          >
            <Trash2 size={12} />
          </button>
          <button className={TB_BTN_CLS} title={t('editor.more')} onClick={onMore}>
            <MoreHorizontal size={13} />
          </button>
          {easingOpen && (
            <div
              className="absolute z-50 pointer-events-auto w-24 max-h-36 overflow-y-auto rounded-lg glass-panel-strong p-1"
              style={{ right: 0, top: TB_ROW + TB_GAP }}
            >
              {easingItems.map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    onEasing(v);
                    setEasingOpen(false);
                  }}
                  className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-mono transition cursor-pointer ${
                    v === easing
                      ? 'bg-cyan-500/25 text-cyan-200'
                      : 'text-white/60 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {v === 'default' ? t('editor.default') : v}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
