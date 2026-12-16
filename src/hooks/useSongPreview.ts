import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { loadChartForDifficulty } from '../data/beatmapLoader';
import { resolveRefForUse } from '../data/resourceRefs';
import type { BeatmapItem, BeatmapsManifest, SongItem } from '../types/beatmap';
import type { ChartData } from '../types/game';

type StagePhase = 'idle' | 'download' | 'decode' | 'ready';
interface StageState {
  phase: StagePhase;
  loaded: number;
  total: number;
}
interface LoadState {
  songId: string;
  audio: StageState;
  chart: StageState;
}
type Translate = (key: string) => string;

export const idleStage = (): StageState => ({ phase: 'idle', loaded: 0, total: 0 });

function loadStageLabel(st: LoadState, t: Translate): string | null {
  const pctOf = (s: StageState): string =>
    s.total > 0 ? `${Math.min(100, Math.round((s.loaded / s.total) * 100))}%` : '';
  if (st.audio.phase === 'download') {
    const pct = pctOf(st.audio);
    return pct ? `${t('songcard.loadingAudio')} ${pct}` : t('songcard.loadingAudio');
  }
  if (st.audio.phase === 'decode') return t('songcard.decoding');
  if (st.audio.phase === 'ready') {
    if (st.chart.phase === 'download') {
      const pct = pctOf(st.chart);
      return pct ? `${t('songcard.loadingChart')} ${pct}` : t('songcard.loadingChart');
    }
    if (st.chart.phase === 'ready') return null;
    return `${t('songcard.loadingAudio')} 100%`;
  }
  if (st.chart.phase === 'download') {
    const pct = pctOf(st.chart);
    return pct ? `${t('songcard.loadingChart')} ${pct}` : t('songcard.loadingChart');
  }
  if (st.chart.phase === 'ready') return null;
  return t('songcard.loading');
}

interface SongPreviewOptions {
  expandedId: string | null;
  manifest: BeatmapsManifest | null;
  getCurrentItems: () => BeatmapItem[];
  selectedDifficultiesRef: MutableRefObject<Record<string, number>>;
  t: Translate;
}

export interface SongPreview {
  loadingSongId: string | null;
  setLoadingSongId: (id: string | null) => void;
  startPhase: string | null;
  setStartPhase: (phase: string | null) => void;
  startSessionRef: MutableRefObject<number>;
  isStartingGameRef: MutableRefObject<boolean>;
  startingSongIdRef: MutableRefObject<string | null>;
  loadStateRef: MutableRefObject<LoadState>;
  previewLoadRef: MutableRefObject<{ songId: string; promise: Promise<void> } | null>;
  previewChartRef: MutableRefObject<{ songId: string; diffIdx: number; chart: ChartData } | null>;
  restorePreviewVolume: () => void;
  syncStartPhase: () => void;
  reportPhase: (
    songId: string,
    kind: 'audio' | 'chart',
    phase: StagePhase,
    loaded?: number,
    total?: number,
  ) => void;
  resetStartSession: () => void;
}

/** 选曲卡片展开时的音频/谱面预载与低音量试听，以及开始流程共享的加载闸门。 */
export function useSongPreview({
  expandedId,
  manifest,
  getCurrentItems,
  selectedDifficultiesRef,
  t,
}: SongPreviewOptions): SongPreview {
  const [loadingSongId, setLoadingSongId] = useState<string | null>(null);
  const [startPhase, setStartPhase] = useState<string | null>(null);
  const previewVolRestoreRef = useRef<{ timer: number; baseVol: number } | null>(null);
  const restorePreviewVolume = useCallback(() => {
    const pending = previewVolRestoreRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    previewVolRestoreRef.current = null;
    globalAudio.setMusicVolume(pending.baseVol);
  }, []);
  useEffect(() => restorePreviewVolume, [restorePreviewVolume]);

  const startSessionRef = useRef(0);
  const isStartingGameRef = useRef(false);
  const startingSongIdRef = useRef<string | null>(null);
  const loadStateRef = useRef<LoadState>({ songId: '', audio: idleStage(), chart: idleStage() });
  const previewLoadRef = useRef<{ songId: string; promise: Promise<void> } | null>(null);
  const previewChartRef = useRef<{ songId: string; diffIdx: number; chart: ChartData } | null>(null);
  const audioInitializedRef = useRef(false);

  const syncStartPhase = useCallback((): void => {
    if (!isStartingGameRef.current) return;
    const startingId = startingSongIdRef.current;
    if (!startingId || startingId !== loadStateRef.current.songId) return;
    setStartPhase(loadStageLabel(loadStateRef.current, t));
  }, [t]);

  const reportPhase = useCallback(
    (songId: string, kind: 'audio' | 'chart', phase: StagePhase, loaded?: number, total?: number): void => {
      const st = loadStateRef.current;
      if (st.songId !== songId) return;
      st[kind] = {
        phase,
        loaded: phase === 'download' ? loaded ?? 0 : 0,
        total: phase === 'download' ? total ?? 0 : 0,
      };
      syncStartPhase();
    },
    [syncStartPhase],
  );

  const resetStartSession = useCallback(() => {
    isStartingGameRef.current = false;
    startingSongIdRef.current = null;
  }, []);

  const getCurrentItemsRef = useRef(getCurrentItems);
  const reportPhaseRef = useRef(reportPhase);
  getCurrentItemsRef.current = getCurrentItems;
  reportPhaseRef.current = reportPhase;

  useEffect(() => {
    if (!expandedId || !manifest) return;
    const items = getCurrentItemsRef.current();
    const song = items.find((i) => i.type === 'song' && i.id === expandedId) as SongItem | undefined;
    if (!song || song.difficulties.length === 0) return;

    let cancelled = false;
    const abort = new AbortController();
    loadStateRef.current = { songId: song.id, audio: idleStage(), chart: idleStage() };

    const resumePromise = audioInitializedRef.current
      ? Promise.resolve()
      : globalAudio.resume()
          .then(() => { audioInitializedRef.current = true; })
          .catch(() => {});
    const afterPaint = () => new Promise<void>((resolve) => {
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
      } else {
        window.setTimeout(resolve, 0);
      }
    });

    const loadPromise = (async () => {
      try {
        await afterPaint();
        if (cancelled || abort.signal.aborted) return;
        await resumePromise;
        if (cancelled || abort.signal.aborted) return;

        if (song.audio) {
          try {
            const audioSrc = await resolveRefForUse(song.audio);
            if (!audioSrc) throw new Error(`音频引用无法解析: ${song.audio.slice(0, 24)}`);
            await globalAudio.loadAudioURL(audioSrc, true, (p) => {
              if (p.phase === 'decode') reportPhaseRef.current(song.id, 'audio', 'decode');
              else reportPhaseRef.current(song.id, 'audio', 'download', p.loaded, p.total);
            }, abort.signal);
            if (!cancelled) reportPhaseRef.current(song.id, 'audio', 'ready');
          } catch (e) {
            if (!cancelled) console.warn('Failed to load preview audio:', e);
          }
        } else {
          const diffIdx = selectedDifficultiesRef.current[song.id] ?? 0;
          const chartFile = song.difficulties[diffIdx]?.chartFile;
          const embeddedId = chartFile?.startsWith('embedded://')
            ? chartFile.slice('embedded://'.length)
            : undefined;
          globalAudio.setSynthesizedTrack(song.bpm || 140, embeddedId);
          if (!cancelled) reportPhaseRef.current(song.id, 'audio', 'ready');
        }

        await new Promise<void>((resolve) => {
          if (cancelled || abort.signal.aborted) return resolve();
          const timer = window.setTimeout(() => {
            abort.signal.removeEventListener('abort', onAbort);
            resolve();
          }, 200);
          const onAbort = () => {
            window.clearTimeout(timer);
            resolve();
          };
          abort.signal.addEventListener('abort', onAbort, { once: true });
        });
        if (cancelled || abort.signal.aborted) return;

        const diffIdx = selectedDifficultiesRef.current[song.id] ?? 0;
        const cachedChart = previewChartRef.current;
        let loadedChart: ChartData | null = null;
        if (cachedChart && cachedChart.songId === song.id && cachedChart.diffIdx === diffIdx) {
          loadedChart = cachedChart.chart;
          if (!cancelled) reportPhaseRef.current(song.id, 'chart', 'ready');
        } else {
          const chart = await loadChartForDifficulty(
            song,
            diffIdx,
            (loaded, total) => reportPhaseRef.current(song.id, 'chart', 'download', loaded, total),
            abort.signal,
          );
          loadedChart = chart;
          if (!cancelled) {
            reportPhaseRef.current(song.id, 'chart', 'ready');
            previewChartRef.current = { songId: song.id, diffIdx, chart };
          }
        }

        if (!cancelled && !song.audio && loadedChart) {
          const chartFile = song.difficulties[diffIdx]?.chartFile;
          const embeddedId = chartFile?.startsWith('embedded://')
            ? chartFile.slice('embedded://'.length)
            : undefined;
          globalAudio.setSynthesizedTrack(
            loadedChart.metadata.bpm || song.bpm || 140,
            loadedChart.metadata.synthScoreId ?? embeddedId,
          );
        }

        if (!cancelled && !isStartingGameRef.current) {
          const startPreviewWithFade = (previewStart: number) => {
            restorePreviewVolume();
            const baseVol = globalAudio.getMusicVolume();
            globalAudio.setMusicVolume(baseVol * 0.5);
            globalAudio.play(previewStart);
            const timer = window.setTimeout(() => {
              previewVolRestoreRef.current = null;
              globalAudio.setMusicVolume(baseVol);
            }, 300);
            previewVolRestoreRef.current = { timer, baseVol };
          };
          const buffer = globalAudio.getActiveBuffer?.();
          if (song.audio && buffer && buffer.duration > 0) {
            startPreviewWithFade(Math.min(5, buffer.duration * 0.1));
          } else if (globalAudio.hasNeonSynthScore?.()) {
            const synthDur = globalAudio.getNeonSynthDuration?.() ?? 0;
            startPreviewWithFade(synthDur > 0 ? Math.min(16, synthDur * 0.12) : 0);
          }
        }
      } catch (e) {
        console.error('Error loading song:', e);
      }
    })();

    previewLoadRef.current = { songId: song.id, promise: loadPromise };

    return () => {
      cancelled = true;
      abort.abort();
      if (previewLoadRef.current?.songId === song.id) previewLoadRef.current = null;
      restorePreviewVolume();
      if (!isStartingGameRef.current) globalAudio.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedId, manifest]);

  return {
    loadingSongId,
    setLoadingSongId,
    startPhase,
    setStartPhase,
    startSessionRef,
    isStartingGameRef,
    startingSongIdRef,
    loadStateRef,
    previewLoadRef,
    previewChartRef,
    restorePreviewVolume,
    syncStartPhase,
    reportPhase,
    resetStartSession,
  };
}
