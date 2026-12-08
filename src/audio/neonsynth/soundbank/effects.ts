const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();
const reverbIrCache = new WeakMap<AudioContext, AudioBuffer>();

export function createNoiseBuffer(ctx: AudioContext, durationSeconds = 3): AudioBuffer {
  if (durationSeconds === 3) {
    const cached = noiseBufferCache.get(ctx);
    if (cached) return cached;
  }
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  if (durationSeconds === 3) noiseBufferCache.set(ctx, buffer);
  return buffer;
}

export function createCyberReverbIR(
  ctx: AudioContext,
  duration = 2.6,
  decay = 2.8
): AudioBuffer {
  const isDefaultMasterIr = duration === 1.6 && decay === 2.7;
  if (isDefaultMasterIr) {
    const cached = reverbIrCache.get(ctx);
    if (cached) return cached;
  }
  const sampleRate = ctx.sampleRate;
  const length = Math.max(2, Math.floor(sampleRate * duration));
  const ir = ctx.createBuffer(2, length, sampleRate);
  const preDelaySamples = Math.min(length - 1, Math.floor(sampleRate * 0.018));

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lpState = 0;
    const tailLen = Math.max(1, length - preDelaySamples);
    for (let i = 0; i < length; i++) {
      if (i < preDelaySamples) {
        data[i] = 0;
        continue;
      }
      const n = (i - preDelaySamples) / tailLen;
      const envelope = Math.pow(1 - n, decay);
      const white = Math.random() * 2 - 1;
      // Progressive high-frequency damping for lush dark hall reverb
      const damp = 0.22 + 0.55 * (1 - n);
      lpState = lpState + damp * (white - lpState);
      // Slight stereo early reflection shimmer
      const early = i < preDelaySamples + sampleRate * 0.06 ? (ch === 0 ? 1.15 : 0.92) : 1.0;
      data[i] = lpState * envelope * early * 0.65;
    }
  }
  if (isDefaultMasterIr) reverbIrCache.set(ctx, ir);
  return ir;
}

export function createSoftClipCurve(drive = 1.4, samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const denom = Math.tanh(drive) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / denom;
  }
  return curve;
}

export interface MasterEffectsChain {
  dryBus: GainNode;
  reverbSendBus: GainNode;
  delaySendBus: GainNode;
  masterGain: GainNode;
  analyser: AnalyserNode | null;
  getOrCreateAnalyser: () => AnalyserNode | null;
  noiseBuffer: AudioBuffer;
  syncTempo: (bpm: number, atTime?: number) => void;
  setMasterVolume: (vol: number, immediate?: boolean) => void;
  setOutputTarget: (target: AudioNode) => void;
  disconnect: () => void;
}

export function createMasterEffectsChain(
  ctx: AudioContext,
  initialBpm = 118,
  outputTarget?: AudioNode
): MasterEffectsChain {
  const dryBus = ctx.createGain();
  dryBus.gain.value = 1.0;

  const reverbSendBus = ctx.createGain();
  reverbSendBus.gain.value = 1.0;

  const delaySendBus = ctx.createGain();
  delaySendBus.gain.value = 1.0;

  // Master dynamics + subtle analog saturation glue
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 12;
  compressor.ratio.value = 3.8;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.16;

  const saturator = ctx.createWaveShaper();
  saturator.curve = createSoftClipCurve(1.25);
  saturator.oversample = 'none';

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.82;

  const analyser: AnalyserNode | null = null;
  let lazyAnalyser: AnalyserNode | null = null;
  const getOrCreateAnalyser = (): AnalyserNode | null => {
    if (lazyAnalyser) return lazyAnalyser;
    try {
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.82;
      masterGain.connect(an);
      lazyAnalyser = an;
      return an;
    } catch {
      return null;
    }
  };

  // --- Procedural Convolution Reverb Chain ---
  const reverbHPF = ctx.createBiquadFilter();
  reverbHPF.type = 'highpass';
  reverbHPF.frequency.value = 180;

  const convolver = ctx.createConvolver();
  convolver.buffer = createCyberReverbIR(ctx, 1.6, 2.7);

  const reverbLPF = ctx.createBiquadFilter();
  reverbLPF.type = 'lowpass';
  reverbLPF.frequency.value = 5800;

  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = 0.44;

  reverbSendBus.connect(reverbHPF);
  reverbHPF.connect(convolver);
  convolver.connect(reverbLPF);
  reverbLPF.connect(reverbReturn);
  reverbReturn.connect(compressor);

  const reverbNodes: AudioNode[] = [reverbHPF, convolver, reverbLPF, reverbReturn];
  const busSumTarget: AudioNode = compressor;

  // --- Stereo Ping-Pong Delay Chain ---
  const delayInputFilter = ctx.createBiquadFilter();
  delayInputFilter.type = 'bandpass';
  delayInputFilter.frequency.value = 1500;
  delayInputFilter.Q.value = 0.55;

  const delayLeft = ctx.createDelay(2.0);
  const delayRight = ctx.createDelay(2.0);

  const fbLeftToRight = ctx.createGain();
  fbLeftToRight.gain.value = 0.36;
  const fbRightToLeft = ctx.createGain();
  fbRightToLeft.gain.value = 0.34;

  const panLeft = ctx.createStereoPanner();
  panLeft.pan.value = -0.68;
  const panRight = ctx.createStereoPanner();
  panRight.pan.value = 0.68;

  const delayReturn = ctx.createGain();
  delayReturn.gain.value = 0.36;

  delaySendBus.connect(delayInputFilter);
  delayInputFilter.connect(delayLeft);
  delayLeft.connect(fbLeftToRight);
  fbLeftToRight.connect(delayRight);
  delayRight.connect(fbRightToLeft);
  fbRightToLeft.connect(delayLeft);

  delayLeft.connect(panLeft);
  delayRight.connect(panRight);
  panLeft.connect(delayReturn);
  panRight.connect(delayReturn);
  delayReturn.connect(busSumTarget);

  // Dry bus -> (Compressor -> Saturator ->) MasterGain -> (Analyser) -> OutputTarget
  if (compressor && saturator) {
    dryBus.connect(compressor);
    compressor.connect(saturator);
    saturator.connect(masterGain);
  } else {
    dryBus.connect(masterGain);
  }

  let currentTarget: AudioNode = outputTarget ?? ctx.destination;
  const outputSink: AudioNode = masterGain;
  outputSink.connect(currentTarget);

  const syncTempo = (bpm: number, atTime?: number) => {
    const safeBpm = Number.isFinite(bpm) ? Math.max(20, Math.min(400, bpm)) : 118;
    const beatSec = 60 / safeBpm;
    const leftDelay = Math.min(1.95, beatSec * 0.75);
    const rightDelay = Math.min(1.95, beatSec * 0.5);
    // Dotted 8th (0.75 beat) on left, 8th (0.5 beat) on right for wide rhythmic cyber bounce
    if (atTime === undefined && ctx.currentTime === 0) {
      delayLeft.delayTime.value = leftDelay;
      delayRight.delayTime.value = rightDelay;
      return;
    }
    const when = typeof atTime === 'number' && Number.isFinite(atTime) ? atTime : ctx.currentTime;
    delayLeft.delayTime.setTargetAtTime(leftDelay, when, 0.04);
    delayRight.delayTime.setTargetAtTime(rightDelay, when, 0.04);
  };

  syncTempo(initialBpm);

  const setMasterVolume = (vol: number, immediate = false) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.82));
    const targetGain = clamped * 0.9;
    if (immediate || ctx.currentTime === 0) {
      masterGain.gain.value = targetGain;
      return;
    }
    masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.02);
  };

  const setOutputTarget = (target: AudioNode) => {
    if (target === currentTarget) return;
    try {
      outputSink.disconnect(currentTarget);
    } catch {
      /* already disconnected */
    }
    currentTarget = target;
    outputSink.connect(currentTarget);
  };

  const disconnect = () => {
    const nodes: Array<AudioNode | null> = [
      outputSink,
      lazyAnalyser,
      masterGain,
      saturator,
      compressor,
      dryBus,
      reverbSendBus,
      ...reverbNodes,
      delaySendBus,
      delayInputFilter,
      delayLeft,
      fbLeftToRight,
      delayRight,
      fbRightToLeft,
      panLeft,
      panRight,
      delayReturn,
    ];
    for (const node of nodes) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    }
  };

  const noiseBuffer = createNoiseBuffer(ctx, 3.0);

  return {
    dryBus,
    reverbSendBus,
    delaySendBus,
    masterGain,
    analyser,
    getOrCreateAnalyser,
    noiseBuffer,
    syncTempo,
    setMasterVolume,
    setOutputTarget,
    disconnect,
  };
}
