import React, { useLayoutEffect, useState } from 'react';
import type { TutorialHudTarget } from './types';

const ANCHORS: Record<TutorialHudTarget, string> = {
  song: '[data-tutorial-anchor="song"]',
  score: '[data-tutorial-anchor="score"]',
  progress: '[data-tutorial-anchor="progress"]',
};

export interface TutorialSpotlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TutorialSpotlightProps {
  target?: TutorialHudTarget;
  onRectChange?: (rect: TutorialSpotlightRect | null) => void;
}

export const TutorialSpotlight: React.FC<TutorialSpotlightProps> = ({ target, onRectChange }) => {
  const [rect, setRect] = useState<TutorialSpotlightRect | null>(null);

  useLayoutEffect(() => {
    if (!target) {
      setRect(null);
      onRectChange?.(null);
      return;
    }

    const measure = () => {
      const el = document.querySelector(ANCHORS[target]);
      if (!(el instanceof HTMLElement)) {
        setRect(null);
        onRectChange?.(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const next = { left: r.left, top: r.top, width: r.width, height: r.height };
      setRect(next);
      onRectChange?.(next);
    };

    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    const el = document.querySelector(ANCHORS[target]);
    if (el && observer) observer.observe(el);
    window.addEventListener('resize', measure);
    const timer = window.setInterval(measure, 800);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.clearInterval(timer);
    };
  }, [target, onRectChange]);

  if (!target || !rect) return null;

  const pad = 10;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-30">
      <div
        className="absolute rounded-2xl border border-cyan-200/70 transition-all duration-300"
        style={{
          left: rect.left - pad,
          top: rect.top - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
          boxShadow: '0 0 0 9999px rgba(0,0,0,0.62)',
        }}
      />
    </div>
  );
};
