/**
 * 谱面解析 / 导出回归测试（兼容性唯一的锁）。
 *
 * 三条硬红线（对应设计文档 §2.6 / §5）：
 *  1. **单根图层的导出兼容旧格式**：不写 `layers`、不写 `layerId`、不写 `schemaVersion`；
 *     `effectToggles` 过渡期额外双写 `dynamicBackground` 与旧 `particles`；
 *  2. **round-trip 稳定**：export → parse → export 两次结果完全一致，且二次解析无 warning；
 *  3. **扩展字段透传**：`layerId` / `fake` / `noScore` 必须活下来，废弃的 `speedMul` 必须被丢掉。
 *
 * 另外锁住解析层的**自愈规则**（重复 id / 悬挂 parentId / 循环引用 / base 不裁剪），
 * 这些一旦退化，谱面会被静默改坏而不报错。
 */
import { describe, expect, it } from 'vitest';
import { parseAndValidateChart, exportChartJson } from '../chartParser';
import type { ChartData } from '../../types/game';

/** 一张「完整字段」的旧谱面（v1 形态：没有 layers / layerId / schemaVersion）。 */
function oldChart(): any {
  return {
    metadata: {
      title: 'Old Song',
      artist: 'Old Artist',
      difficulty: 'Custom Lv.9',
      bpm: 120,
      offset: 0.5,
      bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1a0d2e', accentColor: '#00f0ff' },
      noteColor: '#00f0ff',
      effectToggles: { bloom: true, particles: false, projection: true, gridLines: false },
    },
    notes: [
      { id: 'n1', beat: 1, x: 0.5, y: -0.5, type: 'tap' },
      { id: 'n2', beat: 2, x: -1.2, y: 0.8, type: 'touch' },
      {
        id: 'n3', beat: 3, x: 0, y: 0, type: 'slide',
        nodes: [{ beat: 3.5, x: 1, y: 0.5 }, { beat: 4, x: 2, y: -0.5 }],
      },
    ],
    events: [
      { id: 'e1', type: 'event', eventType: 'speed_change', beat: 2, speed: 1.5 },
      { id: 'e2', type: 'event', eventType: 'bg_change', beat: 4, gradientStart: '#111111', gradientEnd: '#222222' },
      { id: 'e3', type: 'event', eventType: 'text_display', beat: 5, text: 'hi', x: 0, y: 0.5 },
    ],
  };
}

/** export → parse → export：返回两次导出文本与二次解析结果。 */
function roundTrip(input: unknown): { once: string; twice: string; chart: ChartData; warnings?: string[] } {
  const r1 = parseAndValidateChart(input);
  expect(r1.valid).toBe(true);
  const once = exportChartJson(r1.chart as ChartData);
  const r2 = parseAndValidateChart(once);
  expect(r2.valid).toBe(true);
  const twice = exportChartJson(r2.chart as ChartData);
  return { once, twice, chart: r2.chart as ChartData, warnings: r2.warnings };
}

describe('旧谱（单根图层）：导出逐字等同旧格式', () => {
  it('不写 layers / layerId / schemaVersion', () => {
    const { once } = roundTrip(oldChart());
    expect(once).not.toContain('"layers"');
    expect(once).not.toContain('"layerId"');
    expect(once).not.toContain('"schemaVersion"');
  });

  it('round-trip 稳定：二次导出与首次完全一致，且二次解析无 warning', () => {
    const { once, twice, warnings } = roundTrip(oldChart());
    expect(twice).toBe(once);
    expect(warnings).toBeUndefined();
  });

  it('notes / events / metadata 内容在往返后保持', () => {
    const { chart } = roundTrip(oldChart());
    expect(chart.notes.map((n) => n.id)).toEqual(['n1', 'n2', 'n3']);
    expect(chart.notes[2].nodes?.length).toBe(2);
    expect(chart.events?.map((e) => e.eventType)).toEqual(['speed_change', 'bg_change', 'text_display']);
    expect(chart.metadata.bpm).toBe(120);
    expect(chart.metadata.effectToggles?.dynamicBackground).toBe(false);
    // Legacy alias stays for old readers, but new code reads dynamicBackground.
    expect(chart.metadata.effectToggles?.particles).toBe(false);
  });

  it('layers 为空数组时被剥掉，不写进导出', () => {
    const input = oldChart();
    input.layers = [];
    const { once } = roundTrip(input);
    expect(once).not.toContain('"layers"');
    expect(once).not.toContain('"schemaVersion"');
  });

  it('新 dynamicBackground 优先于旧 particles，并双写兼容字段', () => {
    const input = oldChart();
    input.metadata.effectToggles = {
      bloom: true,
      particles: true,
      dynamicBackground: false,
      projection: true,
      gridLines: true,
    };
    const { once, chart } = roundTrip(input);

    expect(chart.metadata.effectToggles?.dynamicBackground).toBe(false);
    expect(chart.metadata.effectToggles?.particles).toBe(false);
    expect(once).toContain('"dynamicBackground": false');
    expect(once).toContain('"particles": false');
  });
});

describe('v2 谱（含显式图层）：写出 layers 并标记 schemaVersion', () => {
  it('导出带 layers + schemaVersion=v2，且往返后图层与归属保持', () => {
    const input = oldChart();
    input.layers = [
      { id: 'L1', name: 'B' },
      { id: 'L2', parentId: 'L1', speedMul: 2, noteColor: '#ff0000' },
    ];
    input.notes[0].layerId = 'L1';
    input.notes[1].layerId = 'L2';
    const { once, twice, chart, warnings } = roundTrip(input);

    expect(once).toContain('"schemaVersion": "v2"');
    expect(twice).toBe(once);
    expect(warnings).toBeUndefined();
    expect(chart.layers?.map((l) => l.id)).toEqual(['L1', 'L2']);
    expect(chart.layers?.[1].parentId).toBe('L1');
    expect(chart.notes.find((n) => n.id === 'n1')?.layerId).toBe('L1');
    expect(chart.notes.find((n) => n.id === 'n3')?.layerId).toBeUndefined();
  });
});

describe('扩展字段透传', () => {
  it('layerId / fake / noScore 保留；废弃的 speedMul 被丢弃', () => {
    const input = oldChart();
    input.layers = [{ id: 'L1' }];
    input.notes[0].layerId = 'L1';
    input.notes[0].fake = true;
    input.notes[1].noScore = true;
    input.notes[2].speedMul = 3;
    const { chart } = roundTrip(input);

    const n0 = chart.notes.find((n) => n.id === 'n1')!;
    expect(n0.layerId).toBe('L1');
    expect(n0.fake).toBe(true);
    expect(chart.notes.find((n) => n.id === 'n2')?.noScore).toBe(true);
    expect('speedMul' in (chart.notes.find((n) => n.id === 'n3') as any)).toBe(false);
  });

  it('slide 头节点同样保留 layerId（走 base 拷贝分支）', () => {
    const input = oldChart();
    input.layers = [{ id: 'L1' }];
    input.notes[2].layerId = 'L1';
    const { chart } = roundTrip(input);
    expect(chart.notes.find((n) => n.id === 'n3')?.layerId).toBe('L1');
  });

  it('offset_change 的 offsetX/Y/duration/easing 与 bg_change 的渐变色都透传', () => {
    const input = oldChart();
    input.events.push({
      id: 'e4', type: 'event', eventType: 'offset_change',
      beat: 6, offsetX: -1, offsetY: 0.5, duration: 2, easing: 'sine-io',
    });
    const { chart } = roundTrip(input);
    const off = chart.events!.find((e) => e.eventType === 'offset_change')!;
    expect(off.offsetX).toBe(-1);
    expect(off.offsetY).toBe(0.5);
    expect(off.duration).toBe(2);
    expect(off.easing).toBe('sine-io');
    const bg = chart.events!.find((e) => e.eventType === 'bg_change')!;
    expect(bg.gradientStart).toBe('#111111');
  });

  it('背景媒体已去谱面化：bgScheme 与 bg_change 事件的媒体字段解析时剥离、导出不写', () => {
    const input = oldChart();
    input.metadata.bgScheme.bgType = 'image' as never;
    input.metadata.bgScheme.bgImage = 'https://example.com/bg.jpg' as never;
    input.metadata.bgScheme.bgFit = 'contain' as never;
    input.metadata.bgScheme.bgOpacity = 0.8 as never;
    input.events.push({
      id: 'e5', type: 'event', eventType: 'bg_change',
      beat: 7, gradientStart: '#123456', bgImage: 'https://example.com/other.jpg',
    } as never);
    const { chart } = roundTrip(input);
    const scheme = chart.metadata.bgScheme as Record<string, unknown>;
    expect(scheme.bgType).toBeUndefined();
    expect(scheme.bgImage).toBeUndefined();
    expect(scheme.bgFit).toBeUndefined();
    expect(scheme.bgOpacity).toBeUndefined();
    // 渐变与强调色不受影响
    expect(scheme.gradientStart).toBe('#050c1e');
    const bg = chart.events!.find((e) => e.id === 'e5')! as unknown as Record<string, unknown>;
    expect(bg.bgImage).toBeUndefined();
    expect(bg.gradientStart).toBe('#123456');
  });
});

describe('base 坐标不被裁剪（图层偏移的前提）', () => {
  it('x=3.4 合法保留：偏移 -1 时它才显示在 2.4', () => {
    const input = oldChart();
    input.notes[0].x = 3.4;
    const r = parseAndValidateChart(input);
    expect(r.chart!.notes[0].x).toBe(3.4);
    // 且不应产生「坐标非法」类告警（3.4 是合法 base）
    expect(r.warnings ?? []).toEqual([]);
  });
});

describe('图层树自愈（不静默改坏谱面）', () => {
  const withLayers = (layers: any[], noteLayerId?: string) => {
    const input = oldChart();
    input.layers = layers;
    if (noteLayerId) input.notes[0].layerId = noteLayerId;
    return input;
  };

  it('重复 id：后者丢弃并告警', () => {
    const r = parseAndValidateChart(withLayers([{ id: 'A' }, { id: 'A', speedMul: 2 }]));
    expect(r.chart!.layers!.length).toBe(1);
    expect(r.warnings?.some((w) => w.includes('重复'))).toBe(true);
  });

  it('缺少 id：丢弃并告警', () => {
    const r = parseAndValidateChart(withLayers([{ name: 'no id' }]));
    expect(r.chart!.layers).toBeUndefined();
    expect(r.warnings?.some((w) => w.includes('缺少有效 id'))).toBe(true);
  });

  it('悬挂 parentId：降级为根图层并告警', () => {
    const r = parseAndValidateChart(withLayers([{ id: 'A', parentId: 'ghost' }]));
    expect(r.chart!.layers![0].parentId).toBeUndefined();
    expect(r.warnings?.some((w) => w.includes('parentId 无效'))).toBe(true);
  });

  it('循环引用：全部降级为根图层并告警', () => {
    const r = parseAndValidateChart(
      withLayers([{ id: 'A', parentId: 'B' }, { id: 'B', parentId: 'A' }])
    );
    const ls = r.chart!.layers!;
    // 环必须被打断：否则编辑器递归建树时这两个图层会互相挂成父节点。
    expect(ls.every((l) => !l.parentId)).toBe(true);
    expect(r.warnings?.some((w) => w.includes('循环引用') || w.includes('不可达'))).toBe(true);
  });

  it('音符引用不存在的图层：归回默认根并告警', () => {
    const r = parseAndValidateChart(withLayers([{ id: 'A' }], 'ghost'));
    expect(r.chart!.notes[0].layerId).toBeUndefined();
    expect(r.warnings?.some((w) => w.includes('不存在的图层'))).toBe(true);
  });

  it('非法 layerId（非字符串）：丢弃并告警', () => {
    const input = oldChart();
    input.layers = [{ id: 'A' }];
    input.notes[0].layerId = 123;
    const r = parseAndValidateChart(input);
    expect(r.chart!.notes[0].layerId).toBeUndefined();
    expect(r.warnings?.some((w) => w.includes('layerId 非法'))).toBe(true);
  });
});

describe('bg_change 位置告警（全局事件写在非根图层）', () => {
  it('写在子图层 → warning（行为仍保留，不阻断）', () => {
    const input = oldChart();
    input.layers = [
      { id: 'R' },
      {
        id: 'C', parentId: 'R',
        events: [{ id: 'ce', type: 'event', eventType: 'bg_change', beat: 2, gradientStart: '#000' }],
      },
    ];
    const r = parseAndValidateChart(input);
    expect(r.valid).toBe(true);
    expect(r.warnings?.some((w) => w.includes('bg_change'))).toBe(true);
    // 事件本身保留（背景色仍全局生效）
    expect(r.chart!.layers!.find((l) => l.id === 'C')!.events![0].eventType).toBe('bg_change');
  });

  it('写在显式根图层 → 不告警', () => {
    const input = oldChart();
    input.layers = [
      {
        id: 'R',
        events: [{ id: 're', type: 'event', eventType: 'bg_change', beat: 2, gradientStart: '#000' }],
      },
    ];
    const r = parseAndValidateChart(input);
    expect(r.warnings ?? []).not.toContain(expect.stringContaining('bg_change') as unknown as string);
    expect((r.warnings ?? []).some((w) => w.includes('bg_change'))).toBe(false);
  });
});
