import { describe, expect, it, vi } from 'vitest';
import {
  createPointerTimeline,
  eventToChartTime,
  findPointerHitTimeInWindow,
  observeInputEventTimeStamp,
  prunePointerTimeline,
  recordPointerSample,
  resetInputTimeStampWatermark,
} from '../../shared/inputTimeline';
import { processSlideCore, setBinding } from '../slideJudge';
import { createTouchJudgeState, processTouchCore, tapJudgeDeps } from '../tapJudge';
import { createEngineState2D } from '../../renderers/canvas2d/engineState';
import { globalAudio } from '../../audio/AudioManager';
import type { ChartData, JudgementFeedback } from '../../types/game';

describe('frame-rate-independent judgement', () => {
  it('eventToChartTime maps event.timeStamp lag back to exact chart time', () => {
    resetInputTimeStampWatermark();
    expect(eventToChartTime(950, 1000, 12.0, 1)).toBeCloseTo(11.95, 5);
    expect(eventToChartTime(950, 1000, 12.0, 2)).toBeCloseTo(11.9, 5);
    // Ignores out-of-range or mismatched clock origins
    expect(eventToChartTime(1700000000000, 1000, 12.0, 1)).toBe(12.0);
    expect(eventToChartTime(undefined, 1000, 12.0, 1)).toBe(12.0);
  });

  it('ignores WebKit stale timestamps reused after a newer touch event', () => {
    resetInputTimeStampWatermark();
    expect(eventToChartTime(1000, 1100, 5.0, 1)).toBeCloseTo(4.9, 5);
    // Lifecycle events with correct timestamps raise the watermark.
    observeInputEventTimeStamp(1200, 1195);
    // WebKit reuses the older gesture timestamp for the next pointerdown.
    expect(eventToChartTime(1000, 1550, 6.0, 1)).toBe(6.0);
    expect(eventToChartTime(900, 1600, 7.0, 1)).toBe(7.0);
    // Equal timestamps are legitimate for two fingers in the same touch batch.
    expect(eventToChartTime(1200, 1210, 8.0, 1)).toBeCloseTo(7.99, 5);
  });

  it('rejects a gesture timestamp reused long after the first finger batch', () => {
    resetInputTimeStampWatermark();
    expect(eventToChartTime(14098, 14115, 3.071, 1)).toBeCloseTo(3.054, 2);
    expect(eventToChartTime(14098, 14117, 3.072, 1)).toBeCloseTo(3.053, 2);
    // Same timestamp 449ms later is WebKit's frozen gesture timestamp.
    expect(eventToChartTime(14098, 14566, 3.502, 1)).toBe(3.502);
    // Even 50ms reuse must not backdate the judgement time.
    expect(eventToChartTime(14098, 14170, 3.170, 1)).toBe(3.170);
  });

  it('bounds observed timestamps so epoch/future values cannot poison the watermark', () => {
    resetInputTimeStampWatermark();
    observeInputEventTimeStamp(1700000000000, 1000);
    observeInputEventTimeStamp(5000, 1000);
    expect(eventToChartTime(950, 1000, 12.0, 1)).toBeCloseTo(11.95, 5);
  });

  it('processTouchCore detects inter-frame pointer sweeps via PointerTimeline during a frame stall', () => {
    const tl = createPointerTimeline();
    // Frame N at t=1.90s, then a 300ms stutter until Frame N+1 at t=2.20s.
    // Finger swept across (0, 0) between t=1.96s and t=2.04s, hitting box at t=2.00s!
    recordPointerSample(tl, 1, -1.5, 0, true, true, 1.96);
    recordPointerSample(tl, 1, 1.5, 0, true, true, 2.04);

    const state = createTouchJudgeState();
    const note = { type: 'touch', timeSec: 2.0, x: 0, y: 0 };
    const dec = processTouchCore(
      note,
      2.20,
      false,
      state,
      {
        getEffectivePos: (n) => ({ x: n.x, y: n.y }),
        isAnyPointerInside: () => false, // current frame pointer is already outside!
        findHitTimeInWindow: (x, y, half, w0, w1) =>
          findPointerHitTimeInWindow(tl, x, y, half, w0, w1, false),
      },
      tapJudgeDeps,
    );

    expect(dec).not.toBeNull();
    expect(dec?.judgement).toBe('S-Perfect');
    expect(Math.abs(dec?.dtMs ?? 999)).toBeLessThan(60);

    prunePointerTimeline(tl, 2.5);
    expect(findPointerHitTimeInWindow(tl, 0, 0, 0.5, 1.8, 2.2)).toBeNull();
  });

  it('processSlideCore AutoPlay commits S-Perfect for all nodes crossed in a single lag spike', () => {
    const nodes = [
      { x: 0, y: 0, timeSec: 1.0 },
      { x: 0.5, y: 0, timeSec: 1.1 },
      { x: 1.0, y: 0, timeSec: 1.2 },
    ];
    const rt = {
      boundPointerIds: new Set<number>(),
      headReleasePending: false,
      nodes: nodes.map(() => ({
        judged: false,
        missLocked: false,
        everInZone: false,
        lastInsideTime: null,
        lastInsidePointerId: null,
        arrivalChecked: false,
        tailLockedSPerfect: false,
        earlySPLocked: false,
        earlyTouchIds: [],
      })),
    };
    const commits: Array<{ idx: number; j: string }> = [];

    // Lag spike jumps straight to curTime = 1.5s (> HIT_WINDOW_MS past all 3 nodes)
    processSlideCore<number>({
      nodes,
      rt,
      bound: setBinding(rt.boundPointerIds),
      pointers: [],
      curTime: 1.5,
      autoPlay: true,
      commit: (idx, j) => commits.push({ idx, j }),
    });

    expect(commits).toEqual([
      { idx: 0, j: 'S-Perfect' },
      { idx: 1, j: 'S-Perfect' },
      { idx: 2, j: 'S-Perfect' },
    ]);
  });

  it('2D engine AutoPlay never drops tap/touch/slide notes across a multi-second lag spike', () => {
    const sfxSpy = vi.spyOn(globalAudio, 'playHitSound').mockImplementation(() => {});
    const feedbacks: JudgementFeedback[] = [];
    const chart: ChartData = {
      metadata: {
        title: 'Lag Spike Test',
        artist: 'Test',
        difficulty: 'Hard Lv.5',
        bpm: 120, // 1 beat = 0.5s
        offset: 0,
        noteColor: '#00f0ff',
        bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1b072c', accentColor: '#00f0ff' },
        effectToggles: { bloom: true, dynamicBg: true, projection: true, gridLines: true },
      },
      notes: [
        { id: 't1', type: 'tap', beat: 4, x: 0, y: 0 }, // 2.0s
        { id: 'h1', type: 'touch', beat: 6, x: 0.4, y: 0 }, // 3.0s
        {
          id: 's1',
          type: 'slide',
          beat: 7, // 3.5s
          x: -0.4,
          y: 0,
          nodes: [
            { beat: 7.5, x: 0, y: 0 }, // 3.75s
            { beat: 8, x: 0.4, y: 0 }, // 4.0s
          ],
        },
        { id: 't2', type: 'tap', beat: 12, x: 0, y: 0 }, // 6.0s
      ],
    };

    const engine = createEngineState2D({
      getProps: () => ({
        speedMultiplier: 1,
        noteRenderDistance: 70,
        noteSizeScale: 1,
        autoPlay: true,
        isEditorMode: false,
        isPlaying: true,
        gameTime: 0,
        onJudgement: (fb) => feedbacks.push(fb),
      }),
      renderState: { dirty: false },
      firstFrameReportedRef: { current: false },
      clearJudgeMarks: () => {},
      screenToWorld: () => ({ x: 0, y: 0 }),
      spawnBurst: () => {},
      getHandleEditorDown: () => () => {},
    });

    engine.resetGame(chart);
    engine.processAllNotes(1.0);
    expect(feedbacks).toHaveLength(0);

    // Simulate a 3.5s frame freeze (curTime jumps straight from 1.0s to 4.5s)
    engine.processAllNotes(4.5);
    expect(feedbacks).toHaveLength(5); // t1 + h1 + 3 slide nodes
    expect(feedbacks.every((f) => f.type === 'S-Perfect')).toBe(true);
    expect(engine.game.counts.Miss).toBe(0);

    engine.processAllNotes(6.1);
    expect(feedbacks).toHaveLength(6);
    expect(engine.game.counts['S-Perfect']).toBe(6);
    expect(engine.game.counts.Miss).toBe(0);
    sfxSpy.mockRestore();
  });
});
