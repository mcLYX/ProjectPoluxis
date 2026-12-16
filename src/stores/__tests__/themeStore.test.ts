import { describe, it, expect, vi, beforeEach } from 'vitest';

const capturedArgs: Array<{ subscribe: unknown; getSnapshot: unknown }> = [];

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useSyncExternalStore: (subscribe: unknown, getSnapshot: () => unknown) => {
      capturedArgs.push({ subscribe, getSnapshot });
      return getSnapshot();
    },
  };
});

import { getBgTheme, setBgTheme, useBgTheme } from '../themeStore';

describe('themeStore', () => {
  beforeEach(() => {
    capturedArgs.length = 0;
  });

  it('向 useSyncExternalStore 传入稳定的 subscribe 与 getSnapshot 引用', () => {
    const first = useBgTheme();
    const second = useBgTheme();
    expect(first).toBe(second);
    expect(capturedArgs).toHaveLength(2);
    expect(capturedArgs[0].subscribe).toBe(capturedArgs[1].subscribe);
    expect(capturedArgs[0].getSnapshot).toBe(capturedArgs[1].getSnapshot);
  });

  it('setBgTheme 更新主题并在重复值时跳过', () => {
    const initial = getBgTheme();
    const next = initial === 'particle-flow' ? 'overdrive-horizon' : 'particle-flow';
    setBgTheme(next);
    expect(getBgTheme()).toBe(next);
    setBgTheme(initial);
    expect(getBgTheme()).toBe(initial);
  });
});
