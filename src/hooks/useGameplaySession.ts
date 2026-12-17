import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';
import { globalAudio } from '../audio/AudioManager';
import type { ResultInfo } from '../components/SongSelect';
import type { StoryboardHostHandle } from '../components/StoryboardHost';
import type { TimingBarHandle, TimingMarker } from '../components/TimingBar';
import { getPlatform } from '../platform';
import type { ChartData, GameStats, JudgementFeedback } from '../types/game';
import { setProgressScale } from '../utils/appHelpers';
import { calcBadgeFromStats, getAllHighScores, getHighScore, submitScore } from '../utils/scoreStore';
import { calculateRank } from '../utils/scoring';
import { getEffectiveMods, isGoalFailed, isModsRanked, modsStore } from '../stores/modsStore';
import { TUTORIAL_DEFINITION } from '../tutorial/tutorialDefinition';

export interface UseGameplaySessionParams {
  gameState: 'menu' | 'playing' | 'paused' | 'editor';
  gameStateRef: React.RefObject<'menu' | 'playing' | 'paused' | 'editor'>;
  setGameState: React.Dispatch<React.SetStateAction<'menu' | 'playing' | 'paused' | 'editor'>>;
  gameTime: number;
  setGameTime: React.Dispatch<React.SetStateAction<number>>;
  isPlayTestMode: boolean;
  setIsPlayTestMode: React.Dispatch<React.SetStateAction<boolean>>;
  isVisualSettingsMode?: boolean;
  currentSongInfo: { songId: string; scoreKey: string; diffName: string } | null;
  autoPlay: boolean;
  currentChart: ChartData;
  hasCustomAudioRef: React.RefObject<boolean>;
  statsRef: React.MutableRefObject<GameStats>;
  storyboardHostRef: React.RefObject<StoryboardHostHandle | null>;
  timingBarRef: React.RefObject<TimingBarHandle | null>;
  judgeSinkRef: React.RefObject<((marker: TimingMarker) => void) | null>;
  judgementQueueRef: React.MutableRefObject<JudgementFeedback[]>;
  judgementFlushScheduledRef: React.MutableRefObject<boolean>;
  songEndedRef: React.MutableRefObject<boolean>;
  setIsSongEnded: React.Dispatch<React.SetStateAction<boolean>>;
  waitingForAudioRef: React.MutableRefObject<boolean>;
  setWaitingForAudio: React.Dispatch<React.SetStateAction<boolean>>;
  setClearBanner: React.Dispatch<React.SetStateAction<'FC' | 'AP' | 'AP+' | null>>;
  setClearBannerExiting: React.Dispatch<React.SetStateAction<boolean>>;
  setShowEndButton: React.Dispatch<React.SetStateAction<boolean>>;
  endButtonTimerRef: React.MutableRefObject<number | null>;
  bannerExitTimerRef: React.MutableRefObject<number | null>;
  finishWaitingRef: React.MutableRefObject<() => void>;
  setResultInfo: React.Dispatch<React.SetStateAction<ResultInfo | null>>;
  setTransitionPhase: React.Dispatch<React.SetStateAction<'idle' | 'fade-out' | 'fade-in'>>;
  transitionTimerRef: React.MutableRefObject<number | null>;
  countdownVal: number | null;
  setCountdownVal: React.Dispatch<React.SetStateAction<number | null>>;
  countdownTimerRef: React.MutableRefObject<number | null>;
  progressRef: React.RefObject<HTMLDivElement | null>;
  chartDurationRef: React.RefObject<number>;
  triggerComboBurst: (combo: number) => void;
  writeHudFromStats: () => void;
  clearPendingAudioStart: () => void;
  onValidHitDelta?: (dtMs: number) => void;
  /** 教程结束语播放期间保持等待，不立刻生成结算。 */
  songEndHoldRef?: React.RefObject<boolean>;
  /** 教程模式：目标/结算/计分显示都按默认 Mods 处理。 */
  modsDisabled?: boolean;
}

export function useGameplaySession(p: UseGameplaySessionParams) {
  const {
    gameState,
    gameStateRef,
    setGameState,
    gameTime,
    setGameTime,
    isPlayTestMode,
    setIsPlayTestMode,
    isVisualSettingsMode = false,
    currentSongInfo,
    currentChart,
    hasCustomAudioRef,
    statsRef,
    storyboardHostRef,
    timingBarRef,
    judgeSinkRef,
    judgementQueueRef,
    judgementFlushScheduledRef,
    songEndedRef,
    setIsSongEnded,
    waitingForAudioRef,
    setWaitingForAudio,
    setClearBanner,
    setClearBannerExiting,
    setShowEndButton,
    endButtonTimerRef,
    bannerExitTimerRef,
    finishWaitingRef,
    setResultInfo,
    setTransitionPhase,
    transitionTimerRef,
    countdownVal,
    setCountdownVal,
    countdownTimerRef,
    progressRef,
    chartDurationRef,
    triggerComboBurst,
    writeHudFromStats,
    clearPendingAudioStart,
    onValidHitDelta,
    songEndHoldRef,
    modsDisabled = false,
  } = p;

  const applyJudgement = useCallback((fb: JudgementFeedback) => {
    if (fb.noScore) return;
    if (fb.type !== 'Miss' && Number.isFinite(fb.deltaT)) {
      onValidHitDelta?.(fb.deltaT);
    }
    const prev = statsRef.current;
    const isHit = fb.type !== 'Miss';
    const newCombo = isHit ? prev.combo + 1 : 0;
    const newMaxCombo = Math.max(prev.maxCombo, newCombo);
    const sCount = prev.sPerfectCount + (fb.type === 'S-Perfect' ? 1 : 0);
    const pCount = prev.perfectCount + (fb.type === 'Perfect' ? 1 : 0);
    const gCount = prev.goodCount + (fb.type === 'Good' ? 1 : 0);
    const mCount = prev.missCount + (fb.type === 'Miss' ? 1 : 0);
    const isEarly = fb.deltaT < 0;
    const pEarly = prev.perfectEarly + (fb.type === 'Perfect' && isEarly ? 1 : 0);
    const pLate = prev.perfectLate + (fb.type === 'Perfect' && !isEarly ? 1 : 0);
    const gEarly = prev.goodEarly + (fb.type === 'Good' && isEarly ? 1 : 0);
    const gLate = prev.goodLate + (fb.type === 'Good' && !isEarly ? 1 : 0);
    const newScore = prev.score + fb.scoreGained;
    const judgedTotal = sCount + pCount + gCount + mCount;
    const newAcc = judgedTotal > 0 ? ((sCount + pCount + gCount * 0.5) / judgedTotal) * 100 : 100;

    statsRef.current = {
      ...prev,
      score: newScore,
      combo: newCombo,
      maxCombo: newMaxCombo,
      sPerfectCount: sCount,
      perfectCount: pCount,
      goodCount: gCount,
      missCount: mCount,
      perfectEarly: pEarly,
      perfectLate: pLate,
      goodEarly: gEarly,
      goodLate: gLate,
      accuracy: newAcc,
      rank: calculateRank(newScore),
    };

    storyboardHostRef.current?.dispatchJudge({
      level: fb.type,
      timeSec: globalAudio.getCurrentTime(),
      deltaT: fb.deltaT,
      x: fb.x,
      y: fb.y,
      noteType: fb.noteType,
    });

    if (newCombo > 0 && newCombo % 10 === 0) {
      triggerComboBurst(newCombo);
    }

    const marker = { id: `${fb.id}-${fb.createdAt}`, dt: fb.deltaT, type: fb.type };
    timingBarRef.current?.push(marker);
    judgeSinkRef.current?.(marker);
  }, [triggerComboBurst, statsRef, storyboardHostRef, timingBarRef, judgeSinkRef, onValidHitDelta]);

  const goalFailEndRef = useRef<(() => void) | null>(null);

  const checkGoalFailure = useCallback(() => {
    if (modsDisabled || isPlayTestMode || isVisualSettingsMode || songEndedRef.current || gameStateRef.current !== 'playing') return;
    const effective = getEffectiveMods(modsStore.getSnapshot(), false, isPlayTestMode);
    if (effective.goal === 'none') return;
    const targetHi =
      effective.goal === 'hi' && currentSongInfo
        ? (getHighScore(currentSongInfo.scoreKey, currentSongInfo.diffName)?.score ?? 0)
        : 0;
    if (isGoalFailed(effective.goal, statsRef.current, targetHi)) {
      goalFailEndRef.current?.();
    }
  }, [modsDisabled, isPlayTestMode, isVisualSettingsMode, songEndedRef, gameStateRef, currentSongInfo, statsRef]);

  const flushJudgements = useCallback(() => {
    judgementFlushScheduledRef.current = false;
    const q = judgementQueueRef.current;
    if (q.length === 0) return;
    judgementQueueRef.current = [];
    for (let i = 0; i < q.length; i++) applyJudgement(q[i]);
    writeHudFromStats();
    checkGoalFailure();
  }, [applyJudgement, writeHudFromStats, checkGoalFailure, judgementFlushScheduledRef, judgementQueueRef]);

  const handleSongEnd = useCallback((immediate = false) => {
    if (gameState !== 'editor') {
      songEndedRef.current = true;
      setIsSongEnded(true);
    }
    flushJudgements();
    if (gameState !== 'editor') {

      const holdForOutro = !immediate && songEndHoldRef?.current === true;
      const hasWaitableAudio =
        (hasCustomAudioRef.current && !!globalAudio.getActiveBuffer())
        || globalAudio.hasFiniteSynthBgm();
      const shouldWaitForAudio = !immediate
        && !isPlayTestMode
        && (holdForOutro || (hasWaitableAudio && globalAudio.isRunning()));
      if (shouldWaitForAudio) {
        waitingForAudioRef.current = true;
        setWaitingForAudio(true);
        if (!holdForOutro) {
          const badge = calcBadgeFromStats(statsRef.current);
          if (badge) {
            setClearBanner(badge);
            endButtonTimerRef.current = window.setTimeout(() => {
              endButtonTimerRef.current = null;
              if (waitingForAudioRef.current) setShowEndButton(true);
            }, 650);
          } else {
            setShowEndButton(true);
          }
        } else {
          setShowEndButton(false);
        }
        return;
      }

      if (immediate) {
        setGameTime(globalAudio.getCurrentTime());
        globalAudio.pause();
      } else {
        globalAudio.fadeOutAndStop(1.0);
      }

      if (isPlayTestMode) {
        setIsPlayTestMode(false);
        setGameState('editor');
        window.setTimeout(() => {
          if (gameStateRef.current === 'editor') globalAudio.stop();
        }, 1100);
      } else {
        const s = statsRef.current;
        const judgedTotal = s.sPerfectCount + s.perfectCount + s.goodCount + s.missCount;
        const isIncomplete = s.totalNotes > 0 && judgedTotal < s.totalNotes;
        const badge = calcBadgeFromStats(s);
        const runMods = getEffectiveMods(modsStore.getSnapshot(), modsDisabled, isPlayTestMode);
        const ranked = isModsRanked(runMods);
        let isNewScore = false;
        let isNewB = false;
        if (currentSongInfo && ranked) {
          const result = submitScore(currentSongInfo.scoreKey, currentSongInfo.diffName, s);
          isNewScore = result?.isNewScore ?? false;
          isNewB = result?.isNewBadge ?? false;
        }

        if (currentSongInfo && ranked) {
          getPlatform()
            .then((plat) => {
              plat.submitScore({
                score: statsRef.current.score,
                songId: currentSongInfo.scoreKey,
                difficulty: currentSongInfo.diffName,
                accuracy: statsRef.current.accuracy,
                rank: statsRef.current.rank,
                maxCombo: statsRef.current.maxCombo,
              });
              plat.saveProgress('highscores', getAllHighScores());
            })
            .catch(() => {});
        }

        const meta = {
          title: currentChart.metadata.title,
          artist: currentChart.metadata.artist,
          difficulty: currentChart.metadata.difficulty,
          bpm: currentChart.metadata.bpm,
        };

        const isTutorialResult =
          currentChart.metadata.title === TUTORIAL_DEFINITION.song.title
          && currentChart.metadata.synthScoreId === TUTORIAL_DEFINITION.song.synthScoreId;
        const info: ResultInfo = {
          stats: statsRef.current,
          badge,
          isNewHighScore: isNewScore,
          isNewBadge: isNewB,
          songId: currentSongInfo?.songId ?? null,
          diffName: currentSongInfo?.diffName ?? null,
          meta,
          dynamicCoverId: isTutorialResult ? 'tutorial' : null,
          aborted: isIncomplete || undefined,
          mods: runMods,
        };

        const showResult = () => {
          // 进度快照必须先于任何音频 stop/pause 取：pause() 会把 getCurrentTime()
          // 固化进 pauseTime，之后选曲卡片的试听 play() 会把时钟重锚到试听位置。
          setGameTime(globalAudio.getCurrentTime());
          setResultInfo(info);
          clearPendingAudioStart();
          setGameState('menu');
          setTransitionPhase('fade-in');
          transitionTimerRef.current = window.setTimeout(() => {
            // 这里只收尾淡入动画，绝不能再 pause 音频：结算卡片挂载后
            // useSongPreview 会启动试听，300ms 后的 pause 会把它掐掉。
            // 游戏 BGM 在进入 showResult 前已由 fadeOutAndStop / pause 停妥。
            setTransitionPhase('idle');
            transitionTimerRef.current = null;
          }, 300);
        };

        if (immediate) {
          setClearBanner(null);
          showResult();
        } else if (badge) {
          setClearBanner(badge);
          window.setTimeout(() => {
            setClearBanner(null);
            showResult();
          }, 1800);
        } else {
          window.setTimeout(showResult, 1000);
        }
      }
    }
  }, [gameState, isPlayTestMode, modsDisabled, currentSongInfo, currentChart, flushJudgements, clearPendingAudioStart, songEndedRef, setIsSongEnded, hasCustomAudioRef, waitingForAudioRef, songEndHoldRef, setWaitingForAudio, statsRef, setClearBanner, endButtonTimerRef, setShowEndButton, setIsPlayTestMode, setGameState, gameStateRef, setResultInfo, setTransitionPhase, transitionTimerRef]);
  goalFailEndRef.current = () => handleSongEnd(true);

  const finishWaitingSong = useCallback(() => {
    if (!waitingForAudioRef.current) return;
    if (songEndHoldRef?.current === true) return;
    waitingForAudioRef.current = false;
    setWaitingForAudio(false);
    setShowEndButton(false);
    if (endButtonTimerRef.current !== null) {
      window.clearTimeout(endButtonTimerRef.current);
      endButtonTimerRef.current = null;
    }
    setGameTime(globalAudio.getCurrentTime());
    globalAudio.pause();

    const badge = calcBadgeFromStats(statsRef.current);
    if (badge) {
      setClearBannerExiting(true);
      bannerExitTimerRef.current = window.setTimeout(() => {
        bannerExitTimerRef.current = null;
        setClearBanner(null);
        setClearBannerExiting(false);
        handleSongEnd(true);
      }, 500);
      return;
    }
    setClearBanner(null);
    handleSongEnd(true);
  }, [handleSongEnd, waitingForAudioRef, songEndHoldRef, setWaitingForAudio, setShowEndButton, endButtonTimerRef, statsRef, setClearBannerExiting, bannerExitTimerRef, setClearBanner]);

  finishWaitingRef.current = finishWaitingSong;

  useEffect(() => {
    globalAudio.setOnBgmEnded(() => finishWaitingRef.current());
    return () => globalAudio.setOnBgmEnded(null);
  }, [finishWaitingRef]);

  useEffect(() => () => {
    if (endButtonTimerRef.current !== null) {
      window.clearTimeout(endButtonTimerRef.current);
      endButtonTimerRef.current = null;
    }
    if (bannerExitTimerRef.current !== null) {
      window.clearTimeout(bannerExitTimerRef.current);
      bannerExitTimerRef.current = null;
    }
  }, [endButtonTimerRef, bannerExitTimerRef]);

  const handleJudgementStable = useCallback((fb: JudgementFeedback) => {
    judgementQueueRef.current.push(fb);
    if (judgementFlushScheduledRef.current) return;
    judgementFlushScheduledRef.current = true;
    queueMicrotask(() => {
      judgementFlushScheduledRef.current = false;
      const q = judgementQueueRef.current;
      if (q.length === 0) return;
      judgementQueueRef.current = [];
      for (let i = 0; i < q.length; i++) applyJudgement(q[i]);
      writeHudFromStats();
      checkGoalFailure();
    });
  }, [applyJudgement, writeHudFromStats, checkGoalFailure, judgementQueueRef, judgementFlushScheduledRef]);

  const pauseGame = useCallback(() => {
    if (gameStateRef.current !== 'playing' || songEndedRef.current) return;
    flushJudgements();
    writeHudFromStats();
    globalAudio.pause();
    clearPendingAudioStart();
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownVal(null);
    const liveT = globalAudio.getCurrentTime();
    setGameTime(liveT);
    setProgressScale(progressRef.current, liveT / (chartDurationRef.current || 1));
    setGameState('paused');
  }, [flushJudgements, writeHudFromStats, clearPendingAudioStart, gameStateRef, songEndedRef, countdownTimerRef, setCountdownVal, setGameTime, progressRef, chartDurationRef, setGameState]);

  const handleTogglePause = useCallback(() => {
    if (songEndedRef.current) return;
    if (gameState === 'playing') {
      pauseGame();
    } else if (gameState === 'paused') {
      if (countdownVal !== null) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdownVal(null);
      } else {
        setCountdownVal(3);
        let currentSec = 3;
        countdownTimerRef.current = window.setInterval(() => {
          currentSec--;
          if (currentSec <= 0) {
            if (countdownTimerRef.current) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            setCountdownVal(null);
            globalAudio.play(gameTime);
            setGameState('playing');
          } else {
            setCountdownVal(currentSec);
          }
        }, 1000);
      }
    }
  }, [songEndedRef, gameState, pauseGame, countdownVal, countdownTimerRef, setCountdownVal, gameTime, setGameState]);

  return {
    flushJudgements,
    handleSongEnd,
    finishWaitingSong,
    handleJudgementStable,
    pauseGame,
    handleTogglePause,
  };
}
