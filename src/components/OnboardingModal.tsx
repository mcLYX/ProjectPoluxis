import React from 'react';
import { Play, Sliders, Sparkles, X } from 'lucide-react';

interface OnboardingModalProps {
  onStartFullGuide: () => void;
  onStartCalibrationOnly: () => void;
  onSkip: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  onStartFullGuide,
  onStartCalibrationOnly,
  onSkip,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 bg-black/70 backdrop-blur-md" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-desc"
        className="glass-panel-strong relative w-full max-w-md overflow-hidden rounded-2xl border border-white/14 text-white font-rajdhani"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="glass-sub grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white/70">
              <Sparkles size={17} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 id="onboarding-title" className="truncate text-base font-bold tracking-wide text-white/90">
                欢迎来到 Poluxis
              </h1>
              <p id="onboarding-desc" className="mt-0.5 text-[11px] leading-snug text-white/45">
                逐步校准设备并熟悉三种音符操作，随时可以暂停退出
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="跳过新手引导"
            className="glass-btn grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/50 transition hover:text-white/90 cursor-pointer"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          <ol className="glass-sub space-y-3 rounded-xl px-4 py-3.5 text-xs text-white/70">
            <li className="flex gap-2.5">
              <span className="font-mono text-white/35">01</span>
              <span>逐项校准音频偏移、音符速度与判定手感</span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-white/35">02</span>
              <span>认识曲目、分数与进度 HUD</span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-white/35">03</span>
              <span>依次练习 Tap、Touch、Slide，再完成综合演练</span>
            </li>
          </ol>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              autoFocus
              onClick={onStartFullGuide}
              className="glass-btn-primary glass-btn-primary-soft inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white/95 transition cursor-pointer"
            >
              <Play size={16} fill="currentColor" aria-hidden="true" />
              开始新手引导（校准 + 教程）
            </button>
            <button
              type="button"
              onClick={onStartCalibrationOnly}
              className="glass-btn inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 px-4 py-2 text-xs font-medium text-white/65 transition hover:border-white/20 hover:text-white/90 cursor-pointer"
            >
              <Sliders size={14} aria-hidden="true" />
              仅校准延迟与流速
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="w-full py-1.5 text-[11px] text-white/40 transition hover:text-white/75 cursor-pointer"
            >
              跳过（之后可在设置中回看）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
