import { describe, expect, it } from 'vitest';
import { MASTER_EFFECT_RESET, clampMasterEffect } from '../AudioManager';

/**
 * 主输出总效果参数钳制（§3.7 v3 故事板 `api.audio.setMasterEffect`）。
 * 这是"故事板能把游戏音频改成什么样"的**安全边界**：越界值必须被夹回，
 * 非法值必须沿用上一个（而不是变成 NaN 让整条音频链哑掉）。
 */
describe('clampMasterEffect', () => {
  it('非法的 effect（null / undefined）→ 完全沿用 prev', () => {
    const prev = { gain: 0.3, lowpassHz: 4000, highpassHz: 20, q: 2 };
    expect(clampMasterEffect(null, prev)).toEqual(prev);
    expect(clampMasterEffect(undefined, prev)).toEqual(prev);
  });

  it('正常值原样通过（噪域的典型用法：压低 + 4kHz 低通）', () => {
    expect(clampMasterEffect({ gain: 0.35, lowpassHz: 4000 }, MASTER_EFFECT_RESET)).toEqual({
      gain: 0.35,
      lowpassHz: 4000,
      highpassHz: 20,
      q: 1,
    });
  });

  it('省略的键保持 prev（部分更新语义）', () => {
    const prev = { gain: 0.5, lowpassHz: 8000, highpassHz: 100, q: 4 };
    expect(clampMasterEffect({ lowpassHz: 2000 }, prev)).toEqual({
      gain: 0.5,
      lowpassHz: 2000,
      highpassHz: 100,
      q: 4,
    });
  });

  it('频率夹到 20~20000（超出即旁路或无效）', () => {
    expect(clampMasterEffect({ lowpassHz: 1e9 }, MASTER_EFFECT_RESET).lowpassHz).toBe(20000);
    expect(clampMasterEffect({ highpassHz: 5 }, MASTER_EFFECT_RESET).highpassHz).toBe(20);
  });

  it('Q 夹到 0.0001~30（Q 过高会自激啸叫）', () => {
    expect(clampMasterEffect({ q: 1000 }, MASTER_EFFECT_RESET).q).toBe(30);
    expect(clampMasterEffect({ q: 0 }, MASTER_EFFECT_RESET).q).toBe(0.0001);
  });

  it('增益夹到 0~1（故事板不能把玩家音量顶爆，也不能反向放大）', () => {
    expect(clampMasterEffect({ gain: 4 }, MASTER_EFFECT_RESET).gain).toBe(1);
    expect(clampMasterEffect({ gain: -2 }, MASTER_EFFECT_RESET).gain).toBe(0);
  });

  it('NaN / Infinity 视为未提供（沿用 prev，绝不产生 NaN 参数）', () => {
    const prev = { gain: 0.7, lowpassHz: 4000, highpassHz: 20, q: 1 };
    const out = clampMasterEffect({ gain: Number.NaN, lowpassHz: Number.POSITIVE_INFINITY }, prev);
    expect(out.gain).toBe(0.7);
    expect(out.lowpassHz).toBe(4000);
  });

  it('频率窗倒挂时取中点（避免把频谱挖成既非低通也非高通的怪状态）', () => {
    const out = clampMasterEffect({ lowpassHz: 500, highpassHz: 4000 }, MASTER_EFFECT_RESET);
    expect(out.lowpassHz).toBe(out.highpassHz);
    expect(out.lowpassHz).toBeCloseTo(2250, 6);
  });

  it('RESET 就是"什么都不做"', () => {
    expect(MASTER_EFFECT_RESET).toEqual({ gain: 1, lowpassHz: 20000, highpassHz: 20, q: 1 });
  });
});
