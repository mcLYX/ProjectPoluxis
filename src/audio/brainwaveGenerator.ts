import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../shared/beatTime';

/** 单次脑电波生成最长时长上限（秒，5 分钟） */
export const MAX_BRAINWAVE_DURATION_SEC = 300;
import {
  NOTE_X_RANGE,
  NOTE_Y_RANGE,
  type ChartMetadata,
  type EasingType,
  type NoteData,
  type NoteType,
  type SlideNodeData,
} from '../types/game';
import { roundCoord } from '../utils/editorCoords';
import { fftInPlace } from './bpmDetector';

export type BrainwaveRegularity = 'auto' | 'scattered' | 'structured';
export type BrainwaveNoteMix = 'auto' | 'balanced' | 'tap' | 'touch' | 'slide';
export type BrainwavePattern = 'auto' | 'alternate' | 'jack' | 'chord' | 'stairs';
export type BrainwaveStemMode = 'auto' | 'combined' | 'melody' | 'drums';

/** 分析出的乐器声部角色 */
export type InstrumentRole = 'bass' | 'lead' | 'high' | 'sustain';

export interface BrainwaveLayerIds {
  combined?: string;
  melody?: string;
  drums?: string;
}

export interface BrainwaveOptions {
  startBeat: number;
  endBeat: number;
  /** 'auto' 或 1–15 */
  difficulty: 'auto' | number;
  regularity: BrainwaveRegularity;
  noteMix: BrainwaveNoteMix;
  /** 配置倾向；包含 'auto' 或空数组表示随音乐自由发挥 */
  patterns: BrainwavePattern[];
  /** 分轨采音模式：auto（自动分主旋律+鼓点双图层）/ combined / melody / drums */
  stemMode?: BrainwaveStemMode;
  /** 随机种子（用于“换一批”生成不同变体） */
  seed?: number;
  /** 单图层目标 id（兼容旧字段） */
  layerId?: string;
  /** 分轨模式目标图层 id */
  layerIds?: BrainwaveLayerIds;
  /** 是否启用自动染色（默认 true） */
  enableColor?: boolean;
  /** 是否启用自动角度（默认 false） */
  enableAngle?: boolean;
}

export interface BrainwaveResolvedSummary {
  difficulty: number;
  noteCount: number;
  playableCount: number;
  startBeat: number;
  endBeat: number;
  regularityMode: 'auto-dynamic' | 'scattered' | 'structured';
  noteMixMode: BrainwaveNoteMix;
  stemMode: BrainwaveStemMode;
  createdLayerRoles: Array<'melody' | 'drums' | 'combined'>;
  seed: number;
}

export interface BrainwaveResult {
  notes: NoteData[];
  summary: BrainwaveResolvedSummary;
}

interface HpssFrameFeatures {
  fps: number;
  startSec: number;
  hMelSf: Float32Array;
  pSnareFlux: Float32Array;
  pKickFlux: Float32Array;
  pHighFlux: Float32Array;
  lowEng: Float32Array;
  midEng: Float32Array;
  highEng: Float32Array;
  pFlat: Float32Array;
  rms: Float32Array;
  centroid: Float32Array;
  medianRms: number;
  p85Rms: number;
  avgOnsetRate: number;
}

interface DifficultyProfile {
  level: number;
  targetNps: number;
  minIoiSec: number;
  sameHandMinIoiSec: number;
  minStepSec: number;
  binarySubdivs: number[];
  allowEighthSubdiv: boolean;
  allowTriplets: boolean;
  maxChord: number;
  chordProb: number;
  xSpan: number;
  ySpan: number;
  handMaxSpeed: number;
  slideMaxNodes: number;
}

interface CandidateSlot {
  beat: number;
  timeSec: number;
  barIdx: number;
  stem: 'melody' | 'drums' | 'combined';
  score: number;
  melScore: number;
  drmScore: number;
  intensity: number;
  highFlux: number;
  centroid: number;
  sustainRatio: number;
  sustainBeats: number;
  instrument: InstrumentRole;
  isDownbeat: boolean;
  isHalfBeat: boolean;
  isOffQuarter: boolean;
}

interface HandState {
  side: 'L' | 'R';
  x: number;
  y: number;
  lastTimeSec: number;
  busyUntilBeat: number;
  load: number;
}

const MIN_CHORD_DIST = 1.65;
const HAND_COLOR_L = '#7dd3fc';
const HAND_COLOR_R = '#f9a8d4';
const VOICE_COLORS: Record<InstrumentRole, string> = {
  bass: '#ffb8b8',
  lead: '#b8e4ff',
  high: '#faffb8',
  sustain: '#d8b8ff',
};

const STRUCTURED_X_L = [-2.4, -1.8, -1.2, -0.6, 0];
const STRUCTURED_X_R = [0, 0.6, 1.2, 1.8, 2.4];
const STRUCTURED_Y = [-1.5, -1.0, 0, 1.0, 1.5];
const OUTER_Y_ALL = [-1.5, -1.0, 0, 1.0, 1.5];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampX(x: number): number {
  return roundCoord(clamp(x, -NOTE_X_RANGE, NOTE_X_RANGE));
}

function clampY(y: number): number {
  return roundCoord(clamp(y, -NOTE_Y_RANGE, NOTE_Y_RANGE));
}

function snapToAnchor(val: number, anchors: number[]): number {
  let best = anchors[0];
  let bestDist = Math.abs(val - best);
  for (let i = 1; i < anchors.length; i++) {
    const d = Math.abs(val - anchors[i]);
    if (d < bestDist) {
      best = anchors[i];
      bestDist = d;
    }
  }
  return best;
}

function percentile(arr: Float32Array, p: number): number {
  if (arr.length === 0) return 0;
  const copy = Array.from(arr).sort((a, b) => a - b);
  const idx = Math.min(copy.length - 1, Math.max(0, Math.floor(copy.length * p)));
  return copy[idx];
}

function zNormArray(arr: number[]): number[] {
  if (arr.length === 0) return [];
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  const mean = sum / arr.length;
  let sq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / arr.length) + 1e-6;
  return arr.map((v) => (v - mean) / std);
}

/**
 * 线性插值重采样 / 抽取到目标 ~22050 Hz（保留 4.2kHz 以内高分辨率窄带谐波峰用于 HPSS）。
 */
function resampleTo22k(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
): { pcm: Float32Array; rate: number; safeStart: number } {
  const safeStart = Math.max(0, startSec);
  const safeEnd = Math.max(safeStart + 0.1, Math.min(samples.length / sampleRate, endSec));
  const startSample = Math.floor(safeStart * sampleRate);
  const endSample = Math.min(samples.length, Math.ceil(safeEnd * sampleRate));
  const sliceLen = Math.max(0, endSample - startSample);

  const targetRate = 22050;
  if (Math.abs(sampleRate - targetRate) <= 100) {
    return { pcm: samples.subarray(startSample, endSample), rate: sampleRate, safeStart };
  }
  const factor = Math.max(1, Math.round(sampleRate / targetRate));
  if (sampleRate > targetRate && factor >= 2) {
    const outLen = Math.floor(sliceLen / factor);
    const out = new Float32Array(outLen);
    const inv = 1 / factor;
    for (let i = 0; i < outLen; i++) {
      let sum = 0;
      const base = startSample + i * factor;
      for (let k = 0; k < factor; k++) sum += samples[base + k];
      out[i] = sum * inv;
    }
    return { pcm: out, rate: sampleRate / factor, safeStart };
  }
  // 线性插值到 22050
  const ratio = sampleRate / targetRate;
  const outLen = Math.floor(sliceLen / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = startSample + i * ratio;
    const i0 = Math.min(endSample - 1, Math.floor(srcIdx));
    const i1 = Math.min(endSample - 1, i0 + 1);
    const frac = srcIdx - Math.floor(srcIdx);
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return { pcm: out, rate: targetRate, safeStart };
}

/**
 * 2D 线性频谱 HPSS（Harmonic-Percussive Source Separation）+ Superflux 特征提取。
 * 与 Miko Skip 实测实验对齐：n_fft=2048, hop=256, 保留 <=4200Hz（~390 bins）, 11×17 中值分离。
 */
export function analyzeHpssFeatures(
  samples: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
  onProgress?: (percent: number) => void,
): HpssFrameFeatures {
  onProgress?.(4);
  const { pcm, rate, safeStart } = resampleTo22k(samples, sampleRate, startSec, endSec);
  const nFft = 2048;
  const hop = 256;
  const fps = rate / hop;
  const numFrames = pcm.length >= nFft ? Math.floor((pcm.length - nFft) / hop) + 1 : 0;

  if (numFrames < 6) {
    onProgress?.(72);
    return {
      fps,
      startSec: safeStart,
      hMelSf: new Float32Array(0),
      pSnareFlux: new Float32Array(0),
      pKickFlux: new Float32Array(0),
      pHighFlux: new Float32Array(0),
      lowEng: new Float32Array(0),
      midEng: new Float32Array(0),
      highEng: new Float32Array(0),
      pFlat: new Float32Array(0),
      rms: new Float32Array(0),
      centroid: new Float32Array(0),
      medianRms: 0,
      p85Rms: 0,
      avgOnsetRate: 0,
    };
  }

  const hann = new Float32Array(nFft);
  for (let i = 0; i < nFft; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (nFft - 1)));
  }

  const binHz = rate / nFft; // ~10.77 Hz/bin
  const maxBin = Math.min((nFft >> 1) - 1, Math.ceil(5200 / binHz)); // ~483 bins（覆盖 4.2kHz+ 铃音/踩镲频段）
  const numBins = maxBin + 1;

  // 行主序 [bin * numFrames + frame]，有利于水平时间滤波缓存局部性
  const S = new Float32Array(numBins * numFrames);
  const rms = new Float32Array(numFrames);
  const centroid = new Float32Array(numFrames);
  const re = new Float32Array(nFft);
  const im = new Float32Array(nFft);

  const stftStep = Math.max(1, Math.floor(numFrames / 16));
  for (let t = 0; t < numFrames; t++) {
    const off = t * hop;
    let sq = 0;
    for (let i = 0; i < nFft; i++) {
      const s = pcm[off + i];
      sq += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    rms[t] = Math.sqrt(sq / nFft);
    fftInPlace(re, im);

    let magSum = 0;
    let wSum = 0;
    for (let b = 0; b < numBins; b++) {
      const mag = Math.hypot(re[b], im[b]) / nFft;
      S[b * numFrames + t] = mag;
      magSum += mag;
      wSum += b * mag;
    }
    centroid[t] = magSum > 1e-6 ? clamp(wSum / (magSum * numBins), 0, 1) : 0.35;
    if (onProgress && t % stftStep === 0) {
      onProgress(5 + (t / numFrames) * 23);
    }
  }

  // 2D 中值滤波分离谐波谱 H 与打击谱 P（size: 11 frames × 17 bins）
  const H_spec = new Float32Array(numBins * numFrames);
  const P_spec = new Float32Array(numBins * numFrames);
  const winH = new Float32Array(11);
  const winP = new Float32Array(17);

  // 水平时间中值 -> H_med
  const medHStep = Math.max(1, Math.floor(numBins / 14));
  for (let b = 0; b < numBins; b++) {
    const row = b * numFrames;
    for (let t = 0; t < numFrames; t++) {
      for (let k = 0; k < 11; k++) {
        const ti = t + k - 5;
        const clampedT = ti < 0 ? 0 : ti >= numFrames ? numFrames - 1 : ti;
        const v = S[row + clampedT];
        let j = k - 1;
        while (j >= 0 && winH[j] > v) {
          winH[j + 1] = winH[j];
          j--;
        }
        winH[j + 1] = v;
      }
      H_spec[row + t] = winH[5];
    }
    if (onProgress && b % medHStep === 0) {
      onProgress(28 + (b / numBins) * 18);
    }
  }

  // 垂直频率中值 -> P_med，并在同一次遍历计算 Wiener 掩膜 S_H / S_P
  const medPStep = Math.max(1, Math.floor(numFrames / 14));
  for (let t = 0; t < numFrames; t++) {
    for (let b = 0; b < numBins; b++) {
      for (let k = 0; k < 17; k++) {
        const bi = b + k - 8;
        const clampedB = bi < 0 ? 0 : bi >= numBins ? numBins - 1 : bi;
        const v = S[clampedB * numFrames + t];
        let j = k - 1;
        while (j >= 0 && winP[j] > v) {
          winP[j + 1] = winP[j];
          j--;
        }
        winP[j + 1] = v;
      }
      const pMed = winP[8];
      const idx = b * numFrames + t;
      const hMed = H_spec[idx];
      const h2 = hMed * hMed;
      const p2 = pMed * pMed;
      const denom = h2 + p2 + 1e-12;
      const mag = S[idx];
      H_spec[idx] = mag * (h2 / denom);
      P_spec[idx] = mag * (p2 / denom);
    }
    if (onProgress && t % medPStep === 0) {
      onProgress(46 + (t / numFrames) * 16);
    }
  }

  const binOf = (hz: number) => clamp(Math.round(hz / binHz), 1, maxBin);

  // 辅助：计算指定频段的 (Superflux / Spectral Flux)
  const computeFlux = (
    spec: Float32Array,
    hzLo: number,
    hzHi: number,
    compress: number,
    lag: number,
    maxFilterRadius: number,
  ): Float32Array => {
    const bLo = binOf(hzLo);
    const bHi = binOf(hzHi);
    const count = Math.max(1, bHi - bLo + 1);
    const out = new Float32Array(numFrames);

    // 预计算 log1p 片段
    const logMat = new Float32Array(count * numFrames);
    for (let bi = 0; bi < count; bi++) {
      const srcRow = (bLo + bi) * numFrames;
      const dstRow = bi * numFrames;
      for (let t = 0; t < numFrames; t++) {
        logMat[dstRow + t] = Math.log1p(spec[srcRow + t] * compress);
      }
    }

    for (let t = lag; t < numFrames; t++) {
      let sum = 0;
      const prevT = t - lag;
      for (let bi = 0; bi < count; bi++) {
        const cur = logMat[bi * numFrames + t];
        let ref = logMat[bi * numFrames + prevT];
        if (maxFilterRadius > 0) {
          const k0 = Math.max(0, bi - maxFilterRadius);
          const k1 = Math.min(count - 1, bi + maxFilterRadius);
          for (let k = k0; k <= k1; k++) {
            const rv = logMat[k * numFrames + prevT];
            if (rv > ref) ref = rv;
          }
        }
        if (cur > ref) sum += cur - ref;
      }
      out[t] = sum / count;
    }
    return out;
  };

  // 核心 6 条分轨曲线（倍率按振幅归一化缩放一致）
  const hMelSf = computeFlux(H_spec, 240, 3400, 600.0, 2, 1);
  onProgress?.(65);
  const pSnareFlux = computeFlux(P_spec, 200, 2600, 450.0, 1, 0);
  onProgress?.(67);
  const pKickFlux = computeFlux(P_spec, 35, 150, 500.0, 1, 0);
  onProgress?.(69);
  const pHighFlux = computeFlux(P_spec, 2600, 5200, 550.0, 1, 0);
  onProgress?.(71);

  const lowEng = new Float32Array(numFrames);
  const midEng = new Float32Array(numFrames);
  const highEng = new Float32Array(numFrames);
  const pFlat = new Float32Array(numFrames);

  const bLow0 = binOf(40);
  const bLow1 = binOf(130);
  const bMid0 = binOf(260);
  const bMid1 = binOf(2600);
  const bHigh0 = binOf(2600);
  const bHigh1 = maxBin;
  const bFlat0 = binOf(250);
  const bFlat1 = binOf(3200);

  for (let t = 0; t < numFrames; t++) {
    let lSum = 0;
    for (let b = bLow0; b <= bLow1; b++) lSum += S[b * numFrames + t];
    lowEng[t] = Math.log1p((lSum / Math.max(1, bLow1 - bLow0 + 1)) * 320.0);

    let mSum = 0;
    for (let b = bMid0; b <= bMid1; b++) mSum += H_spec[b * numFrames + t];
    midEng[t] = Math.log1p((mSum / Math.max(1, bMid1 - bMid0 + 1)) * 500.0);

    let hSum = 0;
    for (let b = bHigh0; b <= bHigh1; b++) hSum += S[b * numFrames + t];
    highEng[t] = Math.log1p((hSum / Math.max(1, bHigh1 - bHigh0 + 1)) * 500.0);

    let logGeo = 0;
    let ari = 0;
    const fCnt = Math.max(1, bFlat1 - bFlat0 + 1);
    for (let b = bFlat0; b <= bFlat1; b++) {
      const v = P_spec[b * numFrames + t] + 1e-7;
      logGeo += Math.log(v);
      ari += v;
    }
    pFlat[t] = Math.exp(logGeo / fCnt) / (ari / fCnt + 1e-7);
  }

  const medianRms = percentile(rms, 0.5);
  const p85Rms = Math.max(medianRms + 1e-5, percentile(rms, 0.85));

  // 估计有效瞬态率（供 auto 难度映射）
  const comb = new Float32Array(numFrames);
  let meanComb = 0;
  for (let t = 0; t < numFrames; t++) {
    comb[t] = hMelSf[t] * 0.5 + pSnareFlux[t] * 0.35 + pKickFlux[t] * 0.15;
    meanComb += comb[t];
  }
  meanComb /= Math.max(1, numFrames);
  let peaks = 0;
  const minGap = Math.max(2, Math.round(0.11 * fps));
  let lastPk = -minGap;
  for (let t = 1; t < numFrames - 1; t++) {
    if (
      t - lastPk >= minGap &&
      comb[t] > meanComb * 1.45 &&
      comb[t] >= comb[t - 1] &&
      comb[t] >= comb[t + 1] &&
      rms[t] > 0.003
    ) {
      peaks++;
      lastPk = t;
    }
  }
  const dur = Math.max(0.5, numFrames / fps);

  return {
    fps,
    // 帧中心对齐真实音频时间（+nFft / (2 * rate)）
    startSec: safeStart + (nFft * 0.5) / rate,
    hMelSf,
    pSnareFlux,
    pKickFlux,
    pHighFlux,
    lowEng,
    midEng,
    highEng,
    pFlat,
    rms,
    centroid,
    medianRms,
    p85Rms,
    avgOnsetRate: peaks / dur,
  };
}

function sampleCurveAt(curve: Float32Array, fIdx: number, fps: number): { pk: number; rel: number; pre: number } {
  const n = curve.length;
  if (n === 0) return { pk: 0, rel: 0, pre: 0 };

  const rad = Math.max(1, Math.round(0.022 * fps));
  let pk = curve[fIdx];
  for (let k = Math.max(0, fIdx - rad); k <= Math.min(n - 1, fIdx + rad); k++) {
    if (curve[k] > pk) pk = curve[k];
  }

  // 拍前 25ms..120ms 中位数（衡量瞬间冲击突起）
  const p0 = Math.max(0, fIdx - Math.round(0.12 * fps));
  const p1 = Math.max(p0, fIdx - Math.round(0.025 * fps));
  const preArr: number[] = [];
  for (let k = p0; k <= p1; k++) preArr.push(curve[k]);
  preArr.sort((a, b) => a - b);
  const preMed = preArr.length > 0 ? preArr[preArr.length >> 1] : 0;

  // ±0.35s 局部背景中位数
  const b0 = Math.max(0, fIdx - Math.round(0.35 * fps));
  const b1 = Math.min(n - 1, fIdx + Math.round(0.35 * fps));
  const bgArr: number[] = [];
  for (let k = b0; k <= b1; k++) bgArr.push(curve[k]);
  bgArr.sort((a, b) => a - b);
  const bgMed = bgArr.length > 0 ? bgArr[bgArr.length >> 1] : 0;

  return { pk, rel: pk - 0.85 * bgMed, pre: pk - preMed };
}

function getDifficultyProfile(level: number, allowHighChord: boolean): DifficultyProfile {
  const lv = clamp(Math.round(level), 1, 15);
  const t = (lv - 1) / 14;
  const targetNps = 0.55 * Math.pow(1.245, lv - 1);

  const binarySubdivs = lv <= 4 ? [1, 0.5] : [1, 0.5, 0.25];

  let maxChord: number;
  if (lv <= 3 && !allowHighChord) maxChord = 1;
  else if (lv <= 12 && !allowHighChord) maxChord = 2;
  else if (lv <= 12 && allowHighChord) maxChord = lv >= 9 ? 3 : 2;
  else if (lv === 13) maxChord = allowHighChord ? 4 : 3;
  else maxChord = 4;

  return {
    level: lv,
    targetNps,
    minIoiSec: clamp(0.62 * Math.pow(0.848, lv - 1), 0.055, 0.65),
    sameHandMinIoiSec: clamp(0.45 * Math.pow(0.892, lv - 1), 0.085, 0.5),
    minStepSec: lv <= 4 ? 0.22 : lv <= 8 ? 0.14 : lv <= 11 ? 0.095 : 0.065,
    binarySubdivs,
    allowEighthSubdiv: lv >= 10,
    allowTriplets: lv >= 10,
    maxChord,
    chordProb:
      lv <= 3 && !allowHighChord
        ? 0
        : Math.min(0.36, (allowHighChord ? 0.14 : 0.04) + Math.pow(t, 1.25) * (allowHighChord ? 0.24 : 0.2)),
    xSpan: 2.15 + t * 0.25,
    ySpan: 1.32 + t * 0.18,
    handMaxSpeed: 6.5 + Math.pow(t, 1.1) * 9.5,
    slideMaxNodes: lv <= 5 ? 2 : lv <= 10 ? 3 : 4,
  };
}

function resolveDifficultyLevel(features: HpssFrameFeatures, baseBpm: number): number {
  // 自动难度打分器温和偏向新手与中等节奏体验：常规歌曲自然落在 Lv.4–Lv.8，仅极高速高密曲目才会接近 Lv.10+（不设生硬封顶）
  const activeFrames = features.rms.reduce((acc, v) => acc + (v > Math.max(0.004, features.medianRms * 0.45) ? 1 : 0), 0);
  const activeRatio = features.rms.length > 0 ? activeFrames / features.rms.length : 1;
  const effectiveRate = features.avgOnsetRate * (0.45 + 0.55 * activeRatio);
  const npsGuess = 0.55 + effectiveRate * 0.56;
  const expLv = 1 + Math.log(npsGuess / 0.55) / Math.log(1.245);
  const bpmAdj = (baseBpm - 135) * 0.01;
  return clamp(Math.round(expLv + bpmAdj), 2, 12);
}

/**
 * 构建小节内拍点网格：优先保持 1/4 二进制律动整洁，仅当该小节 1/3 或 1/8 瞬态显著压倒 1/4 时才解锁细拍。
 */
function buildBarSlots(
  barStart: number,
  barEnd: number,
  features: HpssFrameFeatures,
  metadata: ChartMetadata,
  profile: DifficultyProfile,
): number[] {
  const evalSub = (sub: number): number => {
    let scoreSum = 0;
    let cnt = 0;
    for (let b = barStart; b < barEnd - 1e-4; b += sub) {
      const f = ((b % 1) + 1) % 1;
      if (Math.abs(f) < 0.01 || Math.abs(f - 0.5) < 0.01) continue;
      if (sub === 0.125 && (Math.abs(f - 0.25) < 0.01 || Math.abs(f - 0.75) < 0.01)) continue;
      const tSec = beatToSecondsMultiBpm(b, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
      const fIdx = clamp(Math.round((tSec - features.startSec) * features.fps), 0, features.rms.length - 1);
      scoreSum += features.hMelSf[fIdx] + features.pSnareFlux[fIdx];
      cnt++;
    }
    return cnt > 0 ? scoreSum / cnt : 0;
  };

  let subdivs = [...profile.binarySubdivs];
  const barSec = Math.max(
    0.2,
    beatToSecondsMultiBpm(barEnd, metadata.bpm, metadata.offset || 0, metadata.bpmlist) -
      beatToSecondsMultiBpm(barStart, metadata.bpm, metadata.offset || 0, metadata.bpmlist),
  );
  const beatDurSec = barSec / Math.max(0.5, barEnd - barStart);
  const canQuarter = beatDurSec * 0.25 >= profile.minStepSec;
  const canEighth = beatDurSec * 0.125 >= profile.minStepSec;

  if (!canQuarter) {
    subdivs = [1, 0.5];
  } else if (features.rms.length > 0) {
    const binScore = evalSub(0.25);
    if (profile.allowTriplets && beatDurSec / 3 >= profile.minStepSec) {
      const tripScore = evalSub(1 / 3);
      if (tripScore > binScore * 1.35 && tripScore > 0.02) {
        subdivs = [1, 1 / 3];
      }
    }
    if (profile.allowEighthSubdiv && canEighth && subdivs.includes(0.25)) {
      const eighthScore = evalSub(0.125);
      // 高难度（Lv.10+）在慢/中速曲目中开放 1/8 细分，以物理耗时 >= minStepSec 保证可达
      if (eighthScore > binScore * 1.05 || (profile.level >= 11 && evalSub(1) > 0.01)) {
        subdivs = [1, 0.5, 0.25, 0.125];
      }
    }
  }

  const slots = new Set<number>();
  for (const sub of subdivs) {
    const steps = Math.max(1, Math.round((barEnd - barStart) / sub));
    for (let s = 0; s <= steps; s++) {
      const b = Math.round((barStart + s * sub) * 1000) / 1000;
      if (b >= barStart - 1e-4 && b <= barEnd + 1e-4) {
        slots.add(b);
      }
    }
  }
  return Array.from(slots).sort((a, b) => a - b);
}

function estimateHarmonicSustain(
  beat: number,
  fIdx: number,
  features: HpssFrameFeatures,
  metadata: ChartMetadata,
  medianFlux: number,
): { sustainRatio: number; sustainBeats: number } {
  if (features.rms.length === 0) return { sustainRatio: 0, sustainBeats: 0 };
  const settledIdx = clamp(fIdx + Math.round(0.08 * features.fps), 0, features.rms.length - 1);
  const baseHarm = features.midEng[settledIdx];
  if (baseHarm < 0.28) return { sustainRatio: 0, sustainBeats: 0 };

  let heldBeats = 0;
  let ratioSum = 0;
  let steps = 0;
  const reattackFloor = Math.max(medianFlux * 2.1, features.hMelSf[settledIdx] * 1.4, 0.005);
  for (const probeBeat of [0.5, 0.75, 1.0, 1.5, 2.0]) {
    const pt = beatToSecondsMultiBpm(beat + probeBeat, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
    const pIdx = Math.round((pt - features.startSec) * features.fps);
    if (pIdx >= features.rms.length) break;
    const hEng = features.midEng[pIdx];
    const reattack =
      features.hMelSf[pIdx] > reattackFloor ||
      (features.pSnareFlux[pIdx] > features.pSnareFlux[settledIdx] * 1.6 && features.pSnareFlux[pIdx] > 0.006);
    const r = hEng / Math.max(1e-4, baseHarm);
    if (r >= 0.72 && !reattack) {
      heldBeats = probeBeat;
      ratioSum += r;
      steps++;
    } else {
      break;
    }
  }
  return {
    sustainRatio: steps > 0 ? ratioSum / steps : 0,
    sustainBeats: heldBeats,
  };
}

function buildTouchBurstMask(
  slots: CandidateSlot[],
  noteMix: BrainwaveNoteMix,
): Set<number> {
  const touchIndices = new Set<number>();
  if (noteMix === 'tap' || noteMix === 'slide') return touchIndices;
  if (noteMix === 'touch') {
    for (let i = 0; i < slots.length; i++) touchIndices.add(i);
    return touchIndices;
  }

  // 自动 / 均衡：只有当连续 >= 3 个音符均以高频铃音/火花为主、且旋律与低频不占主导时，才成串生成 Touch
  let i = 0;
  while (i < slots.length) {
    if (slots[i].instrument === 'high') {
      let j = i;
      while (
        j + 1 < slots.length &&
        (slots[j + 1].instrument === 'high' ||
          (j - i + 1 < 8 && slots[j + 1].beat - slots[j].beat <= 0.6 && slots[j + 1].highFlux > 0.85))
      ) {
        j++;
      }
      if (j - i + 1 >= 3) {
        for (let k = i; k <= j; k++) touchIndices.add(k);
        const stayHigh = j + 1 < slots.length && slots[j + 1].instrument === 'high';
        i = stayHigh ? j + 1 : j + 3;
        continue;
      }
    }
    i++;
  }
  return touchIndices;
}

function computeWideChordPositions(
  count: number,
  xSpan: number,
  ySpan: number,
  structured: boolean,
  anchorY: number,
  rand: () => number,
): Array<{ x: number; y: number }> {
  if (count === 2) {
    const useEdge = rand() < 0.65;
    const rawHalfX = useEdge ? NOTE_X_RANGE : (0.72 + rand() * 0.28) * xSpan;
    const lx = clampX(structured ? snapToAnchor(-rawHalfX, STRUCTURED_X_L) : -rawHalfX);
    const rx = clampX(structured ? snapToAnchor(rawHalfX, STRUCTURED_X_R) : rawHalfX);
    const rawY =
      Math.abs(anchorY) < 0.55
        ? (rand() > 0.5 ? 1.0 : -1.0) * (rand() < 0.7 ? NOTE_Y_RANGE : ySpan * 0.85)
        : clampY(anchorY * 1.18);
    const yTilt = rand() < 0.45 ? (rand() > 0.5 ? 1.0 : -1.0) : 0;
    const ly = clampY(structured ? snapToAnchor(rawY - yTilt * 0.5, STRUCTURED_Y) : rawY - yTilt * 0.5);
    const ry = clampY(structured ? snapToAnchor(rawY + yTilt * 0.5, STRUCTURED_Y) : rawY + yTilt * 0.5);

    if (Math.hypot(rx - lx, ry - ly) < MIN_CHORD_DIST) {
      return [
        { x: clampX(-NOTE_X_RANGE), y: clampY(ly) },
        { x: clampX(NOTE_X_RANGE), y: clampY(ry) },
      ];
    }
    return [
      { x: lx, y: ly },
      { x: rx, y: ry },
    ];
  }

  const presets3 = [
    [
      { x: clampX(-NOTE_X_RANGE), y: clampY(-NOTE_Y_RANGE) },
      { x: 0, y: clampY(NOTE_Y_RANGE) },
      { x: clampX(NOTE_X_RANGE), y: clampY(-NOTE_Y_RANGE) },
    ],
    [
      { x: clampX(-NOTE_X_RANGE), y: clampY(0) },
      { x: clampX(0), y: clampY(-NOTE_Y_RANGE) },
      { x: clampX(NOTE_X_RANGE), y: clampY(NOTE_Y_RANGE) },
    ],
  ];
  const presets4 = [
    [
      { x: clampX(-NOTE_X_RANGE), y: clampY(NOTE_Y_RANGE) },
      { x: clampX(-NOTE_X_RANGE), y: clampY(-NOTE_Y_RANGE) },
      { x: clampX(NOTE_X_RANGE), y: clampY(NOTE_Y_RANGE) },
      { x: clampX(NOTE_X_RANGE), y: clampY(-NOTE_Y_RANGE) },
    ],
  ];
  const chosen = count === 3 ? presets3[Math.floor(rand() * presets3.length)] : presets4[0];
  return chosen.map((p) => ({
    x: clampX(structured ? p.x : p.x + (rand() - 0.5) * 0.1),
    y: clampY(structured ? p.y : p.y + (rand() - 0.5) * 0.1),
  }));
}

function pickFlowHandPosition(
  hand: HandState,
  otherHand: HandState,
  c: CandidateSlot,
  dtGlobal: number,
  dtHand: number,
  profile: DifficultyProfile,
  activePattern: Exclude<BrainwavePattern, 'auto'>,
  isStructured: boolean,
  stairStep: number,
  sameHandStreak: number,
  wasLastCenter: boolean,
  rand: () => number,
): { x: number; y: number } {
  const handAnchors = hand.side === 'L' ? STRUCTURED_X_L : STRUCTURED_X_R;
  let targetX: number;
  let targetY: number;

  if (activePattern === 'jack' && sameHandStreak > 1) {
    return { x: hand.x, y: hand.y };
  }

  const pitchShift = (c.centroid - 0.36) * 2.2;
  const handParityY = hand.y > 0.2 ? -1 : hand.y < -0.2 ? 1 : (rand() > 0.5 ? 1 : -1);
  // 分配区域：四角 (~40%) / 四边中轴 (上下边或左右边 ~45%) / 适度中心过渡 (~12%)
  const zoneRoll = rand();
  const useEdgeMid = zoneRoll < 0.42;
  const useCenterZone = !wasLastCenter && zoneRoll >= 0.42 && zoneRoll < 0.54;

  let baseY: number;
  if (useEdgeMid && Math.abs(hand.y) > 0.45 && rand() < 0.5) {
    // 左右边中线 (x≈±1.8..2.4, y=0)
    baseY = 0;
  } else if (useCenterZone) {
    baseY = (rand() - 0.5) * 0.65;
  } else {
    const preferTopBottomEdge = rand() < 0.58;
    baseY = preferTopBottomEdge
      ? handParityY * NOTE_Y_RANGE
      : handParityY * (1.0 + (Math.abs(pitchShift) % 0.5));
    if (c.isDownbeat && Math.floor(c.beat) % 2 === 0) {
      baseY = -baseY;
    }
    baseY = clamp(baseY, -NOTE_Y_RANGE, NOTE_Y_RANGE);
  }

  if (activePattern === 'stairs') {
    // 楼梯允许扫过包含中心 0 与边界 2.4 的完整横轴
    const frac = stairStep / 3; // [0.00 .. 1.00] * NOTE_X_RANGE
    const rawX = (hand.side === 'L' ? -1 : 1) * frac * NOTE_X_RANGE;
    targetX = isStructured ? snapToAnchor(rawX, handAnchors) : rawX;
    targetY = isStructured ? snapToAnchor(baseY, STRUCTURED_Y) : baseY;
  } else if (useCenterZone) {
    targetX = isStructured ? (rand() < 0.5 ? 0 : (hand.side === 'L' ? -0.6 : 0.6)) : (rand() - 0.5) * 0.8;
    targetY = isStructured ? 0 : baseY;
  } else if (useEdgeMid && baseY !== 0) {
    // 上下边中轴区 (|x|<=0.75, |y|∈[1.0, 1.5]，常用 ±1.5 极限值)
    const rawX = (hand.side === 'L' ? -1 : 1) * (rand() < 0.45 ? 0 : 0.34 * NOTE_X_RANGE);
    targetX = isStructured ? snapToAnchor(rawX, handAnchors) : rawX;
    const edgeY = (baseY >= 0 ? 1 : -1) * (rand() < 0.68 ? NOTE_Y_RANGE : 1.2);
    targetY = isStructured ? snapToAnchor(edgeY, [-1.5, -1.0, 1.0, 1.5]) : edgeY;
  } else {
    const preferEdge = (c.isDownbeat && rand() < 0.55) || c.intensity > 0.72 || baseY === 0 || rand() < 0.55;
    const edgeVal = rand() < 0.7 ? NOTE_X_RANGE : (0.85 + rand() * 0.15) * NOTE_X_RANGE;
    const fracVal = (0.55 + rand() * 0.45) * profile.xSpan;
    const rawX = (hand.side === 'L' ? -1 : 1) * (preferEdge ? edgeVal : fracVal);
    targetX = isStructured ? snapToAnchor(rawX, handAnchors) : rawX;
    targetY = isStructured
      ? snapToAnchor(baseY, OUTER_Y_ALL)
      : Math.abs(baseY) >= 1.38
        ? (baseY > 0 ? NOTE_Y_RANGE : -NOTE_Y_RANGE)
        : baseY + (rand() - 0.5) * 0.2;
  }

  const otherDist = Math.hypot(targetX - otherHand.x, targetY - otherHand.y);
  if (otherDist < 1.55 && dtGlobal < 0.65) {
    targetX = (hand.side === 'L' ? -1 : 1) * (rand() < 0.5 ? NOTE_X_RANGE : Math.max(1.8, profile.xSpan * 0.88));
    if (Math.abs(otherHand.y) > 0.4) targetY = (otherHand.y > 0 ? -1 : 1) * (rand() < 0.65 ? NOTE_Y_RANGE : 1.25);
  }

  const maxReach = profile.handMaxSpeed * Math.max(0.11, dtHand);
  const moveDist = Math.hypot(targetX - hand.x, targetY - hand.y);
  if (moveDist > maxReach && moveDist > 1e-4) {
    const r = maxReach / moveDist;
    targetX = hand.x + (targetX - hand.x) * r;
    targetY = hand.y + (targetY - hand.y) * r;
  }

  // 允许单手自然触及 0（中心与上下中边），仅在另一只手最近刚在异侧时避免交叉
  if (hand.side === 'L') targetX = clamp(targetX, -NOTE_X_RANGE, 0.15);
  else targetX = clamp(targetX, -0.15, NOTE_X_RANGE);

  // 防止连续两音停在死中心拥挤（单发点缀允许进中心，连续两拍强制推开）
  if (wasLastCenter && Math.abs(targetX) < 0.7 && Math.abs(targetY) < 0.6) {
    targetY = (hand.y >= 0 ? -1 : 1) * Math.min(NOTE_Y_RANGE, Math.max(1.0, profile.ySpan * 0.78));
  }

  return { x: clampX(targetX), y: clampY(targetY) };
}

function pickNoteColor(
  enableColor: boolean,
  useHandPalette: boolean,
  handSide: 'L' | 'R',
  instrument: InstrumentRole,
): string | undefined {
  if (!enableColor) return undefined;
  return useHandPalette ? (handSide === 'L' ? HAND_COLOR_L : HAND_COLOR_R) : VOICE_COLORS[instrument];
}

/**
 * 脑电波写谱核心（v3：2D 线性频谱 HPSS + Superflux + 主旋律/鼓点双轨分离）。
 */
export function generateBrainwaveChart(
  samples: Float32Array,
  sampleRate: number,
  metadata: ChartMetadata,
  options: BrainwaveOptions,
  onProgress?: (percent: number) => void,
): BrainwaveResult {
  let lastProgress = -1;
  const reportProgress = (pct: number) => {
    if (!onProgress) return;
    const clamped = Math.max(lastProgress, Math.min(100, Math.round(pct)));
    if (clamped > lastProgress) {
      lastProgress = clamped;
      onProgress(clamped);
    }
  };
  reportProgress(0);

  const startBeat = Math.max(0, Math.round(options.startBeat * 1000) / 1000);
  let endBeat = Math.max(startBeat + 0.5, Math.round(options.endBeat * 1000) / 1000);
  const seed =
    options.seed != null && Number.isFinite(options.seed) && options.seed >= 0
      ? Math.floor(options.seed) >>> 0
      : ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff) || 1;
  const rand = mulberry32(seed);
  const enableColor = options.enableColor !== false;
  const enableAngle = options.enableAngle === true;
  const stemMode: BrainwaveStemMode = options.stemMode ?? 'auto';

  const startSec = beatToSecondsMultiBpm(startBeat, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
  let endSec = beatToSecondsMultiBpm(endBeat, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
  if (endSec - startSec > MAX_BRAINWAVE_DURATION_SEC) {
    endSec = startSec + MAX_BRAINWAVE_DURATION_SEC;
    endBeat = Math.max(
      startBeat + 0.5,
      Math.round(secondsToBeatMultiBpm(endSec, metadata.bpm, metadata.offset || 0, metadata.bpmlist) * 1000) / 1000,
    );
  }
  const features = analyzeHpssFeatures(samples, sampleRate, startSec, endSec, reportProgress);
  reportProgress(72);

  const explicitPatterns = options.patterns.filter((p) => p !== 'auto');
  const isPatternAuto = explicitPatterns.length === 0 || options.patterns.includes('auto');
  const allowHighChord = explicitPatterns.includes('chord');

  const resolvedLv =
    options.difficulty === 'auto'
      ? resolveDifficultyLevel(features, metadata.bpm)
      : clamp(Math.round(options.difficulty), 1, 15);
  const profile = getDifficultyProfile(resolvedLv, allowHighChord);

  interface RawGridSample {
    beat: number;
    timeSec: number;
    barIdx: number;
    hPre: number;
    pRel: number;
    meRel: number;
    lePk: number;
    lePre: number;
    pkPre: number;
    pfPre: number;
    highZRaw: number;
    isPureHigh: boolean;
    hasRealDrum: boolean;
    intensity: number;
    centroid: number;
    sustainRatio: number;
    sustainBeats: number;
    isDownbeat: boolean;
    isHalfBeat: boolean;
    isOffQuarter: boolean;
    is2Beat: boolean;
  }

  const rawSamples: RawGridSample[] = [];
  const barInfo: Array<{ durSec: number; energy: number }> = [];
  let energySum = 0;
  const medianHMelSf = percentile(features.hMelSf, 0.5);

  if (features.rms.length > 0) {
    const barSize = 4;
    const totalBarsSpan = Math.max(1e-4, endBeat - startBeat);
    for (let b0 = startBeat; b0 < endBeat - 1e-4; b0 += barSize) {
      reportProgress(72 + ((b0 - startBeat) / totalBarsSpan) * 12);
      const b1 = Math.min(endBeat, b0 + barSize);
      const t0 = beatToSecondsMultiBpm(b0, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
      const t1 = beatToSecondsMultiBpm(b1, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
      const f0 = clamp(Math.floor((t0 - features.startSec) * features.fps), 0, features.rms.length - 1);
      const f1 = clamp(Math.ceil((t1 - features.startSec) * features.fps), f0, features.rms.length - 1);
      let rmsSum = 0;
      let rmsCnt = 0;
      for (let k = f0; k <= f1; k++) {
        rmsSum += features.rms[k];
        rmsCnt++;
      }
      const meanRms = rmsCnt > 0 ? rmsSum / rmsCnt : 0;
      const energy = clamp(meanRms / Math.max(1e-4, features.p85Rms), 0.15, 1.35);
      const barIdx = barInfo.length;
      barInfo.push({ durSec: Math.max(0.1, t1 - t0), energy });
      if (meanRms > 0.002) energySum += (t1 - t0) * energy;

      const barSlots = buildBarSlots(b0, b1, features, metadata, profile);
      const rad = Math.max(1, Math.round(0.022 * features.fps));

      for (const beat of barSlots) {
        const tSec = beatToSecondsMultiBpm(beat, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
        const fIdx = clamp(Math.round((tSec - features.startSec) * features.fps), 0, features.rms.length - 1);
        let maxRms = features.rms[fIdx];
        for (let k = Math.max(0, fIdx - rad); k <= Math.min(features.rms.length - 1, fIdx + rad); k++) {
          if (features.rms[k] > maxRms) maxRms = features.rms[k];
        }
        if (maxRms < 0.0022) continue;

        const sH = sampleCurveAt(features.hMelSf, fIdx, features.fps);
        const sPs = sampleCurveAt(features.pSnareFlux, fIdx, features.fps);
        const sPk = sampleCurveAt(features.pKickFlux, fIdx, features.fps);
        const sPh = sampleCurveAt(features.pHighFlux, fIdx, features.fps);
        const sLe = sampleCurveAt(features.lowEng, fIdx, features.fps);
        const sMe = sampleCurveAt(features.midEng, fIdx, features.fps);
        const sHe = sampleCurveAt(features.highEng, fIdx, features.fps);
        const sPf = sampleCurveAt(features.pFlat, fIdx, features.fps);

        const frac = ((beat % 1) + 1) % 1;
        const isDownbeat = frac < 0.02 || frac > 0.98;
        const isHalfBeat = Math.abs(frac - 0.5) < 0.02;
        const isOffQuarter = Math.abs(frac - 0.25) < 0.02 || Math.abs(frac - 0.75) < 0.02;
        const is2Beat = Math.abs(((beat % 2) + 2) % 2) < 0.02 || Math.abs((((beat % 2) + 2) % 2) - 2) < 0.02;

        const intensity = clamp(
          (maxRms - features.medianRms * 0.25) / Math.max(1e-4, features.p85Rms - features.medianRms * 0.25),
          0.08,
          1,
        );
        const { sustainRatio, sustainBeats } = estimateHarmonicSustain(beat, fIdx, features, metadata, medianHMelSf);

        const isPureHigh = sHe.pk > Math.max(sMe.pk, sLe.pk) * 1.25 && sHe.pk > 0.08;
        const hasRealDrum = !isPureHigh && ((sLe.pk > 0.1 && sLe.pre > 0.015) || sPk.pk > 0.004 || sPs.pk > 0.008);

        rawSamples.push({
          beat,
          timeSec: tSec,
          barIdx,
          hPre: sH.pre,
          pRel: sPs.rel,
          meRel: sMe.rel,
          lePk: sLe.pk,
          lePre: sLe.pre,
          pkPre: sPk.pre,
          pfPre: sPf.pre,
          highZRaw: sPh.rel,
          isPureHigh,
          hasRealDrum,
          intensity,
          centroid: features.centroid[fIdx],
          sustainRatio,
          sustainBeats,
          isDownbeat,
          isHalfBeat,
          isOffQuarter,
          is2Beat,
        });
      }
    }
  }

  // 全片 z 归一化并计算各轨无监督分轨得分（对齐 Miko Skip 实测公式）
  const zH = zNormArray(rawSamples.map((r) => r.hPre));
  const zPs = zNormArray(rawSamples.map((r) => r.pRel));
  const zMe = zNormArray(rawSamples.map((r) => r.meRel));
  const zLePk = zNormArray(rawSamples.map((r) => r.lePk));
  const zLePre = zNormArray(rawSamples.map((r) => r.lePre));
  const zPkPre = zNormArray(rawSamples.map((r) => r.pkPre));
  const zPfPre = zNormArray(rawSamples.map((r) => r.pfPre));
  const zHigh = zNormArray(rawSamples.map((r) => r.highZRaw));

  // 计算各小节局部旋律起音峰值，防止安静但音色清晰的慢段落在全局 z 归一化时被高潮碾压漏采
  const barPeakRaw = new Float32Array(barInfo.length);
  for (const r of rawSamples) {
    const rawNov = Math.max(0, r.hPre) + Math.max(0, r.pRel);
    if (rawNov > barPeakRaw[r.barIdx]) barPeakRaw[r.barIdx] = rawNov;
  }

  const allScored: CandidateSlot[] = [];
  for (let i = 0; i < rawSamples.length; i++) {
    const r = rawSamples[i];
    let melScore = 0.55 * zH[i] + 0.45 * zPs[i] - 0.25 * zMe[i] - 0.2 * zLePk[i];
    const barPeak = barPeakRaw[r.barIdx];
    const localNov = Math.max(0, r.hPre) + Math.max(0, r.pRel);
    const barEnergy = barInfo[r.barIdx]?.energy ?? 1;
    // 若所在小节偏安静，但本拍明显是该小节内突出的真实慢音符，恢复其 Pass-1 入选资格
    if (barEnergy < 0.55 && barPeak > 0.002 && localNov >= barPeak * 0.45 && (r.isDownbeat || r.isHalfBeat || localNov >= barPeak * 0.65)) {
      melScore = Math.max(melScore, 0.24 + (localNov / barPeak) * 0.35);
    }
    const drmScore = r.hasRealDrum
      ? 0.45 * zLePre[i] +
        0.3 * zPkPre[i] +
        0.25 * zPs[i] +
        0.2 * zPfPre[i] +
        (r.isDownbeat ? 0.55 : 0) +
        (r.is2Beat ? 0.5 : 0)
      : -2.0;

    let instrument: InstrumentRole = 'lead';
    if (r.sustainBeats >= 0.75 && r.sustainRatio >= 0.72) {
      instrument = 'sustain';
    } else if (r.isPureHigh || (zHigh[i] > 1.25 && zHigh[i] > Math.max(zH[i], zLePre[i]) * 1.25)) {
      // 仅纯高频占优或极端高频亮点且不被主旋律/底鼓盖过时标为 high
      instrument = 'high';
    } else if (drmScore > melScore + 0.5) {
      instrument = 'bass';
    }

    const uniScore = 0.55 * melScore + 0.45 * drmScore;
    const score = stemMode === 'melody' ? melScore : stemMode === 'drums' ? drmScore : uniScore;

    allScored.push({
      beat: r.beat,
      timeSec: r.timeSec,
      barIdx: r.barIdx,
      stem: stemMode === 'melody' ? 'melody' : stemMode === 'drums' ? 'drums' : 'combined',
      score,
      melScore,
      drmScore,
      intensity: r.intensity,
      highFlux: zHigh[i],
      centroid: r.centroid,
      sustainRatio: r.sustainRatio,
      sustainBeats: r.sustainBeats,
      instrument,
      isDownbeat: r.isDownbeat,
      isHalfBeat: r.isHalfBeat,
      isOffQuarter: r.isOffQuarter,
    });
  }

  // 按小节挑选轨内目标拍点
  const totalSec = Math.max(0.5, endSec - startSec);
  const totalBudget = Math.max(1, Math.round(totalSec * profile.targetNps));

  const selectSlotsByScore = (
    pool: CandidateSlot[],
    budget: number,
    minThreshold: number,
    stemLabel: 'melody' | 'drums' | 'combined',
    allowHighDiffFill: boolean,
  ): CandidateSlot[] => {
    const scoreOf = (c: CandidateSlot) =>
      stemLabel === 'melody' ? c.melScore : stemLabel === 'drums' ? c.drmScore : c.score;
    const allSorted = [...pool].sort((a, b) => scoreOf(b) - scoreOf(a));

    // 各小节动态上限：安静段落允许正常保留明显慢音符（不再误杀至每4拍1键），同时仍禁止 Pass-2 强塞密键；高潮段承接高密度
    const barCounts = new Int32Array(barInfo.length);
    const barCaps = barInfo.map((bar) => {
      const e = bar.energy;
      const mult =
        e < 0.45
          ? clamp(0.45 + e * 0.6, 0.45, 0.72)
          : e < 0.72
            ? 0.65 + (e - 0.45) * 1.15
            : 0.96 + (e - 0.72) * 1.5;
      const rawCap = (bar.durSec / totalSec) * budget * mult;
      const quietFloor = e < 0.45 ? 3 : 1;
      return Math.max(Math.min(quietFloor, Math.round((bar.durSec / totalSec) * budget)), Math.max(1, Math.round(rawCap)));
    });

    const out: CandidateSlot[] = [];
    // Pass 0：主旋律/综合轨在活跃小节内先保留至多 2 个间隔 >= 1.25 拍的核心重拍/强起音骨架，避免高潮段提前吃光配额导致中段断断续续
    if (stemLabel !== 'drums' && minThreshold > -10) {
      const byBar = new Map<number, CandidateSlot[]>();
      for (const c of allSorted) {
        let arr = byBar.get(c.barIdx);
        if (!arr) {
          arr = [];
          byBar.set(c.barIdx, arr);
        }
        arr.push(c);
      }
      for (let b = 0; b < barInfo.length && out.length < budget; b++) {
        if ((barInfo[b]?.energy ?? 0) < 0.26) continue;
        const cap = Math.min(barCaps[b], 2);
        const cands = byBar.get(b);
        if (!cands || cands.length === 0) continue;
        // 优先选小节内的正拍/半拍强音作为支撑骨架
        const preferred = [...cands].sort((a, d) => {
          const bonusA = (a.isDownbeat ? 0.35 : a.isHalfBeat ? 0.15 : 0) + scoreOf(a);
          const bonusD = (d.isDownbeat ? 0.35 : d.isHalfBeat ? 0.15 : 0) + scoreOf(d);
          return bonusD - bonusA;
        });
        for (const c of preferred) {
          if (out.length >= budget || barCounts[b] >= cap) break;
          if (scoreOf(c) < -0.45 && c.intensity < 0.24) continue;
          const tooCloseAnchor = out.some(
            (p) => Math.abs(p.timeSec - c.timeSec) < profile.minIoiSec || (p.barIdx === b && Math.abs(p.beat - c.beat) < 1.2),
          );
          if (!tooCloseAnchor) {
            out.push({ ...c, stem: stemLabel, score: scoreOf(c) });
            barCounts[b]++;
          }
        }
      }
    }

    // Pass 1：优先挑选真正达标的音频起音（受小节能量上限约束）
    for (const c of allSorted) {
      if (out.length >= budget) break;
      if (scoreOf(c) < minThreshold) break;
      if (barCounts[c.barIdx] >= barCaps[c.barIdx]) continue;
      const tooClose = out.some((p) => Math.abs(p.timeSec - c.timeSec) < profile.minIoiSec);
      if (!tooClose) {
        out.push({ ...c, stem: stemLabel, score: scoreOf(c) });
        barCounts[c.barIdx]++;
      }
    }
    // Pass 2：高难度（Lv.10+）或显式密度不足时，仅在能量充沛的小节与活跃拍点补足目标 NPS，绝不往安静段落硬塞音符
    if (allowHighDiffFill && out.length < budget) {
      for (const c of allSorted) {
        if (out.length >= budget) break;
        if (scoreOf(c) >= minThreshold) continue;
        const barEnergy = barInfo[c.barIdx]?.energy ?? 0;
        if (barEnergy < 0.52 || c.intensity < 0.45) continue;
        if (barCounts[c.barIdx] >= barCaps[c.barIdx]) continue;
        const tooClose = out.some((p) => Math.abs(p.timeSec - c.timeSec) < profile.minIoiSec);
        if (!tooClose) {
          out.push({ ...c, stem: stemLabel, score: scoreOf(c) });
          barCounts[c.barIdx]++;
        }
      }
    }
    return out.sort((a, b) => a.beat - b.beat);
  };

  reportProgress(88);
  const allowFill = profile.level >= 10 || explicitPatterns.includes('jack') || explicitPatterns.includes('stairs');
  let selected: CandidateSlot[] = [];
  if (stemMode === 'auto') {
    const melBudget = Math.max(1, Math.round(totalBudget * 0.78));
    const drmBudget = Math.max(1, Math.round(totalBudget * 0.45));
    const melPicked = selectSlotsByScore(allScored, melBudget, 0.1, 'melody', allowFill);
    const drmPicked = selectSlotsByScore(allScored, drmBudget, 0.78, 'drums', false);

    const merged: CandidateSlot[] = [...melPicked];
    for (const d of drmPicked) {
      const sameBeatMel = melPicked.find((m) => Math.abs(m.beat - d.beat) < 0.03);
      if (sameBeatMel) {
        if (profile.maxChord >= 2) {
          merged.push(d);
        }
      } else {
        const nearAny = melPicked.some((m) => Math.abs(m.timeSec - d.timeSec) < profile.minIoiSec);
        if (!nearAny) merged.push(d);
      }
    }
    selected = merged.sort((a, b) => a.beat - b.beat || (a.stem === 'melody' ? -1 : 1));
  } else if (stemMode === 'melody') {
    selected = selectSlotsByScore(allScored, totalBudget, 0.12, 'melody', allowFill);
  } else if (stemMode === 'drums') {
    selected = selectSlotsByScore(allScored, totalBudget, 0.75, 'drums', allowFill);
  } else {
    selected = selectSlotsByScore(allScored, totalBudget, -0.05, 'combined', allowFill);
  }

  // 回退保护：如果严格阈值筛完太少但音频非静音，从最高分候选补齐最低骨架
  if (selected.length === 0 && allScored.length > 0) {
    selected = selectSlotsByScore(allScored, totalBudget, -99, stemMode === 'auto' ? 'melody' : stemMode, true);
  }

  const touchBurstSet = buildTouchBurstMask(selected, options.noteMix);

  const leftHand: HandState = {
    side: 'L',
    x: -2.0,
    y: -1.2,
    lastTimeSec: -10,
    busyUntilBeat: -Infinity,
    load: 0,
  };
  const rightHand: HandState = {
    side: 'R',
    x: 2.0,
    y: 1.2,
    lastTimeSec: -10,
    busyUntilBeat: -Infinity,
    load: 0,
  };

  const layerForStem = (stem: 'melody' | 'drums' | 'combined'): string | undefined => {
    if (stem === 'melody') return options.layerIds?.melody ?? options.layerId;
    if (stem === 'drums') return options.layerIds?.drums ?? options.layerId;
    return options.layerIds?.combined ?? options.layerId;
  };

  const notes: NoteData[] = [];
  const usedLayerRoles = new Set<'melody' | 'drums' | 'combined'>();
  let playableUsed = 0;
  let lastSingleSide: 'L' | 'R' = rand() > 0.5 ? 'L' : 'R';
  let sameHandStreak = 0;
  let stairStep = 0;
  let stairDir = rand() > 0.5 ? 1 : -1;
  let prevTimeSec = -10;
  let prevSingleBeat = -1e8;
  let wasLastCenter = false;
  let autoJackRemaining = 0;
  let noteSeq = 0;
  const nextId = () => `bw_${seed.toString(36)}_${(++noteSeq).toString(36)}`;

  // 统计同一拍上已经放置了几颗音符与 Slide 尾节点（防等效 >=3 押，保留自然的“长条尾+1个Tap”）
  const notesAtBeat = new Map<number, NoteData[]>();
  const slideTailsAtBeat = new Map<number, Array<{ x: number; y: number }>>();
  const disallowSlideTailMultiTap = profile.level < 12 && !allowHighChord;
  const registerNote = (n: NoteData, role: 'melody' | 'drums' | 'combined') => {
    usedLayerRoles.add(role);
    notes.push(n);
    const bk = Math.round(n.beat * 1000) / 1000;
    const arr = notesAtBeat.get(bk) ?? [];
    arr.push(n);
    notesAtBeat.set(bk, arr);
    if (n.type === 'slide' && n.nodes && n.nodes.length > 0) {
      const tail = n.nodes[n.nodes.length - 1];
      const tbk = Math.round(tail.beat * 1000) / 1000;
      const tailArr = slideTailsAtBeat.get(tbk) ?? [];
      tailArr.push({ x: tail.x, y: tail.y });
      slideTailsAtBeat.set(tbk, tailArr);
    }
  };

  const placeStep = Math.max(1, Math.floor(selected.length / 8));
  for (let i = 0; i < selected.length; i++) {
    if (i % placeStep === 0 && selected.length > 0) {
      reportProgress(90 + (i / selected.length) * 8);
    }
    const c = selected[i];
    const progress = clamp((c.beat - startBeat) / Math.max(0.5, endBeat - startBeat), 0, 1);
    const expectedByNow = totalBudget * progress;
    const overPace = playableUsed > expectedByNow + Math.max(4, totalBudget * 0.08);

    const bk = Math.round(c.beat * 1000) / 1000;
    const existingSameBeat = notesAtBeat.get(bk) ?? [];
    const sameBeatSlideTails = slideTailsAtBeat.get(bk) ?? [];
    const effectiveChordCount =
      existingSameBeat.length + (disallowSlideTailMultiTap ? sameBeatSlideTails.length : 0);
    if (effectiveChordCount >= profile.maxChord) continue;

    const dtGlobal = prevTimeSec > -9 ? Math.max(0.01, c.timeSec - prevTimeSec) : 0.5;
    prevTimeSec = c.timeSec;
    const decay = Math.exp(-dtGlobal / 1.4);
    leftHand.load *= decay;
    rightHand.load *= decay;

    const lBusy = c.beat < leftHand.busyUntilBeat - 0.04;
    const rBusy = c.beat < rightHand.busyUntilBeat - 0.04;
    if (lBusy && rBusy) continue;

    const isTouchBurst = touchBurstSet.has(i);
    const isStructured =
      options.regularity === 'structured'
        ? true
        : options.regularity === 'scattered'
          ? false
          : c.isDownbeat || c.isHalfBeat || c.intensity > 0.5;

    const beatGap = prevSingleBeat > -1e7 ? c.beat - prevSingleBeat : 99;
    const isContiguousPhrase = beatGap <= 0.62;
    if (!isContiguousPhrase) {
      autoJackRemaining = 0;
    }

    let activePattern: Exclude<BrainwavePattern, 'auto'>;
    if (isTouchBurst) {
      activePattern = 'stairs';
      autoJackRemaining = 0;
    } else if (!isPatternAuto) {
      // 非 auto 多选时，以连续乐句为单位或轮换配置；若是 jack 且正在连续乐句中，则一直保持同轨纵连直到休止空拍！
      if (explicitPatterns.includes('jack') && isContiguousPhrase && sameHandStreak >= 1 && existingSameBeat.length === 0 && !lBusy && !rBusy) {
        activePattern = 'jack';
      } else {
        activePattern = explicitPatterns[i % explicitPatterns.length];
      }
      if (
        explicitPatterns.includes('chord') &&
        existingSameBeat.length === 0 &&
        (c.isDownbeat || c.intensity > 0.72) &&
        !lBusy &&
        !rBusy &&
        rand() < profile.chordProb * 2.2
      ) {
        activePattern = 'chord';
      }
    } else {
      const fastStream = dtGlobal < 0.28;
      if (autoJackRemaining > 0 && isContiguousPhrase && existingSameBeat.length === 0) {
        activePattern = 'jack';
        autoJackRemaining--;
      } else if (
        existingSameBeat.length === 0 &&
        profile.maxChord >= 2 &&
        !lBusy &&
        !rBusy &&
        c.instrument !== 'sustain' &&
        (c.isDownbeat || c.intensity > 0.74) &&
        rand() < profile.chordProb
      ) {
        activePattern = 'chord';
      } else if (
        fastStream &&
        isContiguousPhrase &&
        c.timeSec - (lastSingleSide === 'L' ? leftHand.lastTimeSec : rightHand.lastTimeSec) >=
          profile.sameHandMinIoiSec * 0.72 &&
        rand() < 0.18
      ) {
        // 触发一段完整的 3~6 连真实纵连乐句，而非固定 2 纵子弹
        activePattern = 'jack';
        autoJackRemaining = 2 + Math.floor(rand() * 4); // 后续 2~5 拍合计 3~6 连纵
      } else if (fastStream && rand() < 0.45) {
        activePattern = 'stairs';
      } else {
        activePattern = 'alternate';
      }
    }

    // 多押生成（按整曲进度平滑节流额外多押，避免用光配额导致曲尾被截断；同拍已有 Slide 尾节点则不生成双 Tap 防三押）
    if (
      activePattern === 'chord' &&
      existingSameBeat.length === 0 &&
      !(disallowSlideTailMultiTap && sameBeatSlideTails.length > 0) &&
      !isTouchBurst &&
      !lBusy &&
      !rBusy &&
      profile.maxChord >= 2 &&
      (!overPace || explicitPatterns.includes('chord'))
    ) {
      let chordCount = 2;
      if (profile.maxChord >= 3 && !overPace && c.intensity > 0.84 && rand() < 0.3) {
        chordCount = profile.maxChord >= 4 && rand() < 0.22 ? 4 : 3;
      }

      const chordType: NoteType = options.noteMix === 'touch' ? 'touch' : 'tap';
      const anchorY = (c.centroid - 0.42) * 2.2 * (profile.ySpan / 1.5);
      const pts = computeWideChordPositions(
        chordCount,
        profile.xSpan,
        profile.ySpan,
        isStructured,
        anchorY,
        rand,
      );

      const useHandPalette = chordCount === 2 && (options.regularity === 'auto' || isPatternAuto);
      const lid = layerForStem(c.stem);
      for (let k = 0; k < pts.length; k++) {
        const pt = pts[k];
        const side: 'L' | 'R' = pt.x <= 0 ? 'L' : 'R';
        const angle =
          enableAngle && chordType !== 'touch'
            ? Math.round(clamp(-pt.x * 8, -22, 22))
            : undefined;
        const color = pickNoteColor(enableColor, useHandPalette, side, c.instrument);
        registerNote(
          {
            id: nextId(),
            beat: c.beat,
            x: pt.x,
            y: pt.y,
            type: chordType,
            ...(color ? { color } : {}),
            ...(angle ? { angle } : {}),
            ...(lid ? { layerId: lid } : {}),
          },
          c.stem,
        );
      }

      const leftPt = pts.reduce((a, b) => (a.x <= b.x ? a : b));
      const rightPt = pts.reduce((a, b) => (a.x >= b.x ? a : b));
      leftHand.x = leftPt.x;
      leftHand.y = leftPt.y;
      leftHand.lastTimeSec = c.timeSec;
      leftHand.load += 1;
      rightHand.x = rightPt.x;
      rightHand.y = rightPt.y;
      rightHand.lastTimeSec = c.timeSec;
      rightHand.load += 1;
      sameHandStreak = 0;
      prevSingleBeat = c.beat;
      wasLastCenter = false;
      playableUsed += pts.length;
      continue;
    }

    // 单音手序（若等效同时操作已满或同拍已有>=2 则跳过；若同拍已有 1 颗，强制分派到另一只手）
    if (existingSameBeat.length >= 2 || effectiveChordCount >= profile.maxChord) continue;
    let hand: HandState;
    if (existingSameBeat.length === 1) {
      const occLeft = existingSameBeat[0].x <= 0;
      if (occLeft && rBusy) continue;
      if (!occLeft && lBusy) continue;
      hand = occLeft ? rightHand : leftHand;
      sameHandStreak = 1;
    } else if (lBusy) {
      hand = rightHand;
      sameHandStreak = lastSingleSide === 'R' ? sameHandStreak + 1 : 1;
    } else if (rBusy) {
      hand = leftHand;
      sameHandStreak = lastSingleSide === 'L' ? sameHandStreak + 1 : 1;
    } else if (activePattern === 'jack') {
      // 连续纵连乐句内始终维持同一只手在同一轨；一旦中间出现空拍休止（!isContiguousPhrase），切到另一只手开启下一串纵连
      if (isContiguousPhrase && sameHandStreak >= 1) {
        hand = lastSingleSide === 'L' ? leftHand : rightHand;
        sameHandStreak++;
      } else {
        hand = lastSingleSide === 'L' ? rightHand : leftHand;
        sameHandStreak = 1;
      }
    } else {
      const otherHand = lastSingleSide === 'L' ? rightHand : leftHand;
      const curHand = lastSingleSide === 'L' ? leftHand : rightHand;
      const loadDiff = curHand.load - otherHand.load;
      if (dtGlobal < 0.38 || loadDiff >= -0.5) {
        hand = otherHand;
        sameHandStreak = 1;
      } else if (c.timeSec - curHand.lastTimeSec >= profile.sameHandMinIoiSec && loadDiff < -1.3) {
        hand = curHand;
        sameHandStreak++;
      } else {
        hand = otherHand;
        sameHandStreak = 1;
      }
    }
    lastSingleSide = hand.side;

    // 音符类型决策（持续谐波音且下一音有留白呼吸空间时出 Slide，高频成串出 Touch，主旋律/鼓点默认 Tap）
    let nextSameStemBeat = endBeat;
    for (let j = i + 1; j < selected.length; j++) {
      if (selected[j].beat > c.beat + 0.03 && selected[j].stem === c.stem) {
        nextSameStemBeat = selected[j].beat;
        break;
      }
    }
    const maxSlideRoom = Math.min(endBeat - c.beat, nextSameStemBeat - c.beat);
    let noteType: NoteType = 'tap';
    if (options.noteMix === 'tap') {
      noteType = 'tap';
    } else if (options.noteMix === 'touch') {
      noteType = 'touch';
    } else if (options.noteMix === 'slide') {
      noteType =
        Math.min(endBeat - c.beat, nextSameStemBeat - c.beat + 0.5) >= 0.5 &&
        existingSameBeat.length === 0
          ? 'slide'
          : 'tap';
    } else if (isTouchBurst && existingSameBeat.length === 0) {
      noteType = 'touch';
    } else if (
      c.stem !== 'drums' &&
      existingSameBeat.length === 0 &&
      (c.instrument === 'sustain' || (options.noteMix === 'balanced' && c.sustainRatio >= 0.72)) &&
      c.sustainBeats >= 0.5 &&
      maxSlideRoom >= 0.5
    ) {
      noteType = 'slide';
    } else {
      noteType = 'tap';
    }

    stairStep += stairDir;
    if (stairStep >= 3 || stairStep <= 0) {
      stairStep = clamp(stairStep, 0, 3);
      stairDir *= -1;
    }
    const otherHand = hand.side === 'L' ? rightHand : leftHand;
    const dtHand = Math.max(0.08, c.timeSec - hand.lastTimeSec);
    let { x: targetX, y: targetY } = pickFlowHandPosition(
      hand,
      otherHand,
      c,
      dtGlobal,
      dtHand,
      profile,
      activePattern,
      isStructured,
      stairStep,
      sameHandStreak,
      wasLastCenter,
      rand,
    );

    // 同拍已有音符时，必须保证与所有同拍音符间距 >= MIN_CHORD_DIST
    const sameBeatObstacles = [...existingSameBeat, ...sameBeatSlideTails];
    if (sameBeatObstacles.length >= 1) {
      const tooCloseToMate = sameBeatObstacles.some(
        (mate) => Math.hypot(targetX - mate.x, targetY - mate.y) < MIN_CHORD_DIST,
      );
      if (tooCloseToMate) {
        const mate = sameBeatObstacles[0];
        targetX = clampX(mate.x <= 0 ? NOTE_X_RANGE : -NOTE_X_RANGE);
        if (sameBeatObstacles.some((m) => Math.hypot(targetX - m.x, targetY - m.y) < MIN_CHORD_DIST)) {
          targetY = clampY(mate.y >= 0 ? -NOTE_Y_RANGE : NOTE_Y_RANGE);
        }
        if (sameBeatObstacles.some((m) => Math.hypot(targetX - m.x, targetY - m.y) < MIN_CHORD_DIST)) {
          continue;
        }
      }
    }

    // 配色：自动分轨时也可按左右手或声部分色；分轨时鼓点可带明显色调区分
    const useHandPalette = !isTouchBurst && c.stem !== 'drums' && (dtGlobal < 0.34 || activePattern === 'alternate');
    const color = pickNoteColor(
      enableColor,
      useHandPalette,
      hand.side,
      c.stem === 'drums' ? 'bass' : isTouchBurst ? 'high' : noteType === 'slide' ? 'sustain' : c.instrument,
    );
    const lid = layerForStem(c.stem);

    if (noteType === 'slide') {
      const desiredSpan = clamp(Math.round(c.sustainBeats * 2) / 2, 0.5, 2.0);
      const span = Math.min(maxSlideRoom, desiredSpan);
      const maxMidNodes = overPace ? 0 : Math.max(0, profile.slideMaxNodes - 1);
      const nodes: SlideNodeData[] = [];

      const minX = hand.side === 'L' ? -NOTE_X_RANGE : 0.3;
      const maxX = hand.side === 'L' ? -0.3 : NOTE_X_RANGE;
      const driftX = (targetX < (minX + maxX) * 0.5 ? 1 : -1) * (0.65 + rand() * 1.1);
      const endX = clampX(clamp(targetX + driftX, minX, maxX));
      const endY = clampY(targetY + (targetY > 0 ? -1 : 1) * (0.55 + rand() * 1.0));
      const easings: EasingType[] = ['linear', 'sine-in', 'sine-out', 'sine-io'];
      const headEasing = easings[Math.floor(rand() * easings.length)];

      // 仅在 Slide 内部真正有音高变化或打击起音的拍点放置中间节点（不再盲目每半拍硬插节点）
      const midBeats: number[] = [];
      if (maxMidNodes > 0 && features.rms.length > 0 && span >= 0.75) {
        const fluxThreshold = Math.max(medianHMelSf * 1.9, 0.008);
        let lastMidBeat = c.beat;
        for (let bProbe = c.beat + 0.25; bProbe <= c.beat + span - 0.25 + 1e-4; bProbe += 0.25) {
          if (midBeats.length >= maxMidNodes) break;
          if (bProbe - lastMidBeat < 0.24) continue;
          const pt = beatToSecondsMultiBpm(bProbe, metadata.bpm, metadata.offset || 0, metadata.bpmlist);
          const pIdx = clamp(Math.round((pt - features.startSec) * features.fps), 0, features.rms.length - 1);
          const sMel = sampleCurveAt(features.hMelSf, pIdx, features.fps);
          const sPerc = sampleCurveAt(features.pSnareFlux, pIdx, features.fps);
          if (sMel.pre > fluxThreshold || sPerc.rel > fluxThreshold * 1.1) {
            midBeats.push(Math.round(bProbe * 1000) / 1000);
            lastMidBeat = bProbe;
          }
        }
      }

      const nodeBeats = [...midBeats, Math.round((c.beat + span) * 1000) / 1000];
      for (let k = 0; k < nodeBeats.length; k++) {
        const nb = nodeBeats[k];
        const frac = (nb - c.beat) / Math.max(0.25, span);
        const nx = clampX(targetX + (endX - targetX) * frac);
        const ny = clampY(targetY + (endY - targetY) * frac);
        const segAngle = enableAngle
          ? Math.round(clamp(((endX - targetX) / Math.max(0.5, span)) * 12, -30, 30))
          : undefined;
        nodes.push({
          beat: nb,
          x: nx,
          y: ny,
          ...(segAngle ? { angle: segAngle } : {}),
        });
      }

      const headAngle = enableAngle
        ? Math.round(clamp((endX - targetX) * 14, -30, 30))
        : undefined;

      registerNote(
        {
          id: nextId(),
          beat: c.beat,
          x: targetX,
          y: targetY,
          type: 'slide',
          easing: headEasing,
          nodes,
          ...(color ? { color } : {}),
          ...(headAngle ? { angle: headAngle } : {}),
          ...(lid ? { layerId: lid } : {}),
        },
        c.stem,
      );

      hand.x = endX;
      hand.y = endY;
      hand.lastTimeSec = beatToSecondsMultiBpm(
        nodes[nodes.length - 1].beat,
        metadata.bpm,
        metadata.offset || 0,
        metadata.bpmlist,
      );
      hand.busyUntilBeat = nodes[nodes.length - 1].beat + 0.12;
      hand.load += 1 + nodes.length * 0.35;
      prevSingleBeat = nodes[nodes.length - 1].beat;
      wasLastCenter = false;
      playableUsed += 1 + nodes.length;
      continue;
    }

    const moveDx = targetX - hand.x;
    let angle: number | undefined;
    if (enableAngle && noteType !== 'touch') {
      if (activePattern === 'stairs') {
        angle = Math.round(clamp(moveDx * 14, -35, 35));
      } else {
        angle = Math.round(clamp(-targetX * 10 + moveDx * 5, -35, 35));
      }
    }

    registerNote(
      {
        id: nextId(),
        beat: c.beat,
        x: targetX,
        y: targetY,
        type: noteType,
        ...(color ? { color } : {}),
        ...(angle ? { angle } : {}),
        ...(lid ? { layerId: lid } : {}),
      },
      c.stem,
    );

    hand.x = targetX;
    hand.y = targetY;
    hand.lastTimeSec = c.timeSec;
    hand.load += 1;
    prevSingleBeat = c.beat;
    wasLastCenter = Math.abs(targetX) < 0.7 && Math.abs(targetY) < 0.6;
    playableUsed += 1;
  }

  // 后处理：整理 Touch 分布
  // 1) 非纯 touch 模式下，先把 < 3 连的孤立零星 touch 收敛为 tap
  if (options.noteMix !== 'touch') {
    let idx = 0;
    while (idx < notes.length) {
      if (notes[idx].type === 'touch') {
        let endIdx = idx;
        while (endIdx + 1 < notes.length && notes[endIdx + 1].type === 'touch') endIdx++;
        if (endIdx - idx + 1 < 3) {
          for (let k = idx; k <= endIdx; k++) {
            notes[k].type = 'tap';
          }
        }
        idx = endIdx + 1;
      } else {
        idx++;
      }
    }
  }

  // 2) 在 auto / balanced 模式下把 Touch 占比温和控制在 ~5% 左右（<=8.5%）：
  //    - 过多时裁掉末尾多余的 Touch 段，保证稀少性；
  //    - 过少时寻找快速密集 Tap 段，转化为“Tap头 + 同坐标连续Touch”缓解高频压力或“Touch连扫模拟Slide”
  if ((options.noteMix === 'auto' || options.noteMix === 'balanced') && notes.length >= 20) {
    const targetTouch = Math.max(3, Math.round(notes.length * 0.055));
    const maxTouch = Math.max(4, Math.round(notes.length * 0.085));

    let curTouch = notes.filter((n) => n.type === 'touch').length;
    if (curTouch > maxTouch) {
      // 从后向前把超额的 touch 段转为 tap
      for (let i = notes.length - 1; i >= 0 && curTouch > maxTouch; i--) {
        if (notes[i].type === 'touch') {
          notes[i].type = 'tap';
          curTouch--;
        }
      }
      // 再次清理截断后可能残留的 <3 碎片
      let idx = 0;
      while (idx < notes.length) {
        if (notes[idx].type === 'touch') {
          let endIdx = idx;
          while (endIdx + 1 < notes.length && notes[endIdx + 1].type === 'touch') endIdx++;
          if (endIdx - idx + 1 < 3) {
            for (let k = idx; k <= endIdx; k++) notes[k].type = 'tap';
          }
          idx = endIdx + 1;
        } else {
          idx++;
        }
      }
    } else if (curTouch < Math.round(notes.length * 0.03)) {
      // 统计每个 beat 是否单押，避免破坏双押
      const beatCount = new Map<number, number>();
      const notesByBeat = new Map<number, NoteData[]>();
      for (const n of notes) {
        const bk = Math.round(n.beat * 1000) / 1000;
        beatCount.set(bk, (beatCount.get(bk) ?? 0) + 1);
        const arr = notesByBeat.get(bk) ?? [];
        arr.push(n);
        notesByBeat.set(bk, arr);
      }

      const collectTapRuns = (allowSharedBeats: boolean): Array<{ indices: number[]; avgGap: number }> => {
        const runs: Array<{ indices: number[]; avgGap: number }> = [];
        // 优先搜索纯单押连串；若曲目双押密集找不到纯单押长串，再按同层非重叠音搜索
        const maxLayerId = options.layerIds?.melody ?? options.layerIds?.combined ?? options.layerId;
        let i = 0;
        while (i < notes.length) {
          const n0 = notes[i];
          const bk0 = Math.round(n0.beat * 1000) / 1000;
          const okStart =
            n0.type === 'tap' &&
            (allowSharedBeats ? n0.layerId === maxLayerId || !options.layerIds?.drums || n0.layerId !== options.layerIds.drums : (beatCount.get(bk0) ?? 0) === 1);
          if (okStart) {
            const indices = [i];
            let lastIdx = i;
            let scan = i + 1;
            while (scan < notes.length && indices.length < 6) {
              const ns = notes[scan];
              const gap = ns.beat - notes[lastIdx].beat;
              if (gap > 0.76) break;
              if (gap > 0.03 && ns.type === 'tap') {
                const bks = Math.round(ns.beat * 1000) / 1000;
                const okStep = allowSharedBeats
                  ? ns.layerId === n0.layerId || (beatCount.get(bks) ?? 0) === 1
                  : (beatCount.get(bks) ?? 0) === 1;
                if (okStep) {
                  indices.push(scan);
                  lastIdx = scan;
                } else if (!allowSharedBeats) {
                  break;
                }
              }
              scan++;
            }
            if (indices.length >= 3) {
              const firstBeat = notes[indices[0]].beat;
              const lastBeat = notes[indices[indices.length - 1]].beat;
              runs.push({
                indices,
                avgGap: (lastBeat - firstBeat) / (indices.length - 1),
              });
              i = lastIdx + 5; // 留出间隔分散点缀，不扎堆
              continue;
            }
          }
          i++;
        }
        return runs;
      };

      let candRuns = collectTapRuns(false);
      if (candRuns.length === 0) {
        candRuns = collectTapRuns(true);
      }

      candRuns.sort((a, b) => a.avgGap - b.avgGap);
      for (const run of candRuns) {
        if (curTouch >= targetTouch) break;
        const idxList = run.indices;
        const head = notes[idxList[0]];
        const canHoldHead =
          idxList.length >= 4 &&
          rand() < 0.65 &&
          idxList.slice(1).every((ni) => {
            const target = notes[ni];
            const bk = Math.round(target.beat * 1000) / 1000;
            const mates = (notesByBeat.get(bk) ?? []).filter((m) => m !== target);
            return mates.every((m) => Math.hypot(head.x - m.x, head.y - m.y) >= MIN_CHORD_DIST);
          });
        if (canHoldHead) {
          const touchLen = Math.min(idxList.length - 1, Math.max(3, targetTouch - curTouch));
          for (let k = 1; k <= touchLen; k++) {
            const target = notes[idxList[k]];
            target.type = 'touch';
            target.x = head.x;
            target.y = head.y;
            delete target.angle;
            curTouch++;
          }
        } else {
          const touchLen = Math.min(idxList.length, Math.max(3, targetTouch - curTouch));
          if (touchLen < 3) continue;
          const sx = notes[idxList[0]].x;
          const sy = notes[idxList[0]].y;
          const ex = notes[idxList[touchLen - 1]].x;
          const ey = notes[idxList[touchLen - 1]].y;
          for (let k = 0; k < touchLen; k++) {
            const frac = touchLen > 1 ? k / (touchLen - 1) : 0;
            const target = notes[idxList[k]];
            const candX = clampX(sx + (ex - sx) * frac);
            const candY = clampY(sy + (ey - sy) * frac);
            const bk = Math.round(target.beat * 1000) / 1000;
            const mates = (notesByBeat.get(bk) ?? []).filter((m) => m !== target);
            if (mates.every((m) => Math.hypot(candX - m.x, candY - m.y) >= MIN_CHORD_DIST)) {
              target.x = candX;
              target.y = candY;
            }
            target.type = 'touch';
            delete target.angle;
            curTouch++;
          }
        }
      }
    }
  }

  const playableCount = notes.reduce((sum, n) => sum + 1 + (n.nodes?.length ?? 0), 0);
  reportProgress(100);

  return {
    notes,
    summary: {
      difficulty: resolvedLv,
      noteCount: notes.length,
      playableCount,
      startBeat,
      endBeat,
      regularityMode: options.regularity === 'auto' ? 'auto-dynamic' : options.regularity,
      noteMixMode: options.noteMix,
      stemMode,
      createdLayerRoles: Array.from(usedLayerRoles),
      seed,
    },
  };
}
