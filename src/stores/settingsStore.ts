import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

const STORAGE_KEY = 'poluxis-settings';
const SAVE_DEBOUNCE_MS = 200;

export const DEFAULT_SETTINGS = {
  speedMultiplier: 1.0,
  audioOffsetMs: 0,
  projectionLeadMs: 500,
  noteRenderDistance: 70,
  noteSizeScale: 1.0,
  musicVolume: 0.8,
  effectVolume: 0.5,
  compatMode: true,
  fullSynthAudio: false,
  disableExtraContent: false,
  selectedSkinId: null as string | null,
  defaultSkinInnerEnabled: true,
  defaultSkinOuterEnabled: false,
  defaultSkinOuterWidth: 0.05,
  defaultSkinOuterColor: '#22d3ee',
  defaultSkinOuterAlpha: 1,
  defaultSkinJudgeWidth: 0.01,
};

export type AppSettings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof AppSettings;

export function loadSettings(): AppSettings {
  try {
    const saved = safeStorage.getItem(STORAGE_KEY);
    if (!saved) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(saved);
    const result: AppSettings = { ...DEFAULT_SETTINGS };
    const r = result as Record<SettingKey, unknown>;
    for (const k of Object.keys(result) as SettingKey[]) {
      const val = parsed[k];
      if (typeof val === 'undefined') continue;
      const def = r[k];
      if (def === null || typeof val === typeof def) {
        r[k] = val;
      }
    }
    return result;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * 保存 App 负责的设置。与 `qualityStore` 共用 `poluxis-settings`，采用读-改-写以保留画质字段。
 */
export function saveSettings(settings: AppSettings): void {
  try {
    const raw = safeStorage.getItem(STORAGE_KEY);
    let base: Record<string, unknown> = {};
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') base = parsed as Record<string, unknown>;
    }
    const src = settings as unknown as Record<string, unknown>;
    for (const k of Object.keys(src)) base[k] = src[k];
    safeStorage.setItem(STORAGE_KEY, JSON.stringify(base));
  } catch { /* ignore quota / private mode errors */ }
}

let state: AppSettings = loadSettings();
const listeners = new Set<() => void>();
let saveTimer: number | null = null;

function canUseTimers(): boolean {
  return typeof window !== 'undefined' && typeof window.setTimeout === 'function';
}

export function flushSettings(): void {
  if (saveTimer !== null) {
    if (canUseTimers()) window.clearTimeout(saveTimer);
    saveTimer = null;
    saveSettings(state);
  }
}

function scheduleSave(): void {
  if (!canUseTimers()) {
    saveSettings(state);
    return;
  }
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    saveSettings(state);
  }, SAVE_DEBOUNCE_MS);
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', flushSettings);
  window.addEventListener('beforeunload', flushSettings);
}

export const settingsStore = {
  getSnapshot: (): AppSettings => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  /** 写入单个字段；值未变化时不通知、不落盘。 */
  setValue<K extends SettingKey>(key: K, value: AppSettings[K]): void {
    if (Object.is(state[key], value)) return;
    state = { ...state, [key]: value };
    scheduleSave();
    listeners.forEach((cb) => cb());
  },
  /** 测试用：重新从存储载入并清空待写入定时器。 */
  reloadForTest(): void {
    if (saveTimer !== null && canUseTimers()) window.clearTimeout(saveTimer);
    saveTimer = null;
    state = loadSettings();
    listeners.forEach((cb) => cb());
  },
};

/** 订阅单个设置字段（仅该字段变化时重渲染）。 */
export function useSetting<K extends SettingKey>(key: K): AppSettings[K] {
  return useSyncExternalStore(
    settingsStore.subscribe,
    () => settingsStore.getSnapshot()[key],
  );
}

type Setter<K extends SettingKey> = (v: AppSettings[K] | ((prev: AppSettings[K]) => AppSettings[K])) => void;

const setterCache = new Map<SettingKey, Setter<SettingKey>>();
/** 返回稳定引用的 setter（兼容 useState 风格的函数式更新）。 */
export function getSettingSetter<K extends SettingKey>(key: K): Setter<K> {
  let s = setterCache.get(key);
  if (!s) {
    s = (v) => {
      const next = typeof v === 'function'
        ? (v as (prev: AppSettings[SettingKey]) => AppSettings[SettingKey])(state[key])
        : v;
      settingsStore.setValue(key, next as AppSettings[K]);
    };
    setterCache.set(key, s);
  }
  return s as unknown as Setter<K>;
}