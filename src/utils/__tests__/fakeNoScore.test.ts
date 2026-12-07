/**
 * 假音符（fake）/ 不计分音符（noScore）的计数口径测试。
 *
 * 硬红线：
 *  - 两种音符都**不计入 totalNotes**（countPlayableNotes 与 chartRuntime.totalNotes
 *    两个独立实现必须同口径，否则 song-end 判定 `judgedCount >= totalNotes` 失衡）；
 *  - `lastNoteTime` **仍包含**它们 —— 歌曲结束的时间兜底不受影响。
 */
import { describe, expect, it } from 'vitest';
import { countPlayableNotes } from '../beatTime';
import { buildChartRuntime } from '../chartRuntime';
import type { ChartData, NoteData } from '../../types/game';

function mkChart(notes: NoteData[]): ChartData {
  return {
    metadata: {
      title: 't',
      artist: 'a',
      difficulty: 'Custom',
      bpm: 60,
      offset: 0,
      bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1a0d2e', accentColor: '#00f0ff' },
      noteColor: '#00f0ff',
      effectToggles: { bloom: true, dynamicBackground: true, particles: true, projection: true, gridLines: true },
    },
    notes,
  };
}

const pos = { x: 0, y: 0 };

describe('fake / noScore 计数口径', () => {
  it('正常谱面：数量 = 头 + slide 子节点（回归基准）', () => {
    const chart = mkChart([
      { id: 'a', beat: 1, ...pos, type: 'tap' },
      { id: 's', beat: 2, ...pos, type: 'slide', nodes: [{ beat: 3, x: 1, y: 1 }] },
    ]);
    expect(countPlayableNotes(chart)).toBe(3);
    expect(buildChartRuntime(chart).totalNotes).toBe(3);
  });

  it('fake 音符（含整条 slide 链）不计入总数', () => {
    const chart = mkChart([
      { id: 'a', beat: 1, ...pos, type: 'tap', fake: true },
      { id: 's', beat: 2, ...pos, type: 'slide', fake: true, nodes: [{ beat: 3, x: 1, y: 1 }] },
      { id: 'b', beat: 4, ...pos, type: 'tap' },
    ]);
    expect(countPlayableNotes(chart)).toBe(1);
    expect(buildChartRuntime(chart).totalNotes).toBe(1);
  });

  it('noScore 音符不计入总数', () => {
    const chart = mkChart([
      { id: 'a', beat: 1, ...pos, type: 'tap', noScore: true },
      { id: 'b', beat: 2, ...pos, type: 'touch', noScore: true },
      { id: 'c', beat: 3, ...pos, type: 'tap' },
    ]);
    expect(countPlayableNotes(chart)).toBe(1);
    expect(buildChartRuntime(chart).totalNotes).toBe(1);
  });

  it('lastNoteTime 仍包含 fake 音符（结束时间兜底不变）', () => {
    const chart = mkChart([
      { id: 'a', beat: 1, ...pos, type: 'tap' },
      { id: 'f', beat: 10, ...pos, type: 'tap', fake: true },
    ]);
    const rt = buildChartRuntime(chart);
    expect(rt.totalNotes).toBe(1);
    expect(rt.lastNoteTime).toBeCloseTo(10, 6);
  });
});
