import { describe, expect, it } from 'vitest';
import type { ChartData, NoteData } from '../../types/game';
import { resolveSelectedUnits, runBatchOp, type BatchOpContext } from '../batchOps';

function chartWith(notes: NoteData[], layers?: ChartData['layers']): ChartData {
  return {
    metadata: {
      title: 't', artist: 'a', difficulty: 'd', bpm: 60, offset: 0,
      bgScheme: { gradientStart: '#000', gradientEnd: '#111', accentColor: '#0ff' },
      noteColor: '#fff',
    },
    notes,
    ...(layers ? { layers } : {}),
  } as ChartData;
}

function ctx(chart: ChartData, ids: string[], over: Partial<BatchOpContext> = {}): BatchOpContext {
  return {
    chart,
    selectedNoteIds: ids,
    selectedUnits: resolveSelectedUnits(chart, ids),
    snap: 1,
    currentBeat: 0,
    offsetAt: () => ({ x: 0, y: 0 }),
    dsl: '',
    ...over,
  };
}

describe('batchOps', () => {
  it('转换类型后清空选择', () => {
    const chart = chartWith([
      { id: 'a', beat: 1, x: 0, y: 0, type: 'tap' },
      { id: 'b', beat: 2, x: 1, y: 0, type: 'tap' },
    ]);
    const r = runBatchOp(ctx(chart, ['a']), 'ToTouch');
    expect(r?.notes.find((n) => n.id === 'a')?.type).toBe('touch');
    expect(r?.notes.find((n) => n.id === 'b')?.type).toBe('tap');
    expect(r?.selection).toBeNull();
  });

  it('克隆到当前拍后保留原选择', () => {
    const chart = chartWith([{ id: 'a', beat: 3, x: 1, y: 2, type: 'tap' }]);
    const r = runBatchOp(ctx(chart, ['a'], { currentBeat: 10 }), 'Clone');
    expect(r?.notes).toHaveLength(2);
    expect(r?.notes.some((n) => n.beat === 10 && n.x === 1 && n.y === 2)).toBe(true);
    expect(r?.selection).toEqual(['a']);
  });

  it('移动到图层时反解 base，保持屏幕落点不变', () => {
    const chart = chartWith(
      [{ id: 'a', beat: 1, x: 1, y: 2, type: 'tap', layerId: 'L1' }],
      [{ id: 'L1', events: [] }],
    );
    const offsetAt = (layerId?: string) => (layerId === 'L1' ? { x: 1, y: 0.5 } : { x: 0, y: 0 });
    const r = runBatchOp(ctx(chart, ['a'], { offsetAt, targetLayerId: '' }), 'MoveToLayer');
    const moved = r?.notes.find((n) => n.id === 'a');
    expect(moved?.layerId).toBeUndefined();
    // 原落点 (1+1, 2+0.5) = (2, 2.5) → 根图层 base 也应是 (2, 2.5)
    expect(moved?.x).toBe(2);
    expect(moved?.y).toBe(2.5);
  });

  it('X+Y 翻转同时取反两轴', () => {
    const chart = chartWith([{ id: 'a', beat: 1, x: 1, y: 2, type: 'tap' }]);
    const r = runBatchOp(ctx(chart, ['a']), 'FlipXY');
    expect(r?.notes[0].x).toBe(-1);
    expect(r?.notes[0].y).toBe(-2);
  });

  it('线性填充按 snap 插入中间音符', () => {
    const chart = chartWith([
      { id: 'a', beat: 0, x: 0, y: 0, type: 'tap' },
      { id: 'b', beat: 4, x: 4, y: 4, type: 'tap' },
    ]);
    const r = runBatchOp(ctx(chart, ['a', 'b'], { easing: 'linear' }), 'Fill');
    const filled = r?.notes.filter((n) => n.id.startsWith('fill-')) ?? [];
    expect(filled.map((n) => n.beat)).toEqual([1, 2, 3]);
    expect(filled.map((n) => n.x)).toEqual([1, 2, 3]);
  });

  it('矢量缓动让填充轨迹脱离直线（xiyo）', () => {
    const chart = chartWith([
      { id: 'a', beat: 0, x: 0, y: 0, type: 'tap' },
      { id: 'b', beat: 4, x: 4, y: 4, type: 'tap' },
    ]);
    const r = runBatchOp(ctx(chart, ['a', 'b'], { easing: 'xiyo' }), 'Fill');
    const mid = r?.notes.find((n) => n.id.startsWith('fill-') && n.beat === 2);
    // t=0.5: x=sine-in≈0.2929, y=sine-out≈0.7071
    expect(mid?.x).toBeCloseTo(1.172, 3);
    expect(mid?.y).toBeCloseTo(2.828, 3);
  });
});
