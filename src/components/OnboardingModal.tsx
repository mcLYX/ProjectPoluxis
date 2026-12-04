import React from 'react';
import { CheckCircle2, Play, Sliders, Sparkles, X } from 'lucide-react';
import type { OnboardingStep } from '../utils/onboarding';
import { usePlayhead } from '../playheadStore';
import { getTutorialCueAtBeat } from '../utils/tutorialChart';

interface OnboardingModalProps {
  step: Extract<OnboardingStep, 'welcome' | 'completed'>;
  onStartFullGuide: () => void;
  onStartCalibrationOnly: () => void;
  onSkip: () => void;
  onReplayTutorial: () => void;
  onFinishToMenu: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  step,
  onStartFullGuide,
  onStartCalibrationOnly,
  onSkip,
  onReplayTutorial,
  onFinishToMenu,
}) => {
  if (step === 'welcome') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
        <div className="w-full max-w-md rounded-2xl border border-cyan-400/25 bg-[#09111b]/95 p-6 shadow-2xl shadow-cyan-950/50 text-white">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                <Sparkles size={18} />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-wide font-orbitron text-white">
                  欢迎来到 Poluxis
                </h2>
                <p className="text-xs text-white/55">
                  初次游玩建议花 1 分钟校准延迟与流速，并熟悉三种音符操作
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSkip}
              aria-label="跳过新手引导"
              className="p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          <div className="space-y-2.5 mb-5 text-xs text-white/75 bg-white/[0.03] border border-white/10 rounded-xl p-3.5">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center font-bold text-[11px]">
                1
              </span>
              <span>调整音画偏移、音符流速与点击手感</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold text-[11px]">
                2
              </span>
              <span>进入教程谱面，实战掌握 Tap / Touch / Slide</span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onStartFullGuide}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
            >
              <Play size={16} />
              <span>开始新手引导（校准 + 教程）</span>
            </button>
            <button
              type="button"
              onClick={onStartCalibrationOnly}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white/90 text-xs font-medium transition-colors cursor-pointer"
            >
              <Sliders size={14} />
              <span>仅校准延迟与流速</span>
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="w-full py-1.5 text-xs text-white/50 hover:text-white/80 transition-colors cursor-pointer"
            >
              跳过（之后可在设置中随时重开）
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-2xl border border-emerald-400/25 bg-[#09111b]/95 p-6 shadow-2xl shadow-emerald-950/40 text-white text-center">
        <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
          <CheckCircle2 size={24} />
        </div>
        <h2 className="text-lg font-bold font-orbitron mb-1.5">新手教程完成</h2>
        <p className="text-xs text-white/65 mb-5">
          你已完成延迟流速校准并了解了 Tap、Touch、Slide 的基本操作，现在可以开始自由选曲游玩了。
        </p>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onFinishToMenu}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
          >
            进入选曲
          </button>
          <button
            type="button"
            onClick={onReplayTutorial}
            className="w-full py-2 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-white/85 text-xs font-medium transition-colors cursor-pointer"
          >
            再练一次教程
          </button>
        </div>
      </div>
    </div>
  );
};

export const TutorialCueBanner: React.FC = () => {
  const { beat } = usePlayhead();
  const cue = getTutorialCueAtBeat(beat);
  if (!cue) return null;

  const accentCls =
    cue.accent === 'sky'
      ? 'border-sky-400/35 bg-sky-950/65 text-sky-200'
      : cue.accent === 'emerald'
        ? 'border-emerald-400/35 bg-emerald-950/65 text-emerald-200'
        : cue.accent === 'amber'
          ? 'border-amber-400/35 bg-amber-950/65 text-amber-200'
          : 'border-cyan-400/35 bg-cyan-950/65 text-cyan-200';

  return (
    <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 w-[min(92vw,460px)]">
      <div className={`rounded-xl border px-4 py-2.5 backdrop-blur-md shadow-lg text-center transition-colors duration-300 ${accentCls}`}>
        <div className="text-[10px] font-bold tracking-widest uppercase opacity-80 mb-0.5">
          {cue.badge}
        </div>
        <div className="text-sm font-bold text-white leading-snug">{cue.title}</div>
        <div className="text-xs text-white/80 mt-0.5">{cue.desc}</div>
      </div>
    </div>
  );
};
