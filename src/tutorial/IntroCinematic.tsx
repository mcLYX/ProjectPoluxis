import React, { useEffect, useState } from 'react';
import { TUTORIAL_DEFINITION } from './tutorialDefinition';
import { TypewriterText } from './TypewriterText';
import { playCueChime } from './tutorialAudio';
import { useI18n } from '../i18n';

type IntroStage = 'welcome' | 'title' | 'subtitle' | 'leaving';

export interface IntroCinematicProps {
  onComplete: () => void;
  onPreloadCalibration?: () => void;
  ready?: boolean;
}

export const IntroCinematic: React.FC<IntroCinematicProps> = ({
  onComplete,
  onPreloadCalibration,
  ready = true,
}) => {
  const [stage, setStage] = useState<IntroStage>('welcome');
  const [subtitleDone, setSubtitleDone] = useState(false);
  const { t } = useI18n();
  const { intro } = TUTORIAL_DEFINITION;
  const timing = intro.timing;

  useEffect(() => {
    if (stage === 'subtitle') setSubtitleDone(false);
  }, [stage]);

  useEffect(() => {
    if (stage === 'subtitle' && subtitleDone && ready) setStage('leaving');
  }, [stage, subtitleDone, ready]);

  useEffect(() => {
    if (stage === 'title') {
      playCueChime();
      const timer = window.setTimeout(() => setStage('subtitle'), timing.titleHoldMs);
      return () => window.clearTimeout(timer);
    }
    if (stage === 'leaving') {
      const timer = window.setTimeout(onComplete, timing.fadeMs);
      return () => window.clearTimeout(timer);
    }
    return;
  }, [stage, onComplete, timing.titleHoldMs, timing.fadeMs]);

  return (
    <div
      className={`fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden bg-black px-6 text-center transition-opacity ${
        stage === 'leaving' ? 'opacity-0' : 'opacity-100'
      }`}
      style={{ transitionDuration: `${timing.fadeMs}ms` }}
    >
      <div
        aria-hidden="true"
        className={`tutorial-aurora absolute inset-0 transition-opacity duration-1000 ${
          stage === 'welcome' ? 'opacity-0' : stage === 'title' ? 'opacity-50' : 'opacity-90'
        }`}
      />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,transparent_0%,rgba(0,0,0,0.35)_52%,rgba(0,0,0,0.88)_100%)]" aria-hidden="true" />

      <div className="relative z-10 flex min-h-[12rem] w-full max-w-3xl flex-col items-center justify-center">
        <div className={`transition-all duration-500 ${stage === 'welcome' ? 'opacity-100' : 'opacity-0 -translate-y-4'}`}>
          {stage === 'welcome' && (
            <TypewriterText
              text={t(intro.eyebrow)}
              speed={timing.typeSpeed}
              holdMs={timing.welcomeHoldMs}
              onDone={() => setStage('title')}
              className="text-[clamp(1.8rem,4.2vw,3rem)] font-bold tracking-[0.08em] text-white/90"
            />
          )}
        </div>

        <div className={`absolute inset-0 flex flex-col items-center justify-center transition-all duration-500 ${stage === 'welcome' ? 'opacity-0 translate-y-4' : 'opacity-100'}`}>
          <div className={`tutorial-title-in ${stage === 'subtitle' || stage === 'leaving' ? 'tutorial-title-out' : ''}`}>
            <h1 className="tutorial-title-glow font-orbitron text-[clamp(2.8rem,7vw,5rem)] font-black leading-none tracking-[0.04em] text-white">
              {intro.title}
            </h1>
          </div>
        </div>

        <div className={`absolute inset-0 flex flex-col items-center justify-center transition-all duration-500 ${stage === 'subtitle' || stage === 'leaving' ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'}`}>
          {stage === 'subtitle' && (
            <TypewriterText
              key="calibration-lead"
              text={t(intro.subtitle)}
              speed={timing.typeSpeed}
              startDelayMs={250}
              holdMs={timing.subtitleHoldMs}
              onTyped={onPreloadCalibration}
              onDone={() => setSubtitleDone(true)}
              className="mx-auto block max-w-xl text-[clamp(1rem,2.2vw,1.25rem)] font-medium leading-relaxed text-white/75"
            />
          )}
          {stage === 'leaving' && (
            <p className="mx-auto max-w-xl text-[clamp(1rem,2.2vw,1.25rem)] font-medium leading-relaxed text-white/75">
              {t(intro.subtitle)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
