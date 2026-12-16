/**
 * GameCanvas2D — 2D Canvas 渲染器，用于画质档 'lite' 时替代 Three.js 3D 场景。
 */

import React, { useEffect, useRef } from 'react';
import type { ChartData, JudgementFeedback, SkinImageSet } from '../types/game';
import { layerDistAt, type ChartRuntime, type PreparedNote } from '../utils/chartRuntime';
import type { TimingMarker } from './timingBarShared';
import { globalAudio } from '../audio/AudioManager';
import { timePlaneStore } from '../stores/timePlaneStore';
import { beatGuideStore } from '../stores/beatGuideStore';
import { selectionStore } from '../stores/selectionStore';
import type { QuickCreateDelta } from '../systems/quickCreate';
import { createFrameGate } from '../utils/frameLimiter';
import { createThumbnailCanvas, drawThumbnailSource, setCanvasThumbnailCapturer } from '../utils/canvasCapture';
import { qualityStore } from '../stores/qualityStore';
import {
  fitCameraDistance2D,
  projectInto2D,
  worldAtDepth2D,
} from '../shared/perspective2d';
import {
  CAMERA_AXIS_Y,
  JUDGE_Z,
  TAN_HALF_FOV,
  type EditorToolKind,
  type P2,
} from '../renderers/canvas2d/typesAndPools';
import {
  computeTimePlaneFrame2D,
  drawBeatPlaneFill2D,
  updateBeatGuide2D,
  updateTimePlane2D,
} from '../renderers/canvas2d/timePlane2d';
import { createDrawPrimitives, type SkinConfig2D } from '../renderers/canvas2d/drawPrimitives';
import { createHudAndJudgeBar } from '../renderers/canvas2d/drawHudAndJudgeBar';
import { createEngineState2D } from '../renderers/canvas2d/engineState';
import { createRenderFrame2D } from '../renderers/canvas2d/renderFrame2d';
import { createInputAndEditor2D } from '../renderers/canvas2d/inputAndEditor';

export type { EditorToolKind };

export interface GameCanvas2DProps {
  chart: ChartData;
  bgMedia?: { image?: string; video?: string };
  viewportActive?: boolean;
  renderScale?: number;
  isPlaying: boolean;
  isPaused: boolean;
  playSession: number;
  speedMultiplier: number;
  projectionLeadMs: number;
  noteRenderDistance: number;
  noteSizeScale: number;
  autoPlay: boolean;
  onJudgement: (fb: JudgementFeedback) => void;
  onSongEnd: () => void;
  onFirstFrame?: () => void;
  isEditorMode?: boolean;
  activeEditorTool?: EditorToolKind;
  isMultiSelect?: boolean;
  snapSubdivision?: number;
  onApplyQuickCreateDelta?: (delta: QuickCreateDelta) => void;
  gameTime?: number;
  onSelectEditorNote?: (id: string | null) => void;
  onMoveEditorNote?: (id: string, x: number, y: number) => void;
  onMoveEditorNotes?: (positions: Array<{ id: string; x: number; y: number; beat: number }>) => void;
  onPlaceEditorNote?: (x: number, y: number, beat?: number) => void;
  skinImages?: SkinImageSet | null;
  defaultSkinInnerEnabled?: boolean;
  defaultSkinOuterEnabled?: boolean;
  defaultSkinOuterWidth?: number;
  defaultSkinOuterColor?: string;
  defaultSkinOuterAlpha?: number;
  defaultSkinJudgeWidth?: number;
  onRegisterJudgeSink?: (push: ((marker: TimingMarker) => void) | null) => void;
  appFrameTickRef?: React.RefObject<(() => void) | null>;
  threeLoopActiveRef?: React.MutableRefObject<boolean>;
}

function GameCanvas2DImpl(props: GameCanvas2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const resetRef = useRef<((chart: ChartData, startSecOverride?: number) => void) | null>(null);
  const syncChartRef = useRef<((chart: ChartData) => void) | null>(null);
  const ensureLoopRef = useRef<(() => void) | null>(null);
  const prevSessionRef = useRef<number | undefined>(props.playSession);
  const resizeRef = useRef<(() => void) | null>(null);
  const firstFrameReportedRef = useRef(false);

  useEffect(() => {
    if (props.isEditorMode && props.playSession === prevSessionRef.current && syncChartRef.current) {
      syncChartRef.current(props.chart);
    } else {
      const sameSession = prevSessionRef.current === props.playSession;
      prevSessionRef.current = props.playSession;
      /* 同一局内切谱且正在播放：gameTime prop 仍是旧起点，改用实时音频时间
       * 预标记新谱面已过去的音符，避免切谱瞬间批量 Miss。 */
      const liveStart =
        sameSession &&
        !props.isEditorMode &&
        props.isPlaying &&
        !props.isPaused &&
        globalAudio.isRunning()
          ? Math.max(0, globalAudio.getCurrentTime())
          : undefined;
      resetRef.current?.(props.chart, liveStart);
    }
  }, [props.playSession, props.chart, props.isEditorMode]);

  useEffect(() => {
    if (props.viewportActive !== false) {
      ensureLoopRef.current?.();
    }
  }, [props.viewportActive]);

  useEffect(() => {
    resizeRef.current?.();
  }, [props.renderScale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasEl = canvas;
    const desyncDisabled =
      typeof window !== 'undefined' && /[?&]nodesync=1/.test(window.location.search);
    const ctx = canvas.getContext('2d', {
      alpha: false,
      desynchronized: !desyncDisabled,
    });
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    setCanvasThumbnailCapturer((width, height) => {
      const target = createThumbnailCanvas(width, height);
      if (!target) return null;
      try {
        drawThumbnailSource(target.ctx, canvas, target.canvas.width, target.canvas.height, '#080b12');
        return target.canvas.toDataURL('image/png');
      } catch {
        return null;
      }
    });

    const view = { w: 0, h: 0, aspect: 1, cd: 4.96, dpr: 1, pxPerUnit: 0 };
    const renderState = { dirty: true };

    const hud = createHudAndJudgeBar({
      ctx,
      view,
      isEditorMode: () => propsRef.current.isEditorMode,
      onDirty: () => {
        renderState.dirty = true;
      },
    });

    function resize(): void {
      const w = canvas!.clientWidth || window.innerWidth;
      const h = canvas!.clientHeight || window.innerHeight;
      const scale = propsRef.current.renderScale;
      view.dpr = Math.min(
        2,
        Math.max(0.25, typeof scale === 'number' && Number.isFinite(scale) ? scale : 1),
      );
      /* renderScale 相对 CSS 逻辑像素；真实采样比 = view.dpr / devicePixelRatio。
       * 只有 backing store 比物理像素更密时才让浏览器平滑缩小，其余保持最近邻。 */
      const screenDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      canvasEl.style.imageRendering = view.dpr > screenDpr ? 'auto' : 'pixelated';
      const sizeChanged = view.w !== w || view.h !== h;
      view.w = w;
      view.h = h;
      view.aspect = w / h;
      if (sizeChanged) renderState.dirty = true;
      view.cd = fitCameraDistance2D(view.aspect);
      view.pxPerUnit = h / (2 * TAN_HALF_FOV * view.cd);
      const nw = Math.round(w * view.dpr);
      const nh = Math.round(h * view.dpr);
      if (canvas!.width !== nw || canvas!.height !== nh) {
        canvas!.width = nw;
        canvas!.height = nh;
        ctx!.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
        ctx!.imageSmoothingEnabled = false;
        renderState.dirty = true;
      }
    }
    resizeRef.current = resize;

    let viewportDisposed = false;
    const onViewportChanged = () => {
      resize();
      requestAnimationFrame(() => {
        if (!viewportDisposed) resize();
      });
      window.setTimeout(() => {
        if (!viewportDisposed) resize();
      }, 80);
    };
    window.addEventListener('resize', onViewportChanged);
    window.addEventListener('orientationchange', onViewportChanged);
    window.addEventListener('pageshow', onViewportChanged);
    window.addEventListener('focus', onViewportChanged);
    document.addEventListener('visibilitychange', onViewportChanged);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => resize());
      ro.observe(canvas);
    }

    const projectInto = (
      out: P2,
      nx: number,
      ny: number,
      nz: number,
      spawnLimit: number,
    ): boolean => projectInto2D(out, view, nx, ny, nz, spawnLimit);

    const editorDepth2D: {
      layerCurDist: ArrayLike<number>;
      baseSpeed: number;
      rt: ChartRuntime | null;
    } = {
      layerCurDist: [0],
      baseSpeed: 36,
      rt: null,
    };

    const worldAtDepth = (wx: number, wy: number, nz: number): { x: number; y: number } => {
      const res = worldAtDepth2D(view, wx, wy, nz);
      if (!Number.isFinite(res.x) || !Number.isFinite(res.y) || view.cd - nz <= 0) {
        return { x: NaN, y: NaN };
      }
      return res;
    };

    const noteDepth2D = (n: PreparedNote, timeSec: number): number => {
      const li = n.layerIdx ?? 0;
      const rt = editorDepth2D.rt;
      const nd = rt ? layerDistAt(rt, li, timeSec) : (n.scrollDist ?? 0);
      return JUDGE_Z - (nd - (editorDepth2D.layerCurDist[li] ?? 0)) * editorDepth2D.baseSpeed;
    };

    const screenToWorld = (sx: number, sy: number): { x: number; y: number } => {
      const depth = view.cd;
      const ndcX = (2 * sx) / view.w - 1;
      const ndcY = 1 - (2 * sy) / view.h;
      return {
        x: ndcX * TAN_HALF_FOV * view.aspect * depth,
        y: ndcY * TAN_HALF_FOV * depth + CAMERA_AXIS_Y,
      };
    };

    const skin: SkinConfig2D = {
      images: null,
      innerEnabled: true,
      outerEnabled: false,
      outerWidth: 0.05,
      outerColor: '#22d3ee',
      outerAlpha: 1,
      judgeWidth: 0.05,
    };

    let tpPointerWorld: { x: number; y: number } | null = null;

    const prims = createDrawPrimitives({
      ctx,
      view,
      skin,
      projectInto,
      getGameState: () => engineRef.game,
      getProjectionLeadMs: () => propsRef.current.projectionLeadMs,
      landingOffOf2DInto: (n, out) => engineRef.landingOffOf2DInto(n, out),
    });

    const engineRef: ReturnType<typeof createEngineState2D> = createEngineState2D({
      getProps: () => propsRef.current,
      renderState,
      firstFrameReportedRef,
      clearJudgeMarks: hud.clearJudgeMarks,
      screenToWorld,
      spawnBurst: prims.spawnBurst,
      getHandleEditorDown: () => inputEditorRef.handleEditorDown,
    });
    resetRef.current = engineRef.resetGame;
    syncChartRef.current = engineRef.syncEditorChart;

    const inputEditorRef: ReturnType<typeof createInputAndEditor2D> = createInputAndEditor2D({
      getProps: () => propsRef.current,
      getChartAndNotes: () => ({ chart: engineRef.game.chart, notes: engineRef.game.notes }),
      noteById: engineRef.noteById,
      renderState,
      pendingMoves: engineRef.pendingMoves,
      setTpPointerWorld: (pt) => {
        tpPointerWorld = pt;
      },
      screenToWorld,
      worldAtDepth,
      getCameraZ: () => view.cd,
      noteDepth2D,
      layerIdxOf2D: engineRef.layerIdxOf2D,
      offOf2D: engineRef.offOf2D,
      layerOffAtIdx2D: engineRef.layerOffAtIdx2D,
      handleTapInput: engineRef.handleTapInput,
      handleReleaseInput: engineRef.handleReleaseInput,
      recordMoveSample: engineRef.recordMoveSample,
    });

    const render = createRenderFrame2D({
      ctx,
      view,
      getGame: () => engineRef.game,
      getProps: () => propsRef.current,
      editorDepth2D,
      noteById: engineRef.noteById,
      getTpPointerWorld: () => tpPointerWorld,
      processEvents: engineRef.processEvents,
      processAllNotes: engineRef.processAllNotes,
      tickBgTransition: engineRef.tickBgTransition,
      drawBackground: prims.drawBackground,
      drawTunnel: prims.drawTunnel,
      renderWindow: engineRef.renderWindow,
      layerIdxOf2D: engineRef.layerIdxOf2D,
      offOf2D: engineRef.offOf2D,
      getAllSlideNodes: engineRef.getAllSlideNodes,
      noteZPos: engineRef.noteZPos,
      projectInto,
      getSlideRt: engineRef.getSlideRt,
      drawPipeCurve: prims.drawPipeCurve,
      drawPipeCap: prims.drawPipeCap,
      drawProjection: prims.drawProjection,
      drawJudgePlane: prims.drawJudgePlane,
      computeTimePlaneFrame2D: (curTime) =>
        computeTimePlaneFrame2D({
          isEditorMode: propsRef.current.isEditorMode,
          chart: engineRef.game.chart,
          rt: engineRef.game.runtime,
          snapSubdivision: propsRef.current.snapSubdivision,
          curTime,
          layerCurDist: editorDepth2D.layerCurDist,
          baseSpeed: editorDepth2D.baseSpeed,
          viewCd: view.cd,
        }),
      updateBeatGuide2D: (frame) => updateBeatGuide2D(ctx, projectInto, frame),
      updateTimePlane2D: (frame) =>
        updateTimePlane2D({
          ctx,
          projectInto,
          isEditorMode: propsRef.current.isEditorMode,
          activeEditorTool: propsRef.current.activeEditorTool,
          viewW: view.w,
          viewH: view.h,
          tpPointerWorld,
          frame,
        }),
      drawTap: prims.drawTap,
      drawTouch: prims.drawTouch,
      drawSlideNode: prims.drawSlideNode,
      noteDepth2D,
      drawBeatPlaneFill2D: (gz, color) => drawBeatPlaneFill2D(ctx, projectInto, gz, color),
      drawEditorSelection: prims.drawEditorSelection,
      drawBursts: prims.drawBursts,
      drawHudShade: hud.drawHudShade,
      drawJudgeBar: hud.drawJudgeBar,
    });

    resize();
    const unbindInput = inputEditorRef.bindInput(canvas);
    engineRef.resetGame(propsRef.current.chart);
    propsRef.current.onRegisterJudgeSink?.(hud.pushJudgeMark);

    const unsubscribeTp = timePlaneStore.subscribe(() => {
      renderState.dirty = true;
    });
    const unsubscribeBg = beatGuideStore.subscribe(() => {
      renderState.dirty = true;
    });

    let raf = 0;
    let lastRenderedTime = Number.NaN;
    let lastRenderedSelection: string | null = null;
    let lastRenderedMode = '';
    let lastRenderedSpeed = Number.NaN;
    const frameGate = createFrameGate();

    function loop(): void {
      raf = 0;
      const p = propsRef.current;
      const renderDirty = renderState.dirty;
      const modeTag = p.isPlaying
        ? 'play'
        : p.isPaused
          ? 'pause'
          : p.isEditorMode
            ? 'edit'
            : 'idle';
      if (p.viewportActive === false) {
        if (p.threeLoopActiveRef) p.threeLoopActiveRef.current = false;
        if (timePlaneStore.getSnapshot().previewBeat !== null) timePlaneStore.setPreview(null);
        return;
      }
      p.appFrameTickRef?.current?.();
      if (!frameGate(performance.now(), qualityStore.getSnapshot().maxFps)) {
        raf = requestAnimationFrame(loop);
        return;
      }
      engineRef.game.autoPlay = p.autoPlay;
      engineRef.game.speedMul = p.speedMultiplier;
      engineRef.game.renderDist = p.noteRenderDistance;
      engineRef.game.sizeScale = p.noteSizeScale;
      skin.images = p.skinImages ?? null;
      skin.innerEnabled = p.defaultSkinInnerEnabled ?? true;
      skin.outerEnabled = p.defaultSkinOuterEnabled ?? false;
      skin.outerWidth = p.defaultSkinOuterWidth ?? 0.05;
      skin.outerColor = p.defaultSkinOuterColor ?? '#22d3ee';
      skin.outerAlpha = p.defaultSkinOuterAlpha ?? 1;
      skin.judgeWidth = p.defaultSkinJudgeWidth ?? 0.02;

      let needRender = false;
      let timeSource: number;
      const running = globalAudio.isRunning();
      if (p.isEditorMode) {
        timeSource = p.isPlaying && running ? globalAudio.getCurrentTime() : (p.gameTime ?? 0);
      } else {
        timeSource = p.isPlaying
          ? running
            ? globalAudio.getCurrentTime()
            : (p.gameTime ?? 0)
          : engineRef.game.curTime;
      }

      if (p.isPlaying) {
        needRender = true;
      } else if (timeSource !== lastRenderedTime) {
        needRender = true;
      } else if (selectionStore.getSnapshot().focus !== lastRenderedSelection) {
        needRender = true;
      } else if (renderDirty) {
        needRender = true;
      } else if (modeTag !== lastRenderedMode) {
        needRender = true;
      } else if (p.speedMultiplier !== lastRenderedSpeed) {
        needRender = true;
      } else if (hud.hasActiveJudgeMarks()) {
        needRender = true;
      }

      if (needRender) {
        engineRef.game.curTime = timeSource;
        lastRenderedTime = timeSource;
        lastRenderedSelection = selectionStore.getSnapshot().focus;
        lastRenderedMode = modeTag;
        lastRenderedSpeed = p.speedMultiplier;
        renderState.dirty = false;
        if (p.isPlaying) engineRef.flushPointerMoves();
        render();
        if (!firstFrameReportedRef.current) {
          firstFrameReportedRef.current = true;
          p.onFirstFrame?.();
        }
      }
      raf = requestAnimationFrame(loop);
    }
    const ensureLoop = () => {
      if (viewportDisposed || raf !== 0) return;
      if (propsRef.current.viewportActive === false) return;
      if (propsRef.current.threeLoopActiveRef) propsRef.current.threeLoopActiveRef.current = true;
      raf = requestAnimationFrame(loop);
    };
    ensureLoopRef.current = ensureLoop;
    ensureLoop();

    return () => {
      viewportDisposed = true;
      if (propsRef.current.threeLoopActiveRef) propsRef.current.threeLoopActiveRef.current = false;
      setCanvasThumbnailCapturer(null);
      cancelAnimationFrame(raf);
      raf = 0;
      ensureLoopRef.current = null;
      syncChartRef.current = null;
      engineRef.setBgMedia2D(null);
      unsubscribeTp();
      unsubscribeBg();
      unbindInput();
      propsRef.current.onRegisterJudgeSink?.(null);
      window.removeEventListener('resize', onViewportChanged);
      window.removeEventListener('orientationchange', onViewportChanged);
      window.removeEventListener('pageshow', onViewportChanged);
      window.removeEventListener('focus', onViewportChanged);
      document.removeEventListener('visibilitychange', onViewportChanged);
      if (ro) ro.disconnect();
      resetRef.current = null;
      resizeRef.current = null;
      timePlaneStore.setPreview(null);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none"
      data-renderer="2d"
    />
  );
}

const areProps2DEqual = (prev: GameCanvas2DProps, next: GameCanvas2DProps): boolean => {
  if (prev.isPlaying !== next.isPlaying || prev.isPaused !== next.isPaused) return false;
  const playing = next.isPlaying && !next.isPaused;
  for (const key of Object.keys(next) as Array<keyof GameCanvas2DProps>) {
    if (playing && key === 'gameTime') continue;
    if (prev[key] !== next[key]) return false;
  }
  return true;
};

export const GameCanvas2D = React.memo(GameCanvas2DImpl, areProps2DEqual);
