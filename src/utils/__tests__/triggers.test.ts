/**
 * 音符触发器（§3.4）纯解析测试。
 *
 * 关键语义：
 *  - Miss → onMiss；命中 → onHit[判定等级]，未指定该等级则回退 onHit.default；
 *  - `{ ref }` 引用：找不到目标时**静默跳过**（触发器是演出层，绝不能打断判定流程）；
 *  - speed_change / offset_change 在运行时不生效（已预先积分进滚动距离与落点）。
 */
import { describe, expect, it } from 'vitest';
import {
  resolveTriggerActions,
  resolveTriggerEvents,
  isTriggerEventUnsupported,
  isMissJudgement,
} from '../../shared/triggers';
import type { EventData, TriggerAction } from '../../types/game';

const bg = (gradientStart = '#111'): TriggerAction => ({
  eventType: 'bg_change',
  gradientStart,
  gradientEnd: '#222',
});
const text = (t: string): TriggerAction => ({ eventType: 'text_display', text: t });

describe('resolveTriggerActions', () => {
  it('Miss → onMiss；无 onMiss → 空', () => {
    expect(resolveTriggerActions({ trigger: { onMiss: [text('m')] } }, 'Miss')).toEqual([text('m')]);
    expect(resolveTriggerActions({ trigger: { onHit: { default: [text('h')] } } }, 'Miss')).toEqual([]);
  });

  it('命中：未指定该等级 → 回退 default', () => {
    const n = { trigger: { onHit: { default: [text('d')] } } };
    expect(resolveTriggerActions(n, 'Perfect')).toEqual([text('d')]);
    expect(resolveTriggerActions(n, 'S-Perfect')).toEqual([text('d')]);
    expect(resolveTriggerActions(n, 'Good')).toEqual([text('d')]);
  });

  it('命中：按判定等级覆盖 default', () => {
    const n = { trigger: { onHit: { default: [text('d')], 'S-Perfect': [bg('#ff0')] } } };
    expect(resolveTriggerActions(n, 'S-Perfect')).toEqual([bg('#ff0')]);
    expect(resolveTriggerActions(n, 'Perfect')).toEqual([text('d')]);
  });

  it('无 trigger / 空 onHit → 空（不抛错）', () => {
    expect(resolveTriggerActions({}, 'Miss')).toEqual([]);
    expect(resolveTriggerActions({ trigger: {} }, 'Perfect')).toEqual([]);
    expect(resolveTriggerActions(null, 'Perfect')).toEqual([]);
  });

  it('isMissJudgement 只把 Miss 视为漏掉', () => {
    expect(isMissJudgement('Miss')).toBe(true);
    expect(isMissJudgement('S-Perfect')).toBe(false);
  });
});

describe('resolveTriggerEvents', () => {
  const table: { [id: string]: EventData } = {
    'bg-1': { id: 'bg-1', type: 'event', eventType: 'bg_change', beat: 0, gradientStart: '#abc', gradientEnd: '#def' },
  };
  const findById = (id: string) => table[id];

  it('{ ref } 命中 → 返回被引用事件；内联 → 原样返回', () => {
    const n = { trigger: { onHit: { default: [{ ref: 'bg-1' }, text('hi')] } } };
    const out = resolveTriggerEvents(n, 'Perfect', findById);
    expect(out.length).toBe(2);
    expect(out[0].eventType).toBe('bg_change');
    expect(out[1]).toEqual(text('hi'));
  });

  it('{ ref } 找不到目标 → 静默跳过（不打断判定）', () => {
    const n = { trigger: { onHit: { default: [{ ref: 'ghost' }, text('hi')] } } };
    expect(resolveTriggerEvents(n, 'Perfect', findById)).toEqual([text('hi')]);
  });

  it('无 eventType 且无 ref 的畸形动作被丢弃', () => {
    const n = { trigger: { onMiss: [{ gradientStart: '#111' } as unknown as TriggerAction] } };
    expect(resolveTriggerEvents(n, 'Miss', findById)).toEqual([]);
  });
});

describe('isTriggerEventUnsupported', () => {
  it('speed_change / offset_change 不生效；其余可即时生效', () => {
    expect(isTriggerEventUnsupported({ eventType: 'speed_change' })).toBe(true);
    expect(isTriggerEventUnsupported({ eventType: 'offset_change' })).toBe(true);
    expect(isTriggerEventUnsupported({ eventType: 'bg_change' })).toBe(false);
    expect(isTriggerEventUnsupported({ eventType: 'text_display' })).toBe(false);
    expect(isTriggerEventUnsupported({ eventType: 'note_color_change' })).toBe(false);
  });
});
