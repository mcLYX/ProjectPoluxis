import { safeStorage } from '../utils/storage';

const ONBOARDING_STORAGE_KEY = 'poluxis_onboarding_v1';

/** 只有“未完成”和“完成”两种状态；跳过同样记为完成。 */
export type OnboardingStatus = 'pending' | 'completed';

/**
 * 新手引导流程阶段：
 * idle -> welcome -> intro -> calibrating -> tutorial -> idle
 */
export type OnboardingStep =
  | 'idle'
  | 'welcome'
  | 'intro'
  | 'calibrating'
  | 'tutorial';

export function getOnboardingStatus(): OnboardingStatus {
  const raw = safeStorage.getItem(ONBOARDING_STORAGE_KEY);
  // 旧版本曾写入 'skipped'；它表示玩家已选择不再引导，迁移为 completed。
  return raw === 'completed' || raw === 'skipped' ? 'completed' : 'pending';
}

export function isOnboardingDone(): boolean {
  return getOnboardingStatus() === 'completed';
}

export function markOnboardingCompleted(): void {
  safeStorage.setItem(ONBOARDING_STORAGE_KEY, 'completed');
}

export function resetOnboardingStatus(): void {
  safeStorage.removeItem(ONBOARDING_STORAGE_KEY);
}
