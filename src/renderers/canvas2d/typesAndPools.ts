import type { EventData, NoteType } from '../../types/game';
import { SLIDE_HALF } from '../../gameplayConstants';
import type { SlideJudgePointer } from '../../systems/slideJudge';
import { hexToRgb } from '../../components/timingBarShared';

export const CAMERA_VFOV = 52;
export const FIT_HALF = 2.42;
export const CAMERA_AXIS_Y = 0;
export const TAN_HALF_FOV = Math.tan((CAMERA_VFOV * Math.PI) / 180 / 2);
export const FADE_ZONE = 12;
export const PLANE_HALF_X = 3.8;
export const PLANE_HALF_Y = 2.5;
export const TIME_PLANE_MIN_SCALE = 1 / 16;
export const TIME_PLANE_MAX_STEPS = 512;
export const TIME_PLANE_DRAW_MAX = 96;
export const SLIDE_PIPE_HALF = SLIDE_HALF * 0.82;
export const SLIDE_RED = '#ff0000';
export const JUDGE_Z = 0;
export const WORLD_UNITS_PER_SECOND = 36;

export const _slidePtrs: SlideJudgePointer<string>[] = [];
const _slidePtrPool: SlideJudgePointer<string>[] = [];

export function pushSlidePtrStr(id: string, x: number, y: number, down: boolean): void {
  const i = _slidePtrs.length;
  let o = _slidePtrPool[i];
  if (o) {
    o.id = id;
    o.x = x;
    o.y = y;
    o.down = down;
  } else {
    o = { id, x, y, down };
    _slidePtrPool[i] = o;
  }
  _slidePtrs.push(o);
}

export interface P2 {
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

export function _mkP2(): P2 {
  return { x: 0, y: 0, scale: 0, alpha: 0 };
}

export const _planePts: P2[] = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
export const _p2a: P2 = _mkP2();
export const _p2b: P2 = _mkP2();

export const _TUNNEL_CORNERS: [number, number][] = [
  [-PLANE_HALF_X, -PLANE_HALF_Y],
  [PLANE_HALF_X, -PLANE_HALF_Y],
  [PLANE_HALF_X, PLANE_HALF_Y],
  [-PLANE_HALF_X, PLANE_HALF_Y],
];

export interface ToDrawEntry {
  p: P2;
  kind: NoteType;
  color: string;
  id: string;
  noteId: string;
  nodeIdx: number;
  isHead: boolean;
  angle: number;
}

export const _toDraw: ToDrawEntry[] = [];
const _toDrawPool: ToDrawEntry[] = [];

export function toDrawAt(i: number): ToDrawEntry {
  let e = _toDrawPool[i];
  if (!e) {
    e = {
      p: _mkP2(),
      kind: 'tap',
      color: '',
      id: '',
      noteId: '',
      nodeIdx: 0,
      isHead: false,
      angle: 0,
    };
    _toDrawPool[i] = e;
  }
  return e;
}

export const _samples: P2[] = [];
const _samplePool: P2[] = [];

export function sampleAt(i: number): P2 {
  let o = _samplePool[i];
  if (!o) {
    o = _mkP2();
    _samplePool[i] = o;
  }
  return o;
}

export const _pipeHw: number[] = [];
export const _pipeLX: number[] = [];
export const _pipeLY: number[] = [];
export const _pipeRX: number[] = [];
export const _pipeRY: number[] = [];

export const _projArg: {
  type: NoteType;
  timeSec: number;
  x: number;
  y: number;
  angle?: number;
  layerId?: string;
} = {
  type: 'tap',
  timeSec: 0,
  x: 0,
  y: 0,
  angle: 0,
};

export interface Burst {
  x: number;
  y: number;
  start: number;
  dur: number;
  color: string;
  kind: NoteType;
  sizePx: number;
  lineWidthPx: number;
  scaleTarget: number;
  angle: number;
}

export interface SlideNodeRt {
  judged: boolean;
  missLocked: boolean;
  everInZone: boolean;
  lastInsideTime: number | null;
  lastInsidePointerId: string | null;
  arrivalChecked: boolean;
  tailLockedSPerfect: boolean;
  earlySPLocked: boolean;
  earlyTouchIds: string[];
}

export interface SlideRt {
  boundPointerIds: Record<string, boolean>;
  nodes: SlideNodeRt[];
  headReleasePending: boolean;
}

export interface TouchRt {
  lastInsideTime: number | null;
  arrivalChecked: boolean;
}

export interface PointerState {
  x: number;
  y: number;
  down: boolean;
  active: boolean;
  type: string;
}

export type ResolvedEventEntry = EventData & { timeSec: number };

export type EditorToolKind =
  | 'select'
  | 'place-tap'
  | 'place-touch'
  | 'place-slide'
  | 'quick-create';

export function rgbaHex(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}
