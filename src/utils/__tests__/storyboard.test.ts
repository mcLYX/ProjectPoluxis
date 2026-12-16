import { describe, it, expect } from 'vitest';
import {
  buildSnapshot,
  buildSnapshotInto,
  resolveGameStylePatch,
  GAME_STYLE_RESET,
} from '../../components/StoryboardHost';
import { buildThreeShimCode } from '../storyboardThree';
import { isStoryboardModule } from '../../types/storyboard';
import type { GameStats } from '../../types/game';
import type { StoryboardModule } from '../../types/storyboard';

function mkStats(over?: Partial<GameStats>): GameStats {
  return {
    score: 1000, combo: 5, maxCombo: 12,
    sPerfectCount: 3, perfectCount: 4, goodCount: 2, missCount: 1,
    perfectEarly: 1, perfectLate: 3, goodEarly: 0, goodLate: 2,
    totalNotes: 50, accuracy: 91, rank: 'S',
    ...over,
  };
}

describe('isStoryboardModule（契约校验）', () => {
  const mod: StoryboardModule = { create: () => ({ update: () => {} }) };

  it('default export 带create → 通过', () => {
    expect(isStoryboardModule({ default: mod })).toBe(true);
  });
  it('模块本体带 create（无 default）→ 通过', () => {
    expect(isStoryboardModule(mod)).toBe(true);
  });
  it('default 为 {}（无 create）→ 拒绝', () => {
    expect(isStoryboardModule({ default: {} })).toBe(false);
  });
  it('create 非函数 → 拒绝', () => {
    expect(isStoryboardModule({ create: 42 })).toBe(false);
  });
  it('null / undefined → 拒绝', () => {
    expect(isStoryboardModule(null)).toBe(false);
    expect(isStoryboardModule(undefined)).toBe(false);
    expect(isStoryboardModule({ default: null })).toBe(false);
  });
});

describe('resolveGameStylePatch（game.style 白名单）', () => {
  it('只透传白名单键；opacity 截断到 0~1 并字符串化', () => {
    expect(resolveGameStylePatch({ opacity: 0.5, filter: 'blur(2px)', transform: 'scale(2)' })).toEqual({
      opacity: '0.5', filter: 'blur(2px)', transform: 'scale(2)',
    });
    expect(resolveGameStylePatch({ opacity: 1.7 })).toEqual({ opacity: '1' });
    expect(resolveGameStylePatch({ opacity: -3 })).toEqual({ opacity: '0' });
  });
  it('非白名单键 / 非法类型被忽略', () => {
    expect(resolveGameStylePatch({ display: 'none' } as never)).toEqual({});
    expect(resolveGameStylePatch({ opacity: '0.5' as never })).toEqual({});
    expect(resolveGameStylePatch({ filter: 12 as never })).toEqual({});
  });
  it('空 patch / null → 空（不修改任何键）', () => {
    expect(resolveGameStylePatch({})).toEqual({});
    expect(resolveGameStylePatch(null as never)).toEqual({});
  });
});

describe('buildSnapshot / buildSnapshotInto（只读快照）', () => {
  it('GameStats 字段完整映射', () => {
    const s = buildSnapshot(mkStats(), 12.5, true, false);
    expect(s).toEqual({
      timeSec: 12.5, playing: true, paused: false,
      score: 1000, combo: 5, maxCombo: 12, accuracy: 91,
      counts: { sPerfect: 3, perfect: 4, good: 2, miss: 1 },
      totalNotes: 50,
      // §3.7 v2 的归一化派生字段（密度无关联动用）
      judged: 10, progress: 0.2, rank: 'S', scoreFull: 10_000_000,
      judgeWindows: { sPerfect: 40, perfect: 80, good: 160 },
    });
  });
  it('buildSnapshotInto 原地刷新：返回同一引用（api.snapshot 恒定）', () => {
    const out = buildSnapshot(mkStats(), 0, false, false);
    const again = buildSnapshotInto(out, mkStats({ score: 999, combo: 0 }), 3.3, false, true);
    expect(again).toBe(out);
    expect(out.score).toBe(999);
    expect(out.timeSec).toBe(3.3);
    expect(out.paused).toBe(true);
  });
  it('stats 缺失 → 字段兜底（不抛异常）', () => {
    const s = buildSnapshot(undefined, 1, true, false);
    expect(s.score).toBe(0);
    expect(s.accuracy).toBe(100);
    expect(s.counts).toEqual({ sPerfect: 0, perfect: 0, good: 0, miss: 0 });
  });
});

describe('GAME_STYLE_RESET（受控样式复位值）', () => {
  it('复位即恢复完全不透明、无滤镜、无变换', () => {
    expect(GAME_STYLE_RESET).toEqual({ opacity: '1', filter: '', transform: '' });
  });
});

describe('buildThreeShimCode（three 共享 shim 生成）', () => {
  it('re-export 全部命名导出 + default，读取共享命名空间', () => {
    const code = buildThreeShimCode(['Scene', 'PerspectiveCamera', 'REVISION']);
    expect(code).toContain('globalThis["__THREE_SHARED__"]');
    expect(code).toContain('export default m;');
    expect(code).toContain('export const Scene = m["Scene"];');
    expect(code).toContain('export const REVISION = m["REVISION"];');
  });

  it('跳过非法标识符名（无法被 import 语法引用）', () => {
    const code = buildThreeShimCode(['Scene', 'bad-name', '9lives', 'ok_name']);
    expect(code).toContain('export const Scene');
    expect(code).toContain('export const ok_name');
    expect(code).not.toContain('bad-name" =');
    expect(code).not.toContain('export const 9lives');
  });
});
