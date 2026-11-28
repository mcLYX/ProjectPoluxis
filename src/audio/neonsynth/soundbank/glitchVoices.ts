import type {
  AudioBusTargets,
  GlitchVoiceId,
  InstrumentDefinition,
  VoiceTriggerParams,
} from './types';

export type { GlitchVoiceId };

const curveCache = new Map<string, Float32Array<ArrayBuffer>>();

function getSaturationCurve(drive: number, samples = 512): Float32Array<ArrayBuffer> {
  const key = `sat:${drive.toFixed(2)}:${samples}`;
  const cached = curveCache.get(key);
  if (cached) return cached;

  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  curveCache.set(key, curve);
  return curve;
}

function getBitCrushCurve(steps = 10, samples = 512): Float32Array<ArrayBuffer> {
  const key = `crush:${steps}:${samples}`;
  const cached = curveCache.get(key);
  if (cached) return cached;

  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    const quantized = Math.round(x * steps) / steps;
    curve[i] = Math.max(-1, Math.min(1, quantized));
  }
  curveCache.set(key, curve);
  return curve;
}

function sanitizeParams(params: VoiceTriggerParams) {
  const time = Number.isFinite(params.time) ? Math.max(0, params.time) : 0;
  const frequency = Number.isFinite(params.frequency)
    ? Math.max(24, Math.min(16000, params.frequency))
    : 220;
  const duration = Number.isFinite(params.duration) ? Math.max(0.025, params.duration) : 0.2;
  const velocity = Number.isFinite(params.velocity)
    ? Math.max(0.02, Math.min(1.15, params.velocity))
    : 0.85;
  const pan = Number.isFinite(params.pan) ? Math.max(-1, Math.min(1, params.pan ?? 0)) : 0;
  return { time, frequency, duration, velocity, pan, variant: params.variant };
}

function attachCleanup(anchor: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  anchor.onended = () => {
    for (let i = 0; i < nodes.length; i++) {
      try {
        nodes[i].disconnect();
      } catch {
        // Ignore already-disconnected nodes on context teardown
      }
    }
    anchor.onended = null;
  };
}

/**
 * subReese: Crushing detuned triple-saw + mono sub bass pushed through
 * asymmetric-feel saturation and a heavy sweeping lowpass filter.
 */
function triggerSubReese(
  ctx: AudioContext,
  bus: AudioBusTargets,
  rawParams: VoiceTriggerParams
): void {
  const { time, frequency, duration, velocity, pan } = sanitizeParams(rawParams);
  const release = 0.085;
  const noteEnd = time + Math.max(0.06, duration * 0.94);
  const stopAt = noteEnd + release + 0.04;

  const detunes = [-17, 0, 17];
  const pans = [Math.max(-1, pan - 0.26), pan, Math.min(1, pan + 0.26)];

  const sawSum = ctx.createGain();
  sawSum.gain.value = 0.28;

  const shaper = ctx.createWaveShaper();
  shaper.curve = getSaturationCurve(2.4, 512);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.Q.value = 3.4;

  const peakCutoff = Math.min(2600, Math.max(360, 480 + velocity * 1750));
  const sustainCutoff = Math.min(820, 260 + velocity * 320);
  lpf.frequency.setValueAtTime(150, time);
  lpf.frequency.exponentialRampToValueAtTime(peakCutoff, time + Math.min(0.045, duration * 0.25));
  lpf.frequency.exponentialRampToValueAtTime(
    sustainCutoff,
    time + Math.min(duration * 0.75, 0.28)
  );
  lpf.frequency.exponentialRampToValueAtTime(140, noteEnd + release);

  const subOsc = ctx.createOscillator();
  subOsc.type = 'sine';
  const subFreq = frequency >= 70 ? frequency * 0.5 : frequency;
  subOsc.frequency.setValueAtTime(subFreq, time);

  const subGain = ctx.createGain();
  subGain.gain.value = 0.58;

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0005, time);
  amp.gain.linearRampToValueAtTime(0.72 * velocity, time + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.56 * velocity, time + Math.min(0.09, duration * 0.4));
  amp.gain.setValueAtTime(0.52 * velocity, noteEnd);
  amp.gain.exponentialRampToValueAtTime(0.0005, noteEnd + release);

  const revSend = ctx.createGain();
  revSend.gain.value = 0.06;

  const created: AudioNode[] = [sawSum, shaper, lpf, subOsc, subGain, amp, revSend];

  for (let i = 0; i < detunes.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(frequency, time);
    osc.detune.setValueAtTime(detunes[i], time);

    const p = ctx.createStereoPanner();
    p.pan.value = pans[i];

    osc.connect(p);
    p.connect(sawSum);
    osc.start(time);
    osc.stop(stopAt);
    created.push(osc, p);
  }

  // Subtle filter motion on held notes for living Reese growl
  let lfo: OscillatorNode | null = null;
  if (duration >= 0.22) {
    lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 4.2;
    lfoGain.gain.setValueAtTime(0, time);
    lfoGain.gain.linearRampToValueAtTime(110 * velocity, time + 0.08);
    lfo.connect(lfoGain);
    lfoGain.connect(lpf.frequency);
    lfo.start(time);
    lfo.stop(stopAt);
    created.push(lfo, lfoGain);
  }

  sawSum.connect(shaper);
  shaper.connect(lpf);
  lpf.connect(amp);
  subOsc.connect(subGain);
  subGain.connect(amp);

  amp.connect(bus.dry);
  lpf.connect(revSend);
  revSend.connect(bus.reverbSend);

  subOsc.start(time);
  subOsc.stop(stopAt);
  attachCleanup(subOsc, created);
}

/**
 * glitchStutter: Quantized micro-slice stutter, staircase bit-crushed FM,
 * tape-rewind zips, and pitched noise bursts.
 * Supports variants: 'burst' | 'crush' | 'rewind' | 'zap'.
 */
function triggerGlitchStutter(
  ctx: AudioContext,
  bus: AudioBusTargets,
  rawParams: VoiceTriggerParams
): void {
  const { time, frequency, duration, velocity, pan, variant } = sanitizeParams(rawParams);
  const mode =
    variant === 'crush' || variant === 'rewind' || variant === 'zap' ? variant : 'burst';

  const activeDur = Math.max(0.055, Math.min(duration, 0.75));
  const stopAt = time + activeDur + 0.04;

  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = bus.noiseBuffer;

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.Q.value = mode === 'crush' ? 2.4 : 1.6;
  noiseFilter.frequency.setValueAtTime(
    mode === 'zap' ? 3800 : Math.min(6400, Math.max(900, frequency * 2.5)),
    time
  );

  const oscGain = ctx.createGain();
  const noiseGain = ctx.createGain();
  const crusher = ctx.createWaveShaper();
  crusher.curve = getBitCrushCurve(mode === 'crush' ? 7 : 12, 512);

  const gate = ctx.createGain();
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(pan, time);

  const delaySend = ctx.createGain();
  delaySend.gain.value = mode === 'rewind' ? 0.24 : 0.36;
  const revSend = ctx.createGain();
  revSend.gain.value = 0.18;

  if (mode === 'rewind') {
    carrier.type = 'sawtooth';
    mod.type = 'square';
    const startF = Math.max(80, frequency * 0.38);
    const endF = Math.min(9000, frequency * 3.4);
    carrier.frequency.setValueAtTime(startF, time);
    carrier.frequency.exponentialRampToValueAtTime(endF, time + activeDur);
    mod.frequency.setValueAtTime(startF * 1.41, time);
    mod.frequency.exponentialRampToValueAtTime(endF * 1.41, time + activeDur);
    modGain.gain.setValueAtTime(frequency * 0.9 * velocity, time);

    oscGain.gain.value = 0.42;
    noiseGain.gain.value = 0.24;

    // Reverse swell with hard digital cutoff
    gate.gain.setValueAtTime(0.0008, time);
    gate.gain.exponentialRampToValueAtTime(0.55 * velocity, time + activeDur * 0.9);
    gate.gain.setValueAtTime(0.0005, time + activeDur);
  } else if (mode === 'zap') {
    carrier.type = 'square';
    mod.type = 'sine';
    const topF = Math.min(11000, frequency * 4.5);
    const botF = Math.max(48, frequency * 0.32);
    carrier.frequency.setValueAtTime(topF, time);
    carrier.frequency.exponentialRampToValueAtTime(botF, time + Math.min(0.09, activeDur));
    mod.frequency.setValueAtTime(frequency * 2.5, time);
    modGain.gain.setValueAtTime(frequency * 2.4 * velocity, time);
    modGain.gain.exponentialRampToValueAtTime(10, time + activeDur);

    oscGain.gain.value = 0.48;
    noiseGain.gain.value = 0.18;

    gate.gain.setValueAtTime(0.0008, time);
    gate.gain.linearRampToValueAtTime(0.58 * velocity, time + 0.003);
    gate.gain.exponentialRampToValueAtTime(0.0005, time + activeDur);
  } else {
    // 'burst' or 'crush': quantized sample-and-hold stepped frequencies + rhythmic micro-slicing
    carrier.type = mode === 'crush' ? 'sawtooth' : 'square';
    mod.type = 'square';

    const slices = Math.max(3, Math.min(8, Math.round(activeDur / 0.032)));
    const sliceDur = activeDur / slices;
    const ratios =
      mode === 'crush' ? [1, 0.5, 1.5, 0.75, 2, 1.25] : [1, 2, 1.5, 2.83, 0.5, 3];

    oscGain.gain.value = mode === 'crush' ? 0.45 : 0.34;
    noiseGain.gain.value = mode === 'crush' ? 0.28 : 0.42;
    modGain.gain.setValueAtTime(frequency * (mode === 'crush' ? 1.8 : 1.1) * velocity, time);

    gate.gain.setValueAtTime(0.0005, time);
    for (let s = 0; s < slices; s++) {
      const t0 = time + s * sliceDur;
      const ratio = ratios[s % ratios.length];
      const stepFreq = Math.min(12000, Math.max(40, frequency * ratio));
      carrier.frequency.setValueAtTime(stepFreq, t0);
      mod.frequency.setValueAtTime(stepFreq * 1.618, t0);
      noiseFilter.frequency.setValueAtTime(
        Math.min(7200, Math.max(700, stepFreq * (s % 2 === 0 ? 2.2 : 1.3))),
        t0
      );
      panner.pan.setValueAtTime(s % 2 === 0 ? Math.max(-1, pan - 0.35) : Math.min(1, pan + 0.35), t0);

      const ampPeak = (0.48 - (s / slices) * 0.14) * velocity;
      const onDur = sliceDur * (mode === 'crush' ? 0.72 : 0.56);
      gate.gain.setValueAtTime(ampPeak, t0 + 0.001);
      gate.gain.setValueAtTime(0.0005, t0 + onDur);
    }
    gate.gain.setValueAtTime(0.0005, time + activeDur);
  }

  mod.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(oscGain);
  noiseSrc.connect(noiseFilter);
  noiseFilter.connect(noiseGain);

  oscGain.connect(crusher);
  noiseGain.connect(crusher);
  crusher.connect(gate);
  gate.connect(panner);

  panner.connect(bus.dry);
  panner.connect(delaySend);
  panner.connect(revSend);
  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  carrier.start(time);
  mod.start(time);
  noiseSrc.start(time, Math.random() * 1.4, activeDur + 0.03);
  carrier.stop(stopAt);
  mod.stop(stopAt);

  attachCleanup(carrier, [
    carrier,
    mod,
    modGain,
    noiseSrc,
    noiseFilter,
    oscGain,
    noiseGain,
    crusher,
    gate,
    panner,
    delaySend,
    revSend,
  ]);
}

/**
 * industrialClang: Forging anvil / molten steel strike combining inharmonic
 * metallic FM partials and a sharp saturated hammer-impact transient.
 */
function triggerIndustrialClang(
  ctx: AudioContext,
  bus: AudioBusTargets,
  rawParams: VoiceTriggerParams
): void {
  const { time, frequency, duration, velocity, pan, variant } = sanitizeParams(rawParams);
  const isSpark = variant === 'spark';
  const isHammer = variant === 'hammer';

  const ringDur = isSpark
    ? Math.max(0.14, Math.min(0.32, duration + 0.12))
    : Math.max(0.36, Math.min(1.1, duration + 0.35));
  const stopAt = time + ringDur + 0.05;

  const masterOut = ctx.createGain();
  masterOut.gain.value = 1.0;

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;

  const revSend = ctx.createGain();
  revSend.gain.value = isSpark ? 0.34 : 0.44;
  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.2;

  const created: AudioNode[] = [masterOut, panner, revSend, delaySend];

  // Primary 2-op metallic FM bar core
  const fmCarrier = ctx.createOscillator();
  const fmMod = ctx.createOscillator();
  const fmModGain = ctx.createGain();
  const fmAmp = ctx.createGain();

  fmCarrier.type = 'sine';
  fmMod.type = 'triangle';
  fmCarrier.frequency.setValueAtTime(frequency, time);
  fmMod.frequency.setValueAtTime(frequency * (isSpark ? 3.41 : 2.73), time);

  const indexPeak = frequency * (isHammer ? 3.8 : 5.4) * velocity;
  fmModGain.gain.setValueAtTime(indexPeak, time);
  fmModGain.gain.exponentialRampToValueAtTime(
    Math.max(1, frequency * 0.12),
    time + Math.min(0.18, ringDur * 0.45)
  );

  fmAmp.gain.setValueAtTime(0.0008, time);
  fmAmp.gain.linearRampToValueAtTime((isHammer ? 0.46 : 0.38) * velocity, time + 0.003);
  fmAmp.gain.exponentialRampToValueAtTime(0.0005, time + ringDur);

  fmMod.connect(fmModGain);
  fmModGain.connect(fmCarrier.frequency);
  fmCarrier.connect(fmAmp);
  fmAmp.connect(masterOut);

  // Inharmonic metallic overtones (staggered modal decay)
  const partialSpecs: Array<{ ratio: number; level: number; decayScale: number }> = [
    { ratio: 1.414, level: 0.22, decayScale: 0.72 },
    { ratio: 2.756, level: 0.16, decayScale: 0.48 },
    { ratio: 3.91, level: 0.11, decayScale: 0.32 },
  ];

  for (let i = 0; i < partialSpecs.length; i++) {
    const spec = partialSpecs[i];
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(Math.min(15000, frequency * spec.ratio), time);

    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.0005, time);
    pGain.gain.linearRampToValueAtTime(spec.level * velocity, time + 0.002);
    pGain.gain.exponentialRampToValueAtTime(0.0005, time + ringDur * spec.decayScale);

    osc.connect(pGain);
    pGain.connect(masterOut);
    osc.start(time);
    osc.stop(stopAt);
    created.push(osc, pGain);
  }

  // Physical hammer-strike noise transient
  const strikeNoise = ctx.createBufferSource();
  strikeNoise.buffer = bus.noiseBuffer;

  const strikeBpf = ctx.createBiquadFilter();
  strikeBpf.type = 'bandpass';
  strikeBpf.frequency.value = isHammer ? 1450 : isSpark ? 4200 : 2700;
  strikeBpf.Q.value = 1.9;

  const strikeShaper = ctx.createWaveShaper();
  strikeShaper.curve = getSaturationCurve(2.0, 256);

  const strikeGain = ctx.createGain();
  strikeGain.gain.setValueAtTime(0.0005, time);
  strikeGain.gain.linearRampToValueAtTime((isHammer ? 0.54 : 0.42) * velocity, time + 0.002);
  strikeGain.gain.exponentialRampToValueAtTime(0.0005, time + (isSpark ? 0.045 : 0.028));

  strikeNoise.connect(strikeBpf);
  strikeBpf.connect(strikeShaper);
  strikeShaper.connect(strikeGain);
  strikeGain.connect(masterOut);

  masterOut.connect(panner);
  panner.connect(bus.dry);
  panner.connect(revSend);
  panner.connect(delaySend);
  revSend.connect(bus.reverbSend);
  delaySend.connect(bus.delaySend);

  fmCarrier.start(time);
  fmMod.start(time);
  strikeNoise.start(time, Math.random() * 1.2, 0.08);
  fmCarrier.stop(stopAt);
  fmMod.stop(stopAt);

  created.push(fmCarrier, fmMod, fmModGain, fmAmp, strikeNoise, strikeBpf, strikeShaper, strikeGain);
  attachCleanup(fmCarrier, created);
}

/**
 * acidScream: High-speed climax resonant squelching FM/sawtooth lead with
 * aggressive filter envelope and soft-clip drive.
 */
function triggerAcidScream(
  ctx: AudioContext,
  bus: AudioBusTargets,
  rawParams: VoiceTriggerParams
): void {
  const { time, frequency, duration, velocity, pan } = sanitizeParams(rawParams);
  const release = 0.14;
  const noteEnd = time + duration;
  const stopAt = noteEnd + release + 0.04;

  const saw = ctx.createOscillator();
  const fmCarrier = ctx.createOscillator();
  const fmMod = ctx.createOscillator();
  const fmModGain = ctx.createGain();

  saw.type = 'sawtooth';
  fmCarrier.type = 'sawtooth';
  fmMod.type = 'sine';

  // Crisp 10ms upward pitch bite for acidic lead snap
  saw.frequency.setValueAtTime(frequency * 0.985, time);
  saw.frequency.exponentialRampToValueAtTime(frequency, time + 0.012);
  fmCarrier.frequency.setValueAtTime(frequency, time);
  fmCarrier.detune.setValueAtTime(7, time);
  fmMod.frequency.setValueAtTime(frequency * 2.0, time);

  fmModGain.gain.setValueAtTime(frequency * 0.52 * velocity, time);
  fmModGain.gain.exponentialRampToValueAtTime(
    Math.max(1, frequency * 0.06),
    time + Math.min(0.12, duration * 0.65)
  );

  const mix = ctx.createGain();
  mix.gain.value = 0.55;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = Math.min(10.5, 6.2 + velocity * 3.8);

  const peakCutoff = Math.min(7200, Math.max(950, 1400 + velocity * 5000));
  const tailCutoff = Math.min(1800, 620 + velocity * 700);
  filter.frequency.setValueAtTime(320, time);
  filter.frequency.exponentialRampToValueAtTime(peakCutoff, time + 0.011);
  filter.frequency.exponentialRampToValueAtTime(
    tailCutoff,
    time + Math.max(0.07, Math.min(duration * 0.88, 0.26))
  );

  const drive = ctx.createWaveShaper();
  drive.curve = getSaturationCurve(1.75, 512);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0005, time);
  amp.gain.linearRampToValueAtTime(0.32 * velocity, time + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.24 * velocity, time + Math.min(0.08, duration * 0.5));
  amp.gain.setValueAtTime(0.22 * velocity, noteEnd);
  amp.gain.exponentialRampToValueAtTime(0.0005, noteEnd + release);

  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;

  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.38;
  const revSend = ctx.createGain();
  revSend.gain.value = 0.32;

  fmMod.connect(fmModGain);
  fmModGain.connect(fmCarrier.frequency);
  saw.connect(mix);
  fmCarrier.connect(mix);
  mix.connect(filter);
  filter.connect(drive);
  drive.connect(amp);
  amp.connect(panner);

  panner.connect(bus.dry);
  panner.connect(delaySend);
  panner.connect(revSend);
  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  saw.start(time);
  fmCarrier.start(time);
  fmMod.start(time);
  saw.stop(stopAt);
  fmCarrier.stop(stopAt);
  fmMod.stop(stopAt);

  attachCleanup(saw, [
    saw,
    fmCarrier,
    fmMod,
    fmModGain,
    mix,
    filter,
    drive,
    amp,
    panner,
    delaySend,
    revSend,
  ]);
}

/**
 * crystalChoir: Radiant metamorphosis voice combining FM crystal shimmer
 * with lush stereo-detuned choir bloom and airy octave halo.
 */
function triggerCrystalChoir(
  ctx: AudioContext,
  bus: AudioBusTargets,
  rawParams: VoiceTriggerParams
): void {
  const { time, frequency, duration, velocity } = sanitizeParams(rawParams);
  const release = 0.68;
  const noteEnd = time + duration;
  const stopAt = noteEnd + release + 0.06;

  const created: AudioNode[] = [];

  // Layer 1: Crystalline FM chime attack
  const chimeCarrier = ctx.createOscillator();
  const chimeMod = ctx.createOscillator();
  const chimeModGain = ctx.createGain();
  const chimeAmp = ctx.createGain();

  chimeCarrier.type = 'sine';
  chimeMod.type = 'sine';
  chimeCarrier.frequency.setValueAtTime(frequency, time);
  chimeMod.frequency.setValueAtTime(Math.min(16000, frequency * 2.0), time);

  chimeModGain.gain.setValueAtTime(frequency * 1.9 * velocity, time);
  chimeModGain.gain.exponentialRampToValueAtTime(
    Math.max(1, frequency * 0.08),
    time + Math.min(0.45, duration + 0.2)
  );

  const chimeEnd = time + Math.max(0.28, Math.min(0.9, duration + 0.25));
  chimeAmp.gain.setValueAtTime(0.0005, time);
  chimeAmp.gain.linearRampToValueAtTime(0.16 * velocity, time + 0.012);
  chimeAmp.gain.exponentialRampToValueAtTime(0.0005, chimeEnd);

  chimeMod.connect(chimeModGain);
  chimeModGain.connect(chimeCarrier.frequency);
  chimeCarrier.connect(chimeAmp);

  // Layer 2: Stereo detuned choir + airy octave halo
  const choirFilter = ctx.createBiquadFilter();
  choirFilter.type = 'lowpass';
  choirFilter.Q.value = 1.4;

  const attack = Math.min(0.26, Math.max(0.03, duration * 0.32));
  choirFilter.frequency.setValueAtTime(620, time);
  choirFilter.frequency.exponentialRampToValueAtTime(
    Math.min(6200, 1800 + velocity * 3200),
    time + attack + Math.min(0.3, duration * 0.3)
  );
  choirFilter.frequency.exponentialRampToValueAtTime(1100, noteEnd + release * 0.75);

  const formantLift = ctx.createBiquadFilter();
  formantLift.type = 'peaking';
  formantLift.frequency.value = 1280;
  formantLift.Q.value = 1.6;
  formantLift.gain.value = 3.2;

  const choirAmp = ctx.createGain();
  choirAmp.gain.setValueAtTime(0.0005, time);
  choirAmp.gain.linearRampToValueAtTime(0.16 * velocity, time + attack);
  choirAmp.gain.setValueAtTime(0.14 * velocity, noteEnd);
  choirAmp.gain.exponentialRampToValueAtTime(0.0005, noteEnd + release);

  const detunes = [-13, -4, 4, 13];
  const pans = [-0.68, -0.22, 0.22, 0.68];

  for (let i = 0; i < detunes.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(frequency, time);
    osc.detune.setValueAtTime(detunes[i], time);

    const p = ctx.createStereoPanner();
    p.pan.value = pans[i];

    osc.connect(p);
    p.connect(choirFilter);
    osc.start(time);
    osc.stop(stopAt);
    created.push(osc, p);
  }

  // Octave shimmer halo
  const haloOsc = ctx.createOscillator();
  const haloGain = ctx.createGain();
  haloOsc.type = 'sine';
  haloOsc.frequency.setValueAtTime(Math.min(14000, frequency * 2.0), time);
  haloGain.gain.setValueAtTime(0.0005, time);
  haloGain.gain.linearRampToValueAtTime(0.24, time + Math.min(0.18, duration * 0.45));
  haloOsc.connect(haloGain);
  haloGain.connect(choirFilter);

  const revSend = ctx.createGain();
  revSend.gain.value = 0.72;
  const delaySend = ctx.createGain();
  delaySend.gain.value = 0.34;

  choirFilter.connect(formantLift);
  formantLift.connect(choirAmp);

  chimeAmp.connect(bus.dry);
  chimeAmp.connect(delaySend);
  chimeAmp.connect(revSend);

  choirAmp.connect(bus.dry);
  choirAmp.connect(revSend);

  delaySend.connect(bus.delaySend);
  revSend.connect(bus.reverbSend);

  chimeCarrier.start(time);
  chimeMod.start(time);
  haloOsc.start(time);
  chimeCarrier.stop(chimeEnd + 0.04);
  chimeMod.stop(chimeEnd + 0.04);
  haloOsc.stop(stopAt);

  created.push(
    chimeCarrier,
    chimeMod,
    chimeModGain,
    chimeAmp,
    choirFilter,
    formantLift,
    choirAmp,
    haloOsc,
    haloGain,
    revSend,
    delaySend
  );
  attachCleanup(haloOsc, created);
}

export const GLITCH_INSTRUMENT_LIBRARY: Record<GlitchVoiceId, InstrumentDefinition> = {
  subReese: {
    id: 'subReese',
    name: 'Sub Reese',
    zhName: '压迫重低音',
    category: 'bass',
    topology: '3× Detuned Saw (±17ct) + Mono Sub Sine → Saturator → 24dB Sweep LPF',
    description: '极具压迫感的工业重低音，三失谐锯齿波与单声道超低频经饱和塑形后配合动态低通扫频与 LFO 呼吸。',
    defaultGain: 0.82,
    accentColor: '#DC2626',
    auditionNotes: [
      { label: 'F#1', note: 'F#1', duration: 0.75 },
      { label: 'G1', note: 'G1', duration: 0.75 },
      { label: 'D2', note: 'D2', duration: 0.75 },
    ],
    trigger: triggerSubReese,
  },
  glitchStutter: {
    id: 'glitchStutter',
    name: 'Glitch Stutter',
    zhName: '数字故障切片',
    category: 'fx',
    topology: 'Quantized Micro-Gate + Stepped S&H FM + Staircase Bit-Crusher',
    description: '采样保持步进音高、阶梯波形量化失真与微切片门控叠加的数字故障合成器，支持 burst/crush/rewind/zap 变体。',
    defaultGain: 0.76,
    accentColor: '#E11D48',
    auditionNotes: [
      { label: 'Burst', note: 'F#5', duration: 0.25, variant: 'burst' },
      { label: 'Crush', note: 'C#5', duration: 0.25, variant: 'crush' },
      { label: 'Rewind', note: 'A4', duration: 0.22, variant: 'rewind' },
      { label: 'Zap', note: 'F#5', duration: 0.14, variant: 'zap' },
    ],
    trigger: triggerGlitchStutter,
  },
  industrialClang: {
    id: 'industrialClang',
    name: 'Industrial Clang',
    zhName: '锻铁工业撞击',
    category: 'drums',
    topology: '2-Op Inharmonic FM (2.73×) + Metallic Modes + Saturated Hammer Noise',
    description: '模拟炽铁锻打与机械轰鸣的非谐波金属撞击音色，融合调频金属泛音与饱和瞬态锤击噪波。',
    defaultGain: 0.78,
    accentColor: '#F97316',
    auditionNotes: [
      { label: 'Anvil', note: 'F#3', duration: 0.55, variant: 'anvil' },
      { label: 'Hammer', note: 'C#3', duration: 0.55, variant: 'hammer' },
      { label: 'Spark', note: 'C#5', duration: 0.2, variant: 'spark' },
    ],
    trigger: triggerIndustrialClang,
  },
  acidScream: {
    id: 'acidScream',
    name: 'Acid Scream',
    zhName: '酸性高潮主音',
    category: 'synth',
    topology: 'Saw + 2-Op FM Edge → High-Q Resonant LPF Env → Soft-Clip Drive',
    description: '高共振酸性滤波包络驱动的疾速主音合成器，在高潮段落中释放尖锐且富有张力的电子嘶吼。',
    defaultGain: 0.74,
    accentColor: '#A855F7',
    auditionNotes: [
      { label: 'F#4', note: 'F#4', duration: 0.3 },
      { label: 'A#4', note: 'A#4', duration: 0.3 },
      { label: 'C#5', note: 'C#5', duration: 0.45 },
    ],
    trigger: triggerAcidScream,
  },
  crystalChoir: {
    id: 'crystalChoir',
    name: 'Crystal Choir',
    zhName: '晶耀蜕变合唱',
    category: 'synth',
    topology: 'FM Crystal Bell Attack + 4-Voice Stereo Formant Choir + Octave Halo',
    description: '象征从灰烬蜕变为晶体的光辉合成声部，将晶格调频清脆起音与宽广立体声共振峰合唱及八度光环融为一体。',
    defaultGain: 0.76,
    accentColor: '#38BDF8',
    auditionNotes: [
      { label: 'A4', note: 'A4', duration: 1.1 },
      { label: 'C#5', note: 'C#5', duration: 1.1 },
      { label: 'E5', note: 'E5', duration: 1.1 },
    ],
    trigger: triggerCrystalChoir,
  },
};

export const GLITCH_VOICE_IDS = Object.keys(GLITCH_INSTRUMENT_LIBRARY) as GlitchVoiceId[];
