/**
 * 放置规则 DSL 出口裁剪的**坐标系**测试。
 *
 * 硬红线：±2.4 / ±1.5 限制的是**合成后落点（显示坐标）**，不是存储坐标 base。
 * 图层有偏移时 base 可合法越界（偏移 -1 时显示 2.4 的音符 base 是 3.4），
 * 若在 base 上裁剪就会「指哪不打哪」。
 */
import { describe, expect, it } from 'vitest';
import { applyDslToNote } from '../editorRules';
import type { NoteData } from '../../types/game';

const mk = (x: number, y: number): NoteData => ({
  id: 'n1',
  beat: 4,
  x,
  y,
  type: 'tap',
});

describe('applyDslToNote 出口裁剪', () => {
  it('无 offset 时按 base 裁剪（旧行为不变）', () => {
    expect(applyDslToNote(mk(3.4, 2.0), '').x).toBeCloseTo(2.4, 10);
    expect(applyDslToNote(mk(3.4, 2.0), '').y).toBeCloseTo(1.5, 10);
    expect(applyDslToNote(mk(-9, -9), '').x).toBeCloseTo(-2.4, 10);
  });

  it('有 offset 时按**显示坐标**裁剪，越界的 base 得以保留', () => {
    // 偏移 (-1, 0)：显示 2.4 的音符 base 应为 3.4，不能被裁成 2.4。
    const off = { x: -1, y: 0 };
    const out = applyDslToNote(mk(3.4, 0.5), '', off);
    expect(out.x).toBeCloseTo(3.4, 10);
    expect(out.y).toBeCloseTo(0.5, 10);
  });

  it('有 offset 时超出显示范围的部分仍在显示空间被夹紧', () => {
    const off = { x: -1, y: 0 };
    // base 4.0 → 显示 3.0 → 夹到 2.4 → base = 3.4
    const out = applyDslToNote(mk(4.0, 0), '', off);
    expect(out.x).toBeCloseTo(3.4, 10);

    const off2 = { x: 1, y: 0 };
    // base -4.0 → 显示 -3.0 → 夹到 -2.4 → base = -3.4
    const out2 = applyDslToNote(mk(-4.0, 0), '', off2);
    expect(out2.x).toBeCloseTo(-3.4, 10);
  });

  it('y 轴同样按显示坐标裁剪（±1.5）', () => {
    const out = applyDslToNote(mk(0, -2.0), '', { x: 0, y: -1 });
    // 显示 y = -3.0 → 夹到 -1.5 → base = -0.5
    expect(out.y).toBeCloseTo(-0.5, 10);
  });
});

describe('DSL 坐标参考系（x/y = 屏幕坐标，basex/basey = base）', () => {
  const off = { x: -1, y: 0 };

  it('ctx.x 读到的是屏幕坐标（base + 偏移）', () => {
    // base 3.4 → 屏幕 2.4；规则 `x = x`（显式赋值）后落点仍是屏幕 2.4（base 3.4）
    const out = applyDslToNote(mk(3.4, 0), 'true : x = x', off);
    expect(out.x).toBeCloseTo(3.4, 10);
    // 条件读屏幕坐标：屏幕 2.4 不满足 x < 0 → 不动
    const out2 = applyDslToNote(mk(3.4, 0), 'x < 0 : x = 0', off);
    expect(out2.x).toBeCloseTo(3.4, 10);
  });

  it('x = 屏幕值：写 2.4 落到屏幕 2.4（base 3.4）', () => {
    const out = applyDslToNote(mk(0, 0), 'true : x = 2.4', off);
    expect(out.x).toBeCloseTo(3.4, 10);
  });

  it('basex = base 值：直接设 base（可越界）', () => {
    const out = applyDslToNote(mk(0, 0), 'true : basex = 3.4', off);
    expect(out.x).toBeCloseTo(3.4, 10);
  });

  it('x 与 basex 同时赋值：后写者胜', () => {
    const a = applyDslToNote(mk(0, 0), 'true : x = 1.0, basex = 3.4', off);
    expect(a.x).toBeCloseTo(3.4, 10);
    const b = applyDslToNote(mk(0, 0), 'true : basex = 3.4, x = 1.0', off);
    expect(b.x).toBeCloseTo(2.0, 10);
  });

  it('y / basey 同理', () => {
    const offY = { x: 0, y: -0.5 };
    expect(applyDslToNote(mk(0, 0), 'true : y = 1.5', offY).y).toBeCloseTo(2.0, 10);
    expect(applyDslToNote(mk(0, 0), 'true : basey = 2.0', offY).y).toBeCloseTo(2.0, 10);
  });
});
