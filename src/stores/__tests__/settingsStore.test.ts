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
      selectedSkinId: 'skin-a',
      unrelatedQualityField: 'keep-me',
    }));
    const loaded = loadSettings();
    expect(loaded.speedMultiplier).toBe(1.5);
    expect(loaded.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect(loaded.selectedSkinId).toBe('skin-a');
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
