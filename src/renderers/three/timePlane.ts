import * as THREE from 'three';
import type { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import type { ChartData } from '../../types/game';
import { JUDGE_Z } from '../../gameplayConstants';
import { getScrollDistance } from '../../utils/beatTime';
import { layerDistAt, type ChartRuntime, type PreparedNote } from '../../utils/chartRuntime';
import {
  beatPlaneColor,
  isFreeSnap,
  normalizePlaceBeat,
  type TimePlaneCandidate,
} from '../../utils/editorCoords';
import {
  computeTimePlaneFrameBase,
  pickTimePlaneBeatFromPointer,
} from '../../systems/timePlaneLogic';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { beatGuideStore } from '../../stores/beatGuideStore';
import { selGizmoGeoFor } from './canvasHelpers';

import {
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_MIN_SCALE,
  TIME_PLANE_MAX_STEPS,
} from '../../shared/gameplaySpec';
export { PLANE_HALF_X, PLANE_HALF_Y, TIME_PLANE_MIN_SCALE, TIME_PLANE_MAX_STEPS };

export interface TimePlaneFrame {
  cam: THREE.PerspectiveCamera;
  el: HTMLCanvasElement;
  cameraZ: number;
  curBeat: number;
  zAt: (beat: number) => number;
  candidates: TimePlaneCandidate[];
}

export const TP_RECT_EDGES: ReadonlyArray<readonly [number, number]> = [
  [-PLANE_HALF_X, -PLANE_HALF_Y], [PLANE_HALF_X, -PLANE_HALF_Y],
  [PLANE_HALF_X, -PLANE_HALF_Y], [PLANE_HALF_X, PLANE_HALF_Y],
  [PLANE_HALF_X, PLANE_HALF_Y], [-PLANE_HALF_X, PLANE_HALF_Y],
  [-PLANE_HALF_X, PLANE_HALF_Y], [-PLANE_HALF_X, -PLANE_HALF_Y],
];

const _tpProj = new THREE.Vector3();
const _tpColor = new THREE.Color();

export function drawTimePlaneCandidates(
  lines: LineSegments2 | null,
  candidates: readonly TimePlaneCandidate[] | null,
): void {
  if (!lines) return;
  const geo = lines.geometry;
  if (!candidates || candidates.length === 0) {
    lines.visible = false;
    geo.instanceCount = 0;
    return;
  }
  const posAttr = geo.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute | undefined;
  const colAttr = geo.getAttribute('instanceColorStart') as THREE.InterleavedBufferAttribute | undefined;
  if (!posAttr || !colAttr) return;
  const posData = posAttr.data as unknown as { array: Float32Array; needsUpdate: boolean };
  const colData = colAttr.data as unknown as { array: Float32Array; needsUpdate: boolean };
  const pos = posData.array;
  const col = colData.array;
  const count = Math.min(candidates.length, TIME_PLANE_MAX_STEPS + 1);
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const z = candidates[i].z;
    _tpColor.set(beatPlaneColor(candidates[i].beat));
    for (let v = 0; v + 1 < TP_RECT_EDGES.length; v += 2) {
      const a = TP_RECT_EDGES[v];
      const b = TP_RECT_EDGES[v + 1];
      const o = seg * 6;
      pos[o] = a[0];
      pos[o + 1] = a[1];
      pos[o + 2] = z;
      pos[o + 3] = b[0];
      pos[o + 4] = b[1];
      pos[o + 5] = z;
      col[o] = _tpColor.r;
      col[o + 1] = _tpColor.g;
      col[o + 2] = _tpColor.b;
      col[o + 3] = _tpColor.r;
      col[o + 4] = _tpColor.g;
      col[o + 5] = _tpColor.b;
      seg += 1;
    }
  }
  posData.needsUpdate = true;
  colData.needsUpdate = true;
  geo.instanceCount = seg;
  const mat = lines.material as unknown as { opacity: number; linewidth: number };
  const bg = beatGuideStore.getSnapshot();
  mat.opacity = bg.opacity;
  mat.linewidth = bg.lineWidth;
  lines.visible = true;
}

export function computeTimePlaneFrame(opts: {
  cam: THREE.PerspectiveCamera | null;
  el: HTMLCanvasElement | undefined;
  rt: ChartRuntime | null;
  chart: ChartData;
  snapSubdivision: number;
  curTime: number;
  layerCurDist: ArrayLike<number>;
  unitPerSecond: number;
}): TimePlaneFrame | null {
  const { cam, el, rt, chart, snapSubdivision, curTime, layerCurDist, unitPerSecond } = opts;
  if (!cam || !el || !rt) return null;
  const cameraZ = cam.position.z;
  const base = computeTimePlaneFrameBase({
    cameraZ,
    rt,
    chart,
    snapSubdivision,
    curTime,
    layerCurDist,
    unitPerSecond,
  });
  if (!base) return null;
  return { cam, el, cameraZ, curBeat: base.curBeat, zAt: base.zAt, candidates: base.candidates };
}

export function updateBeatGuide(
  lines: LineSegments2 | null,
  isEditorMode: boolean,
  snapSubdivision: number,
  frame: TimePlaneFrame | null,
): void {
  const on = isEditorMode && beatGuideStore.getSnapshot().enabled && !isFreeSnap(snapSubdivision);
  drawTimePlaneCandidates(lines, on ? frame?.candidates ?? null : null);
}

export function updateTimePlanePreview(opts: {
  edge: THREE.Line | null;
  fill: THREE.Mesh | null;
  isEditorMode: boolean;
  activeTool: string;
  frame: TimePlaneFrame | null;
  pointers: ReadonlyMap<number, { x: number; y: number; down: boolean }>;
}): void {
  const { edge, fill, isEditorMode, activeTool, frame, pointers } = opts;
  if (!edge || !fill) return;

  const st = timePlaneStore.getSnapshot();
  if (!isEditorMode || !st.enabled || activeTool === 'quick-create' || !frame) {
    edge.visible = false;
    fill.visible = false;
    if (st.previewBeat !== null) timePlaneStore.setPreview(null);
    return;
  }

  const { cam, el, cameraZ, curBeat, zAt, candidates } = frame;
  let targetBeat: number;

  if (st.beat !== null) {
    targetBeat = st.beat;
  } else {
    let ptr: { x: number; y: number } | null = null;
    for (const p of pointers.values()) {
      if (p.down) {
        ptr = p;
        break;
      }
    }
    if (!ptr) {
      const first = pointers.values().next();
      if (!first.done) ptr = first.value;
    }
    if (!ptr) {
      edge.visible = false;
      fill.visible = false;
      timePlaneStore.setPreview(null);
      return;
    }
    targetBeat = pickTimePlaneBeatFromPointer(candidates, curBeat, ptr.x, ptr.y);
  }

  const planeZ = zAt(targetBeat);
  const color = beatPlaneColor(targetBeat);
  edge.position.set(0, 0, planeZ);
  (edge.material as THREE.LineBasicMaterial).color.set(color);
  edge.visible = true;
  fill.position.set(0, 0, planeZ);
  (fill.material as THREE.MeshBasicMaterial).color.set(color);
  fill.visible = Math.abs(planeZ - JUDGE_Z) > 1e-3;

  const vpW = el.clientWidth;
  const vpH = el.clientHeight;
  const pad = 12;
  const BTN_W = 24;
  const BTN_H = 24;
  const GAP = 6;
  const LABEL_W = 112;
  const outdated = targetBeat < curBeat - 1e-6;
  const camDepth = cameraZ - planeZ;

  let anchorX = vpW - pad;
  let anchorY = pad + BTN_H;
  if (!outdated && camDepth > 0.05) {
    _tpProj.set(PLANE_HALF_X, PLANE_HALF_Y, planeZ).project(cam);
    if (Number.isFinite(_tpProj.x) && Number.isFinite(_tpProj.y)) {
      anchorX = (_tpProj.x * 0.5 + 0.5) * vpW;
      anchorY = (1 - (_tpProj.y * 0.5 + 0.5)) * vpH - 6;
    }
  }
  anchorX = Math.min(vpW - pad, Math.max(BTN_W + GAP + LABEL_W + pad, anchorX));
  anchorY = Math.min(vpH - pad, Math.max(BTN_H + pad, anchorY));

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

type BeatUnitEntry = {
  note: PreparedNote;
  unit: PreparedNote | NonNullable<PreparedNote['resolvedNodes']>[number];
};
const _beatIndexCache = new WeakMap<PreparedNote[], Map<number, BeatUnitEntry[]>>();

function getBeatIndex(resolved: PreparedNote[]): Map<number, BeatUnitEntry[]> {
  let map = _beatIndexCache.get(resolved);
  if (map) return map;
  map = new Map();
  for (let i = 0; i < resolved.length; i++) {
    const n = resolved[i];
    const nodes = n.resolvedNodes ?? [];
    for (let k = -1; k < nodes.length; k++) {
      const unit = k < 0 ? n : nodes[k];
      const key = normalizePlaceBeat(unit.beat);
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push({ note: n, unit });
    }
  }
  _beatIndexCache.set(resolved, map);
  return map;
}

export function updatePlaneHintGizmos(opts: {
  pool: THREE.Line[];
  isEditorMode: boolean;
  activeTool: string;
  rt: ChartRuntime | null;
  speedPoints: Parameters<typeof getScrollDistance>[1];
  resolved: PreparedNote[];
  layerCurDist: ArrayLike<number>;
  unitPerSecond: number;
  offOf: (n: PreparedNote) => { x: number; y: number };
}): void {
  const { pool, isEditorMode, activeTool, rt, speedPoints, resolved, layerCurDist, unitPerSecond, offOf } = opts;
  if (pool.length === 0) return;
  const tp = timePlaneStore.getSnapshot();
  const selecting =
    isEditorMode &&
    tp.enabled &&
    tp.beat === null &&
    activeTool !== 'quick-create' &&
    tp.previewBeat !== null;

  let mi = 0;
  if (selecting) {
    const target = normalizePlaceBeat(tp.previewBeat as number);
    const hits = getBeatIndex(resolved).get(target);
    if (hits) {
      for (let hi = 0; hi < hits.length && mi < pool.length; hi++) {
        const { note: n, unit } = hits[hi];
        const dist = rt
          ? layerDistAt(rt, n.layerIdx, unit.timeSec)
          : getScrollDistance(unit.timeSec, speedPoints);
        const gz = JUDGE_Z - (dist - (layerCurDist[n.layerIdx] ?? 0)) * unitPerSecond;
        const off = offOf(n);
        const g = pool[mi++];
        g.geometry = selGizmoGeoFor(n.type);
        g.position.set(unit.x + off.x, unit.y + off.y, gz + 0.1);
        g.visible = true;
      }
    }
  }
  for (; mi < pool.length; mi++) pool[mi].visible = false;
}
