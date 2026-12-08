import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n';
import { useJudgeOffsetMs } from '../stores/judgeOffsetStore';
import { TypewriterText } from './TypewriterText';
import { TUTORIAL_DEFINITION } from './tutorialDefinition';
import { CalibrationControls } from './CalibrationControls';
import type { CalibrationStep } from './types';

export type { CalibrationStep };

export interface CalibrationFlowProps {
  step: CalibrationStep;
  audioOffsetMs: number;
  judgeOffsetMs?: number;
  setAudioOffsetMs: (value: number) => void;
  speedMultiplier: number;
  setSpeedMultiplier: (value: number) => void;
  hits: number[];
  onNext: () => void;
  onFinish: () => void;
  onCancel: () => void;
  onResetHits: () => void;
  onClearSamples: () => void;
  onApplyAudio: (avgDt: number) => void;
  onApplyJudge: (avgDt: number) => void;
  onSkipStep?: () => void;
  variant?: 'tutorial' | 'settings';
  cancelLabel?: string;
}

export const CalibrationFlow: React.FC<CalibrationFlowProps> = ({
  step,
  audioOffsetMs,
  judgeOffsetMs: judgeOffsetMsProp,
  setAudioOffsetMs,
  speedMultiplier,
  setSpeedMultiplier,
  hits,
  onNext,
  onFinish,
  onCancel,
  onResetHits,
  onClearSamples,
  onApplyAudio,
  onApplyJudge,
  onSkipStep,
  variant = 'settings',
  cancelLabel,
}) => {
  const { t } = useI18n();
  const liveJudgeOffsetMs = useJudgeOffsetMs();
  const judgeOffsetMs = judgeOffsetMsProp ?? liveJudgeOffsetMs;
  const [titleDone, setTitleDone] = useState(variant === 'settings');
  const [descDone, setDescDone] = useState(variant === 'settings');
  const [docked, setDocked] = useState(variant === 'settings');
  const [controlsVisible, setControlsVisible] = useState(variant === 'settings');
  const [leaving, setLeaving] = useState(false);
  const [applied, setApplied] = useState(false);
  const fadeTimerRef = useRef<number | null>(null);

  const sampleCount = TUTORIAL_DEFINITION.calibration.sampleCount;
  const count = hits.length;
  const hasEnough = count >= sampleCount;
  const avgDt = count > 0 ? hits.reduce((a, b) => a + b, 0) / count : null;
  const lastDt = count > 0 ? hits[count - 1] : null;
  const isOk = hasEnough && avgDt !== null && Math.abs(avgDt) < 16.67;
  const advice =
    !hasEnough || avgDt === null
      ? t('tutorial.calibration.waitHits', { n: Math.max(0, sampleCount - count) })
      : isOk
        ? t(variant === 'tutorial' ? 'tutorial.calibration.adviceOkShort' : 'settings.wizard.adviceOk')
        : avgDt < 0
          ? t(variant === 'tutorial' ? 'tutorial.calibration.adviceEarlyShort' : 'settings.wizard.adviceEarly')
          : t(variant === 'tutorial' ? 'tutorial.calibration.adviceLateShort' : 'settings.wizard.adviceLate');

  const title =
    step === 'audio'
      ? t('tutorial.calibration.audioTitle')
      : step === 'speed'
        ? t('tutorial.calibration.speedTitle')
        : t('tutorial.calibration.hitTitle');
  const desc =
    step === 'audio'
      ? t('settings.wizard.step1Desc')
      : step === 'speed'
        ? t('tutorial.calibration.speedDesc')
        : t('tutorial.calibration.hitDescStatic');

  useEffect(() => {
    const settings = variant === 'settings';
    setTitleDone(settings);
    setDescDone(settings);
    setDocked(settings);
    setControlsVisible(settings);
    setLeaving(false);
    setApplied(false);
  }, [step, variant]);

  // A new sample run after applying should unlock a fresh suggestion.
  useEffect(() => {
    if (applied && count > 0) setApplied(false);
  }, [applied, count]);

  useEffect(() => {
    if (variant === 'settings' || !titleDone || !descDone) return;
    const timer = window.setTimeout(
      () => setDocked(true),
      TUTORIAL_DEFINITION.calibration.dockDelayMs,
    );
    return () => window.clearTimeout(timer);
  }, [variant, titleDone, descDone]);

  useEffect(() => {
    if (!docked) return;
    const timer = window.setTimeout(
      () => setControlsVisible(true),
      TUTORIAL_DEFINITION.calibration.dockMoveMs,
    );
    return () => window.clearTimeout(timer);
  }, [docked]);

  useEffect(() => () => {
    if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
  }, []);

  const fadeThen = (action: () => void) => {
    if (leaving) return;
    setLeaving(true);
    fadeTimerRef.current = window.setTimeout(() => {
      const settings = variant === 'settings';
      setTitleDone(settings);
      setDescDone(settings);
      setDocked(settings);
      setControlsVisible(settings);
      setApplied(false);
      action();
      setLeaving(false);
      fadeTimerRef.current = null;
    }, 320);
  };

  const apply = (kind: 'audio' | 'judge') => {
    if (!hasEnough || avgDt === null || applied) return;
    if (kind === 'audio') onApplyAudio(avgDt);
    else onApplyJudge(avgDt);
    onClearSamples();
    setApplied(true);
  };

  const controls = (
    <CalibrationControls
      step={step}
      variant={variant}
      visible={controlsVisible}
      audioOffsetMs={audioOffsetMs}
      judgeOffsetMs={judgeOffsetMs}
      speedMultiplier={speedMultiplier}
      count={count}
      sampleCount={sampleCount}
      lastDt={lastDt}
      avgDt={avgDt}
      forceFinishEnabled={variant === 'tutorial' && step === 'hit'}
      hasEnough={hasEnough}
      isOk={isOk}
      advice={advice}
      applied={applied}
      setAudioOffsetMs={setAudioOffsetMs}
      setSpeedMultiplier={setSpeedMultiplier}
      onApplyAudio={() => apply('audio')}
      onApplyJudge={() => apply('judge')}
      onNext={() => fadeThen(onNext)}
      onFinish={() => fadeThen(onSkipStep ?? onFinish)}
      onResetHits={onResetHits}
      onCancel={onCancel}
      cancelLabel={cancelLabel}
    />
  );

  const staticCopy = (
    <>
      <div className="tutorial-cal-title block text-base font-bold text-white/95">{title}</div>
      <p className="tutorial-cal-desc mt-2 block text-sm leading-relaxed text-white/65">{desc}</p>
    </>
  );

  if (variant === 'settings') {
    return (
      <div className="rounded-xl border border-white/12 bg-white/[0.04] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">{staticCopy}</div>
          <button
            type="button"
            onClick={onCancel}
            className="glass-btn grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/55 hover:text-white cursor-pointer"
            aria-label={cancelLabel ?? t('settings.wizard.cancel')}
          >
            <X size={14} />
          </button>
        </div>
        {controls}
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      <div
        key={step}
        data-docked={docked}
        className={`tutorial-cal-copy pointer-events-none ${leaving ? 'opacity-0 -translate-y-2' : 'opacity-100'}`}
      >
        {!docked ? (
          <div className="text-left">
            <TypewriterText
              key={`${step}-title`}
              text={title}
              speed={45}
              onDone={() => setTitleDone(true)}
              className="tutorial-cal-title block text-base font-bold text-white/95"
            />
            {titleDone && (
              <TypewriterText
                key={`${step}-desc`}
                text={desc}
                speed={55}
                startDelayMs={160}
                onDone={() => setDescDone(true)}
                className="tutorial-cal-desc mt-2 block text-sm leading-relaxed text-white/65"
              />
            )}
          </div>
        ) : (
          <div className="pointer-events-auto">{staticCopy}{controls}</div>
        )}
      </div>
    </div>
  );
};
