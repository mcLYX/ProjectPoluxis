import React from 'react';
import { Brush, Eye, Focus, Maximize2, Sliders, Volume2 } from 'lucide-react';
import { ColorField } from '../ColorField';

type TFn = (key: string, params?: Record<string, string | number>) => string;

const DEFAULT_SLIDER_CLASS =
  'w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400';
const DEFAULT_VALUE_CLASS =
  'text-xs font-mono text-cyan-200 bg-white/10 px-2 py-0.5 rounded shrink-0';

export const AudioOffsetSection: React.FC<{
  audioOffsetMs: number;
  setAudioOffsetMs: (v: number) => void;
  t: TFn;
  compact?: boolean;
  sliderClass?: string;
  valueClass?: string;
}> = ({
  audioOffsetMs,
  setAudioOffsetMs,
  t,
  compact = false,
  sliderClass = DEFAULT_SLIDER_CLASS,
  valueClass = DEFAULT_VALUE_CLASS,
}) => (
  <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
    <div className="flex justify-between">
      <label
        className={
          compact
            ? 'font-bold text-cyan-300'
            : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
        }
      >
        {!compact && <Focus size={16} />} {t('settings.audioOffset')}
      </label>
      <span className={valueClass}>
        {audioOffsetMs > 0 ? '+' : ''}
        {audioOffsetMs}ms
      </span>
    </div>
    <input
      type="range"
      min="-600"
      max="400"
      step="5"
      value={audioOffsetMs}
      onChange={(e) => setAudioOffsetMs(Number(e.target.value))}
      className={sliderClass}
    />
    {!compact && (
      <>
        <div className="flex justify-between text-[11px] text-white/40 font-mono">
          <span>-600ms</span>
          <span>+400ms</span>
        </div>
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.audioOffsetHint')}
        </p>
      </>
    )}
  </section>
);

export const SpeedRenderSection: React.FC<{
  speedMultiplier: number;
  setSpeedMultiplier: (v: number) => void;
  noteRenderDistance: number;
  setNoteRenderDistance: (v: number) => void;
  noteSizeScale: number;
  setNoteSizeScale: (v: number) => void;
  projectionLeadMs: number;
  setProjectionLeadMs: (v: number) => void;
  t: TFn;
  compact?: boolean;
  sliderClass?: string;
  valueClass?: string;
}> = ({
  speedMultiplier,
  setSpeedMultiplier,
  noteRenderDistance,
  setNoteRenderDistance,
  noteSizeScale,
  setNoteSizeScale,
  projectionLeadMs,
  setProjectionLeadMs,
  t,
  compact = false,
  sliderClass = DEFAULT_SLIDER_CLASS,
  valueClass = DEFAULT_VALUE_CLASS,
}) => (
  <>
    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Sliders size={16} />} {t('settings.noteSpeed')}
        </label>
        <span className={valueClass}>{speedMultiplier.toFixed(1)}x</span>
      </div>
      <input
        type="range"
        min="0.5"
        max="4"
        step="0.1"
        value={speedMultiplier}
        onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <>
          <div className="flex justify-between text-[11px] text-white/40 font-mono">
            <span>0.5x</span>
            <span>4.0x</span>
          </div>
          <p className="text-[11px] text-white/50 leading-relaxed">
            {t('settings.noteSpeedHint')}
          </p>
        </>
      )}
    </section>

    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Eye size={16} />} {t('settings.renderDist')}
        </label>
        <span className={valueClass}>
          {noteRenderDistance}
          {compact ? '' : ' 深度'}
        </span>
      </div>
      <input
        type="range"
        min="20"
        max="120"
        step="5"
        value={noteRenderDistance}
        onChange={(e) => setNoteRenderDistance(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.renderDistHint')}
        </p>
      )}
    </section>

    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Maximize2 size={16} />} {t('settings.noteSize')}
        </label>
        <span className={valueClass}>
          {(noteSizeScale * 100).toFixed(0)}%
          {!compact && ` (${noteSizeScale.toFixed(2)})`}
        </span>
      </div>
      <input
        type="range"
        min="0.6"
        max="1.0"
        step="0.05"
        value={noteSizeScale}
        onChange={(e) => setNoteSizeScale(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.noteSizeHint')}
        </p>
      )}
    </section>

    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center justify-between gap-3">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Focus size={16} />} {t('settings.projLead')}
        </label>
        <span className={valueClass}>{projectionLeadMs}ms</span>
      </div>
      <input
        type="range"
        min="0"
        max="2000"
        step="20"
        value={projectionLeadMs}
        onChange={(e) => setProjectionLeadMs(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.projLeadHint')}
        </p>
      )}
    </section>
  </>
);

export const DefaultSkinSection: React.FC<{
  defaultSkinInnerEnabled: boolean;
  setDefaultSkinInnerEnabled: (v: boolean) => void;
  defaultSkinOuterEnabled: boolean;
  setDefaultSkinOuterEnabled: (v: boolean) => void;
  defaultSkinOuterWidth: number;
  setDefaultSkinOuterWidth: (v: number) => void;
  defaultSkinOuterColor: string;
  setDefaultSkinOuterColor: (v: string) => void;
  defaultSkinOuterAlpha: number;
  setDefaultSkinOuterAlpha: (v: number) => void;
  defaultSkinJudgeWidth: number;
  setDefaultSkinJudgeWidth: (v: number) => void;
  renderToggle: (label: string, checked: boolean, onChange: (v: boolean) => void) => React.ReactNode;
  t: TFn;
  compact?: boolean;
  sliderClass?: string;
  valueClass?: string;
}> = ({
  defaultSkinInnerEnabled,
  setDefaultSkinInnerEnabled,
  defaultSkinOuterEnabled,
  setDefaultSkinOuterEnabled,
  defaultSkinOuterWidth,
  setDefaultSkinOuterWidth,
  defaultSkinOuterColor,
  setDefaultSkinOuterColor,
  defaultSkinOuterAlpha,
  setDefaultSkinOuterAlpha,
  defaultSkinJudgeWidth,
  setDefaultSkinJudgeWidth,
  renderToggle,
  t,
  compact = false,
  sliderClass = DEFAULT_SLIDER_CLASS,
  valueClass = DEFAULT_VALUE_CLASS,
}) => (
  <section className={compact ? 'space-y-2' : 'space-y-1.5'}>
    <div className="flex items-center justify-between gap-3">
      <div
        className={
          compact
            ? 'font-bold text-cyan-300 text-xs'
            : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
        }
      >
        {!compact && <Brush size={16} />} {t('settings.defaultSkin.title')}
      </div>
      <button
        type="button"
        onClick={() => {
          setDefaultSkinInnerEnabled(true);
          setDefaultSkinOuterEnabled(false);
          setDefaultSkinOuterWidth(0.05);
          setDefaultSkinOuterColor('#22d3ee');
          setDefaultSkinOuterAlpha(1);
          setDefaultSkinJudgeWidth(0.02);
        }}
        className={
          compact
            ? 'px-2 py-1 rounded text-[11px] font-bold bg-white/5 text-white/65 border border-white/10 hover:bg-white/10 hover:text-white transition cursor-pointer'
            : 'px-3 py-1.5 rounded-lg text-xs font-bold bg-white/5 text-white/60 border border-white/10 hover:bg-white/10 hover:text-white/80 transition cursor-pointer'
        }
      >
        {t('settings.defaultSkin.reset')}
      </button>
    </div>

    {renderToggle(t('settings.defaultSkin.innerEnabled'), defaultSkinInnerEnabled, setDefaultSkinInnerEnabled)}
    {!compact && (
      <p className="text-[11px] text-white/50 leading-relaxed -mt-1">
        {t('settings.defaultSkin.innerEnabledHint')}
      </p>
    )}

    {renderToggle(t('settings.defaultSkin.outerEnabled'), defaultSkinOuterEnabled, setDefaultSkinOuterEnabled)}
    {!compact && (
      <p className="text-[11px] text-white/50 leading-relaxed -mt-1">
        {t('settings.defaultSkin.outerEnabledHint')}
      </p>
    )}

    <div
      className={`space-y-1.5 transition-opacity ${
        defaultSkinOuterEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <label className={compact ? 'text-[11px] text-white/80' : 'text-sm font-medium text-white/80'}>
          {t('settings.defaultSkin.outerWidth')}
        </label>
        <span className={valueClass}>{(defaultSkinOuterWidth * 100).toFixed(1)}%</span>
      </div>
      <input
        type="range"
        min="0.01"
        max="0.20"
        step="0.005"
        value={defaultSkinOuterWidth}
        onChange={(e) => setDefaultSkinOuterWidth(Number(e.target.value))}
        className={sliderClass}
        disabled={!defaultSkinOuterEnabled}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.defaultSkin.outerWidthHint')}
        </p>
      )}
    </div>

    <div
      className={`flex items-center justify-between gap-3 transition-opacity ${
        defaultSkinOuterEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
      }`}
    >
      <label className={compact ? 'text-[11px] text-white/80' : 'text-sm font-medium text-white/80'}>
        {t('settings.defaultSkin.outerColor')}
      </label>
      <ColorField
        value={defaultSkinOuterColor}
        onChange={setDefaultSkinOuterColor}
        className={
          compact
            ? 'h-7 w-11 rounded bg-transparent border border-white/15 cursor-pointer'
            : 'h-9 w-14 rounded-lg bg-transparent border border-white/15 cursor-pointer'
        }
        disabled={!defaultSkinOuterEnabled}
      />
    </div>

    <div
      className={`space-y-1.5 transition-opacity ${
        defaultSkinOuterEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <label className={compact ? 'text-[11px] text-white/80' : 'text-sm font-medium text-white/80'}>
          {t('settings.defaultSkin.outerAlpha')}
        </label>
        <span className={valueClass}>{(defaultSkinOuterAlpha * 100).toFixed(0)}%</span>
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={defaultSkinOuterAlpha}
        onChange={(e) => setDefaultSkinOuterAlpha(Number(e.target.value))}
        className={sliderClass}
        disabled={!defaultSkinOuterEnabled}
      />
    </div>

    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label className={compact ? 'text-[11px] text-white/80' : 'text-sm font-medium text-white/80'}>
          {t('settings.defaultSkin.judgeWidth')}
        </label>
        <span className={valueClass}>{(defaultSkinJudgeWidth * 100).toFixed(1)}%</span>
      </div>
      <input
        type="range"
        min="0.005"
        max="0.20"
        step="0.005"
        value={defaultSkinJudgeWidth}
        onChange={(e) => setDefaultSkinJudgeWidth(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.defaultSkin.judgeWidthHint')}
        </p>
      )}
    </div>
    {!compact && (
      <p className="text-[11px] text-white/50 leading-relaxed">
        {t('settings.defaultSkin.desc')}
      </p>
    )}
  </section>
);

export const VolumeControlSection: React.FC<{
  musicVolume: number;
  setMusicVolume: (v: number) => void;
  effectVolume: number;
  setEffectVolume: (v: number) => void;
  t: TFn;
  compact?: boolean;
  sliderClass?: string;
  valueClass?: string;
}> = ({
  musicVolume,
  setMusicVolume,
  effectVolume,
  setEffectVolume,
  t,
  compact = false,
  sliderClass = DEFAULT_SLIDER_CLASS,
  valueClass = DEFAULT_VALUE_CLASS,
}) => (
  <>
    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex justify-between">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Volume2 size={16} />} {t('settings.musicVol')}
        </label>
        <span className={valueClass}>{Math.round(musicVolume * 100)}%</span>
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={musicVolume}
        onChange={(e) => setMusicVolume(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.musicVolHint')}
        </p>
      )}
    </section>

    <section className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex justify-between">
        <label
          className={
            compact
              ? 'font-bold text-cyan-300'
              : 'flex items-center gap-2 text-sm font-bold text-cyan-300'
          }
        >
          {!compact && <Volume2 size={16} />} {t('settings.sfxVol')}
        </label>
        <span className={valueClass}>{Math.round(effectVolume * 100)}%</span>
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={effectVolume}
        onChange={(e) => setEffectVolume(Number(e.target.value))}
        className={sliderClass}
      />
      {!compact && (
        <p className="text-[11px] text-white/50 leading-relaxed">
          {t('settings.sfxVolHint')}
        </p>
      )}
    </section>
  </>
);
