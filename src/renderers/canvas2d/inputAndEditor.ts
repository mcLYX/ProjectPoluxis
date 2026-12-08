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
import { PLANE_HALF_X, PLANE_HALF_Y, type EditorToolKind } from './typesAndPools';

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
  noteDepth2D: (n: PreparedNote, timeSec: number) => number;
  layerIdxOf2D: (n: object) => number;
  offOf2D: (n: object) => LayerOffset;
  layerOffAtIdx2D: (idx: number, t: number) => LayerOffset;
  handleTapInput: (sx: number, sy: number, pid: string, type: string) => void;
  handleReleaseInput: (pid: string) => void;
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

  function hitTestEditorNote(wx: number, wy: number, placeBeat?: number | null): string | null {
    const { chart, notes } = getChartAndNotes();
    if (!chart) return null;
    const md = chart.metadata;
    const curBeat = secondsToBeatMultiBpm(editorCurTime(), md.bpm, md.offset || 0, md.bpmlist);
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const n of notes) {
      const off = offOf2D(n);
      const scr = { x: 0, y: 0 };
      applyLayerTransform(n.x, n.y, off, scr);
      const cands =
        n.type === 'slide'
          ? [
              { id: n.id, x: scr.x, y: scr.y, beat: n.beat, timeSec: n.timeSec, r: 0.7 },
              ...(n.resolvedNodes ?? []).map((sn, i) => {
                const sScr = { x: 0, y: 0 };
                applyLayerTransform(sn.x, sn.y, off, sScr);
                return {
                  id: `${n.id}#${i + 1}`,
                  x: sScr.x,
                  y: sScr.y,
                  beat: sn.beat,
                  timeSec: sn.timeSec,
                  r: 0.7,
                };
              }),
            ]
          : [
              {
                id: n.id,
                x: scr.x,
                y: scr.y,
                beat: n.beat,
                timeSec: n.timeSec,
                r: n.type === 'tap' ? 0.85 : 0.65,
              },
            ];
      for (const c of cands) {
        if (placeBeat != null) {
          if (Math.abs(normalizePlaceBeat(c.beat) - placeBeat) > 1e-9) continue;
        } else if (c.beat < curBeat - 0.1 || c.beat > curBeat + 0.5) continue;
        const at = worldAtDepth(wx, wy, noteDepth2D(n, c.timeSec));
        const d = Math.hypot(at.x - c.x, at.y - c.y);
        if (d < c.r && d < bestDist) {
          bestId = c.id;
          bestDist = d;
        }
      }
    }
    return bestId;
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
    const tpActive = tp.enabled;
    if (tpActive && tp.beat === null) {
      editorMultiDragUnits = null;
      editorMultiDragGrabId = null;
      editorMultiDragPositions = null;
      editorDragging = false;
      return;
    }
    const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
    let inPlane = false;
    if (tpActive && tp.beat !== null) {
      const expired = normalizePlaceBeat(tp.beat) < playheadBeat - 1e-6;
      const at = expired ? { x: NaN, y: NaN } : worldAtDepth(w.x, w.y, tp.planeZ);
      inPlane =
        Number.isFinite(at.x) &&
        Number.isFinite(at.y) &&
        Math.abs(at.x) <= PLANE_HALF_X &&
        Math.abs(at.y) <= PLANE_HALF_Y;
    }
    const planeBeat = tp.beat !== null ? normalizePlaceBeat(tp.beat) : null;
    const targetBeat = inPlane && planeBeat !== null ? Math.max(planeBeat, playheadBeat) : playheadBeat;
    const placeBeat = placing ? targetBeat : inPlane ? planeBeat : null;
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
    add(
      el,
      'touchstart',
      (e) => {
        e.preventDefault();
      },
      { passive: false },
    );

    const offset = (e: PointerEvent | MouseEvent): { x: number; y: number } => {
      const r = rect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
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
      add(el, 'pointerdown', (e) => {
        const ev = e as PointerEvent;
        const pr = getProps();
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
        handleTapInput(p.x, p.y, String(ev.pointerId), ev.pointerType || 'mouse');
        pendingMoves[String(ev.pointerId)] = {
          sx: p.x,
          sy: p.y,
          down: true,
          active: true,
          type: ev.pointerType || 'mouse',
        };
      });
      add(el, 'contextmenu', (e) => {
        const ev = e as MouseEvent;
        if (ev.preventDefault) ev.preventDefault();
      });
      add(el, 'pointermove', (e) => {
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
        } else {
          const type = ev.pointerType || 'mouse';
          pendingMoves[String(ev.pointerId)] = {
            sx: p.x,
            sy: p.y,
            down: false,
            active: type === 'mouse',
            type,
          };
        }
      });
      const release = (pid: number): void => {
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
      add(el, 'pointerup', (e) => {
        const pid = (e as PointerEvent).pointerId;
        const qcTrack = qcTracks[String(pid)];
        if (qcTrack) {
          const last = qcTrack.trajectory[qcTrack.trajectory.length - 1];
          if (last) qc.pushSample(qcTrack, editorCurTime(), editorCurBeat(), last.x, last.y);
          qc.up(qcTrack);
          delete qcTracks[String(pid)];
        }
        commitTimePlaneSelection();
        release(pid);
      });
      add(el, 'pointercancel', (e) => release((e as PointerEvent).pointerId));
      add(el, 'pointerleave', (e) => {
        const pid = (e as PointerEvent).pointerId;
        if (editorDragPid === String(pid)) return;
        release(pid);
      });
      return () => removers.forEach((r) => r());
    }

    add(el, 'touchstart', (e) => {
      const ev = e as TouchEvent;
      ev.preventDefault();
      for (let i = 0; i < ev.changedTouches.length; i++) {
        const t = ev.changedTouches[i];
        const r = rect();
        trackTpPointer(t.clientX - r.left, t.clientY - r.top);
        handleTapInput(t.clientX - r.left, t.clientY - r.top, String(t.identifier), 'touch');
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
      handleTapInput(ev.clientX - r.left, ev.clientY - r.top, 'mouse', 'mouse');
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
