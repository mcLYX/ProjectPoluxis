import React, { useEffect, useRef, useState } from 'react';
import { TypewriterText } from './TypewriterText';
import { useI18n } from '../i18n';

interface TutorialHandoffProps {
  ready: boolean;
  onPrepare: () => void;
  onComplete: () => void;
}

type HandoffPhase = 'fade-in' | 'typing' | 'leaving';

/** Black-screen handoff used while the tutorial chart is being loaded. */
export const TutorialHandoff: React.FC<TutorialHandoffProps> = ({
  ready,
  onPrepare,
  onComplete,
}) => {
  const { t } = useI18n();
  const [phase, setPhase] = useState<HandoffPhase>('fade-in');
  const [opaque, setOpaque] = useState(false);
  const [blackoutReady, setBlackoutReady] = useState(false);
  const [textDone, setTextDone] = useState(false);
  const preparedRef = useRef(false);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setOpaque(true));
    const typeTimer = window.setTimeout(() => setPhase('typing'), 700);
    const blackoutTimer = window.setTimeout(() => setBlackoutReady(true), 820);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(typeTimer);
      window.clearTimeout(blackoutTimer);
    };
  }, []);

  useEffect(() => {
    if (!blackoutReady || !textDone || preparedRef.current) return;
    preparedRef.current = true;
    onPrepare();
  }, [blackoutReady, textDone, onPrepare]);

  useEffect(() => {
    if (phase !== 'typing' || !textDone || !ready) return;
    setPhase('leaving');
  }, [phase, textDone, ready]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    const timer = window.setTimeout(onComplete, 720);
    return () => window.clearTimeout(timer);
  }, [phase, onComplete]);

  return (
    <div
      aria-live="polite"
      className={`fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-black px-6 text-center transition-opacity duration-700 ${
        opaque && phase !== 'leaving' ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(34,211,238,0.10)_0%,rgba(5,7,11,0)_44%,rgba(0,0,0,0.96)_100%)]"
      />
      {phase !== 'fade-in' && (
        <TypewriterText
          text={t('tutorial.handoff.text')}
          speed={72}
          holdMs={1000}
          onDone={() => setTextDone(true)}
          className="relative z-10 block text-[clamp(1.2rem,2.8vw,1.8rem)] font-bold tracking-[0.08em] text-white/95 [text-shadow:0_0_24px_rgba(103,232,249,0.35)]"
        />
      )}
    </div>
  );
};
