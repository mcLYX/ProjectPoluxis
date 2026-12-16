import React, { useEffect, useRef } from 'react';
import { drawNoteDemo, type DemoKind } from './noteDemoDraw';

interface TutorialNoteDemoProps {
  kind: DemoKind;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const TutorialNoteDemo: React.FC<TutorialNoteDemoProps> = ({ kind }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let start = performance.now();
    const reduced = prefersReducedMotion();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const frame = (now: number) => {
      drawNoteDemo(ctx, canvas.clientWidth, canvas.clientHeight, kind, reduced ? 1500 : now - start);
      if (reduced) return;
      raf = window.requestAnimationFrame(frame);
    };

    start = performance.now();
    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [kind]);

  return (
    <canvas
      ref={canvasRef}
      className="h-[clamp(150px,30vh,230px)] w-[clamp(240px,46vw,380px)]"
      aria-hidden="true"
    />
  );
};
