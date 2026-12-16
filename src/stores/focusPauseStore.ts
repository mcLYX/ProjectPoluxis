import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

const STORAGE_KEY = 'poluxis_focus_pause';

// 默认勾选（开启）：未存值或存 '1' 均为开启，仅显式 '0' 关闭。
// 这样首次进入时开关默认为 true，符合「默认勾选」要求。
let focusPauseEnabled = safeStorage.getItem(STORAGE_KEY) !== '0';
const listeners = new Set<() => void>();

export function isFocusPauseEnabled(): boolean {
  return focusPauseEnabled;
}

export function setFocusPauseEnabled(enabled: boolean): void {
  if (focusPauseEnabled === enabled) return;
  focusPauseEnabled = enabled;
  safeStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  listeners.forEach((cb) => cb());
}

const subscribeFocusPause = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useFocusPause(): boolean {
  return useSyncExternalStore(subscribeFocusPause, isFocusPauseEnabled);
}