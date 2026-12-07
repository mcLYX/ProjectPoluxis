import { describe, expect, it } from 'vitest';
import { generateBrainwaveChart } from '../brainwaveGenerator';
import { NOTE_X_RANGE, NOTE_Y_RANGE, type ChartMetadata, type NoteData } from '../../types/game';

function makeMeta(bpm = 120, offset = 0): ChartMetadata {
  return {
    title: 'Test',
    artist: 'Tester',
    difficulty: '10',
    bpm,
    offset,
    bgScheme: {
      gradientStart: '#000000',
      gradientEnd: '#111111',
      accentColor: '#22d3ee',
    },
    noteColor: '#22d3ee',
    effectToggles: {
      bloom: true,
      dynamicBackground: true,
      particles: true,
      projection: true,
      gridLines: true,
    },
  };
}

/** 生成带规律 120 BPM 鼓点与持续弦乐/旋律的合成单声道 PCM */
function makeSynthPcm(durationSec = 12, sampleRate = 22050): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  const beatSamples = Math.floor(sampleRate * 0.5); // 120 BPM = 0.5s/beat
  const eighthSamples = Math.floor(sampleRate * 0.25);

  for (let i = 0; i < len; i++) {
    const tSec = i / sampleRate;
    const posInBeat = i % beatSamples;
    const posInEighth = i % eighthSamples;
    let v = 0;
    // 强底鼓（每拍）
    if (posInBeat < 2200) {
      const env = Math.exp(-posInBeat / 550);
      v += Math.sin((2 * Math.PI * 95 * posInBeat) / sampleRate) * env * 0.72;
    }
    // 旋律起音（每半拍）
    if (posInEighth < 1400) {
      const env = Math.exp(-posInEighth / 320);
      v += Math.sin((2 * Math.PI * 1100 * posInEighth) / sampleRate) * env * 0.3;
    }
    // 偶发高频铃音连奏段（仅在第 6-8 秒集中出现，模拟乐句爆发）
    if (tSec >= 6 && tSec <= 8 && posInEighth < 900) {
      const env = Math.exp(-posInEighth / 220);
      v += Math.sin((2 * Math.PI * 4200 * posInEighth) / sampleRate) * env * 0.55;
    }
    // 持续乐句铺底（每 4 秒切换音高）
    const padFreq = Math.floor(tSec / 2) % 2 === 0 ? 330 : 440;
    v += Math.sin((2 * Math.PI * padFreq * i) / sampleRate) * 0.24;
    out[i] = Math.max(-1, Math.min(1, v));
  }
  return out;
}

/** 强持续和弦 + 低频点缀 PCM（验证 auto 模式下能产出 Slide） */
function makeSustainedPadPcm(durationSec = 10, sampleRate = 22050): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const phrase = Math.floor(t) % 2; // 每 1 秒换一次长音
    const localT = t % 1;
    const attack = Math.min(1, localT / 0.03);
    const decay = Math.exp(-localT * 0.35);
    const freq = phrase === 0 ? 392 : 523.25;
    out[i] = Math.sin(2 * Math.PI * freq * t) * attack * decay * 0.65;
  }
  return out;
}

/** 纯高频铃音连续片段 PCM（> 3.5kHz） */
function makeHighChimePcm(durationSec = 8, sampleRate = 22050): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  const eighthSamples = Math.floor(sampleRate * 0.25);
  for (let i = 0; i < len; i++) {
    const pos = i % eighthSamples;
    if (pos < 1200) {
      const env = Math.exp(-pos / 240);
      out[i] = Math.sin((2 * Math.PI * 4200 * pos) / sampleRate) * env * 0.8;
    }
  }
  return out;
}

function groupByBeat(notes: NoteData[]): Map<number, NoteData[]> {
  const map = new Map<number, NoteData[]>();
  for (const n of notes) {
    const k = Math.round(n.beat * 1000) / 1000;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(n);
  }
  return map;
}

describe('generateBrainwaveChart', () => {
  it('returns empty notes for silent audio', () => {
    const silent = new Float32Array(22050 * 4);
    const res = generateBrainwaveChart(silent, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 8,
      difficulty: 'auto',
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      layerId: 'bw-1',
    });
    expect(res.notes).toHaveLength(0);
  });

  it('generates notes strictly within [startBeat, endBeat] and valid coordinate bounds', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 4,
      endBeat: 16,
      difficulty: 9,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 42,
      layerId: 'bw-layer',
    });

    expect(res.notes.length).toBeGreaterThan(4);
    for (const n of res.notes) {
      expect(n.beat).toBeGreaterThanOrEqual(4 - 1e-4);
      expect(n.beat).toBeLessThanOrEqual(16 + 1e-4);
      expect(Math.abs(n.x)).toBeLessThanOrEqual(NOTE_X_RANGE + 1e-6);
      expect(Math.abs(n.y)).toBeLessThanOrEqual(NOTE_Y_RANGE + 1e-6);
      expect(n.layerId).toBe('bw-layer');
      for (const node of n.nodes ?? []) {
        expect(Math.abs(node.x)).toBeLessThanOrEqual(NOTE_X_RANGE + 1e-6);
        expect(Math.abs(node.y)).toBeLessThanOrEqual(NOTE_Y_RANGE + 1e-6);
      }
    }
  });

  it('follows exponential difficulty scaling and enforces <=2 simultaneous notes at Lv<=12 unless chord selected', () => {
    const pcm = makeSynthPcm(12, 22050);
    const lv4 = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 4,
      regularity: 'structured',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 7,
    });
    const lv9 = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 9,
      regularity: 'structured',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 7,
    });
    const lv12 = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 12,
      regularity: 'structured',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 7,
    });

    expect(lv9.summary.playableCount).toBeGreaterThan(lv4.summary.playableCount);
    expect(lv12.summary.playableCount).toBeGreaterThanOrEqual(lv9.summary.playableCount);

    const grouped12 = groupByBeat(lv12.notes);
    for (const arr of grouped12.values()) {
      expect(arr.length).toBeLessThanOrEqual(2);
    }
  });

  it('keeps simultaneous chord notes well separated (>= 1.35 units)', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 14,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['chord'],
      seed: 101,
    });
    const grouped = groupByBeat(res.notes);
    let chordCount = 0;
    for (const arr of grouped.values()) {
      if (arr.length < 2) continue;
      chordCount++;
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const d = Math.hypot(arr[i].x - arr[j].x, arr[i].y - arr[j].y);
          expect(d).toBeGreaterThanOrEqual(1.34);
        }
      }
    }
    expect(chordCount).toBeGreaterThan(0);
  });

  it('avoids center-hugging and maintains healthy outer spatial step distance', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 22,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 77,
    });
    const centerNotes = res.notes.filter((n) => Math.abs(n.x) < 0.7 && Math.abs(n.y) < 0.6);
    expect(centerNotes.length / res.notes.length).toBeLessThan(0.2);

    const stepDists: number[] = [];
    for (let i = 1; i < res.notes.length; i++) {
      if (Math.abs(res.notes[i].beat - res.notes[i - 1].beat) > 1e-3) {
        stepDists.push(
          Math.hypot(res.notes[i].x - res.notes[i - 1].x, res.notes[i].y - res.notes[i - 1].y),
        );
      }
    }
    stepDists.sort((a, b) => a - b);
    const medianStep = stepDists[Math.floor(stepDists.length / 2)];
    expect(medianStep).toBeGreaterThanOrEqual(1.4);
  });

  it('never scatters isolated single touch notes inside tap streams in auto mode', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 22,
      difficulty: 9,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 19,
    });
    // 若出现 touch，只能以 >=3 连串形式成段出现，绝不孤立混入 tap
    let i = 0;
    while (i < res.notes.length) {
      if (res.notes[i].type === 'touch') {
        let j = i;
        while (j + 1 < res.notes.length && res.notes[j + 1].type === 'touch') j++;
        expect(j - i + 1).toBeGreaterThanOrEqual(3);
        i = j + 1;
      } else {
        i++;
      }
    }
  });

  it('produces slides naturally on sustained harmonic audio in auto mode', () => {
    const pad = makeSustainedPadPcm(10, 22050);
    const res = generateBrainwaveChart(pad, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 18,
      difficulty: 7,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 44,
    });
    expect(res.notes.some((n) => n.type === 'slide')).toBe(true);
  });

  it('maps sustained high-frequency chime runs cohesively to touch bursts', () => {
    const chime = makeHighChimePcm(8, 22050);
    const res = generateBrainwaveChart(chime, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 14,
      difficulty: 8,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 21,
    });
    expect(res.notes.length).toBeGreaterThan(2);
    const touchCount = res.notes.filter((n) => n.type === 'touch').length;
    expect(touchCount).toBeGreaterThan(res.notes.length * 0.5);
  });

  it('balances left and right hand workload ergonomically', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['alternate', 'stairs'],
      seed: 33,
    });
    const leftCount = res.notes.filter((n) => n.x < -0.05).length;
    const rightCount = res.notes.filter((n) => n.x > 0.05).length;
    const totalLR = leftCount + rightCount;
    expect(totalLR).toBeGreaterThan(8);
    const ratio = leftCount / totalLR;
    expect(ratio).toBeGreaterThan(0.3);
    expect(ratio).toBeLessThan(0.7);
  });

  it('frequently uses extreme edge bounds (±2.4 / ±1.5) for edge notes without ever exceeding limits', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 22,
      difficulty: 9,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 77,
    });
    const edgeXCount = res.notes.filter((n) => Math.abs(Math.abs(n.x) - NOTE_X_RANGE) < 1e-3).length;
    const edgeYCount = res.notes.filter((n) => Math.abs(Math.abs(n.y) - NOTE_Y_RANGE) < 1e-3).length;
    expect(edgeXCount).toBeGreaterThan(0);
    expect(edgeYCount).toBeGreaterThan(0);
    for (const n of res.notes) {
      expect(Math.abs(n.x)).toBeLessThanOrEqual(NOTE_X_RANGE + 1e-6);
      expect(Math.abs(n.y)).toBeLessThanOrEqual(NOTE_Y_RANGE + 1e-6);
    }
  });

  it('is reproducible with same seed and varies with different seed', () => {
    const pcm = makeSynthPcm(8, 22050);
    const a = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 12,
      difficulty: 8,
      regularity: 'scattered',
      noteMix: 'balanced',
      patterns: ['stairs', 'alternate'],
      seed: 12345,
    });
    const b = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 12,
      difficulty: 8,
      regularity: 'scattered',
      noteMix: 'balanced',
      patterns: ['stairs', 'alternate'],
      seed: 12345,
    });
    const c = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 12,
      difficulty: 8,
      regularity: 'scattered',
      noteMix: 'balanced',
      patterns: ['stairs', 'alternate'],
      seed: 99999,
    });
    expect(a.notes).toEqual(b.notes);
    expect(a.notes).not.toEqual(c.notes);
  });

  it('supports note coloring and angles and allows disabling them', () => {
    const pcm = makeSynthPcm(8, 22050);
    const styled = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 14,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['stairs', 'alternate'],
      seed: 55,
      enableColor: true,
      enableAngle: true,
    });
    expect(styled.notes.some((n) => typeof n.color === 'string' && n.color.startsWith('#'))).toBe(true);
    expect(styled.notes.some((n) => typeof n.angle === 'number' && n.angle !== 0)).toBe(true);

    const plain = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 14,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['stairs', 'alternate'],
      seed: 55,
      enableColor: false,
      enableAngle: false,
    });
    expect(plain.notes.every((n) => n.color === undefined && n.angle === undefined)).toBe(true);

    // 默认关闭角度且 -1 种子时解析为合法随机正整数种子
    const defaultAngleNegSeed = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 14,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['stairs', 'alternate'],
      seed: -1,
    });
    expect(defaultAngleNegSeed.summary.seed).toBeGreaterThanOrEqual(0);
    expect(defaultAngleNegSeed.notes.every((n) => n.angle === undefined)).toBe(true);
  });

  it('generates slides when noteMix is slide', () => {
    const pcm = makeSynthPcm(10, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 16,
      difficulty: 7,
      regularity: 'auto',
      noteMix: 'slide',
      patterns: ['auto'],
      seed: 88,
    });
    expect(res.notes.some((n) => n.type === 'slide' && (n.nodes?.length ?? 0) >= 1)).toBe(true);
  });

  it('splits melody and drums into separate layers in auto stemMode and supports single stem modes', () => {
    const pcm = makeSynthPcm(12, 22050);
    const dual = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 22,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      stemMode: 'auto',
      layerIds: { combined: 'bw-c', melody: 'bw-m', drums: 'bw-d' },
      seed: 12,
    });
    expect(dual.summary.stemMode).toBe('auto');
    expect(dual.summary.createdLayerRoles).toContain('melody');
    expect(dual.summary.createdLayerRoles).toContain('drums');
    expect(dual.notes.some((n) => n.layerId === 'bw-m')).toBe(true);
    expect(dual.notes.some((n) => n.layerId === 'bw-d')).toBe(true);

    // 合并后仍严格遵守 <= 12 级无 3+ 押与宽距约束
    const grouped = groupByBeat(dual.notes);
    for (const arr of grouped.values()) {
      expect(arr.length).toBeLessThanOrEqual(2);
      if (arr.length === 2) {
        expect(Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y)).toBeGreaterThanOrEqual(1.34);
      }
    }

    const melOnly = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 16,
      difficulty: 9,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      stemMode: 'melody',
      layerIds: { combined: 'bw-c', melody: 'bw-m', drums: 'bw-d' },
      seed: 12,
    });
    expect(melOnly.notes.length).toBeGreaterThan(4);
    expect(melOnly.notes.every((n) => n.layerId === 'bw-m')).toBe(true);

    const drmOnly = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 16,
      difficulty: 9,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      stemMode: 'drums',
      layerIds: { combined: 'bw-c', melody: 'bw-m', drums: 'bw-d' },
      seed: 12,
    });
    expect(drmOnly.notes.length).toBeGreaterThan(4);
    expect(drmOnly.notes.every((n) => n.layerId === 'bw-d')).toBe(true);
  });

  it('scores auto difficulty gently into beginner-to-mid range while high manual levels scale NPS cleanly', () => {
    const pcm = makeSynthPcm(12, 22050);
    const autoMid = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 'auto',
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 11,
    });
    expect(autoMid.summary.difficulty).toBeGreaterThanOrEqual(3);
    expect(autoMid.summary.difficulty).toBeLessThanOrEqual(8);

    const lv8 = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 8,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 11,
    });
    const lv14 = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 14,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 11,
    });
    expect(lv14.summary.playableCount).toBeGreaterThan(lv8.summary.playableCount * 1.8);
  });

  it('keeps quiet sections sparse instead of stuffing filler notes even at high difficulty', () => {
    // 前 8 秒极其安静微弱，后 8 秒高能爆发
    const sr = 22050;
    const len = sr * 16;
    const dynPcm = new Float32Array(len);
    const beatS = Math.floor(sr * 0.5);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const amp = t < 8 ? 0.08 : 0.8;
      const pos = i % beatS;
      if (pos < 2200) {
        dynPcm[i] = Math.sin((2 * Math.PI * 110 * pos) / sr) * Math.exp(-pos / 500) * amp;
      }
      dynPcm[i] += Math.sin(2 * Math.PI * 440 * t) * (amp * 0.2);
    }
    const res = generateBrainwaveChart(dynPcm, sr, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 30,
      difficulty: 13,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 17,
    });
    const quietNotes = res.notes.filter((n) => n.beat < 16).length;
    const loudNotes = res.notes.filter((n) => n.beat >= 16).length;
    expect(loudNotes).toBeGreaterThan(quietNotes * 1.8);
  });

  it('sprinkles touch around ~5% (in coherent runs, never exceeding ~10%) under auto mode on busy tracks', () => {
    const pcm = makeSynthPcm(12, 22050);
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 22,
      difficulty: 11,
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 31,
    });
    const touchRatio = res.notes.filter((n) => n.type === 'touch').length / Math.max(1, res.notes.length);
    expect(touchRatio).toBeGreaterThan(0.02);
    expect(touchRatio).toBeLessThanOrEqual(0.11);
  });

  it('generates multi-hit (>=3) continuous jacks on unbroken phrases and avoids 4-corner-only placement', () => {
    const pcm = makeSynthPcm(12, 22050);
    const jackRes = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 20,
      difficulty: 10,
      regularity: 'structured',
      noteMix: 'tap',
      patterns: ['jack'],
      seed: 5,
    });
    let maxSameCoordRun = 1;
    let curRun = 1;
    for (let i = 1; i < jackRes.notes.length; i++) {
      const a = jackRes.notes[i - 1];
      const b = jackRes.notes[i];
      if (Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05 && b.beat > a.beat) {
        curRun++;
        if (curRun > maxSameCoordRun) maxSameCoordRun = curRun;
      } else {
        curRun = 1;
      }
    }
    expect(maxSameCoordRun).toBeGreaterThanOrEqual(3);

    // 验证音符不仅落在四角，也会覆盖四边与中间区域
    const edgeOrMid = jackRes.notes.filter((n) => Math.abs(n.x) < 0.45 || Math.abs(n.y) < 0.45);
    expect(edgeOrMid.length).toBeGreaterThan(0);
  });

  it('keeps slide intermediate nodes sparse (1 tail node when no inner audio hits)', () => {
    const pad = makeSustainedPadPcm(10, 22050);
    const res = generateBrainwaveChart(pad, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 18,
      difficulty: 7,
      regularity: 'auto',
      noteMix: 'slide',
      patterns: ['auto'],
      seed: 44,
    });
    const slides = res.notes.filter((n) => n.type === 'slide');
    expect(slides.length).toBeGreaterThan(0);
    expect(slides.some((s) => (s.nodes?.length ?? 0) === 1)).toBe(true);
  });

  it('preserves clear slow audible notes in quiet verses alongside loud choruses', () => {
    const sr = 22050;
    const len = 16 * sr; // 0..32 beats at 120 BPM
    const pcm = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      if (t < 8) {
        // 安静前奏：每 1 秒（每 2 拍）有 1 个清晰明显的慢音符，整体音量较低（0.16）
        const localT = t % 1;
        if (localT < 0.25) {
          const freq = Math.floor(t) % 2 === 0 ? 523.25 : 659.25;
          pcm[i] = Math.sin(2 * Math.PI * freq * localT) * Math.exp(-localT / 0.08) * 0.16;
        }
      } else {
        // 高潮副歌：高响度节奏+旋律（0.85）
        const pb = i % Math.floor(sr * 0.5);
        const pe = i % Math.floor(sr * 0.25);
        let v = Math.sin(2 * Math.PI * 330 * t) * 0.35;
        if (pb < 2200) v += Math.sin((2 * Math.PI * 95 * pb) / sr) * Math.exp(-pb / 550) * 0.72;
        if (pe < 1200) v += Math.sin((2 * Math.PI * 1320 * pe) / sr) * Math.exp(-pe / 280) * 0.45;
        pcm[i] = Math.max(-1, Math.min(1, v));
      }
    }
    const res = generateBrainwaveChart(pcm, sr, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 32,
      difficulty: 10,
      regularity: 'auto',
      noteMix: 'tap',
      patterns: ['auto'],
      seed: 21,
    });
    const quietNotes = res.notes.filter((n) => n.beat < 16);
    const loudNotes = res.notes.filter((n) => n.beat >= 16);
    expect(quietNotes.length).toBeGreaterThanOrEqual(3);
    expect(loudNotes.length).toBeGreaterThan(quietNotes.length * 1.3);
  });

  it('caps slide tail chords at 1 tap below Lv.12 (never slide tail + 2 taps) while keeping slide tail on beat', () => {
    const sr = 22050;
    const len = 12 * sr;
    const pcm = new Float32Array(len);
    const beatSamples = Math.floor(sr * 0.5);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const pb = i % beatSamples;
      // 持续长音与强拍重音交错，允许“长条尾+1个Tap”贴合重音，但禁止“长条尾+2个Tap”等效三押
      let v = Math.sin(2 * Math.PI * (Math.floor(t) % 2 === 0 ? 392 : 523.25) * t) * 0.38;
      if (pb < 1800) {
        v += Math.sin((2 * Math.PI * 95 * pb) / sr) * Math.exp(-pb / 500) * 0.55;
        v += Math.sin((2 * Math.PI * 1200 * pb) / sr) * Math.exp(-pb / 300) * 0.35;
      }
      pcm[i] = Math.max(-1, Math.min(1, v));
    }
    for (const mix of ['balanced', 'slide'] as const) {
      for (const lv of ['auto', 7, 10] as const) {
        const res = generateBrainwaveChart(pcm, sr, makeMeta(120, 0), {
          startBeat: 0,
          endBeat: 22,
          difficulty: lv,
          regularity: 'auto',
          noteMix: mix,
          patterns: ['auto'],
          seed: 55,
        });
        const slides = res.notes.filter((n) => n.type === 'slide' && (n.nodes?.length ?? 0) > 0);
        const pointNotes = res.notes.filter((n) => n.type === 'tap' || n.type === 'touch');
        expect(slides.length).toBeGreaterThan(0);
        if (res.summary.difficulty < 12) {
          for (const s of slides) {
            const tail = s.nodes![s.nodes!.length - 1];
            const coinciding = pointNotes.filter((p) => Math.abs(p.beat - tail.beat) < 0.05);
            // 至多允许长条尾 + 1 个点状音符，不允许长条尾 + >=2 Tap（等效三押）
            expect(coinciding.length).toBeLessThanOrEqual(1);
            for (const p of coinciding) {
              expect(Math.hypot(p.x - tail.x, p.y - tail.y)).toBeGreaterThanOrEqual(1.34);
            }
          }
        }
      }
    }
  });

  it('covers the full requested beat range through the finale on long multi-minute tracks', { timeout: 15000 }, () => {
    const pcm = makeSynthPcm(100, 22050); // 200 beats at 120 BPM
    const res = generateBrainwaveChart(pcm, 22050, makeMeta(120, 0), {
      startBeat: 0,
      endBeat: 200,
      difficulty: 'auto',
      regularity: 'auto',
      noteMix: 'auto',
      patterns: ['auto'],
      seed: 1337,
    });
    const lastBeat = Math.max(...res.notes.map((n) => n.beat));
    expect(lastBeat).toBeGreaterThanOrEqual(190);
  });

  it('reports monotonic 0..100 progress and caps single-pass generation to 5 minutes (300s)', () => {
    const pcm = makeSynthPcm(12, 22050);
    const seen: number[] = [];
    const res = generateBrainwaveChart(
      pcm,
      22050,
      makeMeta(120, 0),
      {
        startBeat: 0,
        endBeat: 800, // 400s @ 120 BPM > 5 min (300s = 600 beats)
        difficulty: 6,
        regularity: 'auto',
        noteMix: 'tap',
        patterns: ['auto'],
        seed: 7,
      },
      (pct) => seen.push(pct),
    );
    expect(seen.length).toBeGreaterThan(3);
    expect(seen[0]).toBe(0);
    expect(seen[seen.length - 1]).toBe(100);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    }
    expect(res.summary.endBeat).toBe(600);
  });
});
