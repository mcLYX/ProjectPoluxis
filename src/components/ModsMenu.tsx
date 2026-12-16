import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  hasActiveMods,
  modsStore,
  useMods,
  type FlipMod,
  type GoalMod,
  type JudgeMod,
} from '../stores/modsStore';

type ActivePopover = 'flip' | 'speed' | 'goal' | 'judge' | null;

const FLIP_OPTIONS: { value: FlipMod; labelKey: string; raw?: string }[] = [
  { value: 'none', labelKey: 'mods.off' },
  { value: 'x', labelKey: '', raw: 'X' },
  { value: 'y', labelKey: '', raw: 'Y' },
  { value: 'xy', labelKey: '', raw: 'X+Y' },
];

const GOAL_OPTIONS: { value: GoalMod; labelKey: string; raw?: string }[] = [
  { value: 'none', labelKey: 'mods.off' },
  { value: 'hi', labelKey: '', raw: 'HI' },
  { value: 'fc', labelKey: '', raw: 'FC' },
  { value: 'ap', labelKey: '', raw: 'AP' },
  { value: 'ap+', labelKey: '', raw: 'AP+' },
];

const JUDGE_OPTIONS: { value: JudgeMod; labelKey: string }[] = [
  { value: 'sloppy', labelKey: 'mods.judge.sloppy' },
  { value: 'standard', labelKey: 'mods.judge.standard' },
  { value: 'strict', labelKey: 'mods.judge.strict' },
];

const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

/** 电视 SVG（“观看/自动游玩”意象，较大尺寸） */
export const AutoTvIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 3l4 4 4-4" />
    <rect x="3" y="7" width="18" height="13" rx="2.5" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.18 : 0} />
    <polygon points="10,10.5 15.5,13.5 10,16.5" fill="currentColor" stroke="none" />
  </svg>
);

/** FLIP SVG：随 X / Y / X+Y 切换对称轴与双向箭头形态 */
const FlipIcon: React.FC<{ flip: FlipMod }> = ({ flip }) => (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {flip === 'y' ? (
      <>
        <line x1="4" y1="12" x2="20" y2="12" strokeDasharray="2 2.2" />
        <path d="M12 4v4.5M9.5 6.5L12 4l2.5 2.5" />
        <path d="M12 20v-4.5M9.5 17.5L12 20l2.5-2.5" />
      </>
    ) : flip === 'xy' ? (
      <>
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
        <path d="M4 12h4.5M6.5 9.5L4 12l2.5 2.5" />
        <path d="M20 12h-4.5M17.5 9.5L20 12l-2.5 2.5" />
        <path d="M12 4v4.5M9.5 6.5L12 4l2.5 2.5" />
        <path d="M12 20v-4.5M9.5 17.5L12 20l2.5-2.5" />
      </>
    ) : (
      <>
        <line x1="12" y1="4" x2="12" y2="20" strokeDasharray="2 2.2" />
        <path d="M4 12h4.5M6.5 9.5L4 12l2.5 2.5" />
        <path d="M20 12h-4.5M17.5 9.5L20 12l-2.5 2.5" />
      </>
    )}
  </svg>
);

/** SPEED SVG：仪表盘表针随倍率偏转（<1 左偏，=1 居中，>1 右偏） */
const SpeedIcon: React.FC<{ speed: number }> = ({ speed }) => {
  const angleDeg = speed < 1 ? -42 : speed > 1 ? 42 : 0;
  return (
    <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 16.5a8.5 8.5 0 1 1 15 0" />
      <g transform={`rotate(${angleDeg} 12 15)`}>
        <line x1="12" y1="15" x2="12" y2="8.5" />
      </g>
      <circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
};

/** GOAL SVG：靶心旗帜徽章 */
const GoalIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="4.2" />
    <circle cx="12" cy="12" r="1.6" fill={active ? 'currentColor' : 'none'} />
  </svg>
);

/** JUDGE SVG：同心准星，严格度改变外圈与十字线形态 */
const JudgeIcon: React.FC<{ judge: JudgeMod }> = ({ judge }) => (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {judge === 'sloppy' ? (
      <>
        <circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.5" />
        <circle cx="12" cy="12" r="4" />
      </>
    ) : judge === 'strict' ? (
      <>
        <circle cx="12" cy="12" r="6" />
        <line x1="12" y1="3" x2="12" y2="8" />
        <line x1="12" y1="16" x2="12" y2="21" />
        <line x1="3" y1="12" x2="8" y2="12" />
        <line x1="16" y1="12" x2="21" y2="12" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      </>
    ) : (
      <>
        <circle cx="12" cy="12" r="7" />
        <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      </>
    )}
  </svg>
);

const WIDE_LAYOUT_MIN_PX = 740;

export const ModsMenu: React.FC = () => {
  const { t } = useI18n();
  const mods = useMods();
  const [expanded, setExpanded] = useState(false);
  const [popover, setPopover] = useState<ActivePopover>(null);
  const [isWide, setIsWide] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= WIDE_LAYOUT_MIN_PX : true,
  );
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= WIDE_LAYOUT_MIN_PX);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!expanded && !popover) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPopover(null);
        setExpanded(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (popover) setPopover(null);
      else setExpanded(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded, popover]);

  const active = hasActiveMods(mods);
  const hasSecondaryMods =
    mods.flip !== 'none' ||
    Math.abs(mods.speed - 1) > 1e-6 ||
    mods.goal !== 'none' ||
    mods.judge !== 'standard';

  const togglePopover = (key: Exclude<ActivePopover, null>) => {
    setPopover((prev) => (prev === key ? null : key));
  };

  const segBtnCls = (selected: boolean, accent = 'cyan') => {
    if (!selected) {
      return 'px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white/65 hover:text-white hover:bg-white/10 transition text-xs font-bold cursor-pointer';
    }
    if (accent === 'fuchsia') {
      return 'px-2.5 py-1 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 transition text-xs font-bold cursor-pointer';
    }
    if (accent === 'amber') {
      return 'px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 transition text-xs font-bold cursor-pointer';
    }
    return 'px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 transition text-xs font-bold cursor-pointer';
  };

  const pillCls = (isActive: boolean, tone: 'cyan' | 'amber' | 'emerald' | 'fuchsia' | 'rose' = 'cyan') => {
    if (!isActive) {
      return 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-white/5 border-white/12 text-white/65 hover:bg-white/10 hover:text-white transition text-xs font-bold cursor-pointer';
    }
    const tones = {
      cyan: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200',
      amber: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
      emerald: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
      fuchsia: 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200',
      rose: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
    };
    return `flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition text-xs font-bold cursor-pointer ${tones[tone]}`;
  };

  return (
    <div ref={rootRef} className="relative flex flex-wrap items-center gap-2">
      {/* 连体胶囊：仅开启 AUTO 时整体琥珀染色；展开箭头不随其他 Mod 染色 */}
      <div
        className={`inline-flex items-center rounded-xl border overflow-hidden transition ${
          mods.auto
            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
            : 'bg-white/5 border-white/12 text-white/75'
        }`}
      >
        <button
          type="button"
          onClick={() => modsStore.set({ auto: !mods.auto })}
          className={`flex items-center gap-1.5 pl-3 pr-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
            mods.auto ? 'hover:bg-amber-400/15' : 'hover:bg-white/10 hover:text-white'
          }`}
          title="Auto-Play"
        >
          <AutoTvIcon active={mods.auto} />
          <span className="tracking-wider font-orbitron text-[11px]">AUTO</span>
        </button>

        <span className={`w-px h-4 shrink-0 ${mods.auto ? 'bg-amber-400/35' : 'bg-white/15'}`} />

        <button
          type="button"
          onClick={() => {
            setExpanded((v) => {
              const next = !v;
              if (!next) setPopover(null);
              return next;
            });
          }}
          className={`flex items-center gap-1.5 px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
            mods.auto ? 'hover:bg-amber-400/15' : 'hover:text-white hover:bg-white/10'
          }`}
          aria-expanded={expanded}
          title="Mods"
        >
          {!expanded && hasSecondaryMods && (
            <span className="flex items-center gap-1 text-[10px] font-mono">
              {mods.flip !== 'none' && <span className="px-1 rounded bg-cyan-400/20 text-cyan-200">{mods.flip.toUpperCase()}</span>}
              {Math.abs(mods.speed - 1) > 1e-6 && (
                <span className="px-1 rounded bg-emerald-400/20 text-emerald-200">
                  {mods.speed.toFixed(2)}x
                </span>
              )}
              {mods.goal !== 'none' && <span className="px-1 rounded bg-fuchsia-400/20 text-fuchsia-200">{mods.goal.toUpperCase()}</span>}
              {mods.judge !== 'standard' && (
                <span className="px-1 rounded bg-rose-400/20 text-rose-200">
                  {mods.judge === 'sloppy' ? 'SLP' : 'STR'}
                </span>
              )}
            </span>
          )}
          {isWide
            ? (expanded ? <ChevronLeft size={14} /> : <ChevronRight size={14} />)
            : (expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />)}
        </button>
      </div>

      {/* 展开后的胶囊列：宽屏向右原地展开（上方气泡）；窄屏纵向排列如开始菜单（行内手风琴展开） */}
      {expanded && (
        <div
          className={
            isWide
              ? 'flex flex-wrap items-center gap-1.5'
              : 'glass-panel-strong absolute left-0 bottom-full mb-2 p-2 rounded-2xl border border-white/15 shadow-2xl z-40 flex flex-col items-stretch gap-1.5 min-w-[11rem] max-w-[calc(100vw-2rem)]'
          }
        >
          {/* FLIP */}
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover('flip')}
              className={`${pillCls(mods.flip !== 'none', 'cyan')} ${!isWide ? 'w-full justify-between' : ''}`}
              title="FLIP"
            >
              <span className="flex items-center gap-1.5">
                <FlipIcon flip={mods.flip} />
                <span>FLIP</span>
              </span>
              {mods.flip !== 'none' && (
                <span className="px-1 rounded bg-cyan-400/25 text-[10px] font-mono">{mods.flip.toUpperCase()}</span>
              )}
            </button>
            {popover === 'flip' && (
              <div
                className={
                  isWide
                    ? 'glass-panel-strong absolute left-0 bottom-full mb-2 w-max rounded-xl border border-white/15 p-3 shadow-2xl z-50 space-y-2 whitespace-nowrap text-white'
                    : 'mt-1.5 rounded-xl bg-black/35 border border-white/10 p-2.5 space-y-2 text-white w-60 max-w-full'
                }
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="text-xs font-bold text-white/90">{t('mods.flipTitle')}</div>
                <div className={isWide ? 'flex items-center gap-1.5' : 'flex flex-wrap items-center gap-1.5'}>
                  {FLIP_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => modsStore.set({ flip: opt.value })}
                      className={segBtnCls(mods.flip === opt.value)}
                    >
                      {opt.raw ?? t(opt.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-white/55">{t(`mods.flipDesc.${mods.flip}`)}</div>
              </div>
            )}
          </div>

          {/* SPEED */}
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover('speed')}
              className={`${pillCls(Math.abs(mods.speed - 1) > 1e-6, 'emerald')} ${!isWide ? 'w-full justify-between' : ''}`}
              title="SPEED"
            >
              <span className="flex items-center gap-1.5">
                <SpeedIcon speed={mods.speed} />
                <span>SPEED</span>
              </span>
              {Math.abs(mods.speed - 1) > 1e-6 && (
                <span className="px-1 rounded bg-emerald-400/25 text-[10px] font-mono">{mods.speed.toFixed(2)}x</span>
              )}
            </button>
            {popover === 'speed' && (
              <div
                className={
                  isWide
                    ? 'glass-panel-strong absolute left-0 bottom-full mb-2 w-64 rounded-xl border border-white/15 p-3 shadow-2xl z-50 space-y-2 text-white'
                    : 'mt-1.5 rounded-xl bg-black/35 border border-white/10 p-2.5 space-y-2 text-white w-60 max-w-full'
                }
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>{t('mods.speedTitle')}</span>
                  <span className="font-mono text-emerald-200">{mods.speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0.25"
                  max="2"
                  step="0.05"
                  value={mods.speed}
                  onChange={(e) => modsStore.set({ speed: Number(e.target.value) })}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  {SPEED_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => modsStore.set({ speed: s })}
                      className={`py-1 rounded text-[10px] font-mono font-bold border transition cursor-pointer ${
                        Math.abs(mods.speed - s) < 1e-6
                          ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                          : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-white/55 leading-snug">{t('mods.speedHint')}</div>
              </div>
            )}
          </div>

          {/* GOAL */}
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover('goal')}
              className={`${pillCls(mods.goal !== 'none', 'fuchsia')} ${!isWide ? 'w-full justify-between' : ''}`}
              title="GOAL"
            >
              <span className="flex items-center gap-1.5">
                <GoalIcon active={mods.goal !== 'none'} />
                <span>GOAL</span>
              </span>
              {mods.goal !== 'none' && (
                <span className="px-1 rounded bg-fuchsia-400/25 text-[10px] font-mono">{mods.goal.toUpperCase()}</span>
              )}
            </button>
            {popover === 'goal' && (
              <div
                className={
                  isWide
                    ? 'glass-panel-strong absolute left-0 bottom-full mb-2 w-max rounded-xl border border-white/15 p-3 shadow-2xl z-50 space-y-2 whitespace-nowrap text-white'
                    : 'mt-1.5 rounded-xl bg-black/35 border border-white/10 p-2.5 space-y-2 text-white w-60 max-w-full'
                }
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="text-xs font-bold text-white/90">{t('mods.goalTitle')}</div>
                <div className={isWide ? 'flex items-center gap-1.5' : 'flex flex-wrap items-center gap-1.5'}>
                  {GOAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => modsStore.set({ goal: opt.value })}
                      className={segBtnCls(mods.goal === opt.value, 'fuchsia')}
                    >
                      {opt.raw ?? t(opt.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-white/55">{t(`mods.goalDesc.${mods.goal}`)}</div>
              </div>
            )}
          </div>

          {/* JUDGE */}
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePopover('judge')}
              className={`${pillCls(mods.judge !== 'standard', 'rose')} ${!isWide ? 'w-full justify-between' : ''}`}
              title="JUDGE"
            >
              <span className="flex items-center gap-1.5">
                <JudgeIcon judge={mods.judge} />
                <span>JUDGE</span>
              </span>
              {mods.judge !== 'standard' && (
                <span className="px-1 rounded bg-rose-400/25 text-[10px] font-mono">
                  {mods.judge === 'sloppy' ? 'SLP' : 'STR'}
                </span>
              )}
            </button>
            {popover === 'judge' && (
              <div
                className={
                  isWide
                    ? 'glass-panel-strong absolute left-0 bottom-full mb-2 w-64 rounded-xl border border-white/15 p-3 shadow-2xl z-50 space-y-2 text-white'
                    : 'mt-1.5 rounded-xl bg-black/35 border border-white/10 p-2.5 space-y-2 text-white w-60 max-w-full'
                }
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="text-xs font-bold text-white/90">{t('mods.judgeTitle')}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {JUDGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => modsStore.set({ judge: opt.value })}
                      className={
                        mods.judge === opt.value
                          ? 'px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 transition text-xs font-bold cursor-pointer'
                          : segBtnCls(false)
                      }
                    >
                      {t(opt.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-white/55 leading-snug">{t(`mods.judgeDesc.${mods.judge}`)}</div>
              </div>
            )}
          </div>

          {/* 重置按钮 */}
          <button
            type="button"
            disabled={!active}
            onClick={() => {
              modsStore.reset();
              setPopover(null);
            }}
            className={`flex items-center justify-center gap-1.5 p-1.5 rounded-xl bg-white/5 border border-white/10 text-white/65 hover:text-white hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition ${
              !isWide ? 'w-full mt-0.5 text-xs font-bold' : ''
            }`}
            title={t('mods.reset')}
            aria-label={t('mods.reset')}
          >
            <RotateCcw size={14} />
            {!isWide && <span>{t('mods.reset')}</span>}
          </button>
        </div>
      )}
    </div>
  );
};
