import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../../utils/beatTime';
import type { ChartData, EventType, NoteData } from '../../types/game';
import { NOTE_X_RANGE } from '../../types/game';

/** 判定平面世界 X 范围（权威源 types/game.NOTE_X_RANGE）。屏幕坐标钳制同用它。 */
export const X_MIN = -NOTE_X_RANGE;
export const X_MAX = NOTE_X_RANGE;
export const X_SPAN = X_MAX - X_MIN;

/** Round to at most 9 decimal places to avoid floating-point jitter in coords/beats. */
export const round9 = (v: number) => Math.round(v * 1000000000) / 1000000000;
export const NOTE_R = 11;
/** Fraction of the canvas width used by the centered playfield. */
export const FIELD_WIDTH_RATIO = 0.62;
/** Horizontal inner padding (px) so edge notes (x = ±2.4) aren't clipped. */
export const FIELD_INNER_PAD_X = 30;
/** Vertical position of the judgement line (fraction of field height from top).
 *  More room above for upcoming (future) notes. */
export const JUDGE_FRAC = 0.8;
/** 事件标记高度（px）。同时作为聚类阈值：像素间距小于此值即视为「同一/极近时刻」。 */
export const CHIP_H = 14;

/** 事件轨配色 —— 与侧栏「事件」分区的按钮配色保持一致（紫/琥珀/青/绿），
 *  便于在画布与侧栏之间对照。 */
export const EVENT_STYLE: Record<EventType, { fill: string; stroke: string; line: string; label: string; band: string; solid: string }> = {
  speed_change: {
    fill: 'rgba(192,132,252,0.20)', stroke: 'rgba(192,132,252,0.85)',
    line: 'rgba(192,132,252,0.10)', label: '#e9d5ff', band: 'rgba(192,132,252,0.10)',
    solid: '#c084fc',
  },
  text_display: {
    fill: 'rgba(251,191,36,0.20)', stroke: 'rgba(251,191,36,0.85)',
    line: 'rgba(251,191,36,0.10)', label: '#fde68a', band: 'rgba(251,191,36,0.12)',
    solid: '#fbbf24',
  },
  note_color_change: {
    fill: 'rgba(34,211,238,0.18)', stroke: 'rgba(34,211,238,0.85)',
    line: 'rgba(34,211,238,0.10)', label: '#a5f3fc', band: 'rgba(34,211,238,0.10)',
    solid: '#22d3ee',
  },
  bg_change: {
    fill: 'rgba(52,211,153,0.18)', stroke: 'rgba(52,211,153,0.85)',
    line: 'rgba(52,211,153,0.10)', label: '#a7f3d0', band: 'rgba(52,211,153,0.10)',
    solid: '#34d399',
  },
  offset_change: {
    fill: 'rgba(244,114,182,0.18)', stroke: 'rgba(244,114,182,0.85)',
    line: 'rgba(244,114,182,0.10)', label: '#fbcfe8', band: 'rgba(244,114,182,0.10)',
    solid: '#f472b6',
  },
};

/** Full-scale waveform amplitude (1.0) reaches this fraction of the playfield's
 *  half-width, so the loudest peaks never actually touch the field edges. */
export const WAVE_AMP_RATIO = 0.618;
/** Waveform fill. Kept translucent so grid lines / notes drawn afterwards stay
 *  legible; dimmer in preview mode, where the 3D stage shows through behind. */
export const WAVE_FILL = 'rgba(130,205,255,0.15)';
export const WAVE_FILL_PREVIEW = 'rgba(130,205,255,0.1)';

export type Tempo = { bpm: number; offset: number; bpmlist?: ChartData['metadata']['bpmlist'] };

export function buildSegments(chart: ChartData): Tempo {
  const { bpm, offset, bpmlist } = chart.metadata;
  return { bpm, offset: offset || 0, bpmlist };
}

export function timeToBeat(t: number, tempo: Tempo): number {
  return secondsToBeatMultiBpm(t, tempo.bpm, tempo.offset, tempo.bpmlist);
}

export function beatToSecondsLocal(beat: number, tempo: Tempo): number {
  return beatToSecondsMultiBpm(beat, tempo.bpm, tempo.offset, tempo.bpmlist);
}

export function snap(v: number, step: number): number {
  return Math.round(v / step) * step;
}

/** Compute the centered playfield rect in CSS pixels. */
export function computeFieldRect(w: number, h: number) {
  const fieldW = Math.max(120, Math.min(w, w * FIELD_WIDTH_RATIO));
  const left = (w - fieldW) / 2;
  return { left, width: fieldW, top: 0, height: h };
}

export interface DragState {
  id: string | null;
  isNew: boolean;
  isScrub: boolean;
  isMarquee: boolean;
  isMultiDrag: boolean;
  offBeat: number;
  offX: number;
  y0: number;
  moved: boolean;
  deselectOnClick?: boolean;
  lastScrubBeat?: number;
  scrubStartBeat?: number;
  scrubStartPy?: number;
  layerId?: string;
  multiSnapshot?: Array<{ id: string; beat: number; x: number; y: number; scrX: number; scrY: number; layerId?: string }>;
  multiGrabId?: string;
  multiGrabBaseId?: string;
  scrY0?: number;
  isPlacing?: boolean;
  placeStartPy?: number;
  placeY?: number;
  placeX?: number;
  placeBeat?: number;
  placeLayerId?: string;
  placeScrX?: number;
}

export type LiveNotePos = { id: string; x: number; y: number; beat: number };
export type MarqueeRect = { x0: number; y0: number; x1: number; y1: number };
export type MarqueeAnchor = { t0: number; x0: number };
export type MarqueePointer = { px: number; py: number };

export interface DrawCaches {
  orderCache: { notes: NoteData[]; order: Int32Array; maxSpan: number } | null;
  multiSetCache: { ids: readonly string[]; set: Set<string> | null };
}
