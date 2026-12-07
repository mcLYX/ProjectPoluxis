/**
 * §3.5 事件时间过渡：`speed_change` 的 **duration / easing / speedFrom**。
 *
 * 模型层仍然是**分段常数**：斜坡在提取变速点时就被离散（中点采样），
 * 这样下游（前缀和、图层 Π 合并、Lite 的 getScrollDistance）完全不用改。
 *
 * 两条硬红线：
 *  - `duration` 缺省/为 0 → 与旧行为**逐位一致**（瞬时跳变）；
 *  - `duration > 0` → 滚动距离等于速度曲线的积分（斜坡内是连续变化，不是台阶）。
 */
import { describe, expect, it } from 'vitest';
import { buildChartRuntime } from '../chartRuntime';
import { getScrollDistance } from '../beatTime';
import { SPEED_RAMP_STEPS } from '../beatTime';
import { buildLayerTree, layerSpeedTimeline } from '../layers';
import type { ChartData, EventData } from '../../types/game';

function mkChart(events: EventData[], layers?: ChartData['layers']): ChartData {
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
    notes: [{ id: 'n1', beat: 8, x: 0, y: 0, type: 'tap' }],
    events,
    ...(layers ? { layers } : {}),
  };
}

const spd = (beat: number, speed: number, extra: Partial<EventData> = {}): EventData => ({
  id: `s${beat}-${speed}`,
  type: 'event',
  eventType: 'speed_change',
  beat,
  speed,
  ...extra,
});

describe('speed_change 时间过渡', () => {
  it('duration 缺省 → 与旧行为逐位一致（瞬时跳变）', () => {
    const chart = mkChart([spd(2, 3)]);
    const rt = buildChartRuntime(chart);
    // t<2 速度 1；t≥2 速度 3 → S(4) = 2 + 2*3 = 8
    expect(rt.speedPoints.length).toBe(1);
    expect(getScrollDistance(4, rt.speedPoints)).toBeCloseTo(8, 10);
  });

  it('duration=2 线性 1→3：距离等于速度曲线积分（8 → 6）', () => {
    const chart = mkChart([spd(2, 3, { duration: 2, easing: 'linear' })]);
    const rt = buildChartRuntime(chart);
    // 斜坡：v(t) = 1 + (3-1)*(t-2)/2 = 1 + (t-2)，t∈[2,4]
    // S(4) = 2 + ∫₂⁴ (1 + (t-2)) dt = 2 + (2 + 2) = 6
    expect(getScrollDistance(4, rt.speedPoints)).toBeCloseTo(6, 2);
    // 斜坡中途：S(3) = 2 + ∫₂³ (1+(t-2)) dt = 2 + (1 + 0.5) = 3.5
    expect(getScrollDistance(3, rt.speedPoints)).toBeCloseTo(3.5, 2);
    // 斜坡结束后按目标速度匀速：S(6) = 6 + 2*3 = 12
    expect(getScrollDistance(6, rt.speedPoints)).toBeCloseTo(12, 2);
  });

  it('speedFrom 显式指定起点，不再沿用「当前速度」', () => {
    const chart = mkChart([spd(0, 0.5), spd(2, 3, { duration: 2, speedFrom: 1, easing: 'linear' })]);
    const rt = buildChartRuntime(chart);
    // t<2 速度 0.5 → 1；斜坡从 1 到 3（不是从 0.5）：∫₂⁴ (1 + (t-2)) = 4
    expect(getScrollDistance(2, rt.speedPoints)).toBeCloseTo(1, 2);
    expect(getScrollDistance(4, rt.speedPoints)).toBeCloseTo(1 + 4, 2);
  });

  it('斜坡被离散成 SPEED_RAMP_STEPS 段 + 1 个收尾点（模型层仍是分段常数）', () => {
    const chart = mkChart([spd(2, 3, { duration: 2 })]);
    const rt = buildChartRuntime(chart);
    expect(rt.speedPoints.length).toBe(SPEED_RAMP_STEPS + 1);
    // 收尾点精确落在目标速度，否则斜坡结束后会永远差半个采样步。
    expect(rt.speedPoints[rt.speedPoints.length - 1]).toEqual({ timeSec: 4, speed: 3 });
  });

  it('缓动影响斜坡形状：sine-out 前段更快 → 同刻距离更大', () => {
    const lin = buildChartRuntime(mkChart([spd(2, 3, { duration: 2, easing: 'linear' })]));
    const so = buildChartRuntime(mkChart([spd(2, 3, { duration: 2, easing: 'sine-out' })]));
    const dLin = getScrollDistance(3, lin.speedPoints);
    const dSo = getScrollDistance(3, so.speedPoints);
    expect(dSo).toBeGreaterThan(dLin);
    // 整段积分随缓动而变：linear = 2 + (1→3 均值 2)×2 = 6；
    // sine-out = 2 + ∫₀¹(1 + 2·sin(πp/2))·2dp = 2 + 2 + 8/π ≈ 6.546
    expect(getScrollDistance(4, lin.speedPoints)).toBeCloseTo(6, 2);
    expect(getScrollDistance(4, so.speedPoints)).toBeCloseTo(2 + 2 + 8 / Math.PI, 2);
  });

  it('图层自身的 speed_change 同样支持斜坡（并参与 Π 合并）', () => {
    const chart = mkChart([], [
      {
        id: 'L',
        speedMul: 2,
        events: [spd(2, 3, { duration: 2, easing: 'linear' })],
      },
    ]);
    const tree = buildLayerTree(chart);
    const pts = layerSpeedTimeline(tree, 1, []);
    // 自身斜坡 × 静态倍率 2；无 base（显式图层）→ 起始 = 1×2 = 2
    expect(pts[0]).toEqual({ timeSec: 0, speed: 2 });
    // 起始头点 + (SPEED_RAMP_STEPS 段 + 收尾点)
    expect(pts.length).toBe(SPEED_RAMP_STEPS + 2);
  });
});
