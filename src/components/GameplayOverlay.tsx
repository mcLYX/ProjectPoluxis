import React from 'react';
import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';
import { useMods, getEffectiveMods } from '../stores/modsStore';
import type { ChartData } from '../types/game';
import { adjustBrightness, FALLBACK_BG, withAlpha } from '../utils/appHelpers';
import { hudAccentVars } from '../utils/style';
import type { TimingBarHandle } from './TimingBar';

type HudCssVars = React.CSSProperties & { [k: `--${string}`]: string };

export function buildHudPalette(rawBgScheme: ChartData['metadata']['bgScheme'] | undefined) {
  const bgScheme = rawBgScheme && typeof rawBgScheme === 'object'
    ? { ...FALLBACK_BG, ...rawBgScheme }
    : FALLBACK_BG;
  const accent = bgScheme.accentColor;
  const hudCssVars: HudCssVars = {
    ...hudAccentVars(accent),
    '--hud-accent-20': withAlpha(accent, 0.2),
    '--hud-accent-30': withAlpha(accent, 0.3),
    '--hud-accent-40': withAlpha(accent, 0.4),
    '--hud-accent-50': withAlpha(accent, 0.5),
    '--hud-accent-60': withAlpha(accent, 0.6),
    '--hud-accent-80': withAlpha(accent, 0.8),
    '--hud-accent-light': adjustBrightness(accent, 1.35),
    '--hud-accent-bright': adjustBrightness(accent, 1.6),
    '--hud-accent-dark': adjustBrightness(accent, 0.55),
    '--hud-accent-deep': adjustBrightness(accent, 0.32),
    '--hud-accent-900': adjustBrightness(accent, 0.22),
    '--hud-panel-bg': withAlpha(
      (bgScheme.gradientStart.startsWith('rgb') || bgScheme.gradientStart.startsWith('hsl'))
        ? '#0a1124'
        : bgScheme.gradientStart,
      0.9,
    ),
  };
  const hudAccentLight = adjustBrightness(accent, 1.35);
  const hudAccentBright = adjustBrightness(accent, 1.6);
  const hudAccentDark = adjustBrightness(accent, 0.55);
  return {
    accent,
    hudCssVars,
    comboBurstStroke: withAlpha(accent, 0.6),
    countdownGlow: `drop-shadow(0 0 40px ${withAlpha(accent, 0.6)})`,
    hudAccentLight,
    hudAccentBright,
    hudAccentDark,
    hudAccent40: withAlpha(accent, 0.4),
    hudAccent60: withAlpha(accent, 0.6),
    hudAccent20: withAlpha(accent, 0.2),
    hudAccent10: withAlpha(accent, 0.1),
    panelBorder: withAlpha(accent, 0.4),
    primaryGradient: `linear-gradient(135deg, ${accent} 0%, ${hudAccentDark} 100%)`,
    primaryGradientHover: `linear-gradient(135deg, ${hudAccentLight} 0%, ${accent} 100%)`,
    primaryShadow: `0 10px 25px -5px ${withAlpha(accent, 0.45)}`,
    progressGradient: `linear-gradient(90deg, ${hudAccentLight} 0%, ${hudAccentDark} 100%)`,
  };
}

export interface GameplayHudProps {
  gameState: 'playing' | 'paused';
  transitionPhase: 'idle' | 'fade-out' | 'fade-in';
  isLiteRenderer: boolean;
  isPlayTestMode: boolean;
  isVisualSettingsMode?: boolean;
  tutorialMode?: boolean;
  tutorialRetryOpen?: boolean;
  tutorialCanRetry?: boolean;
  isSongEnded: boolean;
  countdownVal: number | null;
  playSession: number;
  currentChart: ChartData;
  speedMultiplier: number;
  autoPlay: boolean;
  comboWrapRef: React.RefObject<HTMLDivElement | null>;
  comboNumRef: React.RefObject<HTMLDivElement | null>;
  comboBurstRef: React.RefObject<HTMLDivElement | null>;
  comboBurstNumRef: React.RefObject<HTMLDivElement | null>;
  timingBarRef: React.RefObject<TimingBarHandle | null>;
  scoreRef: React.RefObject<HTMLDivElement | null>;
  accRankRef: React.RefObject<HTMLDivElement | null>;
  progressRef: React.RefObject<HTMLDivElement | null>;
  onTogglePause: () => void;
  onExit: () => void;
  onRetry: () => void;
}

export const GameplayHud: React.FC<GameplayHudProps> = React.memo((p) => {
  const { t } = useI18n();
  const pal = buildHudPalette(p.currentChart.metadata.bgScheme);

  return (
    <div
      className={`absolute inset-0 pointer-events-none transition-opacity duration-300 ${
        p.transitionPhase === 'fade-out' ? 'opacity-0' : 'opacity-100'
      } ${p.transitionPhase === 'fade-in' ? 'animate-opacity-fade-in' : ''}`}
      style={pal.hudCssVars}
    >
      {/* Background-layer Combo (hidden in Visual Settings calibration mode) */}
      {!p.isVisualSettingsMode && (
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div
          ref={p.comboWrapRef}
          className="flex flex-col items-center select-none"
          style={{ visibility: 'hidden', contain: 'layout style paint', transform: 'translateZ(0)' }}
        >
          <div
            ref={p.comboNumRef}
            className="text-[12rem] leading-none font-black font-orbitron text-white/[0.07] tracking-tighter tabular-nums min-w-[3.5ch] text-center"
            style={{ textShadow: 'none' }}
          >
            0
          </div>
          <div className="text-sm font-bold uppercase tracking-[0.4em] text-white/[0.12] -mt-6">
            COMBO
          </div>
        </div>
        <div
          ref={p.comboBurstRef}
          aria-hidden="true"
          className="absolute flex items-center justify-center pointer-events-none"
          style={{ visibility: 'hidden', opacity: 0, contain: 'layout style paint', willChange: 'transform, opacity' }}
        >
          <div
            ref={p.comboBurstNumRef}
            className="text-[10rem] font-black font-orbitron text-transparent tracking-tighter tabular-nums"
            style={{ WebkitTextStroke: `2px ${pal.comboBurstStroke}` }}
          >
            0
          </div>
        </div>
      </div>
      )}

      {/* Top HUD overlay（顶部黑色渐变已随 TimingBar 一并移至主画布下层，避免压暗彩虹条） */}
      <div
        className="absolute inset-x-0 top-0 z-10 pointer-events-none"
        style={{ paddingTop: 'var(--safe-top-bar)', paddingLeft: 'var(--safe-left)', paddingRight: 'var(--safe-right)' }}
      >
        {!p.isVisualSettingsMode && (
        <div className="flex items-start justify-between px-4 pt-2">
          <div data-tutorial-anchor="song">
            <div className="flex items-center gap-2">
              <span
                className="px-2 py-0.5 rounded text-[10px] font-bold uppercase border"
                style={{
                  background: pal.hudAccent20,
                  color: pal.hudAccentLight,
                  borderColor: pal.hudAccent40,
                  boxShadow: `0 0 12px ${pal.hudAccent20}, inset 0 1px 0 rgba(255,255,255,0.15)`,
                }}
              >
                {p.currentChart.metadata.difficulty}
              </span>
              <span className="text-xs text-white/55 font-mono">
                BPM {p.currentChart.metadata.bpm}
              </span>
            </div>
            <h2 className="text-lg font-bold font-orbitron tracking-wider text-white drop-shadow-md">
              {p.currentChart.metadata.title}
            </h2>
          </div>
          <div
            data-tutorial-anchor="score"
            className="text-right min-w-[180px]"
            style={{ contain: 'layout style paint', transform: 'translateZ(0)', paddingTop: 'var(--safe-top-corner)' }}
          >
            <div className="hud-score-label text-[10px] font-bold uppercase tracking-widest text-white/50">Score</div>
            <div
              ref={p.scoreRef}
              className="text-3xl font-black font-orbitron tracking-tight gradient-text tabular-nums"
              style={{ backgroundImage: `linear-gradient(90deg, #ffffff 0%, ${pal.hudAccentBright} 55%, #fcd34d 100%)` }}
            >
              00000000
            </div>
            <div ref={p.accRankRef} style={{ color: pal.hudAccentLight }} className="text-xs font-mono tabular-nums">
              ACC: 100.00% | RANK: --
            </div>
          </div>
        </div>
        )}
      </div>

      {/* 3-Second Resume Countdown overlay */}
      {p.countdownVal !== null && (
        <div
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/40 pointer-events-none transition-all duration-500 ${
            p.countdownVal === 3
              ? 'backdrop-blur-[8px]'
              : p.countdownVal === 2
              ? 'backdrop-blur-[4px]'
              : 'backdrop-blur-none'
          }`}
        >
          <div className="text-center">
            <div
              className="text-8xl sm:text-[10rem] font-black font-orbitron tracking-tighter scale-110 animate-pulse"
              style={{ color: pal.hudAccentLight, filter: pal.countdownGlow }}
            >
              {p.countdownVal}
            </div>
            <div className="text-xs font-bold uppercase tracking-[0.3em] text-white/55 mt-4">
              {t('hud.getReady')}
            </div>
          </div>
        </div>
      )}

      {/* Dark Pause Overlay with Action Cards */}
      {p.gameState === 'paused' && p.countdownVal === null && !p.tutorialRetryOpen && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center pointer-events-auto">
          <div aria-hidden className="absolute inset-0 bg-black/65 backdrop-blur-md" />
          <div
            className="glass-panel-strong relative text-center max-w-sm w-full p-6 rounded-3xl animate-in zoom-in-95 duration-200"
            style={{ borderColor: pal.panelBorder }}
          >
            <div
              className="font-bold tracking-widest uppercase text-xs font-orbitron mb-1"
              style={{ color: pal.hudAccentLight }}
            >
              {p.isPlayTestMode ? t('hud.playTestPaused') : t('hud.paused')}
            </div>
            <h2 className="text-xl font-bold font-orbitron text-white tracking-wider mb-6">
              {p.currentChart.metadata.title}
            </h2>

            <div className="flex items-center justify-center gap-6 mb-4">
              <button
                onClick={p.onExit}
                className="glass-btn w-14 h-14 rounded-full text-white/85 hover:text-white flex items-center justify-center cursor-pointer group"
                title={p.tutorialMode ? t('hud.exitTutorial') : p.isPlayTestMode ? t('hud.backToEditor') : t('hud.backToMenu')}
              >
                <ArrowLeft size={22} className="group-hover:-translate-x-0.5 transition" />
              </button>

              <button
                onClick={p.onTogglePause}
                className="w-18 h-18 rounded-full border text-white flex items-center justify-center transition cursor-pointer transform hover:scale-105 active:scale-95"
                title={t('hud.continue')}
                style={{
                  borderColor: pal.hudAccentLight,
                  background: pal.primaryGradient,
                  boxShadow: pal.primaryShadow,
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = pal.primaryGradientHover; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = pal.primaryGradient; }}
              >
                <Play size={26} className="fill-white translate-x-0.5" />
              </button>

              {(!p.tutorialMode || p.tutorialCanRetry !== false) && (
                <button
                  onClick={p.onRetry}
                  className="w-14 h-14 rounded-full border flex items-center justify-center transition cursor-pointer group"
                  title={p.tutorialMode ? t('hud.retrySection') : t('hud.retry')}
                  style={{
                    borderColor: pal.hudAccent40,
                    background: withAlpha(pal.accent, 0.1),
                    color: pal.hudAccentLight,
                    boxShadow: `0 0 16px ${pal.hudAccent10}, inset 0 1px 0 rgba(255,255,255,0.12)`,
                  }}
                  onMouseEnter={(e) => {
                    const el = e.currentTarget as HTMLButtonElement;
                    el.style.background = withAlpha(pal.accent, 0.2);
                    el.style.color = pal.hudAccentBright;
                  }}
                  onMouseLeave={(e) => {
                    const el = e.currentTarget as HTMLButtonElement;
                    el.style.background = withAlpha(pal.accent, 0.1);
                    el.style.color = pal.hudAccentLight;
                  }}
                >
                  <RotateCcw size={20} className="group-hover:rotate-45 transition" />
                </button>
              )}
            </div>

            <div className="text-[10px] text-white/45 uppercase tracking-wider">
              {p.isPlayTestMode ? t('hud.backEditorStates') : t('hud.backMenuStates')}
            </div>
          </div>
        </div>
      )}

      {/* Bottom HUD: Progress Bar, Pause Button & Badges (hidden in Visual Settings mode) */}
      {!p.isVisualSettingsMode && (
        <>
          <div
            className={`absolute inset-x-0 bottom-0 z-10 pointer-events-auto bg-gradient-to-t pt-6 ${
              p.isLiteRenderer
                ? 'from-transparent via-transparent to-transparent'
                : 'from-black/75 via-black/25 to-transparent'
            }`}
            style={{
              paddingLeft: 'calc(16px + var(--safe-left))',
              paddingRight: 'calc(16px + var(--safe-right))',
              paddingBottom: 'calc(6px + var(--safe-bottom))',
            }}
          >
            <div
              data-tutorial-anchor="progress"
              className="w-full h-1 rounded-full overflow-hidden border"
              style={{
                background: 'rgba(255,255,255,0.06)',
                borderColor: 'rgba(255,255,255,0.12)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.1)',
              }}
            >
              <div
                ref={p.progressRef}
                className="h-full w-full origin-left rounded-full will-change-transform"
                style={{
                  background: pal.progressGradient,
                  boxShadow: `0 0 12px ${pal.hudAccent60}`,
                  transform: 'scaleX(0)',
                  transition: 'transform 80ms linear',
                }}
              />
            </div>
          </div>

          {/* Pause Button */}
          <div
            className="absolute z-20 pointer-events-auto"
            style={{
              left: 'calc(16px + var(--safe-left))',
              bottom: 'calc(16px + var(--safe-bottom))',
            }}
          >
            <button
              onClick={p.onTogglePause}
              disabled={p.isSongEnded}
              className={`p-1.5 rounded-lg border transition ${p.isSongEnded ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
              title={p.isSongEnded ? t('hud.songEnded') : t('hud.pause')}
              style={{
                background: withAlpha(pal.accent, 0.12),
                borderColor: withAlpha(pal.accent, 0.4),
                color: pal.hudAccentLight,
                boxShadow: `0 0 14px ${pal.hudAccent10}, inset 0 1px 0 rgba(255,255,255,0.14)`,
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = withAlpha(pal.accent, 0.24); }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = withAlpha(pal.accent, 0.12); }}
            >
              <Pause size={16} />
            </button>
          </div>

          {/* Speed & Active Mods */}
          <GameplayModsBadges
            speedMultiplier={p.speedMultiplier}
            isPlayTestMode={p.isPlayTestMode}
            tutorialMode={p.tutorialMode === true}
          />
        </>
      )}
    </div>
  );
});

const GameplayModsBadges: React.FC<{
  speedMultiplier: number;
  isPlayTestMode: boolean;
  tutorialMode: boolean;
}> = ({
  speedMultiplier,
  isPlayTestMode,
  tutorialMode,
}) => {
  const mods = useMods();
  const eff = getEffectiveMods(mods, tutorialMode, isPlayTestMode);
  return (
    <div
      className="absolute z-20 pointer-events-none font-mono text-[11px] text-white/55 flex items-center gap-2.5"
      style={{
        right: 'calc(16px + var(--safe-right))',
        bottom: 'calc(16px + var(--safe-bottom))',
      }}
    >
      <span>×{speedMultiplier.toFixed(1)}</span>
      {eff.auto && <span className="text-amber-400 font-bold">[AUTO]</span>}
      {eff.flip !== 'none' && <span className="text-cyan-300 font-bold">[{eff.flip.toUpperCase()}]</span>}
      {Math.abs(eff.speed - 1) > 1e-6 && <span className="text-emerald-300 font-bold">[{eff.speed.toFixed(2)}x]</span>}
      {eff.goal !== 'none' && <span className="text-fuchsia-300 font-bold">[{eff.goal.toUpperCase()}]</span>}
      {eff.judge !== 'standard' && (
        <span className="text-rose-300 font-bold">[{eff.judge === 'sloppy' ? 'SLP' : 'STR'}]</span>
      )}
    </div>
  );
};

export const ClearBannerOverlay: React.FC<{
  clearBanner: 'FC' | 'AP' | 'AP+' | null;
  waitingForAudio: boolean;
  clearBannerExiting: boolean;
}> = ({ clearBanner, waitingForAudio, clearBannerExiting }) => {
  if (!clearBanner) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center pointer-events-none">
      <div
        className={`px-12 py-4 sm:px-16 sm:py-5 rounded-2xl font-black font-orbitron text-4xl sm:text-5xl tracking-[0.2em] uppercase ${
          clearBanner === 'FC'
            ? 'bg-sky-500/20 border-4 border-sky-400 text-sky-300 shadow-[0_0_60px_rgba(56,189,248,0.6)]'
            : clearBanner === 'AP'
            ? 'bg-amber-500/20 border-4 border-amber-400 text-amber-300 shadow-[0_0_60px_rgba(251,191,36,0.6)]'
            : 'bg-amber-500/20 border-4 border-amber-400 text-amber-300 shadow-[0_0_80px_rgba(251,146,60,0.8),0_0_40px_rgba(251,191,36,0.6)]'
        }`}
        style={{
          animation: waitingForAudio
            ? 'clearBannerEnter 600ms cubic-bezier(0.18, 0.9, 0.22, 1.2) forwards'
            : clearBannerExiting
              ? 'clearBannerExit 500ms ease-in forwards'
              : 'clearBannerEnter 600ms cubic-bezier(0.18, 0.9, 0.22, 1.2) forwards, clearBannerExit 500ms 1.3s ease-in forwards',
        }}
      >
        {clearBanner === 'FC' ? 'FULL COMBO' : clearBanner === 'AP' ? 'ALL PERFECT' : 'ALL PERFECT+'}
      </div>
    </div>
  );
};

const HudCenterActionButton: React.FC<{
  bgScheme: ChartData['metadata']['bgScheme'] | undefined;
  label: string;
  onClick: () => void;
}> = ({ bgScheme, label, onClick }) => {
  const pal = buildHudPalette(bgScheme);
  return (
    <div
      className="fixed left-0 right-0 z-30 flex justify-center pointer-events-none"
      style={{ bottom: '14%' }}
    >
      <button
        type="button"
        onClick={onClick}
        className="pointer-events-auto px-9 py-3 rounded-xl border-2 font-orbitron font-black tracking-[0.18em] text-lg active:scale-95 transition-transform"
        style={{
          borderColor: pal.hudAccent40,
          background: withAlpha(pal.accent, 0.15),
          color: pal.hudAccentLight,
          boxShadow: `0 0 24px ${withAlpha(pal.accent, 0.25)}`,
        }}
      >
        {label}
      </button>
    </div>
  );
};

export const WaitingEndButton: React.FC<{
  bgScheme: ChartData['metadata']['bgScheme'] | undefined;
  onFinish: () => void;
}> = ({ bgScheme, onFinish }) => {
  const { t } = useI18n();
  return <HudCenterActionButton bgScheme={bgScheme} label={t('hud.end')} onClick={onFinish} />;
};

export const FastForwardButton: React.FC<{
  bgScheme: ChartData['metadata']['bgScheme'] | undefined;
  onFastForward: () => void;
}> = ({ bgScheme, onFastForward }) => {
  const { t } = useI18n();
  return <HudCenterActionButton bgScheme={bgScheme} label={t('hud.fastForward')} onClick={onFastForward} />;
};
