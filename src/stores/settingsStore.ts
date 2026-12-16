import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

const STORAGE_KEY = 'poluxis-settings';
const SAVE_DEBOUNCE_MS = 200;
const AUDIO_OFFSET_MIN_MS = -600;
const AUDIO_OFFSET_MAX_MS = 400;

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
  /** 已启用皮肤 id 列表，**index 0 优先级最高**（逐槽位取第一个存在的资源）。
   *  空数组 = 只用默认皮肤（纯色 / 内置打击音）。 */
  enabledSkinIds: [] as string[],
  defaultSkinInnerEnabled: true,
  defaultSkinOuterEnabled: false,
  defaultSkinOuterWidth: 0.05,
  defaultSkinOuterColor: '#22d3ee',
  defaultSkinOuterAlpha: 1,
  defaultSkinJudgeWidth: 0.02,
};

export type AppSettings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof AppSettings;

/**
 * 清洗 `enabledSkinIds`：只接受**数组**，逐项只保留非空字符串，去重并保持原顺序
 * （顺序即皮肤优先级，index 0 最高，不能被排序改写）。
 *
 * 旧字段 `selectedSkinId` **不迁移**：用户确认多选启用列表从空开始重置，
 * 因此这里只读 `enabledSkinIds`，旧值出现时直接忽略。
 */
function sanitizeSkinIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

/** 无存档时从 AudioContext 延迟生成一次性初值；不创建常驻上下文。 */
function initialAudioOffsetMs(): number {
  const host = typeof window !== 'undefined'
    ? window
    : typeof globalThis !== 'undefined'
      ? globalThis
      : null;
  if (!host) return DEFAULT_SETTINGS.audioOffsetMs;
  const AudioHost = host as typeof globalThis & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtor = AudioHost.AudioContext || AudioHost.webkitAudioContext;
  if (!AudioCtor) return DEFAULT_SETTINGS.audioOffsetMs;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtor();
    const ext = ctx as AudioContext & { baseLatency?: number; outputLatency?: number };
    const base = ext.baseLatency;
    const out = ext.outputLatency;
    if (
      typeof base !== 'number' || !Number.isFinite(base) || base < 0 ||
      typeof out !== 'number' || !Number.isFinite(out) || out < 0
    ) return DEFAULT_SETTINGS.audioOffsetMs;
    const ms = Math.round((base + out) * 1000);
    if (!Number.isFinite(ms) || ms <= 0) return DEFAULT_SETTINGS.audioOffsetMs;
    return Math.max(AUDIO_OFFSET_MIN_MS, Math.min(AUDIO_OFFSET_MAX_MS, -ms));
  } catch {
    return DEFAULT_SETTINGS.audioOffsetMs;
  } finally {
    if (ctx) {
      try { void ctx.close().catch(() => {}); } catch { /* ignore */ }
    }
  }
}

function initialSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS, audioOffsetMs: initialAudioOffsetMs() };
}

export function loadSettings(): AppSettings {
  try {
    const saved = safeStorage.getItem(STORAGE_KEY);
    if (!saved) return initialSettings();
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return initialSettings();
    const source = parsed as Record<string, unknown>;
    const result: AppSettings = { ...DEFAULT_SETTINGS, enabledSkinIds: sanitizeSkinIds(source.enabledSkinIds) };
    const r = result as Record<SettingKey, unknown>;
    for (const k of Object.keys(result) as SettingKey[]) {
      // 数组字段已在上面显式清洗，通用「同 typeof」比较会把任意数组/对象放行。
      if (k === 'enabledSkinIds') continue;
      const val = source[k];
      if (typeof val === 'undefined') continue;
      const def = r[k];
      if (def === null || typeof val === typeof def) {
        r[k] = val;
      }
    }
    return result;
  } catch {
    return initialSettings();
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
    base.enabledSkinIds = sanitizeSkinIds(src.enabledSkinIds);
    // 旧单选字段已废弃；loadSettings 也不读它，落盘时直接清掉避免残留。
    delete base.selectedSkinId;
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
    // 数组字段统一走清洗，避免调用方直接写入含空串/重复的结构。
    const next = key === 'enabledSkinIds'
      ? (sanitizeSkinIds(value) as AppSettings[K])
      : value;
    if (Object.is(state[key], next)) return;
    state = { ...state, [key]: next };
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