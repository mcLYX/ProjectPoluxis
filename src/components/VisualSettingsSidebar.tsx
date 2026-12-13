import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Gamepad2,
  Music,
  Palette,
  Sliders,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import { AutoTvIcon } from './ModsMenu';
import type { QualityMode } from '../types/game';
import { useI18n } from '../i18n';
import {
  PRESET_VALUES,
  isQualityLockedLite,
  qualityStore,
  useQuality,
  type QualityState,
} from '../stores/qualityStore';
import { setAnswerSoundEnabled, useAnswerSound } from '../utils/answerSound';
import {
  MAX_JUDGE_OFFSET_MS,
  MIN_JUDGE_OFFSET_MS,
  setJudgeOffsetMs,
  useJudgeOffsetMs,
} from '../stores/judgeOffsetStore';
import SkinManager from './SkinManager';
import { ThemePickerContent } from './ThemePickerContent';
import { CollapsibleGlassSidebar } from './CollapsibleGlassSidebar';
import {
  AudioOffsetSection,
  DefaultSkinSection,
  SpeedRenderSection,
  VolumeControlSection,
} from './settings/SettingsSections';
import { CalibrationFlow, type CalibrationStep } from '../tutorial/CalibrationFlow';

export interface VisualSettingsSidebarProps {
  onExit: () => void;
  autoDemo: boolean;
  onToggleAutoDemo: () => void;
  speedMultiplier: number;
  setSpeedMultiplier: (v: number) => void;
  audioOffsetMs: number;
  setAudioOffsetMs: (v: number) => void;
  projectionLeadMs: number;
  setProjectionLeadMs: (v: number) => void;
  noteRenderDistance: number;
  setNoteRenderDistance: (v: number) => void;
  noteSizeScale: number;
  setNoteSizeScale: (v: number) => void;
  musicVolume: number;
  setMusicVolume: (v: number) => void;
  effectVolume: number;
  setEffectVolume: (v: number) => void;
  compatMode: boolean;
  setCompatMode: (v: boolean) => void;
  /** 已启用皮肤 id 列表，index 0 优先级最高；空数组 = 只用默认皮肤。 */
  enabledSkinIds: string[];
  setEnabledSkinIds: (v: string[]) => void;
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
  wizardStep: 'idle' | CalibrationStep;
  wizardDts: number[];
  onStartWizard: () => void;
  onWizardNext: () => void;
  onWizardResetStep2: () => void;
  onWizardFinish: () => void;
  onWizardCancel: () => void;
  onWizardApplyAudio: (avgDt: number) => void;
  onWizardApplyJudge: (avgDt: number) => void;
  onWizardClearDts: () => void;
}

type SectionKey = 'game' | 'theme' | 'skin' | 'graphics' | 'sound';

const CompactToggle: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}> = ({ label, checked, onChange, disabled = false }) => (
  <label
    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 ${
      disabled ? 'opacity-40 pointer-events-none' : 'cursor-pointer'
    }`}
  >
    <span className="text-[11px] text-white/80">{label}</span>
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-cyan-500/70' : 'bg-white/15'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : ''
        }`}
      />
    </button>
  </label>
);

export const VisualSettingsSidebar: React.FC<VisualSettingsSidebarProps> = (p) => {
  const { t } = useI18n();
  const quality = useQuality();
  const useAnswerSoundFlag = useAnswerSound();
  const judgeOffsetMs = useJudgeOffsetMs();

  const { wizardStep, audioOffsetMs, onWizardClearDts } = p;
  // 手动或自动调整音频/判定偏移后清空旧采样，避免混合不同偏移下的误差数据。
  useEffect(() => {
    if (wizardStep === 'hit') {
      onWizardClearDts();
    }
  }, [wizardStep, audioOffsetMs, judgeOffsetMs, onWizardClearDts]);

  const [isSidebarExpanded, setIsSidebarExpanded] = useState(true);
  const [sectionOpen, setSectionOpen] = useState<Record<SectionKey, boolean>>({
    game: true,
    theme: false,
    skin: false,
    graphics: false,
    sound: false,
  });

  const toggleSection = (key: SectionKey) => {
    setSectionOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const sliderClass = 'w-full accent-cyan-400 cursor-pointer';
  const valueClass = 'font-mono text-cyan-200 text-[11px] text-right';
  const sectionClass = 'rounded-xl glass-sub border-white/10 overflow-hidden';
  const sectionHeaderClass =
    'w-full flex items-center justify-between px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-white/85 hover:bg-white/[0.05] transition cursor-pointer';

  const qualityIdx: Record<QualityMode, number> = {
    lite: 0,
    low: 1,
    standard: 2,
    high: 3,
    ultra: 4,
    custom: 5,
  };
  const qualityOrder: QualityMode[] = ['lite', 'low', 'standard', 'high', 'ultra', 'custom'];
  const MAX_FPS_OPTIONS = [30, 60, 90, 120, 0];

  const qualityLocked = isQualityLockedLite();
  const isLitePreset = quality.qualityMode === 'lite';
  const customOptDisabled = isLitePreset || qualityLocked;

  const applyPreset = (mode: QualityMode): void => {
    if (isQualityLockedLite()) return;
    if (mode === 'custom') {
      qualityStore.set({ qualityMode: 'custom' });
      return;
    }
    const preset = PRESET_VALUES[mode];
    qualityStore.set({
      qualityMode: mode,
      customAntialias: preset.customAntialias,
      customNoteGlow: preset.customNoteGlow,
      customDynamicBackground: preset.customDynamicBackground,
      customDynamicLighting: preset.customDynamicLighting,
      customHitEffects: preset.customHitEffects,
      customRenderScale: preset.customRenderScale,
    });
  };

  const editCustom = (patch: Partial<QualityState>): void => {
    qualityStore.set({ ...patch, qualityMode: 'custom' });
  };

  const editRenderScale = (value: number): void => {
    qualityStore.set(
      quality.qualityMode === 'lite'
        ? { customRenderScale: value }
        : { customRenderScale: value, qualityMode: 'custom' as const },
    );
  };

  const editNoteGlow = (value: number): void => {
    editCustom({ customNoteGlow: value });
  };

  return (
    <div className="absolute inset-0 pointer-events-none z-20 font-rajdhani select-none">
      <CollapsibleGlassSidebar
        expanded={isSidebarExpanded}
        onToggle={() => setIsSidebarExpanded((v) => !v)}
        icon={<Sliders size={13} />}
        title={t('settings.visualTitle')}
        collapseTitle={t('editor.collapseSidebar')}
        expandTitle={t('editor.expandSidebar')}
        collapsedContent={
          <div className="flex-1 flex flex-col items-center py-4 gap-3">
            <button
              type="button"
              onClick={p.onExit}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/12 text-white/80 hover:text-white border border-white/10 transition cursor-pointer"
              title={t('settings.visualExit')}
            >
              <ArrowLeft size={16} />
            </button>
            <button
              type="button"
              onClick={p.onToggleAutoDemo}
              className={`p-2 rounded-lg border transition cursor-pointer ${
                p.autoDemo
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
              }`}
              title={t('settings.visualAutoDemo')}
            >
              <AutoTvIcon active={p.autoDemo} />
            </button>
          </div>
        }
      >

        {/* Expanded scrollable controls */}
        <div
          className={`flex-1 overflow-y-auto p-3.5 space-y-3 text-xs w-72 sm:w-80 shrink-0 ${
            isSidebarExpanded ? '' : 'hidden'
          }`}
        >
          {/* Quick action bar: Back to Settings + Auto Demo */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={p.onExit}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl glass-btn border-white/15 text-white/90 hover:text-white text-xs font-bold transition cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{t('settings.visualExit')}</span>
            </button>
            <button
              type="button"
              onClick={p.onToggleAutoDemo}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                p.autoDemo
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-white/5 border-white/10 text-white/65 hover:text-white hover:bg-white/10'
              }`}
            >
              <AutoTvIcon active={p.autoDemo} />
              <span>{t('settings.visualAutoDemo')}</span>
            </button>
          </div>

          {/* 伴奏节奏与音符对应说明 / 延迟调整助手 */}
          {p.wizardStep === 'idle' ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={p.onStartWizard}
                className="glass-btn-primary glass-btn-primary-soft w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold text-white/95 transition cursor-pointer"
              >
                <Crosshair size={14} />
                <span>{t('settings.wizard.open')}</span>
              </button>
              <div className="glass-sub flex items-start gap-2 rounded-xl px-2.5 py-2 text-[11px] leading-relaxed text-white/55">
                <Music size={14} className="mt-0.5 shrink-0 text-cyan-200/80" />
                <span>{t('settings.visualBeatHint')}</span>
              </div>
            </div>
          ) : (
            <CalibrationFlow
              step={p.wizardStep}
              audioOffsetMs={p.audioOffsetMs}
              judgeOffsetMs={judgeOffsetMs}
              setAudioOffsetMs={p.setAudioOffsetMs}
              speedMultiplier={p.speedMultiplier}
              setSpeedMultiplier={p.setSpeedMultiplier}
              hits={p.wizardDts}
              onNext={p.onWizardNext}
              onFinish={p.onWizardFinish}
              onCancel={p.onWizardCancel}
              onResetHits={p.onWizardResetStep2}
              onClearSamples={p.onWizardClearDts}
              onApplyAudio={p.onWizardApplyAudio}
              onApplyJudge={p.onWizardApplyJudge}
              variant="settings"
            />
          )}
          {/* 1. Game & Timing */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('game')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Gamepad2 size={13} className="text-cyan-300" /> {t('settings.tab.game')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.game ? '−' : '+'}</span>
            </button>
            {sectionOpen.game && (
              <div className="px-3 pb-3 pt-1 space-y-3 border-t border-white/10">
                <AudioOffsetSection
                  audioOffsetMs={p.audioOffsetMs}
                  setAudioOffsetMs={p.setAudioOffsetMs}
                  t={t}
                  compact
                  sliderClass={sliderClass}
                  valueClass={valueClass}
                />

                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.judgeOffset')}</label>
                    <span className={valueClass}>
                      {judgeOffsetMs > 0 ? '+' : ''}
                      {judgeOffsetMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_JUDGE_OFFSET_MS}
                    max={MAX_JUDGE_OFFSET_MS}
                    step="5"
                    value={judgeOffsetMs}
                    onChange={(e) => setJudgeOffsetMs(Number(e.target.value))}
                    className={sliderClass}
                  />
                  <div className="flex justify-between text-[10px] text-white/40 font-mono">
                    <span>{MIN_JUDGE_OFFSET_MS}ms</span>
                    <span>+{MAX_JUDGE_OFFSET_MS}ms</span>
                  </div>
                </section>

                <SpeedRenderSection
                  speedMultiplier={p.speedMultiplier}
                  setSpeedMultiplier={p.setSpeedMultiplier}
                  noteRenderDistance={p.noteRenderDistance}
                  setNoteRenderDistance={p.setNoteRenderDistance}
                  noteSizeScale={p.noteSizeScale}
                  setNoteSizeScale={p.setNoteSizeScale}
                  projectionLeadMs={p.projectionLeadMs}
                  setProjectionLeadMs={p.setProjectionLeadMs}
                  t={t}
                  compact
                  sliderClass={sliderClass}
                  valueClass={valueClass}
                />
              </div>
            )}
          </div>

          {/* 2. Skin & Borders */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('skin')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Palette size={13} className="text-cyan-300" /> {t('settings.tab.skin')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.skin ? '−' : '+'}</span>
            </button>
            {sectionOpen.skin && (
              <div className="px-3 pb-3 pt-2 space-y-3 border-t border-white/10">
                <SkinManager enabledSkinIds={p.enabledSkinIds} onEnabledSkinIdsChange={p.setEnabledSkinIds} />
                <div className="pt-2 border-t border-white/10 space-y-2">
                  {/* 默认皮肤自定义常驻：它是最低优先级兜底层，不随启用列表是否为空而变化。 */}
                  <p className="text-[10px] leading-snug text-white/50">{t('skin.defaultLayerHint')}</p>
                  <DefaultSkinSection
                    defaultSkinInnerEnabled={p.defaultSkinInnerEnabled}
                    setDefaultSkinInnerEnabled={p.setDefaultSkinInnerEnabled}
                    defaultSkinOuterEnabled={p.defaultSkinOuterEnabled}
                    setDefaultSkinOuterEnabled={p.setDefaultSkinOuterEnabled}
                    defaultSkinOuterWidth={p.defaultSkinOuterWidth}
                    setDefaultSkinOuterWidth={p.setDefaultSkinOuterWidth}
                    defaultSkinOuterColor={p.defaultSkinOuterColor}
                    setDefaultSkinOuterColor={p.setDefaultSkinOuterColor}
                    defaultSkinOuterAlpha={p.defaultSkinOuterAlpha}
                    setDefaultSkinOuterAlpha={p.setDefaultSkinOuterAlpha}
                    defaultSkinJudgeWidth={p.defaultSkinJudgeWidth}
                    setDefaultSkinJudgeWidth={p.setDefaultSkinJudgeWidth}
                    renderToggle={(label, checked, onChange) => (
                      <CompactToggle label={label} checked={checked} onChange={onChange} />
                    )}
                    t={t}
                    compact
                    sliderClass={sliderClass}
                    valueClass={valueClass}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. Graphics */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('graphics')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Zap size={13} className="text-cyan-300" /> {t('settings.tab.graphics')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.graphics ? '−' : '+'}</span>
            </button>
            {sectionOpen.graphics && (
              <div className="px-3 pb-3 pt-2 space-y-2.5 border-t border-white/10">
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.preset')}</label>
                    <span className={valueClass}>{t(`settings.quality.${quality.qualityMode}`)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="5"
                    step="1"
                    value={qualityIdx[quality.qualityMode]}
                    onChange={(e) => applyPreset(qualityOrder[Number(e.target.value)])}
                    disabled={qualityLocked}
                    className={`${sliderClass} disabled:opacity-40`}
                  />
                  <div className="flex justify-between text-[10px] text-white/40 font-mono">
                    <span>{t('settings.quality.lite')}</span>
                    <span>{t('settings.quality.standard')}</span>
                    <span>{t('settings.quality.ultra')}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.maxFps')}</label>
                    <span className={valueClass}>
                      {quality.maxFps === 0 ? '∞' : `${quality.maxFps} fps`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="4"
                    step="1"
                    value={Math.max(0, MAX_FPS_OPTIONS.indexOf(quality.maxFps))}
                    onChange={(e) =>
                      qualityStore.set({ maxFps: MAX_FPS_OPTIONS[Number(e.target.value)] })
                    }
                    className={sliderClass}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.custom.renderScale')}</label>
                    <span className={valueClass}>{(quality.customRenderScale * 100).toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.25"
                    max="2"
                    step="0.05"
                    value={quality.customRenderScale}
                    onChange={(e) => editRenderScale(Number(e.target.value))}
                    className={sliderClass}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.custom.noteGlow')}</label>
                    <span className={valueClass}>{Math.round(quality.customNoteGlow * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={quality.customNoteGlow}
                    onChange={(e) => editNoteGlow(Number(e.target.value))}
                    disabled={customOptDisabled}
                    className={`${sliderClass} disabled:opacity-40`}
                  />
                  <p className="text-[10px] text-white/45 leading-relaxed">{t('settings.custom.noteGlowHint')}</p>
                </div>
                <CompactToggle
                  label={t('settings.custom.antialias')}
                  checked={quality.customAntialias}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customAntialias: v })}
                />
                <CompactToggle
                  label={t('settings.custom.dynamicBg')}
                  checked={quality.customDynamicBackground}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customDynamicBackground: v })}
                />
                <CompactToggle
                  label={t('settings.custom.dynamicLighting')}
                  checked={quality.customDynamicLighting}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customDynamicLighting: v })}
                />
                <CompactToggle
                  label={t('settings.custom.hitEffects')}
                  checked={quality.customHitEffects}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customHitEffects: v })}
                />
              </div>
            )}
          </div>

          {/* 4. Theme */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('theme')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Sparkles size={13} className="text-cyan-300" /> {t('settings.tab.theme')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.theme ? '−' : '+'}</span>
            </button>
            {sectionOpen.theme && (
              <div className="px-3 pb-3 pt-2 border-t border-white/10">
                <ThemePickerContent compact />
              </div>
            )}
          </div>

          {/* 5. Audio */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('sound')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Volume2 size={13} className="text-cyan-300" /> {t('settings.tab.sound')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.sound ? '−' : '+'}</span>
            </button>
            {sectionOpen.sound && (
              <div className="px-3 pb-3 pt-2 space-y-2.5 border-t border-white/10">
                <VolumeControlSection
                  musicVolume={p.musicVolume}
                  setMusicVolume={p.setMusicVolume}
                  effectVolume={p.effectVolume}
                  setEffectVolume={p.setEffectVolume}
                  t={t}
                  compact
                  sliderClass={sliderClass}
                  valueClass={valueClass}
                />

                <CompactToggle
                  label={t('settings.answerSound')}
                  checked={useAnswerSoundFlag}
                  onChange={setAnswerSoundEnabled}
                />
                {Math.abs(p.audioOffsetMs) > 100 && (
                  <p className="text-[10px] leading-snug text-amber-300/90">
                    {t('settings.wizard.highLatencyHint')}
                  </p>
                )}
                <CompactToggle
                  label={t('settings.compatMode')}
                  checked={p.compatMode}
                  onChange={p.setCompatMode}
                />
              </div>
            )}
          </div>
        </div>
      </CollapsibleGlassSidebar>
    </div>
  );
};
