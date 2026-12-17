export type RuntimeLogLevel = 'info' | 'warn' | 'error';

export interface RuntimeLogEntry {
  ts: string;
  level: RuntimeLogLevel;
  message: string;
}

const STORAGE_KEY = 'poluxis.runtime-log.v1';
const MAX_ENTRIES = 100;
const MAX_MESSAGE_LEN = 600;

let cache: RuntimeLogEntry[] | null = null;

function isEntry(v: unknown): v is RuntimeLogEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Partial<RuntimeLogEntry>;
  return (
    typeof e.ts === 'string' &&
    (e.level === 'info' || e.level === 'warn' || e.level === 'error') &&
    typeof e.message === 'string'
  );
}

function load(): RuntimeLogEntry[] {
  if (cache) return cache;
  let parsed: unknown = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  cache = Array.isArray(parsed) ? parsed.filter(isEntry).slice(-MAX_ENTRIES) : [];
  return cache;
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* 存储不可用（隐私模式 / 配额满）时仅保留内存日志 */
  }
}

function formatArg(v: unknown): string {
  if (v instanceof Error) {
    const firstStack = v.stack?.split('\n')[1]?.trim();
    return `${v.name}: ${v.message}${firstStack ? ` @ ${firstStack}` : ''}`;
  }
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/** 写入一条日志（最多保留 100 条，落 localStorage，重启后仍可查看）。 */
export function pushRuntimeLog(level: RuntimeLogLevel, ...args: unknown[]): void {
  const list = load();
  list.push({
    ts: new Date().toISOString().slice(11, 23),
    level,
    message: args.map(formatArg).join(' ').slice(0, MAX_MESSAGE_LEN),
  });
  if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
  persist();
}

export function getRuntimeLogs(): RuntimeLogEntry[] {
  return load().slice();
}

export function formatRuntimeLogs(): string {
  return getRuntimeLogs()
    .map((e) => `[${e.ts}] ${e.level.toUpperCase().padEnd(5)} ${e.message}`)
    .join('\n');
}

export function clearRuntimeLogs(): void {
  cache = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 忽略 */
  }
}

/**
 * 接管 console.error/warn 并挂全局异常监听：平时照常输出到控制台，
 * 同时把内容写进可复制的屏内日志。返回卸载函数。
 */
export function installRuntimeLogCapture(): () => void {
  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);

  console.error = (...args: unknown[]) => {
    pushRuntimeLog('error', ...args);
    originalError(...args);
  };
  console.warn = (...args: unknown[]) => {
    pushRuntimeLog('warn', ...args);
    originalWarn(...args);
  };

  const onError = (e: ErrorEvent): void => {
    pushRuntimeLog('error', '[window.error]', e.message, `${e.filename}:${e.lineno}`);
  };
  const onRejection = (e: PromiseRejectionEvent): void => {
    pushRuntimeLog('error', '[unhandledrejection]', e.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    console.error = originalError;
    console.warn = originalWarn;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
