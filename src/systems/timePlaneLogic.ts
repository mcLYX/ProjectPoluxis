import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../utils/beatTime';
import { layerDistAt, type ChartRuntime } from '../utils/chartRuntime';
import {
  collectTimePlaneCandidates,
  pickTimePlaneTarget,
  type TimePlaneCandidate,
} from '../utils/editorCoords';
import {
  JUDGE_Z,
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_MAX_STEPS,
  TIME_PLANE_MIN_SCALE,
} from '../shared/gameplaySpec';
import type { ChartData } from '../types/game';

export interface TimePlaneFrameBase {
  curBeat: number;
  snap: number;
  zAt: (beat: number) => number;
  candidates: TimePlaneCandidate[];
}

export function computeTimePlaneFrameBase(opts: {
  cameraZ: number;
  rt: ChartRuntime | null;
  chart: ChartData | null;
  snapSubdivision?: number;
  curTime: number;
  layerCurDist: ArrayLike<number>;
  unitPerSecond: number;
  minScale?: number;
  maxSteps?: number;
}): TimePlaneFrameBase | null {
  const {
    cameraZ,
    rt,
    chart,
    snapSubdivision,
    curTime,
    layerCurDist,
    unitPerSecond,
    minScale = TIME_PLANE_MIN_SCALE,
    maxSteps = TIME_PLANE_MAX_STEPS,
  } = opts;
  if (!(cameraZ > 0.1) || !rt || !chart) return null;

  const md = chart.metadata;
  const snap = Math.max(0.001, snapSubdivision || 0.25);
  const rawBeat = secondsToBeatMultiBpm(curTime, md.bpm, md.offset || 0, md.bpmlist);
  const curBeat = Math.round(rawBeat / snap) * snap;

  const timeAt = (b: number): number =>
    beatToSecondsMultiBpm(b, md.bpm, md.offset || 0, md.bpmlist);
  const zAt = (b: number): number =>
    JUDGE_Z - (layerDistAt(rt, 0, timeAt(b)) - (layerCurDist[0] ?? 0)) * unitPerSecond;
  const scaleAt = (planeZ: number): number => {
    const depth = cameraZ - planeZ;
    return depth > 0.05 ? cameraZ / depth : 0;
  };
  const candidates = collectTimePlaneCandidates(
    curBeat,
    snap,
    zAt,
    scaleAt,
    minScale,
    maxSteps,
  );
  return { curBeat, snap, zAt, candidates };
}

export function pickTimePlaneBeatFromPointer(
  candidates: TimePlaneCandidate[],
  curBeat: number,
  ptrX: number,
  ptrY: number,
  halfX = PLANE_HALF_X,
  halfY = PLANE_HALF_Y,
): number {
  const t0 = Math.max(Math.abs(ptrX) / halfX, Math.abs(ptrY) / halfY);
  return pickTimePlaneTarget(candidates, t0) ?? curBeat;
}

export function isPointInTimePlane(
  x: number,
  y: number,
  halfX = PLANE_HALF_X,
  halfY = PLANE_HALF_Y,
): boolean {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Math.abs(x) <= halfX &&
    Math.abs(y) <= halfY
  );
}
