import React, { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw, SkipForward } from 'lucide-react';
import type { TutorialSection } from './types';
import {
  TutorialSpotlight,
  type TutorialSpotlightRect,
} from './TutorialSpotlight';
import { TutorialNoteDemo } from './TutorialNoteDemo';
import { TypewriterText } from './TypewriterText';
import { useI18n } from '../i18n';

interface GameplayCoachProps {
  section: TutorialSection | null;
  hitCount: number;
  score: number;
  pausedForRetry: boolean;
  onRetry: () => void;
  onContinue: () => void;
}

export const GameplayCoach: React.FC<GameplayCoachProps> = ({
  section,
  hitCount,
  score,
  pausedForRetry,
  onRetry,
  onContinue,
}) => {
  const [titleDone, setTitleDone] = useState(false);
  const [descDone, setDescDone] = useState(false);
  const [spotlightRect, setSpotlightRect] = useState<TutorialSpotlightRect | null>(null);
  const { t } = useI18n();
  const [demoVisible, setDemoVisible] = useState(false);
  const [demoMounted, setDemoMounted] = useState(false);

  const sectionId = section?.id ?? null;
  useEffect(() => {
    setTitleDone(false);
    setDescDone(false);
    setDemoVisible(!!section?.demo);
    setDemoMounted(!!section?.demo);
  }, [sectionId, section?.demo]);

  useEffect(() => {
    if (!section?.demo || !titleDone || !descDone) return;
    let unmountTimer = 0;
    const holdTimer = window.setTimeout(() => {
      setDemoVisible(false);
      unmountTimer = window.setTimeout(() => setDemoMounted(false), 520);
    }, section.textHoldMs ?? 900);
    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(unmountTimer);
    };
  }, [section?.demo, section?.textHoldMs, titleDone, descDone]);

  if (!section) return null;

  const task = section.task;
  const target = task?.kind === 'hit' ? task.target : task?.kind === 'score' ? task.target : null;
  const progress = task?.kind === 'score' ? score : hitCount;
  const ratio = target ? Math.min(1, progress / target) : 0;
  const isHudTour = section.cue.spotlight !== undefined;
  const showDemo = !!section.demo && demoMounted;

  const narrative = (
    <div className={isHudTour ? 'text-center' : 'text-left'}>
      <TypewriterText
        key={`${section.id}-title`}
        text={t(section.cue.title)}
        speed={38}
        onDone={() => setTitleDone(true)}
        className="block text-[clamp(1rem,1.8vw,1.25rem)] font-bold leading-snug text-white/95 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
      />
      {titleDone && (
        <TypewriterText
          key={`${section.id}-desc`}
          text={t(section.cue.desc)}
          speed={48}
          startDelayMs={160}
          onDone={() => setDescDone(true)}
          className="mt-1 block text-[clamp(0.8rem,1.4vw,0.95rem)] leading-relaxed text-white/70 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
        />
      )}
    </div>
  );

  const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const halfText = Math.min(224, Math.max(120, viewportWidth / 2 - 16));
  const spotCenter = spotlightRect ? spotlightRect.left + spotlightRect.width / 2 : viewportWidth / 2;
  const spotLeft = Math.max(halfText + 8, Math.min(spotCenter, viewportWidth - halfText - 8));
  const spotAbove = section.cue.spotlight === 'progress';
  const spotlightStyle: React.CSSProperties | undefined = isHudTour && spotlightRect
    ? {
      left: spotLeft,
      top: spotAbove ? spotlightRect.top - 14 : spotlightRect.top + spotlightRect.height + 14,
      transform: spotAbove ? 'translate(-50%, -100%)' : 'translateX(-50%)',
      width: 'min(28rem, calc(100vw - 2rem))',
      transition: 'left 300ms ease, top 300ms ease, transform 300ms ease',
    }
    : undefined;

  return (
    <>
      <TutorialSpotlight target={section.cue.spotlight} onRectChange={setSpotlightRect} />

      {showDemo && section.demo && (
        <div
          className={`pointer-events-none fixed inset-0 z-40 flex items-center justify-center px-4 transition-opacity duration-500 ${
            demoVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <TutorialNoteDemo key={section.id} kind={section.demo} />
        </div>
      )}

      {(!isHudTour || spotlightRect) && (
        <div
          className={
            isHudTour && spotlightRect
              ? 'pointer-events-none fixed z-40'
              : 'pointer-events-none fixed inset-x-0 bottom-[max(4.5rem,var(--safe-bottom))] z-40 flex justify-center px-4'
          }
          style={spotlightStyle}
        >
          <div className="max-w-xl">{narrative}</div>
        </div>
      )}

      {target !== null && (
        <div
          className="pointer-events-none fixed top-1/2 z-40 w-[clamp(88px,17vw,150px)] -translate-y-1/2 text-right [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]"
          style={{ right: 'calc(0.5rem + var(--safe-right))' }}
        >
          <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-cyan-200/80">
            {task?.kind === 'hit' ? task.noteType.toUpperCase() : t('tutorial.task.clear')}
          </div>
          <div className="mt-0.5 text-[10px] leading-snug text-white/75">
            {task?.kind === 'hit'
              ? t('tutorial.task.hit', { n: task.target })
              : t('tutorial.task.score', { rank: task?.kind === 'score' ? task.minRank : 'C' })}
          </div>
          <div className="mt-1 font-mono text-sm font-bold text-white/95">
            {task?.kind === 'score'
              ? `${Math.round(progress).toLocaleString()}`
              : `${progress} / ${target}`}
          </div>
          {task?.kind === 'score' && (
            <div className="mt-0.5 font-mono text-[9px] text-white/45">/ {target.toLocaleString()}</div>
          )}
          <div className="mt-1 ml-auto h-0.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-200 to-emerald-300 transition-[width] duration-300"
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
        </div>
      )}

      {pausedForRetry && (
        <div className="pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div aria-hidden="true" className="absolute inset-0 bg-black/70 backdrop-blur-md" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tutorial-retry-title"
            className="glass-panel-strong relative w-full max-w-sm rounded-2xl border border-white/14 p-5 text-center text-white font-rajdhani"
          >
            <h2 id="tutorial-retry-title" className="text-base font-bold font-orbitron tracking-wide">
              {t('tutorial.retry.title')}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-white/55">
              {t('tutorial.retry.desc')}
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                autoFocus
                onClick={onRetry}
                className="glass-btn-primary glass-btn-primary-soft inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white/95 cursor-pointer"
              >
                <RotateCcw size={15} />
                {t('tutorial.retry.action')}
              </button>
              <button
                type="button"
                onClick={onContinue}
                className="glass-btn inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white/65 hover:text-white cursor-pointer"
              >
                <SkipForward size={14} />
                {t('tutorial.retry.continue')}
              </button>
            </div>
          </div>
        </div>
      )}

      {!section.task && !isHudTour && (
        <div
          className="pointer-events-none fixed z-40 text-cyan-200/70"
          style={{
            bottom: 'calc(1rem + var(--safe-bottom))',
            left: 'calc(1rem + var(--safe-left))',
          }}
        >
          <CheckCircle2 size={18} />
        </div>
      )}
    </>
  );
};
