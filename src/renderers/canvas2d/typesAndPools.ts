import type { EventData, NoteType } from '../../types/game';
import { SLIDE_HALF } from '../../gameplayConstants';
import type { SlideJudgeNodeRt, SlideJudgePointer } from '../../shared/slideJudge';
import type { TouchJudgeState } from '../../shared/tapJudge';
import type { EditorTool } from '../../components/editor/types';
import { withAlpha } from '../../shared/colors';
import {
  CAMERA_VFOV,
  FIT_HALF,
  CAMERA_AXIS_Y,
  TAN_HALF_FOV,
  FADE_ZONE,
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_MIN_SCALE,
  TIME_PLANE_MAX_STEPS,
  WORLD_UNITS_PER_SECOND,
} from '../../shared/gameplaySpec';

export {
  CAMERA_VFOV,
  FIT_HALF,
  CAMERA_AXIS_Y,
  TAN_HALF_FOV,
  FADE_ZONE,
  PLANE_HALF_X,
  PLANE_HALF_Y,
  TIME_PLANE_MIN_SCALE,
  TIME_PLANE_MAX_STEPS,
  WORLD_UNITS_PER_SECOND,
};
export const TIME_PLANE_DRAW_MAX = 96;
export const SLIDE_PIPE_HALF = SLIDE_HALF * 0.82;
export const SLIDE_RED = '#ff0000';
export const JUDGE_Z = 0;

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

export type SlideNodeRt = SlideJudgeNodeRt<string>;

export interface SlideRt {
  boundPointerIds: Record<string, boolean>;
  nodes: SlideNodeRt[];
  headReleasePending: boolean;
}

export type TouchRt = TouchJudgeState;

export interface PointerState {
  x: number;
  y: number;
  down: boolean;
  active: boolean;
  type: string;
}

export type ResolvedEventEntry = EventData & { timeSec: number };

export type EditorToolKind = EditorTool;

export function rgbaHex(hex: string, a: number): string {
  return withAlpha(hex, a);
}
