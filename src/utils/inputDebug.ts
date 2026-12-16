/**
 * 游玩输入诊断日志（默认关闭）。
 *
 * 开启方式：
 *   - URL 加 `?inputDebug=1`
 *   - 或 localStorage 写入 `poluxis-input-debug=1`
 *
 * 关闭时所有 API 立即返回，不注册事件、不分配记录。开启后可通过：
 *   - `dump()` 完整 JSON
 *   - `text()` 压缩 JSON，适合复制
 *   - `exportTapLog()` 仅导出掉 tap 相关事件
 *   - `print()` 分段打印，绕过 vConsole 超长复制失败
 *   - `download()` 保存 JSON 文件
 *   - `clear()` 清空
 */

export interface InputDebugRecord {
  seq: number;
  t: number;
  wall: string;
  kind: string;
  [key: string]: unknown;
}

export interface InputDebugApi {
  enabled: boolean;
  records: InputDebugRecord[];
  dump: () => string;
  text: () => string;
  exportTapLog: () => string;
  print: (chunkSize?: number) => number;
  printTapLog: (chunkSize?: number) => number;
  download: () => boolean;
  copy: () => Promise<boolean>;
  clear: () => void;
  mark: (kind: string, data?: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    __POLUXIS_INPUT_DEBUG__?: InputDebugApi;
  }
}

const MAX_RECORDS = 2000;
const records: InputDebugRecord[] = [];
let seq = 0;
let installed = false;
let enabledCache: boolean | null = null;

function readLocalFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('poluxis-input-debug') === '1';
  } catch {
    return false;
  }
}

export function isInputDebugEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  if (typeof window === 'undefined') {
    enabledCache = false;
    return false;
  }
  try {
    const q = new URLSearchParams(window.location.search).get('inputDebug');
    enabledCache = q === '1' || q === 'true' || readLocalFlag();
  } catch {
    enabledCache = readLocalFlag();
  }
  return enabledCache;
}

function shortTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) return target ? String(target) : '';
  const id = target.id ? `#${target.id}` : '';
  const cls = typeof target.className === 'string' && target.className.trim()
    ? `.${target.className.trim().split(/\s+/).join('.')}`
    : '';
  return `${target.tagName.toLowerCase()}${id}${cls}`;
}

function pointerFields(e: Event): Record<string, unknown> {
  const p = e as PointerEvent;
  return {
    pointerId: p.pointerId,
    pointerType: p.pointerType,
    isPrimary: p.isPrimary,
    button: p.button,
    buttons: p.buttons,
    clientX: p.clientX,
    clientY: p.clientY,
  };
}

function touchPoint(t: Touch): Record<string, unknown> {
  return { id: t.identifier, x: t.clientX, y: t.clientY, pageX: t.pageX, pageY: t.pageY };
}

function touchFields(e: Event): Record<string, unknown> {
  const t = e as TouchEvent;
  const list = (value: TouchList | undefined): unknown[] => {
    const out: unknown[] = [];
    if (!value) return out;
    for (let i = 0; i < value.length; i++) out.push(touchPoint(value[i]));
    return out;
  };
  return {
    touches: list(t.touches),
    targetTouches: list(t.targetTouches),
    changedTouches: list(t.changedTouches),
  };
}

export function logInputDebug(kind: string, data: Record<string, unknown> = {}): void {
  if (!isInputDebugEnabled()) return;
  const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const record: InputDebugRecord = {
    seq: ++seq,
    t: Math.round(t * 100) / 100,
    wall: new Date().toISOString(),
    kind,
    ...data,
  };
  records.push(record);
  if (records.length > MAX_RECORDS) records.splice(0, records.length - MAX_RECORDS);
  try {
    console.debug('[input-debug]', record);
  } catch { /* console unavailable */ }
}

function logDomEvent(e: Event, phase: string): void {
  const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rawTs = e.timeStamp;
  const data: Record<string, unknown> = {
    phase,
    type: e.type,
    target: shortTarget(e.target),
    eventTs: rawTs,
    eventAgeMs: typeof rawTs === 'number' && rawTs > 0 ? Math.round((t - rawTs) * 100) / 100 : null,
    isTrusted: e.isTrusted,
    cancelable: e.cancelable,
    defaultPrevented: e.defaultPrevented,
  };
  if (typeof PointerEvent !== 'undefined' && e instanceof PointerEvent) Object.assign(data, pointerFields(e));
  else if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) Object.assign(data, touchFields(e));
  logInputDebug('dom', data);
}

/** 幂等安装 document capture 阶段监听，只观察事件，不改变默认行为。 */
export function installInputDebugGlobalEvents(): void {
  if (!isInputDebugEnabled() || installed || typeof document === 'undefined') return;
  installed = true;
  const types = [
    'pointerdown', 'pointerup', 'pointercancel', 'pointerleave',
    'touchstart', 'touchmove', 'touchend', 'touchcancel',
    'gesturestart', 'gesturechange', 'gestureend',
  ];
  for (const type of types) {
    document.addEventListener(type, (e) => logDomEvent(e, 'document-capture'), {
      capture: true,
      passive: true,
    });
  }
  const api = getInputDebugApi();
  api.mark('installed', {
    href: typeof window !== 'undefined' ? window.location.href : '',
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    timeOrigin: typeof performance !== 'undefined' ? performance.timeOrigin : 0,
  });
}

const TAP_DEBUG_KINDS = new Set([
  'installed',
  'container-touchstart',
  'container-pointerdown',
  'container-pointerup',
  'container-pointercancel',
  'container-pointerleave-ignored',
  '2d-container-touchstart',
  '2d-container-pointerdown',
  '2d-release',
  '2d-pointerleave-ignored?',
  'tap-decision',
  '2d-tap-decision',
]);

function tapLogRecords(): InputDebugRecord[] {
  return records.filter((r) => {
    if (TAP_DEBUG_KINDS.has(r.kind)) return true;
    if (r.kind.indexOf('audio-') === 0 || r.kind === 'editor-av-state') return true;
    if (r.kind !== 'dom') return false;
    const type = String(r.type ?? '');
    return (
      type.indexOf('pointer') === 0 ||
      type.indexOf('touch') === 0 ||
      type.indexOf('gesture') === 0
    );
  });
}

function printChunks(label: string, text: string, chunkSize: number): number {
  const size = Math.max(512, Math.min(8000, Math.floor(chunkSize)));
  const chunks = Math.max(1, Math.ceil(text.length / size));
  console.log(`[input-debug] ${label} START chunks=${chunks} chars=${text.length}`);
  for (let i = 0; i < chunks; i++) {
    console.log(`[input-debug][${i + 1}/${chunks}] ${text.slice(i * size, (i + 1) * size)}`);
  }
  console.log(`[input-debug] ${label} END`);
  return chunks;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function getInputDebugApi(): InputDebugApi {
  if (typeof window !== 'undefined' && window.__POLUXIS_INPUT_DEBUG__) {
    return window.__POLUXIS_INPUT_DEBUG__;
  }
  const api: InputDebugApi = {
    enabled: isInputDebugEnabled(),
    records,
    dump: () => JSON.stringify(records, null, 2),
    text: () => JSON.stringify(records),
    exportTapLog: () => JSON.stringify(tapLogRecords(), null, 2),
    print: (chunkSize = 3000) => printChunks('FULL', JSON.stringify(records), chunkSize),
    printTapLog: (chunkSize = 3000) => printChunks('TAP', JSON.stringify(tapLogRecords()), chunkSize),
    download: () => {
      try {
        const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `poluxis-input-debug-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return true;
      } catch {
        return false;
      }
    },
    copy: () => copyText(JSON.stringify(records)),
    clear: () => { records.length = 0; seq = 0; },
    mark: (kind: string, data: Record<string, unknown> = {}) => logInputDebug(kind, data),
  };
  if (typeof window !== 'undefined') window.__POLUXIS_INPUT_DEBUG__ = api;
  return api;
}
