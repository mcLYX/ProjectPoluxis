import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { globalAudio } from '../audio/AudioManager';
import { detectBpmTimelineAsync } from '../audio/bpmDetectorAsync';
import { generateBrainwaveChartAsync } from '../audio/brainwaveAsync';
import {
  MAX_BRAINWAVE_DURATION_SEC,
  type BrainwaveOptions,
  type BrainwaveResolvedSummary,
} from '../audio/brainwaveGenerator';
import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../shared/beatTime';
import type { ConfirmAction } from '../components/ConfirmDialog';
import { waitForTextSafety } from '../components/SafeTextInput';
import { loadChartForDifficulty, parseDifficultyMeta, resolveBeatmapUrl, resolveCoverUrl, resolveSongBgMedia, resolveSongRefsForRuntime, resolveStoryboardUrl } from '../data/beatmapLoader';
import { DEMO_CHARTS } from '../data/demoCharts';
import { clearEditorDraft, loadEditorDraft, saveEditorDraft, type EditorDraft } from '../data/editorDraft';
import { generateId, getFile, storeFile, storeFileDedup } from '../data/idb';
import { addDifficultyToSong, ensureAlbumById, findAlbumTitleForSong, findSongById, updateDifficultyOfSong, updateSongById, upsertSongInAlbum } from '../data/libraryStore';
import { materializeSong, readRefBlob, resolveRefForUse } from '../data/resourceRefs';
import { audioExtOf, downloadSongZip, specFromChart } from '../data/zipExport';
import { inspectZip } from '../data/zipImport';
import type { ChartOrigin, EditorLaunchInfo, SongItem } from '../types/beatmap';
import type { ChartData } from '../types/game';
import {
  AUTOSAVE_INTERVAL_MS,
  editorOriginKey,
  hasBoundChartOrigin,
  isAudioImportFile,
  looksLikeZip,
  type EditorDialogState,
  type EditorResumeSnapshot,
} from '../utils/appHelpers';
import { countPlayableNotes } from '../utils/beatTime';
import { exportChartJson, parseAndValidateChart } from '../utils/chartParser';
import {
  decodeLc1Chart,
  isLc1File,
  isLc1Text,
  isLms1Blob,
  isLms1File,
  LMS1_MIME,
  normalizeLms1File,
} from '../utils/formatImport';
import { clearHighScore, getScoreKey } from '../utils/scoreStore';

type ChartSetOpts = { labelKey?: string; coalesceKey?: string; skipHistory?: boolean; infer?: boolean; reset?: boolean };

export interface UseEditorProjectParams {
  t: (key: string, vars?: Record<string, string | number>) => string;
  gameState: 'menu' | 'playing' | 'paused' | 'editor';
  setGameState: React.Dispatch<React.SetStateAction<'menu' | 'playing' | 'paused' | 'editor'>>;
  currentChart: ChartData;
  currentChartRef: React.RefObject<ChartData>;
  setCurrentChart: (updater: ChartData | ((prev: ChartData) => ChartData), opts?: ChartSetOpts) => void;
  editorTarget: EditorLaunchInfo | null;
  editorTargetRef: React.RefObject<EditorLaunchInfo | null>;
  setEditorTarget: React.Dispatch<React.SetStateAction<EditorLaunchInfo | null>>;
  setEditorLayerId: React.Dispatch<React.SetStateAction<string | null>>;
  setHasCustomAudio: React.Dispatch<React.SetStateAction<boolean>>;
  setBgMedia: React.Dispatch<React.SetStateAction<{ image?: string; video?: string } | undefined>>;
  bgMediaRef: React.RefObject<{ image?: string; video?: string } | undefined>;
  setStoryUrl: React.Dispatch<React.SetStateAction<string | undefined>>;
  storyUrlRef: React.RefObject<string | undefined>;
  loadChartAbortRef: React.MutableRefObject<AbortController | null>;
  chartOriginRef: React.MutableRefObject<ChartOrigin | null>;
  editorMediaRef: React.MutableRefObject<Partial<SongItem>>;
  currentAudioRefRef: React.MutableRefObject<string | null>;
  customAudioFileRef: React.MutableRefObject<File | null>;
  editorBaselineJsonRef: React.MutableRefObject<string | null>;
  editorLastDraftJsonRef: React.MutableRefObject<string | null>;
  editorDirtyRef: React.MutableRefObject<boolean>;
  editorActiveRef: React.MutableRefObject<boolean>;
  editorResumeRef: React.MutableRefObject<EditorResumeSnapshot | null>;
  autosavingRef: React.MutableRefObject<boolean>;
  askEditorDialog: (cfg: EditorDialogState) => Promise<string>;
  showAppToast: (msg: string) => void;
  setAppToast: React.Dispatch<React.SetStateAction<string | null>>;
  markChartPersisted: (chartJson: string) => Promise<void>;
  handleReturnToMenu: () => void;
}

export function useEditorProject(p: UseEditorProjectParams) {
  const {
    t,
    gameState,
    setGameState,
    currentChart,
    currentChartRef,
    setCurrentChart,
    editorTarget,
    editorTargetRef,
    setEditorTarget,
    setEditorLayerId,
    setHasCustomAudio,
    setBgMedia,
    bgMediaRef,
    setStoryUrl,
    storyUrlRef,
    loadChartAbortRef,
    chartOriginRef,
    editorMediaRef,
    currentAudioRefRef,
    customAudioFileRef,
    editorBaselineJsonRef,
    editorLastDraftJsonRef,
    editorDirtyRef,
    editorActiveRef,
    editorResumeRef,
    autosavingRef,
    askEditorDialog,
    showAppToast,
    setAppToast,
    markChartPersisted,
    handleReturnToMenu,
  } = p;

  const loadChartFromRef = async (chartFile: string, signal?: AbortSignal): Promise<ChartData | null> => {
    if (chartFile.startsWith('embedded://')) {
      const id = chartFile.slice('embedded://'.length);
      const embedded = DEMO_CHARTS[id];
      return embedded ? structuredClone(embedded) : null;
    }
    let text: string | null = null;
    if (chartFile.startsWith('idb://')) {
      const blob = await getFile(chartFile.slice('idb://'.length));
      if (blob) text = await blob.text();
    } else {
      const url = resolveBeatmapUrl(chartFile);
      if (url) {
        const res = await fetch(url, signal ? { signal } : undefined);
        if (res.ok) text = await res.text();
      }
    }
    if (!text) return null;
    const input = isLc1Text(text) || /\.lc1(\?|$)/i.test(chartFile) ? decodeLc1Chart(text) : text;
    const r = parseAndValidateChart(input);
    return r.valid && r.chart ? r.chart : null;
  };

  const loadEditorAudio = useCallback(async (audio?: string): Promise<boolean> => {
    if (!audio) return false;
    try {
      const url = await resolveRefForUse(audio);
      if (!url) {
        console.warn('[editor] 音频引用无法解析：', audio);
        setAppToast(t('editor.audioMissingRef'));
        return false;
      }
      if (globalAudio.getActiveURL?.() === url) return true;
      await globalAudio.loadAudioURL(url);
      return true;
    } catch (e) {
      console.error('加载编辑器音频失败', { audio }, e);
      setAppToast(t('editor.audioLoadFailed'));
      return false;
    }
  }, [setAppToast, t]);

  const promptAutoDetectBpmRef = useRef<(notesCount?: number) => Promise<void>>(async () => {});

  const originToInfo = useCallback((origin: ChartOrigin): EditorLaunchInfo => ({
    mode: origin.diffName ? 'edit' : 'new',
    albumId: origin.albumId ?? null,
    songId: origin.songId,
    songTitle: origin.song?.title ?? '',
    songArtist: origin.song?.artist ?? '',
    bpm: origin.song?.bpm ?? 120,
    accentColor: origin.song?.accentColor,
    source: origin.source,
    chartFile: origin.chartFile,
    diffName: origin.diffName,
    audio: origin.song?.audio,
    storyboard: origin.song?.storyboard,
    selectedDiffIndex: origin.selectedDiffIndex,
    difficultiesCount: origin.song?.difficulties.length ?? 0,
    song: origin.song,
  }), []);

  const buildLaunchChart = (info: EditorLaunchInfo, copyTemplate: boolean): ChartData => {
    if (copyTemplate) {
      const tpl = structuredClone(DEMO_CHARTS['neon-cyberspace']);
      const { synthScoreId: _omitSynth, ...restMeta } = tpl.metadata;
      tpl.metadata = {
        ...restMeta,
        title: info.songTitle,
        artist: info.songArtist,
        difficulty: 'New',
        bpm: info.bpm,
      };
      return tpl;
    }
    return {
      metadata: {
        title: info.songTitle,
        artist: info.songArtist,
        difficulty: 'New',
        bpm: info.bpm,
        offset: 0,
        bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1a0d2e', accentColor: info.accentColor || '#00f0ff' },
        noteColor: info.accentColor || '#00f0ff',
        effectToggles: { bloom: true, dynamicBackground: true, particles: true, projection: true, gridLines: true },
      },
      notes: [],
    };
  };

  const openEditorWithContext = useCallback(async (origin: ChartOrigin) => {
    loadChartAbortRef.current?.abort();
    const chartLoadCtrl = new AbortController();
    loadChartAbortRef.current = chartLoadCtrl;

    let restoredDraft: EditorDraft | null = null;
    let draftChart: ChartData | null = null;
    let draftJson: string | null = null;
    const draft = await loadEditorDraft().catch((err) => {
      console.warn('读取自动暂存失败', err);
      return null;
    });
    if (chartLoadCtrl.signal.aborted) return;
    if (draft) {
      const choice = await askEditorDialog({
        title: t('editor.draftFoundTitle'),
        message: t('editor.draftFoundMsg', {
          time: draft.savedAt ? new Date(draft.savedAt).toLocaleString() : '--',
          title: draft.title || 'Untitled',
        }),
        actions: [
          { value: 'load', label: t('editor.draftLoad'), tone: 'primary' },
          { value: 'discard', label: t('editor.draftDiscard'), tone: 'danger' },
          { value: 'cancel', label: t('common.cancel') },
        ],
      });
      if (chartLoadCtrl.signal.aborted || choice === 'cancel') return;
      if (choice === 'load') {
        try {
          const res = parseAndValidateChart(draft.chartJson);
          if (!res.valid || !res.chart) throw new Error(res.error || 'invalid draft');
          restoredDraft = draft;
          draftChart = res.chart;
          draftJson = draft.chartJson;
          editorResumeRef.current = null;
          showAppToast(t('editor.draftLoaded'));
        } catch (err) {
          console.warn('自动暂存谱面无法解析，已丢弃', err);
          editorResumeRef.current = null;
          await clearEditorDraft().catch(() => undefined);
        }
      } else {
        await clearEditorDraft().catch((err) => console.warn('清除自动暂存失败', err));
        editorResumeRef.current = null;
        showAppToast(t('editor.draftDiscarded'));
      }
    }
    if (chartLoadCtrl.signal.aborted) return;

    const resume = editorResumeRef.current;
    if (resume && editorOriginKey(resume.origin) === editorOriginKey(origin)) {
      editorBaselineJsonRef.current = resume.baselineJson;
      editorLastDraftJsonRef.current = resume.lastDraftJson;
      editorDirtyRef.current = resume.dirty;
      editorActiveRef.current = true;
      if (resume.chart !== currentChartRef.current) {
        setCurrentChart(resume.chart, { reset: true, labelKey: 'editor.historyLoadChart' });
      }
      setBgMedia(resume.bg);
      setStoryUrl(resume.story);
      editorMediaRef.current = resume.media;
      currentAudioRefRef.current = resume.audioRef;
      customAudioFileRef.current = resume.customAudioFile;
      setHasCustomAudio(resume.hasCustomAudio);
      setEditorTarget(resume.target ?? originToInfo(origin));
      setEditorLayerId(null);
      chartOriginRef.current = origin;
      setGameState('editor');
      return;
    }
    editorResumeRef.current = null;

    const restoring = !!restoredDraft && !!draftChart;
    const activeOrigin: ChartOrigin = restoring ? restoredDraft!.origin : origin;
    const activeTarget: EditorLaunchInfo = restoring
      ? (restoredDraft!.target ?? originToInfo(activeOrigin))
      : originToInfo(origin);
    const draftSong = restoring ? (activeTarget.song ?? activeOrigin.song) : undefined;

    const audioRef = restoring
      ? (activeTarget.audio ?? activeOrigin.song?.audio ?? restoredDraft!.audioRef ?? null)
      : (origin.song?.audio ?? null);
    const chartPromise = activeOrigin.chartFile
      ? loadChartFromRef(activeOrigin.chartFile, chartLoadCtrl.signal).catch(() => null)
      : Promise.resolve<ChartData | null>(null);
    const audioPromise = loadEditorAudio(audioRef ?? undefined).catch(() => false);
    const bgPromise = restoring
      ? Promise.resolve(restoredDraft!.bg ?? (draftSong ? resolveSongBgMedia(draftSong) : undefined))
      : (origin.song ? resolveSongBgMedia(origin.song).catch(() => undefined) : Promise.resolve(undefined));
    const storyPromise = restoring
      ? Promise.resolve(restoredDraft!.story ?? (draftSong ? resolveStoryboardUrl(draftSong).catch(() => undefined) : undefined))
      : resolveStoryboardUrl(origin.song ?? {}).catch(() => undefined);

    const [loadedChart, hasAudio, bg, story] = await Promise.all([
      chartPromise, audioPromise, bgPromise, storyPromise,
    ]);
    if (chartLoadCtrl.signal.aborted) return;

    const baseChart = loadedChart ?? buildLaunchChart(activeTarget, false);
    const baseJson = exportChartJson(baseChart);
    const chart = draftChart ?? baseChart;

    editorBaselineJsonRef.current = baseJson;
    editorLastDraftJsonRef.current = draftJson ?? baseJson;
    editorDirtyRef.current = restoring;
    editorActiveRef.current = true;

    setBgMedia(bg);
    setStoryUrl(story);
    editorMediaRef.current = restoring
      ? {
          bgImage: draftSong?.bgImage ?? restoredDraft!.media.bgImage,
          bgVideo: draftSong?.bgVideo ?? restoredDraft!.media.bgVideo,
          storyboard: draftSong?.storyboard ?? restoredDraft!.media.storyboard,
        }
      : {
          bgImage: origin.song?.bgImage,
          bgVideo: origin.song?.bgVideo,
          storyboard: origin.song?.storyboard,
        };

    currentAudioRefRef.current = audioRef;
    customAudioFileRef.current = null;
    setHasCustomAudio(restoring ? (hasAudio || restoredDraft!.hasCustomAudio) : hasAudio);

    setEditorTarget(activeTarget);
    setEditorLayerId(null);
    setCurrentChart(chart, { reset: true, labelKey: 'editor.historyLoadChart' });
    chartOriginRef.current = activeOrigin;
    setGameState('editor');
    if (!restoring && !activeOrigin.chartFile && hasAudio && chart.notes.length === 0 && globalAudio.getBgmBuffer()) {
      void promptAutoDetectBpmRef.current(0);
    }
  }, [askEditorDialog, loadEditorAudio, setCurrentChart, showAppToast, t, originToInfo, loadChartAbortRef, editorResumeRef, editorBaselineJsonRef, editorLastDraftJsonRef, editorDirtyRef, editorActiveRef, currentChartRef, setBgMedia, setStoryUrl, editorMediaRef, currentAudioRefRef, customAudioFileRef, setHasCustomAudio, setEditorTarget, setEditorLayerId, chartOriginRef, setGameState]);

  useEffect(() => {
    if (gameState !== 'editor') return;
    const timer = window.setInterval(() => {
      if (!editorActiveRef.current || !editorDirtyRef.current || autosavingRef.current) return;
      const json = exportChartJson(currentChartRef.current);
      if (json === editorBaselineJsonRef.current) {
        editorDirtyRef.current = false;
        return;
      }
      if (json === editorLastDraftJsonRef.current) return;
      autosavingRef.current = true;
      const target = editorTargetRef.current;
      const origin: ChartOrigin = chartOriginRef.current ?? {
        source: target?.source ?? 'local',
        albumId: target?.albumId ?? null,
        songId: target?.songId,
        song: target?.song,
        chartFile: target?.chartFile,
        diffName: target?.diffName,
        selectedDiffIndex: target?.selectedDiffIndex ?? -1,
      };
      saveEditorDraft({
        version: 2,
        chartJson: json,
        savedAt: Date.now(),
        title: currentChartRef.current.metadata.title || 'Untitled',
        origin,
        target,
        audioRef: currentAudioRefRef.current,
        hasCustomAudio: false,
        bg: bgMediaRef.current,
        story: storyUrlRef.current,
        media: { ...editorMediaRef.current },
      })
        .then(() => {
          editorLastDraftJsonRef.current = json;
          showAppToast(t('editor.autosaveDone'));
        })
        .catch((err) => {
          console.error('自动暂存失败', err);
          showAppToast(t('editor.autosaveFailed'));
        })
        .finally(() => { autosavingRef.current = false; });
    }, AUTOSAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [gameState, showAppToast, t, autosavingRef, bgMediaRef, chartOriginRef, currentAudioRefRef, currentChartRef, editorActiveRef, editorDirtyRef, editorLastDraftJsonRef, editorMediaRef, editorTargetRef, storyUrlRef]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!editorActiveRef.current || !editorDirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editorActiveRef, editorDirtyRef]);

  const handleLaunchChartEditor = useCallback(async (info: EditorLaunchInfo) => {
    await openEditorWithContext({
      source: info.source,
      albumId: info.albumId ?? null,
      songId: info.songId,
      song: info.song,
      chartFile: info.chartFile,
      diffName: info.diffName,
      selectedDiffIndex: info.selectedDiffIndex,
    });
  }, [openEditorWithContext]);

  const handleOpenVisualEditor = useCallback(() => {
    const origin = chartOriginRef.current;
    void openEditorWithContext(origin ?? { source: 'local', selectedDiffIndex: -1 });
  }, [openEditorWithContext, chartOriginRef]);

  const handleAttachEditorMedia = useCallback(async (kind: 'bgImage' | 'bgVideo' | 'storyboard', file: File) => {
    const ref = await storeFileDedup(file);
    if (kind === 'storyboard') {
      setStoryUrl(await resolveStoryboardUrl({ storyboard: ref }));
    } else {
      const url = await resolveCoverUrl(ref);
      setBgMedia((prev) => (kind === 'bgImage'
        ? { image: url || undefined, video: prev?.video }
        : { image: prev?.image, video: url || undefined }));
    }
    editorMediaRef.current = { ...editorMediaRef.current, [kind]: ref };
    const sid = editorTarget?.songId;
    if (sid) {
      await updateSongById(sid, kind === 'bgImage' ? { bgImage: ref } : kind === 'bgVideo' ? { bgVideo: ref } : { storyboard: ref });
    }
  }, [editorTarget, setStoryUrl, setBgMedia, editorMediaRef]);

  const handleExportEditorZip = useCallback(
    async (chartJson: string) => {
      await waitForTextSafety();
      const target = editorTarget;
      const chart = currentChart;
      const origin = chartOriginRef.current;
      const dmeta = parseDifficultyMeta(chart?.metadata?.difficulty || target?.diffName || 'Custom');
      const librarySong =
        (origin?.songId ? await findSongById(origin.songId) : null) ??
        (target?.songId ? await findSongById(target.songId) : null);
      const baseSong = librarySong ?? origin?.song ?? target?.song ?? null;
      let exportSong: SongItem | null = baseSong
        ? {
            ...baseSong,
            cover: chart?.metadata?.jacket || baseSong.cover,
            bgImage: editorMediaRef.current.bgImage ?? baseSong.bgImage,
            bgVideo: editorMediaRef.current.bgVideo ?? baseSong.bgVideo,
            storyboard: editorMediaRef.current.storyboard ?? baseSong.storyboard,
          }
        : null;
      if (!exportSong && (editorMediaRef.current.bgImage || editorMediaRef.current.bgVideo || editorMediaRef.current.storyboard)) {
        exportSong = {
          type: 'song',
          id: origin?.songId ?? target?.songId ?? 'editor',
          title: chart?.metadata?.title || 'Untitled',
          artist: chart?.metadata?.artist || '',
          bpm: chart?.metadata?.bpm || 120,
          cover: chart?.metadata?.jacket || '',
          audio: currentAudioRefRef.current || '',
          basePath: '',
          difficulties: [],
          ...editorMediaRef.current,
        };
      }
      const liveAudio = customAudioFileRef.current ?? (await readRefBlob(currentAudioRefRef.current ?? undefined));
      const spec = await specFromChart({
        chartJson,
        title: (chart?.metadata?.title ?? '').trim() || target?.songTitle || 'Untitled',
        artist: chart?.metadata?.artist !== undefined ? chart.metadata.artist.trim() : (target?.songArtist || ''),
        bpm: chart?.metadata?.bpm || target?.bpm || 120,
        accentColor: chart?.metadata?.bgScheme?.accentColor || chart?.metadata?.noteColor || target?.accentColor,
        diffName: origin?.diffName || target?.diffName || dmeta.name,
        diffLevel: dmeta.level,
        song: exportSong,
        diffIndex: origin?.selectedDiffIndex ?? target?.selectedDiffIndex ?? -1,
        audioOverride: liveAudio,
        audioExtHint: liveAudio
          ? (audioExtOf(liveAudio) ?? ((await isLms1Blob(liveAudio)) ? 'lms1' : undefined))
          : undefined,
      });
      const built = await downloadSongZip(spec, spec.dir);
      showAppToast(
        built.skipped.length
          ? t('editor.exportZipPartial', { name: spec.dir })
          : t('editor.exportZipDone', { name: spec.dir, n: built.fileCount }),
      );
      await markChartPersisted(chartJson);
      return true;
    },
    [editorTarget, currentChart, t, showAppToast, markChartPersisted, chartOriginRef, editorMediaRef, currentAudioRefRef, customAudioFileRef],
  );

  const handleExportEditorJson = useCallback(async (json: string) => {
    await waitForTextSafety();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentChartRef.current.metadata.title.toLowerCase().replace(/\s+/g, '_')}_chart.json`;
    a.click();
    URL.revokeObjectURL(url);
    await markChartPersisted(json);
  }, [markChartPersisted, currentChartRef]);

  const handleDetachEditorMedia = useCallback((kind: 'bgImage' | 'bgVideo' | 'storyboard') => {
    try {
      if (kind === 'storyboard') setStoryUrl(undefined);
      else setBgMedia((prev) => (kind === 'bgImage' ? { ...prev, image: undefined } : { ...prev, video: undefined }));
      delete editorMediaRef.current[kind];
      const sid = editorTarget?.songId;
      if (sid) {
        void updateSongById(sid, kind === 'bgImage' ? { bgImage: undefined } : kind === 'bgVideo' ? { bgVideo: undefined } : { storyboard: undefined });
      }
    } catch (err) {
      console.error('卸载歌曲媒体失败', err);
      setAppToast(t('editor.unlinkFailed'));
    }
  }, [editorTarget, setStoryUrl, setBgMedia, editorMediaRef, setAppToast, t]);

  const handleSaveChartToLocal = useCallback(async (): Promise<boolean> => {
    await waitForTextSafety();
    if (!currentChart) return false;
    const trimmedDifficulty = (currentChart.metadata.difficulty ?? '').trim();
    const dmeta = parseDifficultyMeta(trimmedDifficulty);
    if (!dmeta.name) {
      showAppToast(t('editor.difficultyRequired'));
      return false;
    }
    const origin = chartOriginRef.current;
    const target = editorTarget;
    const hasLiveCustomAudio = Boolean(customAudioFileRef.current || currentAudioRefRef.current || origin?.song?.audio || target?.song?.audio);
    const chartForSave: ChartData =
      hasLiveCustomAudio && currentChart.metadata.synthScoreId
        ? (() => {
            const { synthScoreId: _omitSynth, ...restMeta } = currentChart.metadata;
            return { ...currentChart, metadata: restMeta };
          })()
        : currentChart;
    const json = exportChartJson(chartForSave);
    const noteCount = countPlayableNotes(currentChart);
    const name = dmeta.name;
    const level = dmeta.level;
    const source = origin?.source ?? target?.source ?? 'local';
    const originSong = origin?.song ?? target?.song;
    const lock = origin?.saveTarget;
    const inPlaceSongId =
      lock?.songId ?? (source === 'local' ? (origin?.songId ?? target?.songId) : undefined);
    const inPlaceDiffName = lock?.diffName ?? origin?.diffName ?? target?.diffName;

    try {
      const baseSong: SongItem = originSong ?? {
        type: 'song',
        id: origin?.songId ?? target?.songId ?? generateId('song'),
        title: currentChart.metadata.title || 'Untitled',
        artist: currentChart.metadata.artist || 'Unknown',
        bpm: currentChart.metadata.bpm || 120,
        cover: currentChart.metadata.jacket || '',
        accentColor: target?.accentColor || currentChart.metadata.noteColor || '#a855f7',
        audio: currentAudioRefRef.current || '',
        basePath: '',
        difficulties: [],
        source,
      };
      const metaTitle = (currentChart.metadata.title ?? '').trim() || baseSong.title || 'Untitled';
      const metaArtist =
        currentChart.metadata.artist !== undefined ? currentChart.metadata.artist.trim() : baseSong.artist;
      const metaBpm =
        typeof currentChart.metadata.bpm === 'number' &&
        Number.isFinite(currentChart.metadata.bpm) &&
        currentChart.metadata.bpm > 0
          ? currentChart.metadata.bpm
          : baseSong.bpm;
      const metaAccent =
        currentChart.metadata.bgScheme?.accentColor ||
        currentChart.metadata.noteColor ||
        baseSong.accentColor;

      const mediaSong: SongItem = {
        ...baseSong,
        title: metaTitle,
        artist: metaArtist,
        bpm: metaBpm,
        accentColor: metaAccent,
        audio: currentAudioRefRef.current || baseSong.audio,
        cover: currentChart.metadata.jacket || baseSong.cover,
        bgImage: editorMediaRef.current.bgImage ?? baseSong.bgImage,
        bgVideo: editorMediaRef.current.bgVideo ?? baseSong.bgVideo,
        storyboard: editorMediaRef.current.storyboard ?? baseSong.storyboard,
      };

      let curIdx = origin?.selectedDiffIndex ?? target?.selectedDiffIndex ?? -1;
      if (inPlaceSongId && inPlaceDiffName) {
        const found = mediaSong.difficulties.findIndex((d) => d.name === inPlaceDiffName);
        if (found >= 0) curIdx = found;
      }
      const isAppend = curIdx < 0 || curIdx >= mediaSong.difficulties.length;
      const liveIdx = isAppend ? mediaSong.difficulties.length : curIdx;

      const saveSong: SongItem = {
        ...mediaSong,
        difficulties: isAppend
          ? [...mediaSong.difficulties, { name, level, chartFile: '' }]
          : mediaSong.difficulties.map((d, i) => (i === curIdx ? { ...d, name, level } : d)),
      };
      const chartJson: Record<number, string> = { [liveIdx]: json };
      for (let i = 0; i < mediaSong.difficulties.length; i++) {
        if (i === curIdx) continue;
        if (mediaSong.difficulties[i].chartFile.startsWith('idb://')) continue;
        try {
          chartJson[i] = JSON.stringify(await loadChartForDifficulty(mediaSong, i));
        } catch {
          // ignore
        }
      }

      const materialized = await materializeSong(saveSong, {
        audio: customAudioFileRef.current ?? undefined,
        chartJson,
      });
      const liveEntry =
        materialized.difficulties.find((d) => d.name === name) ??
        materialized.difficulties[liveIdx] ??
        materialized.difficulties[materialized.difficulties.length - 1];
      if (!liveEntry?.chartFile) throw new Error(t('editor.chartNotSavedToLibrary'));

      const mediaPatch: Partial<SongItem> = {
        title: metaTitle,
        artist: metaArtist,
        bpm: metaBpm,
        accentColor: metaAccent,
      };
      if (materialized.audio) mediaPatch.audio = materialized.audio;
      if (materialized.cover) mediaPatch.cover = materialized.cover;
      if (materialized.bgImage) mediaPatch.bgImage = materialized.bgImage;
      if (materialized.bgVideo) mediaPatch.bgVideo = materialized.bgVideo;
      if (materialized.storyboard) mediaPatch.storyboard = materialized.storyboard;
      if (materialized.assets) mediaPatch.assets = materialized.assets;

      const existingLocal = inPlaceSongId ? await findSongById(inPlaceSongId) : null;
      let savedSongId: string;
      let savedPath: string | null = null;

      if (inPlaceSongId && existingLocal) {
        const matchedName =
          existingLocal.difficulties.find((d) => d.name === (inPlaceDiffName ?? name))?.name;
        if (matchedName) {
          await updateDifficultyOfSong(inPlaceSongId, matchedName, {
            chartFile: liveEntry.chartFile,
            name,
            level,
            noteCount,
          });
        } else {
          await addDifficultyToSong(inPlaceSongId, {
            name,
            level,
            chartFile: liveEntry.chartFile,
            noteCount,
          });
        }
        await updateSongById(inPlaceSongId, mediaPatch);
        savedSongId = inPlaceSongId;
        const albumTitle = await findAlbumTitleForSong(inPlaceSongId);
        if (albumTitle) savedPath = `/${albumTitle}`;
      } else {
        const EDITOR_ALBUM_ID = 'editor';
        await ensureAlbumById(EDITOR_ALBUM_ID, 'Editor', '#a855f7');
        const originKey = origin?.songId ?? target?.songId;
        savedSongId = originKey ? `editor-${source}-${originKey}` : generateId('song');
        await upsertSongInAlbum(EDITOR_ALBUM_ID, {
          ...materialized,
          ...mediaPatch,
          id: savedSongId,
          onlineId: baseSong.onlineId ?? originKey,
          source: 'local',
        });
        savedPath = '/Editor';
      }

      const savedSong = await findSongById(savedSongId);
      const runtimeSong = savedSong ? resolveSongRefsForRuntime(savedSong) : undefined;
      const nextOrigin: ChartOrigin = {
        source: 'local',
        albumId: origin?.albumId ?? null,
        songId: savedSongId,
        song: runtimeSong,
        chartFile: liveEntry.chartFile,
        diffName: name,
        selectedDiffIndex: liveIdx,
        saveTarget: { albumId: origin?.albumId ?? '', songId: savedSongId, diffName: name },
      };
      chartOriginRef.current = nextOrigin;
      setEditorTarget({
        mode: 'edit',
        albumId: nextOrigin.albumId,
        songId: savedSongId,
        songTitle: savedSong?.title ?? baseSong.title,
        songArtist: savedSong?.artist ?? baseSong.artist,
        bpm: savedSong?.bpm ?? baseSong.bpm,
        accentColor: savedSong?.accentColor,
        source: 'local',
        chartFile: liveEntry.chartFile,
        diffName: name,
        audio: runtimeSong?.audio ?? savedSong?.audio,
        storyboard: runtimeSong?.storyboard ?? savedSong?.storyboard,
        selectedDiffIndex: liveIdx,
        difficultiesCount: savedSong?.difficulties.length ?? 1,
        song: runtimeSong,
      });

      clearHighScore(getScoreKey(savedSongId, 'local'), inPlaceDiffName ?? name);
      showAppToast(savedPath ? t('fab.savedTo', { path: savedPath }) : t('fab.saved'));
      await markChartPersisted(json);
      return true;
    } catch (err) {
      console.error(err);
      showAppToast(t('editor.saveFailed'));
      return false;
    }
  }, [currentChart, editorTarget, t, showAppToast, markChartPersisted, chartOriginRef, currentAudioRefRef, editorMediaRef, customAudioFileRef, setEditorTarget]);

  const confirmUnsavedBeforeAction = useCallback(async (kind: 'import' | 'exit'): Promise<boolean> => {
    if (!editorActiveRef.current || !editorDirtyRef.current) return true;
    if (exportChartJson(currentChartRef.current) === editorBaselineJsonRef.current) {
      editorDirtyRef.current = false;
      return true;
    }
    const leaveAction: ConfirmAction = kind === 'exit'
      ? { value: 'resume', label: t('editor.unsavedKeepInMemory'), tone: 'danger' }
      : { value: 'discard', label: t('editor.unsavedDiscard'), tone: 'danger' };
    const choice = await askEditorDialog({
      title: t('editor.unsavedTitle'),
      message: t('editor.unsavedMsg'),
      actions: [
        { value: 'save', label: t('editor.unsavedSave'), tone: 'primary' },
        { value: 'exportJson', label: t('editor.unsavedExportJson') },
        { value: 'exportZip', label: t('editor.unsavedExportZip') },
        leaveAction,
        { value: 'cancel', label: t('common.cancel') },
      ],
    });
    if (choice === 'cancel') return false;
    if (choice === 'save') return handleSaveChartToLocal();
    if (choice === 'resume') return true;
    const json = exportChartJson(currentChartRef.current);
    if (choice === 'exportJson' || choice === 'exportZip') {
      try {
        if (choice === 'exportJson') await handleExportEditorJson(json);
        else await handleExportEditorZip(json);
        return true;
      } catch (err) {
        console.error('导出未保存谱面失败', err);
        showAppToast(t('editor.saveFailed'));
        return false;
      }
    }
    await clearEditorDraft().catch((err) => console.warn('清除自动暂存失败', err));
    editorDirtyRef.current = false;
    return true;
  }, [askEditorDialog, t, handleSaveChartToLocal, handleExportEditorJson, handleExportEditorZip, showAppToast, editorActiveRef, editorBaselineJsonRef, editorDirtyRef, currentChartRef]);

  const loadEditorAudioFile = useCallback(async (file: File) => {
    await globalAudio.loadAudioFile(file);
    setHasCustomAudio(true);
    customAudioFileRef.current = file;
    setCurrentChart((prev) => {
      if (!prev.metadata.synthScoreId) return prev;
      const { synthScoreId: _omit, ...rest } = prev.metadata;
      return { ...prev, metadata: rest };
    }, { infer: false });
    try {
      currentAudioRefRef.current = await storeFile(file);
    } catch (err) {
      console.error('保存音频失败', err);
    }
  }, [setCurrentChart, setHasCustomAudio, customAudioFileRef, currentAudioRefRef]);

  const applyImportedChart = useCallback(async (
    chart: ChartData,
    audioFile?: File | null,
  ) => {
    if (audioFile) await loadEditorAudioFile(audioFile);
    let mode: 'new' | 'overwrite' = 'overwrite';
    if (hasBoundChartOrigin(chartOriginRef.current)) {
      const choice = await askEditorDialog({
        title: t('editor.importChartChoiceTitle'),
        message: t('editor.importChartChoiceMsg'),
        actions: [
          { value: 'new', label: t('editor.importAsNewChart'), tone: 'primary' },
          { value: 'overwrite', label: t('editor.importOverwriteCurrent'), tone: 'danger' },
          { value: 'cancel', label: t('common.cancel') },
        ],
      });
      if (choice === 'cancel') return;
      mode = choice === 'new' ? 'new' : 'overwrite';
    }
    if (mode === 'new') {
      const nextOrigin: ChartOrigin = { source: 'local', selectedDiffIndex: -1 };
      chartOriginRef.current = nextOrigin;
      setEditorTarget(originToInfo(nextOrigin));
      setBgMedia(undefined);
      setStoryUrl(undefined);
      editorMediaRef.current = {};
    }
    setCurrentChart(chart, { reset: true, labelKey: 'editor.historyImport' });
  }, [askEditorDialog, loadEditorAudioFile, originToInfo, setCurrentChart, t, chartOriginRef, setEditorTarget, setBgMedia, setStoryUrl, editorMediaRef]);

  const [detectingBpm, setDetectingBpm] = useState(false);
  const detectingBpmRef = useRef(false);
  const [generatingBrainwave, setGeneratingBrainwave] = useState(false);
  const [brainwaveProgress, setBrainwaveProgress] = useState<number | null>(null);
  const generatingBrainwaveRef = useRef(false);

  const runAutoDetectBpm = useCallback(async () => {
    if (detectingBpmRef.current) return;
    const buffer = globalAudio.getBgmBuffer();
    if (!buffer) {
      showAppToast(t('editor.bpmDetectNoAudio'));
      return;
    }
    detectingBpmRef.current = true;
    setDetectingBpm(true);
    showAppToast(t('editor.bpmDetecting'));
    let res;
    try {
      res = await detectBpmTimelineAsync(buffer);
    } catch (err) {
      console.error('BPM 自动测量失败', err);
      showAppToast(t('editor.bpmDetectFailed'));
      return;
    } finally {
      detectingBpmRef.current = false;
      setDetectingBpm(false);
    }
    if (!editorActiveRef.current) return;
    const previewItems = res.bpmlist
      .slice(0, 6)
      .map((p) => `${p.beat} → ${p.bpm} BPM`);
    if (res.bpmlist.length > 6) previewItems.push(`… (+${res.bpmlist.length - 6})`);
    const choice = await askEditorDialog({
      title: t('editor.bpmDetectResultTitle'),
      message: t('editor.bpmDetectResultSummary', {
        bpm: String(res.baseBpm),
        offset: (res.offsetMs / 1000).toFixed(3),
        confidence: String(Math.round(res.confidence * 100)),
        count: String(res.bpmlist.length),
        preview: previewItems.join('\n'),
      }),
      actions: [
        { value: 'apply', label: t('editor.bpmDetectApply'), tone: 'primary' },
        { value: 'cancel', label: t('common.cancel') },
      ],
    });
    if (choice !== 'apply') return;
    const extraPoints = res.bpmlist.filter((p) => p.beat > 0);
    setCurrentChart((prev) => ({
      ...prev,
      metadata: {
        ...prev.metadata,
        bpm: res.baseBpm,
        offset: Math.round((res.offsetMs / 1000) * 1000) / 1000,
        bpmlist: extraPoints.length > 0 ? extraPoints : undefined,
      },
    }), { labelKey: 'editor.historyBpmDetect' });
    showAppToast(t('editor.bpmDetectApplied'));
  }, [askEditorDialog, editorActiveRef, setCurrentChart, showAppToast, t]);

  const promptAutoDetectBpmIfEligible = useCallback(async (notesCount?: number) => {
    if ((notesCount ?? currentChartRef.current.notes.length) > 0 || !globalAudio.getBgmBuffer()) return;
    const choice = await askEditorDialog({
      title: t('editor.bpmDetectAskTitle'),
      message: t('editor.bpmDetectAskMsg'),
      actions: [
        { value: 'detect', label: t('editor.bpmDetectStart'), tone: 'primary' },
        { value: 'cancel', label: t('common.cancel') },
      ],
    });
    if (choice === 'detect') await runAutoDetectBpm();
  }, [askEditorDialog, currentChartRef, runAutoDetectBpm, t]);
  promptAutoDetectBpmRef.current = promptAutoDetectBpmIfEligible;

  const handleEditorImportFile = useCallback(async (file: File) => {
    const zip = await looksLikeZip(file);
    if (!zip && isLms1File(file)) {
      await loadEditorAudioFile(normalizeLms1File(file));
      showAppToast(t('editor.importSynthScore', { name: file.name }));
      return;
    }
    if (!zip && isAudioImportFile(file)) {
      await loadEditorAudioFile(file);
      if (currentChartRef.current.notes.length === 0 && globalAudio.getBgmBuffer()) {
        void promptAutoDetectBpmIfEligible(0);
      }
      return;
    }
    if (!zip && !/\.json$/i.test(file.name) && !isLc1File(file) && file.type !== 'application/json') {
      throw new Error(t('editor.importUnsupportedFile'));
    }
    if (!(await confirmUnsavedBeforeAction('import'))) return;

    if (zip) {
      let inspection;
      try {
        inspection = await inspectZip(file);
      } catch (err) {
        console.error('读取 zip 失败', err);
        throw new Error(t('editor.importZipReadFailed'));
      }
      if (inspection.candidates.length === 0) throw new Error(t('editor.importZipNoChart'));
      const choice = await askEditorDialog({
        title: t('editor.importZipSelectTitle'),
        message: t('editor.importZipSelectMsg'),
        actions: [
          ...inspection.candidates.map((c, i) => ({
            value: String(i),
            label: [c.label, c.audioName].filter(Boolean).join(' · '),
            tone: 'ghost' as const,
          })),
          { value: 'cancel', label: t('common.cancel') },
        ],
      });
      if (choice === 'cancel') return;
      const candidate = inspection.candidates[Number(choice)];
      if (!candidate) return;
      const chartText = new TextDecoder().decode(candidate.chartData);
      const importedChart = /\.lc1$/i.test(candidate.chartPath) || isLc1Text(chartText)
        ? decodeLc1Chart(chartText)
        : chartText;
      const res = parseAndValidateChart(importedChart);
      if (!res.valid || !res.chart) throw new Error(res.error || t('editor.fileParseError'));
      const isCandidateLms1 = /\.lms1$/i.test(candidate.audioName || '');
      const audioFile = candidate.audioData
        ? new File(
            [candidate.audioData as unknown as BlobPart],
            candidate.audioName || (isCandidateLms1 ? 'score.lms1' : 'audio'),
            {
              type: isCandidateLms1
                ? LMS1_MIME
                : isAudioImportFile(new File([], candidate.audioName || 'audio'))
                  ? `audio/${candidate.audioName?.split('.').pop()}`
                  : 'audio/mpeg',
            },
          )
        : undefined;
      await applyImportedChart(res.chart, audioFile);
      return;
    }

    const rawText = await file.text();
    const chartInput = isLc1File(file) || isLc1Text(rawText) ? decodeLc1Chart(rawText) : rawText;
    const res = parseAndValidateChart(chartInput);
    if (!res.valid || !res.chart) throw new Error(res.error || t('editor.fileParseError'));
    await applyImportedChart(res.chart);
  }, [applyImportedChart, askEditorDialog, confirmUnsavedBeforeAction, currentChartRef, loadEditorAudioFile, promptAutoDetectBpmIfEligible, showAppToast, t]);

  const handleGenerateBrainwave = useCallback(async (
    req: Omit<BrainwaveOptions, 'layerId'> & { replaceInRange: boolean },
  ): Promise<BrainwaveResolvedSummary | null> => {
    if (generatingBrainwaveRef.current) return null;
    const buffer = globalAudio.getBgmBuffer();
    if (!buffer) {
      showAppToast(t('editor.brainwave.noAudio'));
      return null;
    }

    const initialChart = currentChartRef.current;
    const isDefaultTiming =
      initialChart.notes.length === 0 &&
      initialChart.metadata.bpm === 120 &&
      (initialChart.metadata.offset || 0) === 0 &&
      (!initialChart.metadata.bpmlist || initialChart.metadata.bpmlist.length === 0);

    if (isDefaultTiming) {
      const choice = await askEditorDialog({
        title: t('editor.brainwave.askBpmTitle'),
        message: t('editor.brainwave.askBpmMsg'),
        actions: [
          { value: 'detect', label: t('editor.brainwave.askBpmDetect'), tone: 'primary' },
          { value: 'continue', label: t('editor.brainwave.askBpmContinue') },
          { value: 'cancel', label: t('common.cancel') },
        ],
      });
      if (choice === 'cancel') return null;
      if (choice === 'detect') {
        await runAutoDetectBpm();
        if (!editorActiveRef.current) return null;
      }
    }

    generatingBrainwaveRef.current = true;
    setGeneratingBrainwave(true);
    setBrainwaveProgress(0);
    const startedAt = Date.now();
    let truncatedByMaxDuration = false;
    try {
      const latestChart = currentChartRef.current;
      const bwLayersCount = (latestChart.layers ?? []).filter((l) => l.id.startsWith('bw-')).length;
      const seqSuffix = Math.floor(bwLayersCount / ((req.stemMode ?? 'auto') === 'auto' ? 2 : 1)) + 1;
      const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const layerIds = {
        combined: `bw-${token}-c`,
        melody: `bw-${token}-m`,
        drums: `bw-${token}-d`,
      };

      const startSec = beatToSecondsMultiBpm(
        req.startBeat,
        latestChart.metadata.bpm,
        latestChart.metadata.offset || 0,
        latestChart.metadata.bpmlist,
      );
      const endSec = beatToSecondsMultiBpm(
        req.endBeat,
        latestChart.metadata.bpm,
        latestChart.metadata.offset || 0,
        latestChart.metadata.bpmlist,
      );
      let effectiveEndBeat = req.endBeat;
      if (endSec - startSec > MAX_BRAINWAVE_DURATION_SEC) {
        effectiveEndBeat = Math.max(
          req.startBeat + 0.5,
          Math.round(
            secondsToBeatMultiBpm(
              startSec + MAX_BRAINWAVE_DURATION_SEC,
              latestChart.metadata.bpm,
              latestChart.metadata.offset || 0,
              latestChart.metadata.bpmlist,
            ) * 1000,
          ) / 1000,
        );
        truncatedByMaxDuration = true;
        showAppToast(t('editor.brainwave.rangeTooLongToast'));
      }

      const res = await generateBrainwaveChartAsync(
        buffer,
        latestChart.metadata,
        {
          ...req,
          endBeat: effectiveEndBeat,
          layerIds,
        },
        (pct) => {
          if (editorActiveRef.current) setBrainwaveProgress(pct);
        },
      );
      if (!editorActiveRef.current) return null;

      const createdLayers: Array<{ id: string; name: string }> = [];
      for (const role of res.summary.createdLayerRoles) {
        if (role === 'melody') {
          createdLayers.push({ id: layerIds.melody, name: `${t('editor.brainwave.layerMelodyPrefix')} #${seqSuffix}` });
        } else if (role === 'drums') {
          createdLayers.push({ id: layerIds.drums, name: `${t('editor.brainwave.layerDrumsPrefix')} #${seqSuffix}` });
        } else {
          createdLayers.push({ id: layerIds.combined, name: `${t('editor.brainwave.layerPrefix')} #${seqSuffix}` });
        }
      }

      setCurrentChart((prev) => {
        const baseNotes = req.replaceInRange
          ? prev.notes.filter(
              (n) => n.beat < res.summary.startBeat - 1e-4 || n.beat > res.summary.endBeat + 1e-4,
            )
          : prev.notes;
        const mergedNotes = [...baseNotes, ...res.notes].sort((a, b) => a.beat - b.beat);
        const nextLayers = [...(prev.layers ?? []), ...createdLayers];
        return {
          ...prev,
          layers: nextLayers,
          notes: mergedNotes,
        };
      }, { labelKey: 'editor.historyBrainwave' });

      if (!truncatedByMaxDuration || Date.now() - startedAt >= 2000) {
        showAppToast(
          t('editor.brainwave.doneToast', {
            count: String(res.summary.playableCount),
            lv: String(res.summary.difficulty),
          }),
        );
      }
      return res.summary;
    } catch (err) {
      console.error('脑电波写谱失败', err);
      showAppToast(t('editor.brainwave.failed'));
      return null;
    } finally {
      generatingBrainwaveRef.current = false;
      setGeneratingBrainwave(false);
      setBrainwaveProgress(null);
    }
  }, [askEditorDialog, currentChartRef, editorActiveRef, runAutoDetectBpm, setCurrentChart, showAppToast, t]);

  const requestExitEditor = useCallback(async () => {
    if (!(await confirmUnsavedBeforeAction('exit'))) return;
    handleReturnToMenu();
  }, [confirmUnsavedBeforeAction, handleReturnToMenu]);

  return {
    handleLaunchChartEditor,
    handleOpenVisualEditor,
    handleAttachEditorMedia,
    handleExportEditorZip,
    handleExportEditorJson,
    handleDetachEditorMedia,
    handleSaveChartToLocal,
    handleEditorImportFile,
    handleAutoDetectBpm: runAutoDetectBpm,
    detectingBpm,
    handleGenerateBrainwave,
    generatingBrainwave,
    brainwaveProgress,
    requestExitEditor,
  };
}
