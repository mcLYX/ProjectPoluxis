import {
  CompiledNoteEvent,
  CompiledScore,
  CompiledTempoSegment,
  ScoreBpmEvent,
  ScoreFile,
} from './types';

export const MIN_SCORE_BPM = 20;
export const MAX_SCORE_BPM = 400;

const NOTE_BASE_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const DRUM_ALIASES: Record<string, { midi: number; variant?: string }> = {
  KD: { midi: 36 },
  KICK: { midi: 36 },
  SN: { midi: 38 },
  SNARE: { midi: 38 },
  CH: { midi: 42, variant: 'CH' },
  OH: { midi: 46, variant: 'OH' },
  FX: { midi: 50 },
};

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 118;
  return Math.max(MIN_SCORE_BPM, Math.min(MAX_SCORE_BPM, bpm));
}

export function parseNoteToken(
  token: string,
  transpose = 0
): { midi: number; frequency: number; variant?: string } | null {
  const cleaned = token.trim();
  if (!cleaned || cleaned.toUpperCase() === 'REST' || cleaned === '-') {
    return null;
  }

  const drum = DRUM_ALIASES[cleaned.toUpperCase()];
  if (drum) {
    return {
      midi: drum.midi,
      frequency: midiToFrequency(drum.midi),
      variant: drum.variant,
    };
  }

  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid note notation in score: "${token}"`);
  }

  const letter = match[1].toUpperCase();
  const accidental = match[2];
  const octave = parseInt(match[3], 10);

  let semitone = NOTE_BASE_SEMITONE[letter];
  if (accidental === '#') semitone += 1;
  if (accidental === 'b') semitone -= 1;

  const midi = (octave + 1) * 12 + semitone + transpose;
  return {
    midi,
    frequency: midiToFrequency(midi),
  };
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Parses numeric beats or rhythmic notation into quarter-note beats:
 * - numbers: `0.25`, `1.5`, `1/3`
 * - measures: `'2m'`, `'1.5m'`
 * - standard note values: `'1n'`, `'2n'`, `'4n'`, `'8n'`, `'16n'`, `'32n'`, `'64n'`
 * - triplets: `'4t'` (2/3 beat), `'8t'` (1/3 beat), `'16t'` (1/6 beat), `'32t'` (1/12 beat)
 * - dotted (`.`) and double-dotted (`..`) suffixes on any of the above
 */
export function parseDurationToBeats(duration: number | string, beatsPerBar = 4): number {
  if (typeof duration === 'number') {
    return Number.isFinite(duration) ? Math.max(0.015625, duration) : 1;
  }

  let raw = duration.trim();
  let multiplier = 1;
  if (raw.endsWith('..')) {
    multiplier = 1.75;
    raw = raw.slice(0, -2);
  } else if (raw.endsWith('.')) {
    multiplier = 1.5;
    raw = raw.slice(0, -1);
  }

  const core = raw.trim();
  let beats = 1;

  if (core.endsWith('m')) {
    const measures = parseFloat(core.slice(0, -1));
    beats = (Number.isFinite(measures) && measures > 0 ? measures : 1) * beatsPerBar;
  } else if (core.endsWith('n')) {
    const denom = parseFloat(core.slice(0, -1));
    beats = Number.isFinite(denom) && denom > 0 ? 4 / denom : 1;
  } else if (core.endsWith('t')) {
    const denom = parseFloat(core.slice(0, -1));
    beats = Number.isFinite(denom) && denom > 0 ? (4 / denom) * (2 / 3) : 1 / 3;
  } else if (core.includes('/')) {
    const parts = core.split('/');
    const num = parseFloat(parts[0]);
    const den = parseFloat(parts[1]);
    beats =
      parts.length === 2 && Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0
        ? num / den
        : 1;
  } else {
    const num = parseFloat(core);
    beats = Number.isFinite(num) && num > 0 ? num : 1;
  }

  return Math.max(0.015625, beats * multiplier);
}

export function getBeatsPerBar(timeSignature?: [number, number]): number {
  if (!timeSignature || timeSignature.length < 2) return 4;
  const [num, denom] = timeSignature;
  if (!Number.isFinite(num) || !Number.isFinite(denom) || num <= 0 || denom <= 0) {
    return 4;
  }
  return num * (4 / denom);
}

export function buildTempoMap(
  baseBpm: number,
  bpmEvents: ScoreBpmEvent[] | undefined,
  beatsPerBar = 4
): CompiledTempoSegment[] {
  const initialBpm = clampBpm(baseBpm);
  const rawPoints: Array<{ beat: number; bpm: number; order: number }> = [
    { beat: 0, bpm: initialBpm, order: 0 },
  ];

  if (bpmEvents && bpmEvents.length > 0) {
    bpmEvents.forEach((ev, idx) => {
      if (!Number.isFinite(ev.bpm)) return;
      const beat =
        typeof ev.beat === 'number' && Number.isFinite(ev.beat)
          ? Math.max(0, ev.beat)
          : Math.max(0, ((ev.bar ?? 1) - 1) * beatsPerBar);
      rawPoints.push({ beat, bpm: clampBpm(ev.bpm), order: idx + 1 });
    });
  }

  rawPoints.sort((a, b) => a.beat - b.beat || a.order - b.order);

  // Deduplicate identical beat positions (keeping the latest declaration)
  const deduped: Array<{ beat: number; bpm: number }> = [];
  for (const pt of rawPoints) {
    const last = deduped[deduped.length - 1];
    if (last && Math.abs(last.beat - pt.beat) < 1e-9) {
      last.bpm = pt.bpm;
    } else {
      deduped.push({ beat: pt.beat, bpm: pt.bpm });
    }
  }

  const segments: CompiledTempoSegment[] = [];
  let accumSec = 0;
  for (let i = 0; i < deduped.length; i++) {
    const pt = deduped[i];
    if (i > 0) {
      const prev = segments[i - 1];
      accumSec += (pt.beat - prev.startBeat) * (60 / prev.bpm);
    }
    segments.push({
      startBeat: pt.beat,
      startSec: accumSec,
      bpm: pt.bpm,
    });
  }

  return segments;
}

export function beatToSec(tempoMap: CompiledTempoSegment[], beat: number): number {
  if (tempoMap.length === 0) return beat * (60 / 118);
  if (beat <= tempoMap[0].startBeat) {
    return tempoMap[0].startSec + (beat - tempoMap[0].startBeat) * (60 / tempoMap[0].bpm);
  }
  let lo = 0;
  let hi = tempoMap.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (tempoMap[mid].startBeat <= beat) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const seg = tempoMap[lo];
  return seg.startSec + (beat - seg.startBeat) * (60 / seg.bpm);
}

export function secToBeat(tempoMap: CompiledTempoSegment[], sec: number): number {
  if (tempoMap.length === 0) return sec * (118 / 60);
  if (sec <= tempoMap[0].startSec) {
    return tempoMap[0].startBeat + (sec - tempoMap[0].startSec) * (tempoMap[0].bpm / 60);
  }
  let lo = 0;
  let hi = tempoMap.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (tempoMap[mid].startSec <= sec) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const seg = tempoMap[lo];
  return seg.startBeat + (sec - seg.startSec) * (seg.bpm / 60);
}

export function getBpmAtBeat(tempoMap: CompiledTempoSegment[], beat: number): number {
  if (tempoMap.length === 0) return 118;
  let lo = 0;
  let hi = tempoMap.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (tempoMap[mid].startBeat <= beat) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return tempoMap[lo].bpm;
}

interface CompiledScoreCacheEntry {
  score: ScoreFile;
  compiled: CompiledScore;
}

/** Lite 目标内核（IE9 / TheWorld 6）没有 WeakMap，改用有上限的引用缓存。 */
const compiledScoreCache: CompiledScoreCacheEntry[] = [];
const COMPILED_SCORE_CACHE_MAX = 64;

/**
 * 按 ScoreFile 引用缓存编译结果，避免预览/查时长/播放时对同一份乐谱多次重复编译。
 */
export function getCompiledScore(score: ScoreFile): CompiledScore {
  for (const entry of compiledScoreCache) {
    if (entry.score === score) return entry.compiled;
  }
  const compiled = compileScore(score);
  compiledScoreCache.push({ score, compiled });
  if (compiledScoreCache.length > COMPILED_SCORE_CACHE_MAX) compiledScoreCache.shift();
  return compiled;
}

export function compileScore(score: ScoreFile): CompiledScore {
  const beatsPerBar = getBeatsPerBar(score.meta.timeSignature);
  const totalBars = Math.max(1, score.meta.totalBars);
  const totalBeats = totalBars * beatsPerBar;
  const tempoMap = buildTempoMap(score.meta.bpm, score.meta.bpmEvents, beatsPerBar);
  const totalDurationSec = beatToSec(tempoMap, totalBeats);

  const events: CompiledNoteEvent[] = [];
  const trackEventCounts: Record<string, number> = {};
  let nextId = 1;

  for (const track of score.tracks) {
    let count = 0;

    for (const item of track.arrangements) {
      const pattern = score.patterns[item.pattern];
      if (!pattern) {
        console.warn(`[ScoreReader] Missing pattern "${item.pattern}" on track "${track.id}"`);
        continue;
      }

      const repeats = Math.max(1, item.repeat ?? 1);
      const transpose = item.transpose ?? 0;
      const velocityScale = item.velocityScale ?? 1.0;
      const patternBeats =
        typeof pattern.beats === 'number' && Number.isFinite(pattern.beats) && pattern.beats > 0
          ? pattern.beats
          : pattern.bars * beatsPerBar;
      const anchorBeat =
        typeof item.beat === 'number' && Number.isFinite(item.beat)
          ? item.beat
          : (item.bar - 1) * beatsPerBar;

      for (let r = 0; r < repeats; r++) {
        const baseBeat = anchorBeat + r * patternBeats;

        for (const noteDef of pattern.notes) {
          const startBeat = baseBeat + noteDef.beat;
          if (startBeat < 0 || startBeat >= totalBeats) continue;

          const durationBeats = parseDurationToBeats(noteDef.duration, beatsPerBar);
          const startSec = beatToSec(tempoMap, startBeat);
          const endSec = beatToSec(tempoMap, startBeat + durationBeats);
          const durationSec = Math.max(0.01, endSec - startSec);
          const velocity = Math.max(
            0.05,
            Math.min(1.0, (noteDef.velocity ?? 0.85) * velocityScale)
          );
          const pan = noteDef.pan ?? track.pan ?? 0;

          const tokens = Array.isArray(noteDef.note) ? noteDef.note : [noteDef.note];
          for (const token of tokens) {
            const parsed = parseNoteToken(token, transpose);
            if (!parsed) continue;

            events.push({
              id: nextId++,
              trackId: track.id,
              voice: track.voice,
              startBeat,
              durationBeats,
              startSec,
              durationSec,
              midi: parsed.midi,
              frequency: parsed.frequency,
              noteName: token,
              velocity,
              pan,
              variant: noteDef.variant ?? parsed.variant,
            });
            count++;
          }
        }
      }
    }

    trackEventCounts[track.id] = count;
  }

  events.sort((a, b) => a.startBeat - b.startBeat || a.id - b.id);

  return {
    score,
    beatsPerBar,
    totalBars,
    totalBeats,
    totalDurationSec,
    tempoMap,
    events,
    trackEventCounts,
  };
}
