import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Gamepad2,
  Music,
  Palette,
  RotateCcw,
  Sliders,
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
} from '../qualityStore';
import { setAnswerSoundEnabled, useAnswerSound } from '../utils/answerSound';
import {
  MAX_JUDGE_OFFSET_MS,
  MIN_JUDGE_OFFSET_MS,
  setJudgeOffsetMs,
  useJudgeOffsetMs,
} from '../utils/judgeOffset';
import SkinManager from './SkinManager';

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
  selectedSkinId: string | null;
  setSelectedSkinId: (v: string | null) => void;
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
  wizardStep: 'idle' | 'step1' | 'step2';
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

type SectionKey = 'game' | 'skin' | 'graphics' | 'sound';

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

  // 手动或自动调整音频/判定偏移后清空旧采样，避免混合不同偏移下的误差数据。
  useEffect(() => {
    if (p.wizardStep === 'step2') {
      p.onWizardClearDts();
    }
  }, [p.wizardStep, p.audioOffsetMs, judgeOffsetMs, p.onWizardClearDts]);

  const [isSidebarExpanded, setIsSidebarExpanded] = useState(true);
  const [sectionOpen, setSectionOpen] = useState<Record<SectionKey, boolean>>({
    game: true,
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
      customBloom: preset.customBloom,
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

  return (
    <div className="absolute inset-0 pointer-events-none z-20 font-rajdhani select-none">
      <div
        className={`absolute top-0 bottom-0 left-0 transition-all duration-300 pointer-events-auto flex flex-col bg-white/[0.05] editor-sidebar-glass border-r border-white/12 text-white shadow-2xl z-30 overflow-hidden ${
          isSidebarExpanded ? 'w-72 sm:w-80' : 'w-12'
        }`}
        style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)' }}
      >
        {/* Top bar */}
        <div className="relative flex items-center h-12 p-3 border-b border-white/10 bg-white/[0.03] shrink-0">
          {isSidebarExpanded && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-2 whitespace-nowrap">
              <div className="w-6 h-6 rounded bg-cyan-500/20 text-cyan-300 flex items-center justify-center border border-cyan-400/40">
                <Sliders size={13} />
              </div>
              <span className="font-bold font-orbitron text-sm tracking-wider text-white/90">
                {t('settings.visualTitle')}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsSidebarExpanded((v) => !v)}
            className={`p-1 rounded-lg hover:bg-white/10 text-cyan-300 transition cursor-pointer ${
              isSidebarExpanded ? 'ml-auto' : 'mx-auto'
            }`}
            title={isSidebarExpanded ? t('editor.collapseSidebar') : t('editor.expandSidebar')}
          >
            {isSidebarExpanded ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
          </button>
        </div>

        {/* Collapsed vertical icon strip */}
        {!isSidebarExpanded && (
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
        )}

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
            <>
              <button
                type="button"
                onClick={p.onStartWizard}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-xs font-bold transition cursor-pointer"
              >
                <Crosshair size={14} />
                <span>{t('settings.wizard.open')}</span>
              </button>
              <div className="flex items-start gap-2 rounded-xl border border-cyan-400/20 bg-cyan-500/[0.07] px-2.5 py-2 text-[11px] leading-relaxed text-cyan-100/85">
                <Music size={14} className="mt-0.5 shrink-0 text-cyan-300" />
                <span>{t('settings.visualBeatHint')}</span>
              </div>
            </>
          ) : p.wizardStep === 'step1' ? (
            <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-3 space-y-3">
              <div className="text-xs font-bold text-cyan-200">{t('settings.wizard.step1Title')}</div>
              <p className="text-[11px] leading-relaxed text-white/75">{t('settings.wizard.step1Desc')}</p>
              <section className="space-y-1">
                <div className="flex justify-between">
                  <label className="font-bold text-cyan-300">{t('settings.audioOffset')}</label>
                  <span className={valueClass}>
                    {p.audioOffsetMs > 0 ? '+' : ''}
                    {p.audioOffsetMs}ms
                  </span>
                </div>
                <input
                  type="range"
                  min="-600"
                  max="400"
                  step="5"
                  value={p.audioOffsetMs}
                  onChange={(e) => p.setAudioOffsetMs(Number(e.target.value))}
                  className={sliderClass}
                />
                <div className="flex justify-between text-[10px] text-white/40 font-mono">
                  <span>-600ms</span>
                  <span>+400ms</span>
                </div>
              </section>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={p.onWizardCancel}
                  className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/75 hover:text-white hover:bg-white/10 text-xs font-bold transition cursor-pointer"
                >
                  {t('settings.wizard.cancel')}
                </button>
                <button
                  type="button"
                  onClick={p.onWizardNext}
                  className="flex-1 py-1.5 px-3 rounded-lg border border-cyan-400/50 bg-cyan-500/25 text-cyan-100 hover:bg-cyan-500/35 text-xs font-bold transition cursor-pointer"
                >
                  {t('settings.wizard.next')}
                </button>
              </div>
            </div>
          ) : (() => {
            const count = p.wizardDts.length;
            const hasEnoughSamples = count >= 4;
            const lastDt = count > 0 ? p.wizardDts[count - 1] : null;
            const avgDt = count > 0 ? p.wizardDts.reduce((a, b) => a + b, 0) / count : null;
            const fmtDt = (v: number | null) =>
              v === null ? '--' : `${v > 0 ? '+' : ''}${v.toFixed(1)}ms`;
            const isOk = hasEnoughSamples && avgDt !== null && Math.abs(avgDt) < 16.67;
            const adviceText =
              !hasEnoughSamples || avgDt === null
                ? t('settings.wizard.adviceIdle')
                : isOk
                  ? t('settings.wizard.adviceOk')
                  : avgDt < 0
                    ? t('settings.wizard.adviceEarly')
                    : t('settings.wizard.adviceLate');
            return (
              <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-3 space-y-2.5">
                <div className="text-xs font-bold text-cyan-200">{t('settings.wizard.step2Title')}</div>
                <p className="text-[11px] leading-relaxed text-white/75">{t('settings.wizard.step2Desc')}</p>

                {/* 采样误差统计 + 建议（仅集齐 4 次有效判定后给出建议） */}
                <div className="rounded-lg border border-white/10 bg-black/25 p-2.5 space-y-1.5">
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                    <div>
                      <div className="text-white/50 text-[10px]">{t('settings.wizard.lastHit')}</div>
                      <div className="text-white font-bold">{fmtDt(lastDt)}</div>
                    </div>
                    <div>
                      <div className="text-white/50 text-[10px]">
                        {t('settings.wizard.avg4').replace('{n}', String(Math.max(1, count)))}
                      </div>
                      <div
                        className={`font-bold ${
                          !hasEnoughSamples ? 'text-white/70' : isOk ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {fmtDt(avgDt)}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`text-[11px] leading-snug ${
                      !hasEnoughSamples ? 'text-white/55' : isOk ? 'text-emerald-300' : 'text-amber-200'
                    }`}
                  >
                    {adviceText}
                  </div>
                  {hasEnoughSamples && avgDt !== null && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => p.onWizardApplyAudio(avgDt)}
                        className="py-1 px-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-bold transition cursor-pointer"
                      >
                        {t('settings.wizard.applyAudio')}
                      </button>
                      <button
                        type="button"
                        onClick={() => p.onWizardApplyJudge(avgDt)}
                        className="py-1 px-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-[10px] font-bold transition cursor-pointer"
                      >
                        {t('settings.wizard.applyJudge')}
                      </button>
                    </div>
                  )}
                </div>

                {/* 实时调节项：音符速度 / 音频偏移 / 判定偏移 / 正解音 */}
                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.noteSpeed')}</label>
                    <span className={valueClass}>{p.speedMultiplier.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="4"
                    step="0.1"
                    value={p.speedMultiplier}
                    onChange={(e) => p.setSpeedMultiplier(Number(e.target.value))}
                    className={sliderClass}
                  />
                </section>
                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.audioOffset')}</label>
                    <span className={valueClass}>
                      {p.audioOffsetMs > 0 ? '+' : ''}
                      {p.audioOffsetMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-600"
                    max="400"
                    step="5"
                    value={p.audioOffsetMs}
                    onChange={(e) => p.setAudioOffsetMs(Number(e.target.value))}
                    className={sliderClass}
                  />
                </section>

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
                </section>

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

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={p.onWizardResetStep2}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/80 hover:text-white hover:bg-white/10 text-xs font-bold transition cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>{t('settings.wizard.reset')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={p.onWizardCancel}
                    className="px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/70 hover:text-white hover:bg-white/10 text-xs font-bold transition cursor-pointer"
                  >
                    {t('settings.wizard.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={p.onWizardFinish}
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-emerald-400/50 bg-emerald-500/25 text-emerald-100 hover:bg-emerald-500/35 text-xs font-bold transition cursor-pointer"
                  >
                    <Check size={13} />
                    <span>{t('settings.wizard.finish')}</span>
                  </button>
                </div>
              </div>
            );
          })()}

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
                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.audioOffset')}</label>
                    <span className={valueClass}>
                      {p.audioOffsetMs > 0 ? '+' : ''}
                      {p.audioOffsetMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-600"
                    max="400"
                    step="5"
                    value={p.audioOffsetMs}
                    onChange={(e) => p.setAudioOffsetMs(Number(e.target.value))}
                    className={sliderClass}
                  />
                  <div className="flex justify-between text-[10px] text-white/40 font-mono">
                    <span>-600ms</span>
                    <span>+400ms</span>
                  </div>
                </section>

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

                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.noteSpeed')}</label>
                    <span className={valueClass}>{p.speedMultiplier.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="4"
                    step="0.1"
                    value={p.speedMultiplier}
                    onChange={(e) => p.setSpeedMultiplier(Number(e.target.value))}
                    className={sliderClass}
                  />
                  <div className="flex justify-between text-[10px] text-white/40 font-mono">
                    <span>0.5x</span>
                    <span>4.0x</span>
                  </div>
                </section>

                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.renderDist')}</label>
                    <span className={valueClass}>{p.noteRenderDistance}</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="120"
                    step="5"
                    value={p.noteRenderDistance}
                    onChange={(e) => p.setNoteRenderDistance(Number(e.target.value))}
                    className={sliderClass}
                  />
                </section>

                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.noteSize')}</label>
                    <span className={valueClass}>{(p.noteSizeScale * 100).toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.6"
                    max="1.0"
                    step="0.05"
                    value={p.noteSizeScale}
                    onChange={(e) => p.setNoteSizeScale(Number(e.target.value))}
                    className={sliderClass}
                  />
                </section>

                <section className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.projLead')}</label>
                    <span className={valueClass}>{p.projectionLeadMs}ms</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2000"
                    step="20"
                    value={p.projectionLeadMs}
                    onChange={(e) => p.setProjectionLeadMs(Number(e.target.value))}
                    className={sliderClass}
                  />
                </section>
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
                <SkinManager selectedSkinId={p.selectedSkinId} onSelect={p.setSelectedSkinId} />
                {!p.selectedSkinId && (
                  <div className="space-y-2.5 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-cyan-300">{t('settings.defaultSkin.title')}</span>
                      <button
                        type="button"
                        onClick={() => {
                          p.setDefaultSkinInnerEnabled(true);
                          p.setDefaultSkinOuterEnabled(false);
                          p.setDefaultSkinOuterWidth(0.05);
                          p.setDefaultSkinOuterColor('#22d3ee');
                          p.setDefaultSkinOuterAlpha(1);
                          p.setDefaultSkinJudgeWidth(0.01);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/5 text-white/65 border border-white/10 hover:bg-white/10 cursor-pointer"
                      >
                        {t('settings.defaultSkin.reset')}
                      </button>
                    </div>

                    <CompactToggle
                      label={t('settings.defaultSkin.innerEnabled')}
                      checked={p.defaultSkinInnerEnabled}
                      onChange={p.setDefaultSkinInnerEnabled}
                    />
                    <CompactToggle
                      label={t('settings.defaultSkin.outerEnabled')}
                      checked={p.defaultSkinOuterEnabled}
                      onChange={p.setDefaultSkinOuterEnabled}
                    />

                    <div
                      className={`space-y-2 transition-opacity ${
                        p.defaultSkinOuterEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <label className="text-white/80">{t('settings.defaultSkin.outerWidth')}</label>
                          <span className={valueClass}>{(p.defaultSkinOuterWidth * 100).toFixed(1)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0.01"
                          max="0.20"
                          step="0.005"
                          value={p.defaultSkinOuterWidth}
                          onChange={(e) => p.setDefaultSkinOuterWidth(Number(e.target.value))}
                          disabled={!p.defaultSkinOuterEnabled}
                          className={sliderClass}
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <label className="text-white/80">{t('settings.defaultSkin.outerColor')}</label>
                        <input
                          type="color"
                          value={p.defaultSkinOuterColor}
                          onChange={(e) => p.setDefaultSkinOuterColor(e.target.value)}
                          disabled={!p.defaultSkinOuterEnabled}
                          className="h-7 w-12 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <label className="text-white/80">{t('settings.defaultSkin.outerAlpha')}</label>
                          <span className={valueClass}>{(p.defaultSkinOuterAlpha * 100).toFixed(0)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={p.defaultSkinOuterAlpha}
                          onChange={(e) => p.setDefaultSkinOuterAlpha(Number(e.target.value))}
                          disabled={!p.defaultSkinOuterEnabled}
                          className={sliderClass}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <label className="text-white/80">{t('settings.defaultSkin.judgeWidth')}</label>
                        <span className={valueClass}>{(p.defaultSkinJudgeWidth * 100).toFixed(1)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.005"
                        max="0.20"
                        step="0.005"
                        value={p.defaultSkinJudgeWidth}
                        onChange={(e) => p.setDefaultSkinJudgeWidth(Number(e.target.value))}
                        className={sliderClass}
                      />
                    </div>
                  </div>
                )}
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

                <CompactToggle
                  label={t('settings.custom.antialias')}
                  checked={quality.customAntialias}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customAntialias: v })}
                />
                <CompactToggle
                  label={t('settings.custom.bloom')}
                  checked={quality.customBloom}
                  disabled={customOptDisabled}
                  onChange={(v) => editCustom({ customBloom: v })}
                />
                <CompactToggle
                  label={t('settings.custom.dynamicBackground')}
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

          {/* 4. Audio */}
          <div className={sectionClass}>
            <button type="button" onClick={() => toggleSection('sound')} className={sectionHeaderClass}>
              <span className="flex items-center gap-1.5">
                <Volume2 size={13} className="text-cyan-300" /> {t('settings.tab.sound')}
              </span>
              <span className="text-cyan-300/80">{sectionOpen.sound ? '−' : '+'}</span>
            </button>
            {sectionOpen.sound && (
              <div className="px-3 pb-3 pt-2 space-y-2.5 border-t border-white/10">
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.musicVol')}</label>
                    <span className={valueClass}>{Math.round(p.musicVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={p.musicVolume}
                    onChange={(e) => p.setMusicVolume(Number(e.target.value))}
                    className={sliderClass}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="font-bold text-cyan-300">{t('settings.sfxVol')}</label>
                    <span className={valueClass}>{Math.round(p.effectVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={p.effectVolume}
                    onChange={(e) => p.setEffectVolume(Number(e.target.value))}
                    className={sliderClass}
                  />
                </div>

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
      </div>
    </div>
  );
};
