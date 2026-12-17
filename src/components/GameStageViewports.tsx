import React, { lazy, Suspense } from 'react';
import type { useQuality } from '../stores/qualityStore';
import { useBgTheme } from '../stores/themeStore';
import { resolveStageBgMode } from '../renderers/three/stageBg/types';
import type { ChartData, GameStats, JudgementFeedback, SkinImageSet, SkinTextureSet } from '../types/game';
import { beatToSecondsMultiBpm } from '../utils/beatTime';
import { buildLayerTree, layerOffsetAt } from '../utils/layers';
import type { createPointerBridge } from '../utils/storyboardPointerBridge';
import { StoryboardHost, type StoryboardHostHandle } from './StoryboardHost';
import { LoadingCard } from './AsyncFeedback';
import { importWithRetry } from '../utils/lazyWithRetry';
import type { TimingMarker } from './TimingBar';
import type { EditorTool, MarqueeMode, QuickCreateDelta } from './VisualChartEditor';

export const loadRenderer3D = (): Promise<typeof import('./GameCanvas')> =>
  importWithRetry(() => import('./GameCanvas'));
export const loadRenderer2D = (): Promise<typeof import('./GameCanvas2D')> =>
  importWithRetry(() => import('./GameCanvas2D'));

const GameCanvas = lazy(() => loadRenderer3D().then((m) => ({ default: m.GameCanvas })));
const GameCanvas2D = lazy(() => loadRenderer2D().then((m) => ({ default: m.GameCanvas2D })));
/* no-ugc 构建不生成编辑器专用 chunk（运行时也不会进入 editor 视图）。 */
// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
const Editor2DCanvas = (import.meta.env.VITE_NO_UGC === 'true'
  ? null
  : lazy(() => importWithRetry(() => import('./Editor2DCanvas')).then((m) => ({ default: m.Editor2DCanvas }))))!;

export interface GameStageViewportsProps {
  quality: ReturnType<typeof useQuality>;
  appFrameTickRef?: React.RefObject<(() => void) | null>;
  threeLoopActiveRef?: React.MutableRefObject<boolean>;
  show3D: boolean;
  show2D: boolean;
  viewportActive: boolean;
  isVisualSettingsMode?: boolean;
  gameState: 'menu' | 'playing' | 'paused' | 'editor';
  editorViewMode: '3d' | '2d';
  editorPreview3D: boolean;
  editorShowWaveform: boolean;
  editorPreviewPlaying: boolean;
  editorChart: ChartData;
  currentChartRef: React.RefObject<ChartData>;
  bgMedia: { image?: string; video?: string } | undefined;
  hasCustomAudio?: boolean;
  disableExtraContent: boolean;
  songId?: string;
  ambientBgRef: React.RefObject<HTMLDivElement | null>;
  storyBgRef: React.RefObject<HTMLDivElement | null>;
  storyOverlayRef: React.RefObject<HTMLDivElement | null>;
  gameViewportRef: React.RefObject<HTMLDivElement | null>;
  gameCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  gameProjectorRef: React.RefObject<((x: number, y: number) => { sx: number; sy: number }) | null>;
  hudLayerRef: React.RefObject<HTMLDivElement | null>;
  storyboardHostRef: React.RefObject<StoryboardHostHandle | null>;
  statsRef: React.RefObject<GameStats>;
  storyboardPointerBridge: ReturnType<typeof createPointerBridge>;
  resolveStoryboardAsset: (relPath: string) => Promise<string>;
  songAssetBase: string;
  songAssets: Record<string, string> | undefined;
  storyUrl: string | undefined;
  onStoryboardReady: () => void;
  gameTime: number;
  speedMultiplier: number;
  editorNoteSpeed: number;
  projectionLeadMs: number;
  noteRenderDistance: number;
  noteSizeScale: number;
  autoPlay: boolean;
  playSession: number;
  effectiveEditorTool: EditorTool;
  effectiveMultiSelect: boolean;
  marqueeMode: MarqueeMode;
  snapSubdivision: number;
  editorVlineCount: number;
  editorPxPerBeat: number;
  placeTargetLayerId: string;
  skinTextures: SkinTextureSet | null;
  skinImages: SkinImageSet | null;
  defaultSkinInnerEnabled: boolean;
  defaultSkinOuterEnabled: boolean;
  defaultSkinOuterWidth: number;
  defaultSkinOuterColor: string;
  defaultSkinOuterAlpha: number;
  defaultSkinJudgeWidth: number;
  onJudgement: (fb: JudgementFeedback) => void;
  onSongEnd: () => void;
  onFirstFrame: () => void;
  onRegisterJudgeSink: (push: ((marker: TimingMarker) => void) | null) => void;
  onSelectEditorNote: (id: string | null) => void;
  onMoveEditorNote: (id: string, x: number, y: number, beat?: number) => void;
  onMoveEditorNotes: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  onPlaceEditorNote: (x: number, y: number, beat?: number, offset?: { x: number; y: number }) => { id: string; x: number; y: number; beat: number } | null;
  onPlaceEditorNoteFromViewport: (x: number, y: number, beat?: number) => { id: string; x: number; y: number; beat: number } | null;
  onApplyQuickCreateDelta: (delta: QuickCreateDelta) => void;
  onSeekBeat: (beat: number, opts?: { snap?: boolean }) => void;
  onStepBeat: (dir: 1 | -1) => void;
  onSelectNotes: (ids: string[] | null) => void;
  onMarqueeSelect: (hitIds: string[], mode: MarqueeMode) => void;
  onEditorWheel: (e: React.WheelEvent) => void;
}

export const GameStageViewports: React.FC<GameStageViewportsProps> = (p) => {
  const { quality, gameState } = p;
  const bgTheme = useBgTheme();
  const isPlaying = gameState === 'playing' || (gameState === 'editor' && p.editorPreviewPlaying);
  const effectiveSpeed = gameState === 'editor' ? p.editorNoteSpeed : p.speedMultiplier;
  const extraBg = gameState === 'editor' || p.disableExtraContent ? undefined : p.bgMedia;
  const hasAuthoredBg = Boolean((!p.disableExtraContent && p.storyUrl) || extraBg?.image || extraBg?.video);
  const stageBgMode = p.show3D
    ? resolveStageBgMode({
        allowDynamicBackground: quality.customDynamicBackground,
        chartDynamicBackgroundToggle: p.editorChart.metadata.effectToggles?.dynamicBg !== false,
        disableExtraContent: p.disableExtraContent,
        hasAuthoredBg,
        hasCustomAudio: Boolean(p.hasCustomAudio),
        selectedTheme: bgTheme,
        synthScoreId: p.editorChart.metadata.synthScoreId,
        songId: p.songId,
      })
    : { kind: 'none' as const };
  const hideDomAmbientBg = p.show3D && (!hasAuthoredBg || stageBgMode.kind === 'story' || stageBgMode.kind === 'theme');

  return (
    <>
      {quality.qualityMode === 'lite' ? (
        <div className="absolute inset-0 bg-[#0e1218] pointer-events-none z-0" />
      ) : (
        <div
          ref={p.ambientBgRef}
          className="absolute inset-0 pointer-events-none opacity-75"
          style={hideDomAmbientBg ? { display: 'none' } : undefined}
        />
      )}

      <div ref={p.storyBgRef} className="absolute inset-0 z-0 pointer-events-none" />

      {p.show3D && (
        <div
          ref={p.gameViewportRef}
          className="absolute inset-0 z-0"
          data-viewport="3d"
          onWheel={p.onEditorWheel}
        >
          <Suspense fallback={<LoadingCard />}>
            <GameCanvas
              chart={p.editorChart}
              ambientBgRef={p.ambientBgRef}
              bgMedia={extraBg}
              hasStoryboard={!p.disableExtraContent && Boolean(p.storyUrl)}
              hasCustomAudio={Boolean(p.hasCustomAudio)}
              projectorRef={p.gameProjectorRef}
              gameCanvasRef={p.gameCanvasRef}
              storyboardBridge={p.storyboardPointerBridge}
              viewportActive={p.viewportActive}
              isPlaying={isPlaying}
              isPaused={gameState === 'paused'}
              gameTime={p.gameTime}
              speedMultiplier={effectiveSpeed}
              projectionLeadMs={p.projectionLeadMs}
              noteRenderDistance={p.noteRenderDistance}
              noteSizeScale={p.noteSizeScale}
              antialias={quality.customAntialias}
              noteGlowStrength={quality.customNoteGlow}
              allowDynamicBackground={quality.customDynamicBackground}
              allowDynamicLighting={quality.customDynamicLighting}
              allowHitEffects={quality.customHitEffects}
              renderScale={quality.customRenderScale}
              autoPlay={p.autoPlay}
              playSession={p.playSession}
              isEditorMode={gameState === 'editor'}
              activeEditorTool={p.effectiveEditorTool}
              isMultiSelect={p.effectiveMultiSelect}
              snapSubdivision={p.snapSubdivision}
              onJudgement={p.onJudgement}
              onSongEnd={p.onSongEnd}
              onFirstFrame={p.onFirstFrame}
              onSelectEditorNote={p.onSelectEditorNote}
              onMoveEditorNote={p.onMoveEditorNote}
              onMoveEditorNotes={p.onMoveEditorNotes}
              onPlaceEditorNote={p.onPlaceEditorNoteFromViewport}
              onApplyQuickCreateDelta={p.onApplyQuickCreateDelta}
              skinTextures={p.skinTextures}
              defaultSkinInnerEnabled={p.defaultSkinInnerEnabled}
              defaultSkinOuterEnabled={p.defaultSkinOuterEnabled}
              defaultSkinOuterWidth={p.defaultSkinOuterWidth}
              defaultSkinOuterColor={p.defaultSkinOuterColor}
              defaultSkinOuterAlpha={p.defaultSkinOuterAlpha}
              defaultSkinJudgeWidth={p.defaultSkinJudgeWidth}
              showTimingBar={gameState === 'playing' || gameState === 'paused'}
              showTimingBackdrop={!p.isVisualSettingsMode}
              onRegisterJudgeSink={p.onRegisterJudgeSink}
              appFrameTickRef={p.appFrameTickRef}
              threeLoopActiveRef={p.threeLoopActiveRef}
              bgTheme={bgTheme}
              disableExtraContent={p.disableExtraContent}
              songId={p.songId}
            />
          </Suspense>
        </div>
      )}

      {p.show2D && (
        <div
          className="absolute inset-0 z-0"
          data-viewport="lite-2d"
          onWheel={gameState === 'editor' ? p.onEditorWheel : undefined}
        >
          <Suspense fallback={<LoadingCard />}>
            <GameCanvas2D
              chart={p.editorChart}
              bgMedia={extraBg}
              viewportActive={p.viewportActive}
              renderScale={quality.customRenderScale}
              isPlaying={isPlaying}
              isPaused={gameState === 'paused'}
              isEditorMode={gameState === 'editor'}
              activeEditorTool={p.effectiveEditorTool}
              isMultiSelect={p.effectiveMultiSelect}
              snapSubdivision={p.snapSubdivision}
              gameTime={p.gameTime}
              playSession={p.playSession}
              speedMultiplier={effectiveSpeed}
              projectionLeadMs={p.projectionLeadMs}
              noteRenderDistance={p.noteRenderDistance}
              noteSizeScale={p.noteSizeScale}
              autoPlay={p.autoPlay}
              onJudgement={p.onJudgement}
              onSongEnd={p.onSongEnd}
              onFirstFrame={p.onFirstFrame}
              onSelectEditorNote={p.onSelectEditorNote}
              onMoveEditorNote={p.onMoveEditorNote}
              onMoveEditorNotes={p.onMoveEditorNotes}
              onPlaceEditorNote={p.onPlaceEditorNoteFromViewport}
              onApplyQuickCreateDelta={p.onApplyQuickCreateDelta}
              skinImages={p.skinImages}
              defaultSkinInnerEnabled={p.defaultSkinInnerEnabled}
              defaultSkinOuterEnabled={p.defaultSkinOuterEnabled}
              defaultSkinOuterWidth={p.defaultSkinOuterWidth}
              defaultSkinOuterColor={p.defaultSkinOuterColor}
              defaultSkinOuterAlpha={p.defaultSkinOuterAlpha}
              defaultSkinJudgeWidth={p.defaultSkinJudgeWidth}
              onRegisterJudgeSink={p.onRegisterJudgeSink}
              appFrameTickRef={p.appFrameTickRef}
              threeLoopActiveRef={p.threeLoopActiveRef}
            />
          </Suspense>
        </div>
      )}

      {import.meta.env.VITE_NO_UGC !== 'true' && gameState === 'editor' && p.editorViewMode === '2d' && (
        <div className="absolute inset-0 z-0" data-viewport="2d">
          <Suspense fallback={<LoadingCard />}>
            <Editor2DCanvas
              chart={p.editorChart}
              gameTime={p.gameTime}
              preview={p.editorPreview3D}
              showWaveform={p.editorShowWaveform}
              isPlaying={p.editorPreviewPlaying}
              snapSubdivision={p.snapSubdivision}
              activeTool={p.effectiveEditorTool}
              isMultiSelect={p.effectiveMultiSelect}
              marqueeMode={p.marqueeMode}
              vlineCount={p.editorVlineCount}
              pxPerBeat={p.editorPxPerBeat}
              onPlaceNote={(x, y, beat) => {
                const tree = buildLayerTree(p.currentChartRef.current);
                const idx = tree.byId[p.placeTargetLayerId] ?? 0;
                const meta = p.currentChartRef.current.metadata;
                const off = layerOffsetAt(tree, idx, beatToSecondsMultiBpm(beat, meta.bpm, meta.offset || 0, meta.bpmlist));
                return p.onPlaceEditorNote(x, y, beat, off);
              }}
              onMoveNote={(id, x, y, beat) => p.onMoveEditorNote(id, x, y, beat)}
              onSelectNote={p.onSelectEditorNote}
              onSeekBeat={p.onSeekBeat}
              onStepBeat={p.onStepBeat}
              onSelectNotes={p.onSelectNotes}
              onMarqueeSelect={p.onMarqueeSelect}
              onMoveNotes={p.onMoveEditorNotes}
              appFrameTickRef={p.appFrameTickRef}
              threeLoopActiveRef={p.threeLoopActiveRef}
            />
          </Suspense>
        </div>
      )}

      <div ref={p.storyOverlayRef} className="absolute inset-0 z-[5] pointer-events-none" />

      {quality.qualityMode !== 'lite' && (
        <StoryboardHost
          ref={p.storyboardHostRef}
          bgSlotRef={p.storyBgRef}
          overlaySlotRef={p.storyOverlayRef}
          gameViewportRef={p.gameViewportRef}
          gameCanvasRef={p.gameCanvasRef}
          hudRef={p.hudLayerRef}
          pointerBridge={p.storyboardPointerBridge}
          resolveAssetUrl={p.resolveStoryboardAsset}
          songAssetBase={p.songAssetBase}
          songAssets={p.songAssets}
          projectorRef={p.gameProjectorRef}
          statsRef={p.statsRef}
          chartRef={p.currentChartRef}
          onReady={p.onStoryboardReady}
          storyUrl={p.disableExtraContent || gameState === 'menu' ? undefined : p.storyUrl}
          playSession={p.playSession}
          playing={gameState === 'playing'}
          paused={gameState === 'paused'}
          viewportActive={gameState !== 'menu'}
        />
      )}
    </>
  );
};
