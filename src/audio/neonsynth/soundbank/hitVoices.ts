/**
 * NeonSynth 风格的游戏打击音合成器（无外部音效文件时的缺省 WebAudio 合成）。
 *
 * 与上下文无关，统一接收 BaseAudioContext：
 * - 预渲染：OfflineAudioContext（见 hitSfxSynth.ts，开局离线烘成 AudioBuffer）
 * - 兜底实时播放：AudioContext
 *
 * 配方对照 public/sounds 参考采样的听感与时频特征设计：
 * - tap   = 拍手/铃鼓框击感：0–12ms 1.8kHz 脆击 + 15ms 580Hz 掌击共鸣体
 *           + 4–8kHz 紧实双波峰沙脆 + 短促金属泛音点缀（~140ms 收干）；
 * - touch = 丝滑轻盈高频气感/沙锤尾音：3.2k–14.5kHz 平滑高架倾斜空气噪
 *           （带 14.5kHz 低通去刺耳毛刺）+ 前段温暖 3.4kHz 刷音底座（~490ms）；
 * - slide = 清亮铃鼓金属片扫刷：7.3k / 9.6k / 12.5kHz 三组共振带通噪
 *           + 微失谐金属拍频正弦簇（早于噪尾衰减，避免纯音哨声）+ 高频起音亮刷（~310ms）；
 * - ui    = 保留原本的 1240Hz + 1860Hz 双正弦短促 plink。
 */

export type HitVoiceKind = 'tap' | 'touch' | 'slide' | 'ui';

export const HIT_VOICE_DURATIONS: Record<HitVoiceKind, number> = {
  tap: 0.14,
  touch: 0.49,
  slide: 0.31,
  ui: 0.08,
};

type EnvMode = 'set' | 'lin' | 'exp';
type EnvPoint = readonly [timeSec: number, value: number, mode: EnvMode];

interface FilterStageSpec {
  type: BiquadFilterType;
  frequency: number;
  q?: number;
  gain?: number;
}

interface NoiseLayerSpec {
  noiseOffset: number;
  duration: number;
  filters: readonly FilterStageSpec[];
  env: readonly EnvPoint[];
}

interface SinePartialSpec {
  frequency: number;
  endFrequency?: number;
  freqEndTime?: number;
  delay?: number;
  duration: number;
  env: readonly EnvPoint[];
}

interface VoiceRecipe {
  duration: number;
  /** 每种音色的主输出增益，对齐 tap / slide / touch 的人耳感知响度平衡。 */
  outputGain: number;
  noiseLayers: readonly NoiseLayerSpec[];
  partials: readonly SinePartialSpec[];
}

const NOISE_BUFFER_DURATION = 1.6;
const NOISE_SEED = 0x5eed2026;
const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

const RECIPES: Record<Exclude<HitVoiceKind, 'ui'>, VoiceRecipe> = {
  tap: {
    duration: HIT_VOICE_DURATIONS.tap,
    outputGain: 1.5,
    noiseLayers: [
      // 主体 3.5k–10kHz 脆击与短促沙响（前段双波峰，75ms 后干脆收尾）
      {
        noiseOffset: 0.0,
        duration: 0.13,
        filters: [
          { type: 'highpass', frequency: 2600, q: 0.5 },
          { type: 'peaking', frequency: 5400, q: 1.1, gain: 6.0 },
          { type: 'lowpass', frequency: 10200, q: 0.7 },
        ],
        env: [
          [0.0, 0.0008, 'set'],
          [0.0012, 0.6, 'lin'],
          [0.012, 0.29, 'exp'],
          [0.022, 0.4, 'lin'],
          [0.044, 0.135, 'exp'],
          [0.076, 0.015, 'exp'],
          [0.118, 0.0008, 'exp'],
        ],
      },
      // 0ms 瞬态脆点（1.8kHz 打击起音）
      {
        noiseOffset: 0.2,
        duration: 0.036,
        filters: [{ type: 'bandpass', frequency: 1800, q: 0.9 }],
        env: [
          [0.0, 0.0008, 'set'],
          [0.001, 0.46, 'lin'],
          [0.012, 0.048, 'exp'],
          [0.03, 0.0008, 'exp'],
        ],
      },
      // 中低频掌击/框击共鸣（~580Hz，在 15ms 处短促爆发提供扎实打击肉感）
      {
        noiseOffset: 0.4,
        duration: 0.064,
        filters: [{ type: 'bandpass', frequency: 580, q: 1.4 }],
        env: [
          [0.0, 0.0008, 'set'],
          [0.004, 0.28, 'lin'],
          [0.015, 0.72, 'lin'],
          [0.027, 0.135, 'exp'],
          [0.056, 0.0008, 'exp'],
        ],
      },
    ],
    partials: [
      // 短促微降音高冲击体（590 → 510Hz，极快阻尼，只增弹性不拖音高）
      {
        frequency: 590,
        endFrequency: 510,
        freqEndTime: 0.022,
        delay: 0.006,
        duration: 0.048,
        env: [
          [0.006, 0.0004, 'set'],
          [0.016, 0.25, 'lin'],
          [0.028, 0.028, 'exp'],
          [0.048, 0.0005, 'exp'],
        ],
      },
      // 紧凑金属铃片光泽（短衰减，尾段仅留极轻 10.55kHz 空气余韵）
      {
        frequency: 4668,
        duration: 0.052,
        env: [
          [0.0, 0.0004, 'set'],
          [0.0015, 0.145, 'lin'],
          [0.048, 0.0005, 'exp'],
        ],
      },
      {
        frequency: 6155,
        duration: 0.046,
        env: [
          [0.0, 0.0004, 'set'],
          [0.0015, 0.11, 'lin'],
          [0.042, 0.0005, 'exp'],
        ],
      },
      {
        frequency: 7875,
        duration: 0.046,
        env: [
          [0.0, 0.0004, 'set'],
          [0.0015, 0.1, 'lin'],
          [0.042, 0.0005, 'exp'],
        ],
      },
      {
        frequency: 9575,
        duration: 0.042,
        env: [
          [0.0, 0.0004, 'set'],
          [0.002, 0.06, 'lin'],
          [0.038, 0.0005, 'exp'],
        ],
      },
      {
        frequency: 10550,
        delay: 0.018,
        duration: 0.12,
        env: [
          [0.018, 0.0004, 'set'],
          [0.022, 0.028, 'lin'],
          [0.133, 0.0005, 'exp'],
        ],
      },
    ],
  },

  touch: {
    duration: HIT_VOICE_DURATIONS.touch,
    outputGain: 0.72,
    noiseLayers: [
      // 丝滑空气高频主尾音（3.2k–14.5kHz 平缓上倾，前 80ms 饱满平台后自然指数渐弱）
      {
        noiseOffset: 0.05,
        duration: 0.49,
        filters: [
          { type: 'highpass', frequency: 3200, q: 0.4 },
          { type: 'highshelf', frequency: 9000, gain: 6.5 },
          { type: 'lowpass', frequency: 14500, q: 0.7 },
        ],
        env: [
          [0.0, 0.0008, 'set'],
          [0.0025, 0.21, 'lin'],
          [0.08, 0.15, 'lin'],
          [0.21, 0.046, 'exp'],
          [0.455, 0.001, 'exp'],
          [0.485, 0.0004, 'exp'],
        ],
      },
      // 起音中高频温暖刷感（3.4kHz，早于空气尾消退以保持尾音通透）
      {
        noiseOffset: 0.65,
        duration: 0.31,
        filters: [{ type: 'bandpass', frequency: 3400, q: 0.75 }],
        env: [
          [0.0, 0.0008, 'set'],
          [0.0025, 0.115, 'lin'],
          [0.055, 0.056, 'exp'],
          [0.2, 0.003, 'exp'],
          [0.3, 0.0005, 'exp'],
        ],
      },
    ],
    partials: [],
  },

  slide: {
    duration: HIT_VOICE_DURATIONS.slide,
    outputGain: 1.9,
    noiseLayers: [
      // 三组金属铃片共振带（7.3k / 9.6k / 12.5kHz），构成宽而不刺耳的金属扫刷体
      {
        noiseOffset: 0.1,
        duration: 0.305,
        filters: [{ type: 'bandpass', frequency: 7300, q: 7.5 }],
        env: [
          [0.0, 0.0006, 'set'],
          [0.007, 0.9, 'lin'],
          [0.036, 0.405, 'exp'],
          [0.245, 0.0012, 'exp'],
          [0.3, 0.0004, 'exp'],
        ],
      },
      {
        noiseOffset: 0.45,
        duration: 0.305,
        filters: [{ type: 'bandpass', frequency: 9600, q: 9.0 }],
        env: [
          [0.0, 0.0006, 'set'],
          [0.008, 0.96, 'lin'],
          [0.04, 0.432, 'exp'],
          [0.255, 0.0012, 'exp'],
          [0.3, 0.0004, 'exp'],
        ],
      },
      {
        noiseOffset: 0.8,
        duration: 0.305,
        filters: [{ type: 'bandpass', frequency: 12480, q: 9.5 }],
        env: [
          [0.0, 0.0006, 'set'],
          [0.009, 0.82, 'lin'],
          [0.038, 0.369, 'exp'],
          [0.26, 0.0012, 'exp'],
          [0.3, 0.0004, 'exp'],
        ],
      },
      // 纯高频起音亮刷（6.8k–14.5kHz），保持 2–6kHz 干净通透
      {
        noiseOffset: 1.15,
        duration: 0.18,
        filters: [
          { type: 'highpass', frequency: 6800, q: 0.7 },
          { type: 'lowpass', frequency: 14500, q: 0.7 },
        ],
        env: [
          [0.0, 0.0006, 'set'],
          [0.006, 0.25, 'lin'],
          [0.024, 0.085, 'exp'],
          [0.1, 0.005, 'exp'],
          [0.165, 0.0005, 'exp'],
        ],
      },
    ],
    partials: [
      // 三对微失谐金属模态正弦，产生真实铃片拍频 shimmer，且在 180ms 内收净避免哨音
      {
        frequency: 7187,
        duration: 0.165,
        env: [
          [0.0, 0.0003, 'set'],
          [0.006, 0.15, 'lin'],
          [0.032, 0.06, 'exp'],
          [0.16, 0.0006, 'exp'],
        ],
      },
      {
        frequency: 7340,
        duration: 0.155,
        env: [
          [0.0, 0.0003, 'set'],
          [0.007, 0.135, 'lin'],
          [0.033, 0.054, 'exp'],
          [0.15, 0.0006, 'exp'],
        ],
      },
      {
        frequency: 9537,
        duration: 0.175,
        env: [
          [0.0, 0.0003, 'set'],
          [0.007, 0.165, 'lin'],
          [0.033, 0.066, 'exp'],
          [0.17, 0.0006, 'exp'],
        ],
      },
      {
        frequency: 9588,
        duration: 0.185,
        env: [
          [0.0, 0.0003, 'set'],
          [0.008, 0.18, 'lin'],
          [0.034, 0.072, 'exp'],
          [0.18, 0.0006, 'exp'],
        ],
      },
      {
        frequency: 12470,
        duration: 0.175,
        env: [
          [0.0, 0.0003, 'set'],
          [0.008, 0.13, 'lin'],
          [0.034, 0.052, 'exp'],
          [0.17, 0.0006, 'exp'],
        ],
      },
      {
        frequency: 12505,
        duration: 0.185,
        env: [
          [0.0, 0.0003, 'set'],
          [0.009, 0.14, 'lin'],
          [0.035, 0.056, 'exp'],
          [0.18, 0.0006, 'exp'],
        ],
      },
    ],
  },
};

function disconnectAll(nodes: AudioNode[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

/** 确定性 Mulberry32 白噪缓冲：保证跨会话、跨浏览器预渲染出的默认打击音稳定无随机爆峰。 */
function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;

  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * NOISE_BUFFER_DURATION));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const channel = buffer.getChannelData(0);

  let a = NOISE_SEED >>> 0;
  for (let i = 0; i < length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    channel[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }

  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function scheduleEnvelope(param: AudioParam, points: readonly EnvPoint[], startAt: number): void {
  for (const [offset, value, mode] of points) {
    const t = startAt + offset;
    if (mode === 'set') {
      param.setValueAtTime(value, t);
    } else if (mode === 'lin') {
      param.linearRampToValueAtTime(value, t);
    } else {
      param.exponentialRampToValueAtTime(Math.max(value, 0.0001), t);
    }
  }
}

function connectNoiseLayer(
  ctx: BaseAudioContext,
  destination: AudioNode,
  noiseBuffer: AudioBuffer,
  spec: NoiseLayerSpec,
  startAt: number,
  onDone?: () => void,
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const nodes: AudioNode[] = [src];
  let tail: AudioNode = src;
  for (const fSpec of spec.filters) {
    const filter = ctx.createBiquadFilter();
    filter.type = fSpec.type;
    filter.frequency.value = fSpec.frequency;
    if (fSpec.q !== undefined) filter.Q.value = fSpec.q;
    if (fSpec.gain !== undefined) filter.gain.value = fSpec.gain;
    tail.connect(filter);
    nodes.push(filter);
    tail = filter;
  }

  const env = ctx.createGain();
  scheduleEnvelope(env.gain, spec.env, startAt);
  tail.connect(env);
  env.connect(destination);
  nodes.push(env);

  const maxOffset = Math.max(0, (noiseBuffer.duration || NOISE_BUFFER_DURATION) - spec.duration - 0.01);
  const offset = Math.min(spec.noiseOffset, maxOffset);
  src.start(startAt, offset);
  src.stop(startAt + spec.duration + 0.01);
  src.onended = () => {
    disconnectAll(nodes);
    onDone?.();
  };
}

function connectPartial(
  ctx: BaseAudioContext,
  destination: AudioNode,
  spec: SinePartialSpec,
  startAt: number,
  onDone?: () => void,
): void {
  const t0 = startAt + (spec.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = 'sine';

  if (spec.endFrequency !== undefined && spec.freqEndTime !== undefined) {
    osc.frequency.setValueAtTime(spec.frequency, t0);
    osc.frequency.exponentialRampToValueAtTime(spec.endFrequency, startAt + spec.freqEndTime);
  } else {
    osc.frequency.value = spec.frequency;
  }

  const env = ctx.createGain();
  scheduleEnvelope(env.gain, spec.env, startAt);

  osc.connect(env);
  env.connect(destination);

  osc.start(t0);
  osc.stop(t0 + spec.duration);
  osc.onended = () => {
    disconnectAll([osc, env]);
    onDone?.();
  };
}

/** 原本的 UI plink：两颗正弦叠在同一个短包络上。 */
function connectUiPlink(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startAt: number,
): void {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.35, startAt);
  env.gain.exponentialRampToValueAtTime(0.001, startAt + 0.06);
  env.connect(destination);

  const first = ctx.createOscillator();
  const second = ctx.createOscillator();
  first.type = 'sine';
  second.type = 'sine';
  first.frequency.value = 1240;
  second.frequency.value = 1860;
  first.connect(env);
  second.connect(env);

  first.start(startAt);
  second.start(startAt);
  first.stop(startAt + 0.06);
  second.stop(startAt + 0.06);

  first.onended = () => {
    disconnectAll([first, env]);
  };
  second.onended = () => {
    disconnectAll([second]);
  };
}

/**
 * 在任意 AudioContext / OfflineAudioContext 上触发一次 hit voice。
 * 调用方负责控制时间、音量以及输出总线。
 */
export function triggerHitVoice(
  kind: HitVoiceKind,
  ctx: BaseAudioContext,
  destination: AudioNode,
  startAt = 0,
): number {
  if (kind === 'ui') {
    connectUiPlink(ctx, destination, startAt);
    return HIT_VOICE_DURATIONS.ui;
  }

  const recipe = RECIPES[kind];
  const noiseBuffer = getNoiseBuffer(ctx);
  const voiceOut = ctx.createGain();
  voiceOut.gain.value = recipe.outputGain;
  voiceOut.connect(destination);

  let remaining = recipe.noiseLayers.length + recipe.partials.length;
  const onLayerDone = () => {
    remaining -= 1;
    if (remaining <= 0) disconnectAll([voiceOut]);
  };

  for (const layer of recipe.noiseLayers) {
    connectNoiseLayer(ctx, voiceOut, noiseBuffer, layer, startAt, onLayerDone);
  }
  for (const partial of recipe.partials) {
    connectPartial(ctx, voiceOut, partial, startAt, onLayerDone);
  }
  return recipe.duration;
}
