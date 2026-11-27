import type { JudgementType } from '../types/game';
import { HIT_WINDOW_MS } from '../gameplayConstants';
import {
  TIMING_BAND_STOPS,
  TIMING_BAR_HEIGHT_PX,
  TIMING_X_INSET,
  buildTimingBandStops as buildTimingBandStopsCore,
  timingMarkerX,
} from '../shared/timingBarMath';
export { hexToRgb01 as hexToRgb, mixWhite } from '../shared/colors';

export const RANGE_MS = HIT_WINDOW_MS * 1.05;

export function buildTimingBandStops(sPerfectMs: number, perfectMs: number, goodMs: number) {
  return buildTimingBandStopsCore(sPerfectMs, perfectMs, goodMs, RANGE_MS);
}

/** 一次判定的时间误差回传（App 经 ref 命令式 push）。 */
export interface TimingMarker {
  id: string;
  /** ms，负 = 偏早，正 = 偏晚。 */
  dt: number;
  type: JudgementType;
}

/** 命令式接口：避免判定回传触发 App 全树重渲染（见 TimingBar 注释）。 */
export interface TimingBarHandle {
  push(marker: TimingMarker): void;
}

export const BAR_HEIGHT_PX = TIMING_BAR_HEIGHT_PX;
export const X_INSET = TIMING_X_INSET;
export const BAND_STOPS = TIMING_BAND_STOPS;

/** marker 的归一化横向位置（0~1，已含两端内缩）。Miss 固定在最右端。 */
export function markerT(m: TimingMarker): number {
  return timingMarkerX(m.type, m.dt, RANGE_MS);
}
