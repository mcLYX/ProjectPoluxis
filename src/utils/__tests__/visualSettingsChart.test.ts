import { describe, it, expect } from 'vitest';
import { createVisualSettingsChart } from '../visualSettingsChart';
import { parseAndValidateChart } from '../../shared/chartSchema';
import { resolveChart } from '../beatTime';

describe('visualSettingsChart', () => {
  it('生成合法且可解析的混合预览谱面', () => {
    const chart = createVisualSettingsChart(4);
    expect(Number.isFinite(chart.metadata.bpm) && chart.metadata.bpm > 0).toBe(true);
    expect(chart.notes.length).toBeGreaterThan(0);
    expect(new Set(chart.notes.map((n) => n.type))).toEqual(
      new Set(chart.notes.map((n) => n.type).filter((type) => ['tap', 'touch', 'slide'].includes(type))),
    );

    const parsed = parseAndValidateChart(chart);
    expect(parsed.valid).toBe(true);
    expect(parsed.warnings ?? []).toEqual([]);

    const resolved = resolveChart(chart);
    expect(resolved.length).toBe(chart.notes.length);
    for (const n of resolved) {
      expect(Number.isFinite(n.timeSec) && n.timeSec >= 0).toBe(true);
    }
  });

  it('tapOnly 校准谱只含 tap 且相邻音符有足够间隔', () => {
    const chart = createVisualSettingsChart(2, 'tapOnly');
    expect(chart.notes.length).toBeGreaterThan(0);
    expect(chart.notes.every((n) => n.type === 'tap')).toBe(true);

    const resolved = resolveChart(chart);
    expect(resolved.length).toBe(chart.notes.length);
    for (let i = 1; i < resolved.length; i++) {
      const gap = resolved[i].timeSec - resolved[i - 1].timeSec;
      expect(gap).toBeGreaterThanOrEqual(1.5);
      expect(gap).toBeLessThanOrEqual(3);
    }
  });
});
