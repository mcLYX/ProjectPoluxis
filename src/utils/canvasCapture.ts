import { applySmallCanvasBlur } from './canvasBlur';

/**
 * 轻量画布截图注册表。
 *
 * GameCanvas / GameCanvas2D 在挂载时把采样函数注册进来；App / SongSelect 通过
 * `captureGameCanvas()` / `captureGameCanvasThumbnail()` 抓取当前画面，而无需
 * 静态 import 整个 3D 模块（避免把 three.js 拉入首屏包、也避免重复打包）。
 *
 * 菜单里渲染循环冻结，画布保留最后一帧；缩略图只需要在菜单会话内抓一次。
 */
type ThumbnailCapturer = ((width: number, height: number) => string | null) | null;
interface CaptureRegistry {
  capturer: (() => string | null) | null;
  thumbnailCapturer: ThumbnailCapturer;
  /** 游玩中缓存完整帧缩略图：菜单渲染循环冻结后仍能拿到带音符的画面。 */
  gameplayThumbnail: string | null;
}

const GLOBAL_KEY = '__poluxisCanvasCapture';
const fallbackRegistry: CaptureRegistry = { capturer: null, thumbnailCapturer: null, gameplayThumbnail: null };

function getRegistry(): CaptureRegistry {
  if (typeof window === 'undefined') return fallbackRegistry;
  const host = window as Window & { [GLOBAL_KEY]?: CaptureRegistry };
  if (!host[GLOBAL_KEY]) host[GLOBAL_KEY] = { capturer: null, thumbnailCapturer: null, gameplayThumbnail: null };
  return host[GLOBAL_KEY] as CaptureRegistry;
}

/** GameCanvas 挂载时注册，卸载时置 null。 */
export function setCanvasCapturer(fn: (() => string | null) | null): void {
  getRegistry().capturer = fn;
}

/** 渲染器挂载时注册低分辨率采样，卸载时置 null。 */
export function setCanvasThumbnailCapturer(fn: ThumbnailCapturer): void {
  getRegistry().thumbnailCapturer = fn;
}

/** 抓取当前游戏画面（PNG dataURL），无可用渲染上下文时返回 null。 */
export function captureGameCanvas(): string | null {
  const fn = getRegistry().capturer;
  return fn ? fn() : null;
}

/** 抓取当前游戏画面的低分辨率 dataURL，用于菜单背景的等效模糊替代。 */
export function captureGameCanvasThumbnail(width: number, height: number): string | null {
  const fn = getRegistry().thumbnailCapturer;
  return fn ? fn(width, height) : null;
}

/** 游玩中完整帧渲染后调用：缓存一张带音符的缩略图。 */
export function cacheGameplayThumbnail(source: HTMLCanvasElement, width = 96): void {
  const sw = source.width;
  const sh = source.height;
  if (!sw || !sh) return;
  const w = Math.max(48, Math.min(96, Math.round(width)));
  const h = Math.max(24, Math.round(w * (sh / sw)));
  const target = createThumbnailCanvas(w, h);
  if (!target) return;
  try {
    drawThumbnailSource(target.ctx, source, w, h, '#080b12');
    getRegistry().gameplayThumbnail = target.canvas.toDataURL('image/png');
  } catch {
    // 读取失败时保留上一张缓存，避免菜单变成空画布。
  }
}

export function getCachedGameplayThumbnail(): string | null {
  return getRegistry().gameplayThumbnail;
}

export function clearCachedGameplayThumbnail(): void {
  getRegistry().gameplayThumbnail = null;
}

/** 创建缩略图画布；返回 null 表示环境不支持 Canvas 2D。 */
export function createThumbnailCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

/** 把画布源以轻微过扫描画进小图，并在小图上烘焙等效模糊。 */
export function drawThumbnailSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  backdropColor?: string,
): void {
  if (backdropColor) {
    ctx.fillStyle = backdropColor;
    ctx.fillRect(0, 0, width, height);
  }
  const overscan = 1.12;
  const dw = width * overscan;
  const dh = height * overscan;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh);
  applySmallCanvasBlur(ctx, width, height, 2);
}
