import type React from 'react';
import type { ChartData } from '../../types/game';

export interface BgMediaSlotState {
  a: HTMLElement | null;
  b: HTMLElement | null;
  active: 'a' | 'b';
  key: string;
}

export interface BgMediaProp {
  image?: string | null;
  video?: string | null;
}

export function bgFitCss(fit?: string): string {
  return fit === 'contain' ? 'contain' : fit === 'stretch' ? 'fill' : 'cover';
}

export function applyAmbientBg(opts: {
  ambientBgEl: HTMLDivElement | null | undefined;
  bgMediaState: BgMediaSlotState;
  scheme: { gradientStart: string; gradientEnd: string };
  media?: { type: 'image' | 'video'; src: string; fit?: string; opacity?: number } | null;
  fadeSec?: number;
}): void {
  const { ambientBgEl: el, bgMediaState: st, scheme, media, fadeSec = 0 } = opts;
  if (!el) return;
  el.style.background = `radial-gradient(circle at 50% 50%, ${scheme.gradientEnd} 21.6%, ${scheme.gradientStart} 90%)`;
  if (media === undefined) return;

  const fade = Math.max(0, fadeSec);
  const hide = (m: HTMLElement | null) => {
    if (!m) return;
    m.style.opacity = '0';
    if (m instanceof HTMLVideoElement) m.pause();
  };
  if (!media) {
    if (fade <= 0) {
      st.a?.remove();
      st.b?.remove();
      st.a = st.b = null;
    } else {
      hide(st.a);
      hide(st.b);
    }
    st.key = '';
    st.active = 'a';
    return;
  }

  const key = `${media.type}|${media.src}`;
  if (st.key === key) {
    const cur = st.active === 'a' ? st.a : st.b;
    if (cur) {
      cur.style.objectFit = bgFitCss(media.fit);
      cur.style.opacity = String(media.opacity ?? 1);
    }
    return;
  }

  const inactiveName = st.active === 'a' ? 'b' : 'a';
  let slot = inactiveName === 'a' ? st.a : st.b;
  if (!slot) {
    slot =
      media.type === 'video'
        ? document.createElement('video')
        : document.createElement('img');
    slot.style.position = 'absolute';
    slot.style.inset = '0';
    slot.style.width = '100%';
    slot.style.height = '100%';
    el.appendChild(slot);
    st[inactiveName] = slot;
  }
  slot.style.transition = fade > 0 ? `opacity ${fade}s ease` : 'none';
  slot.style.objectFit = bgFitCss(media.fit);
  slot.style.opacity = '0';
  if (media.type === 'video') {
    const v = slot as HTMLVideoElement;
    if (v.getAttribute('src') !== media.src) {
      v.src = media.src;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.autoplay = true;
    }
    v.play().catch(() => {});
  } else {
    (slot as HTMLImageElement).src = media.src;
  }
  void slot.offsetWidth;
  slot.style.opacity = String(media.opacity ?? 1);
  hide(st.active === 'a' ? st.a : st.b);
  st.active = inactiveName;
  st.key = key;
}

export function resetAmbientBg(opts: {
  ambientBgEl: HTMLDivElement | null | undefined;
  bgMediaState: BgMediaSlotState;
  chart: ChartData | null | undefined;
  bgMediaProp: BgMediaProp | null | undefined;
}): void {
  const bg = opts.chart?.metadata.bgScheme;
  if (!bg) return;
  const m = opts.bgMediaProp;
  const media = m?.video
    ? { type: 'video' as const, src: m.video, fit: 'cover', opacity: 1 }
    : m?.image
      ? { type: 'image' as const, src: m.image, fit: 'cover', opacity: 1 }
      : null;
  applyAmbientBg({
    ambientBgEl: opts.ambientBgEl,
    bgMediaState: opts.bgMediaState,
    scheme: { gradientStart: bg.gradientStart, gradientEnd: bg.gradientEnd },
    media,
  });
}

export function applyBgEvent(opts: {
  ambientBgEl: HTMLDivElement | null | undefined;
  bgMediaState: BgMediaSlotState;
  chart: ChartData | null | undefined;
  currentBgRef: React.MutableRefObject<{ gradientStart: string; gradientEnd: string } | null>;
  evt: { gradientStart?: string; gradientEnd?: string; duration?: number };
}): void {
  const { ambientBgEl, bgMediaState, chart, currentBgRef, evt } = opts;
  const base = currentBgRef.current ??
    chart?.metadata.bgScheme ?? { gradientStart: '#050c1e', gradientEnd: '#1a0d2e' };
  const gs = evt.gradientStart || base.gradientStart;
  const ge = evt.gradientEnd || base.gradientEnd;
  currentBgRef.current = { gradientStart: gs, gradientEnd: ge };
  applyAmbientBg({
    ambientBgEl,
    bgMediaState,
    scheme: { gradientStart: gs, gradientEnd: ge },
    undefined,
    fadeSec: evt.duration ?? 0,
  } as Parameters<typeof applyAmbientBg>[0]);
}
