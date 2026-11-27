/**
 * 零依赖纯 TypeScript BPM 检测器。
 * 接收单声道（或已混音）PCM 采样与采样率，在浏览器（AudioBuffer）与 Node 测试中均可直接运行。
 */

export interface BpmDetectOptions {
  /** 最低候选 BPM（默认 60） */
  minBpm?: number;
  /** 最高候选 BPM（默认 240） */
  maxBpm?: number;
  /** 最多分析的音频时长（秒，默认 90s，避免超长曲目耗时过多） */
  maxAnalyzeSec?: number;
}

export interface BpmCandidate {
  bpm: number;
  score: number;
}

export interface BpmDetectResult {
  bpm: number;
  confidence: number;
  candidates: BpmCandidate[];
}

/**
 * 原地基-2 Cooley-Tukey FFT。`re` 与 `im` 长度必须为 2 的幂。
 */
export function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // 位反转置换
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(ang);
    const wStepIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

/**
 * 将输入采样抽取/降采样到约 11025 Hz，兼顾精度与速度。
 */
function downsampleToTarget(
  samples: Float32Array,
  sampleRate: number,
  targetRate: number,
  maxAnalyzeSec: number,
): { pcm: Float32Array; rate: number } {
  const maxInputLen = Math.min(samples.length, Math.floor(sampleRate * maxAnalyzeSec));
  // 如果曲目较长，跳过最开头可能的静音，优先从前 15% 或静音后开始截取
  let start = 0;
  if (samples.length > maxInputLen) {
    start = Math.floor((samples.length - maxInputLen) * 0.25);
  }
  const factor = Math.max(1, Math.floor(sampleRate / targetRate));
  if (factor === 1) {
    return { pcm: samples.subarray(start, start + maxInputLen), rate: sampleRate };
  }
  const outLen = Math.floor(maxInputLen / factor);
  const out = new Float32Array(outLen);
  const inv = 1 / factor;
  for (let i = 0; i < outLen; i++) {
    let sum = 0;
    const base = start + i * factor;
    for (let k = 0; k < factor; k++) sum += samples[base + k];
    out[i] = sum * inv;
  }
  return { pcm: out, rate: sampleRate / factor };
}

/**
 * 计算对数压缩的多频段频谱通量（Spectral Flux）瞬态包络。
 */
function computeOnsetEnvelope(pcm: Float32Array, rate: number): { env: Float32Array; fps: number } {
  const fftSize = 512;
  const hopSize = 64;
  const halfBins = fftSize >> 1;
  const numFrames = Math.max(0, Math.floor((pcm.length - fftSize) / hopSize) + 1);
  const fps = rate / hopSize;
  if (numFrames < 16) return { env: new Float32Array(0), fps };

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const prevLogMag = new Float32Array(halfBins);
  const rawFlux = new Float32Array(numFrames);

  // 频率权重：突出鼓点低频与中频人声/乐器瞬态，抑制极高频嘶声
  const minBin = Math.max(1, Math.floor((40 * fftSize) / rate));
  const midBin = Math.min(halfBins, Math.floor((250 * fftSize) / rate));
  const maxBin = Math.min(halfBins, Math.floor((5000 * fftSize) / rate));
  const logCompress = 10;

  for (let f = 0; f < numFrames; f++) {
    const offset = f * hopSize;
    for (let i = 0; i < fftSize; i++) {
      re[i] = pcm[offset + i] * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    let flux = 0;
    for (let b = minBin; b < maxBin; b++) {
      const mag = Math.hypot(re[b], im[b]);
      const logMag = Math.log1p(logCompress * mag);
      const diff = logMag - prevLogMag[b];
      if (diff > 0) {
        const w = b < midBin ? 1.5 : 1.0;
        flux += diff * w;
      }
      prevLogMag[b] = logMag;
    }
    rawFlux[f] = flux;
  }

  // 自适应局部均值基线扣除（窗口约 0.35s）
  const winHalf = Math.max(3, Math.round(0.18 * fps));
  const prefix = new Float64Array(numFrames + 1);
  for (let i = 0; i < numFrames; i++) prefix[i + 1] = prefix[i] + rawFlux[i];

  const env = new Float32Array(numFrames);
  let mean = 0;
  for (let i = 0; i < numFrames; i++) {
    const lo = Math.max(0, i - winHalf);
    const hi = Math.min(numFrames, i + winHalf + 1);
    const localMean = (prefix[hi] - prefix[lo]) / (hi - lo);
    const v = Math.max(0, rawFlux[i] - localMean * 1.05);
    env[i] = v;
    mean += v;
  }
  mean /= numFrames;

  // 去均值 + 方差归一化，便于不同响度曲目比较
  let varSum = 0;
  for (let i = 0; i < numFrames; i++) {
    const d = env[i] - mean;
    varSum += d * d;
  }
  const std = Math.sqrt(varSum / numFrames) || 1;
  for (let i = 0; i < numFrames; i++) {
    env[i] = (env[i] - mean) / std;
  }

  return { env, fps };
}

/**
 * 三次 Catmull-Rom 插值读取自相关曲线在任意浮点 lag 处的值（边界处回退线性插值），
 * 避免高 BPM 区域因整型帧量化产生 +/- 2 BPM 以上的阶梯偏移。
 */
function sampleAcf(acf: Float64Array, lag: number): number {
  if (lag < 0 || lag >= acf.length - 1) return 0;
  const i = Math.floor(lag);
  const t = lag - i;
  if (i >= 1 && i + 2 < acf.length) {
    const p0 = acf[i - 1];
    const p1 = acf[i];
    const p2 = acf[i + 1];
    const p3 = acf[i + 2];
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }
  return acf[i] * (1 - t) + acf[i + 1] * t;
}

/**
 * 从单声道 PCM 采样检测 BPM。
 */
export function detectBpmFromPcm(
  samples: Float32Array,
  sampleRate: number,
  options: BpmDetectOptions = {},
): BpmDetectResult {
  const minBpm = options.minBpm ?? 60;
  const maxBpm = options.maxBpm ?? 240;
  const maxAnalyzeSec = options.maxAnalyzeSec ?? 90;

  if (!samples.length || sampleRate <= 0) {
    return { bpm: 120, confidence: 0, candidates: [] };
  }

  const { pcm, rate } = downsampleToTarget(samples, sampleRate, 11025, maxAnalyzeSec);
  const { env, fps } = computeOnsetEnvelope(pcm, rate);
  if (env.length < 32) {
    return { bpm: 120, confidence: 0, candidates: [] };
  }

  // 最小 lag 对应 maxBpm（再留一点余量给 T/2），最大 lag 对应 minBpm * 4（用于 2T/3T/4T 谐波校验）
  const maxLag = Math.min(env.length - 2, Math.ceil((60 / minBpm) * fps * 4) + 2);
  const acf = new Float64Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    const count = env.length - lag;
    for (let i = 0; i < count; i++) {
      sum += env[i] * env[i + lag];
    }
    acf[lag] = sum / count;
  }

  const scoreBpm = (bpm: number): number => {
    const lag = (60 / bpm) * fps;
    const sHalf = Math.max(0, sampleAcf(acf, lag * 0.5));
    const sThird = Math.max(0, sampleAcf(acf, lag / 3));
    const s1 = sampleAcf(acf, lag);
    const s2 = sampleAcf(acf, lag * 2);
    const s3 = sampleAcf(acf, lag * 3);
    const s4 = sampleAcf(acf, lag * 4);
    // 轻微先验偏好常见曲速，并利用 lag/3 vs lag*0.5 抑制 1/3、2/3 等次谐波误判
    const sub3Penalty = Math.max(0, sThird - sHalf) * 0.45;
    const prior = 1 - 0.04 * Math.pow((bpm - 140) / 110, 2);
    return (s1 + 0.3 * sHalf + 0.55 * s2 + 0.25 * s3 + 0.2 * s4 - sub3Penalty) * prior;
  };

  // 第一阶段：0.25 BPM 步长全区间粗扫
  const coarse: BpmCandidate[] = [];
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.25) {
    coarse.push({ bpm, score: scoreBpm(bpm) });
  }
  coarse.sort((a, b) => b.score - a.score);

  // 取间隔至少 4 BPM 的前 5 个峰作为候选
  const topPeaks: BpmCandidate[] = [];
  for (const c of coarse) {
    if (topPeaks.every((p) => Math.abs(p.bpm - c.bpm) >= 4)) {
      topPeaks.push(c);
      if (topPeaks.length >= 5) break;
    }
  }

  // 在给定候选峰 ±1.5 BPM 内利用长时基（2T/4T/8T）精修小数 BPM 精度
  const refinePeak = (centerBpm: number): { bpm: number; score: number } => {
    let bBest = centerBpm;
    let sBest = -Infinity;
    const lo = Math.max(minBpm, centerBpm - 1.5);
    const hi = Math.min(maxBpm, centerBpm + 1.5);
    for (let bpm = lo; bpm <= hi + 1e-6; bpm += 0.025) {
      const lag = (60 / bpm) * fps;
      const s4 = sampleAcf(acf, lag * 4);
      const hasS8 = lag * 8 <= maxLag;
      const s =
        sampleAcf(acf, lag) +
        0.8 * sampleAcf(acf, lag * 2) +
        0.5 * sampleAcf(acf, lag * 3) +
        1.0 * s4 +
        (hasS8 ? 0.9 * sampleAcf(acf, lag * 8) : 0);
      if (s > sBest) {
        sBest = s;
        bBest = bpm;
      }
    }
    return { bpm: bBest, score: scoreBpm(bBest) };
  };

  // 第二阶段：精修最优峰，并执行倍频消歧（避免 4/4 快曲被误判为 0.5x，同时避免 >=120 BPM 误翻倍成 >=240 BPM）
  const bestCoarse = topPeaks[0] ?? { bpm: 120, score: 0 };
  const refinedBase = refinePeak(bestCoarse.bpm);
  let bestBpm = refinedBase.bpm;
  let bestScore = refinedBase.score;

  if (bestBpm < 120 && bestBpm * 2 <= maxBpm) {
    const dbl = refinePeak(bestBpm * 2);
    const lagBase = (60 / bestBpm) * fps;
    const lagDbl = (60 / dbl.bpm) * fps;
    const s1Base = sampleAcf(acf, lagBase);
    const s1Dbl = sampleAcf(acf, lagDbl);
    const s2Dbl = sampleAcf(acf, lagDbl * 2);
    const s3Dbl = sampleAcf(acf, lagDbl * 3);
    const ratio1 = s1Dbl / Math.max(1e-6, s1Base);
    const ratio3 = s3Dbl / Math.max(1e-6, s2Dbl);
    const minR1 = bestBpm < 85 ? 0.78 : 0.85;
    const minR3 = bestBpm < 85 ? 0.74 : 0.8;
    if (s1Dbl > 0.08 && ratio1 >= minR1 && ratio3 >= minR3) {
      bestBpm = dbl.bpm;
      bestScore = Math.max(bestScore, dbl.score);
    }
  }

  let roundedBpm = Math.round(bestBpm * 10) / 10;
  // 若单 BPM 测出 .5 小数且乘 2 后仍在允许范围内，则乘 2 还原真实曲速（如 92.5 -> 185；220.5*2=441 超限则保留 220.5）
  if (Math.round(roundedBpm * 10) % 10 === 5 && roundedBpm * 2 <= maxBpm && roundedBpm * 2 >= minBpm) {
    roundedBpm = Math.round(roundedBpm * 2 * 10) / 10;
  }

  const nonTwinSecond = topPeaks.find(
    (p) =>
      Math.abs(p.bpm - roundedBpm) > 4 &&
      Math.abs(p.bpm - roundedBpm * 0.5) > 4 &&
      Math.abs(p.bpm - roundedBpm * 2) > 6,
  );
  const secondScore = nonTwinSecond?.score ?? 0;
  const confidence = bestScore > 0 ? Math.max(0, Math.min(1, (bestScore - Math.max(0, secondScore)) / bestScore + 0.35)) : 0;

  return {
    bpm: roundedBpm,
    confidence: Math.round(confidence * 100) / 100,
    candidates: topPeaks.map((p) => ({
      bpm: Math.round(p.bpm * 10) / 10,
      score: Math.round(p.score * 1000) / 1000,
    })),
  };
}

export interface BpmTimelineOptions {
  /** 最低候选 BPM（默认 65） */
  minBpm?: number;
  /** 最高候选 BPM（默认 260） */
  maxBpm?: number;
  /** 滑动窗口长度（秒，默认 4.5） */
  windowSec?: number;
  /** 滑动步长（秒，默认 0.5） */
  stepSec?: number;
  /** 连续变速拟合时，相邻 bpmlist 节点的最小 BPM 步进（默认 1.0） */
  rampStepBpm?: number;
  /** 连续变速拟合时，相邻 bpmlist 节点的最小拍数间隔（默认 0.5） */
  rampMinBeats?: number;
}

export interface BpmTimelineSegment {
  startSec: number;
  endSec: number;
  kind: 'constant' | 'ramp';
  startBpm: number;
  endBpm: number;
}

export interface BpmTimelineResult {
  baseBpm: number;
  offsetMs: number;
  confidence: number;
  bpmlist: Array<{ beat: number; bpm: number }>;
  segments: BpmTimelineSegment[];
  frames: Array<{ timeSec: number; bpm: number; score: number }>;
}

/** 将 Web Audio API 的 AudioBuffer 混音为单声道 Float32Array。 */
export function audioBufferToMonoPcm(buffer: AudioBuffer): Float32Array {
  const chCount = buffer.numberOfChannels;
  const len = buffer.length;
  if (chCount <= 1) return buffer.getChannelData(0);
  const out = new Float32Array(len);
  const inv = 1 / chCount;
  for (let ch = 0; ch < chCount; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      out[i] += data[i] * inv;
    }
  }
  return out;
}

/** 将极接近整数的 BPM 吸附到整数（误差 <= 0.22 BPM），保留 .5 等真实小数精度。 */
function snapCleanBpm(bpm: number): number {
  const nearest = Math.round(bpm);
  if (Math.abs(bpm - nearest) <= 0.22) return nearest;
  return Math.round(bpm * 10) / 10;
}

function medianOf(arr: number[]): number {
  if (!arr.length) return 120;
  const s = [...arr].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) * 0.5 : s[mid];
}

/**
 * 在已知起始 BPM 的前提下，通过拍网格相位相关性估算首拍偏移（毫秒）。
 */
function estimateFirstBeatOffsetMs(env: Float32Array, fps: number, bpm: number): number {
  const beatFrames = (60 / bpm) * fps;
  const maxCheckFrames = Math.min(env.length, Math.floor(16 * fps));
  const steps = Math.max(24, Math.round(beatFrames));
  let bestPhase = 0;
  let bestSum = -Infinity;
  for (let p = 0; p < steps; p++) {
    const phase = (p / steps) * beatFrames;
    let sum = 0;
    let count = 0;
    for (let t = phase; t < maxCheckFrames; t += beatFrames) {
      const idx = Math.round(t);
      if (idx >= 0 && idx < env.length) {
        sum += env[idx];
        count++;
      }
    }
    const avg = count > 0 ? sum / count : 0;
    if (avg > bestSum) {
      bestSum = avg;
      bestPhase = phase;
    }
  }
  // 将首拍相位拉回 <= 0（即若在 (0, 1拍) 内则减去 1 拍），留出空余避免前置音符落到负拍
  const nonPositivePhase = bestPhase > 0 ? bestPhase - beatFrames : 0;
  return Math.round((nonPositivePhase / fps) * 1000);
}

/**
 * 检测非匀速曲目的时变 BPM 曲线，并拟合为游戏可用的分段常数 `bpmlist`。
 * 支持：1. BPM 突变（阶跃）；2. BPM 连续渐变（自动离散拟合为多段 bpmlist）。
 */
export function detectBpmTimelineFromPcm(
  samples: Float32Array,
  sampleRate: number,
  options: BpmTimelineOptions = {},
): BpmTimelineResult {
  const minBpm = options.minBpm ?? 65;
  const maxBpm = options.maxBpm ?? 260;
  const windowSec = options.windowSec ?? 4.5;
  const stepSec = options.stepSec ?? 0.5;
  const rampStepBpm = options.rampStepBpm ?? 1.0;
  const rampMinBeats = options.rampMinBeats ?? 0.5;

  if (!samples.length || sampleRate <= 0) {
    return { baseBpm: 120, offsetMs: 0, confidence: 0, bpmlist: [{ beat: 0, bpm: 120 }], segments: [], frames: [] };
  }

  const totalSec = samples.length / sampleRate;
  const { pcm, rate } = downsampleToTarget(samples, sampleRate, 11025, Math.max(600, totalSec + 1));
  const { env, fps } = computeOnsetEnvelope(pcm, rate);
  if (env.length < 32) {
    return { baseBpm: 120, offsetMs: 0, confidence: 0, bpmlist: [{ beat: 0, bpm: 120 }], segments: [], frames: [] };
  }

  const winFrames = Math.max(32, Math.round(windowSec * fps));
  const stepFrames = Math.max(8, Math.round(stepSec * fps));
  const bpmCount = Math.floor(maxBpm - minBpm) + 1;
  const maxLag = Math.min(winFrames - 2, Math.ceil((60 / minBpm) * fps * 2) + 2);

  // 第 1 步：滑动窗口计算局部 tempogram（1 BPM 分辨率）
  const frameCenters: number[] = [];
  const scoreGrid: Float32Array[] = [];
  const acfList: Float64Array[] = [];

  for (let start = 0; start + winFrames <= env.length; start += stepFrames) {
    const centerSec = (start + winFrames * 0.5) / fps;
    frameCenters.push(centerSec);

    const acf = new Float64Array(maxLag + 1);
    for (let lag = 1; lag <= maxLag; lag++) {
      let sum = 0;
      const count = winFrames - lag;
      for (let i = 0; i < count; i++) {
        sum += env[start + i] * env[start + i + lag];
      }
      acf[lag] = sum / count;
    }
    acfList.push(acf);

    const row = new Float32Array(bpmCount);
    for (let bi = 0; bi < bpmCount; bi++) {
      const bpm = minBpm + bi;
      const lag = (60 / bpm) * fps;
      const sHalf = Math.max(0, sampleAcf(acf, lag * 0.5));
      const sThird = Math.max(0, sampleAcf(acf, lag / 3));
      const s1 = sampleAcf(acf, lag);
      const s2 = sampleAcf(acf, lag * 2);
      // 抑制 1/3 次谐波（如 250/3=83）与 2/3 次谐波误判：若 lag/3 明显强于 lag*0.5，扣分
      const sub3Penalty = Math.max(0, sThird - sHalf) * 0.45;
      const prior = 1 - 0.08 * Math.pow((bpm - 140) / 120, 2);
      row[bi] = (s1 + 0.4 * sHalf + 0.45 * s2 - sub3Penalty) * prior;
    }
    scoreGrid.push(row);
  }

  const numWin = scoreGrid.length;
  if (numWin === 0) {
    const single = detectBpmFromPcm(samples, sampleRate, { minBpm, maxBpm });
    return {
      baseBpm: single.bpm,
      offsetMs: 0,
      confidence: single.confidence,
      bpmlist: [{ beat: 0, bpm: single.bpm }],
      segments: [{ startSec: 0, endSec: totalSec, kind: 'constant', startBpm: single.bpm, endBpm: single.bpm }],
      frames: [],
    };
  }

  // 第 2 步：Viterbi 动态规划平滑追踪曲速轨迹（提高跃迁惩罚，抑制倍频/半频/三连音抖动）
  const dpPrev = new Float64Array(bpmCount);
  const dpCurr = new Float64Array(bpmCount);
  const backPtr = new Int16Array(numWin * bpmCount);

  for (let bi = 0; bi < bpmCount; bi++) dpPrev[bi] = scoreGrid[0][bi];

  const jumpPenalty = 0.55;
  for (let t = 1; t < numWin; t++) {
    const row = scoreGrid[t];
    // 预计算上一帧全局最优状态，加速突变转移 O(B)
    let bestGlobalIdx = 0;
    let bestGlobalVal = dpPrev[0];
    for (let bi = 1; bi < bpmCount; bi++) {
      if (dpPrev[bi] > bestGlobalVal) {
        bestGlobalVal = dpPrev[bi];
        bestGlobalIdx = bi;
      }
    }

    for (let bi = 0; bi < bpmCount; bi++) {
      // 局部连续转移（±10 BPM 内）
      let bestVal = bestGlobalVal - jumpPenalty;
      let bestIdx = bestGlobalIdx;
      const lo = Math.max(0, bi - 10);
      const hi = Math.min(bpmCount - 1, bi + 10);
      for (let pj = lo; pj <= hi; pj++) {
        const diff = Math.abs(bi - pj);
        const transCost = diff <= 2 ? 0 : diff * 0.02;
        const cand = dpPrev[pj] - transCost;
        if (cand > bestVal) {
          bestVal = cand;
          bestIdx = pj;
        }
      }
      dpCurr[bi] = bestVal + row[bi];
      backPtr[t * bpmCount + bi] = bestIdx;
    }
    dpPrev.set(dpCurr);
  }

  // 回溯最优路径
  const pathIdx = new Int16Array(numWin);
  let lastBest = 0;
  for (let bi = 1; bi < bpmCount; bi++) {
    if (dpPrev[bi] > dpPrev[lastBest]) lastBest = bi;
  }
  pathIdx[numWin - 1] = lastBest;
  for (let t = numWin - 1; t > 0; t--) {
    pathIdx[t - 1] = backPtr[t * bpmCount + pathIdx[t]];
  }

  // 0.1 BPM 精修每帧曲线
  const frames: Array<{ timeSec: number; bpm: number; score: number }> = [];
  for (let t = 0; t < numWin; t++) {
    const coarseBpm = minBpm + pathIdx[t];
    const acf = acfList[t];
    let bestBpm = coarseBpm;
    let bestS = -Infinity;
    for (let b = Math.max(minBpm, coarseBpm - 1); b <= Math.min(maxBpm, coarseBpm + 1); b += 0.1) {
      const lag = (60 / b) * fps;
      const s = sampleAcf(acf, lag) + 0.4 * Math.max(0, sampleAcf(acf, lag * 0.5)) + 0.45 * sampleAcf(acf, lag * 2);
      if (s > bestS) {
        bestS = s;
        bestBpm = b;
      }
    }
    frames.push({
      timeSec: Math.round(frameCenters[t] * 100) / 100,
      bpm: Math.round(bestBpm * 10) / 10,
      score: Math.round(bestS * 1000) / 1000,
    });
  }

  // 第 3 步：中值滤波去毛刺后，识别突变断点并分段
  const medBpm = frames.map((_, i) => {
    const slice: number[] = [];
    for (let k = Math.max(0, i - 1); k <= Math.min(numWin - 1, i + 1); k++) slice.push(frames[k].bpm);
    return medianOf(slice);
  });

  // 突变判定：相邻窗口（跨度 1~2 帧）相对变化 >= 8% 且非持续单调缓变
  const splitIndices: number[] = [0];
  for (let i = 1; i < numWin - 1; i++) {
    const prev = medBpm[i - 1];
    const curr = medBpm[i];
    const next = medBpm[i + 1];
    const relStep = Math.abs(curr - prev) / Math.max(1, prev);
    const prevSlope = i >= 2 ? medBpm[i - 1] - medBpm[i - 2] : 0;
    const nextSlope = next - curr;
    // 如果这一步突然跳变 >= 7%，且前后斜率不支持连续斜坡，则视为突变断点
    if (relStep >= 0.07 && Math.abs(curr - prev) > Math.max(Math.abs(prevSlope), Math.abs(nextSlope)) * 1.6 + 3) {
      if (i - splitIndices[splitIndices.length - 1] >= 2) {
        splitIndices.push(i);
      }
    }
  }
  splitIndices.push(numWin);

  // 对每个连续区间判断「常数段」还是「连续变速段」
  const rawSegments: BpmTimelineSegment[] = [];
  // 曲线求值器存放在局部 Map（不挂到返回对象上，避免 Web Worker postMessage structured clone 报 DataCloneError）
  const rampEvaluators = new Map<BpmTimelineSegment, (timeSec: number) => number>();
  for (let s = 0; s < splitIndices.length - 1; s++) {
    const i0 = splitIndices[s];
    const i1 = splitIndices[s + 1];
    const segStartSec = s === 0 ? 0 : (frames[i0 - 1].timeSec + frames[i0].timeSec) * 0.5;
    const segEndSec = s === splitIndices.length - 2 ? totalSec : (frames[i1 - 1].timeSec + frames[i1].timeSec) * 0.5;

    const vals = medBpm.slice(i0, i1);
    const ts = frames.slice(i0, i1).map((f) => f.timeSec);
    const med = medianOf(vals);
    const dur = Math.max(0.5, segEndSec - segStartSec);

    // 线性回归 bpm(t) = a + b * t
    const n = vals.length;
    let sumT = 0, sumY = 0, sumTT = 0, sumTY = 0;
    for (let k = 0; k < n; k++) {
      sumT += ts[k];
      sumY += vals[k];
      sumTT += ts[k] * ts[k];
      sumTY += ts[k] * vals[k];
    }
    const meanT = sumT / n;
    const meanY = sumY / n;
    const denom = sumTT - n * meanT * meanT;
    const slope = denom > 1e-6 ? (sumTY - n * meanT * meanY) / denom : 0;
    const intercept = meanY - slope * meanT;

    // 比较常数模型 vs 线性渐变模型的残差
    let errConst = 0;
    let errLinear = 0;
    for (let k = 0; k < n; k++) {
      errConst += Math.abs(vals[k] - med);
      errLinear += Math.abs(vals[k] - (intercept + slope * ts[k]));
    }
    const segScores = frames.slice(i0, i1).map((f) => f.score);
    const validBeatRatio = segScores.filter((sc) => sc >= 0.18).length / Math.max(1, n);
    const totalDrift = Math.abs(slope * dur);
    const isRamp =
      n >= 6 &&
      dur >= 4.0 &&
      validBeatRatio >= 0.6 &&
      Math.abs(slope) >= 0.45 &&
      totalDrift >= 6 &&
      errLinear < errConst * 0.65;

    if (isRamp) {
      // 用二次多项式拟合 bpm(t) = c0 + c1*dt + c2*dt^2，既平滑又能贴合恒定每拍增速的非线性时间曲线
      const tOrigin = segStartSec;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, sy0 = 0, sy1 = 0, sy2 = 0;
      for (let k = 0; k < n; k++) {
        const dt = ts[k] - tOrigin;
        const dt2 = dt * dt;
        const y = vals[k];
        s0 += 1; s1 += dt; s2 += dt2; s3 += dt2 * dt; s4 += dt2 * dt2;
        sy0 += y; sy1 += dt * y; sy2 += dt2 * y;
      }
      // 3x3 高斯消元解 [s0,s1,s2; s1,s2,s3; s2,s3,s4] * [c0,c1,c2] = [sy0,sy1,sy2]
      const A = [
        [s0, s1, s2, sy0],
        [s1, s2, s3, sy1],
        [s2, s3, s4, sy2],
      ];
      for (let col = 0; col < 3; col++) {
        let piv = col;
        for (let r = col + 1; r < 3; r++) {
          if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
        }
        [A[col], A[piv]] = [A[piv], A[col]];
        const div = Math.abs(A[col][col]) > 1e-9 ? A[col][col] : 1e-9;
        for (let r = col + 1; r < 3; r++) {
          const f = A[r][col] / div;
          for (let c = col; c < 4; c++) A[r][c] -= f * A[col][c];
        }
      }
      const c2 = Math.abs(A[2][2]) > 1e-9 ? A[2][3] / A[2][2] : 0;
      const c1 = Math.abs(A[1][1]) > 1e-9 ? (A[1][3] - A[1][2] * c2) / A[1][1] : slope;
      const c0 = Math.abs(A[0][0]) > 1e-9 ? (A[0][3] - A[0][1] * c1 - A[0][2] * c2) / A[0][0] : intercept + slope * tOrigin;

      const evalQuad = (t: number) => {
        const dt = t - tOrigin;
        return Math.max(minBpm, Math.min(maxBpm, c0 + c1 * dt + c2 * dt * dt));
      };
      const startBpm = evalQuad(segStartSec);
      const endBpm = evalQuad(segEndSec);
      const rampSeg: BpmTimelineSegment = {
        startSec: segStartSec,
        endSec: segEndSec,
        kind: 'ramp',
        startBpm: Math.round(startBpm * 10) / 10,
        endBpm: Math.round(endBpm * 10) / 10,
      };
      rampEvaluators.set(rampSeg, evalQuad);
      rawSegments.push(rampSeg);
    } else {
      let clean = snapCleanBpm(med);
      // 分段倍频消歧：若当前常数段呈 0.5x 半速（< 120 BPM）且 2x 处主拍与 3x 节拍自相关同样强，则还原为 2x 原速
      if (clean < 120 && clean * 2 <= maxBpm && i1 > i0) {
        const midWin = acfList[(i0 + i1) >> 1];
        const lagB = (60 / clean) * fps;
        const lag2 = lagB * 0.5;
        const s1B = sampleAcf(midWin, lagB);
        const s1D = sampleAcf(midWin, lag2);
        const s2D = sampleAcf(midWin, lag2 * 2);
        const s3D = sampleAcf(midWin, lag2 * 3);
        const r1 = s1D / Math.max(1e-6, s1B);
        const r3 = s3D / Math.max(1e-6, s2D);
        const minR1 = clean < 85 ? 0.78 : 0.85;
        const minR3 = clean < 85 ? 0.74 : 0.8;
        if (s1D > 0.08 && r1 >= minR1 && r3 >= minR3) {
          clean = snapCleanBpm(clean * 2);
        }
      }
      // 如果与上一段同为常数且 BPM 相同，合并
      const prevSeg = rawSegments[rawSegments.length - 1];
      if (prevSeg && prevSeg.kind === 'constant' && Math.abs(prevSeg.startBpm - clean) < 0.5) {
        prevSeg.endSec = segEndSec;
      } else {
        rawSegments.push({
          startSec: segStartSec,
          endSec: segEndSec,
          kind: 'constant',
          startBpm: clean,
          endBpm: clean,
        });
      }
    }
  }

  // 第 3.5 步：定速曲保护 + 倍频/次谐波（如 2x、0.5x、2/3x）毛刺合并
  // 检查全局单一 BPM 是否就能稳定解释全曲绝大多数窗口，如果是，则直接收敛为单段定速
  const globalBest = detectBpmFromPcm(samples, sampleRate, { minBpm, maxBpm, maxAnalyzeSec: Math.max(120, totalSec) });
  const globalBpm = globalBest.bpm;
  const globalIdx = Math.max(0, Math.min(bpmCount - 1, Math.round(globalBpm - minBpm)));
  let globalExplained = 0;
  for (let t = 0; t < numWin; t++) {
    const row = scoreGrid[t];
    let winMax = 0;
    for (let bi = 0; bi < bpmCount; bi++) {
      if (row[bi] > winMax) winMax = row[bi];
    }
    // 窗口内全局 BPM（或其 2x/0.5x）得分若能达到窗口最高分的 72%，说明拍网格并未真正改变
    const gHalfIdx = Math.round(globalBpm * 0.5 - minBpm);
    const gDoubleIdx = Math.round(globalBpm * 2 - minBpm);
    const gScore = Math.max(
      row[globalIdx] ?? 0,
      gHalfIdx >= 0 && gHalfIdx < bpmCount ? row[gHalfIdx] : 0,
      gDoubleIdx >= 0 && gDoubleIdx < bpmCount ? row[gDoubleIdx] : 0,
    );
    if (winMax <= 0.1 || gScore >= winMax * 0.72) {
      globalExplained++;
    }
  }
  const hasStrongRamp = rawSegments.some((s) => s.kind === 'ramp' && s.endSec - s.startSec >= 8);
  if (!hasStrongRamp && globalExplained / numWin >= 0.88) {
    const cleanGlobal = snapCleanBpm(globalBpm);
    rawSegments.length = 0;
    rawSegments.push({
      startSec: 0,
      endSec: totalSec,
      kind: 'constant',
      startBpm: cleanGlobal,
      endBpm: cleanGlobal,
    });
  } else {
    // 对变速曲目：若首段为弱/短的 2/3 或 1/3 次谐波（如前奏 83 vs 主段 125），自动对齐到相邻主段
    for (let s = 0; s < rawSegments.length; s++) {
      const cur = rawSegments[s];
      if (cur.kind !== 'constant') continue;
      const dur = cur.endSec - cur.startSec;
      const neighbor = s === 0 ? rawSegments[1] : rawSegments[s - 1];
      if (!neighbor || neighbor.kind !== 'constant') continue;
      const ratio = cur.startBpm / Math.max(1, neighbor.startBpm);
      const isHarmonicGlitch =
        Math.abs(ratio - 2 / 3) < 0.03 ||
        Math.abs(ratio - 1 / 3) < 0.03 ||
        Math.abs(ratio - 3 / 2) < 0.03 ||
        Math.abs(ratio - 0.5) < 0.02 ||
        Math.abs(ratio - 2.0) < 0.03;
      if (isHarmonicGlitch && (s === 0 || dur < 14)) {
        cur.startBpm = neighbor.startBpm;
        cur.endBpm = neighbor.startBpm;
      }
    }
    // 合并相邻同速常数段
    for (let s = rawSegments.length - 1; s > 0; s--) {
      const cur = rawSegments[s];
      const prev = rawSegments[s - 1];
      if (cur.kind === 'constant' && prev.kind === 'constant' && Math.abs(cur.startBpm - prev.startBpm) < 0.5) {
        prev.endSec = cur.endSec;
        rawSegments.splice(s, 1);
      }
    }
  }

  // 第 4 步：将 segments 积分换算为无累积误差的 bpmlist（连续变速段离散采样拟合）
  const baseBpm = rawSegments[0]?.startBpm ?? 120;
  const offsetMs = estimateFirstBeatOffsetMs(env, fps, baseBpm);
  const offsetSec = offsetMs / 1000;

  const bpmlist: Array<{ beat: number; bpm: number }> = [];
  let curBeat = 0;
  let curTime = offsetSec;

  for (let s = 0; s < rawSegments.length; s++) {
    const seg = rawSegments[s];
    const t0 = Math.max(curTime, seg.startSec);
    const t1 = Math.max(t0, seg.endSec);
    if (s === 0) {
      bpmlist.push({ beat: 0, bpm: seg.startBpm });
      curTime = offsetSec;
    } else if (t0 > curTime) {
      // 补齐到 seg 起点的拍数（沿用上一段末尾 BPM）
      const prevBpm = bpmlist[bpmlist.length - 1].bpm;
      curBeat += (t0 - curTime) * (prevBpm / 60);
      curTime = t0;
    }

    if (seg.kind === 'constant') {
      if (s > 0) {
        bpmlist.push({ beat: Math.round(curBeat * 1000) / 1000, bpm: seg.startBpm });
      }
      curBeat += (t1 - curTime) * (seg.startBpm / 60);
      curTime = t1;
    } else {
      // 连续变速段：先用曲线积分估算拍数，再通过局部起音包络锁相（DP 节拍追踪）消除累计漂移
      const segDur = t1 - curTime;
      if (segDur <= 0) continue;

      const evalSegBpm = rampEvaluators.get(seg);
      const evalInstantBpm = (timeSec: number) =>
        evalSegBpm
          ? evalSegBpm(timeSec)
          : seg.startBpm + (seg.endBpm - seg.startBpm) * ((timeSec - seg.startSec) / Math.max(1e-6, seg.endSec - seg.startSec));

      // 全局动态规划节拍追踪（Ellis DP Beat Tracking）：
      // 在整段范围内联合优化「起音包络总得分 - 拍距偏离局部BPM曲线的惩罚」，
      // 使拍点全局锁相到真实音乐起音上，避免局部估计偏置产生累计漂移。
      const fStart = Math.max(0, Math.floor(curTime * fps));
      const fEnd = Math.min(env.length - 1, Math.ceil(t1 * fps));
      const segLen = fEnd - fStart + 1;
      const dpScore = new Float64Array(segLen);
      const dpBack = new Int32Array(segLen).fill(-1);
      const tempoWeight = 24.0;

      // 局部正起音特征（限幅到 2.5 避免单个强细分打击乐压倒整体拍网）
      for (let i = 0; i < segLen; i++) {
        const frameIdx = fStart + i;
        const localEnv = Math.min(2.5, Math.max(0, env[frameIdx]));
        const midSec = frameIdx / fps;
        const estBpm = Math.max(40, evalInstantBpm(midSec));
        const expPeriod = (60 / estBpm) * fps;

        const minLag = Math.max(4, Math.round(expPeriod * 0.85));
        const maxLag = Math.min(i, Math.round(expPeriod * 1.18));

        let bestPrevScore = localEnv;
        let bestPrevIdx = -1;
        // 允许在前 ~1.5 拍内作为首拍起点
        if (i > expPeriod * 1.5) bestPrevScore = -1e9;

        for (let lag = minLag; lag <= maxLag; lag++) {
          const prevI = i - lag;
          const midBpm = Math.max(40, evalInstantBpm((fStart + prevI + lag * 0.5) / fps));
          const targetPeriod = (60 / midBpm) * fps;
          const logErr = Math.log(lag / targetPeriod);
          const cand = dpScore[prevI] + localEnv - tempoWeight * logErr * logErr;
          if (cand > bestPrevScore) {
            bestPrevScore = cand;
            bestPrevIdx = prevI;
          }
        }
        dpScore[i] = bestPrevScore;
        dpBack[i] = bestPrevIdx;
      }

      // 从段尾最后 ~1.5 拍内找全局最优终点并回溯整段拍点
      const endEstPeriod = (60 / Math.max(40, evalInstantBpm(t1))) * fps;
      const tailStart = Math.max(0, segLen - 1 - Math.round(endEstPeriod * 1.5));
      let bestEndI = segLen - 1;
      for (let i = tailStart; i < segLen; i++) {
        if (dpScore[i] > dpScore[bestEndI]) bestEndI = i;
      }

      const trackedTimes: number[] = [];
      for (let ptr = bestEndI; ptr >= 0; ptr = dpBack[ptr]) {
        trackedTimes.push((fStart + ptr) / fps);
      }
      trackedTimes.reverse();

      // 若首个追踪拍点在 curTime 之后，先按首拍速度补齐 curTime -> trackedTimes[0]
      if (trackedTimes.length > 0 && trackedTimes[0] > curTime) {
        const initBpm = bpmlist[bpmlist.length - 1]?.bpm ?? Math.round(evalInstantBpm(curTime) * 10) / 10;
        curBeat += (trackedTimes[0] - curTime) * (initBpm / 60);
      }

      // 每 stepBeats 拍作为一个精确积分段输出 bpmlist，直接采用该区间真实拍距 BPM，确保零离散累计误差
      const stepBeats = Math.max(1, Math.round(rampMinBeats * 4));
      let lastEmittedBpm = -Infinity;
      for (let k = 0; k + stepBeats < trackedTimes.length; k += stepBeats) {
        const bt0 = trackedTimes[k];
        const bt1 = trackedTimes[k + stepBeats];
        const dt = bt1 - bt0;
        if (dt <= 0.1) continue;
        const exactBpm = Math.round(((60 * stepBeats) / dt) * 100) / 100;
        if (bpmlist.length === 0 || k === 0 || Math.abs(exactBpm - lastEmittedBpm) >= Math.min(rampStepBpm, 0.5)) {
          bpmlist.push({ beat: Math.round(curBeat * 1000) / 1000, bpm: exactBpm });
          lastEmittedBpm = exactBpm;
        }
        const activeBpm = bpmlist[bpmlist.length - 1].bpm;
        curBeat += dt * (activeBpm / 60);
      }
      const lastUsedIdx = trackedTimes.length > 0 ? Math.floor((trackedTimes.length - 1) / stepBeats) * stepBeats : -1;
      const lastTrackedT = lastUsedIdx >= 0 ? trackedTimes[lastUsedIdx] : curTime;
      if (t1 > lastTrackedT) {
        const activeBpm = bpmlist[bpmlist.length - 1]?.bpm ?? seg.endBpm;
        curBeat += (t1 - lastTrackedT) * (activeBpm / 60);
      }
      curTime = t1;
    }
  }

  const meanFrameScore = frames.length > 0 ? frames.reduce((acc, f) => acc + Math.max(0, f.score), 0) / frames.length : 0;
  const confidence =
    rawSegments.length <= 1
      ? globalBest.confidence
      : Math.round(Math.max(0.15, Math.min(1, meanFrameScore * 0.72)) * 100) / 100;

  return {
    baseBpm,
    offsetMs,
    confidence,
    bpmlist,
    segments: rawSegments,
    frames,
  };
}

