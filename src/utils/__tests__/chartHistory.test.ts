import { describe, it, expect, beforeEach } from 'vitest';
import {
  inferChartEdit, filterValidSelectionIds, clampFloatingPos,
} from '../chartHistory';
import { chartHistoryStore, COALESCE_WINDOW_MS, type ChartHistoryState } from '../../stores/chartHistoryStore';
import type { ChartData } from '../../types/game';

function mkChart(notes: Array<{ id: string; beat: number; x: number; y: number; nodes?: Array<{ beat: number; x: number; y: number }> }> = []): ChartData {
  return {
    metadata: {
      title: 't', artist: 'a', difficulty: 'N', bpm: 120, offset: 0,
      bgScheme: { gradientStart: '#000', gradientEnd: '#111', accentColor: '#0ff' },
      noteColor: '#fff',
    } as ChartData['metadata'],
    notes: notes as ChartData['notes'],
  };
}

const snap = (): ChartHistoryState => chartHistoryStore.getSnapshot();

describe('inferChartEdit：谱面修改的语义标签', () => {
  it('顶层字段引用全相同 = 无变化，不记步骤', () => {
    const c = mkChart();
    expect(inferChartEdit(c, { ...c })).toBeNull();
  });

  it('区分新增 / 删除 / 修改音符', () => {
    const a = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]);
    const b = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }, { id: '2', beat: 2, x: 0, y: 0 }]);
    expect(inferChartEdit(a, b)).toMatchObject({ labelKey: 'editor.historyAddNote', detail: '+1', coalesceKey: null });
    expect(inferChartEdit(b, a)).toMatchObject({ labelKey: 'editor.historyDeleteNote', detail: '-1', coalesceKey: null });
    const moved = mkChart([{ id: '1', beat: 1, x: 0.5, y: 0 }]);
    expect(inferChartEdit(a, moved)).toMatchObject({ labelKey: 'editor.historyEditNote', coalesceKey: 'note-prop' });
  });

  it('事件 / 图层 / 元数据各自独立成类', () => {
    const base = mkChart();
    const withEvent = { ...base, events: [{ beat: 1, type: 'speed', value: 2 }] } as unknown as ChartData;
    const withLayer = { ...base, layers: [{ id: 'L', name: 'x' }] } as unknown as ChartData;
    const withMeta = { ...base, metadata: { ...base.metadata, title: 'new' } };
    expect(inferChartEdit(base, withEvent)?.labelKey).toBe('editor.historyEditEvent');
    expect(inferChartEdit(base, withLayer)?.labelKey).toBe('editor.historyEditLayer');
    expect(inferChartEdit(base, withMeta)?.labelKey).toBe('editor.historyEditMeta');
  });
});

describe('filterValidSelectionIds：撤销后清理悬空选中', () => {
  it('保留头节点与存在的子节点，丢弃不存在的 id', () => {
    const c = mkChart([{ id: 'h', beat: 1, x: 0, y: 0, nodes: [{ beat: 2, x: 0, y: 0 }, { beat: 3, x: 0, y: 0 }] }]);
    expect(filterValidSelectionIds(c, ['h', 'h#1', 'h#2', 'h#3', 'ghost', 'ghost#1', 'h#x']))
      .toEqual(['h', 'h#1', 'h#2']);
    expect(filterValidSelectionIds(c, [])).toEqual([]);
  });
});

describe('clampFloatingPos：浮窗坐标夹进视口', () => {
  it('小于下限时夹到 8，超出上限时夹回来', () => {
    expect(clampFloatingPos(-100, -50, 1280, 720)).toEqual({ x: 8, y: 8 });
    const far = clampFloatingPos(99999, 99999, 1280, 720);
    expect(far.x).toBeLessThanOrEqual(1280);
    expect(far.y).toBeLessThanOrEqual(720);
  });
});

describe('chartHistoryStore：线性时间线 / 撤销重做 / 合并', () => {
  beforeEach(() => {
    chartHistoryStore.setApplyHandler(null);
    chartHistoryStore.reset(mkChart());
  });

  it('reset 建立基线，cursor 归零', () => {
    expect(snap().steps).toHaveLength(1);
    expect(snap().cursor).toBe(0);
    expect(chartHistoryStore.canUndo()).toBe(false);
    expect(chartHistoryStore.canRedo()).toBe(false);
  });

  it('提交后 undo/redo/jumpTo 正确移动并回写谱面', () => {
    const applied: ChartData[] = [];
    chartHistoryStore.setApplyHandler((c) => applied.push(c));
    const c1 = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]);
    const c2 = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }, { id: '2', beat: 2, x: 0, y: 0 }]);
    chartHistoryStore.commit(c1, 'editor.historyAddNote');
    chartHistoryStore.commit(c2, 'editor.historyAddNote');
    expect(snap().cursor).toBe(2);
    expect(chartHistoryStore.canUndo()).toBe(true);

    chartHistoryStore.undo();
    expect(snap().cursor).toBe(1);
    expect(applied[applied.length - 1]).toBe(c1);

    chartHistoryStore.redo();
    expect(snap().cursor).toBe(2);
    expect(applied[applied.length - 1]).toBe(c2);

    chartHistoryStore.jumpTo(0);
    expect(snap().cursor).toBe(0);
    expect(applied[applied.length - 1]).toBe(snap().steps[0].chart);
  });

  it('撤销后提交新操作会丢弃 redo 分支', () => {
    const c1 = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]);
    const c2 = mkChart([{ id: '2', beat: 2, x: 0, y: 0 }]);
    chartHistoryStore.commit(c1, 'a');
    chartHistoryStore.commit(c2, 'b');
    chartHistoryStore.undo();
    expect(chartHistoryStore.canRedo()).toBe(true);
    chartHistoryStore.commit(mkChart([{ id: '3', beat: 3, x: 0, y: 0 }]), 'c');
    expect(snap().steps).toHaveLength(3);
    expect(chartHistoryStore.canRedo()).toBe(false);
  });

  it('相同 coalesceKey 且时间窗内合并成一步', () => {
    const c1 = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]);
    const c2 = mkChart([{ id: '1', beat: 1, x: 0.2, y: 0 }]);
    chartHistoryStore.commit(c1, 'edit', { coalesceKey: 'note-prop' });
    chartHistoryStore.commit(c2, 'edit', { coalesceKey: 'note-prop' });
    expect(snap().steps).toHaveLength(2); // 基线 + 合并后的一步
    expect(snap().steps[1].chart).toBe(c2);
    expect(COALESCE_WINDOW_MS).toBeGreaterThan(0);
  });

  it('breakCoalesce 强制开新步；不同 key 不合并', () => {
    const c1 = mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]);
    const c2 = mkChart([{ id: '1', beat: 1, x: 0.2, y: 0 }]);
    chartHistoryStore.commit(c1, 'edit', { coalesceKey: 'note-prop' });
    chartHistoryStore.commit(c2, 'edit', { coalesceKey: 'note-prop', breakCoalesce: true });
    expect(snap().steps).toHaveLength(3);
    chartHistoryStore.commit(mkChart(), 'edit', { coalesceKey: 'event-prop' });
    expect(snap().steps).toHaveLength(4);
  });

  it('clear 把当前谱面设为新基线', () => {
    chartHistoryStore.commit(mkChart([{ id: '1', beat: 1, x: 0, y: 0 }]), 'a');
    const cur = mkChart([{ id: '9', beat: 9, x: 0, y: 0 }]);
    chartHistoryStore.clear(cur);
    expect(snap().steps).toHaveLength(1);
    expect(snap().steps[0].chart).toBe(cur);
    expect(snap().steps[0].labelKey).toBe('editor.historyCleared');
  });
});
