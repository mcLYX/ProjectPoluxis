import React from 'react';
import { useI18n } from '../i18n';
import type { CalibrationStep } from './CalibrationFlow';
import { CalibrationFooter } from './CalibrationFooter';

interface CalibrationControlsProps {
  step: CalibrationStep;
  variant: 'tutorial' | 'settings';
  visible: boolean;
  audioOffsetMs: number;
  judgeOffsetMs: number;
  speedMultiplier: number;
  count: number;
  sampleCount: number;
  lastDt: number | null;
  avgDt: number | null;
  hasEnough: boolean;
  forceFinishEnabled?: boolean;
  isOk: boolean;
  advice: string;
  applied: boolean;
  setAudioOffsetMs: (value: number) => void;
  setSpeedMultiplier: (value: number) => void;
  onApplyAudio: (avgDt: number) => void;
  onApplyJudge: (avgDt: number) => void;
  onNext: () => void;
  onFinish: () => void;
  onResetHits: () => void;
  onCancel: () => void;
  cancelLabel?: string;
}

const SLIDER =
  'w-full h-1.5 rounded-full appearance-none cursor-pointer bg-white/15 accent-cyan-300';

const fmtOffset = (value: number) => `${value > 0 ? '+' : ''}${value}ms`;
const fmtDt = (value: number | null) =>
  value === null ? '--' : `${value > 0 ? '+' : ''}${value.toFixed(1)}ms`;

export const CalibrationControls: React.FC<CalibrationControlsProps> = ({
  step,
  variant,
  visible,
  audioOffsetMs,
  judgeOffsetMs,
  speedMultiplier,
  count,
  sampleCount,
  lastDt,
  avgDt,
  hasEnough,
  forceFinishEnabled = false,
  isOk,
  advice,
  applied,
  setAudioOffsetMs,
  setSpeedMultiplier,
  onApplyAudio,
  onApplyJudge,
  onNext,
  onFinish,
  onResetHits,
  onCancel,
  cancelLabel,
}) => {
  const { t } = useI18n();
  const compact = variant === 'tutorial';
  const pairGrid = 'grid-cols-2';
  const offsetGrid = compact ? 'grid-cols-1' : 'grid-cols-2';
  const actionGrid = compact ? 'grid-cols-1' : 'grid-cols-2';
  const denseSpace = compact ? 'space-y-1' : 'space-y-2';

  return (
    <div className={`tutorial-cal-controls mt-2 ${visible ? 'opacity-100 translate-y-0' : 'pointer-events-none opacity-0 translate-y-2'}`}>
      {step === 'audio' && (
        <div className={denseSpace}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white/80">{t('settings.audioOffset')}</span>
            <span className="font-mono text-cyan-200">{fmtOffset(audioOffsetMs)}</span>
          </div>
          <input
            type="range"
            min="-600"
            max="400"
            step="5"
            value={audioOffsetMs}
            onChange={(e) => setAudioOffsetMs(Number(e.target.value))}
            className={SLIDER}
            aria-label={t('settings.audioOffset')}
          />
          <div className="flex justify-between font-mono text-[10px] text-white/35">
            <span>-600ms</span>
            <span>+400ms</span>
          </div>
        </div>
      )}

      {step === 'speed' && (
        <div className={denseSpace}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white/80">{t('settings.noteSpeed')}</span>
            <span className="font-mono text-cyan-200">{speedMultiplier.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min="0.5"
            max="4"
            step="0.1"
            value={speedMultiplier}
            onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
            className={SLIDER}
            aria-label={t('settings.noteSpeed')}
          />
          <div className="flex gap-2">
            {[1.0, 1.8, 2.5].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setSpeedMultiplier(value)}
                className={`glass-btn flex-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  Math.abs(speedMultiplier - value) < 0.01 ? 'border-cyan-300/60 text-cyan-100' : 'text-white/65'
                }`}
              >
                {value.toFixed(1)}x
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 'hit' && (
        <div className={denseSpace}>
          <div className={`grid ${pairGrid} gap-2`}>
            <div>
              <div className="text-[10px] text-white/40">{t('settings.wizard.lastHit')}</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white/90">{fmtDt(lastDt)}</div>
            </div>
            <div>
              <div className="text-[10px] text-white/40">
                {t('settings.wizard.avg4').replace('{n}', String(Math.max(1, count)))}
              </div>
              <div className={`mt-0.5 font-mono text-sm font-bold ${hasEnough ? (isOk ? 'text-emerald-300' : 'text-amber-300') : 'text-white/70'}`}>
                {fmtDt(avgDt)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-white/50">
            <span>{t('tutorial.calibration.sampleCount')}</span>
            <span className="font-mono text-white/80">{count} / {sampleCount}</span>
          </div>
          <div className={`grid ${offsetGrid} gap-2 text-[10px] text-white/50`}>
            <div>
              {t('tutorial.calibration.currentAudio')} <span className="font-mono text-white/80">{fmtOffset(audioOffsetMs)}</span>
            </div>
            <div>
              {t('tutorial.calibration.currentJudge')} <span className="font-mono text-white/80">{fmtOffset(judgeOffsetMs)}</span>
            </div>
          </div>

          <div className={`text-[11px] leading-snug ${hasEnough ? (isOk ? 'text-emerald-200' : 'text-amber-200') : 'text-white/50'}`}>
            {applied ? t('tutorial.calibration.reApplied') : advice}
          </div>

          {hasEnough && avgDt !== null && !applied && (
            <div className={`grid ${actionGrid} gap-2`}>
              <button type="button" onClick={() => onApplyAudio(avgDt)} className="glass-btn rounded-lg py-2 text-[11px] font-bold text-white/80 cursor-pointer">
                {t('settings.wizard.applyAudio')}
              </button>
              <button type="button" onClick={() => onApplyJudge(avgDt)} className="glass-btn rounded-lg py-2 text-[11px] font-bold text-white/80 cursor-pointer">
                {t('settings.wizard.applyJudge')}
              </button>
            </div>
          )}
        </div>
      )}

      <CalibrationFooter
        step={step}
        variant={variant}
        canFinish={forceFinishEnabled || hasEnough || applied}
        completeEnabled={hasEnough || applied}
        onNext={onNext}
        onFinish={onFinish}
        onResetHits={onResetHits}
        onCancel={onCancel}
        cancelLabel={cancelLabel}
      />
    </div>
  );
};
