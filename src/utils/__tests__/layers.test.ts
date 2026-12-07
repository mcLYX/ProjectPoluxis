/**
 * 图层（Layer）三通道合成测试。
 *
 * 两条硬红线：
 *  - **旧谱零变化**：没有 `layers` 的谱面，偏移必须恒为 (0,0)、流速恒为 1、
 *    音符色恒落到全局 —— 这是向后兼容的全部依据；
 *  - **三通道合成规则互不相同**：offset 是 Σ、speed 是 Π、noteColor 是就近继承。
 *
 * 约定：bpm=60 / offset=0 ⇒ beat 与 timeSec 数值相等，便于精确构造时刻。
 */
import { describe, expect, it } from 'vitest';
import {
  buildLayerTree,
  layerOffsetAt,
  layerSpeedMul,
  landingPos,
  noteLayerIdx,
  resolveLayerNoteColor,
  resolvedNotePosAt,
  toStoredPos,
} from '../layers';
import { EASING_FNS, EASING_XY_FNS } from '../easing';
import type { ChartData, EventData, LayerData } from '../../types/game';

function mkChart(layers?: LayerData[], events?: EventData[]): ChartData {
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
    notes: [],
    ...(events ? { events } : {}),
    ...(layers ? { layers } : {}),
  };
}

function offEvt(beat: number, offsetX: number, offsetY: number, extra: Partial<EventData> = {}): EventData {
  return {
    id: `e${beat}`,
    type: 'event',
    eventType: 'offset_change',
    beat,
    offsetX,
    offsetY,
    ...extra,
  };
}

describe('图层：旧谱零变化（向后兼容硬红线）', () => {
  it('没有 layers 时，偏移恒为 0、流速恒为 1、颜色落到全局', () => {
    const tree = buildLayerTree(mkChart());
    expect(tree.nodes.length).toBe(1);

    for (const t of [0, 1.7, 99]) {
      expect(layerOffsetAt(tree, 0, t)).toEqual({ x: 0, y: 0, angle: 0 });
    }
    expect(layerSpeedMul(tree, 0)).toBe(1);
    expect(resolveLayerNoteColor(tree, 0, '#00f0ff')).toBe('#00f0ff');
  });

  it('音符不带 layerId 时归到默认根图层，显示位置等于原坐标', () => {
    const tree = buildLayerTree(mkChart());
    const note = { x: 1.25, y: -0.5, timeSec: 3 };
    expect(noteLayerIdx(tree, note)).toBe(0);
    expect(resolvedNotePosAt(tree, note, 0)).toEqual({ x: 1.25, y: -0.5 });
    expect(landingPos(tree, note)).toEqual({ x: 1.25, y: -0.5 });
  });
});

describe('图层：offset_change 时间轴', () => {
  it('瞬时事件（无 duration）在事件时刻跳到目标值', () => {
    const tree = buildLayerTree(mkChart(undefined, [offEvt(2, -1, 0)]));
    expect(layerOffsetAt(tree, 0, 1.99)).toEqual({ x: 0, y: 0, angle: 0 });
    expect(layerOffsetAt(tree, 0, 2)).toEqual({ x: -1, y: 0, angle: 0 });
    expect(layerOffsetAt(tree, 0, 50)).toEqual({ x: -1, y: 0, angle: 0 });
  });

  it('线性过渡在 duration 内插值，之后保持', () => {
    const tree = buildLayerTree(mkChart(undefined, [offEvt(2, -1, 0, { duration: 1 })]));
    expect(layerOffsetAt(tree, 0, 1.5).x).toBeCloseTo(0, 6);
    expect(layerOffsetAt(tree, 0, 2).x).toBeCloseTo(0, 6);
    expect(layerOffsetAt(tree, 0, 2.5).x).toBeCloseTo(-0.5, 6);
    expect(layerOffsetAt(tree, 0, 3).x).toBeCloseTo(-1, 6);
    expect(layerOffsetAt(tree, 0, 10).x).toBeCloseTo(-1, 6);
  });

  it('只给一个轴时，另一轴保持当前值', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(2, -1, 0), offEvt(4, undefined as unknown as number, 0.25)])
    );
    // beat 4 的事件只改 y，x 应保持 -1
    expect(layerOffsetAt(tree, 0, 4)).toEqual({ x: -1, y: 0.25, angle: 0 });
  });

  it('过渡时长单位为拍：bpm120 时 1 拍 = 0.5 秒', () => {
    const chart = mkChart(undefined, [offEvt(2, -1, 0, { duration: 1 })]);
    chart.metadata.bpm = 120; // 1 拍 = 0.5s；beat2 → t=1s
    const tree = buildLayerTree(chart);
    expect(layerOffsetAt(tree, 0, 1).x).toBeCloseTo(0, 6);
    expect(layerOffsetAt(tree, 0, 1.25).x).toBeCloseTo(-0.5, 6);
    expect(layerOffsetAt(tree, 0, 1.5).x).toBeCloseTo(-1, 6);
  });

  it('过渡被打断时，新段从「打断瞬间的真实值」继续，不跳变', () => {
    // 2→4s 线性到 (-2,0)；t=3 时真实值为 -1。3→4s 再线性到 (0,0)。
    const tree = buildLayerTree(
      mkChart(undefined, [
        offEvt(2, -2, 0, { duration: 2 }),
        offEvt(3, 0, 0, { duration: 1 }),
      ])
    );
    expect(layerOffsetAt(tree, 0, 3).x).toBeCloseTo(-1, 6); // 打断瞬间连续
    expect(layerOffsetAt(tree, 0, 3.5).x).toBeCloseTo(-0.5, 6); // 从 -1 → 0
    expect(layerOffsetAt(tree, 0, 4).x).toBeCloseTo(0, 6);
  });
});

describe('图层：offset_change 二维轨迹缓动', () => {
  // bpm=60 ⇒ beat 与秒数值相同；beat2→beat4 从 (0,0) 过渡到 (2,2)，t=3 时 τ=0.5。
  it('xiyo 的 x/y 各自按 sine-in / sine-out 插值，偏移轨迹成弧线', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(2, 2, 2, { duration: 2, easing: 'xiyo' })])
    );
    const pair = EASING_XY_FNS.xiyo;
    const mid = layerOffsetAt(tree, 0, 3);
    expect(mid.x).toBeCloseTo(2 * pair.x(0.5), 6);
    expect(mid.y).toBeCloseTo(2 * pair.y(0.5), 6);
    expect(mid.y - mid.x).toBeGreaterThan(0.5); // 弧线：不再满足 x === y
    expect(layerOffsetAt(tree, 0, 4).x).toBeCloseTo(2, 6); // 端点仍精确落位
    expect(layerOffsetAt(tree, 0, 4).y).toBeCloseTo(2, 6);
  });

  it('xsine-in 只弯折 x，y 仍为线性', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(2, 2, 2, { duration: 2, easing: 'xsine-in' })])
    );
    const mid = layerOffsetAt(tree, 0, 3);
    expect(mid.x).toBeCloseTo(2 * EASING_XY_FNS['xsine-in'].x(0.5), 6);
    expect(mid.y).toBeCloseTo(1, 6);
  });

  it('旧 4 种标量缓动在偏移过渡上逐位不变', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(2, -1, 0, { duration: 1, easing: 'sine-in' })])
    );
    expect(layerOffsetAt(tree, 0, 2.5).x).toBeCloseTo(-EASING_FNS['sine-in'](0.5), 6);
  });
});

describe('图层：树的三通道合成', () => {
  const tree = buildLayerTree(
    mkChart([
      { id: 'L1', offsetX: 1, speedMul: 2, noteColor: '#ff0000' },
      { id: 'L2', parentId: 'L1', offsetY: -0.5, speedMul: 1.5 },
    ])
  );
  const root = tree.byId[''];
  const i1 = tree.byId['L1'];
  const i2 = tree.byId['L2'];

  it('offset 是「自身 + Σ 祖先」', () => {
    expect(layerOffsetAt(tree, root, 0)).toEqual({ x: 0, y: 0, angle: 0 });
    expect(layerOffsetAt(tree, i1, 0)).toEqual({ x: 1, y: 0, angle: 0 });
    expect(layerOffsetAt(tree, i2, 0)).toEqual({ x: 1, y: -0.5, angle: 0 });
  });

  it('speed 是「自身 × Π 祖先」', () => {
    expect(layerSpeedMul(tree, root)).toBe(1);
    expect(layerSpeedMul(tree, i1)).toBe(2);
    expect(layerSpeedMul(tree, i2)).toBe(3);
  });

  it('noteColor 是就近继承（自身没有才往上找）', () => {
    expect(resolveLayerNoteColor(tree, root, '#00f0ff')).toBe('#00f0ff');
    expect(resolveLayerNoteColor(tree, i1, '#00f0ff')).toBe('#ff0000');
    expect(resolveLayerNoteColor(tree, i2, '#00f0ff')).toBe('#ff0000'); // 自身无色 → 取父
  });

  it('子图层自身有颜色时不再继承父级', () => {
    const t2 = buildLayerTree(
      mkChart([
        { id: 'A', noteColor: '#ff0000' },
        { id: 'B', parentId: 'A', noteColor: '#00ff00' },
      ])
    );
    expect(resolveLayerNoteColor(t2, t2.byId['B'], '#00f0ff')).toBe('#00ff00');
  });
});

describe('图层：根图层与放置换算', () => {
  it('显式根图层不是默认根图层的子图层（不继承其偏移）', () => {
    const chart = mkChart([{ id: 'R' }], [offEvt(0, -1, 0)]);
    const tree = buildLayerTree(chart);
    const iR = tree.byId['R'];
    expect(tree.nodes[iR].parentIdx).toBe(-1); // 根，而非默认根(idx 0)的子节点
    expect(layerOffsetAt(tree, 0, 5).x).toBeCloseTo(-1, 6); // 默认根吃顶层事件
    expect(layerOffsetAt(tree, iR, 5).x).toBeCloseTo(0, 6); // 显式根不继承
  });

  it('toStoredPos 与 resolvedNotePosAt 互逆', () => {
    const tree = buildLayerTree(mkChart(undefined, [offEvt(2, -1, 0, { duration: 1 })]));
    const idx = 0;
    const stored = toStoredPos(tree, idx, 2.4, 1.5, 2.5); // 想显示在 (2.4,1.5)
    expect(stored.x).toBeCloseTo(2.9, 6); // 偏移 -0.5 ⇒ base 要加 0.5
    expect(stored.y).toBeCloseTo(1.5, 6);

    const shown = resolvedNotePosAt(tree, { x: stored.x, y: stored.y, timeSec: 2.5 }, 2.5);
    expect(shown.x).toBeCloseTo(2.4, 6);
    expect(shown.y).toBeCloseTo(1.5, 6);
  });

  it('landingPos 按「音符自己的时间」取值，而不是播放进度', () => {
    const tree = buildLayerTree(mkChart(undefined, [offEvt(2, -4, 0, { duration: 4 })]));
    const note = { x: 0, y: 0, timeSec: 3 };
    // t=3 时偏移为 -1 ⇒ 落点 -1；若在 t=0 处取值则会得到 0
    expect(landingPos(tree, note).x).toBeCloseTo(-1, 6);
    expect(resolvedNotePosAt(tree, note, 0).x).toBeCloseTo(0, 6);
  });
});

describe('图层：角度（绕原点顺时针旋转）', () => {
  it('基坐标 (1, 0) + 图层偏移 (0, 0) + 角度 90° ⇒ 屏幕坐标 (0, -1), 角度 90°', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(0, 0, 0, { angle: 90 } as Record<string, unknown>)]),
    );
    const off = layerOffsetAt(tree, 0, 0);
    expect(off.angle).toBe(90);
    const pos = resolvedNotePosAt(tree, { x: 1, y: 0, timeSec: 1 }, 1);
    expect(pos.x).toBeCloseTo(0, 6);
    expect(pos.y).toBeCloseTo(-1, 6);
  });

  it('offset_change 角度过渡插值与局部通道保留', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [
        offEvt(2, 0, 0, { angle: 90, duration: 2 } as Record<string, unknown>),
        offEvt(6, 1, 0), // 省略 angle ⇒ 保持 90°
      ]),
    );
    expect(layerOffsetAt(tree, 0, 3).angle).toBeCloseTo(45, 6);
    expect(layerOffsetAt(tree, 0, 4).angle).toBeCloseTo(90, 6);
    expect(layerOffsetAt(tree, 0, 6)).toEqual({ x: 1, y: 0, angle: 90 });
  });

  it('父子图层组合：子图层偏移先受父图层旋转影响，角度叠加', () => {
    const tree = buildLayerTree(
      mkChart([
        { id: 'P', angle: 90 },
        { id: 'C', parentId: 'P', offsetX: 1, offsetY: 0, angle: 45 },
      ]),
    );
    const off = layerOffsetAt(tree, tree.byId['C'], 0);
    expect(off.x).toBeCloseTo(0, 6);
    expect(off.y).toBeCloseTo(-1, 6);
    expect(off.angle).toBeCloseTo(135, 6);
  });

  it('带平移与旋转时 toStoredPos 与 resolvedNotePosAt 互逆', () => {
    const tree = buildLayerTree(
      mkChart(undefined, [offEvt(0, 0.5, -0.25, { angle: 37 } as Record<string, unknown>)]),
    );
    const stored = toStoredPos(tree, 0, 1.2, -0.8, 1);
    const shown = resolvedNotePosAt(tree, { x: stored.x, y: stored.y, timeSec: 1 }, 1);
    expect(shown.x).toBeCloseTo(1.2, 6);
    expect(shown.y).toBeCloseTo(-0.8, 6);
  });
});
