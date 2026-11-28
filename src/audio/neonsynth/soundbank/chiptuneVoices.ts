import type { AudioBusTargets, VoiceId, VoiceTriggerParams } from './types';

interface ChipDrumSamples {
  sampleRate: number;
  kick: AudioBuffer;
  snare: AudioBuffer;
  hatClosed: AudioBuffer;
  hatOpen: AudioBuffer;
  clang: AudioBuffer;
  riser: AudioBuffer;
}

/* Plain object instead of Map: the Lite build must load in IE9 / early WebKit,
 * neither of which has ES6 Map, even when Web Audio later falls back to HTML5. */
const chipDrumCache: { [sampleRate: string]: ChipDrumSamples } = {};

function safeVel(v: number): number {
  return Number.isFinite(v) ? Math.max(0.01, Math.min(1.5, v)) : 0.85;
}

function safeFreq(f: number): number {
  return Number.isFinite(f) ? Math.max(24, Math.min(16000, f)) : 220;
}

function safeTime(t: number): number {
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}

function safeDur(d: number, min = 0.04, max = 6.0): number {
  return Number.isFinite(d) ? Math.max(min, Math.min(max, d)) : 0.2;
}

function disconnectOnEnded(src: AudioScheduledSourceNode, gain: GainNode): void {
  src.onended = () => {
    try {
      src.disconnect();
    } catch {
      /* ignore */
    }
    try {
      gain.disconnect();
    } catch {
      /* ignore */
    }
  };
}

/**
 * Pure-JS native-sample-rate 8-bit drum & noise buffer generator (<1ms once per sampleRate).
 * Preserves full 44.1/48kHz crisp highs while keeping each drum hit to 1 BufferSource + 1 Gain.
 */
function getChipDrumSamples(ctx: AudioContext): ChipDrumSamples {
  const sr = ctx.sampleRate || 44100;
  const cacheKey = String(sr);
  const cached = chipDrumCache[cacheKey];
  if (cached) return cached;

  const makeMono = (sec: number, fill: (data: Float32Array, rate: number) => void): AudioBuffer => {
    const len = Math.max(1, Math.ceil(sec * sr));
    const buf = ctx.createBuffer(1, len, sr);
    fill(buf.getChannelData(0), sr);
    return buf;
  };

  // NES-style triangle/sine pitch-drop kick
  const kick = makeMono(0.22, (data, rate) => {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const freq = 155 * Math.pow(36 / 155, Math.min(1, t / 0.085));
      phase += (2 * Math.PI * freq) / rate;
      const tri = 2 * Math.abs(2 * ((phase / (2 * Math.PI)) % 1) - 1) - 1;
      const env = t < 0.002 ? t / 0.002 : Math.exp(-(t - 0.002) * 18);
      data[i] = (tri * 0.72 + Math.sin(phase) * 0.35) * env * 0.92;
    }
  });

  // 8-bit stepped LFSR noise snare
  const snare = makeMono(0.16, (data, rate) => {
    let lfsr = 0x7fff;
    let hold = 0;
    let bodyPhase = 0;
    const stepSamples = Math.max(1, Math.floor(rate / 14000));
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      if (i % stepSamples === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        hold = bit ? 1 : -1;
      }
      bodyPhase += (2 * Math.PI * 195 * Math.pow(0.55, Math.min(1, t / 0.05))) / rate;
      const env = t < 0.002 ? t / 0.002 : Math.exp(-(t - 0.002) * 24);
      data[i] = (hold * 0.65 + Math.sin(bodyPhase) * 0.45) * env * 0.78;
    }
  });

  // Crisp 8-bit LFSR closed/open hats (full native Nyquist brightness)
  const makeHat = (decaySec: number, stepHz: number) =>
    makeMono(decaySec + 0.015, (data, rate) => {
      let lfsr = 0x5a5a;
      let hold = 0;
      let prev = 0;
      const stepSamples = Math.max(1, Math.floor(rate / stepHz));
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        if (i % stepSamples === 0) {
          const bit = ((lfsr >> 0) ^ (lfsr >> 6)) & 1;
          lfsr = (lfsr >> 1) | (bit << 14);
          hold = bit ? 1 : -1;
        }
        const crisp = hold - prev * 0.75;
        prev = hold;
        const env = t < 0.0015 ? t / 0.0015 : Math.exp(-(t - 0.0015) * (5.5 / decaySec));
        data[i] = crisp * env * 0.36;
      }
    });

  const hatClosed = makeHat(0.045, 22000);
  const hatOpen = makeHat(0.18, 18000);

  // 8-bit metallic clang
  const clang = makeMono(0.26, (data, rate) => {
    let p1 = 0;
    let p2 = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      p1 += (2 * Math.PI * 220) / rate;
      p2 += (2 * Math.PI * 537) / rate;
      const sq1 = Math.sin(p1) >= 0 ? 1 : -1;
      const sq2 = Math.sin(p2) >= 0 ? 1 : -1;
      const env = t < 0.002 ? t / 0.002 : Math.exp(-(t - 0.002) * 12);
      data[i] = (sq1 * 0.5 + sq2 * 0.45) * env * 0.62;
    }
  });

  // Subtle 8-bit noise riser whoosh (replaces loud pitched square sweep so melody stays in front)
  const riser = makeMono(2.0, (data, rate) => {
    let lfsr = 0x4b1d;
    let hold = 0;
    let lp = 0;
    let hp = 0;
    let prev = 0;
    for (let i = 0; i < data.length; i++) {
      const p = i / data.length;
      const stepSamples = Math.max(1, Math.floor(rate / (1400 + p * 14000)));
      if (i % stepSamples === 0) {
        const bit = ((lfsr >> 0) ^ (lfsr >> 2)) & 1;
        lfsr = (lfsr >> 1) | (bit << 14);
        hold = bit ? 1 : -1;
      }
      hp = 0.85 * (hp + hold - prev);
      prev = hold;
      lp = lp + (0.08 + p * 0.52) * (hp - lp);
      const env = Math.pow(p, 1.8) * (p > 0.94 ? (1 - p) / 0.06 : 1);
      data[i] = lp * env * 0.45;
    }
  });

  const set: ChipDrumSamples = { sampleRate: sr, kick, snare, hatClosed, hatOpen, clang, riser };
  chipDrumCache[cacheKey] = set;
  return set;
}

function triggerSample(
  ctx: AudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  time: number,
  gainVal: number,
  rate = 1
): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (rate !== 1) src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gainVal;
  src.connect(g);
  g.connect(dest);
  disconnectOnEnded(src, g);
  src.start(time);
}

function triggerOsc(
  ctx: AudioContext,
  dest: AudioNode,
  type: OscillatorType,
  freq: number,
  time: number,
  dur: number,
  peakGain: number,
  attackSec = 0.004,
  endFreq?: number
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, time);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), time + dur);
  }
  const atk = Math.min(attackSec, dur * 0.35);
  g.gain.setValueAtTime(0.0008, time);
  g.gain.linearRampToValueAtTime(peakGain, time + atk);
  g.gain.exponentialRampToValueAtTime(0.0008, time + dur);
  osc.connect(g);
  g.connect(dest);
  disconnectOnEnded(osc, g);
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

/**
 * Real-time Chiptune / 8-bit voice triggers: 1-2 nodes per voice, zero filters/reverb/delay.
 * Runs at native 44.1/48kHz sample rate with near-fallback-synth CPU load.
 */
export const CHIPTUNE_VOICE_TRIGGERS: Record<
  VoiceId,
  (ctx: AudioContext, bus: AudioBusTargets, params: VoiceTriggerParams) => void
> = {
  cyberKick(ctx, bus, params) {
    triggerSample(ctx, bus.dry, getChipDrumSamples(ctx).kick, safeTime(params.time), 1.0 * safeVel(params.velocity));
  },

  gatedSnare(ctx, bus, params) {
    triggerSample(ctx, bus.dry, getChipDrumSamples(ctx).snare, safeTime(params.time), 0.88 * safeVel(params.velocity));
  },

  neonHat(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.03, 1.0);
    const isOpen = params.variant === 'OH' || dur >= 0.22;
    const samples = getChipDrumSamples(ctx);
    triggerSample(
      ctx,
      bus.dry,
      isOpen ? samples.hatOpen : samples.hatClosed,
      safeTime(params.time),
      (isOpen ? 0.46 : 0.36) * safeVel(params.velocity)
    );
  },

  industrialClang(ctx, bus, params) {
    const freq = safeFreq(params.frequency);
    const rate = Math.max(0.5, Math.min(2.2, freq / 220));
    triggerSample(
      ctx,
      bus.dry,
      getChipDrumSamples(ctx).clang,
      safeTime(params.time),
      0.74 * safeVel(params.velocity),
      rate
    );
  },

  pulseBass(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.05, 1.5);
    triggerOsc(ctx, bus.dry, 'sawtooth', safeFreq(params.frequency), safeTime(params.time), dur, 0.36 * safeVel(params.velocity), 0.004);
  },

  cyberArp(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.04, 1.0);
    triggerOsc(ctx, bus.dry, 'square', safeFreq(params.frequency), safeTime(params.time), dur, 0.20 * safeVel(params.velocity), 0.003);
  },

  holoPad(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.2, 6.0);
    triggerOsc(ctx, bus.dry, 'triangle', safeFreq(params.frequency), safeTime(params.time), dur, 0.13 * safeVel(params.velocity), Math.min(0.18, dur * 0.25));
  },

  neonLead(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.06, 3.0);
    triggerOsc(ctx, bus.dry, 'square', safeFreq(params.frequency), safeTime(params.time), dur, 0.32 * safeVel(params.velocity), 0.008);
  },

  glassBell(ctx, bus, params) {
    const dur = Math.max(0.28, Math.min(1.6, safeDur(params.duration)));
    triggerOsc(ctx, bus.dry, 'sine', safeFreq(params.frequency), safeTime(params.time), dur, 0.32 * safeVel(params.velocity), 0.004);
  },

  cyberRiser(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.25, 6.0);
    const riserBuf = getChipDrumSamples(ctx).riser;
    const rate = Math.max(0.25, Math.min(4.0, riserBuf.duration / dur));
    triggerSample(ctx, bus.dry, riserBuf, safeTime(params.time), 0.22 * safeVel(params.velocity), rate);
  },

  subReese(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.08, 4.0);
    triggerOsc(ctx, bus.dry, 'sawtooth', safeFreq(params.frequency), safeTime(params.time), dur, 0.32 * safeVel(params.velocity), 0.01);
  },

  glitchStutter(ctx, bus, params) {
    const t = safeTime(params.time);
    const freq = safeFreq(params.frequency);
    const dur = safeDur(params.duration, 0.04, 0.8);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    const steps = Math.min(5, Math.max(2, Math.round(dur / 0.045)));
    const dt = dur / steps;
    for (let i = 0; i < steps; i++) {
      const mul = i % 2 === 0 ? 1 : params.variant === 'rewind' ? 0.65 : 1.5;
      osc.frequency.setValueAtTime(Math.min(7000, freq * mul), t + i * dt);
    }
    g.gain.setValueAtTime(0.26 * safeVel(params.velocity), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g);
    g.connect(bus.dry);
    disconnectOnEnded(osc, g);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },

  acidScream(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.05, 2.0);
    triggerOsc(ctx, bus.dry, 'sawtooth', safeFreq(params.frequency), safeTime(params.time), dur, 0.30 * safeVel(params.velocity), 0.005);
  },

  crystalChoir(ctx, bus, params) {
    const dur = safeDur(params.duration, 0.15, 4.0);
    triggerOsc(ctx, bus.dry, 'triangle', safeFreq(params.frequency), safeTime(params.time), dur, 0.20 * safeVel(params.velocity), Math.min(0.12, dur * 0.25));
  },
};
