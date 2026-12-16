import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
});

vi.mock('../../utils/storage', () => ({ safeStorage: storage }));

import {
  DEFAULT_SETTINGS,
  flushSettings,
  getSettingSetter,
  loadSettings,
  settingsStore,
} from '../settingsStore';

describe('settingsStore', () => {
  beforeEach(() => {
    storage.map.clear();
    settingsStore.reloadForTest();
  });

  it('loads defaults and rejects values with the wrong type', () => {
    storage.map.set('poluxis-settings', JSON.stringify({
      speedMultiplier: 1.5,
      musicVolume: 'loud',
      unrelatedQualityField: 'keep-me',
    }));
    const loaded = loadSettings();
    expect(loaded.speedMultiplier).toBe(1.5);
    expect(loaded.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect((loaded as Record<string, unknown>).unrelatedQualityField).toBeUndefined();
  });

  it('updates one key, skips duplicate values, and notifies subscribers', () => {
    let notifications = 0;
    const unsubscribe = settingsStore.subscribe(() => { notifications += 1; });
    settingsStore.setValue('musicVolume', 0.33);
    expect(settingsStore.getSnapshot().musicVolume).toBe(0.33);
    expect(notifications).toBe(1);

    settingsStore.setValue('musicVolume', 0.33);
    expect(notifications).toBe(1);
    unsubscribe();
  });

  it('keeps stable setter references and supports functional updates', () => {
    const setter = getSettingSetter('noteSizeScale');
    expect(getSettingSetter('noteSizeScale')).toBe(setter);
    setter(1.4);
    expect(settingsStore.getSnapshot().noteSizeScale).toBe(1.4);
    setter((prev) => prev + 0.1);
    expect(settingsStore.getSnapshot().noteSizeScale).toBeCloseTo(1.5, 5);
  });

  it('flushes settings while preserving unrelated keys in the shared storage slot', () => {
    storage.map.set('poluxis-settings', JSON.stringify({ renderScale: 0.75 }));
    settingsStore.setValue('musicVolume', 0.42);
    flushSettings();
    const saved = JSON.parse(storage.map.get('poluxis-settings') ?? '{}');
    expect(saved.musicVolume).toBe(0.42);
    expect(saved.renderScale).toBe(0.75);
  });
});

describe('settingsStore enabledSkinIds', () => {
  beforeEach(() => {
    storage.map.clear();
    settingsStore.reloadForTest();
  });

  it('defaults to an empty list when nothing is stored', () => {
    expect(DEFAULT_SETTINGS.enabledSkinIds).toEqual([]);
    const loaded = loadSettings();
    expect(loaded.enabledSkinIds).toEqual([]);
    expect(settingsStore.getSnapshot().enabledSkinIds).toEqual([]);
    // 默认数组必须与 DEFAULT_SETTINGS 的内容一致，且没有遗留的旧单键。
    expect((loaded as Record<string, unknown>).selectedSkinId).toBeUndefined();
  });

  it('uses Web Audio latency as a one-time offset only when no value is saved', () => {
    class FakeAudioContext {
      baseLatency = 0.02;
      outputLatency = 0.056;
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);
    try {
      storage.map.clear();
      settingsStore.reloadForTest();
      expect(loadSettings().audioOffsetMs).toBe(-76);

      storage.map.set('poluxis-settings', JSON.stringify({ audioOffsetMs: 0 }));
      settingsStore.reloadForTest();
      expect(loadSettings().audioOffsetMs).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      settingsStore.reloadForTest();
    }
  });

  it('sanitises the stored array: strings only, de-duplicated, order preserved', () => {
    storage.map.set('poluxis-settings', JSON.stringify({
      // 优先级顺序：b > a > c（不能因为去重/过滤被重排）。
      enabledSkinIds: ['b', 'a', 'b', 42, null, '', '   ', 'c', 'a', { id: 'd' }],
    }));
    expect(loadSettings().enabledSkinIds).toEqual(['b', 'a', 'c']);
  });

  it('rejects non-array values instead of trusting them', () => {
    for (const bad of [
      'skin-a',
      { 0: 'skin-a', length: 1 },
      42,
      null,
      true,
    ]) {
      storage.map.set('poluxis-settings', JSON.stringify({ enabledSkinIds: bad }));
      expect(loadSettings().enabledSkinIds).toEqual([]);
    }
  });

  it('ignores the legacy selectedSkinId (reset to empty, no migration)', () => {
    storage.map.set('poluxis-settings', JSON.stringify({ selectedSkinId: 'skin-legacy' }));
    const loaded = loadSettings();
    expect(loaded.enabledSkinIds).toEqual([]);
    expect((loaded as Record<string, unknown>).selectedSkinId).toBeUndefined();
  });

  it('round-trips the enabled list through save/flush', () => {
    settingsStore.setValue('enabledSkinIds', ['skin-b', 'skin-a']);
    flushSettings();
    const saved = JSON.parse(storage.map.get('poluxis-settings') ?? '{}');
    expect(saved.enabledSkinIds).toEqual(['skin-b', 'skin-a']);
    settingsStore.reloadForTest();
    expect(settingsStore.getSnapshot().enabledSkinIds).toEqual(['skin-b', 'skin-a']);
  });

  it('supports functional updates on the list', () => {
    const setter = getSettingSetter('enabledSkinIds');
    expect(getSettingSetter('enabledSkinIds')).toBe(setter);
    setter(['a']);
    setter((prev) => [...prev, 'b']);
    expect(settingsStore.getSnapshot().enabledSkinIds).toEqual(['a', 'b']);
  });
});
