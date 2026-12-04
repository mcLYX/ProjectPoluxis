import { safeStorage } from './storage';

const ONBOARDING_STORAGE_KEY = 'poluxis_onboarding_v1';

export type OnboardingStatus = 'pending' | 'completed' | 'skipped';

/**
 * 新手引导状态流转：
 * idle -> welcome -> calibrating -> tutorial -> completed -> idle
 */
export type OnboardingStep =
  | 'idle'
  | 'welcome'
  | 'calibrating'
  | 'tutorial'
  | 'completed';

export function getOnboardingStatus(): OnboardingStatus {
  const raw = safeStorage.getItem(ONBOARDING_STORAGE_KEY);
  if (raw === 'completed' || raw === 'skipped') return raw;
  return 'pending';
}

export function isOnboardingDone(): boolean {
  const status = getOnboardingStatus();
  return status === 'completed' || status === 'skipped';
}

export function markOnboardingCompleted(): void {
  safeStorage.setItem(ONBOARDING_STORAGE_KEY, 'completed');
}

export function markOnboardingSkipped(): void {
  safeStorage.setItem(ONBOARDING_STORAGE_KEY, 'skipped');
}

export function resetOnboardingStatus(): void {
  safeStorage.removeItem(ONBOARDING_STORAGE_KEY);
}
