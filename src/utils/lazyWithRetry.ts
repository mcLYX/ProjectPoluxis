import { pushRuntimeLog } from './runtimeLog';

/**
 * Capacitor WebView 里偶发 `Failed to fetch dynamically imported module`
 * （资源确实在包内，多见于 SW / WebView 资源加载竞态）。这里做有限重试，
 * 让一次瞬时失败自愈，而不是直接把整页打到错误卡片。
 */
export function importWithRetry<T>(
  loader: () => Promise<T>,
  retries = 2,
  delayMs = 250,
): Promise<T> {
  return loader().catch((err: unknown) => {
    if (retries <= 0) {
      pushRuntimeLog('error', '动态模块加载最终失败', err);
      throw err;
    }
    const detail = err instanceof Error ? err.message : String(err);
    pushRuntimeLog('warn', '动态模块加载失败，准备重试', detail, `剩余${retries}次`);
    return new Promise<void>((resolve) => {
      window.setTimeout(resolve, delayMs);
    }).then(() => importWithRetry(loader, retries - 1, delayMs));
  });
}
