import { createSoftClipCurve } from './effects';
import { GLITCH_INSTRUMENT_LIBRARY, GLITCH_VOICE_IDS } from './glitchVoices';
import {
  AudioBusTargets,
  BaseVoiceId,
  InstrumentDefinition,
  VoiceId,
  VoiceTriggerParams,
} from './types';

let sharedPunchCurve: Float32Array<ArrayBuffer> | null = null;
function getPunchCurve(): Float32Array<ArrayBuffer> {
  if (!sharedPunchCurve) {
    sharedPunchCurve = createSoftClipCurve(2.2, 512);
  }
  return sharedPunchCurve;
}

function safeVelocity(velocity: number): number {
  return Number.isFinite(velocity) ? Math.max(0.01, Math.min(1.5, velocity)) : 0.85;
}

function disconnectOnEnded(node: AudioScheduledSourceNode, ...extra: AudioNode[]): void {
  node.onended = () => {
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
    for (const n of extra) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  };
}

function triggerCyberKick(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, velocity }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const osc = ctx.createOscillator();
  const clickOsc = ctx.createOscillator();
  const clickGain = ctx.createGain();
  const bodyGain = ctx.createGain();
  const shaper = ctx.createWaveShaper();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(160, time);
  osc.frequency.exponentialRampToValueAtTime(48, time + 0.052);
  osc.frequency.exponentialRampToValueAtTime(34, time + 0.34);

  bodyGain.gain.setValueAtTime(0.001, time);
  bodyGain.gain.linearRampToValueAtTime(1.05 * vel, time + 0.004);
  bodyGain.gain.exponentialRampToValueAtTime(0.45 * vel, time + 0.09);
  bodyGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.38);

  // Crisp analog transient click
  clickOsc.type = 'triangle';
  clickOsc.frequency.setValueAtTime(980, time);
  clickOsc.frequency.exponentialRampToValueAtTime(140, time + 0.018);

  clickGain.gain.setValueAtTime(0.32 * vel, time);
  clickGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.022);

  shaper.curve = getPunchCurve();

  osc.connect(bodyGain);
  clickOsc.connect(clickGain);
  clickGain.connect(shaper);
  bodyGain.connect(shaper);
  shaper.connect(bus.dry);

  disconnectOnEnded(osc, bodyGain, shaper);
  disconnectOnEnded(clickOsc, clickGain);

  osc.start(time);
  osc.stop(time + 0.42);
  clickOsc.start(time);
  clickOsc.stop(time + 0.03);
}

function triggerGatedSnare(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, velocity }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  // Pitched analog snare body
  const bodyOsc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(220, time);
  bodyOsc.frequency.exponentialRampToValueAtTime(118, time + 0.07);

  bodyGain.gain.setValueAtTime(0.001, time);
  bodyGain.gain.linearRampToValueAtTime(0.55 * vel, time + 0.003);
  bodyGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.16);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(bus.dry);

  // Gated noise burst (80s cyber snare character)
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = bus.noiseBuffer;

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 680;

  const bpf = ctx.createBiquadFilter();
  bpf.type = 'peaking';
  bpf.frequency.value = 2400;
  bpf.Q.value = 1.1;
  bpf.gain.value = 6;

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.001, time);
  noiseGain.gain.linearRampToValueAtTime(0.62 * vel, time + 0.004);
  noiseGain.gain.setValueAtTime(0.42 * vel, time + 0.075);
  noiseGain.gain.exponentialRampToValueAtTime(0.28 * vel, time + 0.145);
  // Crisp gate shut
  noiseGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.21);

  const reverbSend = ctx.createGain();
  reverbSend.gain.value = 0.52;

  noiseSrc.connect(hpf);
  hpf.connect(bpf);
  bpf.connect(noiseGain);
  noiseGain.connect(bus.dry);
  noiseGain.connect(reverbSend);
  reverbSend.connect(bus.reverbSend);

  disconnectOnEnded(bodyOsc, bodyGain);
  disconnectOnEnded(noiseSrc, hpf, bpf, noiseGain, reverbSend);

  bodyOsc.start(time);
  bodyOsc.stop(time + 0.19);
  noiseSrc.start(time, Math.random() * 1.5, 0.26);
}

function triggerNeonHat(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, duration, velocity, variant, pan = 0.12 }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const isOpen = variant === 'OH' || duration >= 0.22;
  const decay = isOpen ? 0.26 : 0.052;

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0.0008, time);
  outGain.gain.linearRampToValueAtTime((isOpen ? 0.26 : 0.22) * vel, time + 0.002);
  outGain.gain.exponentialRampToValueAtTime(0.0008, time + decay);

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = isOpen ? 6400 : 7800;

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));

  // Metallic inharmonic square partials (classic drum machine topology)
  const ratios = [2.0, 3.0, 4.16, 5.43, 6.79, 8.21];
  const baseFreq = 320;
  const metalMix = ctx.createGain();
  metalMix.gain.value = 0.14;

  ratios.forEach((r) => {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = baseFreq * r;
    osc.connect(metalMix);
    disconnectOnEnded(osc);
    osc.start(time);
    osc.stop(time + decay + 0.02);
  });

  // Crisp air noise layer
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = bus.noiseBuffer;
  const noiseMix = ctx.createGain();
  noiseMix.gain.value = 0.65;
  noiseSrc.connect(noiseMix);

  metalMix.connect(hpf);
  noiseMix.connect(hpf);
  hpf.connect(outGain);
  outGain.connect(panner);
  panner.connect(bus.dry);

  const rev = isOpen ? ctx.createGain() : null;
  if (rev) {
    rev.gain.value = 0.2;
    panner.connect(rev);
    rev.connect(bus.reverbSend);
  }

  disconnectOnEnded(
    noiseSrc,
    noiseMix,
    metalMix,
    hpf,
    outGain,
    panner,
    ...(rev ? [rev] : [])
  );

  noiseSrc.start(time, Math.random() * 1.5, decay + 0.04);
}

function triggerPulseBass(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const safeDur = Math.max(0.04, duration);
  const freq = Math.max(20, frequency);

  const saw1 = ctx.createOscillator();
  const saw2 = ctx.createOscillator();
  const sub = ctx.createOscillator();

  saw1.type = 'sawtooth';
  saw2.type = 'sawtooth';
  sub.type = 'sine';

  saw1.frequency.setValueAtTime(freq, time);
  saw2.frequency.setValueAtTime(freq, time);
  saw1.detune.setValueAtTime(-5.5, time);
  saw2.detune.setValueAtTime(5.5, time);
  sub.frequency.setValueAtTime(freq, time);

  const sawGain = ctx.createGain();
  sawGain.gain.value = 0.44;
  const subGain = ctx.createGain();
  subGain.gain.value = 0.56;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 4.2;

  const peakCutoff = Math.min(3400, 680 + vel * 2100);
  const filterDecayEnd = time + Math.max(0.025, Math.min(safeDur * 0.9, 0.16));
  filter.frequency.setValueAtTime(220, time);
  filter.frequency.exponentialRampToValueAtTime(peakCutoff, time + 0.008);
  filter.frequency.exponentialRampToValueAtTime(240, filterDecayEnd);

  const amp = ctx.createGain();
  const noteEnd = time + Math.max(0.06, safeDur * 0.92);
  const midDecay = time + Math.max(0.015, Math.min(0.06, safeDur * 0.5));
  amp.gain.setValueAtTime(0.0008, time);
  amp.gain.linearRampToValueAtTime(0.68 * vel, time + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.46 * vel, midDecay);
  amp.gain.setValueAtTime(0.42 * vel, noteEnd);
  amp.gain.exponentialRampToValueAtTime(0.0008, noteEnd + 0.045);

  saw1.connect(sawGain);
  saw2.connect(sawGain);
  sawGain.connect(filter);
  filter.connect(amp);
  sub.connect(subGain);
  subGain.connect(amp);

  amp.connect(bus.dry);

  disconnectOnEnded(saw1);
  disconnectOnEnded(saw2);
  disconnectOnEnded(sub, sawGain, subGain, filter, amp);

  saw1.start(time);
  saw2.start(time);
  sub.start(time);
  saw1.stop(noteEnd + 0.06);
  saw2.stop(noteEnd + 0.06);
  sub.stop(noteEnd + 0.06);
}

function triggerCyberArp(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity, pan = 0 }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const safeDur = Math.max(0.04, duration);
  const freq = Math.max(20, frequency);

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();

  osc1.type = 'sawtooth';
  osc2.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, time);
  osc2.frequency.setValueAtTime(freq * 2, time);
  osc1.detune.value = -4;
  osc2.detune.value = 6;

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.value = 0.25;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 3.2;
  filter.frequency.setValueAtTime(420, time);
  filter.frequency.exponentialRampToValueAtTime(4400 * vel + 800, time + 0.008);
  filter.frequency.exponentialRampToValueAtTime(560, time + Math.min(0.22, safeDur + 0.06));

  const amp = ctx.createGain();
  const releaseEnd = time + Math.max(0.08, safeDur) + 0.09;
  amp.gain.setValueAtTime(0.0008, time);
  amp.gain.linearRampToValueAtTime(0.28 * vel, time + 0.006);
  amp.gain.exponentialRampToValueAtTime(0.08 * vel, time + Math.max(0.06, safeDur));
  amp.gain.exponentialRampToValueAtTime(0.0008, releaseEnd);

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));

  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.45;
  const revSend = ctx.createGain();
  revSend.gain.value = 0.25;

  osc1.connect(filter);
  osc2.connect(osc2Gain);
  osc2Gain.connect(filter);
  filter.connect(amp);
  amp.connect(panner);
  panner.connect(bus.dry);
  panner.connect(delaySend);
  panner.connect(revSend);
  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  disconnectOnEnded(osc2);
  disconnectOnEnded(osc1, osc2Gain, filter, amp, panner, delaySend, revSend);

  osc1.start(time);
  osc2.start(time);
  osc1.stop(releaseEnd + 0.03);
  osc2.stop(releaseEnd + 0.03);
}

function triggerHoloPad(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const safeDur = Math.max(0.08, duration);
  const freq = Math.max(20, frequency);

  const detunes = [-14, -5, 5, 14];
  const pans = [-0.65, -0.22, 0.22, 0.65];

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 1.2;

  const attack = Math.max(0.015, Math.min(0.52, safeDur * 0.28));
  const release = 0.85;
  const noteEnd = time + safeDur;

  filter.frequency.setValueAtTime(280, time);
  filter.frequency.exponentialRampToValueAtTime(1650 * vel + 420, time + attack + safeDur * 0.25);
  filter.frequency.exponentialRampToValueAtTime(620, noteEnd + release * 0.7);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0008, time);
  amp.gain.linearRampToValueAtTime(0.145 * vel, time + attack);
  amp.gain.setValueAtTime(0.13 * vel, noteEnd);
  amp.gain.exponentialRampToValueAtTime(0.0008, noteEnd + release);

  const revSend = ctx.createGain();
  revSend.gain.value = 0.65;

  detunes.forEach((d, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.detune.value = d;

    const p = ctx.createStereoPanner();
    p.pan.value = pans[idx];

    osc.connect(p);
    p.connect(filter);

    if (idx === detunes.length - 1) {
      disconnectOnEnded(osc, p, filter, amp, revSend);
    } else {
      disconnectOnEnded(osc, p);
    }

    osc.start(time);
    osc.stop(noteEnd + release + 0.05);
  });

  filter.connect(amp);
  amp.connect(bus.dry);
  amp.connect(revSend);
  revSend.connect(bus.reverbSend);
}

function triggerNeonLead(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity, pan = 0 }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const safeDur = Math.max(0.05, duration);
  const freq = Math.max(20, frequency);

  const saw1 = ctx.createOscillator();
  const saw2 = ctx.createOscillator();
  const subSq = ctx.createOscillator();

  saw1.type = 'sawtooth';
  saw2.type = 'sawtooth';
  subSq.type = 'square';

  saw1.frequency.setValueAtTime(freq, time);
  saw2.frequency.setValueAtTime(freq, time);
  subSq.frequency.setValueAtTime(freq * 0.5, time);

  saw1.detune.value = -8.5;
  saw2.detune.value = 8.5;

  // Expressive delayed vibrato LFO
  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  lfo.type = 'sine';
  lfo.frequency.value = 5.4;
  lfoDepth.gain.setValueAtTime(0.0, time);
  lfoDepth.gain.linearRampToValueAtTime(12.0, time + Math.min(0.28, safeDur * 0.5));

  lfo.connect(lfoDepth);
  lfoDepth.connect(saw1.detune);
  lfoDepth.connect(saw2.detune);

  const subGain = ctx.createGain();
  subGain.gain.value = 0.22;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2.6;
  filter.frequency.setValueAtTime(520, time);
  filter.frequency.exponentialRampToValueAtTime(4800 * vel + 900, time + 0.028);
  filter.frequency.exponentialRampToValueAtTime(2100, time + Math.max(0.18, safeDur * 0.75));

  const amp = ctx.createGain();
  const noteEnd = time + safeDur;
  const release = 0.28;
  const midDecay = time + Math.max(0.025, Math.min(0.12, safeDur * 0.6));
  amp.gain.setValueAtTime(0.0008, time);
  amp.gain.linearRampToValueAtTime(0.25 * vel, time + 0.016);
  amp.gain.exponentialRampToValueAtTime(0.2 * vel, midDecay);
  amp.gain.setValueAtTime(0.18 * vel, noteEnd);
  amp.gain.exponentialRampToValueAtTime(0.0008, noteEnd + release);

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));

  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.42;
  const revSend = ctx.createGain();
  revSend.gain.value = 0.42;

  saw1.connect(filter);
  saw2.connect(filter);
  subSq.connect(subGain);
  subGain.connect(filter);

  filter.connect(amp);
  amp.connect(panner);
  panner.connect(bus.dry);
  panner.connect(delaySend);
  panner.connect(revSend);
  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  const stopAt = noteEnd + release + 0.05;
  disconnectOnEnded(saw2);
  disconnectOnEnded(subSq, subGain);
  disconnectOnEnded(lfo, lfoDepth);
  disconnectOnEnded(saw1, filter, amp, panner, delaySend, revSend);

  saw1.start(time);
  saw2.start(time);
  subSq.start(time);
  lfo.start(time);

  saw1.stop(stopAt);
  saw2.stop(stopAt);
  subSq.stop(stopAt);
  lfo.stop(stopAt);
}

function triggerGlassBell(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity, pan = 0 }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const safeDur = Math.max(0.05, duration);
  const freq = Math.max(20, frequency);

  // 2-Operator FM synthesis bell (crystalline cyberspace chime)
  const carrier = ctx.createOscillator();
  const modulator = ctx.createOscillator();
  const modGain = ctx.createGain();

  carrier.type = 'sine';
  modulator.type = 'sine';

  carrier.frequency.setValueAtTime(freq, time);
  modulator.frequency.setValueAtTime(freq * 3.0, time);

  const modDepth = freq * 3.8 * vel;
  modGain.gain.setValueAtTime(modDepth, time);
  modGain.gain.exponentialRampToValueAtTime(freq * 0.12, time + Math.min(0.55, safeDur + 0.25));

  modulator.connect(modGain);
  modGain.connect(carrier.frequency);

  const amp = ctx.createGain();
  const decayEnd = time + Math.max(0.45, safeDur + 0.4);
  amp.gain.setValueAtTime(0.0008, time);
  amp.gain.linearRampToValueAtTime(0.24 * vel, time + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0008, decayEnd);

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));

  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.5;
  const revSend = ctx.createGain();
  revSend.gain.value = 0.52;

  carrier.connect(amp);
  amp.connect(panner);
  panner.connect(bus.dry);
  panner.connect(delaySend);
  panner.connect(revSend);
  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  disconnectOnEnded(modulator, modGain);
  disconnectOnEnded(carrier, amp, panner, delaySend, revSend);

  carrier.start(time);
  modulator.start(time);
  carrier.stop(decayEnd + 0.05);
  modulator.stop(decayEnd + 0.05);
}

function triggerCyberRiser(
  ctx: AudioContext,
  bus: AudioBusTargets,
  { time, frequency, duration, velocity }: VoiceTriggerParams
) {
  const vel = safeVelocity(velocity);
  const sweepDur = Math.max(0.5, duration);
  const end = time + sweepDur;

  // Sweeping resonant white noise
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = bus.noiseBuffer;
  noiseSrc.loop = true;

  const bpf = ctx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.Q.value = 4.5;
  bpf.frequency.setValueAtTime(180, time);
  bpf.frequency.exponentialRampToValueAtTime(6400, end);

  const noiseAmp = ctx.createGain();
  noiseAmp.gain.setValueAtTime(0.0008, time);
  noiseAmp.gain.exponentialRampToValueAtTime(0.32 * vel, end - 0.04);
  noiseAmp.gain.exponentialRampToValueAtTime(0.0008, end + 0.06);

  // Harmonic shimmer riser oscillator
  const shimmer = ctx.createOscillator();
  shimmer.type = 'sawtooth';
  const startFreq = Math.max(110, frequency || 293.66);
  shimmer.frequency.setValueAtTime(startFreq, time);
  shimmer.frequency.exponentialRampToValueAtTime(startFreq * 2.0, end);

  const shimmerLpf = ctx.createBiquadFilter();
  shimmerLpf.type = 'lowpass';
  shimmerLpf.frequency.setValueAtTime(320, time);
  shimmerLpf.frequency.exponentialRampToValueAtTime(4200, end);

  const shimmerAmp = ctx.createGain();
  shimmerAmp.gain.setValueAtTime(0.0008, time);
  shimmerAmp.gain.exponentialRampToValueAtTime(0.14 * vel, end - 0.05);
  shimmerAmp.gain.exponentialRampToValueAtTime(0.0008, end + 0.05);

  const revSend = ctx.createGain();
  revSend.gain.value = 0.6;

  noiseSrc.connect(bpf);
  bpf.connect(noiseAmp);
  noiseAmp.connect(bus.dry);
  noiseAmp.connect(revSend);

  shimmer.connect(shimmerLpf);
  shimmerLpf.connect(shimmerAmp);
  shimmerAmp.connect(bus.dry);
  shimmerAmp.connect(revSend);

  revSend.connect(bus.reverbSend);

  disconnectOnEnded(noiseSrc, bpf, noiseAmp);
  disconnectOnEnded(shimmer, shimmerLpf, shimmerAmp, revSend);

  noiseSrc.start(time);
  noiseSrc.stop(end + 0.08);
  shimmer.start(time);
  shimmer.stop(end + 0.08);
}

export const BASE_INSTRUMENT_LIBRARY: Record<BaseVoiceId, InstrumentDefinition<BaseVoiceId>> = {
  cyberKick: {
    id: 'cyberKick',
    name: 'Cyber Kick',
    zhName: '脉冲底鼓',
    category: 'drums',
    topology: 'Sine Pitch Env (160→34Hz) + Triangle Click + Soft Clipper',
    description: '模拟合成器风格的强力低频底鼓，由正弦波指数音高包络与瞬态敲击层叠加经软削波塑形。',
    defaultGain: 0.92,
    accentColor: '#06B6D4',
    auditionNotes: [
      { label: 'Punch Kick', note: 'C2', duration: 0.35 },
    ],
    trigger: triggerCyberKick,
  },
  gatedSnare: {
    id: 'gatedSnare',
    name: 'Gated Snare',
    zhName: '门限军鼓',
    category: 'drums',
    topology: 'Triangle Body + Filtered Noise Gate + Cyber Hall Send',
    description: '经典 80 年代赛博朋克门限混响军鼓，结合三角波鼓腔与高通滤波白噪门控衰减。',
    defaultGain: 0.84,
    accentColor: '#EC4899',
    auditionNotes: [
      { label: 'Gated Hit', note: 'D3', duration: 0.25 },
    ],
    trigger: triggerGatedSnare,
  },
  neonHat: {
    id: 'neonHat',
    name: 'Neon Hi-Hat',
    zhName: '金属踩镲',
    category: 'drums',
    topology: '6× Inharmonic Square Partials + 7.8kHz HPF White Noise',
    description: '基于 6 组非谐波方波振荡器与高频白噪声合成的金属质感闭镲/开镲。',
    defaultGain: 0.68,
    accentColor: '#38BDF8',
    auditionNotes: [
      { label: 'Closed (CH)', note: 'F#5', duration: 0.06, variant: 'CH' },
      { label: 'Open (OH)', note: 'F#5', duration: 0.28, variant: 'OH' },
    ],
    trigger: triggerNeonHat,
  },
  pulseBass: {
    id: 'pulseBass',
    name: 'Pulse Bass',
    zhName: '十六分律动贝斯',
    category: 'bass',
    topology: '2× Detuned Sawtooth + Sub Sine → Resonant 24dB LPF Env',
    description: '驱动全曲的暗波十六分音符滚动贝斯，双失谐锯齿波配超低音正弦波与紧凑滤波包络。',
    defaultGain: 0.84,
    accentColor: '#8B5CF6',
    auditionNotes: [
      { label: 'D2', note: 'D2', duration: 0.22 },
      { label: 'F2', note: 'F2', duration: 0.22 },
      { label: 'G2', note: 'G2', duration: 0.22 },
      { label: 'A2', note: 'A2', duration: 0.22 },
    ],
    trigger: triggerPulseBass,
  },
  cyberArp: {
    id: 'cyberArp',
    name: 'Cyber Arp',
    zhName: '霓虹琶音',
    category: 'synth',
    topology: 'Saw + Octave Triangle → Pluck LPF → Stereo Ping-Pong Delay',
    description: '清脆跳跃的霓虹分解和弦合成器，经乒乓延迟制造赛博空间的闪烁纵深。',
    defaultGain: 0.72,
    accentColor: '#22D3EE',
    auditionNotes: [
      { label: 'D4', note: 'D4', duration: 0.18 },
      { label: 'F4', note: 'F4', duration: 0.18 },
      { label: 'A4', note: 'A4', duration: 0.18 },
      { label: 'E5', note: 'E5', duration: 0.18 },
    ],
    trigger: triggerCyberArp,
  },
  holoPad: {
    id: 'holoPad',
    name: 'Holo Pad',
    zhName: '全息宽广铺底',
    category: 'synth',
    topology: '4-Voice Stereo Super-Saw/Tri (±14ct) → Slow LPF → Reverb',
    description: '四声部立体声宽广失谐铺底，带有缓慢呼吸的低通滤波与浓密人工卷积大厅混响。',
    defaultGain: 0.78,
    accentColor: '#6366F1',
    auditionNotes: [
      { label: 'D3', note: 'D3', duration: 1.4 },
      { label: 'A3', note: 'A3', duration: 1.4 },
      { label: 'E4', note: 'E4', duration: 1.4 },
      { label: 'F4', note: 'F4', duration: 1.4 },
    ],
    trigger: triggerHoloPad,
  },
  neonLead: {
    id: 'neonLead',
    name: 'Neon Lead',
    zhName: '赛博主题主音',
    category: 'synth',
    topology: 'Dual Saw + Sub Square + Delayed 5.4Hz Vibrato LFO → Delay/Rev',
    description: '富有情感张力的主旋律合成器，双锯齿波叠加次八度方波并内置延迟渐入颤音 LFO。',
    defaultGain: 0.82,
    accentColor: '#F43F5E',
    auditionNotes: [
      { label: 'D5', note: 'D5', duration: 0.55 },
      { label: 'F5', note: 'F5', duration: 0.55 },
      { label: 'A5', note: 'A5', duration: 0.75 },
      { label: 'C6', note: 'C6', duration: 0.75 },
    ],
    trigger: triggerNeonLead,
  },
  glassBell: {
    id: 'glassBell',
    name: 'Glass Bell',
    zhName: '晶格 FM 钟琴',
    category: 'synth',
    topology: '2-Op FM Synthesis (Ratio 3.0, Decaying Index) → Stereo Delay',
    description: '纯 FM 调频合成的水晶数字钟琴，调制指数随时间衰减，用于点缀数据流微光。',
    defaultGain: 0.74,
    accentColor: '#F59E0B',
    auditionNotes: [
      { label: 'A5', note: 'A5', duration: 0.8 },
      { label: 'C6', note: 'C6', duration: 0.8 },
      { label: 'D6', note: 'D6', duration: 0.8 },
      { label: 'E6', note: 'E6', duration: 0.8 },
    ],
    trigger: triggerGlassBell,
  },
  cyberRiser: {
    id: 'cyberRiser',
    name: 'Cyber Riser',
    zhName: '频谱推升音效',
    category: 'fx',
    topology: 'Resonant Bandpass Noise Sweep (180→6.4kHz) + Pitch Shimmer',
    description: '用于段落过渡的能量推升合成音效，由高 Q 值带通白噪扫频与八度爬升锯齿波构成。',
    defaultGain: 0.72,
    accentColor: '#10B981',
    auditionNotes: [
      { label: '2s Sweep', note: 'D3', duration: 1.8 },
    ],
    trigger: triggerCyberRiser,
  },
};

export const BASE_VOICE_IDS = Object.keys(BASE_INSTRUMENT_LIBRARY) as BaseVoiceId[];

export const INSTRUMENT_LIBRARY: Record<VoiceId, InstrumentDefinition> = {
  ...BASE_INSTRUMENT_LIBRARY,
  ...GLITCH_INSTRUMENT_LIBRARY,
};

export const VOICE_IDS: VoiceId[] = [...BASE_VOICE_IDS, ...GLITCH_VOICE_IDS];
