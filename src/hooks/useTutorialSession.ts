import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { playheadStore } from '../stores/playheadStore';
import { isOnboardingDone, markOnboardingCompleted, resetOnboardingStatus, type OnboardingStep } from '../tutorial/onboarding';
import { TUTORIAL_DEFINITION } from '../tutorial/tutorialDefinition';
import { createTutorialChart, TUTORIAL_SECTIONS } from '../tutorial/tutorialChart';
import type { TutorialCheckpoint, TutorialJudgementStats } from '../tutorial/types';
import type { ChartData, GameStats, JudgementFeedback } from '../types/game';

type GameState = 'menu' | 'playing' | 'paused' | 'editor';
type StartGame = (chart: ChartData, useCustomAudio?: boolean) => void;

interface TutorialSessionOptions {
  startGameRef: MutableRefObject<StartGame>;
  songEndRef: MutableRefObject<() => void>;
  judgeStableRef: MutableRefObject<(fb: JudgementFeedback) => void>;
  togglePauseRef: MutableRefObject<() => void>;
  pauseRef: MutableRefObject<() => void>;
  finishWaitingSongRef: MutableRefObject<() => void>;
  statsRef: MutableRefObject<GameStats>;
  currentChartRef: MutableRefObject<ChartData>;
  gameStateRef: MutableRefObject<GameState>;
  pendingAudioStartRef: MutableRefObject<{ startSec: number; leadIn: number } | null>;
  audioStartFallbackRef: MutableRefObject<number | null>;
  maybeStartAudio: () => void;
  startPendingAudio: () => void;
  setCalibrationReady: Dispatch<SetStateAction<boolean>>;
  clearResult: () => void;
  setShowSettings: Dispatch<SetStateAction<boolean>>;
  setGameState: Dispatch<SetStateAction<GameState>>;
}

export interface TutorialRunBootstrap {
  startBeat: number;
  score: number;
  stats: GameStats;
}

export interface TutorialSession {
  onboardingStep: OnboardingStep;
  setOnboardingStep: Dispatch<SetStateAction<OnboardingStep>>;
  onboardingStepRef: MutableRefObject<OnboardingStep>;
  onboardingShouldEnterTutorialRef: MutableRefObject<boolean>;
  tutorialHandoffOpen: boolean;
  setTutorialHandoffOpen: Dispatch<SetStateAction<boolean>>;
  tutorialHandoffOpenRef: MutableRefObject<boolean>;
  tutorialSceneReady: boolean;
  setTutorialSceneReady: Dispatch<SetStateAction<boolean>>;
  tutorialHandoffPreparedRef: MutableRefObject<boolean>;
  tutorialModsDisabled: boolean;
  tutorialSectionIndex: number;
  tutorialHits: TutorialJudgementStats;
  tutorialScore: number;
  setTutorialScore: Dispatch<SetStateAction<number>>;
  tutorialRetryOpen: boolean;
  tutorialOutroOpen: boolean;
  setTutorialOutroOpen: Dispatch<SetStateAction<boolean>>;
  tutorialSongEndHoldRef: MutableRefObject<boolean>;
  tutorialOutroStartedRef: MutableRefObject<boolean>;
  syncTutorialScore: (score: number) => void;
  prepareTutorialRun: () => TutorialRunBootstrap | null;
  isTutorialRun: () => boolean;
  notifyFirstFrame: () => void;
  resetTutorialProgress: () => void;
  beginTutorialGameplay: () => void;
  handleTutorialHandoffPrepare: () => void;
  handleTutorialHandoffComplete: () => void;
  handleOnboardingStartFullGuide: () => void;
  handleOnboardingIntroComplete: () => void;
  handleOnboardingSkip: () => void;
  handleReplayOnboardingFromSettings: () => void;
  handleSongEndWithTutorial: () => void;
  handleTutorialOutroDone: () => void;
  handleJudgementWithTutorial: (fb: JudgementFeedback) => void;
  handleTutorialRetry: () => void;
  handleTutorialContinue: () => void;
}

/** 新手引导全流程：欢迎、校准交接、教程章节推进、重试与结束语。 */
export function useTutorialSession(p: TutorialSessionOptions): TutorialSession {
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(() =>
    isOnboardingDone() ? 'idle' : 'welcome',
  );
  const onboardingStepRef = useRef<OnboardingStep>(onboardingStep);
  onboardingStepRef.current = onboardingStep;
  const onboardingShouldEnterTutorialRef = useRef(false);

  const [tutorialHandoffOpen, setTutorialHandoffOpen] = useState(false);
  const tutorialHandoffOpenRef = useRef(false);
  tutorialHandoffOpenRef.current = tutorialHandoffOpen;
  const [tutorialSceneReady, setTutorialSceneReady] = useState(false);
  const tutorialHandoffPreparedRef = useRef(false);

  const [tutorialSectionIndex, setTutorialSectionIndex] = useState(0);
  const tutorialSectionIndexRef = useRef(0);
  const [tutorialHits, setTutorialHits] = useState<TutorialJudgementStats>({ tap: 0, touch: 0, slide: 0 });
  const tutorialHitsRef = useRef<TutorialJudgementStats>({ tap: 0, touch: 0, slide: 0 });
  const [tutorialScore, setTutorialScore] = useState(0);
  const [tutorialRetryOpen, setTutorialRetryOpen] = useState(false);
  const tutorialRetryOpenRef = useRef(false);
  const tutorialCheckpointRef = useRef<TutorialCheckpoint | null>(null);
  const tutorialContinuedSectionsRef = useRef<Set<string>>(new Set());
  const tutorialRestartRef = useRef<{ startBeat: number; stats: GameStats } | null>(null);
  const tutorialSongEndHoldRef = useRef(false);
  const tutorialOutroStartedRef = useRef(false);
  const [tutorialOutroOpen, setTutorialOutroOpen] = useState(false);

  const tutorialModsDisabled = onboardingStep === 'tutorial' || tutorialHandoffPreparedRef.current;

  const syncTutorialScore = useCallback((score: number) => {
    if (onboardingStepRef.current === 'tutorial') setTutorialScore(score);
  }, []);

  const prepareTutorialRun = useCallback((): TutorialRunBootstrap | null => {
    tutorialSongEndHoldRef.current = false;
    tutorialOutroStartedRef.current = false;
    setTutorialOutroOpen(false);
    const restart = tutorialRestartRef.current;
    tutorialRestartRef.current = null;
    return restart ? { startBeat: restart.startBeat, score: restart.stats.score, stats: restart.stats } : null;
  }, []);

  const isTutorialRun = useCallback(() =>
    tutorialHandoffPreparedRef.current || onboardingStepRef.current === 'tutorial',
  [],);

  const notifyFirstFrame = useCallback(() => {
    if (tutorialHandoffOpenRef.current && tutorialHandoffPreparedRef.current) {
      setTutorialSceneReady(true);
    }
  }, []);

  const resetTutorialProgress = useCallback(() => {
    tutorialSectionIndexRef.current = 0;
    setTutorialSectionIndex(0);
    const zeroHits: TutorialJudgementStats = { tap: 0, touch: 0, slide: 0 };
    tutorialHitsRef.current = zeroHits;
    setTutorialHits(zeroHits);
    setTutorialScore(0);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    tutorialCheckpointRef.current = null;
    tutorialContinuedSectionsRef.current.clear();
    tutorialRestartRef.current = null;
    tutorialSongEndHoldRef.current = false;
    tutorialOutroStartedRef.current = false;
    setTutorialOutroOpen(false);
  }, []);

  const beginTutorialGameplay = useCallback(() => {
    resetTutorialProgress();
    p.clearResult();
    setOnboardingStep('tutorial');
    p.startGameRef.current(createTutorialChart(), false);
  }, [p.clearResult, p.startGameRef, resetTutorialProgress]);

  const handleTutorialHandoffPrepare = useCallback(() => {
    tutorialHandoffPreparedRef.current = true;
    beginTutorialGameplay();
  }, [beginTutorialGameplay]);

  const handleTutorialHandoffComplete = useCallback(() => {
    tutorialHandoffPreparedRef.current = false;
    setTutorialSceneReady(false);
    setTutorialHandoffOpen(false);
  }, []);

  const handleOnboardingStartFullGuide = useCallback(() => {
    onboardingShouldEnterTutorialRef.current = true;
    p.setCalibrationReady(false);
    setTutorialHandoffOpen(false);
    setTutorialSceneReady(false);
    setOnboardingStep('intro');
  }, [p.setCalibrationReady]);

  const handleOnboardingIntroComplete = useCallback(() => {
    setOnboardingStep('calibrating');
    p.pendingAudioStartRef.current = { startSec: 0, leadIn: 0 };
    p.audioStartFallbackRef.current = window.setTimeout(p.startPendingAudio, 5000);
    p.maybeStartAudio();
  }, [p.audioStartFallbackRef, p.maybeStartAudio, p.pendingAudioStartRef, p.startPendingAudio]);

  const handleOnboardingSkip = useCallback(() => {
    markOnboardingCompleted();
    onboardingShouldEnterTutorialRef.current = false;
    setOnboardingStep('idle');
  }, []);

  const handleReplayOnboardingFromSettings = useCallback(() => {
    resetOnboardingStatus();
    onboardingShouldEnterTutorialRef.current = false;
    p.setShowSettings(false);
    p.setGameState('menu');
    setOnboardingStep('welcome');
  }, [p.setGameState, p.setShowSettings]);

  const handleSongEndWithTutorial = useCallback(() => {
    if (onboardingStepRef.current === 'tutorial' && !tutorialOutroStartedRef.current) {
      tutorialOutroStartedRef.current = true;
      tutorialSongEndHoldRef.current = true;
      setTutorialOutroOpen(true);
    }
    p.songEndRef.current();
  }, [p.songEndRef]);

  const handleTutorialOutroDone = useCallback(() => {
    tutorialSongEndHoldRef.current = false;
    setTutorialOutroOpen(false);
    markOnboardingCompleted();
    setOnboardingStep('idle');
    p.finishWaitingSongRef.current();
  }, [p.finishWaitingSongRef]);

  const handleJudgementWithTutorial = useCallback((fb: JudgementFeedback) => {
    if (onboardingStepRef.current === 'tutorial' && !fb.noScore && fb.type !== 'Miss') {
      const key = fb.noteType;
      if (key === 'tap' || key === 'touch' || key === 'slide') {
        setTutorialHits((prev) => {
          const next = { ...prev, [key]: prev[key] + 1 };
          tutorialHitsRef.current = next;
          return next;
        });
      }
    }
    p.judgeStableRef.current(fb);
  }, [p.judgeStableRef]);

  useEffect(() => {
    if (onboardingStep !== 'tutorial') return;

    const update = () => {
      if (p.gameStateRef.current !== 'playing' || tutorialRetryOpenRef.current) return;
      if (p.currentChartRef.current.metadata.title !== TUTORIAL_DEFINITION.song.title) return;
      const beat = playheadStore.getSnapshot().beat;
      let index = TUTORIAL_SECTIONS.findIndex(
        (section) => beat >= section.startBeat && beat < section.endBeat,
      );
      if (index < 0) index = TUTORIAL_SECTIONS.length - 1;

      if (index !== tutorialSectionIndexRef.current) {
        const next = TUTORIAL_SECTIONS[index];
        tutorialSectionIndexRef.current = index;
        setTutorialSectionIndex(index);
        if (next.checkpoint) {
          const checkpointHits = { ...tutorialHitsRef.current };
          if (next.task?.kind === 'hit') checkpointHits[next.task.noteType] = 0;
          tutorialCheckpointRef.current = {
            sectionId: next.id,
            stats: { ...p.statsRef.current },
            hits: checkpointHits,
          };
          if (next.task?.kind === 'hit') {
            tutorialHitsRef.current = checkpointHits;
            setTutorialHits(checkpointHits);
          }
        }
      }

      const section = TUTORIAL_SECTIONS[tutorialSectionIndexRef.current];
      if (
        section.task?.kind === 'hit'
        && beat >= section.endBeat - 0.2
        && beat < section.endBeat + 0.8
        && !tutorialContinuedSectionsRef.current.has(section.id)
      ) {
        const hits = tutorialHitsRef.current[section.task.noteType];
        if (hits < section.task.target) {
          tutorialRetryOpenRef.current = true;
          setTutorialRetryOpen(true);
          p.pauseRef.current();
        }
      }
    };

    const unsubscribe = playheadStore.subscribe(update);
    update();
    return unsubscribe;
  }, [onboardingStep, p.currentChartRef, p.gameStateRef, p.pauseRef, p.statsRef]);

  const handleTutorialRetry = useCallback(() => {
    const checkpoint = tutorialCheckpointRef.current;
    if (!checkpoint) return;
    const index = TUTORIAL_SECTIONS.findIndex((section) => section.id === checkpoint.sectionId);
    if (index < 0) return;
    tutorialRestartRef.current = {
      startBeat: TUTORIAL_SECTIONS[index].startBeat,
      stats: checkpoint.stats,
    };
    tutorialHitsRef.current = { ...checkpoint.hits };
    setTutorialHits({ ...checkpoint.hits });
    tutorialSectionIndexRef.current = index;
    setTutorialSectionIndex(index);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    setOnboardingStep('tutorial');
    p.startGameRef.current(createTutorialChart(), false);
  }, [p.startGameRef]);

  const handleTutorialContinue = useCallback(() => {
    const section = TUTORIAL_SECTIONS[tutorialSectionIndexRef.current];
    if (section) tutorialContinuedSectionsRef.current.add(section.id);
    tutorialRetryOpenRef.current = false;
    setTutorialRetryOpen(false);
    p.togglePauseRef.current();
  }, [p.togglePauseRef]);

  return {
    onboardingStep,
    setOnboardingStep,
    onboardingStepRef,
    onboardingShouldEnterTutorialRef,
    tutorialHandoffOpen,
    setTutorialHandoffOpen,
    tutorialHandoffOpenRef,
    tutorialSceneReady,
    setTutorialSceneReady,
    tutorialHandoffPreparedRef,
    tutorialModsDisabled,
    tutorialSectionIndex,
    tutorialHits,
    tutorialScore,
    setTutorialScore,
    tutorialRetryOpen,
    tutorialOutroOpen,
    setTutorialOutroOpen,
    tutorialSongEndHoldRef,
    tutorialOutroStartedRef,
    syncTutorialScore,
    prepareTutorialRun,
    isTutorialRun,
    notifyFirstFrame,
    resetTutorialProgress,
    beginTutorialGameplay,
    handleTutorialHandoffPrepare,
    handleTutorialHandoffComplete,
    handleOnboardingStartFullGuide,
    handleOnboardingIntroComplete,
    handleOnboardingSkip,
    handleReplayOnboardingFromSettings,
    handleSongEndWithTutorial,
    handleTutorialOutroDone,
    handleJudgementWithTutorial,
    handleTutorialRetry,
    handleTutorialContinue,
  };
}
