import React from 'react';
import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';
import type { CalibrationStep } from './CalibrationFlow';

interface CalibrationFooterProps {
  step: CalibrationStep;
  variant: 'tutorial' | 'settings';
  canFinish: boolean;
  completeEnabled?: boolean;
  onNext: () => void;
  onFinish: () => void;
  onResetHits: () => void;
  onCancel: () => void;
  cancelLabel?: string;
}

export const CalibrationFooter: React.FC<CalibrationFooterProps> = ({
  step,
  variant,
  canFinish,
  completeEnabled = false,
  onNext,
  onFinish,
  onResetHits,
  onCancel,
  cancelLabel,
}) => {
  const { t } = useI18n();
  return (
    <div className={`flex items-center gap-2 ${variant === 'tutorial' ? 'mt-2' : 'mt-3'}`}>
      {variant === 'settings' && (
        <>
          <button
            type="button"
            onClick={onResetHits}
            className="glass-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-[11px] font-bold text-white/65 hover:text-white cursor-pointer"
          >
            <RotateCcw size={12} />
            {t('settings.wizard.reset')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="glass-btn rounded-lg px-2.5 py-2 text-[11px] font-bold text-white/55 hover:text-white cursor-pointer"
          >
            {cancelLabel ?? t('settings.wizard.cancel')}
          </button>
        </>
      )}
      {step === 'hit' ? (
        <button
          type="button"
          disabled={!canFinish}
          onClick={onFinish}
          className="glass-btn-primary glass-btn-primary-soft ml-auto inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white/95 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
        >
          {!(step === 'hit' && variant === 'tutorial' && !completeEnabled) && <Check size={13} />}
          {step === 'hit' && variant === 'tutorial'
            ? completeEnabled
              ? t('settings.wizard.finish')
              : t('tutorial.calibration.skipAction')
            : t('settings.wizard.finish')}
        </button>
      ) : (
        <button
          type="button"
          onClick={onNext}
          className="glass-btn-primary glass-btn-primary-soft ml-auto inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white/95 cursor-pointer"
        >
          {t('settings.wizard.next')}
          <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
};
