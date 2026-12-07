/**
 * 图层流速 → **按图层拆滚动距离时间轴** 的语义测试。
 *
 * 流速通道是 Π 相乘：`speed_layer(t) = speed_global(t) × Π(链上各层自身 speed(t)) × Π(speedMul)`。
 * 于是滚动距离必须 `S_layer(t) = ∫ speed_layer` —— 各层**各自积分**，
 * 不能再共用一条全局曲线乘常数（那只在各层倍率为常数时才等价）。
 *
 * 两条硬红线：
 *  - **旧谱零变化**：无 layers → 只走全局曲线，与改动前逐位一致；
 *  - **判定时刻不变**：任何流速下 `S_layer(timeSec) − S_layer(timeSec) = 0`（z = JUDGE_Z）。
 *
 * 约定：bpm=60 / offset=0 ⇒ beat 与 timeSec 数值相等。
 */
import { describe, expect, it } from 'vitest';
import { buildChartRuntime, layerDistAt, updateLayerCurDist } from '../chartRuntime';
import { getScrollDistance } from '../beatTime';
import { buildLayerTree, layerSpeedTimeline, noteLayerIdx } from '../layers';
import type { ChartData, EventData, LayerData } from '../../types/game';

function mkChart(
  notes: ChartData['notes'],
  layers?: LayerData[],
  events?: EventData[]
): ChartData {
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
    ...(events ? { events } : {}),
    ...(layers ? { layers } : {}),
  };
}

const tap = (id: string, beat: number, layerId?: string) => ({
  id,
  beat,
  x: 0,
  y: 0,
  type: 'tap' as const,
  ...(layerId ? { layerId } : {}),
});

describe('图层流速：旧谱零变化', () => {
  it('无 layers 时，滚动距离仍等于全局曲线（与改动前逐位一致）', () => {
    const chart = mkChart([tap('a', 2), tap('b', 5)], undefined, [
      { id: 's1', type: 'event', eventType: 'speed_change', beat: 3, speed: 2 },
    ]);
    const rt = buildChartRuntime(chart);
    const globalAt = (t: number) => getScrollDistance(t, rt.speedPoints);

    for (const n of rt.notes) {
      expect(n.layerIdx).toBe(0);
      expect(n.scrollDist).toBe(globalAt(n.timeSec));
      expect(n.globalDist).toBe(globalAt(n.timeSec));
    }
  });
});

describe('图层流速：常数倍率（静态 speedMul）', () => {
  it('speedMul=2 的图层，距离 = 2 × 全局距离；判定时刻 z 偏移仍为 0', () => {
    const chart = mkChart([tap('a', 4, 'L2')], [{ id: 'L2', speedMul: 2 }]);
    const rt = buildChartRuntime(chart);
    const globalAt = (t: number) => getScrollDistance(t, rt.speedPoints);

    const note = rt.notes[0];
    expect(noteLayerIdx(buildLayerTree(chart), note)).toBe(1);
    // 该层无自身变速事件 → 走「全局 × 常数倍率」的等价路径
    expect(rt.layerDist[1].points).toBeNull();
    expect(rt.layerDist[1].mul).toBe(2);
    expect(note.scrollDist).toBeCloseTo(2 * globalAt(4), 10);

    // 判定时刻：z = JUDGE_Z − (S(noteT) − S(noteT)) = JUDGE_Z
    const cur = updateLayerCurDist(rt, 4);
    expect(note.scrollDist! - cur[note.layerIdx!]).toBeCloseTo(0, 10);
  });

  it('子图层的静态倍率沿祖先链连乘（2 × 0.5 = 1 → 与全局一致）', () => {
    const chart = mkChart(
      [tap('a', 3, 'child')],
      [
        { id: 'root', speedMul: 2 },
        { id: 'child', parentId: 'root', speedMul: 0.5 },
      ]
    );
    const rt = buildChartRuntime(chart);
    const globalAt = (t: number) => getScrollDistance(t, rt.speedPoints);
    expect(rt.notes[0].scrollDist).toBeCloseTo(globalAt(3), 10);
  });
});

describe('图层流速：自身 speed_change（时变 → 必须按图层积分）', () => {
  it('图层自带变速事件时，距离不再等于「全局 × 常数」，且只影响本图层', () => {
    // 全局：t=2 起速度 2；图层 L：t=1 起速度 0.5 → 该层有效速度 = 2×0.5 = 1（t≥2）
    const chart = mkChart(
      [tap('root', 4), tap('lay', 4, 'L')],
      [
        {
          id: 'L',
          events: [{ id: 'ls', type: 'event', eventType: 'speed_change', beat: 1, speed: 0.5 }],
        },
      ],
      [{ id: 'gs', type: 'event', eventType: 'speed_change', beat: 2, speed: 2 }]
    );
    const rt = buildChartRuntime(chart);
    const globalAt = (t: number) => getScrollDistance(t, rt.speedPoints);

    const rootNote = rt.notes.find((n) => n.id === 'root')!;
    const layNote = rt.notes.find((n) => n.id === 'lay')!;

    // 默认根：只受全局影响
    expect(rootNote.scrollDist).toBeCloseTo(globalAt(4), 10);
    // 顶层变速是**默认根私有**，图层 L（显式根）不继承 → 有效速度只由自身事件决定：
    // t∈[0,1) 1；t∈[1,4] 0.5 → 1 + 1.5 = 2.5
    expect(rt.layerDist[1].points).not.toBeNull();
    expect(layNote.scrollDist).toBeCloseTo(2.5, 10);
    // 与「全局距离 × 常数」明显不同（全局距离 = 2×1 + 2×2 = 6）
    expect(globalAt(4)).toBeCloseTo(6, 10);

    // 判定时刻恒为 0 偏移
    const cur = updateLayerCurDist(rt, 4);
    expect(rootNote.scrollDist! - cur[rootNote.layerIdx!]).toBeCloseTo(0, 10);
    expect(layNote.scrollDist! - cur[layNote.layerIdx!]).toBeCloseTo(0, 10);
  });

  it('layerDistAt 与音符预计算值一致（管道采样走同一条时间轴）', () => {
    const chart = mkChart(
      [tap('lay', 6, 'L')],
      [
        {
          id: 'L',
          events: [{ id: 'ls', type: 'event', eventType: 'speed_change', beat: 2, speed: 3 }],
        },
      ]
    );
    const rt = buildChartRuntime(chart);
    const note = rt.notes[0];
    for (const t of [0, 1, 2, 3.5, 6]) {
      expect(layerDistAt(rt, note.layerIdx!, t)).toBeCloseTo(
        getScrollDistance(t, rt.layerDist[note.layerIdx!].points as any),
        10
      );
    }
  });

  it('顶层变速是默认根私有：显式根图层不继承，子图层也不继承', () => {
    const chart = mkChart(
      [tap('g', 4), tap('r', 4, 'R'), tap('c', 4, 'C')],
      [
        { id: 'R' },
        { id: 'C', parentId: 'R' },
      ],
      [{ id: 'gs', type: 'event', eventType: 'speed_change', beat: 2, speed: 2 }]
    );
    const rt = buildChartRuntime(chart);
    const byId = (id: string) => rt.notes.find((n) => n.id === id)!;

    // 默认根：吃顶层变速 → 2×1 + 2×2 = 6
    expect(byId('g').scrollDist).toBeCloseTo(6, 10);
    // 显式根 / 其子图层：基底恒为 1 → 距离 = 4（不乘顶层变速）
    expect(byId('r').scrollDist).toBeCloseTo(4, 10);
    expect(byId('c').scrollDist).toBeCloseTo(4, 10);
  });

  it('合并时间轴 = base × 各层自身（断点取并集，逐段相乘；非默认根无 base）', () => {
    const chart = mkChart(
      [],
      [
        {
          id: 'L',
          speedMul: 2,
          events: [
            { id: 'a', type: 'event', eventType: 'speed_change', beat: 1, speed: 0.5 },
            { id: 'b', type: 'event', eventType: 'speed_change', beat: 3, speed: 4 },
          ],
        },
      ],
      [{ id: 'g', type: 'event', eventType: 'speed_change', beat: 2, speed: 2 }]
    );
    const tree = buildLayerTree(chart);
    const pts = layerSpeedTimeline(tree, 1, [
      { timeSec: 0, speed: 1 },
      { timeSec: 2, speed: 2 },
    ] as any);
    // 显式图层不继承 base → 断点只来自自身事件 {1, 3}：
    // 起始 1×2=2；t≥1 → 0.5×2=1；t≥3 → 4×2=8
    expect(pts.map((p) => p.timeSec)).toEqual([0, 1, 3]);
    expect(pts.map((p) => p.speed)).toEqual([2, 1, 8]);
  });
});
