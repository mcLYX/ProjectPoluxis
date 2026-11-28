import type { ScoreFile, ScoreNote } from '../reader/types';

/**
 * Full 16-bar trance cue kept for future beginner / tutorial charts.
 *
 * It is intentionally NOT the functional fallback: the fallback is a much
 * shorter 4-bar loop. Harmony: Am / F / C / G, two bars each; builds from kick +
 * bass + pad into hats/claps, then lead and bell layers in the second half.
 */
const TUTORIAL_BARS = 16;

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
  // 16th rolling bass: root / octave / fifth. Beat 0 and beat 2 accent.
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
  return [
    note(0, ['A3', 'C4', 'E4', 'A4'], 8, 0.52, -0.12),
  ];
}

function buildArp(): ScoreNote[] {
  const pitches = ['A3', 'C4', 'E4', 'A4', 'C5', 'A4', 'E4', 'C4'];
  const notes: ScoreNote[] = [];
  for (let i = 0; i < 16; i++) {
    const accent = i % 4 === 0;
    notes.push(note(
      i * 0.25,
      pitches[i % pitches.length],
      '16n',
      accent ? 0.82 : 0.58,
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
    note(3.75, 'SN', '16n', 0.32, 0.12),
  ];
}

function buildLead(): ScoreNote[] {
  return [
    // Am
    note(0, 'E5', '4n', 0.72),
    note(1.5, 'D5', '8n', 0.62),
    note(2, 'C5', '4n', 0.7),
    note(3, 'A4', '2n', 0.65),
    note(4, 'E5', '4n', 0.74),
    note(5.5, 'G5', '8n', 0.68),
    note(6, 'A5', '2n', 0.8),
    // F
    note(8, 'F5', '4n', 0.75),
    note(9.5, 'E5', '8n', 0.64),
    note(10, 'C5', '2n', 0.7),
    // G
    note(12, 'G5', '4n', 0.78),
    note(13.5, 'F5', '8n', 0.66),
    note(14, 'D5', '2n', 0.7),
    // Am
    note(16, 'C6', '4n', 0.8),
    note(17.5, 'B5', '8n', 0.7),
    note(18, 'A5', '2n', 0.75),
    note(20, 'G5', '4n', 0.72),
    note(21.5, 'E5', '8n', 0.64),
    note(22, 'D5', '2n', 0.68),
    // F
    note(24, 'F5', '4n', 0.75),
    note(25.5, 'A5', '8n', 0.7),
    note(26, 'C6', '2n', 0.8),
    // G
    note(28, 'G5', '4n', 0.78),
    note(29.5, 'B5', '8n', 0.72),
    note(30, 'D6', '2n', 0.82),
  ];
}

function buildBellSpark(): ScoreNote[] {
  return [
    note(0.5, 'A5', '8n', 0.46, -0.35),
    note(1.5, 'C6', '8n', 0.42, 0.35),
    note(2.5, 'E6', '8n', 0.46, -0.2),
    note(3.5, 'C6', '8n', 0.4, 0.2),
  ];
}

function buildRiser(): ScoreNote[] {
  return [note(0, 'A3', 4, 0.62, 0)];
}

function buildClang(): ScoreNote[] {
  return [note(0, 'A3', '4n', 0.5, 0)];
}

export function getTutorialTranceScore(bpm = 120): ScoreFile {
  const safeBpm = Math.max(20, Math.min(400, Number.isFinite(bpm) ? bpm : 120));
  const cacheKey = String(Math.round(safeBpm * 10) / 10);
  const cached = tutorialCache[cacheKey];
  if (cached) return cached;

  const transposes = [0, -4, 3, -2, 0, -4, 3, -2];
  const arrangement = (bar: number, transpose: number, repeat: number, velocityScale = 1) => ({
    bar,
    pattern: 'kick',
    transpose,
    repeat,
    velocityScale,
  });

  const bass = transposes.map((t, i) =>
    arrangement(1 + i * 2, t, 2, i < 4 ? 0.95 : 1.0));
  const pads = transposes.map((t, i) =>
    arrangement(1 + i * 2, t, 1, i < 4 ? 0.9 : 0.95));
  const choir = transposes.slice(4).map((t, i) =>
    arrangement(9 + i * 2, t, 1, 0.68));
  const arp = [
    arrangement(3, -4, 2, 0.78),
    arrangement(5, 3, 2, 0.8),
    arrangement(7, -2, 2, 0.82),
    ...transposes.slice(4).map((t, i) => arrangement(9 + i * 2, t, 2, 1.0)),
  ];
  const bells = transposes.slice(4).map((t, i) =>
    arrangement(9 + i * 2, t, 2, 0.62));

  const score: ScoreFile = {
    formatVersion: '1.0',
    meta: {
      title: 'Poluxis Tutorial Trance',
      subtitle: '通用 16 小节 trance 兜底循环',
      composer: 'WebAudio Procedural Engine',
      bpm: safeBpm,
      timeSignature: [4, 4],
      keySignature: 'A Minor',
      totalBars: TUTORIAL_BARS,
      theme: 'tutorial-trance',
    },
    sections: [
      {
        id: 'intro',
        name: '01. Pulse Intro',
        zhName: '脉冲引入',
        startBar: 1,
        endBar: 4,
        description: '底鼓与滚动贝斯确立每小节第一拍重音，铺底和声进入。',
      },
      {
        id: 'groove',
        name: '02. Neon Groove',
        zhName: '霓虹律动',
        startBar: 5,
        endBar: 8,
        description: '反拍踩镲与军鼓加入，琶音开始推进。',
      },
      {
        id: 'lift',
        name: '03. Crystal Lift',
        zhName: '晶格抬升',
        startBar: 9,
        endBar: 12,
        description: '主旋律、合唱铺底与钟琴点亮，进入循环后半。',
      },
      {
        id: 'peak',
        name: '04. Trance Peak',
        zhName: '迷幻高点',
        startBar: 13,
        endBar: 16,
        description: '全声部推进，推升音效回到下一轮第一拍。',
      },
    ],
    patterns: {
      kick: {
        id: 'kick',
        bars: 1,
        notes: buildKick(),
      },
      bass: {
        id: 'bass',
        bars: 1,
        notes: buildBassRoll(),
      },
      pad: {
        id: 'pad',
        bars: 2,
        notes: buildPad(),
      },
      arp: {
        id: 'arp',
        bars: 1,
        notes: buildArp(),
      },
      hats: {
        id: 'hats',
        bars: 1,
        notes: buildHats(),
      },
      clap: {
        id: 'clap',
        bars: 1,
        notes: buildClap(),
      },
      lead: {
        id: 'lead',
        bars: 8,
        notes: buildLead(),
      },
      bell: {
        id: 'bell',
        bars: 1,
        notes: buildBellSpark(),
      },
      riser: {
        id: 'riser',
        bars: 1,
        notes: buildRiser(),
      },
      clang: {
        id: 'clang',
        bars: 1,
        notes: buildClang(),
      },
    },
    tracks: [
      {
        id: 'tutorial-kick',
        name: 'Tutorial Kick',
        voice: 'cyberKick',
        arrangements: [{ bar: 1, pattern: 'kick', repeat: TUTORIAL_BARS }],
      },
      {
        id: 'tutorial-bass',
        name: 'Tutorial Bass',
        voice: 'pulseBass',
        pan: 0,
        arrangements: bass.map((a) => ({ ...a, pattern: 'bass' })),
      },
      {
        id: 'tutorial-pad',
        name: 'Tutorial Pad',
        voice: 'holoPad',
        arrangements: pads.map((a) => ({ ...a, pattern: 'pad' })),
      },
      {
        id: 'tutorial-choir',
        name: 'Tutorial Choir',
        voice: 'crystalChoir',
        pan: 0.18,
        arrangements: choir.map((a) => ({ ...a, pattern: 'pad' })),
      },
      {
        id: 'tutorial-arp',
        name: 'Tutorial Arp',
        voice: 'cyberArp',
        arrangements: arp.map((a) => ({ ...a, pattern: 'arp' })),
      },
      {
        id: 'tutorial-hats',
        name: 'Tutorial Hats',
        voice: 'neonHat',
        arrangements: [
          { bar: 5, pattern: 'hats', repeat: 4, velocityScale: 0.82 },
          { bar: 9, pattern: 'hats', repeat: 8, velocityScale: 1.0 },
        ],
      },
      {
        id: 'tutorial-clap',
        name: 'Tutorial Clap',
        voice: 'gatedSnare',
        arrangements: [
          { bar: 5, pattern: 'clap', repeat: 4, velocityScale: 0.8 },
          { bar: 13, pattern: 'clap', repeat: 4, velocityScale: 0.92 },
        ],
      },
      {
        id: 'tutorial-lead',
        name: 'Tutorial Lead',
        voice: 'neonLead',
        pan: 0.1,
        arrangements: [{ bar: 9, pattern: 'lead' }],
      },
      {
        id: 'tutorial-bell',
        name: 'Tutorial Bell',
        voice: 'glassBell',
        arrangements: bells.map((a) => ({ ...a, pattern: 'bell' })),
      },
      {
        id: 'tutorial-riser',
        name: 'Tutorial Riser',
        voice: 'cyberRiser',
        arrangements: [{ bar: 15, pattern: 'riser', velocityScale: 0.9 }],
      },
      {
        id: 'tutorial-clang',
        name: 'Tutorial Clang',
        voice: 'industrialClang',
        arrangements: [
          { bar: 1, pattern: 'clang', velocityScale: 0.72 },
          { bar: 9, pattern: 'clang', velocityScale: 0.82 },
        ],
      },
    ],
  };
  tutorialCache[cacheKey] = score;
  return score;
}

const tutorialCache: Record<string, ScoreFile> = {};
