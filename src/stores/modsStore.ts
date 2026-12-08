import { useSyncExternalStore } from 'react';
import type { ChartData, EventData, GameStats, NoteData } from '../types/game';
import { SCORE_BASE } from '../shared/gameplaySpec';

export type FlipMod = 'none' | 'x' | 'y' | 'xy';
export type GoalMod = 'none' | 'hi' | 'fc' | 'ap' | 'ap+';
export type JudgeMod = 'sloppy' | 'standard' | 'strict';

export interface ModsState {
  auto: boolean;
  flip: FlipMod;
  speed: number;
  goal: GoalMod;
  judge: JudgeMod;
}

export const DEFAULT_MODS: ModsState = {
  auto: false,
  flip: 'none',
  speed: 1,
  goal: 'none',
  judge: 'standard',
};

export function clampModSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1;
  const clamped = Math.max(0.25, Math.min(2.0, v));
  return Math.round(clamped * 20) / 20;
}

function normalizeMods(raw: Partial<ModsState> | null | undefined): ModsState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MODS };
  const flip: FlipMod = raw.flip === 'x' || raw.flip === 'y' || raw.flip === 'xy' ? raw.flip : 'none';
  const goal: GoalMod =
    raw.goal === 'hi' || raw.goal === 'fc' || raw.goal === 'ap' || raw.goal === 'ap+' ? raw.goal : 'none';
  const judge: JudgeMod = raw.judge === 'sloppy' || raw.judge === 'strict' ? raw.judge : 'standard';
  return {
    auto: raw.auto === true,
    flip,
    speed: clampModSpeed(typeof raw.speed === 'number' ? raw.speed : 1),
    goal,
    judge,
  };
}

let state: ModsState = { ...DEFAULT_MODS };
const listeners = new Set<() => void>();

function commit(next: ModsState): void {
  if (
    state.auto === next.auto &&
    state.flip === next.flip &&
    state.speed === next.speed &&
    state.goal === next.goal &&
    state.judge === next.judge
  ) {
    return;
  }
  state = next;
  listeners.forEach((cb) => cb());
}

export const modsStore = {
  getSnapshot: (): ModsState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  set(patch: Partial<ModsState>): void {
    commit(normalizeMods({ ...state, ...patch }));
  },
  reset(): void {
    commit({ ...DEFAULT_MODS });
  },
};

export function useMods(): ModsState {
  return useSyncExternalStore(modsStore.subscribe, modsStore.getSnapshot);
}

/** 是否允许计入最高分：开启 AUTO、SPEED < 1、JUDGE = sloppy 时不计分。 */
export function isModsRanked(mods: ModsState): boolean {
  return !mods.auto && mods.speed >= 1 && mods.judge !== 'sloppy';
}

/** 是否有任意非默认 Mod 处于启用状态。 */
export function hasActiveMods(mods: ModsState): boolean {
  return (
    mods.auto ||
    mods.flip !== 'none' ||
    Math.abs(mods.speed - 1) > 1e-6 ||
    mods.goal !== 'none' ||
    mods.judge !== 'standard'
  );
}

/** 判断当前是否已无法达成 GOAL 目标（用于立即触发结算）。 */
export function isGoalFailed(goal: GoalMod, stats: GameStats, targetHighScore: number): boolean {
  if (goal === 'none') return false;
  if (goal === 'fc') return stats.missCount > 0;
  if (goal === 'ap') return stats.missCount > 0 || stats.goodCount > 0;
  if (goal === 'ap+') return stats.missCount > 0 || stats.goodCount > 0 || stats.perfectCount > 0;
  if (goal === 'hi') {
    if (targetHighScore <= 0 || stats.totalNotes <= 0) return false;
    const judged = stats.sPerfectCount + stats.perfectCount + stats.goodCount + stats.missCount;
    const remaining = Math.max(0, stats.totalNotes - judged);
    const maxPerNote = SCORE_BASE / stats.totalNotes + 1;
    const maxPossible = stats.score + remaining * maxPerNote;
    return maxPossible < targetHighScore;
  }
  return false;
}

/** 根据当前所处模式返回实际生效的 Mods：编辑器预览全禁用；编辑器试玩禁用 GOAL；正常游玩全启用。 */
export function getEffectiveMods(mods: ModsState, isEditorPreview: boolean, isPlayTestMode: boolean): ModsState {
  if (isEditorPreview) return DEFAULT_MODS;
  if (isPlayTestMode) return { ...mods, goal: 'none' };
  return mods;
}

function flipAngle(angle: number | undefined, flip: FlipMod): number | undefined {
  if (angle === undefined || flip === 'none') return angle;
  if (flip === 'xy') return angle + 180;
  return -angle;
}

function flipEvent(ev: EventData, flipX: boolean, flipY: boolean): EventData {
  if (ev.eventType !== 'offset_change') return ev;
  return {
    ...ev,
    ...(flipX && typeof ev.offsetX === 'number' ? { offsetX: -ev.offsetX } : {}),
    ...(flipY && typeof ev.offsetY === 'number' ? { offsetY: -ev.offsetY } : {}),
  };
}

/** 生成应用了 FLIP 镜像的只读谱面副本（不修改原始谱面）。 */
export function applyFlipModToChart(chart: ChartData, flip: FlipMod): ChartData {
  if (flip === 'none') return chart;
  const flipX = flip === 'x' || flip === 'xy';
  const flipY = flip === 'y' || flip === 'xy';

  const notes: NoteData[] = chart.notes.map((n) => ({
    ...n,
    x: flipX ? -n.x : n.x,
    y: flipY ? -n.y : n.y,
    angle: flipAngle(n.angle, flip),
    nodes: n.nodes?.map((sn) => ({
      ...sn,
      x: flipX && typeof sn.x === 'number' ? -sn.x : sn.x,
      y: flipY && typeof sn.y === 'number' ? -sn.y : sn.y,
      angle: flipAngle(sn.angle, flip),
    })),
  }));

  const events = chart.events?.map((ev) => flipEvent(ev, flipX, flipY));
  const layers = chart.layers?.map((layer) => ({
    ...layer,
    ...(flipX && typeof layer.offsetX === 'number' ? { offsetX: -layer.offsetX } : {}),
    ...(flipY && typeof layer.offsetY === 'number' ? { offsetY: -layer.offsetY } : {}),
    events: layer.events?.map((ev) => flipEvent(ev, flipX, flipY)),
  }));

  return {
    ...chart,
    notes,
    ...(events ? { events } : {}),
    ...(layers ? { layers } : {}),
  };
}
