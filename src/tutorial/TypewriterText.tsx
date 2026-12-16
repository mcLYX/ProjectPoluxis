import React, { useEffect, useRef, useState } from 'react';
import { playTypeTick } from './tutorialAudio';

export interface TypewriterTextProps {
  text: string;
  speed?: number;
  /** Delay before the first character appears. */
  startDelayMs?: number;
  /** Extra reading time after the final character before onDone fires. */
  holdMs?: number;
  className?: string;
  sound?: boolean;
  /** Called when the last character appears, before the reading hold. */
  onTyped?: () => void;
  onDone?: () => void;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const TypewriterText: React.FC<TypewriterTextProps> = ({
  text,
  speed = 55,
  startDelayMs = 0,
  holdMs = 0,
  className = '',
  sound = true,
  onTyped,
  onDone,
}) => {
  const [visible, setVisible] = useState(() => (prefersReducedMotion() ? text.length : 0));
  const doneRef = useRef(false);
  const typedRef = useRef(false);
  const onTypedRef = useRef(onTyped);
  const onDoneRef = useRef(onDone);
  onTypedRef.current = onTyped;
  onDoneRef.current = onDone;

  useEffect(() => {
    doneRef.current = false;
    typedRef.current = false;
    setVisible(prefersReducedMotion() ? text.length : 0);

    if (prefersReducedMotion()) {
      typedRef.current = true;
      onTypedRef.current?.();
      doneRef.current = true;
      onDoneRef.current?.();
      return;
    }

    let index = 0;
    let typeTimer = 0;
    let startTimer = 0;
    let holdTimer = 0;

    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDoneRef.current?.();
    };

    const startTyping = () => {
      typeTimer = window.setInterval(() => {
        index = Math.min(text.length, index + 1);
        setVisible(index);
        if (sound && index < text.length) playTypeTick();
        if (index >= text.length) {
          window.clearInterval(typeTimer);
          if (!typedRef.current) {
            typedRef.current = true;
            onTypedRef.current?.();
          }
          if (holdMs > 0) {
            holdTimer = window.setTimeout(finish, holdMs);
          } else {
            finish();
          }
        }
      }, speed);
    };

    if (startDelayMs > 0) {
      startTimer = window.setTimeout(startTyping, startDelayMs);
    } else {
      startTyping();
    }

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(holdTimer);
      window.clearInterval(typeTimer);
    };
  }, [text, speed, sound, startDelayMs, holdMs]);

  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{text.slice(0, visible)}</span>
      {visible < text.length && (
        <span aria-hidden="true" className="tutorial-type-cursor ml-[0.12em]">_</span>
      )}
    </span>
  );
};
