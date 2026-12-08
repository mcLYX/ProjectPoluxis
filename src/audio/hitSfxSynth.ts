export type HitSfxKind = 'tap' | 'touch' | 'slide' | 'ui';

type OfflineAudioContextCtor = typeof OfflineAudioContext;

const DURATIONS: Record<HitSfxKind, number> = {
  tap: 0.09,
  touch: 0.11,
  slide: 0.16,
  ui: 0.08,
};

function buildTap(ctx: OfflineAudioContext, out: GainNode, sampleRate: number): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const n = ctx.createBufferSource();
  o.type = 'triangle';
  o.frequency.setValueAtTime(980, 0);
  o.frequency.exponentialRampToValueAtTime(520, 0.045);
  g.gain.setValueAtTime(0.55, 0);
  g.gain.exponentialRampToValueAtTime(0.001, 0.07);
  const noise = ctx.createBuffer(1, Math.ceil(sampleRate * 0.02), sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  n.buffer = noise;
  const ng = ctx.createGain();
  ng.gain.value = 0.2;
  o.connect(g); n.connect(ng); g.connect(out); ng.connect(out);
  o.start(0); n.start(0); o.stop(0.07); n.stop(0.02);
}

function buildTouch(ctx: OfflineAudioContext, out: GainNode): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(820, 0);
  o.frequency.exponentialRampToValueAtTime(1100, 0.04);
  g.gain.setValueAtTime(0.45, 0);
  g.gain.exponentialRampToValueAtTime(0.001, 0.09);
  o.connect(g); g.connect(out);
  o.start(0); o.stop(0.09);
}

function buildSlide(ctx: OfflineAudioContext, out: GainNode): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sawtooth';
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2200, 0);
  filter.frequency.linearRampToValueAtTime(800, 0.12);
  o.frequency.setValueAtTime(480, 0);
  o.frequency.exponentialRampToValueAtTime(880, 0.12);
  g.gain.setValueAtTime(0.3, 0);
  g.gain.exponentialRampToValueAtTime(0.001, 0.14);
  o.connect(filter); filter.connect(g); g.connect(out);
  o.start(0); o.stop(0.14);
}

function buildUi(ctx: OfflineAudioContext, out: GainNode): void {
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g = ctx.createGain();
  o1.type = 'sine'; o1.frequency.value = 1240;
  o2.type = 'sine'; o2.frequency.value = 1860;
  g.gain.setValueAtTime(0.35, 0);
  g.gain.exponentialRampToValueAtTime(0.001, 0.06);
  o1.connect(g); o2.connect(g); g.connect(out);
  o1.start(0); o2.start(0); o1.stop(0.06); o2.stop(0.06);
}

/** 预渲染一种命中/UI 音效；Promise 回填由调用方 onReady 决定，便于复用现有缓冲缓存。 */
export function renderHitSfx(
  kind: HitSfxKind,
  sampleRate: number,
  OAC: OfflineAudioContextCtor,
  onReady: (buffer: AudioBuffer) => void,
): void {
  try {
    const off = new OAC(1, Math.ceil(sampleRate * DURATIONS[kind]), sampleRate);
    const out = off.createGain();
    out.connect(off.destination);
    if (kind === 'tap') buildTap(off, out, sampleRate);
    else if (kind === 'touch') buildTouch(off, out);
    else if (kind === 'slide') buildSlide(off, out);
    else buildUi(off, out);

    const buffer = off.startRendering();
    if (typeof (buffer as Promise<AudioBuffer>)?.then === 'function') {
      (buffer as Promise<AudioBuffer>)
        .then((resolved) => { if (resolved) onReady(resolved); })
        .catch(() => {});
      return;
    }
    if (buffer) onReady(buffer as unknown as AudioBuffer);
  } catch {
    // ignore pre-render errors; live oscillator fallback remains active
  }
}
