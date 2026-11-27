import * as THREE from 'three';
import type { NoteType } from '../../types/game';
import type { StoryboardRawPointer } from '../../types/storyboard';
import type { PreparedNote } from '../../utils/chartRuntime';
import { SLIDE_HALF, BLOOM_LAYER } from '../../gameplayConstants';
import { _tapOutlineGeo, _touchOutlineGeo, _slideOutlineGeo } from './softShapeTextures';

export const SLIDE_PIPE_HALF = SLIDE_HALF * 0.82;
export const SLIDE_RED = '#ff0000';
/** 图层偏移的零值（旧谱面恒为此），避免热路径分配。 */
export const ZERO_OFF = { x: 0, y: 0, angle: 0 };
/** 指针桥的"空指针集"：故事板未挂载 / 组件卸载后桥上挂这个，宿主无需判空。 */
export const EMPTY_POINTERS: ReadonlyMap<number, StoryboardRawPointer> = new Map();
/** 桥的默认"立即脱手"实现（无桥时的空操作）。 */
export const noopReleaseBindings = (): void => undefined;

export const CAMERA_VFOV = 52;
export const DEFAULT_HUD_FONT_PX = 36;
export const HUD_ANCHOR_PERCENT = 50;
export const HUD_SPREAD_PERCENT = 40;
export const DRAG_START_THRESHOLD = 0.05;
export const PARTICLE_DUST_SIZE = 0.12;
export const FIT_HALF = 2.42;
export const CAMERA_AXIS_Y = 0;

export function fitCameraDistance(aspect: number): number {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(CAMERA_VFOV / 2));
  const dVertical = FIT_HALF / tanHalf;
  const dHorizontal = FIT_HALF / (tanHalf * Math.max(aspect, 0.2));
  return Math.max(dVertical, dHorizontal, 4.4);
}

// Module-level scratch vectors — single-threaded sequential render loop reuse.
export const _vNaturalA = new THREE.Vector3();
export const _vNaturalB = new THREE.Vector3();
export const _vCrossPoint = new THREE.Vector3();
export const _vConsP = new THREE.Vector3();
export const _vLightMid = new THREE.Vector3();
export const _vTubeEnd = new THREE.Vector3();
export const _slideZs: number[] = [];

export function q3(v: number): number {
  return Math.round(v * 1000);
}
export function q4(v: number): number {
  return Math.round(v * 10000);
}
export const _geoSig: number[] = [];

export const _landingOff = { x: 0, y: 0, angle: 0 };
export const _layerOffTmp = { x: 0, y: 0, angle: 0 };

// Ultra dynamic light pool top-N closest slots (zero-allocation).
const _lightAZ: number[] = [];
const _lightZ: number[] = [];
const _lightX: number[] = [];
const _lightY: number[] = [];
const _lightC: (THREE.Color | null)[] = [];
let _lightCap = 0;
let _lightCnt = 0;

export function resetLightPool(cap: number): void {
  _lightCap = cap;
  _lightCnt = 0;
}

export function getLightPoolCount(): number {
  return _lightCnt;
}

export function getLightPoolSlot(i: number): {
  z: number;
  x: number;
  y: number;
  color: THREE.Color | null;
} {
  return { z: _lightZ[i], x: _lightX[i], y: _lightY[i], color: _lightC[i] };
}

export function considerLight(z: number, x: number, y: number, color: THREE.Color): void {
  const az = Math.abs(z);
  const cap = _lightCap;
  if (_lightCnt < cap) {
    let k = _lightCnt;
    while (k > 0 && _lightAZ[k - 1] > az) {
      _lightAZ[k] = _lightAZ[k - 1];
      _lightZ[k] = _lightZ[k - 1];
      _lightX[k] = _lightX[k - 1];
      _lightY[k] = _lightY[k - 1];
      _lightC[k] = _lightC[k - 1];
      k--;
    }
    _lightAZ[k] = az;
    _lightZ[k] = z;
    _lightX[k] = x;
    _lightY[k] = y;
    _lightC[k] = color;
    _lightCnt++;
    return;
  }
  if (az >= _lightAZ[cap - 1]) return;
  let k = cap - 1;
  while (k > 0 && _lightAZ[k - 1] > az) {
    _lightAZ[k] = _lightAZ[k - 1];
    _lightZ[k] = _lightZ[k - 1];
    _lightX[k] = _lightX[k - 1];
    _lightY[k] = _lightY[k - 1];
    _lightC[k] = _lightC[k - 1];
    k--;
  }
  _lightAZ[k] = az;
  _lightZ[k] = z;
  _lightX[k] = x;
  _lightY[k] = y;
  _lightC[k] = color;
}

export const _visNoteMeshes: Array<{ group: THREE.Group; projectionGroup: THREE.Group }> = [];
export const _visSlideNodes: SlideMeshSet['nodes'] = [];
export const _visSlidePipes: SlideMeshSet['pipes'] = [];

const _colorCache = new Map<string, THREE.Color>();
export function cachedColor(hex: string): THREE.Color {
  let c = _colorCache.get(hex);
  if (!c) {
    if (_colorCache.size > 256) _colorCache.clear();
    c = new THREE.Color(hex);
    _colorCache.set(hex, c);
  }
  return c;
}

export const SEL_GIZMO_SCALE = 1.18;

export function selGizmoGeoFor(type: NoteType): THREE.BufferGeometry {
  return type === 'touch' ? _touchOutlineGeo : type === 'slide' ? _slideOutlineGeo : _tapOutlineGeo;
}

export function makeOutlineLine(
  geo: THREE.BufferGeometry,
  color: string | THREE.Color,
  opacity: number,
  isBorder: 'inner' | 'outer',
): THREE.Line {
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.userData.isBorder = isBorder;
  line.layers.enable(BLOOM_LAYER);
  return line;
}

export const FILL_Z = -0.001;

export interface SlideNodeRt {
  judged: boolean;
  missLocked: boolean;
  everInZone: boolean;
  lastInsideTime: number | null;
  lastInsidePointerId: number | null;
  arrivalChecked: boolean;
  tailLockedSPerfect: boolean;
  earlySPLocked: boolean;
  earlyTouchIds: number[];
}

export interface SlideRt {
  boundPointerIds: Set<number>;
  nodes: SlideNodeRt[];
  headReleasePending?: boolean;
}

export interface SlideMeshSet {
  nodes: Array<{
    group: THREE.Group;
    key: string;
    innerWire?: THREE.LineBasicMaterial;
    outerWire?: THREE.MeshBasicMaterial;
    fill: THREE.MeshBasicMaterial;
    proj?: THREE.Group;
    projMat?: THREE.LineBasicMaterial;
  }>;
  pipes: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    geo: THREE.BufferGeometry;
    clipAmount: number;
    lastUpdateMs: number;
    judgePlane: THREE.Plane;
    farPlane: THREE.Plane;
    gSig: number[] | null;
    gEasing: string | null;
    mid: THREE.Vector3;
  }>;
}

export const _selScreenProj = new THREE.Vector3();

export function liveMoveResolvedNote(
  noteIndex: Map<string, PreparedNote>,
  id: string,
  x: number,
  y: number,
): void {
  const hashIdx = id.indexOf('#');
  if (hashIdx < 0) {
    const n = noteIndex.get(id);
    if (n) {
      n.x = x;
      n.y = y;
    }
    return;
  }
  const exact = noteIndex.get(id);
  if (exact) {
    exact.x = x;
    exact.y = y;
    return;
  }
  const base = id.slice(0, hashIdx);
  const childIdx = parseInt(id.slice(hashIdx + 1), 10) - 1;
  const n = noteIndex.get(base);
  if (n && n.resolvedNodes && childIdx >= 0 && childIdx < n.resolvedNodes.length) {
    n.resolvedNodes[childIdx].x = x;
    n.resolvedNodes[childIdx].y = y;
  }
}
