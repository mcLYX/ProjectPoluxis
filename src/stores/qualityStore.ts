import { useSyncExternalStore } from 'react';
import type { QualityMode } from '../types/game';
import { safeStorage } from '../utils/storage';

/**
 * R4-6：quality 渲染设置切片（qualityMode + 5 个 custom*），从 App 根 state 下沉。
 *
 * 设计要点：
 * - 模块级单例 + `useSyncExternalStore` 订阅，与 liveDragStore 同范式；store 完全
 *   位于 React 树之外，只有订阅的组件（SettingsModal / App）才会随设置变化重渲染，
 *   GameCanvas 通过 React.memo 保持隔离。
 * - `set` 逐字段去重：无变化不 emit，避免订阅组件无谓重渲染。
 * - `init` 幂等：App 首渲染前调用一次，store 自行从 `poluxis-settings` 读取画质
 *   切片；`set` 时立即回写同一 key 的画质字段（读-改-写，不动 App 的其余字段）。
 *   因此画质设置是**单一真相**：`App.tsx` 的 DEFAULT_SETTINGS 不再包含画质字段，
 *   新增一个画质开关只需改本文件。
 * - 取值全部为低频稳定项（仅设置弹窗修改），游戏过程中不变化，因此无性能风险。
 */
export interface QualityState {
  qualityMode: QualityMode;
  customAntialias: boolean;
  /** 0–1：仅增强音符描边和 Slide 管道的专属 Bloom。 */
  customNoteGlow: number;
  customDynamicBackground: boolean;
  customDynamicLighting: boolean;
  customHitEffects: boolean;
  customRenderScale: number;
  /**
   * 渲染帧率上限（0 = 不限帧）。高刷屏（90/120/144Hz）上把绘制帧数限制到
   * 目标值可显著降低功耗（实测手机端功耗明显下降），且音符流视觉平滑度
   * 影响很小。由各 rAF 渲染循环经 utils/frameLimiter 的相位累加器统一执行。
   */
  maxFps: number;
}

/**
 * 各预设对应的自定义项有效值（不含帧率上限，帧率独立于预设）。
 * 这是「预设 → 渲染参数」的唯一真相源：切换预设时 SettingsModal 据此把值
 * 同步写入 custom*，init() 在启动时也据此回填，使常驻展示与真实渲染一致。
 * 3D 渲染器只消费 custom*，不再按档位名分派。
 */
export type PresetCustom = {
  customAntialias: boolean;
  customNoteGlow: number;
  customDynamicBackground: boolean;
  customDynamicLighting: boolean;
  customHitEffects: boolean;
  customRenderScale: number;
};
/* 泛光强度由 3D 描边/管道专属 Bloom 实现；Lite 走 2D Canvas，固定关闭。
 * 仅 high / ultra 预设默认开启 25%，其余档位默认 0。 */
export const PRESET_VALUES: Record<Exclude<QualityMode, 'custom'>, PresetCustom> = {
  lite:     { customAntialias: false, customNoteGlow: 0,    customDynamicBackground: false, customDynamicLighting: false, customHitEffects: false, customRenderScale: 1.0 },
  low:      { customAntialias: false, customNoteGlow: 0,    customDynamicBackground: false, customDynamicLighting: false, customHitEffects: false, customRenderScale: 0.75 },
  standard: { customAntialias: false, customNoteGlow: 0,    customDynamicBackground: true,  customDynamicLighting: false, customHitEffects: false, customRenderScale: 1.0 },
  high:     { customAntialias: true,  customNoteGlow: 0.25, customDynamicBackground: true,  customDynamicLighting: false, customHitEffects: false, customRenderScale: 1.0 },
  ultra:    { customAntialias: true,  customNoteGlow: 0.25, customDynamicBackground: true,  customDynamicLighting: true,  customHitEffects: true,  customRenderScale: 1.0 },
};

const DEFAULT_QUALITY: QualityState = {
  // 占位初值；init() 会按 qualityMode 从 PRESET_VALUES 回填 custom*，故此处与
  // 'standard' 预设保持一致即可（不依赖这些值生效）。
  qualityMode: 'standard',
  customAntialias: false,
  customNoteGlow: 0,
  customDynamicBackground: true,
  customDynamicLighting: false,
  customHitEffects: false,
  customRenderScale: 1.0,
  maxFps: 60,
};

/** 画质切片的字段名（同时也是写入 localStorage 的键名）。 */
const QUALITY_KEYS: Array<keyof QualityState> = [
  'qualityMode',
  'customAntialias',
  'customNoteGlow',
  'customDynamicBackground',
  'customDynamicLighting',
  'customHitEffects',
  'customRenderScale',
  'maxFps',
];

/** 与 App 共用的设置持久化 key：App 只写非画质字段，本 store 只写画质字段。 */
const SETTINGS_KEY = 'poluxis-settings';

/**
 * 读取持久化设置中的画质切片。
 * 逐字段比对默认值类型，丢弃非法项（持久化数据可能来自旧版本或被外部改写）。
 */
function readPersisted(): Partial<QualityState> {
  const out: Partial<QualityState> = {};
  try {
    const raw = safeStorage.getItem(SETTINGS_KEY);
    if (!raw) return out;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return out;
    const src = parsed as Record<string, unknown>;
    for (const k of QUALITY_KEYS) {
      const v = src[k];
      if (typeof v !== typeof DEFAULT_QUALITY[k]) continue;
      if (k === 'customNoteGlow') {
        const n = Number(v);
        (out as Record<string, unknown>)[k] = isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
      } else {
        (out as Record<string, unknown>)[k] = v;
      }
    }
    // Migrate the old persisted `customParticles` key once. New writes use
    // `customDynamicBackground`; the old key is removed by writePersisted().
    if (
      out.customDynamicBackground === undefined &&
      typeof src.customParticles === 'boolean'
    ) {
      out.customDynamicBackground = src.customParticles;
    }
  } catch {
    /* JSON 损坏 / 隐私模式：整体走默认值 */
  }
  return out;
}

/**
 * 只回写画质切片，保留同一 key 下 App 负责的其余设置。
 *
 * 采用「读-改-写」而非整体覆盖：两侧共用 `poluxis-settings`，整体覆盖会清掉
 * 对方的字段（App 保存音画/皮肤设置、本 store 保存画质设置）。
 */
function writePersisted(s: QualityState): void {
  try {
    const raw = safeStorage.getItem(SETTINGS_KEY);
    let base: Record<string, unknown> = {};
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') base = parsed as Record<string, unknown>;
    }
    for (const k of QUALITY_KEYS) base[k] = s[k];
    delete base.customParticles;
    delete base.customBloom;
    safeStorage.setItem(SETTINGS_KEY, JSON.stringify(base));
  } catch {
    /* 配额 / 隐私模式：忽略，设置仅在本次会话内生效 */
  }
}

let state: QualityState = { ...DEFAULT_QUALITY };
let initialized = false;
let persistTimer: number | null = null;
let pendingPersist: QualityState | null = null;
const listeners = new Set<() => void>();

function flushPersisted(): void {
  if (persistTimer !== null && typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
    window.clearTimeout(persistTimer);
  }
  persistTimer = null;
  if (pendingPersist) {
    const s = pendingPersist;
    pendingPersist = null;
    writePersisted(s);
  }
}

function schedulePersisted(s: QualityState): void {
  if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') {
    writePersisted(s);
    return;
  }
  pendingPersist = s;
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(flushPersisted, 150);
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', flushPersisted);
  window.addEventListener('beforeunload', flushPersisted);
}

/**
 * capability.js 在检测到无 WebGL2 时置位该标记（WebGL1-only 不阻断进入，但必须 Lite）。
 * Three.js r163+ 只支持 WebGL2；Mali-400 这类 GLES2 设备若进 3D 会黑屏。
 */
function hasNoWebGL2(): boolean {
  if (typeof window === 'undefined') return false;
  return !!(window as unknown as { __POLUXIS_NO_WEBGL__?: boolean }).__POLUXIS_NO_WEBGL__;
}

/** UI 用：当前设备是否因缺少 WebGL2 被锁定在 Lite。 */
export function isQualityLockedLite(): boolean {
  return hasNoWebGL2();
}

function emit(): void {
  for (const l of listeners) l();
}

export const qualityStore = {
  /**
   * 幂等初始化：仅首次调用生效，由 App 首渲染前调用一次。
   *
   * 持久化由本 store 自行负责（不再由 App 传入画质字段），故这里直接读取
   * `poluxis-settings` 中的画质切片。
   */
  init(): void {
    if (initialized) return;
    initialized = true;
    const persisted = readPersisted();
    const next: QualityState = { ...DEFAULT_QUALITY, ...persisted };
    // 无 WebGL2 时强制 2D 渲染器：覆盖持久化设置里的 3D 档位（该档位在此设备上
    // 根本无法工作）。有 WebGL2 时完全不改动用户设置。
    const lockedLite = hasNoWebGL2();
    if (lockedLite) next.qualityMode = 'lite';
    // 已选预设（非「自定义」）的有效值回填到 custom*，使常驻展示与真实渲染一致；
    // 选定「自定义」时保留用户已存的 custom* 不变。
    if (next.qualityMode !== 'custom') {
      const p = PRESET_VALUES[next.qualityMode];
      if (p) {
        next.customAntialias = p.customAntialias;
        next.customNoteGlow = p.customNoteGlow;
        next.customDynamicBackground = p.customDynamicBackground;
        next.customDynamicLighting = p.customDynamicLighting;
        next.customHitEffects = p.customHitEffects;
        /* 渲染倍率对 Lite 的 2D canvas 同样有效：Lite 启动时保留持久化值，
         * 不能被预设的 1.0 覆盖（否则刷新必回 100%）。其它画质仍按预设回填。 */
        if (next.qualityMode !== 'lite') next.customRenderScale = p.customRenderScale;
      }
    }
    state = next;
    // 回填（预设有效值）或强制覆盖（无 WebGL2 → lite）可能让实际状态偏离持久化值；
    // 此时立即落盘，保持「常驻展示 = 真实渲染 = 下次启动」三者一致。
    for (const k of QUALITY_KEYS) {
      if (next[k] !== persisted[k]) {
        writePersisted(state);
        break;
      }
    }
  },
  /** 返回当前快照（对象引用仅在 set 时更换，满足 useSyncExternalStore 缓存要求）。 */
  getSnapshot: (): QualityState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  /** 逐字段去重更新：无字段变化则不 emit（订阅组件不重渲染）。 */
  set: (patch: Partial<QualityState>): void => {
    /* WebGL1-only 设备不允许切回 3D 档或打开 3D-only 自定义项；maxFps 仍可调整。
     * 渲染倍率不是 3D-only：它同样作用于 Lite 的 2D canvas，所以必须在 Lite 预设
     * 展开之后保留 patch / 当前值，否则滑杆会被强制弹回 100%。 */
    const effective = hasNoWebGL2()
      ? {
          ...patch,
          qualityMode: 'lite' as QualityMode,
          ...PRESET_VALUES.lite,
          customRenderScale: typeof patch.customRenderScale === 'number'
            ? patch.customRenderScale
            : state.customRenderScale,
          customNoteGlow: 0,
        }
      : patch;
    if (typeof effective.customNoteGlow === 'number') {
      effective.customNoteGlow = Math.max(0, Math.min(1, effective.customNoteGlow));
    }
    let changed = false;
    const keys = Object.keys(effective) as (keyof QualityState)[];
    for (const k of keys) {
      if (state[k] !== effective[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    state = { ...state, ...effective };
    schedulePersisted(state);
    emit();
  },
};

/** 订阅 quality 切片（仅订阅方组件重渲染）。 */
export function useQuality(): QualityState {
  return useSyncExternalStore(qualityStore.subscribe, qualityStore.getSnapshot);
}
