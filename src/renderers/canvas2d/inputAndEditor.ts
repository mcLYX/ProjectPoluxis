import type { ChartData } from '../../types/game';
import { applyLayerTransform, unapplyLayerTransform, type LayerOffset } from '../../utils/layers';
import { globalAudio } from '../../audio/AudioManager';
import { secondsToBeatMultiBpm } from '../../utils/beatTime';
import type { PreparedNote } from '../../utils/chartRuntime';
import {
  clampPlaneX,
  clampPlaneY,
  collectMultiDragUnits,
  normalizePlaceBeat,
  resolveMultiHit,
  roundCoord,
  shiftMultiDragUnits,
} from '../../utils/editorCoords';
import { shouldDeselectOnRightClick } from '../../utils/editorPointer';
import { createQuickCreateController, type QCTrack, type QuickCreateDelta } from '../../systems/quickCreate';
import { selectionStore } from '../../stores/selectionStore';
import { playheadStore } from '../../stores/playheadStore';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { liveDragStore } from '../../stores/liveDragStore';
import { applyJudgeOffset } from '../../stores/judgeOffsetStore';
import {
  eventToChartTime,
  observeInputEventTimeStamp,
  isStaleInputEventTimeStamp,
} from '../../shared/inputTimeline';
import {
  installInputDebugGlobalEvents,
  isInputDebugEnabled,
  logInputDebug,
} from '../../utils/inputDebug';
import {
  isDepthInPickRange,
  pickPerspectiveNote,
  resolveEditorViewportTarget,
} from '../../systems/editorViewportLogic';
import type { EditorToolKind } from './typesAndPools';

export interface InputAndEditor2DDeps {
  getProps: () => {
    chart: ChartData;
    isPlaying: boolean;
    gameTime?: number;
    isEditorMode?: boolean;
    activeEditorTool?: EditorToolKind;
    snapSubdivision?: number;
    isMultiSelect?: boolean;
    onSelectEditorNote?: (id: string | null) => void;
    onMoveEditorNote?: (id: string, x: number, y: number) => void;
    onMoveEditorNotes?: (moves: Array<{ id: string; x: number; y: number; beat: number }>) => void;
    onPlaceEditorNote?: (x: number, y: number, beat?: number) => void;
    onApplyQuickCreateDelta?: (delta: QuickCreateDelta) => void;
  };
  getChartAndNotes: () => { chart: ChartData | null; notes: PreparedNote[] };
  noteById: Map<string, PreparedNote>;
  renderState: { dirty: boolean };
  pendingMoves: Record<string, { sx: number; sy: number; down: boolean; active: boolean; type: string }>;
  setTpPointerWorld: (pt: { x: number; y: number } | null) => void;

  screenToWorld: (sx: number, sy: number) => { x: number; y: number };
  worldAtDepth: (wx: number, wy: number, nz: number) => { x: number; y: number };
  getCameraZ: () => number;
  noteDepth2D: (n: PreparedNote, timeSec: number) => number;
  layerIdxOf2D: (n: object) => number;
  offOf2D: (n: object) => LayerOffset;
  layerOffAtIdx2D: (idx: number, t: number) => LayerOffset;
  handleTapInput: (sx: number, sy: number, pid: string, type: string, eventTimeStamp?: number) => void;
  handleReleaseInput: (pid: string) => void;
  recordMoveSample: (sx: number, sy: number, pid: string, down: boolean, active: boolean, timeStamp?: number) => void;
}

export function createInputAndEditor2D(deps: InputAndEditor2DDeps) {
  const {
    getProps,
    getChartAndNotes,
    noteById,
    renderState,
    pendingMoves,
    setTpPointerWorld,
    screenToWorld,
    worldAtDepth,
    noteDepth2D,
    layerIdxOf2D,
    offOf2D,
    layerOffAtIdx2D,
    handleTapInput,
    handleReleaseInput,
    recordMoveSample,
  } = deps;

  let editorDragging = false;
  let editorDragPid: string | null = null;
  let editorDragTargetId: string | null = null;
  let editorDragMoved = false;
  let editorDragLiveX = 0;
  let editorDragLiveY = 0;
  let editorMultiDragUnits: Array<{ id: string; x: number; y: number; beat: number }> | null = null;
  let editorMultiDragGrabId: string | null = null;
  let editorMultiDragPositions: Array<{ id: string; x: number; y: number; beat: number }> | null = null;
  let editorClickSelected = false;

  function liveMoveResolvedNote2D(id: string, x: number, y: number): void {
    renderState.dirty = true;
    const hashIdx = id.indexOf('#');
    if (hashIdx < 0) {
      const n = noteById.get(id);
      if (n) {
        n.x = x;
        n.y = y;
      }
      return;
    }
    const exact = noteById.get(id);
    if (exact) {
      exact.x = x;
      exact.y = y;
      return;
    }
    const base = id.slice(0, hashIdx);
    const childIdx = parseInt(id.slice(hashIdx + 1), 10) - 1;
    const n = noteById.get(base);
    if (n && n.resolvedNodes && childIdx >= 0 && childIdx < n.resolvedNodes.length) {
      n.resolvedNodes[childIdx].x = x;
      n.resolvedNodes[childIdx].y = y;
    }
  }

  function editorCurTime(): number {
    const p = getProps();
    return p.isPlaying ? globalAudio.getCurrentTime() : (p.gameTime ?? 0);
  }

  function editorCurBeat(): number {
    const { chart } = getChartAndNotes();
    const md = chart?.metadata;
    if (!md) return 0;
    return secondsToBeatMultiBpm(editorCurTime(), md.bpm, md.offset || 0, md.bpmlist);
  }

  const qcTracks: Record<string, QCTrack> = {};
  const qc = createQuickCreateController({
    getSnapSubdivision: () => getProps().snapSubdivision ?? 0.25,
    dispatch: (delta: QuickCreateDelta) => {
      try {
        getProps().onApplyQuickCreateDelta?.(delta);
      } catch {
        /* swallow */
      }
    },
  });

  function hitTestEditorNote(wx: number, wy: number, placeBeat: number | null = null): string | null {
    const { chart, notes } = getChartAndNotes();
    if (!chart) return null;
    const md = chart.metadata;
    const curBeat = secondsToBeatMultiBpm(editorCurTime(), md.bpm, md.offset || 0, md.bpmlist);
    const camZ = deps.getCameraZ();
    const tmpPos = { x: 0, y: 0 };
    return pickPerspectiveNote({
      notes,
      curBeat,
      px: wx,
      py: wy,
      placeBeat,
      getEffectivePos: (n) => {
        applyLayerTransform(n.x, n.y, offOf2D(n), tmpPos);
        return { x: tmpPos.x, y: tmpPos.y };
      },
      getChildEffectivePos: (n, sx, sy) => {
        applyLayerTransform(sx, sy, offOf2D(n), tmpPos);
        return { x: tmpPos.x, y: tmpPos.y };
      },
      noteDepthAt: noteDepth2D,
      pointerAtDepth: (px, py, planeZ) => worldAtDepth(px, py, planeZ),
      isDepthInRange: (planeZ) => isDepthInPickRange(planeZ, camZ),
    });
  }

  function handleEditorDown(sx: number, sy: number, pid: string): void {
    const p = getProps();
    const w = screenToWorld(sx, sy);
    const tool = p.activeEditorTool || 'select';
    if (tool === 'quick-create') {
      qcTracks[pid] = qc.createTrack(editorCurTime(), editorCurBeat(), w.x, w.y);
      return;
    }
    const placing = tool === 'place-tap' || tool === 'place-touch' || tool === 'place-slide';
    const tp = timePlaneStore.getSnapshot();
    const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
    const { shouldClearSelectionOnly, inPlane, targetBeat, placeBeat } =
      resolveEditorViewportTarget({
        tpEnabled: tp.enabled,
        tpBeat: tp.beat,
        tpPlaneZ: tp.planeZ,
        tool,
        playheadBeat,
        pointerAtPlane: (z) => worldAtDepth(w.x, w.y, z),
      });
    if (shouldClearSelectionOnly) {
      editorMultiDragUnits = null;
      editorMultiDragGrabId = null;
      editorMultiDragPositions = null;
      editorDragging = false;
      return;
    }
    let id = hitTestEditorNote(w.x, w.y, placeBeat);
    if (!id && !placing && inPlane) id = hitTestEditorNote(w.x, w.y, null);
    const selIds = selectionStore.getSnapshot().ids;
    const multiAction = resolveMultiHit(id, selIds, !!p.isMultiSelect);
    editorClickSelected = false;
    if (multiAction === 'grab-multi' && id) {
      editorMultiDragUnits = collectMultiDragUnits(p.chart, selIds);
      editorMultiDragGrabId = id;
      editorMultiDragPositions = null;
      editorDragging = true;
      editorDragPid = pid;
      editorDragTargetId = id;
      editorDragMoved = false;
      return;
    }
    editorMultiDragUnits = null;
    editorMultiDragGrabId = null;
    editorMultiDragPositions = null;
    if (multiAction === 'toggle-add' && id) {
      p.onSelectEditorNote?.(id);
      return;
    }
    if (placing) {
      if (!id) {
        let sx2 = w.x;
        let sy2 = w.y;
        if (inPlane) {
          const at = worldAtDepth(w.x, w.y, tp.planeZ);
          if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
            sx2 = at.x;
            sy2 = at.y;
          }
        }
        const cx = roundCoord(clampPlaneX(sx2));
        const cy = roundCoord(clampPlaneY(sy2));
        p.onPlaceEditorNote?.(cx, cy, inPlane ? targetBeat : undefined);
        return;
      }
    }
    editorClickSelected =
      !!id && !p.isMultiSelect && selectionStore.getSnapshot().ids.includes(id);
    p.onSelectEditorNote?.(id);
    if (id) {
      editorDragging = true;
      editorDragPid = pid;
      editorDragTargetId = id;
      editorDragMoved = false;
    }
  }

  function bindInput(el: HTMLCanvasElement): () => void {
    installInputDebugGlobalEvents();
    const removers: Array<() => void> = [];
    const add = (
      target: EventTarget,
      type: string,
      fn: EventListener,
      opts?: AddEventListenerOptions | boolean,
    ): void => {
      target.addEventListener(type, fn, opts);
      removers.push(() => target.removeEventListener(type, fn, opts));
    };

    let cachedRect: DOMRect | null = null;
    const rect = (): DOMRect => {
      if (!cachedRect) cachedRect = el.getBoundingClientRect();
      return cachedRect;
    };
    const invalidate = (): void => {
      cachedRect = null;
    };
    add(window, 'resize', invalidate);
    add(window, 'scroll', invalidate, true);
    add(window, 'orientationchange', invalidate);

    el.style.touchAction = 'none';
    el.style.userSelect = 'none';
    el.style.webkitUserSelect = 'none';
    (el.style as CSSStyleDeclaration & { webkitTouchCallout?: string }).webkitTouchCallout = 'none';
    const stopInGameplay = (e: Event): void => {
      const pr = getProps();
      if (!pr.isEditorMode && pr.isPlaying) e.stopPropagation();
    };
    add(
      el,
      'touchstart',
      (e) => {
        observeInputEventTimeStamp(e.timeStamp);
        if (isInputDebugEnabled()) {
          const te = e as TouchEvent;
          logInputDebug('2d-container-touchstart', {
            playing: getProps().isPlaying,
            editor: !!getProps().isEditorMode,
            changed: te.changedTouches.length,
            touches: te.touches.length,
          });
        }
        e.preventDefault();
        stopInGameplay(e);
      },
      { passive: false },
    );
    add(el, 'touchmove', stopInGameplay, { passive: true });
    add(el, 'touchend', stopInGameplay, { passive: true });
    add(el, 'touchcancel', stopInGameplay, { passive: true });

    const _offsetTmp = { x: 0, y: 0 };
    const offset = (e: PointerEvent | MouseEvent): { x: number; y: number } => {
      const r = rect();
      _offsetTmp.x = e.clientX - r.left;
      _offsetTmp.y = e.clientY - r.top;
      return _offsetTmp;
    };
    const trackTpPointer = (sx: number, sy: number): void => {
      if (!getProps().isEditorMode) return;
      const w = screenToWorld(sx, sy);
      setTpPointerWorld({ x: w.x, y: w.y });
      if (timePlaneStore.getSnapshot().enabled) renderState.dirty = true;
    };
    const commitTimePlaneSelection = (): void => {
      const tpS = timePlaneStore.getSnapshot();
      const prS = getProps();
      if (
        prS.isEditorMode &&
        tpS.enabled &&
        prS.activeEditorTool !== 'quick-create' &&
        tpS.beat === null &&
        tpS.previewBeat !== null
      ) {
        timePlaneStore.setBeat(tpS.previewBeat);
        renderState.dirty = true;
      }
    };

    if (window.PointerEvent) {
      add(
        el,
        'pointerdown',
        (e) => {
          stopInGameplay(e);
          const ev = e as PointerEvent;
        const pr = getProps();
        observeInputEventTimeStamp(ev.timeStamp);
        if (isInputDebugEnabled()) {
          const cached = cachedRect;
          const live = el.getBoundingClientRect();
          const raw = globalAudio.getCurrentTime();
          const chartTime = eventToChartTime(
            ev.timeStamp,
            performance.now(),
            raw,
            globalAudio.getPlaybackRate(),
          );
          logInputDebug('2d-container-pointerdown', {
            pointerId: ev.pointerId,
            pointerType: ev.pointerType,
            isPrimary: ev.isPrimary,
            clientX: ev.clientX,
            clientY: ev.clientY,
            rawChartTime: raw,
            eventChartTime: chartTime,
            judgeTime: applyJudgeOffset(chartTime),
            staleTimeStamp: isStaleInputEventTimeStamp(ev.timeStamp),
            playing: pr.isPlaying,
            editor: !!pr.isEditorMode,
            rectDrift: cached
              ? { left: live.left - cached.left, top: live.top - cached.top, width: live.width - cached.width, height: live.height - cached.height }
              : null,
          });
        }
        if (shouldDeselectOnRightClick(ev.button, !!pr.isEditorMode, pr.activeEditorTool)) {
          if (ev.preventDefault) ev.preventDefault();
          const tpR = timePlaneStore.getSnapshot();
          if (tpR.enabled && tpR.beat !== null && selectionStore.getSnapshot().focus === null) {
            timePlaneStore.setBeat(null);
            renderState.dirty = true;
          }
          pr.onSelectEditorNote?.(null);
          return;
        }
        const p = offset(ev);
        trackTpPointer(p.x, p.y);
        if (ev.preventDefault) ev.preventDefault();
        try {
          el.setPointerCapture(ev.pointerId);
        } catch {
          /* ignore */
        }
        handleTapInput(p.x, p.y, String(ev.pointerId), ev.pointerType || 'mouse', ev.timeStamp);
        pendingMoves[String(ev.pointerId)] = {
          sx: p.x,
          sy: p.y,
          down: true,
          active: true,
          type: ev.pointerType || 'mouse',
        };
      }, { passive: false });
      add(el, 'contextmenu', (e) => {
        const ev = e as MouseEvent;
        if (ev.preventDefault) ev.preventDefault();
      });
      add(
        el,
        'pointermove',
        (e) => {
          stopInGameplay(e);
          const ev = e as PointerEvent;
        const p = offset(ev);
        trackTpPointer(p.x, p.y);
        const pr = getProps();
        const qcTrack = qcTracks[String(ev.pointerId)];
        if (qcTrack) {
          const qcW = screenToWorld(p.x, p.y);
          qc.pushSample(qcTrack, editorCurTime(), editorCurBeat(), qcW.x, qcW.y);
          qc.move(qcTrack, editorCurBeat());
          return;
        }
        if (
          pr.isEditorMode &&
          editorDragging &&
          editorDragPid === String(ev.pointerId) &&
          editorDragTargetId
        ) {
          const dragSelId = editorDragTargetId;
          const dragHash = dragSelId.indexOf('#');
          const dragHead = noteById.get(dragHash >= 0 ? dragSelId.slice(0, dragHash) : dragSelId);
          const dragUnit = dragHead
            ? dragHash >= 0
              ? dragHead.resolvedNodes?.[parseInt(dragSelId.slice(dragHash + 1), 10) - 1]
              : dragHead
            : undefined;
          const dragT =
            dragUnit && typeof dragUnit.timeSec === 'number'
              ? dragUnit.timeSec
              : (dragHead?.timeSec ?? 0);
          const w = screenToWorld(p.x, p.y);
          const at = dragHead ? worldAtDepth(w.x, w.y, noteDepth2D(dragHead, dragT)) : w;
          const safeX = Number.isFinite(at.x) ? at.x : w.x;
          const safeY = Number.isFinite(at.y) ? at.y : w.y;
          const cx = roundCoord(clampPlaneX(safeX));
          const cy = roundCoord(clampPlaneY(safeY));
          let dragOff: LayerOffset = { x: 0, y: 0, angle: 0 };
          if (dragHead) {
            dragOff = layerOffAtIdx2D(layerIdxOf2D(dragHead), dragT);
          }
          const basePos = { x: 0, y: 0 };
          unapplyLayerTransform(cx, cy, dragOff, basePos);
          const bx = roundCoord(basePos.x);
          const by = roundCoord(basePos.y);
          if (editorMultiDragUnits && editorMultiDragUnits.length > 0) {
            const grab =
              editorMultiDragUnits.find((u) => u.id === editorMultiDragGrabId) ??
              editorMultiDragUnits[0];
            const grabHead = noteById.get(grab.id.split('#')[0]);
            const grabOff = grabHead ? offOf2D(grabHead) : { x: 0, y: 0, angle: 0 };
            const grabScr = { x: 0, y: 0 };
            applyLayerTransform(grab.x, grab.y, grabOff, grabScr);
            const dx = cx - grabScr.x;
            const dy = cy - grabScr.y;
            const shifted = shiftMultiDragUnits(editorMultiDragUnits, dx, dy, (u) => {
              const head = noteById.get(u.id.split('#')[0]);
              return head ? offOf2D(head) : { x: 0, y: 0, angle: 0 };
            });
            for (const u of shifted) {
              liveMoveResolvedNote2D(u.id, u.x, u.y);
              if (u.id === editorMultiDragGrabId) {
                liveDragStore.set({ id: u.id, x: u.x, y: u.y });
              }
            }
            editorMultiDragPositions = shifted;
          } else {
            liveMoveResolvedNote2D(dragSelId, bx, by);
            liveDragStore.set({ id: dragSelId, x: bx, y: by });
          }
          editorDragLiveX = bx;
          editorDragLiveY = by;
          editorDragMoved = true;
          return;
        }
        const prev = pendingMoves[String(ev.pointerId)];
        if (prev) {
          prev.sx = p.x;
          prev.sy = p.y;
          recordMoveSample(p.x, p.y, String(ev.pointerId), prev.down, prev.active, ev.timeStamp);
        } else {
          const type = ev.pointerType || 'mouse';
          const active = type === 'mouse';
          pendingMoves[String(ev.pointerId)] = {
            sx: p.x,
            sy: p.y,
            down: false,
            active,
            type,
          };
          recordMoveSample(p.x, p.y, String(ev.pointerId), false, active, ev.timeStamp);
        }
      }, { passive: true });
      const release = (pid: number, eventTimeStamp?: number): void => {
        observeInputEventTimeStamp(eventTimeStamp);
        if (isInputDebugEnabled()) {
          logInputDebug('2d-release', {
            pointerId: pid,
            rawChartTime: globalAudio.getCurrentTime(),
            playing: getProps().isPlaying,
          });
        }
        try {
          el.releasePointerCapture(pid);
        } catch {
          /* ignore */
        }
        delete qcTracks[String(pid)];
        if (editorDragPid === String(pid)) {
          const pr = getProps();
          if (editorDragMoved && editorMultiDragPositions && editorMultiDragPositions.length > 0) {
            pr.onMoveEditorNotes?.(editorMultiDragPositions);
          } else if (!editorDragMoved && editorMultiDragGrabId) {
            pr.onSelectEditorNote?.(editorMultiDragGrabId);
          } else if (!editorDragMoved && editorClickSelected) {
            pr.onSelectEditorNote?.(null);
          } else if (editorDragMoved && editorDragTargetId) {
            pr.onMoveEditorNote?.(editorDragTargetId, editorDragLiveX, editorDragLiveY);
          }
          editorMultiDragUnits = null;
          editorMultiDragGrabId = null;
          editorMultiDragPositions = null;
          editorClickSelected = false;
          editorDragging = false;
          editorDragPid = null;
          editorDragTargetId = null;
          editorDragMoved = false;
          liveDragStore.clear();
        }
        delete pendingMoves[String(pid)];
        handleReleaseInput(String(pid));
      };
      add(
        el,
        'pointerup',
        (e) => {
          stopInGameplay(e);
          const pid = (e as PointerEvent).pointerId;
          const qcTrack = qcTracks[String(pid)];
          if (qcTrack) {
            const last = qcTrack.trajectory[qcTrack.trajectory.length - 1];
            if (last) qc.pushSample(qcTrack, editorCurTime(), editorCurBeat(), last.x, last.y);
            qc.up(qcTrack);
            delete qcTracks[String(pid)];
          }
          commitTimePlaneSelection();
          release(pid, (e as PointerEvent).timeStamp);
        },
        { passive: true },
      );
      add(
        el,
        'pointercancel',
        (e) => {
          stopInGameplay(e);
          release((e as PointerEvent).pointerId, (e as PointerEvent).timeStamp);
        },
        { passive: true },
      );
      add(el, 'pointerover', stopInGameplay, { passive: true });
      add(el, 'pointerout', stopInGameplay, { passive: true });
      add(el, 'gotpointercapture', stopInGameplay, { passive: true });
      add(el, 'lostpointercapture', stopInGameplay, { passive: true });
      add(
        el,
        'pointerleave',
        (e) => {
          const pid = (e as PointerEvent).pointerId;
          if (isInputDebugEnabled() && (e as PointerEvent).pointerType !== 'mouse') {
            logInputDebug('2d-pointerleave-ignored?', {
              pointerId: pid,
              pointerType: (e as PointerEvent).pointerType,
              editorDragPid,
            });
          }
          if (editorDragPid === String(pid)) return;
          release(pid, (e as PointerEvent).timeStamp);
        },
        { passive: true },
      );
      return () => removers.forEach((r) => r());
    }

    add(el, 'touchstart', (e) => {
      const ev = e as TouchEvent;
      ev.preventDefault();
      for (let i = 0; i < ev.changedTouches.length; i++) {
        const t = ev.changedTouches[i];
        const r = rect();
        trackTpPointer(t.clientX - r.left, t.clientY - r.top);
        handleTapInput(t.clientX - r.left, t.clientY - r.top, String(t.identifier), 'touch', ev.timeStamp);
      }
    });
    add(el, 'touchmove', (e) => {
      const ev = e as TouchEvent;
      ev.preventDefault();
      for (let i = 0; i < ev.changedTouches.length; i++) {
        const t = ev.changedTouches[i];
        const r = rect();
        trackTpPointer(t.clientX - r.left, t.clientY - r.top);
        pendingMoves[String(t.identifier)] = {
          sx: t.clientX - r.left,
          sy: t.clientY - r.top,
          down: true,
          active: true,
          type: 'touch',
        };
        recordMoveSample(t.clientX - r.left, t.clientY - r.top, String(t.identifier), true, true, ev.timeStamp);
      }
    });
    add(el, 'touchend', (e) => {
      const ev = e as TouchEvent;
      commitTimePlaneSelection();
      for (let i = 0; i < ev.changedTouches.length; i++) {
        delete pendingMoves[String(ev.changedTouches[i].identifier)];
        handleReleaseInput(String(ev.changedTouches[i].identifier));
      }
    });
    add(el, 'touchcancel', (e) => {
      const ev = e as TouchEvent;
      for (let i = 0; i < ev.changedTouches.length; i++) {
        delete pendingMoves[String(ev.changedTouches[i].identifier)];
        handleReleaseInput(String(ev.changedTouches[i].identifier));
      }
    });
    add(el, 'mousedown', (e) => {
      const ev = e as MouseEvent;
      const r = rect();
      trackTpPointer(ev.clientX - r.left, ev.clientY - r.top);
      handleTapInput(ev.clientX - r.left, ev.clientY - r.top, 'mouse', 'mouse', ev.timeStamp);
    });
    add(el, 'mousemove', (e) => {
      const ev = e as MouseEvent;
      const r = rect();
      trackTpPointer(ev.clientX - r.left, ev.clientY - r.top);
      pendingMoves['mouse'] = {
        sx: ev.clientX - r.left,
        sy: ev.clientY - r.top,
        down: false,
        active: true,
        type: 'mouse',
      };
      recordMoveSample(ev.clientX - r.left, ev.clientY - r.top, 'mouse', false, true, ev.timeStamp);
    });
    add(el, 'mouseleave', () => handleReleaseInput('mouse'));
    add(document, 'mouseup', () => handleReleaseInput('mouse'));
    return () => removers.forEach((r) => r());
  }

  return {
    handleEditorDown,
    bindInput,
  };
}
