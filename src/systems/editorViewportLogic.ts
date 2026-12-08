import type { PreparedNote } from '../utils/chartRuntime';
import { normalizePlaceBeat } from '../utils/editorCoords';
import {
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_MIN_SCALE,
} from '../shared/gameplaySpec';
import { isPointInTimePlane } from './timePlaneLogic';

export function isDepthInPickRange(
  planeZ: number,
  cameraZ: number,
  minScale = TIME_PLANE_MIN_SCALE,
): boolean {
  const depth = cameraZ - planeZ;
  return depth > 0.05 && cameraZ / depth >= minScale;
}

export interface PickPerspectiveNoteOpts {
  notes: PreparedNote[];
  curBeat: number;
  px: number;
  py: number;
  placeBeat: number | null;
  getEffectivePos: (note: PreparedNote) => { x: number; y: number };
  getChildEffectivePos?: (note: PreparedNote, x: number, y: number) => { x: number; y: number };
  noteDepthAt: (note: PreparedNote, timeSec: number) => number;
  pointerAtDepth: (px: number, py: number, planeZ: number) => { x: number; y: number };
  isDepthInRange?: (planeZ: number) => boolean;
}

export function pickPerspectiveNote(opts: PickPerspectiveNoteOpts): string | null {
  const {
    notes,
    curBeat,
    px,
    py,
    placeBeat,
    getEffectivePos,
    getChildEffectivePos,
    noteDepthAt,
    pointerAtDepth,
    isDepthInRange,
  } = opts;

  let clickedId: string | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let ni = 0; ni < notes.length; ni++) {
    const n = notes[ni];
    const ep = getEffectivePos(n);
    const hitRadius = n.type === 'slide' ? 0.7 : n.type === 'tap' ? 0.85 : 0.65;

    const checkUnit = (id: string, ux: number, uy: number, beat: number, timeSec: number) => {
      const planeZ = noteDepthAt(n, timeSec);
      if (placeBeat !== null) {
        if (Math.abs(normalizePlaceBeat(beat) - placeBeat) > 1e-9) return;
      } else if (
        beat < curBeat - 0.1 ||
        (isDepthInRange ? !isDepthInRange(planeZ) : beat > curBeat + 0.5)
      ) {
        return;
      }
      const atNotePlane = pointerAtDepth(px, py, planeZ);
      const d = Math.hypot(atNotePlane.x - ux, atNotePlane.y - uy);
      if (d < hitRadius && d < bestDist) {
        clickedId = id;
        bestDist = d;
      }
    };

    checkUnit(n.id, ep.x, ep.y, n.beat, n.timeSec);
    if (n.type === 'slide' && n.resolvedNodes && n.resolvedNodes.length > 0) {
      const nodes = n.resolvedNodes;
      for (let i = 0; i < nodes.length; i++) {
        const sn = nodes[i];
        const sep = getChildEffectivePos
          ? getChildEffectivePos(n, sn.x, sn.y)
          : getEffectivePos({ ...n, x: sn.x, y: sn.y });
        checkUnit(`${n.id}#${i + 1}`, sep.x, sep.y, sn.beat, sn.timeSec);
      }
    }
  }

  return clickedId;
}

export interface EditorViewportTargetResult {
  tpActive: boolean;
  shouldClearSelectionOnly: boolean;
  inPlane: boolean;
  targetBeat: number;
  placeBeat: number | null;
}

export function resolveEditorViewportTarget(opts: {
  tpEnabled: boolean;
  tpBeat: number | null;
  tpPlaneZ: number;
  tool: string;
  playheadBeat: number;
  pointerAtPlane: (planeZ: number) => { x: number; y: number };
  halfX?: number;
  halfY?: number;
}): EditorViewportTargetResult {
  const {
    tpEnabled,
    tpBeat,
    tpPlaneZ,
    tool,
    playheadBeat,
    pointerAtPlane,
    halfX = PLANE_HALF_X,
    halfY = PLANE_HALF_Y,
  } = opts;
  const placing = tool === 'place-tap' || tool === 'place-touch' || tool === 'place-slide';
  const tpActive = tpEnabled && tool !== 'quick-create';
  if (tpActive && tpBeat === null) {
    return {
      tpActive,
      shouldClearSelectionOnly: true,
      inPlane: false,
      targetBeat: playheadBeat,
      placeBeat: null,
    };
  }

  let inPlane = false;
  if (tpActive && tpBeat !== null) {
    const expired = normalizePlaceBeat(tpBeat) < playheadBeat - 1e-6;
    if (!expired) {
      const at = pointerAtPlane(tpPlaneZ);
      inPlane = isPointInTimePlane(at.x, at.y, halfX, halfY);
    }
  }
  const planeBeat = tpBeat !== null ? normalizePlaceBeat(tpBeat) : null;
  const targetBeat =
    inPlane && planeBeat !== null ? Math.max(planeBeat, playheadBeat) : playheadBeat;
  const placeBeat = placing ? targetBeat : inPlane ? planeBeat : null;

  return {
    tpActive,
    shouldClearSelectionOnly: false,
    inPlane,
    targetBeat,
    placeBeat,
  };
}
