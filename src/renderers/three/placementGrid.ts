import * as THREE from 'three';
import { NOTE_X_RANGE, NOTE_Y_RANGE } from '../../types/game';

/** 放置网格最大分割数（与额外功能面板输入范围上限对齐）。 */
export const MAX_GRID_X_DIV = 64;
export const MAX_GRID_Y_DIV = 64;

export interface PlacementGridHandle {
  group: THREE.Group;
  baseGeo: THREE.BufferGeometry;
  baseMat: THREE.LineBasicMaterial;
  base: THREE.LineSegments;
  hiVGeo: THREE.BufferGeometry;
  hiHGeo: THREE.BufferGeometry;
  hiVMat: THREE.LineBasicMaterial;
  hiHMat: THREE.LineBasicMaterial;
  hiV: THREE.Line;
  hiH: THREE.Line;
  xDiv: number;
  yDiv: number;
}

export interface PlacementGridUpdate {
  visible: boolean;
  /** 网格所在世界 z 平面。 */
  planeZ: number;
  opacity: number;
  xDiv: number;
  yDiv: number;
  /** 高亮竖线对应的世界 x 坐标；null = 不高亮。 */
  highlightX: number | null;
  /** 高亮横线对应的世界 y 坐标；null = 不高亮。 */
  highlightY: number | null;
}

function makeHighlightLine(): {
  geo: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
  line: THREE.Line;
} {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.renderOrder = 3;
  line.visible = false;
  return { geo, mat, line };
}

export function createPlacementGrid(parent: THREE.Group): PlacementGridHandle {
  const group = new THREE.Group();
  group.name = 'editor-placement-grid';
  group.visible = false;

  const maxVerts = (MAX_GRID_X_DIV + 1 + MAX_GRID_Y_DIV + 1) * 2;
  const baseGeo = new THREE.BufferGeometry();
  baseGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3));
  baseGeo.setDrawRange(0, 0);
  const baseMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.28,
    depthTest: false,
    depthWrite: false,
  });
  const base = new THREE.LineSegments(baseGeo, baseMat);
  base.frustumCulled = false;
  base.renderOrder = 2;
  group.add(base);

  const hi = makeHighlightLine();
  group.add(hi.line);
  const hi2 = makeHighlightLine();
  group.add(hi2.line);
  parent.add(group);

  return {
    group,
    baseGeo,
    baseMat,
    base,
    hiVGeo: hi.geo,
    hiHGeo: hi2.geo,
    hiVMat: hi.mat,
    hiHMat: hi2.mat,
    hiV: hi.line,
    hiH: hi2.line,
    xDiv: -1,
    yDiv: -1,
  };
}

function rebuildGridLines(handle: PlacementGridHandle, xDiv: number, yDiv: number): void {
  const attr = handle.baseGeo.getAttribute('position') as THREE.BufferAttribute;
  const pos = attr.array as Float32Array;
  let o = 0;
  for (let i = 0; i <= xDiv; i++) {
    const x = -NOTE_X_RANGE + (2 * NOTE_X_RANGE * i) / xDiv;
    pos[o++] = x; pos[o++] = -NOTE_Y_RANGE; pos[o++] = 0;
    pos[o++] = x; pos[o++] = NOTE_Y_RANGE; pos[o++] = 0;
  }
  for (let i = 0; i <= yDiv; i++) {
    const y = -NOTE_Y_RANGE + (2 * NOTE_Y_RANGE * i) / yDiv;
    pos[o++] = -NOTE_X_RANGE; pos[o++] = y; pos[o++] = 0;
    pos[o++] = NOTE_X_RANGE; pos[o++] = y; pos[o++] = 0;
  }
  handle.baseGeo.setDrawRange(0, (xDiv + 1 + yDiv + 1) * 2);
  attr.needsUpdate = true;
  handle.xDiv = xDiv;
  handle.yDiv = yDiv;
}

function setHighlights(
  handle: PlacementGridHandle,
  xDiv: number,
  yDiv: number,
  highlightX: number | null,
  highlightY: number | null,
): void {
  if (highlightX !== null && Number.isFinite(highlightX)) {
    const cx = Math.max(-NOTE_X_RANGE, Math.min(NOTE_X_RANGE, highlightX));
    const k = Math.max(0, Math.min(xDiv, Math.round(((cx + NOTE_X_RANGE) / (2 * NOTE_X_RANGE)) * xDiv)));
    const x = -NOTE_X_RANGE + (2 * NOTE_X_RANGE * k) / xDiv;
    const attr = handle.hiVGeo.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, x, -NOTE_Y_RANGE, 0);
    attr.setXYZ(1, x, NOTE_Y_RANGE, 0);
    attr.needsUpdate = true;
    handle.hiV.visible = true;
  } else {
    handle.hiV.visible = false;
  }
  if (highlightY !== null && Number.isFinite(highlightY)) {
    const cy = Math.max(-NOTE_Y_RANGE, Math.min(NOTE_Y_RANGE, highlightY));
    const k = Math.max(0, Math.min(yDiv, Math.round(((cy + NOTE_Y_RANGE) / (2 * NOTE_Y_RANGE)) * yDiv)));
    const y = -NOTE_Y_RANGE + (2 * NOTE_Y_RANGE * k) / yDiv;
    const attr = handle.hiHGeo.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, -NOTE_X_RANGE, y, 0);
    attr.setXYZ(1, NOTE_X_RANGE, y, 0);
    attr.needsUpdate = true;
    handle.hiH.visible = true;
  } else {
    handle.hiH.visible = false;
  }
}

export function updatePlacementGrid(
  handle: PlacementGridHandle | null,
  u: PlacementGridUpdate,
): void {
  if (!handle) return;
  handle.group.visible = u.visible;
  if (!u.visible) return;

  const xDiv = Math.max(1, Math.min(MAX_GRID_X_DIV, Math.round(u.xDiv) || 1));
  const yDiv = Math.max(1, Math.min(MAX_GRID_Y_DIV, Math.round(u.yDiv) || 1));
  if (handle.xDiv !== xDiv || handle.yDiv !== yDiv) {
    rebuildGridLines(handle, xDiv, yDiv);
  }
  handle.group.position.set(0, 0, u.planeZ + 0.02);
  const opacity = Math.max(0, Math.min(1, u.opacity));
  handle.baseMat.opacity = opacity;
  handle.base.visible = opacity > 0.001;
  handle.hiVMat.opacity = 1;
  handle.hiHMat.opacity = 1;
  setHighlights(handle, xDiv, yDiv, u.highlightX, u.highlightY);
}

export function disposePlacementGrid(handle: PlacementGridHandle | null): void {
  if (!handle) return;
  handle.group.removeFromParent();
  handle.baseGeo.dispose();
  handle.baseMat.dispose();
  handle.hiVGeo.dispose();
  handle.hiHGeo.dispose();
  handle.hiVMat.dispose();
  handle.hiHMat.dispose();
}
