import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { isAnswerSoundEnabled, setAnswerSoundEnabled } from '../utils/answerSound';
import { getJudgeOffsetMs, setJudgeOffsetMs } from '../stores/judgeOffsetStore';
import { createVisualSettingsChart } from '../utils/visualSettingsChart';
import { markOnboardingCompleted, type OnboardingStep } from '../tutorial/onboarding';
import type { ChartData } from '../types/game';

type WizardStep = 'idle' | 'audio' | 'speed' | 'hit';
type GameState = 'menu' | 'playing' | 'paused' | 'editor';
type SetValue<T> = (value: T | ((prev: T) => T)) => void;
type SetChart = (chart: ChartData, opts?: { reset?: boolean; labelKey?: string }) => void;

interface WizardSaved {
  answerSound: boolean;
  effectVolume: number;
  autoDemo: boolean;
  audioOffsetMs: number;
  judgeOffsetMs: number;
}

interface CalibrationWizardOptions {
  audioOffsetMs: number;
  effectVolume: number;
  visualAutoDemo: boolean;
  setAudioOffsetMs: SetValue<number>;
  setEffectVolume: SetValue<number>;
  setVisualAutoDemo: Dispatch<SetStateAction<boolean>>;
  setCurrentChart: SetChart;
  setIsVisualSettingsMode: Dispatch<SetStateAction<boolean>>;
  setGameState: Dispatch<SetStateAction<GameState>>;
  setOnboardingStep: Dispatch<SetStateAction<OnboardingStep>>;
  setTutorialSceneReady: Dispatch<SetStateAction<boolean>>;
  setTutorialHandoffOpen: Dispatch<SetStateAction<boolean>>;
  isVisualSettingsModeRef: MutableRefObject<boolean>;
  onboardingStepRef: MutableRefObject<OnboardingStep>;
  onboardingShouldEnterTutorialRef: MutableRefObject<boolean>;
  tutorialHandoffPreparedRef: MutableRefObject<boolean>;
  clearPendingAudioStart: () => void;
}

export interface CalibrationWizard {
  wizardStep: WizardStep;
  wizardStepRef: MutableRefObject<WizardStep>;
  wizardDts: number[];
  wizardSavedRef: MutableRefObject<WizardSaved | null>;
  step2SavedRef: MutableRefObject<{ audioOffsetMs: number; judgeOffsetMs: number } | null>;
  resetWizard: (restoreSaved?: boolean) => void;
  handleStartWizard: () => void;
  handleWizardNext: () => void;
  handleWizardResetStep2: () => void;
  handleWizardFinish: () => void;
  handleWizardCancel: () => void;
  handleWizardApplyAudio: (avgDt: number) => void;
  handleWizardApplyJudge: (avgDt: number) => void;
  handleValidHitDelta: (dtMs: number) => void;
  handleWizardClearDts: () => void;
}

/** 可视化设置里的三步校准向导：音频偏移 → 流速 → 打击判定。 */
export function useCalibrationWizard(p: CalibrationWizardOptions): CalibrationWizard {
  const [wizardStep, setWizardStep] = useState<WizardStep>('idle');
  const wizardStepRef = useRef<WizardStep>('idle');
  wizardStepRef.current = wizardStep;
  const [wizardDts, setWizardDts] = useState<number[]>([]);
  const wizardSavedRef = useRef<WizardSaved | null>(null);
  const step2SavedRef = useRef<{ audioOffsetMs: number; judgeOffsetMs: number } | null>(null);

  const resetWizard = useCallback((restoreSaved = false) => {
    if (restoreSaved && wizardSavedRef.current) {
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      p.setEffectVolume(wizardSavedRef.current.effectVolume);
    }
    wizardSavedRef.current = null;
    step2SavedRef.current = null;
    setWizardStep('idle');
    setWizardDts([]);
  }, [p.setEffectVolume]);

  const handleStartWizard = useCallback(() => {
    wizardSavedRef.current = {
      answerSound: isAnswerSoundEnabled(),
      effectVolume: p.effectVolume,
      autoDemo: p.visualAutoDemo,
      audioOffsetMs: p.audioOffsetMs,
      judgeOffsetMs: getJudgeOffsetMs(),
    };
    setAnswerSoundEnabled(true);
    p.setEffectVolume(1.0);
    p.setVisualAutoDemo(true);
    setWizardDts([]);
    setWizardStep('audio');
  }, [p.audioOffsetMs, p.effectVolume, p.visualAutoDemo, p.setEffectVolume, p.setVisualAutoDemo]);

  const handleWizardNext = useCallback(() => {
    if (wizardStepRef.current === 'audio') {
      if (Math.abs(p.audioOffsetMs) <= 100 && wizardSavedRef.current) {
        setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      }
      setWizardDts([]);
      setWizardStep('speed');
      return;
    }
    if (wizardStepRef.current !== 'speed') return;
    step2SavedRef.current = {
      audioOffsetMs: p.audioOffsetMs,
      judgeOffsetMs: getJudgeOffsetMs(),
    };
    p.setVisualAutoDemo(false);
    setWizardDts([]);
    setWizardStep('hit');
    p.setCurrentChart(createVisualSettingsChart(300, 'tapOnly'), { reset: true, labelKey: 'editor.historyLoadChart' });
  }, [p.audioOffsetMs, p.setCurrentChart, p.setVisualAutoDemo]);

  const handleWizardResetStep2 = useCallback(() => {
    if (step2SavedRef.current) {
      p.setAudioOffsetMs(step2SavedRef.current.audioOffsetMs);
      setJudgeOffsetMs(step2SavedRef.current.judgeOffsetMs);
    }
    setWizardDts([]);
  }, [p.setAudioOffsetMs]);

  const handleWizardFinish = useCallback(() => {
    if (wizardSavedRef.current) {
      p.setEffectVolume(wizardSavedRef.current.effectVolume);
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      wizardSavedRef.current = null;
    }
    step2SavedRef.current = null;
    p.setCurrentChart(createVisualSettingsChart(300, 'mixed'), { reset: true, labelKey: 'editor.historyLoadChart' });
    p.setVisualAutoDemo(false);
    setWizardStep('idle');
    setWizardDts([]);
    if (p.onboardingStepRef.current === 'calibrating') {
      const goTutorial = p.onboardingShouldEnterTutorialRef.current;
      p.onboardingShouldEnterTutorialRef.current = false;
      p.clearPendingAudioStart();
      globalAudio.stop();
      p.setIsVisualSettingsMode(false);
      if (goTutorial) {
        p.tutorialHandoffPreparedRef.current = false;
        p.setTutorialSceneReady(false);
        p.setTutorialHandoffOpen(true);
      } else {
        p.setGameState('menu');
        markOnboardingCompleted();
        p.setOnboardingStep('idle');
      }
    }
  }, [p.clearPendingAudioStart, p.setCurrentChart, p.setEffectVolume, p.setGameState, p.setIsVisualSettingsMode, p.setOnboardingStep, p.setTutorialHandoffOpen, p.setTutorialSceneReady, p.setVisualAutoDemo]);

  const handleWizardCancel = useCallback(() => {
    if (wizardSavedRef.current) {
      setAnswerSoundEnabled(wizardSavedRef.current.answerSound);
      p.setEffectVolume(wizardSavedRef.current.effectVolume);
      p.setVisualAutoDemo(wizardSavedRef.current.autoDemo);
      p.setAudioOffsetMs(wizardSavedRef.current.audioOffsetMs);
      setJudgeOffsetMs(wizardSavedRef.current.judgeOffsetMs);
      wizardSavedRef.current = null;
    }
    step2SavedRef.current = null;
    if (wizardStepRef.current === 'hit' || wizardStepRef.current === 'speed') {
      p.setCurrentChart(createVisualSettingsChart(300, 'mixed'), { reset: true, labelKey: 'editor.historyLoadChart' });
    }
    setWizardStep('idle');
    setWizardDts([]);
  }, [p.setAudioOffsetMs, p.setCurrentChart, p.setEffectVolume, p.setVisualAutoDemo]);

  const handleWizardApplyAudio = useCallback((avgDt: number) => {
    const next = Math.max(-600, Math.min(400, Math.round(p.audioOffsetMs - avgDt)));
    p.setAudioOffsetMs(next);
    setWizardDts([]);
  }, [p.audioOffsetMs, p.setAudioOffsetMs]);

  const handleWizardApplyJudge = useCallback((_avgDt: number) => {
    setJudgeOffsetMs(getJudgeOffsetMs() + Math.round(_avgDt));
    setWizardDts([]);
  }, []);

  const handleValidHitDelta = useCallback((dtMs: number) => {
    if (!p.isVisualSettingsModeRef.current || wizardStepRef.current !== 'hit') return;
    setWizardDts((prev) => [...prev.slice(-3), dtMs]);
  }, [p.isVisualSettingsModeRef]);

  const handleWizardClearDts = useCallback(() => {
    setWizardDts([]);
  }, []);

  return {
    wizardStep,
    wizardStepRef,
    wizardDts,
    wizardSavedRef,
    step2SavedRef,
    resetWizard,
    handleStartWizard,
    handleWizardNext,
    handleWizardResetStep2,
    handleWizardFinish,
    handleWizardCancel,
    handleWizardApplyAudio,
    handleWizardApplyJudge,
    handleValidHitDelta,
    handleWizardClearDts,
  };
}
