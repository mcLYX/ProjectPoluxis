import type React from 'react';
import * as THREE from 'three';
import type { ChartData, JudgementType, NoteType, ResolvedEvent } from '../../types/game';
import { NOTE_X_RANGE, NOTE_Y_RANGE } from '../../types/game';
import { globalAudio } from '../../audio/AudioManager';
import { getScrollDistance, secondsToBeatMultiBpm } from '../../utils/beatTime';
import {
  appendVisibleLayerCandidates,
  layerDistAt,
  updateLayerCurDist,
  type ChartRuntime,
  type PreparedNote,
} from '../../utils/chartRuntime';
import { layerOffsetAt, layerOffsetAtInto, applyLayerTransform, unapplyLayerTransform, type LayerTree, type LayerOffset } from '../../utils/layers';
import {
  beatPlaneColor,
  clampPlaneX,
  clampPlaneY,
  normalizePlaceBeat,
  roundCoord,
  shiftMultiDragUnits,
} from '../../utils/editorCoords';
import { WORLD_UNITS_PER_SECOND } from '../../systems/judge';
import { JUDGE_Z, TAP_SIZE } from '../../gameplayConstants';
import type { TouchJudgeEnv, TouchJudgeState } from '../../systems/tapJudge';
import { clearPointerTimeline, type PointerTimeline } from '../../shared/inputTimeline';
import type { SceneGroups } from './sceneGroups';
import { selectionStore } from '../../stores/selectionStore';
import { noteAnchorStore } from '../../stores/noteAnchorStore';
import { playheadStore } from '../../stores/playheadStore';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { beatGuideStore } from '../../stores/beatGuideStore';
import { editorExtrasStore } from '../../stores/editorExtrasStore';
import { liveDragStore } from '../../stores/liveDragStore';
import { snapToGrid } from '../../utils/editorGrid';
import { updatePlacementGrid, type PlacementGridHandle } from './placementGrid';
import {
  DEFAULT_HUD_FONT_PX,
  DRAG_START_THRESHOLD,
  HUD_ANCHOR_PERCENT,
  HUD_SPREAD_PERCENT,
  ZERO_OFF,
  _layerOffTmp,
  _selScreenProj,
  liveMoveResolvedNote,
  selGizmoGeoFor,
  type SlideMeshSet,
  type SlideRt,
} from './canvasHelpers';
import type { SlideNodeSnapshot } from './slideGeometry';
import type { TimePlaneFrame } from './timePlane';
import type { BloomComposerState, ClassicBgState, ShatterSystemItem } from './sceneSetup';
import type { StageBgController } from './stageBg/types';
import { renderNotesFrame } from './renderNotesFrame';
import { renderEffectsAndCommitFrame, type ActiveBurstItem } from './renderEffectsFrame';
import type { TimingBarOverlay } from './timingBarOverlay';

export interface CreateRenderTickDeps {
  lastTickPerfRef: React.MutableRefObject<number>;
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  rendererRef: React.MutableRefObject<THREE.WebGLRenderer | null>;
  containerRectRef: React.MutableRefObject<DOMRect | null>;
  isPlayingRef: React.MutableRefObject<boolean>;
  isPausedRef: React.MutableRefObject<boolean>;
  gameTimeRef: React.MutableRefObject<number>;
  lastTickTimeRef: React.MutableRefObject<number>;
  eventsRef: React.MutableRefObject<ResolvedEvent[]>;
  nextEventIdxRef: React.MutableRefObject<number>;
  runtimeRef: React.MutableRefObject<ChartRuntime>;
  speedRef: React.MutableRefObject<number>;
  editorDepthRef: React.MutableRefObject<{ layerCurDist: ArrayLike<number>; unitPerSecond: number }>;
  isEditorModeRef: React.MutableRefObject<boolean>;
  activeToolRef: React.MutableRefObject<string>;
  resolvedRef: React.MutableRefObject<PreparedNote[]>;
  currentNoteColorRef: React.MutableRefObject<string | null>;
  currentBgRef: React.MutableRefObject<{ gradientStart: string; gradientEnd: string } | null>;
  chartRef: React.MutableRefObject<ChartData>;
  layerTreeRef: React.MutableRefObject<LayerTree | null>;
  layerOffsRef: React.MutableRefObject<LayerOffset[]>;
  eventTextRef: React.MutableRefObject<HTMLDivElement | null>;
  currentTextRef: React.MutableRefObject<{
    text: string;
    endTime: number | null;
    x?: number;
    y?: number;
    fontSize?: number;
    color?: string;
  } | null>;
  lastTextStyleRef: React.MutableRefObject<{
    left: string;
    top: string;
    fs: string;
    color: string;
    op: string;
  }>;
  lastCurTimeRef: React.MutableRefObject<number | null>;
  multiDragUnitsRef: React.MutableRefObject<Array<{ id: string; x: number; y: number; beat: number }> | null>;
  multiDragGrabIdRef: React.MutableRefObject<string | null>;
  multiDragPositionsRef: React.MutableRefObject<Array<{ id: string; x: number; y: number; beat: number }> | null>;
  dragPointerIdRef: React.MutableRefObject<number | null>;
  pointerDownStartRef: React.MutableRefObject<{ x: number; y: number } | null>;
  pointersRef: React.MutableRefObject<
    Map<number, { x: number; y: number; down: boolean; active: boolean; type: string }>
  >;
  isDraggingRef: React.MutableRefObject<boolean>;
  noteIndexRef: React.MutableRefObject<Map<string, PreparedNote>>;
  dragLiveXRef: React.MutableRefObject<number>;
  dragLiveYRef: React.MutableRefObject<number>;
  dragFinalCommitRef: React.MutableRefObject<boolean>;
  onMoveEditorNotesRef: React.MutableRefObject<
    ((positions: Array<{ id: string; x: number; y: number; beat: number }>) => void) | undefined
  >;
  onSelectEditorNoteRef: React.MutableRefObject<((id: string | null) => void) | undefined>;
  onMoveEditorNoteRef: React.MutableRefObject<
    ((id: string, x: number, y: number) => void) | undefined
  >;
  selectionGizmoRef: React.MutableRefObject<THREE.Line | null>;
  speedPointsRef: React.MutableRefObject<Parameters<typeof getScrollDistance>[1]>;
  placementGridRef: React.MutableRefObject<PlacementGridHandle | null>;
  beatPlaneFillRef: React.MutableRefObject<THREE.Mesh | null>;
  sizeScaleRef: React.MutableRefObject<number>;
  multiGizmosRef: React.MutableRefObject<THREE.Line[]>;
  isMultiSelectRef: React.MutableRefObject<boolean>;
  renderDistRef: React.MutableRefObject<number>;
  maxSlideSpanRef: React.MutableRefObject<number>;
  negativeStampRef: React.MutableRefObject<Int32Array | null>;
  negativeCandRef: React.MutableRefObject<Int32Array | null>;
  negativeCandSetRef: React.MutableRefObject<Set<PreparedNote>>;
  negativeFrameRef: React.MutableRefObject<number>;
  lastWindowRef: React.MutableRefObject<{
    firstIdx: number;
    lastIdx: number;
    notes: PreparedNote[] | null;
  }>;
  autoPlayRef: React.MutableRefObject<boolean>;
  judgedNotesRef: React.MutableRefObject<Set<string>>;
  judgeCursorRef: React.MutableRefObject<number>;
  pointerTimelineRef: React.MutableRefObject<PointerTimeline>;
  slideMeshesRef: React.MutableRefObject<Map<string, SlideMeshSet>>;
  noteMeshesRef: React.MutableRefObject<
    Map<string, { group: THREE.Group; projectionGroup: THREE.Group }>
  >;
  slideStateRef: React.MutableRefObject<Map<string, SlideRt>>;
  touchTrackRef: React.MutableRefObject<Map<string, TouchJudgeState>>;
  groupsRef: React.MutableRefObject<SceneGroups | null>;
  defaultSkinInnerEnabledRef: React.MutableRefObject<boolean>;
  defaultSkinOuterEnabledRef: React.MutableRefObject<boolean>;
  defaultSkinOuterColorRef: React.MutableRefObject<string>;
  defaultSkinOuterAlphaRef: React.MutableRefObject<number>;
  projectionLeadRef: React.MutableRefObject<number>;
  noteGlowStrengthRef: React.MutableRefObject<number>;
  effectTogglesRef: React.MutableRefObject<{
    bloom: boolean;
    dynamicBg: boolean;
    projection: boolean;
    gridLines: boolean;
  }>;
  ultraWallsRef: React.MutableRefObject<THREE.Group | null>;
  ultraLightPoolRef: React.MutableRefObject<THREE.PointLight[]>;
  activeBurstsRef: React.MutableRefObject<ActiveBurstItem[]>;
  particleFieldRef: React.MutableRefObject<THREE.Points | null>;
  particleVelRef: React.MutableRefObject<Float32Array | null>;
  classicBgRef: React.MutableRefObject<ClassicBgState | null>;
  stageBgControllerRef: React.MutableRefObject<StageBgController | null>;
  shatterSystemsRef: React.MutableRefObject<ShatterSystemItem[]>;
  bloomComposerRef: React.MutableRefObject<BloomComposerState | null>;
  timingBarOverlayRef: React.MutableRefObject<TimingBarOverlay | null>;
  showTimingBarRef: React.MutableRefObject<boolean>;
  showTimingBackdropRef: React.MutableRefObject<boolean>;
  songEndedRef: React.MutableRefObject<boolean>;
  totalNotesRef: React.MutableRefObject<number>;
  judgedCountRef: React.MutableRefObject<number>;
  lastNoteTimeRef: React.MutableRefObject<number>;
  songEndTimerRef: React.MutableRefObject<number | null>;
  onSongEndRef: React.MutableRefObject<(() => void) | undefined>;
  firstFrameReportedRef: React.MutableRefObject<boolean>;
  onFirstFrameRef: React.MutableRefObject<(() => void) | undefined>;

  rebuildEventState: (upToTime: number) => void;
  handleEvent: (evt: ResolvedEvent, currentTime: number) => void;
  computeTimePlaneFrame: (
    curTime: number,
    layerCurDist: ArrayLike<number>,
    unitPerSecond: number,
  ) => TimePlaneFrame | null;
  updateBeatGuide: (frame: TimePlaneFrame | null) => void;
  updateTimePlanePreview: (frame: TimePlaneFrame | null) => void;
  updatePlaneHintGizmos: (layerCurDist: ArrayLike<number>, unitPerSecond: number) => void;
  pointerAtDepth: (x: number, y: number, z: number) => { x: number; y: number };
  noteDepthAt: (n: PreparedNote, timeSec: number) => number;
  layerIdxOf: (note: PreparedNote) => number;
  offOf: (note: PreparedNote) => LayerOffset;
  layerOffAtIdx: (layerIdx: number, t: number) => LayerOffset;
  landingOffOfInto: (note: PreparedNote, out: LayerOffset) => void;
  retireNoteMeshes: (note: PreparedNote) => void;
  getAllNodesEff: (note: PreparedNote) => SlideNodeSnapshot[];
  processSlide: (note: PreparedNote, curTime: number) => void;
  ensureSlideMeshes: (note: PreparedNote, colorHex: string) => SlideMeshSet | null;
  getSlideRt: (id: string, nodeCount: number) => SlideRt;
  mkTap: (c: string) => THREE.Group;
  mkTouch: (c: string) => THREE.Group;
  mkProj: (type: NoteType, c: string) => THREE.Group;
  acquireNoteEntry?: (type: 'tap' | 'touch', colorHex: string) => { group: THREE.Group; projectionGroup: THREE.Group };
  commitJudgement: (note: PreparedNote, judgement: JudgementType, dtMs: number) => void;
  touchEnv: TouchJudgeEnv<PreparedNote>;
}

export function createRenderTick(deps: CreateRenderTickDeps): () => void {
  const {
    lastTickPerfRef,
    sceneRef,
    cameraRef,
    rendererRef,
    containerRectRef,
    isPlayingRef,
    isPausedRef,
    gameTimeRef,
    lastTickTimeRef,
    eventsRef,
    nextEventIdxRef,
    runtimeRef,
    speedRef,
    editorDepthRef,
    isEditorModeRef,
    activeToolRef,
    resolvedRef,
    currentNoteColorRef,
    currentBgRef,
    chartRef,
    layerTreeRef,
    layerOffsRef,
    eventTextRef,
    currentTextRef,
    lastTextStyleRef,
    lastCurTimeRef,
    multiDragUnitsRef,
    multiDragGrabIdRef,
    multiDragPositionsRef,
    dragPointerIdRef,
    pointerDownStartRef,
    pointersRef,
    isDraggingRef,
    noteIndexRef,
    dragLiveXRef,
    dragLiveYRef,
    dragFinalCommitRef,
    onMoveEditorNotesRef,
    onSelectEditorNoteRef,
    onMoveEditorNoteRef,
    selectionGizmoRef,
    speedPointsRef,
    placementGridRef,
    beatPlaneFillRef,
    sizeScaleRef,
    multiGizmosRef,
    isMultiSelectRef,
    renderDistRef,
    maxSlideSpanRef,
    negativeStampRef,
    negativeCandRef,
    negativeCandSetRef,
    negativeFrameRef,
    lastWindowRef,
    autoPlayRef,
    judgedNotesRef,
    judgeCursorRef,
    pointerTimelineRef,
    slideMeshesRef,
    noteMeshesRef,
    slideStateRef,
    touchTrackRef,
    groupsRef,
    defaultSkinInnerEnabledRef,
    defaultSkinOuterEnabledRef,
    defaultSkinOuterColorRef,
    defaultSkinOuterAlphaRef,
    projectionLeadRef,
    noteGlowStrengthRef,
    effectTogglesRef,
    ultraWallsRef,
    ultraLightPoolRef,
    activeBurstsRef,
    particleFieldRef,
    particleVelRef,
    classicBgRef,
    stageBgControllerRef,
    shatterSystemsRef,
    bloomComposerRef,
    timingBarOverlayRef,
    showTimingBarRef,
    showTimingBackdropRef,
    songEndedRef,
    totalNotesRef,
    judgedCountRef,
    lastNoteTimeRef,
    songEndTimerRef,
    onSongEndRef,
    firstFrameReportedRef,
    onFirstFrameRef,
    rebuildEventState,
    handleEvent,
    computeTimePlaneFrame,
    updateBeatGuide,
    updateTimePlanePreview,
    updatePlaneHintGizmos,
    pointerAtDepth,
    noteDepthAt,
    layerIdxOf,
    offOf,
    layerOffAtIdx,
    landingOffOfInto,
    retireNoteMeshes,
    getAllNodesEff,
    processSlide,
    ensureSlideMeshes,
    getSlideRt,
    mkTap,
    mkTouch,
    mkProj,
    acquireNoteEntry,
    commitJudgement,
    touchEnv,
  } = deps;

  return () => {
    const tickStart = performance.now();
    lastTickPerfRef.current = tickStart;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!scene || !camera || !renderer) return;
    const groups = groupsRef.current;
    if (groups) {
      const ed = isEditorModeRef.current;
      groups.editor.visible = ed;
      groups.editor.matrixWorldAutoUpdate = ed;
    }

    const playing = isPlayingRef.current && !isPausedRef.current && globalAudio.isRunning();
    // 游玩态（非暂停、非编辑器、非菜单）即使音频已自然播完（isRunning=false，处于尾音/退场结算期），
    // 也继续读取 globalAudio.getCurrentTime()（其返回停播时锁定的 pauseTime），避免回退到开局 gameTime (-leadIn)。
    const curTime = (isPlayingRef.current && !isPausedRef.current)
      ? globalAudio.getCurrentTime()
      : gameTimeRef.current;

    if (Math.abs(curTime - lastTickTimeRef.current) > 0.5 && eventsRef.current.length > 0) {
      rebuildEventState(curTime);
    }
    if (curTime < lastTickTimeRef.current - 0.5) {
      judgeCursorRef.current = 0;
      clearPointerTimeline(pointerTimelineRef.current);
    }
    lastTickTimeRef.current = curTime;

    const events = eventsRef.current;
    while (
      nextEventIdxRef.current < events.length &&
      events[nextEventIdxRef.current].timeSec <= curTime
    ) {
      const evt = events[nextEventIdxRef.current];
      handleEvent(evt, curTime);
      nextEventIdxRef.current++;
    }

    const layerCurDist = updateLayerCurDist(runtimeRef.current, curTime);
    const globalSpeed = speedRef.current;
    const unitPerSecond = WORLD_UNITS_PER_SECOND * globalSpeed;
    editorDepthRef.current.layerCurDist = layerCurDist;
    editorDepthRef.current.unitPerSecond = unitPerSecond;

    const needFrame =
      isEditorModeRef.current &&
      (beatGuideStore.getSnapshot().enabled ||
        (timePlaneStore.getSnapshot().enabled && activeToolRef.current !== 'quick-create'));
    const tpFrame = needFrame ? computeTimePlaneFrame(curTime, layerCurDist, unitPerSecond) : null;
    updateBeatGuide(tpFrame);
    updateTimePlanePreview(tpFrame);
    updatePlaneHintGizmos(layerCurDist, unitPerSecond);

    const notes = resolvedRef.current;
    const colorHex =
      currentNoteColorRef.current || chartRef.current.metadata.noteColor || '#00f0ff';

    const layerTree = layerTreeRef.current;
    const layerOffs = layerOffsRef.current;
    if (layerTree && layerOffs.length === layerTree.nodes.length) {
      for (let li = 0; li < layerTree.nodes.length; li++) {
        layerOffsetAtInto(layerTree, li, curTime, _layerOffTmp);
        layerOffs[li].x = _layerOffTmp.x;
        layerOffs[li].y = _layerOffTmp.y;
        layerOffs[li].angle = _layerOffTmp.angle;
      }
    }

    const textEl = eventTextRef.current;
    if (textEl) {
      const txt = currentTextRef.current;
      const ls = lastTextStyleRef.current;
      if (txt && (txt.endTime == null || curTime < txt.endTime)) {
        if (textEl.textContent !== txt.text) {
          textEl.textContent = txt.text;
        }
        const normX = txt.x ?? 0;
        const normY = txt.y ?? -0.33;
        const left = `${HUD_ANCHOR_PERCENT + normX * HUD_SPREAD_PERCENT}%`;
        const top = `${HUD_ANCHOR_PERCENT + normY * HUD_SPREAD_PERCENT}%`;
        const fs = `${txt.fontSize ?? DEFAULT_HUD_FONT_PX}px`;
        const color = txt.color || chartRef.current.metadata.bgScheme?.accentColor || '#00f0ff';
        if (ls.left !== left) {
          textEl.style.left = left;
          ls.left = left;
        }
        if (ls.top !== top) {
          textEl.style.top = top;
          ls.top = top;
        }
        if (ls.fs !== fs) {
          textEl.style.fontSize = fs;
          ls.fs = fs;
        }
        if (ls.color !== color) {
          textEl.style.color = color;
          ls.color = color;
        }
        if (ls.op !== '1') {
          textEl.style.opacity = '1';
          ls.op = '1';
        }
        textEl.style.transform = 'translate(-50%, -50%)';
        textEl.style.justifyContent = 'center';
      } else {
        if (ls.op !== '0') {
          textEl.style.opacity = '0';
          ls.op = '0';
        }
      }
    }

    let audioDt = 0;
    if (lastCurTimeRef.current !== null) {
      const raw = curTime - lastCurTimeRef.current;
      if (raw > 0 && raw < 0.1) audioDt = raw;
    }
    lastCurTimeRef.current = curTime;

    const tpNow = timePlaneStore.getSnapshot();
    const tpSelecting =
      tpNow.enabled && tpNow.beat === null && activeToolRef.current !== 'quick-create';
    const multiUnits = multiDragUnitsRef.current;
    const multiGrabId = multiDragGrabIdRef.current;
    const dragSelId =
      multiUnits && multiUnits.length > 0 && multiGrabId
        ? multiGrabId
        : selectionStore.getSnapshot().focus;
    if (
      isEditorModeRef.current &&
      !tpSelecting &&
      dragSelId &&
      dragPointerIdRef.current !== null &&
      pointerDownStartRef.current
    ) {
      const dragPointer = pointersRef.current.get(dragPointerIdRef.current);
      if (dragPointer && dragPointer.down) {
        const dDragX = dragPointer.x - pointerDownStartRef.current.x;
        const dDragY = dragPointer.y - pointerDownStartRef.current.y;
        if (Math.sqrt(dDragX * dDragX + dDragY * dDragY) > DRAG_START_THRESHOLD) {
          isDraggingRef.current = true;
          const dragHead = noteIndexRef.current.get(dragSelId.split('#')[0]);
          const dragHash = dragSelId.indexOf('#');
          const dragUnit = dragHead
            ? dragHash >= 0
              ? dragHead.resolvedNodes?.[parseInt(dragSelId.slice(dragHash + 1)) - 1]
              : dragHead
            : undefined;
          const dragT =
            dragUnit && typeof dragUnit.timeSec === 'number'
              ? dragUnit.timeSec
              : (dragHead?.timeSec ?? 0);
          const atNotePlane = dragHead
            ? pointerAtDepth(dragPointer.x, dragPointer.y, noteDepthAt(dragHead, dragT))
            : { x: dragPointer.x, y: dragPointer.y };
          const safeX = Number.isFinite(atNotePlane.x) ? atNotePlane.x : dragPointer.x;
          const safeY = Number.isFinite(atNotePlane.y) ? atNotePlane.y : dragPointer.y;
          const gridSnap = editorExtrasStore.getSnapshot();
          const clampedX = roundCoord(clampPlaneX(snapToGrid(safeX, NOTE_X_RANGE, gridSnap.gridXDiv)));
          const clampedY = roundCoord(clampPlaneY(snapToGrid(safeY, NOTE_Y_RANGE, gridSnap.gridYDiv)));
          let dragOff = ZERO_OFF;
          if (dragHead) {
            const dragTree = layerTreeRef.current;
            if (dragTree && isEditorModeRef.current) {
              dragOff = layerOffsetAt(dragTree, layerIdxOf(dragHead), dragT);
            } else {
              dragOff = offOf(dragHead);
            }
          }
          const dragStoredTmp = { x: 0, y: 0 };
          unapplyLayerTransform(clampedX, clampedY, dragOff, dragStoredTmp);
          const dragStoredX = roundCoord(dragStoredTmp.x);
          const dragStoredY = roundCoord(dragStoredTmp.y);
          if (multiUnits && multiUnits.length > 0) {
            const grab = multiUnits.find((u) => u.id === multiGrabId) ?? multiUnits[0];
            const grabHead = noteIndexRef.current.get(grab.id.split('#')[0]);
            const grabOff = grabHead ? offOf(grabHead) : ZERO_OFF;
            const grabScr = { x: 0, y: 0 };
            applyLayerTransform(grab.x, grab.y, grabOff, grabScr);
            const dx = clampedX - grabScr.x;
            const dy = clampedY - grabScr.y;
            const shifted = shiftMultiDragUnits(multiUnits, dx, dy, (u) => {
              const head = noteIndexRef.current.get(u.id.split('#')[0]);
              return head ? offOf(head) : ZERO_OFF;
            });
            for (const u of shifted) {
              liveMoveResolvedNote(noteIndexRef.current, u.id, u.x, u.y);
              if (u.id === multiGrabId) {
                liveDragStore.set({ id: u.id, x: u.x, y: u.y });
              }
            }
            multiDragPositionsRef.current = shifted;
          } else {
            liveMoveResolvedNote(noteIndexRef.current, dragSelId, dragStoredX, dragStoredY);
            dragLiveXRef.current = dragStoredX;
            dragLiveYRef.current = dragStoredY;
            liveDragStore.set({ id: dragSelId, x: dragStoredX, y: dragStoredY });
          }
        }
      }
    }

    const commitSelId = selectionStore.getSnapshot().focus;
    if (dragFinalCommitRef.current) {
      dragFinalCommitRef.current = false;
      const positions = multiDragPositionsRef.current;
      if (positions && positions.length > 0) {
        onMoveEditorNotesRef.current?.(positions);
      } else if (multiUnits && multiGrabId) {
        onSelectEditorNoteRef.current?.(multiGrabId);
      } else if (commitSelId && !Number.isNaN(dragLiveXRef.current)) {
        onMoveEditorNoteRef.current?.(commitSelId, dragLiveXRef.current, dragLiveYRef.current);
      }
      multiDragUnitsRef.current = null;
      multiDragGrabIdRef.current = null;
      multiDragPositionsRef.current = null;
      liveDragStore.clear();
    }

    const selGizmo = selectionGizmoRef.current;
    let focusAnchorWritten = false;
    if (selGizmo) {
      let placed = false;
      const selId = selectionStore.getSnapshot().focus;
      if (isEditorModeRef.current && selId) {
        const hashIdx = selId.indexOf('#');
        const base = hashIdx >= 0 ? selId.slice(0, hashIdx) : selId;
        const childIdx = hashIdx >= 0 ? parseInt(selId.slice(hashIdx + 1)) : 0;
        const exact = hashIdx >= 0 ? noteIndexRef.current.get(selId) : undefined;
        const n = exact ?? noteIndexRef.current.get(base);
        if (n) {
          let px = n.x,
            py = n.y,
            pt = n.timeSec,
            pb = n.beat;
          if (!exact && childIdx >= 1 && n.resolvedNodes && n.resolvedNodes[childIdx - 1]) {
            const c = n.resolvedNodes[childIdx - 1];
            px = c.x;
            py = c.y;
            pt = c.timeSec;
            pb = c.beat;
          }
          const rtG = runtimeRef.current;
          const noteScrollDist = rtG
            ? layerDistAt(rtG, n.layerIdx, pt)
            : getScrollDistance(pt, speedPointsRef.current);
          const gz = JUDGE_Z - (noteScrollDist - layerCurDist[n.layerIdx]) * unitPerSecond;
          const beatPlaneFill = beatPlaneFillRef.current;
          if (beatPlaneFill) {
            beatPlaneFill.position.set(0, 0, gz);
            (beatPlaneFill.material as THREE.MeshBasicMaterial).color.set(beatPlaneColor(pb));
            const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
            beatPlaneFill.visible =
              selectionStore.getSnapshot().ids.length === 1 &&
              Math.abs(normalizePlaceBeat(pb) - playheadBeat) > 1e-3;
          }
          const off = offOf(n);
          const selPos = { x: 0, y: 0 };
          applyLayerTransform(px, py, off, selPos);
          selGizmo.geometry = selGizmoGeoFor(n.type);
          selGizmo.position.set(selPos.x, selPos.y, gz + 0.1);
          selGizmo.visible = true;
          (selGizmo.material as THREE.LineBasicMaterial).opacity = 0.9;
          placed = true;
          const el = rendererRef.current?.domElement;
          if (camera && el) {
            _selScreenProj.set(selPos.x, selPos.y, gz).project(camera);
            const sx = (_selScreenProj.x * 0.5 + 0.5) * el.clientWidth;
            const sy = (1 - (_selScreenProj.y * 0.5 + 0.5)) * el.clientHeight;
            const anchorVisible =
              pt >= curTime - 0.05 &&
              camera.position.z - gz > 0.1 &&
              _selScreenProj.z >= -1 &&
              _selScreenProj.z <= 1 &&
              sx >= 0 &&
              sx <= el.clientWidth &&
              sy >= 0 &&
              sy <= el.clientHeight;
            if (anchorVisible) {
              const halfWorld = (TAP_SIZE / 2) * sizeScaleRef.current;
              _selScreenProj.set(selPos.x + halfWorld, selPos.y, gz).project(camera);
              const edgeX = (_selScreenProj.x * 0.5 + 0.5) * el.clientWidth;
              const rawW = Math.abs(edgeX - sx) * 2;
              const noteW = Number.isFinite(rawW) ? Math.min(400, rawW) : undefined;
              noteAnchorStore.set('perspective', { id: selId, x: sx, y: sy, noteW });
              focusAnchorWritten = true;
            }
          }
        }
      }
      if (!placed) {
        selGizmo.visible = false;
        if (beatPlaneFillRef.current) beatPlaneFillRef.current.visible = false;
      }
    }
    if (!isEditorModeRef.current && beatPlaneFillRef.current) {
      beatPlaneFillRef.current.visible = false;
    }
    if (!focusAnchorWritten) noteAnchorStore.set('perspective', null);

    const multiGizmos = multiGizmosRef.current;
    const multiSel = selectionStore.getSnapshot().ids;
    const selFocus = selectionStore.getSnapshot().focus;
    let mi = 0;
    if (
      multiGizmos.length > 0 &&
      isEditorModeRef.current &&
      isMultiSelectRef.current &&
      multiSel.length > 0
    ) {
      for (const selId of multiSel) {
        if (selId === selFocus) continue;
        const hashIdx = selId.indexOf('#');
        const base = hashIdx >= 0 ? selId.slice(0, hashIdx) : selId;
        const childIdx = hashIdx >= 0 ? parseInt(selId.slice(hashIdx + 1)) : 0;
        const n = noteIndexRef.current.get(base);
        if (!n) continue;
        let px = n.x,
          py = n.y,
          pt = n.timeSec;
        if (childIdx >= 1) {
          const resolved = n.resolvedNodes ?? [];
          const c = resolved[childIdx - 1] ?? noteIndexRef.current.get(selId);
          if (c) {
            px = c.x;
            py = c.y;
            pt = c.timeSec;
          }
        }
        const rtG2 = runtimeRef.current;
        const noteScrollDist = rtG2
          ? layerDistAt(rtG2, n.layerIdx, pt)
          : getScrollDistance(pt, speedPointsRef.current);
        const gz = JUDGE_Z - (noteScrollDist - layerCurDist[n.layerIdx]) * unitPerSecond;
        const off = offOf(n);
        const gPos = { x: 0, y: 0 };
        applyLayerTransform(px, py, off, gPos);
        const g = multiGizmos[mi++];
        g.geometry = selGizmoGeoFor(n.type);
        g.position.set(gPos.x, gPos.y, gz + 0.1);
        g.visible = true;
        if (mi >= multiGizmos.length) break;
      }
    }
    for (; mi < multiGizmos.length; mi++) multiGizmos[mi].visible = false;

    // 放置网格：放置工具 / 快速制谱 / 拖动音符时显示在判定面或已选时间平面上。
    {
      const extras = editorExtrasStore.getSnapshot();
      const tool = activeToolRef.current;
      const placingTool = tool === 'place-tap' || tool === 'place-touch' || tool === 'place-slide';
      const quickPlacing = tool === 'quick-create';
      const draggingNow = isDraggingRef.current;
      const tpGrid = timePlaneStore.getSnapshot();
      const placingOnPlane = placingTool && (!tpGrid.enabled || tpGrid.beat !== null);
      const gridVisible =
        isEditorModeRef.current && (quickPlacing || draggingNow || placingOnPlane);
      let gridPlaneZ = JUDGE_Z;
      let highlightX: number | null = null;
      let highlightY: number | null = null;
      if (gridVisible) {
        if (placingOnPlane && tpGrid.enabled && tpGrid.beat !== null) {
          gridPlaneZ = tpGrid.planeZ;
        }
        if (draggingNow && Number.isFinite(dragLiveXRef.current) && Number.isFinite(dragLiveYRef.current)) {
          highlightX = dragLiveXRef.current;
          highlightY = dragLiveYRef.current;
        } else {
          let ptr: { x: number; y: number } | null = null;
          for (const p of pointersRef.current.values()) {
            if (p.active || p.down) {
              ptr = p;
              break;
            }
          }
          if (ptr) {
            let hx = ptr.x;
            let hy = ptr.y;
            if (placingOnPlane && tpGrid.enabled && tpGrid.beat !== null) {
              const at = pointerAtDepth(ptr.x, ptr.y, tpGrid.planeZ);
              if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
                hx = at.x;
                hy = at.y;
              }
            }
            highlightX = hx;
            highlightY = hy;
          }
        }
      }
      updatePlacementGrid(placementGridRef.current, {
        visible: gridVisible,
        planeZ: gridPlaneZ,
        opacity: extras.gridOpacity,
        xDiv: extras.gridXDiv,
        yDiv: extras.gridYDiv,
        highlightX,
        highlightY,
      });
    }

    const spawnLimit = -renderDistRef.current;
    const vScale = sizeScaleRef.current;
    const hasNegativeSpeed = runtimeRef.current.hasNegativeSpeed;

    let firstIdx = 0;
    let lastIdx = notes.length;
    let winOrder: Int32Array | null = null;
    let negativeWindowed = false;

    if (!hasNegativeSpeed) {
      const pastBuffer = 0.3 + maxSlideSpanRef.current;
      const minSpeed = runtimeRef.current.minSpeed;
      const futureBuffer = -spawnLimit / (36 * globalSpeed * minSpeed) + 0.3;
      const pastThreshold = curTime - pastBuffer;
      const futureThreshold = curTime + futureBuffer;

      let lo = 0;
      let hi = notes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (notes[mid].timeSec < pastThreshold) lo = mid + 1;
        else hi = mid;
      }
      firstIdx = lo;

      lo = firstIdx;
      hi = notes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (notes[mid].timeSec <= futureThreshold) lo = mid + 1;
        else hi = mid;
      }
      lastIdx = lo;
    } else {
      const rt = runtimeRef.current;
      if (rt.notesByLayerDist && unitPerSecond > 0) {
        let stamp = negativeStampRef.current;
        if (!stamp || stamp.length !== notes.length) {
          stamp = new Int32Array(notes.length);
          negativeStampRef.current = stamp;
        }
        let cand = negativeCandRef.current;
        if (!cand || cand.length < notes.length) {
          cand = new Int32Array(notes.length);
          negativeCandRef.current = cand;
        }
        const candSet = negativeCandSetRef.current;
        candSet.clear();
        const frame = ++negativeFrameRef.current;
        let count = 0;
        const push = (idx: number): void => {
          if (stamp![idx] === frame) return;
          stamp![idx] = frame;
          cand![count++] = idx;
          candSet.add(notes[idx]);
        };

        const pastThreshold = curTime - (0.3 + maxSlideSpanRef.current);
        const futureThreshold = curTime + 0.5;
        let lo = 0;
        let hi = notes.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (notes[mid].timeSec < pastThreshold) lo = mid + 1;
          else hi = mid;
        }
        const judgeFirst = lo;
        lo = judgeFirst;
        hi = notes.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (notes[mid].timeSec <= futureThreshold) lo = mid + 1;
          else hi = mid;
        }
        for (let i = judgeFirst; i < lo; i++) push(i);

        const beforeRender = count;
        const next = appendVisibleLayerCandidates(
          rt,
          layerCurDist,
          unitPerSecond,
          spawnLimit,
          6,
          cand,
          stamp,
          frame,
          count,
        );
        if (next >= 0) {
          count = next;
          for (let k = beforeRender; k < count; k++) candSet.add(notes[cand[k]]);
          firstIdx = 0;
          lastIdx = count;
          winOrder = cand;
          negativeWindowed = true;
        } else {
          firstIdx = 0;
          lastIdx = notes.length;
        }
      } else {
        firstIdx = 0;
        lastIdx = notes.length;
      }
    }

    if (!hasNegativeSpeed) {
      const lw = lastWindowRef.current;
      if (lw.notes === notes && lw.lastIdx > lw.firstIdx) {
        if (lw.firstIdx < firstIdx) {
          const end = lw.lastIdx < firstIdx ? lw.lastIdx : firstIdx;
          for (let i = lw.firstIdx; i < end; i++) retireNoteMeshes(notes[i]);
        }
        if (lastIdx < lw.lastIdx) {
          const start = lw.firstIdx > lastIdx ? lw.firstIdx : lastIdx;
          for (let i = start; i < lw.lastIdx; i++) retireNoteMeshes(notes[i]);
        }
      }
      const lwNow = lastWindowRef.current;
      lwNow.firstIdx = firstIdx;
      lwNow.lastIdx = lastIdx;
      lwNow.notes = notes;
    }

    renderNotesFrame({
      firstIdx,
      lastIdx,
      winOrder,
      notes,
      layerTree,
      colorHex,
      curTime,
      spawnLimit,
      unitPerSecond,
      vScale,
      playing,
      layerCurDist,
      negativeWindowed,
      negativeCandSet: negativeCandSetRef.current,
      noteIndex: noteIndexRef.current,
      speedPoints: speedPointsRef.current,
      runtime: runtimeRef.current,
      isEditorModeRef,
      isPausedRef,
      autoPlayRef,
      judgedNotesRef,
      judgeCursorRef,
      pointerTimeline: pointerTimelineRef.current,
      slideMeshesRef,
      noteMeshesRef,
      slideStateRef,
      touchTrackRef,
      pointersRef,
      groupsRef,
      defaultSkinInnerEnabledRef,
      defaultSkinOuterEnabledRef,
      defaultSkinOuterColorRef,
      defaultSkinOuterAlphaRef,
      projectionLeadRef,
      effectTogglesRef,
      layerIdxOf,
      offOf,
      layerOffAtIdx,
      landingOffOfInto,
      getAllNodesEff,
      processSlide,
      ensureSlideMeshes,
      getSlideRt,
      mkTap,
      mkTouch,
      mkProj,
      acquireNoteEntry,
      commitJudgement,
      touchEnv,
      retireNoteMeshes,
    });

    const now = performance.now();
    const chartMeta = chartRef.current.metadata;
    const curBeat = secondsToBeatMultiBpm(
      curTime,
      chartMeta.bpm,
      chartMeta.offset || 0,
      chartMeta.bpmlist,
    );
    renderEffectsAndCommitFrame({
      now,
      curTime,
      curBeat,
      audioDt,
      globalSpeed,
      playing,
      scene,
      camera,
      renderer,
      ultraWalls: ultraWallsRef.current,
      ultraLightPool: ultraLightPoolRef.current,
      activeBursts: activeBurstsRef.current,
      particleField: particleFieldRef.current,
      particleVel: particleVelRef.current,
      classicBg: classicBgRef.current,
      stageBgController: stageBgControllerRef.current,
      chartBgColors: currentBgRef.current,
      runtime: runtimeRef.current,
      renderDist: renderDistRef.current,
      shatterSystems: shatterSystemsRef.current,
      bloomComposer: bloomComposerRef.current,
      noteGlowStrength: noteGlowStrengthRef.current,
      timingBarOverlay: timingBarOverlayRef.current,
      showTimingBar: showTimingBarRef.current,
      showTimingBackdrop: showTimingBackdropRef.current,
      viewportCssHeight: containerRectRef.current?.height ?? 0,
      songEndedRef,
      isEditorModeRef,
      totalNotesRef,
      judgedCountRef,
      lastNoteTimeRef,
      songEndTimerRef,
      onSongEndRef,
      firstFrameReportedRef,
      onFirstFrameRef,
    });

  };
}
