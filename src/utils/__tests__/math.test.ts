import { describe, it, expect } from 'vitest';
import { EASING_FNS, EASING_TYPES, SCALAR_EASING_TYPES, EASING_XY_FNS, easingXY } from '../easing';
import { getScrollDistance } from '../beatTime';
import { NOTE_X_RANGE, NOTE_Y_RANGE } from '../../types/game';
import { clamp, clampInt } from '../math';

describe('坐标常量（P1-1 统一源）', () => {
  it('NOTE_X_RANGE / NOTE_Y_RANGE 为既定边界', () => {
    expect(NOTE_X_RANGE).toBe(2.4);
    expect(NOTE_Y_RANGE).toBe(1.5);
  });
});

describe('EASING_FNS 边界与单调性（标量语境）', () => {
  // EASING_TYPES 已含 6 种二维轨迹类型，EASING_FNS 只定义 4 种标量；
  // 标量语境必须按 SCALAR_EASING_TYPES 遍历。
  for (const type of SCALAR_EASING_TYPES) {
    it(`${type}: f(0)=0, f(1)=1`, () => {
      expect(EASING_FNS[type](0)).toBeCloseTo(0, 6);
      expect(EASING_FNS[type](1)).toBeCloseTo(1, 6);
    });
  }

  it('linear 恒等', () => {
    expect(EASING_FNS.linear(0.37)).toBeCloseTo(0.37, 6);
  });

  it('sine-in 起点慢、终点快', () => {
    expect(EASING_FNS['sine-in'](0.5)).toBeLessThan(0.5);
    expect(EASING_FNS['sine-in'](0.5)).toBeGreaterThan(0);
  });
});

describe('EASING_XY_FNS 二维轨迹曲线', () => {
  it('EASING_TYPES 中每个类型都有 x/y 曲线且端点为 0/1', () => {
    expect(EASING_TYPES.length).toBe(10);
    for (const type of EASING_TYPES) {
      const pair = EASING_XY_FNS[type];
      expect(pair).toBeTruthy();
      expect(pair.x(0)).toBeCloseTo(0, 6);
      expect(pair.x(1)).toBeCloseTo(1, 6);
      expect(pair.y(0)).toBeCloseTo(0, 6);
      expect(pair.y(1)).toBeCloseTo(1, 6);
    }
  });

  it('未知名字退化成 linear 曲线对', () => {
    const pair = easingXY('not-a-type');
    expect(pair).toBe(EASING_XY_FNS.linear);
    expect(pair.x(0.37)).toBeCloseTo(0.37, 6);
    expect(pair.y(0.37)).toBeCloseTo(0.37, 6);
  });

  it('旧 4 种两轴同曲线，逐点等价于标量缓动', () => {
    for (const type of SCALAR_EASING_TYPES) {
      const pair = EASING_XY_FNS[type];
      for (const t of [0.1, 0.37, 0.5, 0.9]) {
        expect(pair.x(t)).toBeCloseTo(EASING_FNS[type](t), 6);
        expect(pair.y(t)).toBeCloseTo(EASING_FNS[type](t), 6);
      }
    }
  });

  it('新增 6 种按名字组合 x/y 曲线', () => {
    const t = 0.5;
    expect(EASING_XY_FNS.xiyo.x(t)).toBeCloseTo(EASING_FNS['sine-in'](t), 6);
    expect(EASING_XY_FNS.xiyo.y(t)).toBeCloseTo(EASING_FNS['sine-out'](t), 6);
    expect(EASING_XY_FNS.xoyi.x(t)).toBeCloseTo(EASING_FNS['sine-out'](t), 6);
    expect(EASING_XY_FNS.xoyi.y(t)).toBeCloseTo(EASING_FNS['sine-in'](t), 6);
    expect(EASING_XY_FNS['xsine-in'].x(t)).toBeCloseTo(EASING_FNS['sine-in'](t), 6);
    expect(EASING_XY_FNS['xsine-in'].y(t)).toBeCloseTo(t, 6);
    expect(EASING_XY_FNS['xsine-out'].x(t)).toBeCloseTo(EASING_FNS['sine-out'](t), 6);
    expect(EASING_XY_FNS['xsine-out'].y(t)).toBeCloseTo(t, 6);
    expect(EASING_XY_FNS['ysine-in'].x(t)).toBeCloseTo(t, 6);
    expect(EASING_XY_FNS['ysine-in'].y(t)).toBeCloseTo(EASING_FNS['sine-in'](t), 6);
    expect(EASING_XY_FNS['ysine-out'].x(t)).toBeCloseTo(t, 6);
    expect(EASING_XY_FNS['ysine-out'].y(t)).toBeCloseTo(EASING_FNS['sine-out'](t), 6);
  });

  it('x/y 曲线不同时 (x,y) 轨迹偏离直线，成为平面弧线', () => {
    // 从 (0,0) 到 (1,1)：直线满足 x(τ)=y(τ)=τ；xiyo 的中点明显偏离。
    const p = EASING_XY_FNS.xiyo;
    expect(Math.abs(p.x(0.5) - p.y(0.5))).toBeGreaterThan(0.4);
    expect(EASING_XY_FNS.linear.x(0.5) - EASING_XY_FNS.linear.y(0.5)).toBeCloseTo(0, 6);
  });
});

describe('getScrollDistance（纯滚动距离积分）', () => {
  it('无速度点时距离等于时间', () => {
    expect(getScrollDistance(3, [])).toBeCloseTo(3, 6);
  });

  it('单速度点：分段积分正确', () => {
    // 0~2s 速度 1，2~5s 速度 2 → 前 2s 走 2 单位，后 3s 走 6 单位，合计 8。
    const points = [{ timeSec: 2, speed: 2 }];
    expect(getScrollDistance(5, points)).toBeCloseTo(8, 6);
  });
});

describe('clamp / clampInt（P2-1 统一源）', () => {
  it('clamp 夹紧到区间端点', () => {
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(4.3, 0, 10)).toBe(4.3);
  });
  it('clampInt 先四舍五入再夹紧', () => {
    expect(clampInt(4.6, 0, 255)).toBe(5);
    expect(clampInt(-0.4, 0, 255)).toBe(0);
    expect(clampInt(300, 0, 255)).toBe(255);
  });
});
