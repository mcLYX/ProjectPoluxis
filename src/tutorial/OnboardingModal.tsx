import React from 'react';
import { Play, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';

interface OnboardingModalProps {
  onStartFullGuide: () => void;
  onSkip: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  onStartFullGuide,
  onSkip,
}) => {
  const { t } = useI18n();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{
        paddingTop: 'max(1rem, var(--safe-top))',
        paddingBottom: 'max(1rem, var(--safe-bottom))',
        paddingLeft: 'max(1rem, var(--safe-left))',
        paddingRight: 'max(1rem, var(--safe-right))',
      }}
    >
      <div aria-hidden className="absolute inset-0 bg-black/70 backdrop-blur-md" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-desc"
        className="glass-panel-strong relative w-full max-w-sm overflow-hidden rounded-2xl border border-white/14 text-white font-rajdhani"
      >
        <div className="flex items-center gap-3 border-b border-white/10 bg-white/[0.03] px-5 py-4">
          <div className="glass-sub grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white/70">
            <Sparkles size={17} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 id="onboarding-title" className="truncate text-base font-bold tracking-wide text-white/90">
              {t('tutorial.onboarding.title')}
            </h1>
            <p id="onboarding-desc" className="mt-0.5 text-[11px] leading-snug text-white/50">
              {t('tutorial.onboarding.subtitle')}
            </p>
          </div>
        </div>

        <div className="px-5 py-5">
          <p className="mb-4 text-center text-xs leading-relaxed text-white/60">
            {t('tutorial.onboarding.desc')}
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              autoFocus
              onClick={onStartFullGuide}
              className="glass-btn-primary glass-btn-primary-soft inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white/95 transition cursor-pointer"
            >
              <Play size={16} fill="currentColor" aria-hidden="true" />
              {t('tutorial.onboarding.start')}
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="glass-btn inline-flex w-full items-center justify-center rounded-xl border border-white/12 px-4 py-2 text-xs font-medium text-white/65 transition hover:border-white/20 hover:text-white/90 cursor-pointer"
            >
              {t('tutorial.onboarding.skip')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
