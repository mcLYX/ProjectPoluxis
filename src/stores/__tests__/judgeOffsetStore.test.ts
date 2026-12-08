import { afterEach, describe, expect, it } from 'vitest';
import { timingMarkerX } from '../../shared/timingBarMath';
import { judgeTapCore, tapJudgeDeps, type TapJudgeNote } from '../../systems/tapJudge';
import {
  applyJudgeOffset,
  getJudgeOffsetMs,
  MAX_JUDGE_OFFSET_MS,
  MIN_JUDGE_OFFSET_MS,
  setJudgeOffsetMs,
} from '../judgeOffsetStore';

describe('judgeOffset', () => {
  afterEach(() => {
    setJudgeOffsetMs(0);
  });

  it('clamps judge offset to [-160, +160] ms', () => {
    setJudgeOffsetMs(-300);
    expect(getJudgeOffsetMs()).toBe(MIN_JUDGE_OFFSET_MS);
    setJudgeOffsetMs(250);
    expect(getJudgeOffsetMs()).toBe(MAX_JUDGE_OFFSET_MS);
    setJudgeOffsetMs(-100);
    expect(getJudgeOffsetMs()).toBe(-100);
  });

  it('shifts judgement window and centers timing bar at the offset', () => {
    setJudgeOffsetMs(-100);
    const note: TapJudgeNote = { type: 'tap', timeSec: 1.0 };
    const env = { getEffectivePos: () => ({ x: 0, y: 0 }), isJudged: () => false };

    // 原始 -100ms (0.900s) 击打 -> dtMs = 0，S-Perfect，彩虹条正中间 (0.5)
    const centerHit = judgeTapCore([note], 0, 0, applyJudgeOffset(0.9), env, tapJudgeDeps);
    expect(centerHit?.judgement).toBe('S-Perfect');
    expect(centerHit?.dtMs).toBeCloseTo(0, 5);
    expect(timingMarkerX(centerHit!.judgement, centerHit!.dtMs)).toBeCloseTo(0.5, 5);

    // 原始 -140ms..-60ms 内侧 (-139ms / -61ms) 处于 S-Perfect 区间 (-40..+40ms)
    const spEarly = judgeTapCore([note], 0, 0, applyJudgeOffset(0.861), env, tapJudgeDeps);
    const spLate = judgeTapCore([note], 0, 0, applyJudgeOffset(0.939), env, tapJudgeDeps);
    expect(spEarly?.judgement).toBe('S-Perfect');
    expect(spLate?.judgement).toBe('S-Perfect');

    // 原始 -260ms (0.740s) 与 +60ms (1.060s) 为总判定边界
    const winEarly = judgeTapCore([note], 0, 0, applyJudgeOffset(0.741), env, tapJudgeDeps);
    const winLate = judgeTapCore([note], 0, 0, applyJudgeOffset(1.059), env, tapJudgeDeps);
    expect(winEarly?.judgement).toBe('Good');
    expect(winLate?.judgement).toBe('Good');

    // 超出 +60ms（如 +70ms）则不可命中
    const tooLate = judgeTapCore([note], 0, 0, applyJudgeOffset(1.07), env, tapJudgeDeps);
    expect(tooLate).toBeNull();
  });
});
