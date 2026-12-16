import { describe, it, expect, vi } from 'vitest';
import type { PreparedNote } from '../../utils/chartRuntime';
import type { JudgeSystemContext } from '../judgeContext';
import { useJudgeSystem } from '../useJudgeSystem';
import {
  createSlideJudgeNodes,
  processSlideCore,
  recordBinding,
  type SlideJudgeNode,
  type SlideJudgePointer,
  type SlideJudgeState,
} from '../../systems/slideJudge';

// 隔离外部副作用，只测绑定逻辑本身。
vi.mock('../../audio/AudioManager', () => ({
  globalAudio: { playHitSound: () => {} },
}));
vi.mock('../../utils/scoring', () => ({
  evaluateJudgement: (dt: number) => (Math.abs(dt) <= 160 ? 'Perfect' : undefined),
  calculateNoteScore: () => 0,
}));
type Ptr = { x: number; y: number; down: boolean; active: boolean; type: string };

function makeCtx(note: PreparedNote, pointers: Map<number, Ptr>, slideState: Map<string, any>, out: any[]) {
  return {
    isEditorModeRef: { current: false },
    judgedNotesRef: { current: new Set<string>() },
    judgedCountRef: { current: 0 },
    totalNotesRef: { current: 1 },
    chartRef: { current: { metadata: { bpm: 120, offset: 0, noteColor: '#fff' }, notes: [note] } },
    onJudgementRef: { current: (f: any) => out.push(f) },
    slideStateRef: { current: slideState },
    playStartTimeRef: { current: 0 },
    pointersRef: { current: pointers },
    autoPlayRef: { current: false },
    speedRef: { current: 1 },
    getAllNodes: (n: PreparedNote) => [
      { x: n.x, y: n.y, timeSec: n.timeSec, angle: 0, easing: 'linear' as const },
      ...(n.resolvedNodes ?? []).map((rn) => ({
        x: rn.x,
        y: rn.y,
        timeSec: rn.timeSec,
        angle: 0,
        easing: 'linear' as const,
      })),
    ],
    /* 以下 5 项在 #9 收口前是「可选 + 未注入降级链」，现为必填（见 judgeContext 的契约注释）。
       这里给与旧降级等价的兜底，使 8 个用例的期望值与收口前逐字一致：
       - getLandingPos 复现旧的 `{ x: nx, y: ny }`（nx/ny 来自 allNodes[idx]，即子节点自身坐标）；
       - getNoteColor / getEffectivePos / dispatchNoteTrigger / isPointerBlocked 复现旧的回退结果。 */
    getEffectivePos: (n: PreparedNote) => ({ x: n.x, y: n.y }),
    dispatchNoteTrigger: () => {},
    getLandingPos: (n: PreparedNote, childIdx?: number) => {
      const node = childIdx != null && childIdx >= 1 ? n.resolvedNodes?.[childIdx - 1] ?? n : n;
      return { x: node.x, y: node.y };
    },
    getNoteColor: () => '#fff',
    isPointerBlocked: () => false,
  } as unknown as JudgeSystemContext;
}

/** 逐帧推进：从 t0 到 t1，步长 step 秒；setter 在每帧前更新指针状态。 */
function run(
  processSlide: (note: PreparedNote, curTime: number) => void,
  note: PreparedNote,
  t0: number,
  t1: number,
  step: number,
  setter: (t: number) => void,
) {
  for (let t = t0; t <= t1 + 1e-9; t += step) {
    setter(t);
    processSlide(note, t);
  }
}

/** 构造一个 slide 头节点；距离字段填占位值（本文件只测判定逻辑，不看距离）。 */
function mkSlide(id: string): PreparedNote {
  return {
    id,
    beat: 0,
    x: 0,
    y: 0,
    type: 'slide' as const,
    timeSec: 10.0,
    scrollDist: 0,
    globalDist: 0,
    layerIdx: 0,
    resolvedNodes: [
      {
        beat: 0,
        x: 2.0,
        y: 0,
        timeSec: 10.5,
        angle: 0,
        easing: 'linear' as const,
        scrollDist: 0,
        globalDist: 0,
      },
    ],
  };
}

describe('slide 头节点绑定：早扫/划过手指 vs 真正要接的手指', () => {
  it('头节点已被判定并绑到 A 之后，晚按下的 B 仍能在窗口内加入绑定（自由加绑）', () => {
    const note = mkSlide('S1');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // A：为接其他 note 早就在按，-160ms..-40ms 划过头节点判定盒，随后划走（手指仍按着），10.10s 抬起。
    // B：本意接 slide，在头节点被判定之后（+5ms）才按下，随后滑向子节点。
    const setter = (t: number) => {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      pointers.set(1, { x: aInHeadBox ? 0 : -2.0, y: 0, down: t < 10.1, active: true, type: 'touch' });
      pointers.set(2, { x: t >= 10.4 ? 2.0 : 0, y: 0, down: t >= 10.005, active: true, type: 'touch' });
    };

    run(processSlide, note, 9.8, 10.6, 0.001, setter);

    const rt = slideState.get('S1')!;
    const head = judgements.filter((j) => j.id === 'S1#0');

    // 场景前提：头节点在 dt≈0 就被判定并只绑到 A（此时 B 尚未按下）。
    expect(head).toHaveLength(1);
    expect(head[0].deltaT).toBeLessThan(5); // 单位 ms
    expect(head[0].deltaT).toBeGreaterThanOrEqual(0);

    // 修复目标：B 即便在头节点判定之后才按下，仍被加入链上绑定。
    expect([...rt.boundPointerIds]).toContain(2);
    // A 抬起后链未断 → 子节点没有被误红锁 / 误判 Miss。
    expect(rt.nodes[1].missLocked).toBe(false);
    expect(judgements.some((j) => j.id === 'S1#1' && j.type === 'Miss')).toBe(false);
    expect(judgements.some((j) => j.id === 'S1#1')).toBe(true);
  });

  it('交叉 slide：划过的 A 仍在头节点判定盒内时，A 与 B 都能绑定，A 抬起不断链', () => {
    const note = mkSlide('S2');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // A：另一条交叉 slide 的手指，一直停在头节点判定盒内（0,0），10.2s 抬起。
    // B：本意接本 slide，+5ms 按下，随后滑向子节点。
    const setter = (t: number) => {
      pointers.set(1, { x: 0, y: 0, down: t < 10.2, active: true, type: 'touch' });
      pointers.set(2, { x: t >= 10.4 ? 2.0 : 0, y: 0, down: t >= 10.005, active: true, type: 'touch' });
    };

    // 阶段一：A、B 都按住时，两者应同时在链上（自由加绑）。
    run(processSlide, note, 9.8, 10.15, 0.001, setter);
    const rt = slideState.get('S2')!;
    expect([...rt.boundPointerIds]).toContain(1);
    expect([...rt.boundPointerIds]).toContain(2);

    // 阶段二：A 抬起（10.2s）后，B 仍在链上 → 无 misslock，子节点正常判定。
    run(processSlide, note, 10.151, 10.6, 0.001, setter);
    expect([...rt.boundPointerIds]).not.toContain(1); // 抬起的手指被正常移除
    expect([...rt.boundPointerIds]).toContain(2);
    expect(rt.nodes[1].missLocked).toBe(false);
    expect(judgements.some((j) => j.id === 'S2#1' && j.type === 'Miss')).toBe(false);
    expect(judgements.some((j) => j.id === 'S2#1')).toBe(true);
  });

  it('回归：仅划过的 A（无 B）时早扫宽容仍成立——头判 S-Perfect 且不误 misslock', () => {
    const note = mkSlide('S3');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // 只有 A：早扫过头节点后划走，手指一直按着并滑到子节点（合法早扫 / 拖入）。
    const setter = (t: number) => {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      pointers.set(1, {
        x: aInHeadBox ? 0 : t >= 10.4 ? 2.0 : -2.0,
        y: 0,
        down: true,
        active: true,
        type: 'touch',
      });
    };

    run(processSlide, note, 9.8, 10.6, 0.001, setter);

    const rt = slideState.get('S3')!;
    expect(judgements.some((j) => j.id === 'S3#0' && j.type === 'S-Perfect')).toBe(true);
    expect(rt.nodes[1].missLocked).toBe(false);
  });

  it('A 在 +10ms 抬起、B 在 +20ms 才按下/滑入：红锁延后到头窗口结束，B 接管成功不 Miss', () => {
    const note = mkSlide('S5');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // A：划过 -160..-40ms 后划走，+10ms 抬起（早于 B）。
    // B：+20ms 才在头节点处按下，随后滑向子节点。
    const setter = (t: number) => {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      pointers.set(1, { x: aInHeadBox ? 0 : -2.0, y: 0, down: t < 10.01, active: true, type: 'touch' });
      pointers.set(2, { x: t >= 10.4 ? 2.0 : 0, y: 0, down: t >= 10.02, active: true, type: 'touch' });
    };

    run(processSlide, note, 9.8, 10.6, 0.001, setter);

    const rt = slideState.get('S5')!;
    // B 在窗口内接管 → 窗口结束时有人绑定，不落红锁。
    expect([...rt.boundPointerIds]).toContain(2);
    expect(rt.nodes[1].missLocked).toBe(false);
    expect(judgements.some((j) => j.id === 'S5#1' && j.type === 'Miss')).toBe(false);
    expect(judgements.some((j) => j.id === 'S5#1')).toBe(true);
  });

  it('密集 slide：第一子节点距头节点 <160ms 时，头窗口被截断到子节点时间，接管仍生效', () => {
    // 头 10.0，第一子节点 10.05（相距 50ms < 160ms）→ 头窗口截断为 10.05。
    const note: PreparedNote = {
      id: 'S7',
      beat: 0,
      x: 0,
      y: 0,
      type: 'slide' as const,
      timeSec: 10.0,
      scrollDist: 0,
      globalDist: 0,
      layerIdx: 0,
      resolvedNodes: [
        {
          beat: 0,
          x: 2.0,
          y: 0,
          timeSec: 10.05,
          angle: 0,
          easing: 'linear' as const,
          scrollDist: 0,
          globalDist: 0,
        },
      ],
    };
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // A 划过后 +10ms 抬起；B 在 +20ms（10.02，早于截断后的窗口末端 10.05）按下并滑向子节点。
    const setter = (t: number) => {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      pointers.set(1, { x: aInHeadBox ? 0 : -2.0, y: 0, down: t < 10.01, active: true, type: 'touch' });
      pointers.set(2, { x: t >= 10.03 ? 2.0 : 0, y: 0, down: t >= 10.02, active: true, type: 'touch' });
    };

    run(processSlide, note, 9.8, 10.3, 0.001, setter);

    const rt = slideState.get('S7')!;
    expect(rt.nodes[1].missLocked).toBe(false);
    expect(judgements.some((j) => j.id === 'S7#1' && j.type === 'Miss')).toBe(false);
    expect(judgements.some((j) => j.id === 'S7#1')).toBe(true);
  });

  it('回归：A 抬起后无人接管 → 头窗口结束时仍裁定红锁并判 Miss', () => {
    const note = mkSlide('S6');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    // A 划过后 +10ms 抬起，此后没有任何手指接管。
    const setter = (t: number) => {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      pointers.set(1, { x: aInHeadBox ? 0 : -2.0, y: 0, down: t < 10.01, active: true, type: 'touch' });
    };

    run(processSlide, note, 9.8, 10.8, 0.001, setter);

    const rt = slideState.get('S6')!;
    expect(rt.nodes[1].missLocked).toBe(true);
    expect(judgements.some((j) => j.id === 'S6#1' && j.type === 'Miss')).toBe(true);
  });

  it('2D / Lite 形态（字符串 id + Record 绑定容器）下核心行为一致', () => {
    // 覆盖 GameCanvas2D / Lite 用的适配形态：id 为 string、绑定容器为 Record。
    const nodes: SlideJudgeNode[] = [
      { x: 0, y: 0, timeSec: 10.0 },
      { x: 2.0, y: 0, timeSec: 10.5 },
    ];
    const boundRec: Record<string, boolean> = {};
    const rt: SlideJudgeState<string> = {
      nodes: createSlideJudgeNodes<string>(2),
      headReleasePending: false,
    };
    const bound = recordBinding(boundRec);
    const judged: string[] = [];

    // A 划过 -160..-40ms 后划走，+10ms 抬起；B +20ms 按下并滑向子节点。
    for (let t = 9.8; t <= 10.6 + 1e-9; t += 0.001) {
      const aInHeadBox = t >= 9.84 && t <= 9.96;
      const pointers: SlideJudgePointer<string>[] = [
        { id: 'A', x: aInHeadBox ? 0 : -2.0, y: 0, down: t < 10.01 },
        { id: 'B', x: t >= 10.4 ? 2.0 : 0, y: 0, down: t >= 10.02 },
      ];
      processSlideCore<string>({
        nodes,
        rt,
        bound,
        pointers,
        curTime: t,
        autoPlay: false,
        commit: (idx, j) => judged.push(`${idx}:${j}`),
      });
    }

    expect(bound.has('B')).toBe(true);
    expect(rt.nodes[1].missLocked).toBe(false);
    expect(judged).toContain('1:S-Perfect');
    expect(judged).not.toContain('1:Miss');
  });

  it('回归：无任何手指时头节点与子节点都判 Miss（不因自由加绑而漏判）', () => {
    const note = mkSlide('S4');
    const pointers = new Map<number, Ptr>();
    const slideState = new Map<string, any>();
    const judgements: any[] = [];
    const { processSlide } = useJudgeSystem(makeCtx(note, pointers, slideState, judgements), () => {});

    run(processSlide, note, 9.8, 10.8, 0.001, () => {});

    expect(judgements.some((j) => j.id === 'S4#0' && j.type === 'Miss')).toBe(true);
    expect(judgements.some((j) => j.id === 'S4#1' && j.type === 'Miss')).toBe(true);
  });
});
