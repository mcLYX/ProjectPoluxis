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

function isFullscreenDisabledByQuery(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  /* 部分浏览器会把根元素全屏误判成视频播放器并唤出原生控制条；
   * 这类环境可直接用 ?nofullscreen=1 关闭，两版共用同一开关。 */
  return /(?:^|[?&])nofullscreen=1(?:&|$)/i.test(window.location.search || '');
}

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
  if (isFullscreenDisabledByQuery()) return false;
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
let _programmaticExit = false;

/** 切换完整版/Lite 的手势不能再触发全屏（否则会和导航/退出竞争）。 */
function isVersionSwitchTarget(target: EventTarget | null): boolean {
  let el = target as HTMLElement | null;
  while (el) {
    if (el.nodeType === 1) {
      if (el.id === 'btn-switch-full') return true;
      if (typeof el.getAttribute === 'function' && el.getAttribute('data-no-seamless-fullscreen') === '1') {
        return true;
      }
    }
    el = el.parentNode as HTMLElement | null;
  }
  return false;
}

/**
 * 安装捕获阶段的无感全屏监听器。
 * - 菜单/任意用户交互首次静默进入全屏；用户主动退出后本次会话不再进入。
 * - 切换版本的手势被单独排除，由版本切换处理器主动退出全屏后再导航。
 */
export function installSeamlessFullscreen(platformName: string): () => void {
  if (!isAutoFullscreenSupported(platformName)) return () => {};

  _wasFullscreen = Boolean(getFullscreenElement());

  const onFsChange = () => {
    const active = Boolean(getFullscreenElement());
    if (active) {
      _wasFullscreen = true;
      _userDismissed = false;
      _programmaticExit = false;
    } else if (_wasFullscreen) {
      _wasFullscreen = false;
      if (_programmaticExit) {
        /* 切换版本属于程序主动退出，不算玩家拒绝全屏。 */
        _programmaticExit = false;
        return;
      }
      if (document.visibilityState === 'visible') {
        _userDismissed = true;
      }
    }
  };

  const onUserGesture = (e: Event) => {
    if (isVersionSwitchTarget(e.target)) return;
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

/** 返回菜单/切换版本时主动退出全屏，避免全屏态挡住页面导航。 */
export function exitSeamlessFullscreen(): void {
  if (typeof document === 'undefined' || !getFullscreenElement()) return;
  _programmaticExit = true;
  const doc = document as FullscreenDocument & {
    exitFullscreen?: () => Promise<void> | void;
    webkitExitFullscreen?: () => Promise<void> | void;
    mozCancelFullScreen?: () => Promise<void> | void;
    msExitFullscreen?: () => Promise<void> | void;
  };
  try {
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen || doc.mozCancelFullScreen || doc.msExitFullscreen;
    if (typeof exit !== 'function') {
      _programmaticExit = false;
      return;
    }
    const res = exit.call(doc);
    if (res && typeof (res as Promise<void>).catch === 'function') {
      (res as Promise<void>).catch(() => { _programmaticExit = false; });
    }
  } catch {
    _programmaticExit = false;
  }
  /* 浏览器不发 fullscreenchange 时也要清标记，避免影响下一次打歌。 */
  if (typeof window !== 'undefined') {
    window.setTimeout(() => { _programmaticExit = false; }, 1000);
  }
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
