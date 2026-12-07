/**
 * ChartRuntime 等价性对拍测试（判定等价是硬红线）。
 *
 * 优化只能削减「重复计算」，不能改变任何数值语义。这里把预处理层的产物与原始
 * `getScrollDistance` / `countPlayableNotes` 做逐位对拍：
 *  - 任意时刻的滚动距离：前缀和二分版本 vs 原线性扫描版本，必须**完全相同**（toBe）；
 *  - 音符 / slide 子节点的预计算 scrollDist：必须等于现算结果；
 *  - 统计量（totalNotes / lastNoteTime / maxSlideSpan）：与既有语义一致。
 *
 * 覆盖的谱面形态：无变速、单点、多点、同一时刻重复变速点、beat<=0 的变速点、
 * 负速度、零/小数速度，以及随机 fuzz。
 */
import { describe, expect, it } from 'vitest';
import {
  appendVisibleLayerCandidates,
  buildChartRuntime,
  scrollDistanceAt,
  speedAt,
  type ChartRuntime,
} from '../chartRuntime';
import { countPlayableNotes, getScrollDistance } from '../beatTime';
import type { ChartData, EventData, LayerData, NoteData } from '../../types/game';

/** bpm=60 / offset=0 ⇒ timeSec 与 beat 数值相等，便于精确构造变速点时刻。 */
function mkChart(speedEvents: Array<{ beat: number; speed: number }>, notes: NoteData[] = []): ChartData {
  const events: EventData[] = speedEvents.map((e, i) => ({
    id: `e${i}`,
    type: 'event',
    eventType: 'speed_change',
    beat: e.beat,
    speed: e.speed,
  }));
  return {
    metadata: {
      title: 't',
      artist: 'a',
      difficulty: 'd',
      bpm: 60,
      offset: 0,
      bgScheme: { gradientStart: '#000000', gradientEnd: '#111111', accentColor: '#00ffff' },
      noteColor: '#00f0ff',
    },
    notes,
    events,
  } as ChartData;
}

/** 固定种子的 LCG，保证 fuzz 可复现。 */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SAMPLE_TIMES = [-5, -1, -0.001, 0, 0.001, 0.5, 1, 1.5, 2, 3.7, 10, 100];

function assertEquivalent(chart: ChartData): void {
  const rt = buildChartRuntime(chart);
  for (const t of SAMPLE_TIMES) {
    expect(scrollDistanceAt(rt, t)).toBe(getScrollDistance(t, rt.speedPoints));
  }
  // 音符与 slide 子节点的预计算值必须等于现算值。
  for (const n of rt.notes) {
    expect(n.scrollDist).toBe(getScrollDistance(n.timeSec, rt.speedPoints));
    if (n.resolvedNodes) {
      for (const c of n.resolvedNodes) {
        expect(c.scrollDist).toBe(getScrollDistance(c.timeSec, rt.speedPoints));
      }
    }
  }
}

describe('chartRuntime — 滚动距离等价性', () => {
  it('无变速点时退化为 timeSec', () => {
    const rt = buildChartRuntime(mkChart([]));
    for (const t of SAMPLE_TIMES) {
      expect(scrollDistanceAt(rt, t)).toBe(t);
      expect(scrollDistanceAt(rt, t)).toBe(getScrollDistance(t, rt.speedPoints));
    }
  });

  it('单点变速与多点变速逐位一致', () => {
    assertEquivalent(mkChart([{ beat: 2, speed: 2 }]));
    assertEquivalent(
      mkChart([
        { beat: 1, speed: 0.5 },
        { beat: 3, speed: 3 },
        { beat: 7.25, speed: 1.25 },
      ]),
    );
  });

  it('beat<=0 的变速点只设定起始速度（不产生距离）', () => {
    assertEquivalent(
      mkChart([
        { beat: -4, speed: 3 },
        { beat: 0, speed: 2 },
        { beat: 5, speed: 0.25 },
      ]),
    );
  });

  it('同一时刻重复变速点：取最后一个速度且不产生额外距离', () => {
    assertEquivalent(
      mkChart([
        { beat: 2, speed: 4 },
        { beat: 2, speed: 0.5 },
        { beat: 2, speed: 1.75 },
        { beat: 6, speed: 2 },
      ]),
    );
  });

  it('负速度与零速度', () => {
    assertEquivalent(
      mkChart([
        { beat: 1.5, speed: -2 },
        { beat: 4, speed: 0 },
        { beat: 9, speed: 2.5 },
      ]),
    );
    const rt = buildChartRuntime(mkChart([{ beat: 1, speed: -1 }]));
    expect(rt.hasNegativeSpeed).toBe(true);
    expect(rt.minSpeed).toBe(-1);
  });

  it('随机谱面 fuzz：任意时刻逐位一致', () => {
    const rnd = lcg(20260920);
    for (let iter = 0; iter < 60; iter++) {
      const n = Math.floor(rnd() * 8);
      const beats: number[] = [];
      const evs: Array<{ beat: number; speed: number }> = [];
      for (let i = 0; i < n; i++) {
        const beat = (rnd() * 20 - 2) * 4; // 含负数时刻
        beats.push(beat);
        evs.push({ beat, speed: (rnd() * 6 - 1) * 2 }); // 含负速度
      }
      const rt = buildChartRuntime(mkChart(evs));
      for (let q = 0; q < 40; q++) {
        const t = rnd() * 90 - 10;
        expect(scrollDistanceAt(rt, t)).toBe(getScrollDistance(t, rt.speedPoints));
      }
      // 统计量应可由独立口径复算
      expect(rt.hasNegativeSpeed).toBe(evs.some((e) => e.speed < 0));
      expect(rt.minSpeed).toBe(Math.min(1, ...evs.map((e) => e.speed)));
    }
  });
});

/** `speedAt` 的对照基准：原始每帧线性扫描（等价性硬红线）。 */
function refSpeedAt(rt: ChartRuntime, t: number): number {
  let s = 1;
  for (const p of rt.speedPoints) {
    if (p.timeSec <= t) s = p.speed;
    else break;
  }
  return s;
}

describe('chartRuntime — 瞬时速度等价性', () => {
  const CASES: ChartData[] = [
    mkChart([]),
    mkChart([{ beat: 2, speed: 2 }]),
    mkChart([
      { beat: -4, speed: 3 },
      { beat: 0, speed: 2 },
      { beat: 5, speed: 0.25 },
    ]),
    mkChart([
      { beat: 2, speed: 4 },
      { beat: 2, speed: 0.5 },
      { beat: 2, speed: 1.75 },
      { beat: 6, speed: 2 },
    ]),
    mkChart([
      { beat: 1.5, speed: -2 },
      { beat: 4, speed: 0 },
      { beat: 9, speed: 2.5 },
    ]),
    // 明确升序 + 点位较多（走 speedAt 的二分快路径）。
    mkChart(Array.from({ length: 12 }, (_, i) => ({ beat: i + 1, speed: 1 + (i % 3) * 0.5 }))),
  ];

  it('与原始线性扫描逐位一致（含 beat<=0 / 重复时刻 / 负速度 / 升序多点）', () => {
    for (const chart of CASES) {
      const rt = buildChartRuntime(chart);
      for (const t of SAMPLE_TIMES) {
        expect(speedAt(rt, t)).toBe(refSpeedAt(rt, t));
      }
      // 更细密的采样（含升序快路径区间）。
      for (let t = -2; t <= 20; t += 0.05) {
        expect(speedAt(rt, t)).toBe(refSpeedAt(rt, t));
      }
    }
  });

  it('随机谱面 fuzz：与线性扫描一致', () => {
    const rnd = lcg(20261008);
    for (let iter = 0; iter < 60; iter++) {
      const n = Math.floor(rnd() * 8);
      const evs: Array<{ beat: number; speed: number }> = [];
      for (let i = 0; i < n; i++) {
        evs.push({ beat: (rnd() * 20 - 2) * 4, speed: (rnd() * 6 - 1) * 2 });
      }
      const rt = buildChartRuntime(mkChart(evs));
      for (let q = 0; q < 40; q++) {
        const t = rnd() * 90 - 10;
        expect(speedAt(rt, t)).toBe(refSpeedAt(rt, t));
      }
    }
  });
});

describe('chartRuntime — 非正流速', () => {
  it('全局 0 速度触发降级，滚动距离冻结且不产生 NaN', () => {
    const chart = mkChart([{ beat: 0, speed: 0 }], [{ id: 'n1', beat: 40, x: 0, y: 0, type: 'tap' }]);
    const rt = buildChartRuntime(chart);
    expect(rt.hasNegativeSpeed).toBe(true);
    expect(rt.minSpeed).toBe(0);
    expect(scrollDistanceAt(rt, 10)).toBe(0);
    expect(rt.notes[0].scrollDist).toBe(0);
  });

  it('图层自身的 0 速度也触发降级', () => {
    const chart = mkChart([], [{ id: 'n1', beat: 40, x: 0, y: 0, type: 'tap', layerId: 'L1' }]);
    chart.layers = [{
      id: 'L1',
      events: [{ id: 'e0', type: 'event', eventType: 'speed_change', beat: 0, speed: 0 }],
    }];
    const rt = buildChartRuntime(chart);
    expect(rt.speedPoints).toHaveLength(0);
    expect(rt.hasNegativeSpeed).toBe(true);
    expect(rt.notes[0].scrollDist).toBe(0);
  });

  it('图层自身的负速度也要触发负流速降级', () => {
    const chart = mkChart([], [{ id: 'n1', beat: 40, x: 0, y: 0, type: 'tap', layerId: 'L1' }]);
    const layer: LayerData = {
      id: 'L1',
      events: [
        { id: 'e0', type: 'event', eventType: 'speed_change', beat: 0, speed: -1 },
        { id: 'e1', type: 'event', eventType: 'speed_change', beat: 75, speed: 1 },
      ],
    };
    chart.layers = [layer];

    const rt = buildChartRuntime(chart);
    expect(rt.speedPoints).toHaveLength(0);
    expect(rt.hasNegativeSpeed).toBe(true);
    expect(rt.notes[0].scrollDist).toBe(-40);
  });

  it('多图层负速建立逐层距离索引，可合并出所有图层的候选', () => {
    const chart = mkChart([], [
      { id: 'n0', beat: 5, x: 0, y: 0, type: 'tap' },
      { id: 'n1', beat: 10, x: 0, y: 0, type: 'tap', layerId: 'L1' },
      { id: 'n2', beat: 20, x: 0, y: 0, type: 'tap', layerId: 'L2' },
    ]);
    chart.layers = [
      {
        id: 'L1',
        events: [
          { id: 'e0', type: 'event', eventType: 'speed_change', beat: 0, speed: -1 },
          { id: 'e1', type: 'event', eventType: 'speed_change', beat: 15, speed: 1 },
        ],
      },
      {
        id: 'L2',
        events: [
          { id: 'e2', type: 'event', eventType: 'speed_change', beat: 0, speed: -2 },
          { id: 'e3', type: 'event', eventType: 'speed_change', beat: 25, speed: 1 },
        ],
      },
    ];
    const rt = buildChartRuntime(chart);
    expect(rt.hasNegativeSpeed).toBe(true);
    expect(rt.notesByLayerDist).not.toBeNull();
    expect(rt.notesByLayerDist!).toHaveLength(rt.layerDist.length);
    for (const order of rt.notesByLayerDist!) {
      for (let i = 1; i < order.length; i++) {
        expect(rt.notes[order[i]].scrollDist).toBeGreaterThanOrEqual(rt.notes[order[i - 1]].scrollDist);
      }
    }

    const out = new Int32Array(rt.notes.length);
    const stamp = new Int32Array(rt.notes.length);
    const n = appendVisibleLayerCandidates(
      rt, rt.layerCurDist, 1, -1e9, 1e9, out, stamp, 1, 0,
    );
    expect(n).toBe(rt.notes.length);
    expect(new Set(Array.from(out.slice(0, n))).size).toBe(rt.notes.length);
  });
});

describe('chartRuntime — 统计量', () => {
  const notes: NoteData[] = [
    { id: 'n1', beat: 1, x: 0, y: 0, type: 'tap' },
    { id: 'n2', beat: 2, x: 1, y: 0, type: 'touch' },
    {
      id: 'n3',
      beat: 3,
      x: -1,
      y: 0.5,
      type: 'slide',
      nodes: [
        { beat: 4, x: -0.5, y: 0.5 },
        { beat: 5.5, x: 0, y: 1 },
      ],
    },
  ];

  it('totalNotes 与 countPlayableNotes 一致', () => {
    const chart = mkChart([{ beat: 2, speed: 2 }], notes);
    const rt = buildChartRuntime(chart);
    expect(rt.totalNotes).toBe(countPlayableNotes(chart));
  });

  it('lastNoteTime / maxSlideSpan 覆盖 slide 子节点', () => {
    const rt = buildChartRuntime(mkChart([], notes));
    // bpm=60 ⇒ beat 与秒相等；最后一个子节点 beat=5.5
    expect(rt.lastNoteTime).toBeCloseTo(5.5, 10);
    // slide 头 beat=3 → 末子节点 5.5，跨度 2.5
    expect(rt.maxSlideSpan).toBeCloseTo(2.5, 10);
  });
});
