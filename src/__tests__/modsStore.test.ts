import { afterEach, describe, expect, it } from 'vitest';
import {
  applyFlipModToChart,
  DEFAULT_MODS,
  getEffectiveMods,
  isGoalFailed,
  isModsRanked,
} from '../stores/modsStore';
import { createSlideJudgeNodes, processSlideCore, recordBinding } from '../systems/slideJudge';
import { createTouchJudgeState, judgeTapCore, processTouchCore, tapJudgeDeps, type TapJudgeNote } from '../systems/tapJudge';
import { buildTimingBandStops } from '../shared/timingBarMath';
import { calcBadgeFromStats } from '../utils/scoreStore';
import type { ChartData, GameStats } from '../types/game';
import { setActiveJudgeMode } from '../utils/scoring';

function makeStats(overrides: Partial<GameStats> = {}): GameStats {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    sPerfectCount: 0,
    perfectCount: 0,
    perfectEarly: 0,
    perfectLate: 0,
    goodEarly: 0,
    goodLate: 0,
    goodCount: 0,
    missCount: 0,
    totalNotes: 10,
    accuracy: 100,
    rank: 'EX+',
    ...overrides,
  };
}

describe('modsStore & JUDGE modes', () => {
  afterEach(() => {
    setActiveJudgeMode('standard');
  });

  it('evaluates ranked eligibility accurately', () => {
    expect(isModsRanked(DEFAULT_MODS)).toBe(true);
    expect(isModsRanked({ ...DEFAULT_MODS, flip: 'xy', speed: 1.5, judge: 'strict', goal: 'ap+' })).toBe(true);
    expect(isModsRanked({ ...DEFAULT_MODS, auto: true })).toBe(false);
    expect(isModsRanked({ ...DEFAULT_MODS, speed: 0.95 })).toBe(false);
    expect(isModsRanked({ ...DEFAULT_MODS, judge: 'sloppy' })).toBe(false);
  });

  it('disables all mods in editor preview and disables goal in editor playtest', () => {
    const custom = { auto: true, flip: 'xy' as const, speed: 1.5, goal: 'fc' as const, judge: 'strict' as const };
    expect(getEffectiveMods(custom, true, false)).toEqual(DEFAULT_MODS);
    expect(getEffectiveMods(custom, false, true)).toEqual({ ...custom, goal: 'none' });
    expect(getEffectiveMods(custom, false, false)).toEqual(custom);
  });

  it('flips note coordinates, angles, and layer move events non-destructively', () => {
    const chart: ChartData = {
      metadata: {
        title: 'T',
        artist: 'A',
        bpm: 120,
        offset: 0,
        noteColor: '#fff',
        difficulty: 'Normal',
        bgScheme: { gradientStart: '#000', gradientEnd: '#111', accentColor: '#22d3ee' },
        effectToggles: { bloom: false, dynamicBackground: false, particles: false, projection: true, gridLines: true },
      },
      notes: [
        {
          id: 'n1',
          type: 'slide',
          beat: 1,
          x: 1.2,
          y: -0.5,
          angle: 30,
          nodes: [{ beat: 2, x: -0.4, y: 0.8, angle: 15 }],
        },
      ],
      events: [
        { id: 'e1', type: 'event', eventType: 'offset_change', beat: 0, offsetX: 1, offsetY: 0.5 },
      ],
      layers: [
        {
          id: 'l1',
          offsetX: 0.2,
          offsetY: -0.3,
          events: [{ id: 'e2', type: 'event', eventType: 'offset_change', beat: 1, offsetX: -2, offsetY: 1.5 }],
        },
      ],
    };

    const flipped = applyFlipModToChart(chart, 'xy');
    expect(flipped.notes[0].x).toBe(-1.2);
    expect(flipped.notes[0].y).toBe(0.5);
    expect(flipped.notes[0].angle).toBe(210);
    expect(flipped.notes[0].nodes?.[0].x).toBe(0.4);
    expect(flipped.notes[0].nodes?.[0].y).toBe(-0.8);
    expect(flipped.events?.[0].offsetX).toBe(-1);
    expect(flipped.events?.[0].offsetY).toBe(-0.5);
    expect(flipped.layers?.[0].offsetX).toBe(-0.2);
    expect(flipped.layers?.[0].offsetY).toBe(0.3);
    expect(flipped.layers?.[0].events?.[0].offsetX).toBe(2);
    expect(flipped.layers?.[0].events?.[0].offsetY).toBe(-1.5);
    // 原谱面未被修改
    expect(chart.notes[0].x).toBe(1.2);
  });

  it('checks GOAL failure conditions including HI target impossibilities', () => {
    expect(isGoalFailed('fc', makeStats({ missCount: 0 }), 0)).toBe(false);
    expect(isGoalFailed('fc', makeStats({ missCount: 1 }), 0)).toBe(true);

    expect(isGoalFailed('ap', makeStats({ perfectCount: 2 }), 0)).toBe(false);
    expect(isGoalFailed('ap', makeStats({ goodCount: 1 }), 0)).toBe(true);

    expect(isGoalFailed('ap+', makeStats({ sPerfectCount: 5 }), 0)).toBe(false);
    expect(isGoalFailed('ap+', makeStats({ perfectCount: 1 }), 0)).toBe(true);
    // 最后一个音符才掉 Good：仍直接触发结算，且因全谱已判定完所以照常发 FC 徽章
    const lastGoodStats = makeStats({ totalNotes: 10, sPerfectCount: 9, goodCount: 1 });
    expect(isGoalFailed('ap+', lastGoodStats, 0)).toBe(true);
    expect(calcBadgeFromStats(lastGoodStats)).toBe('FC');

    // 10 个音符：满分 10_000_010。若历史最高 9_500_000，漏 1 个 Miss 后最高只能拿 9_000_009 -> 立刻失败
    expect(
      isGoalFailed('hi', makeStats({ totalNotes: 10, missCount: 1, score: 0 }), 9500000),
    ).toBe(true);
    expect(
      isGoalFailed('hi', makeStats({ totalNotes: 10, sPerfectCount: 1, score: 1000001 }), 9500000),
    ).toBe(false);
  });

  it('supports sloppy and strict JUDGE modes without causing early miss on touch or slide', () => {
    const tapNote: TapJudgeNote = { type: 'tap', timeSec: 1.0 };
    const env = { getEffectivePos: () => ({ x: 0, y: 0 }), isJudged: () => false };

    // sloppy: 150ms 内均为 S-Perfect
    setActiveJudgeMode('sloppy');
    expect(judgeTapCore([tapNote], 0, 0, 0.85, env, tapJudgeDeps)?.judgement).toBe('S-Perfect');

    // strict: Tap 在 16.67 / 40 / 125ms 分档，且在 -140ms (125~160ms) 触发 Early Miss
    setActiveJudgeMode('strict');
    expect(judgeTapCore([tapNote], 0, 0, 0.99, env, tapJudgeDeps)?.judgement).toBe('S-Perfect'); // -10ms
    expect(judgeTapCore([tapNote], 0, 0, 0.97, env, tapJudgeDeps)?.judgement).toBe('Perfect'); // -30ms
    expect(judgeTapCore([tapNote], 0, 0, 0.9, env, tapJudgeDeps)?.judgement).toBe('Good'); // -100ms
    expect(judgeTapCore([tapNote], 0, 0, 0.86, env, tapJudgeDeps)?.judgement).toBe('Miss'); // -140ms Early Miss

    // strict: Touch 早扫 (-140ms) 绝不应触发 Early Miss
    const touchState = createTouchJudgeState();
    const touchNote: TapJudgeNote = { type: 'touch', timeSec: 1.0 };
    let pointerInside = true;
    const touchEnv = {
      getEffectivePos: () => ({ x: 0, y: 0 }),
      isAnyPointerInside: () => pointerInside,
    };
    expect(processTouchCore(touchNote, 0.86, false, touchState, touchEnv, tapJudgeDeps)).toBeNull();
    pointerInside = false;
    // 到达判定面时：因 earlyJ 为 null 而不应触发 Early Miss（等待后续进入或过 160ms 才 Miss）
    expect(processTouchCore(touchNote, 1.0, false, touchState, touchEnv, tapJudgeDeps)).toBeNull();

    // strict: Slide 链晚扫 (+140ms) 也不会因 evaluateJudgement 返回 null 而误触发 Miss
    const rt = { nodes: createSlideJudgeNodes<string>(1), headReleasePending: false };
    const boundRec: Record<string, boolean> = {};
    const commits: string[] = [];
    processSlideCore({
      nodes: [{ x: 0, y: 0, timeSec: 1.0 }],
      rt,
      bound: recordBinding(boundRec),
      pointers: [{ id: 'p1', x: 0, y: 0, down: true }],
      curTime: 1.14,
      autoPlay: false,
      commit: (_i, j) => commits.push(j),
    });
    expect(commits).toEqual(['S-Perfect']); // arrivalChecked 首帧在盒内直接 S-Perfect
  });

  it('builds dynamic timing bar color stops matching judge windows', () => {
    const sloppy = buildTimingBandStops(160, 160, 160);
    // sloppy 档全段没有黄色和蓝色
    expect(sloppy.some(([, c]) => c === '#ffd700' || c === '#38bdf8')).toBe(false);
    expect(sloppy.some(([, c]) => c === '#ff8c00')).toBe(true);

    const strict = buildTimingBandStops(16.67, 40, 125);
    // strict 档包含橙、黄、蓝、红四段且保持单调递增断点
    expect(strict.some(([, c]) => c === '#ff8c00')).toBe(true);
    expect(strict.some(([, c]) => c === '#ffd700')).toBe(true);
    expect(strict.some(([, c]) => c === '#38bdf8')).toBe(true);
    expect(strict.some(([, c]) => c === '#ef4444')).toBe(true);
    for (let i = 1; i < strict.length; i++) {
      expect(strict[i][0]).toBeGreaterThanOrEqual(strict[i - 1][0]);
    }
  });

  it('does not award FC/AP/AP+ badges when chart is incomplete', () => {
    expect(calcBadgeFromStats(makeStats({ totalNotes: 10, sPerfectCount: 5 }))).toBeNull();
    expect(calcBadgeFromStats(makeStats({ totalNotes: 10, sPerfectCount: 10 }))).toBe('AP+');
    expect(calcBadgeFromStats(makeStats({ totalNotes: 10, sPerfectCount: 8, perfectCount: 2 }))).toBe('AP');
    expect(calcBadgeFromStats(makeStats({ totalNotes: 10, sPerfectCount: 8, goodCount: 2 }))).toBe('FC');
  });
});
