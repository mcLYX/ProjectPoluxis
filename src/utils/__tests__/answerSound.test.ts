import { describe, expect, it } from 'vitest';
import type { ChartData, NoteType } from '../../types/game';
import { AnswerSoundScheduler, buildAnswerSoundTimeline } from '../answerSound';

function makeTestChart(): ChartData {
  return {
    metadata: {
      title: 'Test',
      artist: 'Test',
      bpm: 120,
      offset: 0,
      noteColor: '#ffffff',
      difficulty: 'Normal',
      bgScheme: { gradientStart: '#000', gradientEnd: '#111', accentColor: '#22d3ee' },
      effectToggles: { bloom: false, dynamicBackground: false, particles: false, projection: true, gridLines: true },
    },
    notes: [
      {
        id: 'n-fake',
        type: 'tap',
        beat: 1,
        x: 0,
        y: 0,
        fake: true,
      },
      {
        id: 'n-slide',
        type: 'slide',
        beat: 4,
        x: 0,
        y: 0,
        nodes: [
          { beat: 5, x: 1, y: 0 },
          { beat: 6, x: 2, y: 0 },
        ],
      },
      {
        id: 'n-tap',
        type: 'tap',
        beat: 2,
        x: 0,
        y: 0,
      },
      {
        id: 'n-touch',
        type: 'touch',
        beat: 3,
        x: 0,
        y: 0,
      },
    ],
  };
}

describe('answerSound', () => {
  it('builds sorted timeline excluding fake notes and expanding slide nodes', () => {
    const timeline = buildAnswerSoundTimeline(makeTestChart());
    expect(timeline).toEqual([
      { timeSec: 1.0, type: 'tap' },
      { timeSec: 1.5, type: 'touch' },
      { timeSec: 2.0, type: 'slide' },
      { timeSec: 2.5, type: 'slide' },
      { timeSec: 3.0, type: 'slide' },
    ]);
  });

  it('triggers sounds monotonically and handles audio offset & seek without replaying past notes', () => {
    const chart = makeTestChart();
    const scheduler = new AnswerSoundScheduler();
    scheduler.setChart(chart);

    const emitted: NoteType[] = [];
    const emit = (t: NoteType) => emitted.push(t);

    // 模拟 -100ms 延迟调整：chartTime = 0.9s -> audioTime = 1.0s，提前 100ms 触发 tap
    scheduler.update(0.95, emit);
    expect(emitted).toEqual([]);

    scheduler.update(1.0, emit);
    expect(emitted).toEqual(['tap']);

    // 同一帧或后续未到下一音符不重复触发
    scheduler.update(1.49, emit);
    expect(emitted).toEqual(['tap']);

    // 正常逐步推进：1.5s touch、2.0s slide、2.5s slide
    scheduler.update(1.65, emit);
    scheduler.update(1.85, emit);
    scheduler.update(2.05, emit);
    scheduler.update(2.25, emit);
    scheduler.update(2.45, emit);
    scheduler.update(2.55, emit);
    expect(emitted).toEqual(['tap', 'touch', 'slide', 'slide']);

    // 向前/向后 seek 到 2.2s（只应在 2.5s 之后重新触发 slide）
    emitted.length = 0;
    scheduler.update(2.2, emit);
    expect(emitted).toEqual([]);

    scheduler.update(2.4, emit);
    scheduler.update(2.6, emit);
    expect(emitted).toEqual(['slide']);

    // 大幅向后拖进度条（如 0.5 -> 2.8）：不应连响中间跳过的音符
    emitted.length = 0;
    scheduler.seek(0.5, 1);
    scheduler.update(2.8, emit, { seekSerial: 1 });
    expect(emitted).toEqual([]);

    // seekSerial 变化（即使是小幅向后 seek）也不应连响
    scheduler.seek(1.2, 2);
    scheduler.update(1.6, emit, { seekSerial: 3 });
    expect(emitted).toEqual([]);

    scheduler.seek(2.9, 3);
    scheduler.update(3.1, emit, { seekSerial: 3 });
    expect(emitted).toEqual(['slide']);
  });

  it('supports resolvedNodes produced by resolveChart during gameplay', () => {
    const resolvedChart = {
      ...makeTestChart(),
      notes: [
        {
          id: 'n-slide-resolved',
          type: 'slide',
          beat: 4,
          timeSec: 2.0,
          x: 0,
          y: 0,
          nodes: undefined,
          resolvedNodes: [
            { beat: 5, timeSec: 2.5, x: 1, y: 0 },
            { beat: 6, timeSec: 3.0, x: 2, y: 0 },
          ],
        },
      ],
    } as unknown as ChartData;

    expect(buildAnswerSoundTimeline(resolvedChart)).toEqual([
      { timeSec: 2.0, type: 'slide' },
      { timeSec: 2.5, type: 'slide' },
      { timeSec: 3.0, type: 'slide' },
    ]);
  });
});
