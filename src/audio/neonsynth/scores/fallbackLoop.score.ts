import type { ScoreFile, ScoreNote } from '../reader/types';

/**
 * Short functional fallback: one 4-bar trance phrase, designed to loop
 * seamlessly. Every bar starts with an accented kick + bass root, so the
 * visual-settings audio calibration has a clear downbeat without a full song
 * arrangement around it.
 *
 * Am / F / C / G, one bar each. No intro, build, fill or riser: the last bar
 * returns directly to bar 1.
 */
const FALLBACK_BARS = 4;

function note(
  beat: number,
  pitch: string | string[],
  duration: number | string,
  velocity: number,
  pan = 0,
  variant?: string,
): ScoreNote {
  return { beat, note: pitch, duration, velocity, pan, variant };
}

function buildKick(): ScoreNote[] {
  return [
    note(0, 'KD', '4n', 1.0),
    note(1, 'KD', '4n', 0.78),
    note(2, 'KD', '4n', 0.9),
    note(3, 'KD', '4n', 0.78),
  ];
}

function buildBassRoll(): ScoreNote[] {
  const steps = [
    ['A1', 1.0], ['A2', 0.5], ['A1', 0.62], ['A2', 0.5],
    ['A1', 0.86], ['A2', 0.5], ['E2', 0.6], ['A2', 0.48],
    ['A1', 0.94], ['A2', 0.52], ['A1', 0.64], ['A2', 0.5],
    ['A1', 0.82], ['A2', 0.5], ['E2', 0.6], ['A2', 0.48],
  ] as const;
  return steps.map(([pitch, velocity], i) =>
    note(i * 0.25, pitch, '16n', velocity, i % 2 === 0 ? -0.08 : 0.08),
  );
}

function buildPad(): ScoreNote[] {
  return [note(0, ['A3', 'C4', 'E4', 'A4'], 4, 0.52, -0.12)];
}

function buildArp(): ScoreNote[] {
  const pitches = ['A3', 'C4', 'E4', 'A4', 'C5', 'A4', 'E4', 'C4'];
  const notes: ScoreNote[] = [];
  for (let i = 0; i < 16; i++) {
    notes.push(note(
      i * 0.25,
      pitches[i % pitches.length],
      '16n',
      i % 4 === 0 ? 0.8 : 0.58,
      i % 2 === 0 ? -0.3 : 0.3,
    ));
  }
  return notes;
}

function buildHats(): ScoreNote[] {
  return [
    note(0.5, 'CH', '16n', 0.5, 0.22),
    note(1.5, 'CH', '16n', 0.46, 0.22),
    note(2.5, 'CH', '16n', 0.5, 0.22),
    note(3.5, 'OH', '8n', 0.62, 0.18, 'OH'),
  ];
}

function buildClap(): ScoreNote[] {
  return [
    note(1, 'SN', '4n', 0.7, 0.05),
    note(3, 'SN', '4n', 0.78, -0.05),
  ];
}

export function getFallbackScore(bpm = 120): ScoreFile {
  const safeBpm = Math.max(20, Math.min(400, Number.isFinite(bpm) ? bpm : 120));
  const cacheKey = String(Math.round(safeBpm * 10) / 10);
  const cached = fallbackCache[cacheKey];
  if (cached) return cached;

  const chords = [0, -4, 3, -2];
  const score: ScoreFile = {
    formatVersion: '1.0',
    meta: {
      title: 'Poluxis Fallback Loop',
      subtitle: '4 小节无缝 trance 兜底段',
      composer: 'WebAudio Procedural Engine',
      bpm: safeBpm,
      timeSignature: [4, 4],
      keySignature: 'A Minor',
      totalBars: FALLBACK_BARS,
      theme: 'fallback-trance',
    },
    sections: [
      {
        id: 'loop',
        name: 'Fallback Loop',
        zhName: '兜底循环',
        startBar: 1,
        endBar: 4,
        description: 'Am–F–C–G 四小节循环，首拍重音，可直接衔接自身。',
      },
    ],
    patterns: {
      kick: { id: 'kick', bars: 1, notes: buildKick() },
      bass: { id: 'bass', bars: 1, notes: buildBassRoll() },
      pad: { id: 'pad', bars: 1, notes: buildPad() },
      arp: { id: 'arp', bars: 1, notes: buildArp() },
      hats: { id: 'hats', bars: 1, notes: buildHats() },
      clap: { id: 'clap', bars: 1, notes: buildClap() },
    },
    tracks: [
      {
        id: 'fallback-kick',
        name: 'Fallback Kick',
        voice: 'cyberKick',
        arrangements: [{ bar: 1, pattern: 'kick', repeat: FALLBACK_BARS }],
      },
      {
        id: 'fallback-bass',
        name: 'Fallback Bass',
        voice: 'pulseBass',
        arrangements: chords.map((transpose, i) => ({
          bar: 1 + i,
          pattern: 'bass',
          transpose,
          velocityScale: 0.95,
        })),
      },
      {
        id: 'fallback-pad',
        name: 'Fallback Pad',
        voice: 'holoPad',
        arrangements: chords.map((transpose, i) => ({
          bar: 1 + i,
          pattern: 'pad',
          transpose,
          velocityScale: 0.92,
        })),
      },
      {
        id: 'fallback-arp',
        name: 'Fallback Arp',
        voice: 'cyberArp',
        arrangements: chords.map((transpose, i) => ({
          bar: 1 + i,
          pattern: 'arp',
          transpose,
          velocityScale: 0.9,
        })),
      },
      {
        id: 'fallback-hats',
        name: 'Fallback Hats',
        voice: 'neonHat',
        arrangements: [{ bar: 1, pattern: 'hats', repeat: FALLBACK_BARS, velocityScale: 0.9 }],
      },
      {
        id: 'fallback-clap',
        name: 'Fallback Clap',
        voice: 'gatedSnare',
        arrangements: [{ bar: 1, pattern: 'clap', repeat: FALLBACK_BARS, velocityScale: 0.85 }],
      },
    ],
  };
  fallbackCache[cacheKey] = score;
  return score;
}

const fallbackCache: Record<string, ScoreFile> = {};
