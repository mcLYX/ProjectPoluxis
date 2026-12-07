import { describe, expect, it, vi } from 'vitest';
import { createEngineState2D } from '../engineState';
import type { ChartData, JudgementFeedback } from '../../../types/game';

function buildMidStartChart(): ChartData {
  // 120 BPM => 1 beat = 0.5s; beat 4 = 2s, beat 8 = 4s, beat 12 = 6s, beat 24 = 12s, beat 30 = 15s
  return {
    metadata: {
      title: 'MidStart Test',
      artist: 'Test',
      difficulty: 'Easy Lv.1',
      bpm: 120,
      offset: 0,
      noteColor: '#00f0ff',
      bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1b072c', accentColor: '#00f0ff' },
      effectToggles: { bloom: true, dynamicBackground: true, projection: true, gridLines: true },
    },
    notes: [
      { id: 'tap-early', type: 'tap', beat: 4, x: 0, y: 0 },
      { id: 'touch-early', type: 'touch', beat: 8, x: 0.5, y: 0 },
      {
        id: 'slide-early',
        type: 'slide',
        beat: 10,
        x: -0.5,
        y: 0,
        nodes: [{ beat: 12, x: 0.5, y: 0 }],
      },
      { id: 'fake-early', type: 'tap', beat: 6, x: 0, y: 0, fake: true },
      { id: 'tap-late', type: 'tap', beat: 24, x: 0, y: 0 },
      { id: 'touch-late', type: 'touch', beat: 30, x: 0, y: 0 },
    ],
  };
}

function makeDeps(opts: {
  gameTime?: number;
  isEditorMode?: boolean;
  onJudgement: (fb: JudgementFeedback) => void;
}) {
  return createEngineState2D({
    getProps: () => ({
      speedMultiplier: 1,
      noteRenderDistance: 70,
      noteSizeScale: 1,
      autoPlay: false,
      isEditorMode: opts.isEditorMode ?? false,
      isPlaying: true,
      gameTime: opts.gameTime,
      onJudgement: opts.onJudgement,
    }),
    renderState: { dirty: false },
    firstFrameReportedRef: { current: false },
    clearJudgeMarks: () => {},
    screenToWorld: () => ({ x: 0, y: 0 }),
    spawnBurst: () => {},
    getHandleEditorDown: () => () => {},
  });
}

describe('createEngineState2D mid-song start (P0-1)', () => {
  it('leaves all notes unjudged when starting at gameTime = 0', () => {
    const feedbacks: JudgementFeedback[] = [];
    const engine = makeDeps({ gameTime: 0, onJudgement: (fb) => feedbacks.push(fb) });
    engine.resetGame(buildMidStartChart());

    expect(engine.game.curTime).toBe(0);
    expect(engine.game.judgedCount).toBe(0);
    expect(Object.keys(engine.game.judged)).toHaveLength(0);
    expect(feedbacks).toHaveLength(0);
  });

  it('pre-skips prior notes when starting at gameTime = 10 and avoids cascading Miss', () => {
    const feedbacks: JudgementFeedback[] = [];
    const onJudgement = vi.fn((fb: JudgementFeedback) => feedbacks.push(fb));
    const engine = makeDeps({ gameTime: 10, onJudgement });
    engine.resetGame(buildMidStartChart());

    expect(engine.game.curTime).toBe(10);
    // 1 tap + 1 touch + 2 slide nodes = 4 playable hits prior to t=10 (fake note excluded)
    expect(engine.game.judgedCount).toBe(4);
    expect(engine.game.judged['tap-early']).toBe(true);
    expect(engine.game.judged['touch-early']).toBe(true);
    expect(engine.game.judged['slide-early#0']).toBe(true);
    expect(engine.game.judged['slide-early#1']).toBe(true);
    expect(engine.game.judged['fake-early']).toBeUndefined();
    expect(engine.game.judged['tap-late']).toBeUndefined();
    expect(engine.game.judged['touch-late']).toBeUndefined();

    const slideRt = engine.getSlideRt('slide-early', 2);
    expect(slideRt.nodes[0].judged).toBe(true);
    expect(slideRt.nodes[1].judged).toBe(true);

    // At t = 10.5s, earlier notes must NOT fire Miss judgements
    engine.processAllNotes(10.5);
    expect(feedbacks).toHaveLength(0);

    // Advancing past t = 12s & 15s should still judge each post-start note normally
    engine.processAllNotes(12.5);
    expect(feedbacks).toHaveLength(1);
    expect(feedbacks[0].id).toBe('tap-late');
    expect(feedbacks[0].type).toBe('Miss');

    engine.processAllNotes(15.5);
    expect(feedbacks).toHaveLength(2);
    expect(feedbacks[1].id).toBe('touch-late');
    expect(feedbacks[1].type).toBe('Miss');
    expect(engine.game.judged['tap-late']).toBe(true);
    expect(engine.game.judged['touch-late']).toBe(true);
  });

  it('does not pre-mark judged notes when isEditorMode is true', () => {
    const feedbacks: JudgementFeedback[] = [];
    const engine = makeDeps({ gameTime: 10, isEditorMode: true, onJudgement: (fb) => feedbacks.push(fb) });
    engine.resetGame(buildMidStartChart());

    expect(engine.game.judgedCount).toBe(0);
    expect(Object.keys(engine.game.judged)).toHaveLength(0);
  });
});
