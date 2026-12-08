import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

const STORAGE_KEY = 'poluxis_judge_offset_ms';
export const MIN_JUDGE_OFFSET_MS = -160;
export const MAX_JUDGE_OFFSET_MS = 160;

function clampJudgeOffset(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.max(MIN_JUDGE_OFFSET_MS, Math.min(MAX_JUDGE_OFFSET_MS, Math.round(ms)));
}

let judgeOffsetMs = clampJudgeOffset(Number(safeStorage.getItem(STORAGE_KEY) || 0));
const listeners = new Set<() => void>();

export function getJudgeOffsetMs(): number {
  return judgeOffsetMs;
}

export function setJudgeOffsetMs(ms: number): void {
  const next = clampJudgeOffset(ms);
  if (judgeOffsetMs === next) return;
  judgeOffsetMs = next;
  safeStorage.setItem(STORAGE_KEY, String(next));
  listeners.forEach((cb) => cb());
}

const subscribeJudgeOffset = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useJudgeOffsetMs(): number {
  return useSyncExternalStore(subscribeJudgeOffset, getJudgeOffsetMs);
}

/**
 * 将真实谱面时间转换为判定时间：
 * `judgeOffsetMs = -100` 时，`judgeTime = curTime + 0.1s`，
 * 使得提前 100ms 击打时 `dtMs = (judgeTime - note.timeSec) * 1000 = 0`（彩虹条居中）。
 */
export function applyJudgeOffset(chartTimeSec: number): number {
  return chartTimeSec - judgeOffsetMs / 1000;
}
