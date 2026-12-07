import type { ChartData } from '../../types/game';
import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../../utils/beatTime';
import { layerDistAt, type ChartRuntime } from '../../utils/chartRuntime';
import {
  beatPlaneColor,
  collectTimePlaneCandidates,
  isFreeSnap,
  pickTimePlaneTarget,
  type TimePlaneCandidate,
} from '../../utils/editorCoords';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { beatGuideStore } from '../../stores/beatGuideStore';
import {
  JUDGE_Z,
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_DRAW_MAX,
  TIME_PLANE_MAX_STEPS,
  TIME_PLANE_MIN_SCALE,
  _TUNNEL_CORNERS,
  _mkP2,
  type P2,
} from './typesAndPools';

export interface TimePlaneFrame2D {
  curBeat: number;
  snap: number;
  zAt: (b: number) => number;
  candidates: TimePlaneCandidate[];
}

const _beatPlanePts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
const _tpPts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];

export function drawBeatPlaneFill2D(
  ctx: CanvasRenderingContext2D,
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean,
  gz: number,
  color: string,
): void {
  const lim = -1e9;
  for (let i = 0; i < 4; i++) {
    if (!projectInto(_beatPlanePts[i], _TUNNEL_CORNERS[i][0], _TUNNEL_CORNERS[i][1], gz, lim))
      return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(_beatPlanePts[0].x, _beatPlanePts[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(_beatPlanePts[i].x, _beatPlanePts[i].y);
  ctx.closePath();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function projectPlaneRect(
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean,
  z: number,
): boolean {
  for (let i = 0; i < 4; i++) {
    if (!projectInto(_tpPts[i], _TUNNEL_CORNERS[i][0], _TUNNEL_CORNERS[i][1], z, -1e9))
      return false;
  }
  return true;
}

export function computeTimePlaneFrame2D(opts: {
  isEditorMode?: boolean;
  chart: ChartData | null;
  rt: ChartRuntime | null;
  snapSubdivision?: number;
  curTime: number;
  layerCurDist: ArrayLike<number>;
  baseSpeed: number;
  viewCd: number;
}): TimePlaneFrame2D | null {
  const { isEditorMode, chart, rt, snapSubdivision, curTime, layerCurDist, baseSpeed, viewCd } =
    opts;
  if (!isEditorMode || !chart || !rt) return null;
  const md = chart.metadata;
  const snap = Math.max(0.001, snapSubdivision || 0.25);
  const curBeat =
    Math.round(secondsToBeatMultiBpm(curTime, md.bpm, md.offset || 0, md.bpmlist) / snap) * snap;
  const timeAt = (b: number): number =>
    beatToSecondsMultiBpm(b, md.bpm, md.offset || 0, md.bpmlist);
  const zAt = (b: number): number =>
    JUDGE_Z - (layerDistAt(rt, 0, timeAt(b)) - (layerCurDist[0] ?? 0)) * baseSpeed;
  const scaleAt = (z: number): number => {
    const d = viewCd - z;
    return d > 0.05 ? viewCd / d : 0;
  };
  const candidates = collectTimePlaneCandidates(
    curBeat,
    snap,
    zAt,
    scaleAt,
    TIME_PLANE_MIN_SCALE,
    TIME_PLANE_MAX_STEPS,
  );
  return { curBeat, snap, zAt, candidates };
}

export function updateBeatGuide2D(
  ctx: CanvasRenderingContext2D,
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean,
  frame: TimePlaneFrame2D | null,
): void {
  if (!frame || !beatGuideStore.getSnapshot().enabled || isFreeSnap(frame.snap)) return;
  const n = Math.min(frame.candidates.length, TIME_PLANE_DRAW_MAX);
  if (n <= 0) return;
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    const c = frame.candidates[i];
    if (!projectPlaneRect(projectInto, c.z)) continue;
    ctx.beginPath();
    ctx.moveTo(_tpPts[0].x, _tpPts[0].y);
    for (let k = 1; k < 4; k++) ctx.lineTo(_tpPts[k].x, _tpPts[k].y);
    ctx.closePath();
    ctx.strokeStyle = beatPlaneColor(c.beat);
    ctx.stroke();
  }
  ctx.restore();
}

export function updateTimePlane2D(opts: {
  ctx: CanvasRenderingContext2D;
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean;
  isEditorMode?: boolean;
  activeEditorTool?: string;
  viewW: number;
  viewH: number;
  tpPointerWorld: { x: number; y: number } | null;
  frame: TimePlaneFrame2D | null;
}): void {
  const { ctx, projectInto, isEditorMode, activeEditorTool, viewW, viewH, tpPointerWorld, frame } = opts;
  const st = timePlaneStore.getSnapshot();
  if (!isEditorMode || !st.enabled || activeEditorTool === 'quick-create') {
    if (st.previewBeat !== null) timePlaneStore.setPreview(null);
    return;
  }
  if (!frame) return;
  const { curBeat, zAt, candidates } = frame;

  let targetBeat: number;
  if (st.beat !== null) {
    targetBeat = st.beat;
  } else {
    if (!tpPointerWorld) {
      timePlaneStore.setPreview(null);
      return;
    }
    const t0 = Math.max(
      Math.abs(tpPointerWorld.x) / PLANE_HALF_X,
      Math.abs(tpPointerWorld.y) / PLANE_HALF_Y,
    );
    targetBeat = pickTimePlaneTarget(candidates, t0) ?? curBeat;
  }

  const planeZ = zAt(targetBeat);
  const color = beatPlaneColor(targetBeat);
  if (projectPlaneRect(projectInto, planeZ)) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(_tpPts[0].x, _tpPts[0].y);
    for (let k = 1; k < 4; k++) ctx.lineTo(_tpPts[k].x, _tpPts[k].y);
    ctx.closePath();
    if (Math.abs(planeZ - JUDGE_Z) > 1e-3) {
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  const pad = 12;
  const BTN_W = 24;
  const BTN_H = 24;
  const GAP = 6;
  const LABEL_W = 112;
  const outdated = targetBeat < curBeat - 1e-6;
  let anchorX = viewW - pad;
  let anchorY = pad + BTN_H;
  if (!outdated && projectPlaneRect(projectInto, planeZ)) {
    anchorX = _tpPts[2].x;
    anchorY = _tpPts[2].y - 6;
  }
  anchorX = Math.min(viewW - pad, Math.max(BTN_W + GAP + LABEL_W + pad, anchorX));
  anchorY = Math.min(viewH - pad, Math.max(BTN_H + pad, anchorY));

  timePlaneStore.setPreview({
    beat: targetBeat,
    refBeat: curBeat,
    planeZ,
    labelX: anchorX - BTN_W - GAP,
    labelY: anchorY,
    handleX: anchorX,
    handleY: anchorY,
  });
}
