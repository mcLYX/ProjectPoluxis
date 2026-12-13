import type { QualityMode } from '../types/game';
import { globalAudio } from '../audio/AudioManager';
import { isQualityLockedLite, type QualityState } from '../stores/qualityStore';
import { APP_VERSION } from './version';

export interface ParsedBrowserOs {
  os: string;
  browser: string;
}

export interface WebGLProbeInfo {
  api: 'WebGL2' | 'WebGL1' | 'None';
  renderer: string | null;
  vendor: string | null;
}

export interface EnvironmentInfo {
  appVersion: string;
  runtimeMode: 'Capacitor' | 'Toy' | 'PWA' | 'Web';
  language: string;
  os: string;
  browser: string;
  viewport: string;
  screen: string;
  dpr: number;
  maxTouchPoints: number;
  coarsePointer: boolean;
  rendererBackend: 'Canvas 2D (Lite)' | 'Three.js (WebGL2)';
  qualityMode: QualityMode;
  qualityLockedLite: boolean;
  renderScale: number;
  maxFps: number;
  webglApi: WebGLProbeInfo['api'];
  gpuRenderer: string | null;
  audioState: AudioContextState | 'uninitialized' | 'unsupported';
  audioSampleRate: number | null;
  audioBaseLatencyMs: number | null;
  audioOutputLatencyMs: number | null;
  cpuCores: number | null;
  deviceMemoryGb: number | null;
  hasLocalStorage: boolean;
  hasIndexedDB: boolean;
  hasServiceWorker: boolean;
  userAgent: string;
}

interface NavigatorUADataBrand {
  brand: string;
  version: string;
}

interface NavigatorUADataLike {
  platform?: string;
  mobile?: boolean;
  brands?: NavigatorUADataBrand[];
}

function majorVersion(ver: string | undefined): string {
  if (!ver) return '';
  const m = /^(\d+(?:\.\d+)?)/.exec(ver.trim());
  return m ? m[1] : ver.trim();
}

/** 从 User-Agent（与可选的 userAgentData / platform / maxTouchPoints）解析 OS 与浏览器。 */
export function parseBrowserAndOs(
  userAgent: string,
  opts?: {
    uaData?: NavigatorUADataLike | null;
    platform?: string;
    maxTouchPoints?: number;
  },
): ParsedBrowserOs {
  const ua = userAgent || '';
  const uaData = opts?.uaData ?? null;
  const platform = opts?.platform ?? '';
  const maxTouchPoints = opts?.maxTouchPoints ?? 0;

  // --- OS ---
  let os = 'Unknown';
  const openHarmony = /OpenHarmony\s+([\d.]+)/i.exec(ua);
  const harmony = /HarmonyOS\s*([\d.]+)?/i.exec(ua);
  const android = /Android\s+([\d.]+)/i.exec(ua);
  const ios = /(?:iPhone|iPad|iPod)[^;]*OS\s+([\d_]+)/i.exec(ua);
  const win = /Windows NT\s+([\d.]+)/i.exec(ua);
  const mac = /Mac OS X\s+([\d_]+)/i.exec(ua);
  const cros = /CrOS\s+\S+\s+([\d.]+)/i.exec(ua);

  if (openHarmony) {
    os = `OpenHarmony ${openHarmony[1]}`;
  } else if (harmony) {
    os = harmony[1] ? `HarmonyOS ${harmony[1]}` : 'HarmonyOS';
  } else if (android) {
    os = `Android ${android[1]}`;
  } else if (ios) {
    const isIpad = /iPad/i.test(ua);
    os = `${isIpad ? 'iPadOS' : 'iOS'} ${ios[1].replace(/_/g, '.')}`;
  } else if (platform === 'MacIntel' && maxTouchPoints > 1) {
    os = 'iPadOS';
  } else if (cros) {
    os = `ChromeOS ${majorVersion(cros[1])}`;
  } else if (win) {
    const map: Record<string, string> = {
      '10.0': 'Windows 10/11',
      '6.3': 'Windows 8.1',
      '6.2': 'Windows 8',
      '6.1': 'Windows 7',
    };
    os = map[win[1]] ?? `Windows NT ${win[1]}`;
  } else if (mac) {
    os = `macOS ${mac[1].replace(/_/g, '.')}`;
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  } else if (uaData?.platform) {
    os = uaData.platform;
  } else if (platform) {
    os = platform;
  }

  // --- Browser ---
  let browser = 'Unknown';
  const brands = Array.isArray(uaData?.brands) ? uaData.brands : [];
  // 优先识别具名浏览器（Edge / Opera / Brave / Chrome 等），避开 "Not(A:Brand" 和泛指的 "Chromium"。
  const preferredBrand = brands.find(
    (b) =>
      b &&
      b.brand &&
      !/not.?a.?brand/i.test(b.brand) &&
      !/^chromium$/i.test(b.brand),
  );
  const fallbackBrand = brands.find(
    (b) => b && b.brand && !/not.?a.?brand/i.test(b.brand),
  );

  // UA 精确顺序：先于 Chrome/Safari 匹配衍生内核
  const arkWeb = /ArkWeb\/([\d.]+)/i.exec(ua);
  const edg = /(?:EdgA|EdgiOS|Edg)\/([\d.]+)/i.exec(ua);
  const opr = /(?:OPR|OPT)\/([\d.]+)/i.exec(ua);
  const ff = /(?:Firefox|FxiOS)\/([\d.]+)/i.exec(ua);
  const samsung = /SamsungBrowser\/([\d.]+)/i.exec(ua);
  const chrome = /(?:Chrome|CriOS)\/([\d.]+)/i.exec(ua);
  const safari = /Version\/([\d.]+).*Safari/i.exec(ua);
  const webview = /;\s*wv\)/i.test(ua);

  if (arkWeb) {
    browser = `ArkWeb ${majorVersion(arkWeb[1])}`;
  } else if (edg) {
    browser = `Edge ${majorVersion(edg[1])}`;
  } else if (opr) {
    browser = `Opera ${majorVersion(opr[1])}`;
  } else if (samsung) {
    browser = `Samsung Internet ${majorVersion(samsung[1])}`;
  } else if (ff) {
    browser = `Firefox ${majorVersion(ff[1])}`;
  } else if (preferredBrand) {
    const cleanName = preferredBrand.brand.replace(/^Google\s+/i, '').replace(/^Microsoft\s+/i, '');
    browser = `${cleanName} ${majorVersion(preferredBrand.version)}`.trim();
  } else if (chrome) {
    browser = `${webview ? 'Android WebView' : 'Chrome'} ${majorVersion(chrome[1])}`;
  } else if (safari) {
    browser = `Safari ${majorVersion(safari[1])}`;
  } else if (fallbackBrand) {
    browser = `${fallbackBrand.brand} ${majorVersion(fallbackBrand.version)}`.trim();
  }

  return { os, browser };
}

let cachedWebGLProbe: WebGLProbeInfo | null = null;

/** 探测 WebGL 版本与 GPU 渲染器字符串（缓存一次并立即释放临时上下文）。 */
export function probeWebGLInfo(): WebGLProbeInfo {
  if (cachedWebGLProbe) return cachedWebGLProbe;
  if (typeof document === 'undefined') {
    return { api: 'None', renderer: null, vendor: null };
  }
  const canvas = document.createElement('canvas');
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  let api: WebGLProbeInfo['api'] = 'None';
  try {
    gl = canvas.getContext('webgl2', {
      failIfMajorPerformanceCaveat: false,
    }) as WebGL2RenderingContext | null;
    if (gl) {
      api = 'WebGL2';
    } else {
      gl = (canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
      if (gl) api = 'WebGL1';
    }

    let renderer: string | null = null;
    let vendor: string | null = null;
    if (gl) {
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const r = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
          const v = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
          if (typeof r === 'string' && r.trim()) renderer = r.trim();
          if (typeof v === 'string' && v.trim()) vendor = v.trim();
        }
        if (!renderer) {
          const r = gl.getParameter(gl.RENDERER);
          if (typeof r === 'string' && r.trim()) renderer = r.trim();
        }
      } catch {
        /* 隐私模式或驱动限制读取 renderer 信息 */
      }
      try {
        const lose = gl.getExtension('WEBGL_lose_context');
        lose?.loseContext();
      } catch {
        /* ignore */
      }
    }
    canvas.width = 0;
    canvas.height = 0;
    cachedWebGLProbe = { api, renderer, vendor };
    return cachedWebGLProbe;
  } catch {
    cachedWebGLProbe = { api: 'None', renderer: null, vendor: null };
    return cachedWebGLProbe;
  }
}

function detectRuntimeMode(platformName: string): EnvironmentInfo['runtimeMode'] {
  if (typeof window !== 'undefined') {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return 'Capacitor';
    }
  }
  if (platformName === 'toy') return 'Toy';
  if (typeof window !== 'undefined') {
    try {
      const standaloneMedia =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches;
      const iosStandalone =
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (standaloneMedia || iosStandalone) return 'PWA';
    } catch {
      /* ignore */
    }
  }
  return 'Web';
}

function hasUsableLocalStorage(): boolean {
  try {
    const key = '__poluxis_probe__';
    window.localStorage.setItem(key, '1');
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** 采集当前玩家设备、浏览器与运行状态快照。 */
export function collectEnvironmentInfo(params: {
  quality: QualityState;
  platformName: string;
  lang: string;
}): EnvironmentInfo {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const win = typeof window !== 'undefined' ? window : null;
  const scr = typeof screen !== 'undefined' ? screen : null;

  const ua = nav?.userAgent ?? '';
  const uaData = (nav as (Navigator & { userAgentData?: NavigatorUADataLike }) | null)?.userAgentData ?? null;
  const maxTouchPoints = typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;
  const { os, browser } = parseBrowserAndOs(ua, {
    uaData,
    platform: nav?.platform ?? '',
    maxTouchPoints,
  });

  const vw = win?.innerWidth ?? 0;
  const vh = win?.innerHeight ?? 0;
  const sw = scr?.width ?? 0;
  const sh = scr?.height ?? 0;
  const rawDpr = win?.devicePixelRatio ?? 1;
  const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? Math.round(rawDpr * 100) / 100 : 1;

  let coarsePointer = false;
  try {
    coarsePointer = Boolean(win?.matchMedia?.('(pointer: coarse)').matches);
  } catch {
    coarsePointer = maxTouchPoints > 0;
  }

  const lockedLite = isQualityLockedLite();
  const isLiteRenderer = lockedLite || params.quality.qualityMode === 'lite';
  const webgl = probeWebGLInfo();
  const audio = globalAudio.getDiagnostics();

  const rawCores = nav?.hardwareConcurrency;
  const cpuCores = typeof rawCores === 'number' && rawCores > 0 ? rawCores : null;
  const rawMem = (nav as (Navigator & { deviceMemory?: number }) | null)?.deviceMemory;
  const deviceMemoryGb = typeof rawMem === 'number' && rawMem > 0 ? rawMem : null;

  return {
    appVersion: APP_VERSION,
    runtimeMode: detectRuntimeMode(params.platformName),
    language: params.lang,
    os,
    browser,
    viewport: `${vw} × ${vh}`,
    screen: `${sw} × ${sh}`,
    dpr,
    maxTouchPoints,
    coarsePointer,
    rendererBackend: isLiteRenderer ? 'Canvas 2D (Lite)' : 'Three.js (WebGL2)',
    qualityMode: params.quality.qualityMode,
    qualityLockedLite: lockedLite,
    renderScale: params.quality.customRenderScale,
    maxFps: params.quality.maxFps,
    webglApi: webgl.api,
    gpuRenderer: webgl.renderer,
    audioState: audio.contextState,
    audioSampleRate: audio.sampleRate,
    audioBaseLatencyMs: audio.baseLatencyMs,
    audioOutputLatencyMs: audio.outputLatencyMs,
    cpuCores,
    deviceMemoryGb,
    hasLocalStorage: hasUsableLocalStorage(),
    hasIndexedDB: typeof indexedDB !== 'undefined',
    hasServiceWorker: Boolean(nav && 'serviceWorker' in nav),
    userAgent: ua,
  };
}

/** 生成紧凑的纯文本环境诊断信息，便于复制反馈问题。 */
export function formatEnvironmentReport(info: EnvironmentInfo): string {
  const audioParts: string[] = [info.audioState];
  if (info.audioSampleRate) audioParts.push(`${info.audioSampleRate}Hz`);
  if (info.audioBaseLatencyMs !== null) audioParts.push(`base ${info.audioBaseLatencyMs}ms`);
  if (info.audioOutputLatencyMs !== null) audioParts.push(`out ${info.audioOutputLatencyMs}ms`);

  const hwParts: string[] = [];
  if (info.cpuCores !== null) hwParts.push(`${info.cpuCores} cores`);
  if (info.deviceMemoryGb !== null) hwParts.push(`~${info.deviceMemoryGb}GB RAM`);

  const storageParts: string[] = [];
  if (info.hasLocalStorage) storageParts.push('localStorage');
  if (info.hasIndexedDB) storageParts.push('IndexedDB');
  if (info.hasServiceWorker) storageParts.push('SW');

  const lines = [
    `Project:Poluxis v${info.appVersion} (${info.runtimeMode}, lang=${info.language})`,
    `OS / Browser: ${info.os} / ${info.browser}`,
    `Display: viewport ${info.viewport}, screen ${info.screen}, DPR ${info.dpr}x, touch=${info.maxTouchPoints}${info.coarsePointer ? ' (coarse)' : ''}`,
    `Renderer: ${info.rendererBackend} | quality=${info.qualityMode}${info.qualityLockedLite ? ' (locked)' : ''} | scale=${Math.round(info.renderScale * 100)}% | maxFps=${info.maxFps === 0 ? '∞' : info.maxFps}`,
    `Graphics: ${info.webglApi}${info.gpuRenderer ? ` | ${info.gpuRenderer}` : ''}`,
    `Audio: ${audioParts.join(', ')}`,
    `Hardware: ${hwParts.length > 0 ? hwParts.join(', ') : 'N/A'} | Storage: ${storageParts.length > 0 ? storageParts.join(', ') : 'None'}`,
    `UA: ${info.userAgent || 'N/A'}`,
  ];
  return lines.join('\n');
}

/** 写入系统剪贴板，优先 Clipboard API，回退 execCommand('copy')。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 权限拒绝或非安全上下文，尝试回退 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
