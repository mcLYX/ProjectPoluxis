import { describe, expect, it } from 'vitest';
import { BG_THEMES } from '../stores/themeStore';
import { resolveStageBgMode } from '../renderers/three/stageBg/types';

describe('3D stage theme layout', () => {
  it('keeps unique theme ids and background groups usable by built-in tracks', () => {
    const ids = BG_THEMES.map((t) => t.id as string);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['neon-cyberspace', 'nebula-drift', 'cinder-to-crystal']) {
      expect(BG_THEMES.some((t) => t.group === id), `missing theme group ${id}`).toBe(true);
    }
  });

  it('uses story BGA for built-ins and the selected theme elsewhere', () => {
    const base = {
      allowDynamicBackground: true,
      disableExtraContent: false,
      selectedTheme: 'ember-rift' as const,
    };
    expect(resolveStageBgMode({ ...base, songId: 'neon-cyberspace' })).toEqual({
      kind: 'story',
      trackId: 'neon-cyberspace',
    });
    expect(resolveStageBgMode({ ...base, songId: 'custom-song' })).toEqual({
      kind: 'theme',
      themeId: 'ember-rift',
    });
  });

  it('lets authored backgrounds win over every 3D mode', () => {
    const base = {
      allowDynamicBackground: true,
      disableExtraContent: false,
      hasAuthoredBg: true,
      selectedTheme: 'ember-rift' as const,
    };
    expect(resolveStageBgMode({ ...base, songId: 'custom-song' })).toEqual({ kind: 'none' });
    expect(resolveStageBgMode({ ...base, songId: 'neon-cyberspace' })).toEqual({ kind: 'none' });
    expect(resolveStageBgMode({
      ...base,
      songId: 'custom-song',
      selectedTheme: 'particle-flow',
    })).toEqual({ kind: 'none' });
  });

  it('lets disableExtraContent force the selected theme over authored backgrounds', () => {
    const base = {
      allowDynamicBackground: true,
      disableExtraContent: true,
      hasAuthoredBg: true,
      selectedTheme: 'ember-rift' as const,
    };
    expect(resolveStageBgMode({ ...base, songId: 'custom-song' })).toEqual({
      kind: 'theme',
      themeId: 'ember-rift',
    });
    expect(resolveStageBgMode({ ...base, songId: 'neon-cyberspace' })).toEqual({
      kind: 'theme',
      themeId: 'ember-rift',
    });
  });

  it('skips built-in story BGA when hasCustomAudio is true despite leftover synthScoreId', () => {
    expect(resolveStageBgMode({
      allowDynamicBackground: true,
      disableExtraContent: false,
      hasCustomAudio: true,
      synthScoreId: 'neon-cyberspace',
      songId: 'editor-custom-1',
      selectedTheme: 'ember-rift',
    })).toEqual({
      kind: 'theme',
      themeId: 'ember-rift',
    });
  });
});
