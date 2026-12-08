import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  raw: null as string | null,
  getItem: vi.fn((_k: string) => storage.raw),
  setItem: vi.fn((_k: string, val: string) => {
    storage.raw = val;
  }),
}));

vi.mock('../storage', () => ({
  safeStorage: {
    getItem: storage.getItem,
    setItem: storage.setItem,
  },
}));

import {
  clearHighScore,
  getHighScore,
  mergeCloudHighScores,
  resetScoreStoreCacheForTest,
  submitScore,
} from '../scoreStore';
import type { GameStats } from '../../types/game';

function mkStats(score: number): GameStats {
  return {
    score,
    combo: 10,
    maxCombo: 10,
    accuracy: 100,
    rank: 'S',
    sPerfectCount: 10,
    perfectCount: 0,
    perfectEarly: 0,
    perfectLate: 0,
    goodCount: 0,
    goodEarly: 0,
    goodLate: 0,
    missCount: 0,
    totalNotes: 10,
  };
}

describe('scoreStore — 内存缓存一致性', () => {
  beforeEach(() => {
    storage.raw = null;
    storage.getItem.mockClear();
    storage.setItem.mockClear();
    resetScoreStoreCacheForTest();
  });

  it('仅首次读取解析 safeStorage，后续 getHighScore 命中内存缓存', () => {
    storage.raw = JSON.stringify({
      'songA__Normal': {
        score: 950000,
        maxCombo: 10,
        accuracy: 98,
        rank: 'S',
        sPerfectCount: 8,
        perfectCount: 2,
        goodCount: 0,
        missCount: 0,
        totalNotes: 10,
        playedAt: 1,
        bestBadge: 'AP',
      },
    });

    expect(getHighScore('songA', 'Normal')?.score).toBe(950000);
    expect(getHighScore('songA', 'Normal')?.bestBadge).toBe('AP');
    expect(getHighScore('songB', 'Hard')).toBeNull();
    expect(storage.getItem).toHaveBeenCalledTimes(1);
  });

  it('submitScore / mergeCloudHighScores / clearHighScore 同步更新缓存', () => {
    expect(getHighScore('s1', 'EZ')).toBeNull();
    submitScore('s1', 'EZ', mkStats(990000));
    expect(getHighScore('s1', 'EZ')?.score).toBe(990000);

    mergeCloudHighScores({
      's1__HD': {
        ...mkStats(995000),
        playedAt: 2,
        bestBadge: 'AP+',
      },
    });
    expect(getHighScore('s1', 'HD')?.score).toBe(995000);

    clearHighScore('s1', 'EZ');
    expect(getHighScore('s1', 'EZ')).toBeNull();
    expect(getHighScore('s1', 'HD')?.score).toBe(995000);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
  });
});
