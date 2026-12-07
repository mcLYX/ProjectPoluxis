import { describe, expect, it } from 'vitest';
import { detectBpmFromPcm, detectBpmTimelineFromPcm } from '../bpmDetector';

const SR = 22050;

function addDrumHit(
  buf: Float32Array,
  sampleRate: number,
  timeSec: number,
  amp: number,
  freqHz: number,
  decaySec: number,
): void {
  const start = Math.floor(timeSec * sampleRate);
  const len = Math.floor(decaySec * sampleRate);
  for (let i = 0; i < len; i++) {
    const idx = start + i;
    if (idx < 0 || idx >= buf.length) break;
    const t = i / sampleRate;
    const env = Math.exp(-t / (decaySec * 0.28));
    buf[idx] += amp * env * Math.sin(2 * Math.PI * freqHz * t);
  }
}

function makeBeatTrack(
  durationSec: number,
  bpm: number,
  opts: {
    alternateAmp?: number;
    eighthHatAmp?: number;
    quietTailStartSec?: number;
  } = {},
): Float32Array {
  const pcm = new Float32Array(Math.floor(durationSec * SR));
  const beatPeriod = 60 / bpm;
  const activeEnd = opts.quietTailStartSec ?? durationSec;
  let beatIdx = 0;
  for (let t = 0.25; t < activeEnd - 0.1; t += beatPeriod) {
    const isStrong = beatIdx % 2 === 0;
    const amp = isStrong ? 0.9 : (opts.alternateAmp ?? 0.9);
    const freq = isStrong ? 90 : 150;
    addDrumHit(pcm, SR, t, amp, freq, 0.08);
    if (opts.eighthHatAmp && opts.eighthHatAmp > 0) {
      addDrumHit(pcm, SR, t + beatPeriod * 0.5, opts.eighthHatAmp, 1400, 0.03);
    }
    beatIdx++;
  }
  return pcm;
}

describe('bpmDetector', () => {
  it('resolves half-tempo ambiguity on 185 BPM alternating beats', () => {
    const pcm = makeBeatTrack(20, 185, { alternateAmp: 0.78 });
    const single = detectBpmFromPcm(pcm, SR);
    expect(Math.abs(single.bpm - 185)).toBeLessThanOrEqual(0.3);

    const tl = detectBpmTimelineFromPcm(pcm, SR);
    expect(Math.abs(tl.baseBpm - 185)).toBeLessThanOrEqual(0.3);
    expect(tl.bpmlist.length).toBe(1);
  });

  it('accurately detects 220.5 BPM without doubling past range', () => {
    const pcm = makeBeatTrack(28, 220.5, { alternateAmp: 0.8 });
    const single = detectBpmFromPcm(pcm, SR, { minBpm: 60, maxBpm: 240 });
    expect(Math.abs(single.bpm - 220.5)).toBeLessThanOrEqual(0.2);

    const tl = detectBpmTimelineFromPcm(pcm, SR, { minBpm: 65, maxBpm: 260 });
    expect(Math.abs(tl.baseBpm - 220.5)).toBeLessThanOrEqual(0.2);
    expect(tl.bpmlist.length).toBe(1);
  });

  it('doubles .5 single-BPM detections only when 2x stays within maxBpm', () => {
    const pcm = makeBeatTrack(20, 92.5, { alternateAmp: 0.9 });
    const inRange = detectBpmFromPcm(pcm, SR, { minBpm: 60, maxBpm: 240 });
    expect(inRange.bpm).toBe(185);

    const outOfRange = detectBpmFromPcm(pcm, SR, { minBpm: 60, maxBpm: 150 });
    expect(outOfRange.bpm).toBe(92.5);
  });

  it('keeps genuine 86 BPM slow beats without doubling to 172', () => {
    const pcm = makeBeatTrack(22, 86, { eighthHatAmp: 0.02 });
    // 叠加连续和弦底噪以模拟真实抒情慢歌底声（避免纯静音下极弱八分音被对数压缩过度放大）
    for (let i = 0; i < pcm.length; i++) {
      pcm[i] += 0.04 * Math.sin((2 * Math.PI * 220 * i) / SR);
    }
    const single = detectBpmFromPcm(pcm, SR);
    expect(Math.abs(single.bpm - 86)).toBeLessThanOrEqual(0.3);
  });

  it('ignores quiet ambient tail so constant-BPM timeline does not emit fake ramps', () => {
    const pcm = makeBeatTrack(42, 220.5, { alternateAmp: 0.8, quietTailStartSec: 26 });
    // 加入极微弱非周期环境底噪模拟尾奏
    for (let i = Math.floor(26 * SR); i < pcm.length; i++) {
      pcm[i] = Math.sin(i * 0.017) * 0.002 + Math.cos(i * 0.043) * 0.0015;
    }
    const tl = detectBpmTimelineFromPcm(pcm, SR);
    expect(Math.abs(tl.baseBpm - 220.5)).toBeLessThanOrEqual(0.2);
    expect(tl.bpmlist.length).toBe(1);
    expect(tl.segments[0]?.kind).toBe('constant');
  });

  it('tracks step BPM changes and continuous tempo ramps', () => {
    // 1. 阶跃变速：110 BPM -> 150 BPM
    const stepPcm = new Float32Array(Math.floor(32 * SR));
    let t = 0.2;
    while (t < 15.8) {
      addDrumHit(stepPcm, SR, t, 0.9, 95, 0.08);
      t += 60 / 110;
    }
    t = 16.0;
    while (t < 31.8) {
      addDrumHit(stepPcm, SR, t, 0.9, 105, 0.08);
      t += 60 / 150;
    }
    const stepTl = detectBpmTimelineFromPcm(stepPcm, SR);
    expect(stepTl.bpmlist.length).toBeGreaterThanOrEqual(2);
    expect(Math.abs(stepTl.bpmlist[0].bpm - 110)).toBeLessThanOrEqual(2);
    expect(Math.abs(stepTl.bpmlist[stepTl.bpmlist.length - 1].bpm - 150)).toBeLessThanOrEqual(3);

    // 2. 连续加速：100 BPM -> 150 BPM
    const rampPcm = new Float32Array(Math.floor(32 * SR));
    let rt = 0.2;
    while (rt < 31.6) {
      const ratio = Math.max(0, Math.min(1, rt / 30));
      const instBpm = 100 + 50 * ratio;
      addDrumHit(rampPcm, SR, rt, 0.9, 100, 0.07);
      rt += 60 / instBpm;
    }
    const rampTl = detectBpmTimelineFromPcm(rampPcm, SR);
    expect(rampTl.bpmlist.length).toBeGreaterThanOrEqual(3);
    expect(rampTl.bpmlist[0].bpm).toBeLessThan(115);
    expect(rampTl.bpmlist[rampTl.bpmlist.length - 1].bpm).toBeGreaterThan(135);
    // 回归校验：结果必须能通过 Web Worker postMessage 的 structuredClone（不含闭包函数）
    expect(() => structuredClone(rampTl)).not.toThrow();
  });
});
