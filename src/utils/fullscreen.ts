export interface FullscreenEligibilityInput {
  platformName: string;
  isCapacitorNative?: boolean;
  isStandalonePwa?: boolean;
  fullscreenEnabled?: boolean;
  hasRequestFullscreen?: boolean;
  userAgent: string;
  brands?: Array<{ brand: string; version: string }>;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
}

/**
 * 纯判定函数：判断当前环境是否适合启用「Chrome 无感全屏」。
 *
 * 仅针对浏览器标签页内的移动端/触屏 Chromium（Chrome / Android Edge / Samsung 等）：
 * - Toy / Capacitor 原生 / 已安装 PWA standalone 本身已无浏览器地址栏，不介入；
 * - 桌面鼠标 Chrome 不打扰，避免每次点击意外切全屏；
 * - iOS Safari 不支持标准 Element.requestFullscreen（或受限极大），不强求。
 */
export function detectChromeAutoFullscreenEligible(input: FullscreenEligibilityInput): boolean {
  if (!input.hasRequestFullscreen) return false;
  if (input.fullscreenEnabled === false) return false;
  if (input.platformName === 'toy') return false;
  if (input.isCapacitorNative || input.isStandalonePwa) return false;

  const ua = input.userAgent || '';
  const brands = Array.isArray(input.brands) ? input.brands : [];
  const hasChromiumBrand = brands.some(
    (b) => b && b.brand && /chrome|chromium|edge|opera/i.test(b.brand),
  );
  const isChromiumUa =
    /(?:Chrome|CriOS|EdgA|SamsungBrowser|OPR)\//i.test(ua) && !/Firefox|FxiOS/i.test(ua);
  if (!hasChromiumBrand && !isChromiumUa) return false;

  const isMobileUa = /Android|Mobile/i.test(ua);
  const isTouchTablet = (input.maxTouchPoints ?? 0) > 0 && Boolean(input.coarsePointer);
  return isMobileUa || isTouchTablet;
}

type FullscreenRootEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
};

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function requestFullscreenSafe(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement as FullscreenRootEl | null;
  if (!root || getFullscreenElement()) return;
  try {
    if (typeof root.requestFullscreen === 'function') {
      try {
        const res = root.requestFullscreen({ navigationUI: 'hide' });
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {});
        }
        return;
      } catch {
        const res = root.requestFullscreen();
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {});
        }
        return;
      }
    }
    if (typeof root.webkitRequestFullscreen === 'function') {
      const res = root.webkitRequestFullscreen();
      if (res && typeof (res as Promise<void>).catch === 'function') {
        (res as Promise<void>).catch(() => {});
      }
    }
  } catch {
    /* 无感全屏静默失败：浏览器策略拒绝或手势上下文已过期时不报错、不弹窗 */
  }
}

export function isAutoFullscreenSupported(platformName: string): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const doc = document as FullscreenDocument;
  const root = document.documentElement as FullscreenRootEl | null;
  const hasRequestFullscreen = Boolean(
    root && (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function'),
  );
  const fullscreenEnabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;

  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isCapacitorNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  let isStandalonePwa = false;
  try {
    isStandalonePwa = Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        window.matchMedia?.('(display-mode: fullscreen)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
  } catch {
    isStandalonePwa = false;
  }

  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const uaData = (nav as (Navigator & { userAgentData?: { brands?: Array<{ brand: string; version: string }> } }) | null)?.userAgentData;
  let coarsePointer = false;
  try {
    coarsePointer = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  } catch {
    coarsePointer = (nav?.maxTouchPoints ?? 0) > 0;
  }

  return detectChromeAutoFullscreenEligible({
    platformName,
    isCapacitorNative,
    isStandalonePwa,
    fullscreenEnabled,
    hasRequestFullscreen,
    userAgent: nav?.userAgent ?? '',
    brands: uaData?.brands,
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    coarsePointer,
  });
}

let _wasFullscreen = false;
let _userDismissed = false;

/**
 * 安装捕获阶段的无感全屏监听器。
 * - 用户在网页任意交互（pointerdown / click）时静默进入全屏；
 * - 若用户在前台主动退出全屏，则记录 `_userDismissed = true`，避免在菜单点击时反复打扰。
 */
export function installSeamlessFullscreen(platformName: string): () => void {
  if (!isAutoFullscreenSupported(platformName)) return () => {};

  _wasFullscreen = Boolean(getFullscreenElement());

  const onFsChange = () => {
    const active = Boolean(getFullscreenElement());
    if (active) {
      _wasFullscreen = true;
      _userDismissed = false;
    } else if (_wasFullscreen) {
      _wasFullscreen = false;
      if (document.visibilityState === 'visible') {
        _userDismissed = true;
      }
    }
  };

  const onUserGesture = () => {
    if (_userDismissed || getFullscreenElement()) return;
    requestFullscreenSafe();
  };

  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  document.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true });
  document.addEventListener('click', onUserGesture, { capture: true, passive: true });

  return () => {
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    document.removeEventListener('pointerdown', onUserGesture, { capture: true });
    document.removeEventListener('click', onUserGesture, { capture: true });
  };
}

/**
 * 在玩家明确点击「开始游戏 / 重试 / 继续游玩」的用户手势栈内调用：
 * 即使此前在选歌界面退过全屏，进入打歌时仍尝试无感恢复全屏。
 */
export function requestFullscreenOnGameplayStart(platformName: string): void {
  if (!isAutoFullscreenSupported(platformName)) return;
  /* 玩家主动退出后，本次页面会话内不再强行拉回；只有他再次主动进入
   * 全屏（onFsChange）才会恢复自动行为。 */
  if (_userDismissed || getFullscreenElement()) return;
  requestFullscreenSafe();
}
