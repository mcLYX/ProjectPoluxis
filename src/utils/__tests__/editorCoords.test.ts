import { describe, it, expect } from 'vitest';
import { NOTE_X_RANGE, NOTE_Y_RANGE } from '../../types/game';
import {
  clampPlane, clampPlaneX, clampPlaneY, clampDisplayToBaseX, clampDisplayToBaseY,
  flipBaseAlongScreen, beatPlaneColor, normalizePlaceBeat,
  resolveMultiHit, collectMultiDragUnits, shiftMultiDragUnits,
  firstSlideNodeLaterThan, shiftSelectedChildIds,
  SNAP_FREE_VALUE, isFreeSnap, collectTimePlaneCandidates, pickTimePlaneTarget,
  laneStepOf, snapLaneX, roundCoord,
} from '../editorCoords';
import type { ChartData } from '../../types/game';

/** 旧的画布内联写法（Math.max/min）与 THREE.MathUtils.clamp 等价形式。 */
const oldInline = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

describe('editorCoords 判定面夹取（#14 唯一权威实现）', () => {
  it('clampPlaneX / clampPlaneY 夹到 ±NOTE_X_RANGE / ±NOTE_Y_RANGE', () => {
    expect(clampPlaneX(0.5)).toBe(0.5);
    expect(clampPlaneX(-0.5)).toBe(-0.5);
    expect(clampPlaneX(9)).toBe(NOTE_X_RANGE);
    expect(clampPlaneX(-9)).toBe(-NOTE_X_RANGE);
    expect(clampPlaneY(9)).toBe(NOTE_Y_RANGE);
    expect(clampPlaneY(-9)).toBe(-NOTE_Y_RANGE);
  });

  it('clampPlane(v, range) 为通用形式', () => {
    expect(clampPlane(3, 2)).toBe(2);
    expect(clampPlane(-3, 2)).toBe(-2);
    expect(clampPlane(1.25, 2)).toBe(1.25);
  });

  it('与旧的 Math.max/min 内联写法逐位一致（含 NaN 传播）', () => {
    const samples = [0, 1.234567, 2.4, -2.4, 2.4000001, -99, 99, 1.5, -1.5];
    for (const v of samples) {
      expect(clampPlaneX(v)).toBe(oldInline(v, -NOTE_X_RANGE, NOTE_X_RANGE));
      expect(clampPlaneY(v)).toBe(oldInline(v, -NOTE_Y_RANGE, NOTE_Y_RANGE));
    }
    // NaN：Math.max/min 与 clamp 都返回 NaN —— 收敛后行为不变。
    expect(Number.isNaN(clampPlaneX(NaN))).toBe(true);
  });

  it('夹取后再 0.1 取整：越界值落到端点（画布输入层口径）', () => {
    expect(Math.round(clampPlaneX(9) * 10) / 10).toBe(NOTE_X_RANGE);
    expect(Math.round(clampPlaneY(-9) * 10) / 10).toBe(-NOTE_Y_RANGE);
  });

  it('clampDisplayToBase* = 夹显示坐标后减去图层偏移（可反解回越界 base）', () => {
    // 偏移 -1：屏幕 2.4 处反解出 base 3.4（base 依法可越界）。
    expect(clampDisplayToBaseX(9, -1)).toBe(NOTE_X_RANGE + 1);
    expect(clampDisplayToBaseX(-9, -1)).toBe(-NOTE_X_RANGE + 1);
    expect(clampDisplayToBaseY(9, -1)).toBe(NOTE_Y_RANGE + 1);
    // 区间内为恒等（display − offset）。
    expect(clampDisplayToBaseX(1, 0.25)).toBe(0.75);
    expect(clampDisplayToBaseY(-0.5, 0.25)).toBe(-0.75);
  });
});

describe('多选交互：命中决策与批量拖拽坐标', () => {
  it('命中决策只看多选状态，与工具名 / 视图无关', () => {
    expect(resolveMultiHit('a', ['a', 'b'], true)).toBe('grab-multi');
    expect(resolveMultiHit('c', ['a', 'b'], true)).toBe('toggle-add');
    expect(resolveMultiHit('a', ['a', 'b'], false)).toBe('single');
    expect(resolveMultiHit(null, ['a', 'b'], true)).toBe('single');
  });

  it('收集选中单位（头节点 + 子节点），忽略悬空 id', () => {
    const chart = {
      notes: [
        { id: 'h', beat: 1, x: 0.5, y: 0.2, nodes: [{ beat: 2, x: -0.3, y: 0.7 }, { beat: 3, x: 0, y: 0 }] },
      ],
    } as unknown as ChartData;
    expect(collectMultiDragUnits(chart, ['h', 'h#2', 'ghost'])).toEqual([
      { id: 'h', x: 0.5, y: 0.2, beat: 1 },
      { id: 'h#2', x: 0, y: 0, beat: 3 },
    ]);
    expect(collectMultiDragUnits(chart, [])).toEqual([]);
  });

  it('统一增量保持相对间距，beat 不变', () => {
    const units = [
      { id: 'a', x: 0, y: 0, beat: 1 },
      { id: 'b', x: 1, y: 0.5, beat: 2 },
    ];
    const shifted = shiftMultiDragUnits(units, 0.5, -0.2);
    expect(shifted[0]).toEqual({ id: 'a', x: 0.5, y: -0.2, beat: 1 });
    expect(shifted[1]).toEqual({ id: 'b', x: 1.5, y: 0.3, beat: 2 });
    expect(shifted[1].x - shifted[0].x).toBeCloseTo(units[1].x - units[0].x, 6);
  });

  it('按图层偏移反解 base 并夹到显示边界', () => {
    // 显示 = base + off + dx = 2.0 + 0.5 + 0.2 = 2.7 → 钳到 2.4 → base = 1.9
    const out = shiftMultiDragUnits(
      [{ id: 'd', x: 2.0, y: 0, beat: 1 }], 0.2, 0, () => ({ x: 0.5, y: 0 })
    );
    expect(out[0].x).toBe(1.9);
  });
});

describe('时间平面候选面：自由吸附与合法档位枚举', () => {
  it('自由吸附哨兵值判定（含空值与非正值）', () => {
    expect(isFreeSnap(SNAP_FREE_VALUE)).toBe(true);
    expect(isFreeSnap(0.01)).toBe(true);
    expect(isFreeSnap(0)).toBe(true);
    expect(isFreeSnap(-1)).toBe(true);
    expect(isFreeSnap(undefined)).toBe(true);
    expect(isFreeSnap(0.25)).toBe(false);
    expect(isFreeSnap(0.0625)).toBe(false);
  });

  it('按吸附步长枚举直到尺度不足，记录每档的拍数 / z / scale', () => {
    // z = -beat（越远越负），scale = 1 + z/10（随距离线性衰减）
    const zOf = (b: number) => -b;
    const scaleOf = (z: number) => 1 + z / 10;
    const list = collectTimePlaneCandidates(2, 0.5, zOf, scaleOf, 0.5, 10);
    expect(list.map((c) => c.beat)).toEqual([2, 2.5, 3, 3.5, 4, 4.5, 5]);
    expect(list[0]).toEqual({ beat: 2, z: -2, scale: 0.8 });
    expect(list[list.length - 1].scale).toBeCloseTo(0.5, 6);
    // 尺度一直够时按 maxSteps 收口（含 k = maxSteps 这一档）
    const capped = collectTimePlaneCandidates(0, 1, zOf, scaleOf, 0, 2);
    expect(capped.map((c) => c.beat)).toEqual([0, 1, 2]);
  });

  it('指针半径选面：外圈取当前拍，中心取最远合法档', () => {
    const list = [
      { beat: 2, z: -2, scale: 1 },
      { beat: 2.5, z: -3, scale: 0.5 },
      { beat: 3, z: -4, scale: 0.25 },
    ];
    expect(pickTimePlaneTarget(list, 1)).toBe(2);      // 指针在最外圈或其外
    expect(pickTimePlaneTarget(list, 0.6)).toBe(2.5);  // 第一个不比指针更近
    expect(pickTimePlaneTarget(list, 0.1)).toBe(3);    // 全都不够远 → 最远合法档
    expect(pickTimePlaneTarget([], 0.3)).toBeNull();
  });
});

describe('slide 子节点按时间插入与位置派生 id 重编号', () => {
  it('找到第一个晚于落点的子节点；同拍不算晚于', () => {
    const nodes = [{ beat: 2 }, { beat: 3 }];
    expect(firstSlideNodeLaterThan(nodes, 2.5)).toBe(1); // 1 2 3 放 2.5 → 插在 3 前
    expect(firstSlideNodeLaterThan(nodes, 1.5)).toBe(0);
    expect(firstSlideNodeLaterThan(nodes, 3)).toBe(-1);  // 不早于链尾 → 追加
    expect(firstSlideNodeLaterThan(nodes, 3.5)).toBe(-1);
    expect(firstSlideNodeLaterThan(nodes, 2.0005)).toBe(1); // 0.001 容差内视为同拍
    expect(firstSlideNodeLaterThan([], 2.5)).toBe(-1);
  });

  it('同拍落点插在所有同拍节点之后、更晚节点之前（直角 slide）', () => {
    // 1 2 3 放 2 → 插到下标 1，链变成 1 2 2 3：两个同拍节点相邻。
    const nodes = [{ beat: 2 }, { beat: 3 }];
    expect(firstSlideNodeLaterThan(nodes, 2)).toBe(1);
    const at = firstSlideNodeLaterThan(nodes, 2);
    expect([...nodes.slice(0, at), { beat: 2 }, ...nodes.slice(at)].map((n) => n.beat))
      .toEqual([2, 2, 3]);
    // 同拍落在链尾：没有更晚节点 → 追加，仍是 1 2 2 3 3 的同拍相邻形态。
    expect(firstSlideNodeLaterThan(nodes, 3)).toBe(-1);
    // 多个同拍节点时跳过全部同拍项。
    expect(firstSlideNodeLaterThan([{ beat: 2 }, { beat: 2 }, { beat: 3 }], 2)).toBe(2);
  });

  it('中间插入后，插入点及其后的 head#j 整体 +1，其它链不动', () => {
    expect(shiftSelectedChildIds(
      ['h', 'h#1', 'h#2', 'h#3', 'other#2', 'h#x'],
      'h', 1,
    )).toEqual(['h', 'h#1', 'h#3', 'h#4', 'other#2', 'h#x']);
  });

  it('追加到链尾时不需要重编号', () => {
    const ids = ['h', 'h#1', 'h#2'];
    expect(shiftSelectedChildIds(ids, 'h', 2)).toEqual(ids);
  });
});

describe('normalizePlaceBeat：放置拍数的 3 位小数精度', () => {
  it('规整到 0.001 拍', () => {
    expect(normalizePlaceBeat(1.23456)).toBe(1.235);
    expect(normalizePlaceBeat(1 / 3)).toBe(0.333);
    expect(normalizePlaceBeat(2)).toBe(2);
    expect(normalizePlaceBeat(0.0004)).toBe(0);
  });

  it('规整后同拍相等、异拍不等（防重复放置判据）', () => {
    expect(normalizePlaceBeat(0.3333333)).toBe(normalizePlaceBeat(0.333));
    expect(normalizePlaceBeat(1.2344)).not.toBe(normalizePlaceBeat(1.2356));
  });
});

describe('roundCoord：音符坐标精度 0.001（不再量化到 0.1）', () => {
  it('保留非 0.1 倍数的落点，并量化到 3 位小数', () => {
    // 6 列时列宽 0.96，竖线在 0.48 —— 旧的 0.1 量化会把它推成 0.5。
    expect(roundCoord(0.48)).toBe(0.48);
    expect(roundCoord(-2.4 / 7)).toBe(-0.343);
    expect(roundCoord(0.1 + 0.2)).toBe(0.3);
    expect(roundCoord(2.4000000000000004)).toBe(2.4);
  });

  it('与吸附列配合：落点与竖线的偏差小于 0.001', () => {
    for (const n of [4, 6, 8, 12]) {
      const step = laneStepOf(n);
      for (let v = -NOTE_X_RANGE; v <= NOTE_X_RANGE; v += 0.37) {
        const placed = roundCoord(snapLaneX(v, n));
        // k = 距离左边线的列数；量化到 0.001 后允许 ≤ 0.0005/step 的列数误差。
        const k = (placed + NOTE_X_RANGE) / step;
        expect(Math.abs((k - Math.round(k)) * step)).toBeLessThanOrEqual(0.001);
      }
    }
  });
});

describe('snapLaneX：2D 俯视编辑器的 X 吸附列', () => {
  it('奇数档与相对 0 取整等价（左边线恰在步长整数倍上）', () => {
    for (const n of [3, 5, 13, 49]) {
      const step = laneStepOf(n);
      expect(Math.abs((-NOTE_X_RANGE) / step - Math.round((-NOTE_X_RANGE) / step))).toBeLessThan(1e-9);
      for (const v of [-2.4, -1.3, 0, 0.37, 1.9, 2.4]) {
        expect(snapLaneX(v, n)).toBeCloseTo(Math.round(v / step) * step, 9);
      }
    }
  });

  it('偶数档吸附到竖线上（不再偏半格，回归 bug）', () => {
    for (const n of [4, 6, 8, 12, 20]) {
      const step = laneStepOf(n);
      for (let v = -NOTE_X_RANGE; v <= NOTE_X_RANGE + 1e-9; v += 0.05) {
        const snapped = snapLaneX(v, n);
        // 吸附结果必须落在「左边线 + 整数倍列宽」上。
        const k = (snapped + NOTE_X_RANGE) / step;
        expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);
        // 且与输入点距离不超过半格。
        expect(Math.abs(snapped - v)).toBeLessThanOrEqual(step / 2 + 1e-9);
      }
    }
  });

  it('偶数 4 列：中心不再吸到 0（旧的错误落点），而是最近的两条竖线之一', () => {
    // 4 列 → 步长 1.6，竖线在 -2.4 / -0.8 / 0.8 / 2.4。
    expect(laneStepOf(4)).toBeCloseTo(1.6, 9);
    expect(snapLaneX(0, 4)).toBeCloseTo(0.8, 9);
    expect(snapLaneX(-0.1, 4)).toBeCloseTo(-0.8, 9);
    expect(snapLaneX(2.4, 4)).toBeCloseTo(2.4, 9);
    expect(snapLaneX(-2.4, 4)).toBeCloseTo(-2.4, 9);
  });
});

describe('beatPlaneColor：拍平面填充配色', () => {
  it('1/8 拍覆盖 k/8 的全部奇数分子（含 0.375 / 0.625）', () => {
    for (const b of [0.125, 0.375, 0.625, 0.875]) {
      expect(beatPlaneColor(b)).toBe('#00ff00');
    }
    // 偶数分子归半拍 / 1/4 拍，不应落进绿色档。
    for (const b of [0.25, 0.5, 0.75]) {
      expect(beatPlaneColor(b)).not.toBe('#00ff00');
    }
  });

  it('整拍 / 半拍', () => {
    expect(beatPlaneColor(0)).toBe('#ff7f7f');
    expect(beatPlaneColor(1)).toBe('#ff7f7f');
    expect(beatPlaneColor(2)).toBe('#ff7f7f');
    expect(beatPlaneColor(0.9999)).toBe('#ff7f7f'); // 浮点上贴近整拍
    expect(beatPlaneColor(0.5)).toBe('#00ffff');
    expect(beatPlaneColor(1.5)).toBe('#00ffff');
  });

  it('1/3 与 1/6 拍：谱面里的三位截断小数同样命中', () => {
    expect(beatPlaneColor(0.333)).toBe('#ff00ff');
    expect(beatPlaneColor(0.667)).toBe('#ff00ff');
    expect(beatPlaneColor(1 / 3)).toBe('#ff00ff');
    expect(beatPlaneColor(2 / 3)).toBe('#ff00ff');
    expect(beatPlaneColor(0.167)).toBe('#ff7fff');
    expect(beatPlaneColor(0.833)).toBe('#ff7fff');
    expect(beatPlaneColor(1 / 6)).toBe('#ff7fff');
    expect(beatPlaneColor(5 / 6)).toBe('#ff7fff');
  });

  it('1/4 / 1/8 拍与 1/6 不混淆', () => {
    expect(beatPlaneColor(0.25)).toBe('#ffff00');
    expect(beatPlaneColor(0.75)).toBe('#ffff00');
    expect(beatPlaneColor(0.125)).toBe('#00ff00');
    expect(beatPlaneColor(0.875)).toBe('#00ff00');
    expect(beatPlaneColor(0.2)).toBe('#ffffff');
  });

  it('其它拍为纯白；负拍按小数部分归整；非有限值兜底白色', () => {
    expect(beatPlaneColor(0.3)).toBe('#ffffff');
    expect(beatPlaneColor(2.1)).toBe('#ffffff');
    expect(beatPlaneColor(-0.5)).toBe('#00ffff');
    expect(beatPlaneColor(Number.NaN)).toBe('#ffffff');
  });
});

describe('flipBaseAlongScreen：按屏幕坐标取反（批量 FlipX/Y）', () => {
  it('offset = 0 时退化为 −base（与旧行为一致）', () => {
    expect(flipBaseAlongScreen(1.25, 0)).toBe(-1.25);
    expect(flipBaseAlongScreen(-2.4, 0)).toBe(2.4);
  });

  it('屏幕坐标被镜到 −屏幕（考虑图层偏移）', () => {
    // base 3、偏移 −1 ⇒ 屏幕 2 ⇒ 取反后屏幕应为 −2（base 变为 −1）。
    const base = 3;
    const off = -1;
    const flipped = flipBaseAlongScreen(base, off);
    expect(flipped).toBe(-1);
    expect(flipped + off).toBe(-(base + off));
  });

  it('同一偏移下连续两次取反还原', () => {
    const cases: Array<[number, number]> = [[3, -1], [-0.5, 0.25], [2.4, -2], [0, 1.5]];
    for (const [b, o] of cases) {
      expect(flipBaseAlongScreen(flipBaseAlongScreen(b, o), o)).toBe(b);
    }
  });
});
