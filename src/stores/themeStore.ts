import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

/**
 * 动态背景主题注册表与持久化 store（与 qualityStore / answerSound 同范式）。
 * 当前仅内置默认「粒子流」主题，后续扩展新动态背景主题时只需在此追加定义并在渲染层按 id 分派。
 */
export type BgThemeId =
  | 'particle-flow'
  | 'neon-avenue'
  | 'cyber-mainframe'
  | 'overdrive-horizon'
  | 'nebula-canyon'
  | 'solar-sail'
  | 'zero-g-void'
  | 'ember-rift'
  | 'crucible-fracture'
  | 'prism-sanctuary';

export type BgThemeGroup =
  | 'default'
  | 'neon-cyberspace'
  | 'nebula-drift'
  | 'cinder-to-crystal';

export interface BgThemeMeta {
  id: BgThemeId;
  group: BgThemeGroup;
  nameKey: string;
  descKey: string;
  /** Preview gradient stops for Settings → Themes card badge. */
  swatch: readonly [string, string];
}

export const BG_THEMES: readonly BgThemeMeta[] = [
  {
    id: 'particle-flow',
    group: 'default',
    nameKey: 'settings.theme.particleFlow',
    descKey: 'settings.theme.particleFlowDesc',
    swatch: ['#22d3ee', '#0ea5e9'],
  },
  // ── Neon Cyberspace ──
  {
    id: 'neon-avenue',
    group: 'neon-cyberspace',
    nameKey: 'settings.theme.neonAvenue',
    descKey: 'settings.theme.neonAvenueDesc',
    swatch: ['#00f0ff', '#a855f7'],
  },
  {
    id: 'cyber-mainframe',
    group: 'neon-cyberspace',
    nameKey: 'settings.theme.cyberMainframe',
    descKey: 'settings.theme.cyberMainframeDesc',
    swatch: ['#38bdf8', '#e879f9'],
  },
  {
    id: 'overdrive-horizon',
    group: 'neon-cyberspace',
    nameKey: 'settings.theme.overdriveHorizon',
    descKey: 'settings.theme.overdriveHorizonDesc',
    swatch: ['#472145', '#c45b3d'],
  },
  // ── Nebula Drift ──
  {
    id: 'nebula-canyon',
    group: 'nebula-drift',
    nameKey: 'settings.theme.nebulaCanyon',
    descKey: 'settings.theme.nebulaCanyonDesc',
    swatch: ['#38bdf8', '#7c3aed'],
  },
  {
    id: 'solar-sail',
    group: 'nebula-drift',
    nameKey: 'settings.theme.solarSail',
    descKey: 'settings.theme.solarSailDesc',
    swatch: ['#7dd3fc', '#fbbf24'],
  },
  {
    id: 'zero-g-void',
    group: 'nebula-drift',
    nameKey: 'settings.theme.zeroGVoid',
    descKey: 'settings.theme.zeroGVoidDesc',
    swatch: ['#a78bfa', '#0f172a'],
  },
  // ── Cinder to Crystal ──
  {
    id: 'ember-rift',
    group: 'cinder-to-crystal',
    nameKey: 'settings.theme.emberRift',
    descKey: 'settings.theme.emberRiftDesc',
    swatch: ['#ff4d2d', '#fbbf24'],
  },
  {
    id: 'crucible-fracture',
    group: 'cinder-to-crystal',
    nameKey: 'settings.theme.crucibleFracture',
    descKey: 'settings.theme.crucibleFractureDesc',
    swatch: ['#c084fc', '#f43f5e'],
  },
  {
    id: 'prism-sanctuary',
    group: 'cinder-to-crystal',
    nameKey: 'settings.theme.prismSanctuary',
    descKey: 'settings.theme.prismSanctuaryDesc',
    swatch: ['#e0f2fe', '#38bdf8'],
  },
] as const;

export const DEFAULT_BG_THEME: BgThemeId = 'particle-flow';

const STORAGE_KEY = 'poluxis_bg_theme';
const VALID_THEME_IDS = new Set<string>(BG_THEMES.map((t) => t.id));
const LEGACY_THEME_IDS: Record<string, BgThemeId> = {
  'holo-rain': 'overdrive-horizon',
};

function readPersistedTheme(): BgThemeId {
  const raw = safeStorage.getItem(STORAGE_KEY);
  if (raw && VALID_THEME_IDS.has(raw)) return raw as BgThemeId;
  const migrated = raw ? LEGACY_THEME_IDS[raw] : undefined;
  if (migrated) {
    safeStorage.setItem(STORAGE_KEY, migrated);
    return migrated;
  }
  return DEFAULT_BG_THEME;
}

let currentTheme: BgThemeId = readPersistedTheme();
const listeners = new Set<() => void>();

export function getBgTheme(): BgThemeId {
  return currentTheme;
}

export function setBgTheme(id: BgThemeId): void {
  if (!VALID_THEME_IDS.has(id) || currentTheme === id) return;
  currentTheme = id;
  safeStorage.setItem(STORAGE_KEY, id);
  listeners.forEach((cb) => cb());
}

const subscribeTheme = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useBgTheme(): BgThemeId {
  return useSyncExternalStore(subscribeTheme, getBgTheme);
}
