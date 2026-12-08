import { captureGameCanvasThumbnail, clearCachedGameplayThumbnail } from './canvasCapture';

/** 每个菜单会话只采一次画布快照；进入游戏/编辑器时作废。 */
let cached: string | null = null;
let version = 0;

export function invalidateMenuBackdrop(): void {
  cached = null;
  version += 1;
  clearCachedGameplayThumbnail();
}

export function getMenuBackdropVersion(): number {
  return version;
}

export function getMenuBackdrop(): string | null {
  return cached;
}

/** 读取缓存；没有则从当前（已冻结的）游戏画布采一张低分辨率快照。 */
export function getOrCaptureMenuBackdrop(width: number, height: number): string | null {
  if (cached) return cached;
  cached = captureGameCanvasThumbnail(width, height);
  return cached;
}
