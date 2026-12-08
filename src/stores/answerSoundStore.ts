import { useSyncExternalStore } from 'react';
import { safeStorage } from '../utils/storage';

const STORAGE_KEY = 'poluxis_use_answer_sound';

let answerSoundEnabled = safeStorage.getItem(STORAGE_KEY) === '1';
const listeners = new Set<() => void>();

export function isAnswerSoundEnabled(): boolean {
  return answerSoundEnabled;
}

export function setAnswerSoundEnabled(enabled: boolean): void {
  if (answerSoundEnabled === enabled) return;
  answerSoundEnabled = enabled;
  safeStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  listeners.forEach((cb) => cb());
}

const subscribeAnswerSound = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useAnswerSound(): boolean {
  return useSyncExternalStore(subscribeAnswerSound, isAnswerSoundEnabled);
}