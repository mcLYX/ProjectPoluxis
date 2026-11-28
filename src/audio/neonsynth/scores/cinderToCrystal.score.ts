import { ScoreFile, ScoreNote } from '../reader/types';

/**
 * Generates an 8x 7/8 cycle (28 quarter-note beats = 7 bars of 4/4 coordinate grid)
 * using 3+2+2 eighth-note subdivisions (0, 1.5, 2.5 inside each 3.5-beat cycle).
 */
function buildSevenEightCycles(
  cycleNotes: Array<{ offset: number; note: string | string[]; duration: number | string; velocity: number; pan?: number; variant?: string }>,
  cycles = 8
): ScoreNote[] {
  const notes: ScoreNote[] = [];
  for (let c = 0; c < cycles; c++) {
    const base = c * 3.5;
    for (const item of cycleNotes) {
      notes.push({
        beat: base + item.offset,
        note: item.note,
        duration: item.duration,
        velocity: item.velocity,
        pan: item.pan,
        variant: item.variant,
      });
    }
  }
  return notes;
}

/**
 * Generates 4x 5/4 bars (20 quarter-note beats = 5 bars of 4/4 coordinate grid).
 */
function buildFiveFourCycles(
  cycleNotes: Array<{ offset: number; note: string | string[]; duration: number | string; velocity: number; pan?: number; variant?: string }>,
  cycles = 4
): ScoreNote[] {
  const notes: ScoreNote[] = [];
  for (let c = 0; c < cycles; c++) {
    const base = c * 5;
    for (const item of cycleNotes) {
      notes.push({
        beat: base + item.offset,
        note: item.note,
        duration: item.duration,
        velocity: item.velocity,
        pan: item.pan,
        variant: item.variant,
      });
    }
  }
  return notes;
}

/**
 * Builds high-speed 184 BPM 8th/16th crystal arpeggio with 3+3+2 rhythmic accents
 * across 2 bars (8 beats).
 */
function buildCrystalArp2m(
  chord: [string, string, string, string],
  highSparkle: string
): ScoreNote[] {
  // 16 eighth-note slots across 2 bars (step = 0.5 beat) with 3+3+2 accent grouping
  const pattern: Array<{ beat: number; note: string; vel: number; pan: number; dur: string }> = [
    { beat: 0, note: chord[0], vel: 0.9, pan: -0.45, dur: '8n' },
    { beat: 0.5, note: chord[1], vel: 0.68, pan: -0.2, dur: '8n' },
    { beat: 1, note: chord[2], vel: 0.74, pan: 0.15, dur: '8n' },
    { beat: 1.5, note: chord[3], vel: 0.88, pan: 0.45, dur: '8n' },
    { beat: 2, note: chord[1], vel: 0.66, pan: 0.2, dur: '8n' },
    { beat: 2.5, note: chord[2], vel: 0.72, pan: -0.15, dur: '8n' },
    { beat: 3, note: highSparkle, vel: 0.92, pan: 0.5, dur: '8n' },
    { beat: 3.5, note: chord[2], vel: 0.68, pan: -0.35, dur: '8n' },
    { beat: 4, note: chord[0], vel: 0.88, pan: -0.45, dur: '8n' },
    { beat: 4.5, note: chord[2], vel: 0.68, pan: -0.15, dur: '8n' },
    { beat: 5, note: chord[3], vel: 0.76, pan: 0.2, dur: '8n' },
    { beat: 5.5, note: highSparkle, vel: 0.92, pan: 0.48, dur: '8n' },
    { beat: 6, note: chord[2], vel: 0.7, pan: 0.15, dur: '8n' },
    { beat: 6.5, note: chord[1], vel: 0.66, pan: -0.2, dur: '8n' },
    { beat: 7, note: chord[3], vel: 0.84, pan: -0.42, dur: '16n' },
    { beat: 7.25, note: highSparkle, vel: 0.78, pan: 0.42, dur: '16n' },
    { beat: 7.5, note: chord[2], vel: 0.72, pan: 0.0, dur: '8n' },
  ];
  return pattern.map((p) => ({
    beat: p.beat,
    note: p.note,
    duration: p.dur,
    velocity: p.vel,
    pan: p.pan,
  }));
}

/**
 * Driving high-speed 184 BPM 8th+16th push bass over 2 bars (8 beats).
 */
function buildEuphoricBass2m(root: string, fifth: string, octave: string): ScoreNote[] {
  const steps: Array<{ beat: number; note: string; dur: string; vel: number }> = [
    { beat: 0, note: root, dur: '8n', vel: 0.95 },
    { beat: 0.5, note: octave, dur: '8n', vel: 0.76 },
    { beat: 1, note: root, dur: '8n', vel: 0.82 },
    { beat: 1.5, note: octave, dur: '8n', vel: 0.84 },
    { beat: 2, note: root, dur: '8n', vel: 0.92 },
    { beat: 2.5, note: fifth, dur: '8n', vel: 0.78 },
    { beat: 3, note: octave, dur: '8n', vel: 0.88 },
    { beat: 3.5, note: root, dur: '16n', vel: 0.7 },
    { beat: 3.75, note: fifth, dur: '16n', vel: 0.76 },
    { beat: 4, note: root, dur: '8n', vel: 0.94 },
    { beat: 4.5, note: octave, dur: '8n', vel: 0.76 },
    { beat: 5, note: root, dur: '8n', vel: 0.84 },
    { beat: 5.5, note: octave, dur: '8n', vel: 0.86 },
    { beat: 6, note: fifth, dur: '8n', vel: 0.88 },
    { beat: 6.5, note: octave, dur: '8n', vel: 0.8 },
    { beat: 7, note: root, dur: '8n', vel: 0.9 },
    { beat: 7.5, note: octave, dur: '8n', vel: 0.82 },
  ];
  return steps.map((s) => ({
    beat: s.beat,
    note: s.note,
    duration: s.dur,
    velocity: s.vel,
  }));
}

/**
 * High-speed 184 BPM 4/4 hi-hat groove with crisp offbeat open hats.
 */
function buildFastHats1m(intense: boolean): ScoreNote[] {
  const notes: ScoreNote[] = [];
  for (let i = 0; i < 8; i++) {
    const beat = i * 0.5;
    const isOff = i % 2 === 1;
    const isOpen = intense && (i === 3 || i === 7);
    notes.push({
      beat,
      note: isOpen ? 'OH' : 'CH',
      duration: isOpen ? '8n' : '16n',
      velocity: isOpen ? 0.76 : isOff ? 0.68 : 0.46,
      pan: i % 2 === 0 ? -0.14 : 0.18,
    });
  }
  return notes;
}

export const cinderToCrystalScore: ScoreFile = {
  formatVersion: '1.0',
  meta: {
    title: 'Cinder to Crystal',
    subtitle: '灰烬至晶 · 磨砺 / 压迫 / 蜕变 高速不规则电子实验曲',
    composer: 'WebAudio Procedural Engine',
    bpm: 184,
    timeSignature: [4, 4],
    keySignature: 'F# Phrygian → A Major / D Lydian',
    totalBars: 100,
    theme: 'Cinder to Crystal',
  },
  sections: [
    {
      id: 'ember_forging',
      name: '01. Ember Forging',
      zhName: '磨砺 · 锻烬',
      startBar: 1,
      endBar: 16,
      description:
        '184 BPM 炽热锻造序幕：以 7/8（3+2+2）非对称锤击开场，随后切入 5/4 渐强推升与数字故障骤停。',
    },
    {
      id: 'crushing_pressure',
      name: '02. Crushing Pressure',
      zhName: '压迫 · 铁幕重压',
      startBar: 17,
      endBar: 38,
      description:
        '十小节 5/4 重低音 Reese 铁幕碾压，转入 3+3+2 复节奏酸性嘶吼，并在高频故障撕裂中陷入 1.5 拍静默悬崖。',
    },
    {
      id: 'fracture_crucible',
      name: '03. Fracture & Crucible',
      zhName: '裂变 · 淬火临界',
      startBar: 39,
      endBar: 54,
      description:
        '半速晶体微光初现随即被重低音撕碎，第 47–53 小节以 7/8 对决冲向第 54 小节的碎裂卷轴与纯白停顿。',
    },
    {
      id: 'crystal_metamorphosis',
      name: '04. Crystal Metamorphosis',
      zhName: '蜕变 · 晶耀新生',
      startBar: 55,
      endBar: 86,
      description:
        '调性破茧跃迁至 A 大调 / D 利底亚：晶耀合唱、赛博主音与酸性合成器和声齐鸣，在高速狂潮中完成终极蜕变。',
    },
    {
      id: 'prismatic_afterglow',
      name: '05. Prismatic Afterglow',
      zhName: '余晖 · 晶尘消散',
      startBar: 87,
      endBar: 100,
      description:
        '节拍缓缓退去，末尾以 7/8 记忆回响与璀璨 Amaj9 晶格和弦消融在星光余韵中。',
    },
  ],
  patterns: {
    // ==================== DRUMS (KICK / SNARE / HAT) ====================
    kick_intro_78: {
      id: 'kick_intro_78',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 0, note: 'KD', duration: '8n', velocity: 0.96 },
          { offset: 1.5, note: 'KD', duration: '8n', velocity: 0.84 },
          { offset: 2.5, note: 'KD', duration: '8n', velocity: 0.88 },
        ],
        8
      ),
    },
    kick_forge_54: {
      id: 'kick_forge_54',
      bars: 5,
      notes: [
        ...buildFiveFourCycles(
          [
            { offset: 0, note: 'KD', duration: '8n', velocity: 0.98 },
            { offset: 1.5, note: 'KD', duration: '8n', velocity: 0.86 },
            { offset: 3.0, note: 'KD', duration: '8n', velocity: 0.92 },
          ],
          3
        ),
        // Final 5/4 bar drops kick early at beat 18 (bar 16 beat 2) before silence gap at beat 63
        { beat: 15, note: 'KD', duration: '8n', velocity: 1.0 },
        { beat: 16.5, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 18.0, note: 'KD', duration: '8n', velocity: 0.96 },
      ],
    },
    kick_pressure_54: {
      id: 'kick_pressure_54',
      bars: 5,
      notes: buildFiveFourCycles(
        [
          { offset: 0, note: 'KD', duration: '8n', velocity: 1.0 },
          { offset: 1.5, note: 'KD', duration: '8n', velocity: 0.88 },
          { offset: 3.0, note: 'KD', duration: '8n', velocity: 0.95 },
          { offset: 4.5, note: 'KD', duration: '16n', velocity: 0.74 },
        ],
        4
      ),
    },
    kick_poly_4m: {
      id: 'kick_poly_4m',
      bars: 4,
      notes: [
        // 3+3+2 + 3+3+2 across 16 beats
        { beat: 0, note: 'KD', duration: '8n', velocity: 1.0 },
        { beat: 1.5, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 3, note: 'KD', duration: '8n', velocity: 0.94 },
        { beat: 4, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 5.5, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 7, note: 'KD', duration: '8n', velocity: 0.94 },
        { beat: 8, note: 'KD', duration: '8n', velocity: 1.0 },
        { beat: 9.5, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 11, note: 'KD', duration: '8n', velocity: 0.94 },
        { beat: 12, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 13.5, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 14.5, note: 'KD', duration: '16n', velocity: 0.82 },
        { beat: 15, note: 'KD', duration: '8n', velocity: 0.96 },
      ],
    },
    kick_overload_4m: {
      id: 'kick_overload_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 1, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 2, note: 'KD', duration: '8n', velocity: 0.95 },
        { beat: 3, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 4, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 5.5, note: 'KD', duration: '8n', velocity: 0.9 },
        { beat: 7, note: 'KD', duration: '8n', velocity: 0.94 },
        // Beat 8..8.5 glitch dropout, slam at 8.5, 10.5..11 dropout, slam at 11
        { beat: 8.5, note: 'KD', duration: '8n', velocity: 1.0 },
        { beat: 9.5, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 11, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 12, note: 'KD', duration: '8n', velocity: 0.96 },
        { beat: 13, note: 'KD', duration: '8n', velocity: 0.94 },
        { beat: 14, note: 'KD', duration: '8n', velocity: 1.0 },
      ],
    },
    kick_halftime_4m: {
      id: 'kick_halftime_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.95 },
        { beat: 2.5, note: 'KD', duration: '8n', velocity: 0.78 },
        { beat: 4, note: 'KD', duration: '4n', velocity: 0.92 },
        { beat: 7.5, note: 'KD', duration: '8n', velocity: 0.74 },
        { beat: 8, note: 'KD', duration: '4n', velocity: 0.95 },
        { beat: 10.5, note: 'KD', duration: '8n', velocity: 0.8 },
        { beat: 12, note: 'KD', duration: '4n', velocity: 0.92 },
      ],
    },
    kick_four_1m: {
      id: 'kick_four_1m',
      bars: 1,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.98 },
        { beat: 1, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 2, note: 'KD', duration: '4n', velocity: 0.95 },
        { beat: 3, note: 'KD', duration: '4n', velocity: 0.9 },
      ],
    },
    kick_apex_poly_4m: {
      id: 'kick_apex_poly_4m',
      bars: 4,
      notes: [
        // 3+3+3+3+4 eighth-note fireworks across bars 79-80, then 4/4 drive bars 81-82
        { beat: 0, note: 'KD', duration: '8n', velocity: 1.0 },
        { beat: 1.5, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 3, note: 'KD', duration: '8n', velocity: 0.96 },
        { beat: 4.5, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 6, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 8, note: 'KD', duration: '4n', velocity: 1.0 },
        { beat: 9, note: 'KD', duration: '4n', velocity: 0.92 },
        { beat: 10, note: 'KD', duration: '4n', velocity: 0.96 },
        { beat: 11, note: 'KD', duration: '4n', velocity: 0.92 },
        { beat: 12, note: 'KD', duration: '4n', velocity: 1.0 },
        { beat: 13, note: 'KD', duration: '4n', velocity: 0.94 },
        { beat: 14, note: 'KD', duration: '8n', velocity: 0.98 },
        { beat: 15, note: 'KD', duration: '8n', velocity: 0.92 },
        { beat: 15.5, note: 'KD', duration: '16n', velocity: 0.84 },
      ],
    },
    kick_heartbeat_2m: {
      id: 'kick_heartbeat_2m',
      bars: 2,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.84 },
        { beat: 1.5, note: 'KD', duration: '8n', velocity: 0.62 },
        { beat: 4, note: 'KD', duration: '4n', velocity: 0.8 },
      ],
    },

    snare_forge_54: {
      id: 'snare_forge_54',
      bars: 5,
      notes: [
        ...buildFiveFourCycles(
          [
            { offset: 2, note: 'SN', duration: '4n', velocity: 0.82 },
            { offset: 4, note: 'SN', duration: '8n', velocity: 0.88 },
          ],
          3
        ),
        { beat: 17, note: 'SN', duration: '8n', velocity: 0.92 },
        { beat: 17.5, note: 'SN', duration: '8n', velocity: 0.88 },
        { beat: 18, note: 'SN', duration: '16n', velocity: 0.94 },
        { beat: 18.25, note: 'SN', duration: '16n', velocity: 0.96 },
        { beat: 18.5, note: 'SN', duration: '16n', velocity: 1.0 },
      ],
    },
    snare_pressure_54: {
      id: 'snare_pressure_54',
      bars: 5,
      notes: buildFiveFourCycles(
        [
          { offset: 2, note: 'SN', duration: '4n', velocity: 0.94 },
          { offset: 4, note: 'SN', duration: '4n', velocity: 0.98 },
        ],
        4
      ),
    },
    snare_poly_4m: {
      id: 'snare_poly_4m',
      bars: 4,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.96 },
        { beat: 5, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 7, note: 'SN', duration: '4n', velocity: 0.96 },
        { beat: 9, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 11, note: 'SN', duration: '4n', velocity: 0.96 },
        { beat: 13, note: 'SN', duration: '4n', velocity: 0.94 },
        { beat: 14.75, note: 'SN', duration: '16n', velocity: 0.78 },
        { beat: 15, note: 'SN', duration: '8n', velocity: 0.98 },
        { beat: 15.5, note: 'SN', duration: '16n', velocity: 0.86 },
        { beat: 15.75, note: 'SN', duration: '16n', velocity: 0.94 },
      ],
    },
    snare_overload_4m: {
      id: 'snare_overload_4m',
      bars: 4,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.9 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.94 },
        { beat: 5, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 6.5, note: 'SN', duration: '8n', velocity: 0.85 },
        { beat: 7.5, note: 'SN', duration: '8n', velocity: 0.9 },
        { beat: 9, note: 'SN', duration: '8n', velocity: 0.94 },
        { beat: 11.5, note: 'SN', duration: '8n', velocity: 0.96 },
        { beat: 12.5, note: 'SN', duration: '16n', velocity: 0.86 },
        { beat: 13, note: 'SN', duration: '16n', velocity: 0.92 },
        { beat: 13.5, note: 'SN', duration: '16n', velocity: 0.96 },
        { beat: 14, note: 'SN', duration: '8n', velocity: 1.0 },
      ],
    },
    snare_crucible_78: {
      id: 'snare_crucible_78',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 1.5, note: 'SN', duration: '8n', velocity: 0.92 },
          { offset: 2.5, note: 'SN', duration: '8n', velocity: 0.82 },
        ],
        8
      ),
    },
    snare_backbeat_1m: {
      id: 'snare_backbeat_1m',
      bars: 1,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.94 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.98 },
      ],
    },
    snare_turnaround_1m: {
      id: 'snare_turnaround_1m',
      bars: 1,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.94 },
        { beat: 2.5, note: 'SN', duration: '8n', velocity: 0.82 },
        { beat: 3, note: 'SN', duration: '8n', velocity: 0.98 },
        { beat: 3.5, note: 'SN', duration: '16n', velocity: 0.86 },
        { beat: 3.75, note: 'SN', duration: '16n', velocity: 0.96 },
      ],
    },
    snare_apex_poly_4m: {
      id: 'snare_apex_poly_4m',
      bars: 4,
      notes: [
        { beat: 0.75, note: 'SN', duration: '8n', velocity: 0.88 },
        { beat: 2.25, note: 'SN', duration: '8n', velocity: 0.94 },
        { beat: 3.75, note: 'SN', duration: '8n', velocity: 0.9 },
        { beat: 5.25, note: 'SN', duration: '8n', velocity: 0.96 },
        { beat: 7, note: 'SN', duration: '4n', velocity: 0.98 },
        { beat: 9, note: 'SN', duration: '4n', velocity: 0.94 },
        { beat: 11, note: 'SN', duration: '4n', velocity: 0.98 },
        { beat: 13, note: 'SN', duration: '4n', velocity: 0.95 },
        { beat: 14.5, note: 'SN', duration: '16n', velocity: 0.86 },
        { beat: 15, note: 'SN', duration: '8n', velocity: 1.0 },
        { beat: 15.5, note: 'SN', duration: '16n', velocity: 0.92 },
        { beat: 15.75, note: 'SN', duration: '16n', velocity: 0.98 },
      ],
    },

    hat_78: {
      id: 'hat_78',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 0, note: 'CH', duration: '16n', velocity: 0.56, pan: -0.15 },
          { offset: 0.5, note: 'CH', duration: '16n', velocity: 0.44, pan: 0.15 },
          { offset: 1.0, note: 'CH', duration: '16n', velocity: 0.64, pan: -0.15 },
          { offset: 1.5, note: 'CH', duration: '16n', velocity: 0.58, pan: 0.18 },
          { offset: 2.0, note: 'CH', duration: '16n', velocity: 0.48, pan: -0.15 },
          { offset: 2.5, note: 'OH', duration: '8n', velocity: 0.72, pan: 0.22 },
          { offset: 3.0, note: 'CH', duration: '16n', velocity: 0.52, pan: -0.15 },
        ],
        8
      ),
    },
    hat_54: {
      id: 'hat_54',
      bars: 5,
      notes: buildFiveFourCycles(
        [
          { offset: 0, note: 'CH', duration: '16n', velocity: 0.52, pan: -0.15 },
          { offset: 0.5, note: 'CH', duration: '16n', velocity: 0.64, pan: 0.15 },
          { offset: 1.0, note: 'CH', duration: '16n', velocity: 0.48, pan: -0.15 },
          { offset: 1.5, note: 'OH', duration: '8n', velocity: 0.72, pan: 0.2 },
          { offset: 2.5, note: 'CH', duration: '16n', velocity: 0.58, pan: -0.18 },
          { offset: 3.0, note: 'CH', duration: '16n', velocity: 0.5, pan: 0.15 },
          { offset: 3.5, note: 'CH', duration: '16n', velocity: 0.66, pan: -0.15 },
          { offset: 4.5, note: 'OH', duration: '8n', velocity: 0.74, pan: 0.22 },
        ],
        4
      ),
    },
    hat_fast_light: { id: 'hat_fast_light', bars: 1, notes: buildFastHats1m(false) },
    hat_fast_full: { id: 'hat_fast_full', bars: 1, notes: buildFastHats1m(true) },

    // ==================== INDUSTRIAL CLANG (FORGING ANVIL) ====================
    clang_intro_4m: {
      id: 'clang_intro_4m',
      bars: 4,
      notes: [
        // Four 7/8 cycles (14 beats) + 2-beat resonant hammer turnaround
        { beat: 0, note: 'F#3', duration: 1.2, velocity: 0.92, pan: -0.25, variant: 'anvil' },
        { beat: 1.5, note: 'C#4', duration: 0.4, velocity: 0.72, pan: 0.28, variant: 'spark' },
        { beat: 2.5, note: 'G3', duration: 0.8, velocity: 0.82, pan: -0.1, variant: 'hammer' },
        { beat: 3.5, note: 'F#3', duration: 1.2, velocity: 0.9, pan: 0.25, variant: 'anvil' },
        { beat: 5.0, note: 'C#4', duration: 0.35, velocity: 0.7, pan: -0.28, variant: 'spark' },
        { beat: 6.0, note: 'A3', duration: 0.8, velocity: 0.8, pan: 0.12, variant: 'anvil' },
        { beat: 7.0, note: 'F#3', duration: 1.2, velocity: 0.94, pan: -0.25, variant: 'hammer' },
        { beat: 8.5, note: 'D4', duration: 0.35, velocity: 0.74, pan: 0.3, variant: 'spark' },
        { beat: 9.5, note: 'C#4', duration: 0.8, velocity: 0.84, pan: -0.12, variant: 'anvil' },
        { beat: 10.5, note: 'F#3', duration: 1.1, velocity: 0.92, pan: 0.22, variant: 'anvil' },
        { beat: 12.0, note: 'G4', duration: 0.35, velocity: 0.76, pan: -0.32, variant: 'spark' },
        { beat: 14.0, note: 'F#3', duration: 0.9, velocity: 0.96, pan: 0, variant: 'hammer' },
        { beat: 15.0, note: 'C#4', duration: 0.6, velocity: 0.82, pan: 0.18, variant: 'anvil' },
      ],
    },
    clang_drive_78: {
      id: 'clang_drive_78',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 0, note: 'F#3', duration: 0.6, velocity: 0.86, pan: -0.28, variant: 'hammer' },
          { offset: 1.5, note: 'C#4', duration: 0.35, velocity: 0.76, pan: 0.32, variant: 'anvil' },
          { offset: 2.5, note: 'G4', duration: 0.22, velocity: 0.66, pan: -0.18, variant: 'spark' },
        ],
        8
      ),
    },
    clang_pressure_54: {
      id: 'clang_pressure_54',
      bars: 5,
      notes: buildFiveFourCycles(
        [
          { offset: 0, note: 'F#3', duration: 0.75, velocity: 0.94, pan: -0.2, variant: 'hammer' },
          { offset: 3.0, note: 'G3', duration: 0.55, velocity: 0.82, pan: 0.24, variant: 'anvil' },
          { offset: 4.5, note: 'C#4', duration: 0.25, velocity: 0.74, pan: 0.36, variant: 'spark' },
        ],
        4
      ),
    },
    clang_crucible_78: {
      id: 'clang_crucible_78',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 0, note: 'F#3', duration: 0.5, velocity: 0.88, pan: -0.3, variant: 'anvil' },
          { offset: 2.0, note: 'C#4', duration: 0.3, velocity: 0.72, pan: 0.3, variant: 'spark' },
        ],
        8
      ),
    },
    clang_shatter_1m: {
      id: 'clang_shatter_1m',
      bars: 1,
      notes: [
        { beat: 0, note: 'F#3', duration: 0.9, velocity: 1.0, pan: 0, variant: 'hammer' },
        { beat: 2.0, note: 'C#4', duration: 0.55, velocity: 0.94, pan: 0.18, variant: 'anvil' },
      ],
    },

    // ==================== GLITCH STUTTER (DIGITAL TEARS & ROLLS) ====================
    glitch_sparks_4m: {
      id: 'glitch_sparks_4m',
      bars: 4,
      notes: [
        { beat: 3.0, note: 'F#5', duration: 0.35, velocity: 0.58, pan: 0.4, variant: 'burst' },
        { beat: 6.5, note: 'C#5', duration: 0.28, velocity: 0.62, pan: -0.45, variant: 'zap' },
        { beat: 10.0, note: 'G5', duration: 0.32, velocity: 0.66, pan: 0.42, variant: 'crush' },
        { beat: 13.5, note: 'F#5', duration: 0.4, velocity: 0.72, pan: -0.35, variant: 'rewind' },
      ],
    },
    glitch_78_fills: {
      id: 'glitch_78_fills',
      bars: 7,
      notes: [
        { beat: 6.25, note: 'F#5', duration: 0.65, velocity: 0.74, pan: 0.35, variant: 'burst' },
        { beat: 13.25, note: 'G5', duration: 0.65, velocity: 0.78, pan: -0.35, variant: 'crush' },
        { beat: 20.25, note: 'C#6', duration: 0.65, velocity: 0.82, pan: 0.4, variant: 'zap' },
        { beat: 27.0, note: 'F#5', duration: 0.9, velocity: 0.88, pan: 0, variant: 'rewind' },
      ],
    },
    glitch_forge_rewind_5m: {
      id: 'glitch_forge_rewind_5m',
      bars: 5,
      notes: [
        { beat: 4.25, note: 'F#5', duration: 0.55, velocity: 0.76, pan: -0.3, variant: 'crush' },
        { beat: 9.25, note: 'G5', duration: 0.55, velocity: 0.8, pan: 0.3, variant: 'burst' },
        { beat: 14.25, note: 'C#6', duration: 0.55, velocity: 0.86, pan: -0.25, variant: 'zap' },
        // Beat 62.25..63.0 rewind cut before 1-beat dead silence
        { beat: 18.25, note: 'F#5', duration: 0.75, velocity: 0.95, pan: 0, variant: 'rewind' },
      ],
    },
    glitch_pressure_54: {
      id: 'glitch_pressure_54',
      bars: 5,
      notes: [
        { beat: 4.5, note: 'F#5', duration: 0.45, velocity: 0.82, pan: 0.38, variant: 'crush' },
        { beat: 9.5, note: 'G5', duration: 0.45, velocity: 0.86, pan: -0.38, variant: 'zap' },
        { beat: 14.5, note: 'C#6', duration: 0.45, velocity: 0.88, pan: 0.35, variant: 'burst' },
        { beat: 19.25, note: 'F#5', duration: 0.7, velocity: 0.92, pan: 0, variant: 'rewind' },
      ],
    },
    glitch_overload_4m: {
      id: 'glitch_overload_4m',
      bars: 4,
      notes: [
        { beat: 3.5, note: 'F#5', duration: 0.42, velocity: 0.82, pan: -0.4, variant: 'burst' },
        { beat: 7.25, note: 'G5', duration: 0.55, velocity: 0.88, pan: 0.4, variant: 'crush' },
        { beat: 8.0, note: 'C#5', duration: 0.38, velocity: 0.92, pan: 0, variant: 'zap' },
        { beat: 10.5, note: 'F#5', duration: 0.42, velocity: 0.92, pan: -0.3, variant: 'burst' },
        { beat: 12.25, note: 'A5', duration: 0.3, velocity: 0.88, pan: 0.35, variant: 'crush' },
        { beat: 13.0, note: 'C#6', duration: 0.35, velocity: 0.92, pan: -0.35, variant: 'zap' },
        { beat: 14.0, note: 'F#5', duration: 0.55, velocity: 0.98, pan: 0, variant: 'rewind' },
      ],
    },
    glitch_fracture_tears_8m: {
      id: 'glitch_fracture_tears_8m',
      bars: 8,
      notes: [
        { beat: 14.0, note: 'F#5', duration: 0.75, velocity: 0.84, pan: -0.32, variant: 'crush' },
        { beat: 15.0, note: 'C#5', duration: 0.65, velocity: 0.88, pan: 0.32, variant: 'zap' },
        { beat: 30.0, note: 'G5', duration: 0.85, velocity: 0.9, pan: 0.25, variant: 'burst' },
        { beat: 31.0, note: 'F#5', duration: 0.8, velocity: 0.92, pan: -0.25, variant: 'rewind' },
      ],
    },
    glitch_shatter_bar54: {
      id: 'glitch_shatter_bar54',
      bars: 1,
      notes: [
        { beat: 0, note: 'F#5', duration: 0.45, velocity: 0.98, pan: 0, variant: 'zap' },
        { beat: 1.0, note: 'A5', duration: 0.125, velocity: 0.84, pan: -0.45, variant: 'burst' },
        { beat: 1.25, note: 'C#6', duration: 0.125, velocity: 0.88, pan: 0.45, variant: 'crush' },
        { beat: 1.5, note: 'E6', duration: 0.125, velocity: 0.92, pan: -0.4, variant: 'burst' },
        { beat: 1.75, note: 'F#6', duration: 0.125, velocity: 0.95, pan: 0.4, variant: 'zap' },
        { beat: 2.0, note: 'A5', duration: 0.3, velocity: 0.96, pan: 0, variant: 'crush' },
        { beat: 2.5, note: 'C#6', duration: 0.48, velocity: 1.0, pan: 0, variant: 'rewind' },
        // Beat 3.0..4.0 (215..216) pure silence before Metamorphosis!
      ],
    },
    glitch_apex_prism_4m: {
      id: 'glitch_apex_prism_4m',
      bars: 4,
      notes: [
        { beat: 3.0, note: 'A5', duration: 0.35, velocity: 0.76, pan: -0.45, variant: 'zap' },
        { beat: 6.0, note: 'E6', duration: 0.35, velocity: 0.8, pan: 0.45, variant: 'burst' },
        { beat: 14.5, note: 'A5', duration: 0.45, velocity: 0.84, pan: 0, variant: 'rewind' },
      ],
    },
    glitch_afterglow_6m: {
      id: 'glitch_afterglow_6m',
      bars: 6,
      notes: [
        { beat: 3.5, note: 'E6', duration: 0.3, velocity: 0.42, pan: 0.42, variant: 'zap' },
        { beat: 7.0, note: 'A5', duration: 0.35, velocity: 0.36, pan: -0.42, variant: 'burst' },
      ],
    },

    // ==================== SUB REESE (CRUSHING OPPRESSION) ====================
    reese_pressure_5m_a: {
      id: 'reese_pressure_5m_a',
      bars: 5,
      notes: [
        // 4 x 5/4 bars: F#1 -> G1 -> E1 -> C#1
        { beat: 0, note: 'F#1', duration: 2.8, velocity: 0.96 },
        { beat: 3.0, note: 'F#1', duration: 1.8, velocity: 0.86 },
        { beat: 5.0, note: 'G1', duration: 2.8, velocity: 0.96 },
        { beat: 8.0, note: 'G1', duration: 1.8, velocity: 0.88 },
        { beat: 10.0, note: 'E1', duration: 2.8, velocity: 0.94 },
        { beat: 13.0, note: 'F#1', duration: 1.8, velocity: 0.88 },
        { beat: 15.0, note: 'C#1', duration: 2.8, velocity: 0.98 },
        { beat: 18.0, note: 'G1', duration: 1.6, velocity: 0.9 },
      ],
    },
    reese_pressure_5m_b: {
      id: 'reese_pressure_5m_b',
      bars: 5,
      notes: [
        { beat: 0, note: 'F#1', duration: 1.4, velocity: 0.98 },
        { beat: 1.5, note: 'F#2', duration: 1.3, velocity: 0.82 },
        { beat: 3.0, note: 'F#1', duration: 1.8, velocity: 0.9 },
        { beat: 5.0, note: 'G1', duration: 1.4, velocity: 0.98 },
        { beat: 6.5, note: 'A1', duration: 1.3, velocity: 0.85 },
        { beat: 8.0, note: 'G1', duration: 1.8, velocity: 0.92 },
        { beat: 10.0, note: 'B1', duration: 2.8, velocity: 0.96 },
        { beat: 13.0, note: 'A1', duration: 1.8, velocity: 0.88 },
        { beat: 15.0, note: 'G1', duration: 2.6, velocity: 0.98 },
        { beat: 18.0, note: 'C#1', duration: 1.7, velocity: 0.94 },
      ],
    },
    reese_poly_4m: {
      id: 'reese_poly_4m',
      bars: 4,
      notes: [
        // 3+3+2 aggressive Reese stabs
        { beat: 0, note: 'F#1', duration: 1.35, velocity: 0.98 },
        { beat: 1.5, note: 'G1', duration: 1.35, velocity: 0.92 },
        { beat: 3.0, note: 'F#1', duration: 0.9, velocity: 0.94 },
        { beat: 4.0, note: 'D2', duration: 1.35, velocity: 0.96 },
        { beat: 5.5, note: 'C#2', duration: 1.35, velocity: 0.9 },
        { beat: 7.0, note: 'G1', duration: 0.9, velocity: 0.92 },
        { beat: 8.0, note: 'F#1', duration: 1.35, velocity: 0.98 },
        { beat: 9.5, note: 'B1', duration: 1.35, velocity: 0.92 },
        { beat: 11.0, note: 'A1', duration: 0.9, velocity: 0.94 },
        { beat: 12.0, note: 'G1', duration: 1.8, velocity: 0.98 },
        { beat: 14.0, note: 'C#1', duration: 1.8, velocity: 0.96 },
      ],
    },
    reese_overload_4m: {
      id: 'reese_overload_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'F#1', duration: 3.6, velocity: 0.98 },
        { beat: 4.0, note: 'G1', duration: 3.6, velocity: 0.98 },
        { beat: 8.5, note: 'A1', duration: 1.9, velocity: 0.96 },
        { beat: 11.0, note: 'B1', duration: 1.4, velocity: 0.96 },
        { beat: 12.5, note: 'C#2', duration: 1.8, velocity: 1.0 },
      ],
    },
    reese_fracture_tears_8m: {
      id: 'reese_fracture_tears_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'F#1', duration: 3.5, velocity: 0.82 },
        { beat: 8, note: 'D1', duration: 3.5, velocity: 0.8 },
        { beat: 14, note: 'F#1', duration: 1.8, velocity: 0.94 },
        { beat: 16, note: 'E1', duration: 3.5, velocity: 0.82 },
        { beat: 24, note: 'C#1', duration: 3.5, velocity: 0.84 },
        { beat: 30, note: 'G1', duration: 1.8, velocity: 0.96 },
      ],
    },

    // ==================== PULSE BASS ====================
    bass_78_forge: {
      id: 'bass_78_forge',
      bars: 7,
      notes: buildSevenEightCycles(
        [
          { offset: 0, note: 'F#1', duration: '8n', velocity: 0.94 },
          { offset: 0.5, note: 'F#2', duration: '8n', velocity: 0.72 },
          { offset: 1.0, note: 'F#1', duration: '8n', velocity: 0.78 },
          { offset: 1.5, note: 'G1', duration: '8n', velocity: 0.88 },
          { offset: 2.0, note: 'F#2', duration: '8n', velocity: 0.72 },
          { offset: 2.5, note: 'C#2', duration: '8n', velocity: 0.86 },
          { offset: 3.0, note: 'G1', duration: '8n', velocity: 0.74 },
        ],
        8
      ),
    },
    bass_forge_54: {
      id: 'bass_forge_54',
      bars: 5,
      notes: [
        ...buildFiveFourCycles(
          [
            { offset: 0, note: 'F#1', duration: '8n', velocity: 0.96 },
            { offset: 0.5, note: 'F#2', duration: '8n', velocity: 0.76 },
            { offset: 1.0, note: 'F#1', duration: '8n', velocity: 0.82 },
            { offset: 1.5, note: 'G1', duration: '8n', velocity: 0.9 },
            { offset: 2.0, note: 'F#2', duration: '8n', velocity: 0.78 },
            { offset: 2.5, note: 'F#1', duration: '8n', velocity: 0.8 },
            { offset: 3.0, note: 'A1', duration: '8n', velocity: 0.92 },
            { offset: 3.5, note: 'G1', duration: '8n', velocity: 0.8 },
            { offset: 4.0, note: 'C#2', duration: '8n', velocity: 0.88 },
            { offset: 4.5, note: 'G1', duration: '8n', velocity: 0.76 },
          ],
          3
        ),
        { beat: 15, note: 'F#1', duration: '8n', velocity: 0.98 },
        { beat: 15.5, note: 'F#2', duration: '8n', velocity: 0.82 },
        { beat: 16, note: 'G1', duration: '8n', velocity: 0.9 },
        { beat: 16.5, note: 'A1', duration: '8n', velocity: 0.92 },
        { beat: 17, note: 'B1', duration: '8n', velocity: 0.94 },
        { beat: 17.5, note: 'C#2', duration: '8n', velocity: 0.96 },
        { beat: 18, note: 'D2', duration: '8n', velocity: 0.98 },
      ],
    },
    bass_crucible_78: {
      id: 'bass_crucible_78',
      bars: 7,
      notes: [
        ...buildSevenEightCycles(
          [
            { offset: 0, note: 'F#1', duration: '8n', velocity: 0.94 },
            { offset: 0.5, note: 'F#2', duration: '8n', velocity: 0.78 },
            { offset: 1.0, note: 'F#1', duration: '8n', velocity: 0.82 },
            { offset: 1.5, note: 'D2', duration: '8n', velocity: 0.9 },
            { offset: 2.0, note: 'A1', duration: '8n', velocity: 0.76 },
            { offset: 2.5, note: 'E2', duration: '8n', velocity: 0.88 },
            { offset: 3.0, note: 'C#2', duration: '8n', velocity: 0.8 },
          ],
          8
        ),
      ],
    },
    bass_d_2m: { id: 'bass_d_2m', bars: 2, notes: buildEuphoricBass2m('D2', 'A2', 'D3') },
    bass_e_2m: { id: 'bass_e_2m', bars: 2, notes: buildEuphoricBass2m('E2', 'B2', 'E3') },
    bass_fsm_2m: { id: 'bass_fsm_2m', bars: 2, notes: buildEuphoricBass2m('F#1', 'C#2', 'F#2') },
    bass_a_2m: { id: 'bass_a_2m', bars: 2, notes: buildEuphoricBass2m('A1', 'E2', 'A2') },
    bass_csm_2m: { id: 'bass_csm_2m', bars: 2, notes: buildEuphoricBass2m('C#2', 'G#2', 'C#3') },

    // ==================== ACID SCREAM (TENSION & APEX DUET) ====================
    acid_poly_8m: {
      id: 'acid_poly_8m',
      bars: 8,
      notes: [
        // 3+3+2 jagged Phrygian-Dominant riff over 4/4 (bars 27-34)
        { beat: 0, note: 'F#4', duration: '8n.', velocity: 0.92, pan: -0.18 },
        { beat: 0.75, note: 'G4', duration: '8n.', velocity: 0.82, pan: 0.18 },
        { beat: 1.5, note: 'A#4', duration: '8n.', velocity: 0.9, pan: -0.18 },
        { beat: 2.25, note: 'C#5', duration: '8n.', velocity: 0.95, pan: 0.18 },
        { beat: 3.0, note: 'B4', duration: '8n', velocity: 0.84, pan: 0 },
        { beat: 3.5, note: 'G4', duration: '8n', velocity: 0.8, pan: -0.15 },

        { beat: 4, note: 'F#4', duration: '8n.', velocity: 0.92, pan: -0.18 },
        { beat: 4.75, note: 'A#4', duration: '8n.', velocity: 0.86, pan: 0.18 },
        { beat: 5.5, note: 'D5', duration: '8n.', velocity: 0.96, pan: 0 },
        { beat: 6.25, note: 'C#5', duration: '8n.', velocity: 0.9, pan: -0.2 },
        { beat: 7.0, note: 'A#4', duration: '8n', velocity: 0.84, pan: 0.2 },
        { beat: 7.5, note: 'G4', duration: '8n', velocity: 0.8, pan: 0 },

        { beat: 8, note: 'F#4', duration: '8n.', velocity: 0.94, pan: -0.18 },
        { beat: 8.75, note: 'G4', duration: '8n.', velocity: 0.84, pan: 0.18 },
        { beat: 9.5, note: 'C#5', duration: '8n.', velocity: 0.95, pan: 0 },
        { beat: 10.25, note: 'E5', duration: '8n.', velocity: 0.98, pan: 0.2 },
        { beat: 11.0, note: 'D5', duration: '8n', velocity: 0.88, pan: -0.2 },
        { beat: 11.5, note: 'C#5', duration: '8n', velocity: 0.84, pan: 0 },

        { beat: 12, note: 'D5', duration: '4n', velocity: 0.96, pan: 0 },
        { beat: 13, note: 'C#5', duration: '4n', velocity: 0.92, pan: -0.15 },
        { beat: 14, note: 'A#4', duration: '4n', velocity: 0.9, pan: 0.15 },
        { beat: 15, note: 'G4', duration: '4n', velocity: 0.88, pan: 0 },

        // Second 4 bars: octave higher push
        { beat: 16, note: 'F#5', duration: '8n.', velocity: 0.96, pan: -0.2 },
        { beat: 16.75, note: 'G5', duration: '8n.', velocity: 0.88, pan: 0.2 },
        { beat: 17.5, note: 'E5', duration: '8n.', velocity: 0.92, pan: 0 },
        { beat: 18.25, note: 'C#5', duration: '8n.', velocity: 0.94, pan: -0.2 },
        { beat: 19.0, note: 'D5', duration: '8n', velocity: 0.88, pan: 0.2 },
        { beat: 19.5, note: 'C#5', duration: '8n', velocity: 0.84, pan: 0 },

        { beat: 20, note: 'A#4', duration: '8n.', velocity: 0.94, pan: -0.2 },
        { beat: 20.75, note: 'C#5', duration: '8n.', velocity: 0.9, pan: 0.2 },
        { beat: 21.5, note: 'F#5', duration: '8n.', velocity: 0.98, pan: 0 },
        { beat: 22.25, note: 'G5', duration: '8n.', velocity: 0.96, pan: 0.2 },
        { beat: 23.0, note: 'E5', duration: '8n', velocity: 0.88, pan: -0.2 },
        { beat: 23.5, note: 'D5', duration: '8n', velocity: 0.85, pan: 0 },

        { beat: 24, note: 'C#5', duration: '2n', velocity: 0.96, pan: 0 },
        { beat: 26, note: 'D5', duration: '4n', velocity: 0.94, pan: -0.15 },
        { beat: 27, note: 'E5', duration: '4n', velocity: 0.96, pan: 0.15 },
        { beat: 28, note: 'F#5', duration: '2n', velocity: 1.0, pan: 0 },
        { beat: 30, note: 'G5', duration: '4n', velocity: 0.96, pan: 0 },
        { beat: 31, note: 'C#5', duration: '4n', velocity: 0.92, pan: 0 },
      ],
    },
    acid_crucible_78: {
      id: 'acid_crucible_78',
      bars: 7,
      notes: [
        // Odd cycles (1, 3, 5, 7) answered by crystalChoir on even cycles (2, 4, 6, 8)
        { beat: 0, note: 'F#4', duration: '8n', velocity: 0.92 },
        { beat: 0.5, note: 'G4', duration: '8n', velocity: 0.86 },
        { beat: 1.0, note: 'A4', duration: '8n', velocity: 0.9 },
        { beat: 1.5, note: 'C#5', duration: '4n', velocity: 0.96 },
        { beat: 2.5, note: 'B4', duration: '4n', velocity: 0.88 },

        { beat: 7.0, note: 'F#4', duration: '8n', velocity: 0.92 },
        { beat: 7.5, note: 'A4', duration: '8n', velocity: 0.88 },
        { beat: 8.0, note: 'C#5', duration: '8n', velocity: 0.94 },
        { beat: 8.5, note: 'D5', duration: '4n', velocity: 0.98 },
        { beat: 9.5, note: 'C#5', duration: '4n', velocity: 0.9 },

        { beat: 14.0, note: 'G4', duration: '8n', velocity: 0.94 },
        { beat: 14.5, note: 'B4', duration: '8n', velocity: 0.9 },
        { beat: 15.0, note: 'D5', duration: '8n', velocity: 0.96 },
        { beat: 15.5, note: 'F#5', duration: '4n', velocity: 1.0 },
        { beat: 16.5, note: 'E5', duration: '4n', velocity: 0.92 },

        { beat: 21.0, note: 'C#5', duration: '8n', velocity: 0.96 },
        { beat: 21.5, note: 'D5', duration: '8n', velocity: 0.94 },
        { beat: 22.0, note: 'E5', duration: '8n', velocity: 0.98 },
        { beat: 22.5, note: 'F#5', duration: '4n', velocity: 1.0 },
        { beat: 23.5, note: 'G5', duration: '4n', velocity: 0.98 },
      ],
    },
    acid_apex_harmony_8m: {
      id: 'acid_apex_harmony_8m',
      bars: 8,
      notes: [
        // Harmonizes a third/fifth below Neon Lead during Apex Refraction climax (bars 71-78)
        { beat: 0, note: 'F#4', duration: '2n.', velocity: 0.82, pan: -0.3 },
        { beat: 3, note: 'G#4', duration: '4n', velocity: 0.8, pan: -0.25 },
        { beat: 4, note: 'A4', duration: '2n', velocity: 0.86, pan: -0.3 },
        { beat: 6, note: 'B4', duration: '2n', velocity: 0.88, pan: -0.25 },
        { beat: 8, note: 'C#5', duration: '2n.', velocity: 0.9, pan: -0.3 },
        { beat: 11, note: 'B4', duration: '4n', velocity: 0.84, pan: -0.25 },
        { beat: 12, note: 'A4', duration: '1m', velocity: 0.88, pan: -0.3 },
        { beat: 16, note: 'F#4', duration: '2n', velocity: 0.86, pan: -0.3 },
        { beat: 18, note: 'A4', duration: '2n', velocity: 0.88, pan: -0.25 },
        { beat: 20, note: 'B4', duration: '2n.', velocity: 0.92, pan: -0.3 },
        { beat: 23, note: 'C#5', duration: '4n', velocity: 0.9, pan: -0.25 },
        { beat: 24, note: 'E5', duration: '2n', velocity: 0.95, pan: -0.3 },
        { beat: 26, note: 'C#5', duration: '2n', velocity: 0.9, pan: -0.25 },
        { beat: 28, note: 'B4', duration: '1m', velocity: 0.88, pan: -0.3 },
      ],
    },

    // ==================== CRYSTAL CHOIR (METAMORPHOSIS) ====================
    choir_fracture_8m: {
      id: 'choir_fracture_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['F#3', 'A3', 'C#4', 'E4'], duration: '2m', velocity: 0.72 },
        { beat: 8, note: ['D3', 'F#3', 'A3', 'C#4'], duration: '1m.', velocity: 0.74 },
        { beat: 16, note: ['E3', 'G#3', 'B3', 'E4'], duration: '2m', velocity: 0.76 },
        { beat: 24, note: ['C#3', 'E3', 'G#3', 'B3'], duration: '1m.', velocity: 0.74 },
      ],
    },
    choir_crucible_78: {
      id: 'choir_crucible_78',
      bars: 7,
      notes: [
        // Answers Acid Scream on even 7/8 cycles (beats 3.5, 10.5, 17.5, 24.5)
        { beat: 3.5, note: ['A4', 'C#5', 'E5'], duration: 1.5, velocity: 0.86 },
        { beat: 5.0, note: ['B4', 'D5', 'F#5'], duration: 1.6, velocity: 0.9 },
        { beat: 10.5, note: ['A4', 'C#5', 'E5'], duration: 1.5, velocity: 0.88 },
        { beat: 12.0, note: ['C#5', 'E5', 'A5'], duration: 1.6, velocity: 0.94 },
        { beat: 17.5, note: ['B4', 'D5', 'F#5'], duration: 1.5, velocity: 0.92 },
        { beat: 19.0, note: ['C#5', 'E5', 'G#5'], duration: 1.6, velocity: 0.96 },
        { beat: 24.5, note: ['D5', 'F#5', 'A5'], duration: 1.5, velocity: 0.98 },
        { beat: 26.0, note: ['E5', 'G#5', 'B5'], duration: 1.8, velocity: 1.0 },
      ],
    },
    choir_meta_a_8m: {
      id: 'choir_meta_a_8m',
      bars: 8,
      notes: [
        // Dmaj7#11 -> E6 -> F#m7 -> A/C#
        { beat: 0, note: ['D4', 'F#4', 'A4', 'G#4'], duration: '2m', velocity: 0.9 },
        { beat: 8, note: ['E4', 'G#4', 'B4', 'C#5'], duration: '2m', velocity: 0.92 },
        { beat: 16, note: ['F#4', 'A4', 'C#5', 'E5'], duration: '2m', velocity: 0.94 },
        { beat: 24, note: ['C#4', 'E4', 'A4', 'B4'], duration: '2m', velocity: 0.92 },
      ],
    },
    choir_meta_b_8m: {
      id: 'choir_meta_b_8m',
      bars: 8,
      notes: [
        // Dmaj9 -> E6 -> C#m7 -> F#m9
        { beat: 0, note: ['D4', 'F#4', 'A4', 'E5'], duration: '2m', velocity: 0.94 },
        { beat: 8, note: ['E4', 'G#4', 'B4', 'C#5'], duration: '2m', velocity: 0.94 },
        { beat: 16, note: ['C#4', 'G#4', 'B4', 'E5'], duration: '2m', velocity: 0.96 },
        { beat: 24, note: ['F#4', 'A4', 'C#5', 'G#5'], duration: '2m', velocity: 0.98 },
      ],
    },
    choir_afterglow_8m: {
      id: 'choir_afterglow_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['D4', 'F#4', 'A4', 'E5'], duration: '2m', velocity: 0.82 },
        { beat: 8, note: ['E4', 'G#4', 'B4', 'C#5'], duration: '2m', velocity: 0.78 },
        { beat: 16, note: ['F#4', 'A4', 'C#5', 'E5'], duration: '2m', velocity: 0.74 },
        { beat: 24, note: ['A3', 'E4', 'A4', 'C#5'], duration: '2m', velocity: 0.7 },
      ],
    },
    choir_finale_6m: {
      id: 'choir_finale_6m',
      bars: 6,
      notes: [
        { beat: 8, note: ['A3', 'C#4', 'E4', 'G#4', 'B4'], duration: 14, velocity: 0.76 },
      ],
    },

    // ==================== NEON LEAD (MAIN ANTHEM) ====================
    lead_meta_a_8m: {
      id: 'lead_meta_a_8m',
      bars: 8,
      notes: [
        // Soaring Lydian anthem (bars 55-62)
        { beat: 0, note: 'A5', duration: '2n.', velocity: 0.94 },
        { beat: 3, note: 'G#5', duration: '4n', velocity: 0.88 },
        { beat: 4, note: 'E5', duration: '2n', velocity: 0.9 },
        { beat: 6, note: 'F#5', duration: '2n', velocity: 0.92 },
        { beat: 8, note: 'A5', duration: '2n.', velocity: 0.95 },
        { beat: 11, note: 'B5', duration: '4n', velocity: 0.92 },
        { beat: 12, note: 'C#6', duration: '1m', velocity: 1.0 },
        { beat: 16, note: 'A5', duration: '2n', velocity: 0.92 },
        { beat: 18, note: 'G#5', duration: '4n', velocity: 0.88 },
        { beat: 19, note: 'F#5', duration: '4n', velocity: 0.86 },
        { beat: 20, note: 'E5', duration: '2n.', velocity: 0.92 },
        { beat: 23, note: 'F#5', duration: '4n', velocity: 0.9 },
        { beat: 24, note: 'G#5', duration: '2n', velocity: 0.94 },
        { beat: 26, note: 'B5', duration: '2n', velocity: 0.96 },
        { beat: 28, note: 'A5', duration: '1m', velocity: 0.94 },
      ],
    },
    lead_meta_b_8m: {
      id: 'lead_meta_b_8m',
      bars: 8,
      notes: [
        // Bars 63-70: elevated climax answer
        { beat: 0, note: 'D6', duration: '2n.', velocity: 0.98 },
        { beat: 3, note: 'C#6', duration: '4n', velocity: 0.92 },
        { beat: 4, note: 'B5', duration: '2n', velocity: 0.94 },
        { beat: 6, note: 'A5', duration: '2n', velocity: 0.92 },
        { beat: 8, note: 'G#5', duration: '2n.', velocity: 0.94 },
        { beat: 11, note: 'A5', duration: '4n', velocity: 0.92 },
        { beat: 12, note: 'B5', duration: '1m', velocity: 0.98 },
        { beat: 16, note: 'C#6', duration: '2n.', velocity: 0.98 },
        { beat: 19, note: 'B5', duration: '4n', velocity: 0.92 },
        { beat: 20, note: 'A5', duration: '2n', velocity: 0.94 },
        { beat: 22, note: 'G#5', duration: '2n', velocity: 0.92 },
        { beat: 24, note: 'F#5', duration: '2n.', velocity: 0.94 },
        { beat: 27, note: 'G#5', duration: '4n', velocity: 0.92 },
        { beat: 28, note: 'A5', duration: '2n', velocity: 0.96 },
        { beat: 30, note: 'E5', duration: '2n', velocity: 0.9 },
      ],
    },
    lead_apex_8m: {
      id: 'lead_apex_8m',
      bars: 8,
      notes: [
        // Bars 71-78 & 79-86 peak melody
        { beat: 0, note: 'A5', duration: '4n.', velocity: 0.98 },
        { beat: 1.5, note: 'B5', duration: '4n.', velocity: 0.96 },
        { beat: 3, note: 'C#6', duration: '4n', velocity: 1.0 },
        { beat: 4, note: 'E6', duration: '2n', velocity: 1.0 },
        { beat: 6, note: 'D6', duration: '2n', velocity: 0.96 },
        { beat: 8, note: 'C#6', duration: '2n.', velocity: 0.98 },
        { beat: 11, note: 'B5', duration: '4n', velocity: 0.94 },
        { beat: 12, note: 'A5', duration: '1m', velocity: 0.96 },
        { beat: 16, note: 'D6', duration: '4n.', velocity: 0.98 },
        { beat: 17.5, note: 'C#6', duration: '4n.', velocity: 0.96 },
        { beat: 19, note: 'B5', duration: '4n', velocity: 0.94 },
        { beat: 20, note: 'G#5', duration: '2n', velocity: 0.96 },
        { beat: 22, note: 'B5', duration: '2n', velocity: 0.96 },
        { beat: 24, note: 'E6', duration: '2n.', velocity: 1.0 },
        { beat: 27, note: 'C#6', duration: '4n', velocity: 0.96 },
        { beat: 28, note: 'A5', duration: '1m', velocity: 0.96 },
      ],
    },
    lead_afterglow_8m: {
      id: 'lead_afterglow_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'A5', duration: '1m', velocity: 0.78 },
        { beat: 4, note: 'G#5', duration: '1m', velocity: 0.74 },
        { beat: 8, note: 'E5', duration: '1m', velocity: 0.72 },
        { beat: 12, note: 'F#5', duration: '1m', velocity: 0.7 },
        { beat: 16, note: 'A5', duration: '2m', velocity: 0.66 },
        { beat: 24, note: 'E5', duration: '2m', velocity: 0.58 },
      ],
    },

    // ==================== CYBER ARP (CRYSTAL CASCADES) ====================
    arp_d: { id: 'arp_d', bars: 2, notes: buildCrystalArp2m(['D4', 'F#4', 'A4', 'C#5'], 'E5') },
    arp_e: { id: 'arp_e', bars: 2, notes: buildCrystalArp2m(['E4', 'G#4', 'B4', 'C#5'], 'E5') },
    arp_fsm: { id: 'arp_fsm', bars: 2, notes: buildCrystalArp2m(['F#4', 'A4', 'C#5', 'E5'], 'A5') },
    arp_a: { id: 'arp_a', bars: 2, notes: buildCrystalArp2m(['A4', 'C#5', 'E5', 'G#5'], 'B5') },
    arp_csm: { id: 'arp_csm', bars: 2, notes: buildCrystalArp2m(['C#4', 'E4', 'G#4', 'B4'], 'E5') },

    // ==================== HOLO PAD (FOUNDATIONAL ATMOSPHERE) ====================
    pad_ember_dark_4m: {
      id: 'pad_ember_dark_4m',
      bars: 4,
      notes: [
        { beat: 0, note: ['F#2', 'C#3', 'G3', 'A3'], duration: '4m', velocity: 0.76 },
      ],
    },
    pad_ember_78_7m: {
      id: 'pad_ember_78_7m',
      bars: 7,
      notes: [
        { beat: 0, note: ['F#2', 'C#3', 'G3', 'A3'], duration: 14, velocity: 0.78 },
        { beat: 14, note: ['G2', 'D3', 'A3', 'B3'], duration: 14, velocity: 0.8 },
      ],
    },
    pad_forge_54_5m: {
      id: 'pad_forge_54_5m',
      bars: 5,
      notes: [
        { beat: 0, note: ['F#2', 'C#3', 'G3', 'A3'], duration: 10, velocity: 0.82 },
        { beat: 10, note: ['C#2', 'G#2', 'D3', 'F3'], duration: 7.5, velocity: 0.86 },
      ],
    },
    pad_pressure_10m: {
      id: 'pad_pressure_10m',
      bars: 10,
      notes: [
        { beat: 0, note: ['F#2', 'C#3', 'G3', 'A3'], duration: 10, velocity: 0.72 },
        { beat: 10, note: ['E2', 'B2', 'G3', 'C#4'], duration: 10, velocity: 0.74 },
        { beat: 20, note: ['D2', 'A2', 'F#3', 'C#4'], duration: 10, velocity: 0.76 },
        { beat: 30, note: ['C#2', 'G2', 'B2', 'E#3'], duration: 10, velocity: 0.78 },
      ],
    },
    pad_meta_8m: {
      id: 'pad_meta_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['D3', 'A3', 'C#4', 'F#4'], duration: '2m', velocity: 0.82 },
        { beat: 8, note: ['E3', 'B3', 'C#4', 'G#4'], duration: '2m', velocity: 0.84 },
        { beat: 16, note: ['F#3', 'C#4', 'E4', 'A4'], duration: '2m', velocity: 0.86 },
        { beat: 24, note: ['A3', 'E4', 'G#4', 'C#5'], duration: '2m', velocity: 0.84 },
      ],
    },
    pad_outro_6m: {
      id: 'pad_outro_6m',
      bars: 6,
      notes: [
        { beat: 0, note: ['D3', 'A3', 'C#4', 'E4'], duration: '2m', velocity: 0.72 },
        { beat: 8, note: ['A2', 'E3', 'G#3', 'C#4', 'B4'], duration: 14, velocity: 0.68 },
      ],
    },

    // ==================== GLASS BELL (SPARKS & CRYSTAL ECHO) ====================
    bell_fracture_8m: {
      id: 'bell_fracture_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'A5', duration: 1.5, velocity: 0.82, pan: -0.4 },
        { beat: 1.5, note: 'C#6', duration: 1.5, velocity: 0.84, pan: 0.35 },
        { beat: 3.5, note: 'E6', duration: 2.0, velocity: 0.88, pan: -0.2 },
        { beat: 8.0, note: 'F#5', duration: 1.5, velocity: 0.8, pan: 0.4 },
        { beat: 9.5, note: 'A5', duration: 1.5, velocity: 0.84, pan: -0.35 },
        { beat: 11.5, note: 'C#6', duration: 2.0, velocity: 0.88, pan: 0.25 },
        { beat: 16.0, note: 'G#5', duration: 1.5, velocity: 0.82, pan: -0.38 },
        { beat: 17.5, note: 'B5', duration: 1.5, velocity: 0.86, pan: 0.38 },
        { beat: 19.5, note: 'E6', duration: 2.0, velocity: 0.9, pan: 0 },
        { beat: 24.0, note: 'C#6', duration: 1.5, velocity: 0.84, pan: -0.3 },
        { beat: 25.5, note: 'B5', duration: 1.5, velocity: 0.82, pan: 0.3 },
        { beat: 27.5, note: 'G#5', duration: 1.8, velocity: 0.8, pan: 0 },
      ],
    },
    bell_crystal_sparkle_4m: {
      id: 'bell_crystal_sparkle_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'E6', duration: 1.0, velocity: 0.84, pan: 0.45 },
        { beat: 1.5, note: 'C#6', duration: 1.0, velocity: 0.78, pan: -0.45 },
        { beat: 3.0, note: 'A5', duration: 1.0, velocity: 0.82, pan: 0.3 },
        { beat: 4.0, note: 'F#6', duration: 1.2, velocity: 0.88, pan: -0.4 },
        { beat: 6.0, note: 'E6', duration: 1.0, velocity: 0.82, pan: 0.4 },
        { beat: 7.5, note: 'B5', duration: 1.0, velocity: 0.76, pan: -0.3 },
        { beat: 8.0, note: 'E6', duration: 1.0, velocity: 0.86, pan: 0.45 },
        { beat: 9.5, note: 'A6', duration: 1.2, velocity: 0.9, pan: -0.45 },
        { beat: 11.0, note: 'E6', duration: 1.0, velocity: 0.82, pan: 0.35 },
        { beat: 12.0, note: 'C#6', duration: 1.5, velocity: 0.84, pan: -0.35 },
        { beat: 14.0, note: 'B5', duration: 1.5, velocity: 0.8, pan: 0.2 },
      ],
    },
    bell_afterglow_6m: {
      id: 'bell_afterglow_6m',
      bars: 6,
      notes: [
        // 2 x 7/8 memory echo (0..7 beats) -> final Amaj9 shimmer at beat 8
        { beat: 0, note: 'E6', duration: 1.2, velocity: 0.82, pan: -0.4 },
        { beat: 1.5, note: 'C#6', duration: 1.0, velocity: 0.76, pan: 0.35 },
        { beat: 2.5, note: 'A5', duration: 1.0, velocity: 0.78, pan: -0.2 },
        { beat: 3.5, note: 'F#6', duration: 1.2, velocity: 0.84, pan: 0.4 },
        { beat: 5.0, note: 'E6', duration: 1.0, velocity: 0.74, pan: -0.35 },
        { beat: 6.0, note: 'B5', duration: 1.0, velocity: 0.72, pan: 0.25 },
        { beat: 8.0, note: ['A5', 'E6', 'B6'], duration: 10, velocity: 0.8 },
      ],
    },

    // ==================== CYBER RISER (SWEEPS INTO SILENCE GAPS) ====================
    riser_3m_gap: {
      id: 'riser_3m_gap',
      bars: 3,
      notes: [{ beat: 0, note: 'F#3', duration: 10.5, velocity: 0.86 }],
    },
    riser_2m_gap: {
      id: 'riser_2m_gap',
      bars: 2,
      notes: [{ beat: 0, note: 'F#3', duration: 6.5, velocity: 0.92 }],
    },
  },
  tracks: [
    {
      id: 'track_kick',
      name: 'Cyber Kick',
      voice: 'cyberKick',
      pan: 0,
      arrangements: [
        { bar: 5, pattern: 'kick_intro_78' },
        { bar: 12, pattern: 'kick_forge_54' },
        { bar: 17, pattern: 'kick_pressure_54', repeat: 2 },
        { bar: 27, pattern: 'kick_poly_4m', repeat: 2 },
        { bar: 35, pattern: 'kick_overload_4m' },
        { bar: 39, pattern: 'kick_halftime_4m', repeat: 2 },
        { bar: 47, pattern: 'kick_intro_78' },
        { bar: 55, pattern: 'kick_four_1m', repeat: 24 },
        { bar: 79, pattern: 'kick_apex_poly_4m' },
        { bar: 83, pattern: 'kick_four_1m', repeat: 4 },
        { bar: 87, pattern: 'kick_heartbeat_2m', repeat: 4, velocityScale: 0.82 },
      ],
    },
    {
      id: 'track_snare',
      name: 'Gated Snare',
      voice: 'gatedSnare',
      pan: 0,
      arrangements: [
        { bar: 12, pattern: 'snare_forge_54' },
        { bar: 17, pattern: 'snare_pressure_54', repeat: 2 },
        { bar: 27, pattern: 'snare_poly_4m', repeat: 2 },
        { bar: 35, pattern: 'snare_overload_4m' },
        { bar: 47, pattern: 'snare_crucible_78' },
        { bar: 55, pattern: 'snare_backbeat_1m', repeat: 7 },
        { bar: 62, pattern: 'snare_turnaround_1m' },
        { bar: 63, pattern: 'snare_backbeat_1m', repeat: 7 },
        { bar: 70, pattern: 'snare_turnaround_1m' },
        { bar: 71, pattern: 'snare_backbeat_1m', repeat: 7 },
        { bar: 78, pattern: 'snare_turnaround_1m' },
        { bar: 79, pattern: 'snare_apex_poly_4m' },
        { bar: 83, pattern: 'snare_backbeat_1m', repeat: 3 },
        { bar: 86, pattern: 'snare_turnaround_1m' },
      ],
    },
    {
      id: 'track_hat',
      name: 'Neon Hi-Hat',
      voice: 'neonHat',
      pan: 0.1,
      arrangements: [
        { bar: 5, pattern: 'hat_78' },
        { bar: 12, pattern: 'hat_54' },
        { bar: 17, pattern: 'hat_54', repeat: 2, velocityScale: 1.05 },
        { bar: 27, pattern: 'hat_fast_full', repeat: 8 },
        { bar: 47, pattern: 'hat_78', velocityScale: 1.08 },
        { bar: 55, pattern: 'hat_fast_full', repeat: 32 },
        { bar: 87, pattern: 'hat_fast_light', repeat: 6, velocityScale: 0.64 },
      ],
    },
    {
      id: 'track_clang',
      name: 'Industrial Clang',
      voice: 'industrialClang',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'clang_intro_4m' },
        { bar: 5, pattern: 'clang_drive_78' },
        { bar: 17, pattern: 'clang_pressure_54', repeat: 2 },
        { bar: 47, pattern: 'clang_crucible_78' },
        { bar: 54, pattern: 'clang_shatter_1m', velocityScale: 0.95 },
      ],
    },
    {
      id: 'track_glitch',
      name: 'Glitch Stutter',
      voice: 'glitchStutter',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'glitch_sparks_4m' },
        { bar: 5, pattern: 'glitch_78_fills' },
        { bar: 12, pattern: 'glitch_forge_rewind_5m' },
        { bar: 17, pattern: 'glitch_pressure_54', repeat: 2 },
        { bar: 35, pattern: 'glitch_overload_4m' },
        { bar: 39, pattern: 'glitch_fracture_tears_8m' },
        { bar: 54, pattern: 'glitch_shatter_bar54' },
        { bar: 79, pattern: 'glitch_apex_prism_4m' },
        { bar: 95, pattern: 'glitch_afterglow_6m' },
      ],
    },
    {
      id: 'track_reese',
      name: 'Sub Reese',
      voice: 'subReese',
      pan: 0,
      arrangements: [
        { bar: 17, pattern: 'reese_pressure_5m_a' },
        { bar: 22, pattern: 'reese_pressure_5m_b' },
        { bar: 27, pattern: 'reese_poly_4m', repeat: 2 },
        { bar: 35, pattern: 'reese_overload_4m' },
        { bar: 39, pattern: 'reese_fracture_tears_8m', velocityScale: 0.9 },
      ],
    },
    {
      id: 'track_bass',
      name: 'Pulse Bass',
      voice: 'pulseBass',
      pan: 0,
      arrangements: [
        { bar: 5, pattern: 'bass_78_forge' },
        { bar: 12, pattern: 'bass_forge_54' },
        { bar: 47, pattern: 'bass_crucible_78' },
        // Metamorphosis Section (Bars 55-86)
        { bar: 55, pattern: 'bass_d_2m' },
        { bar: 57, pattern: 'bass_e_2m' },
        { bar: 59, pattern: 'bass_fsm_2m' },
        { bar: 61, pattern: 'bass_a_2m' },
        { bar: 63, pattern: 'bass_d_2m' },
        { bar: 65, pattern: 'bass_e_2m' },
        { bar: 67, pattern: 'bass_csm_2m' },
        { bar: 69, pattern: 'bass_fsm_2m' },
        { bar: 71, pattern: 'bass_d_2m', velocityScale: 1.05 },
        { bar: 73, pattern: 'bass_e_2m', velocityScale: 1.05 },
        { bar: 75, pattern: 'bass_fsm_2m', velocityScale: 1.05 },
        { bar: 77, pattern: 'bass_a_2m', velocityScale: 1.05 },
        { bar: 79, pattern: 'bass_d_2m', velocityScale: 1.06 },
        { bar: 81, pattern: 'bass_e_2m', velocityScale: 1.06 },
        { bar: 83, pattern: 'bass_fsm_2m', velocityScale: 1.06 },
        { bar: 85, pattern: 'bass_a_2m', velocityScale: 1.02 },
        // Afterglow fade (Bars 87-90)
        { bar: 87, pattern: 'bass_d_2m', velocityScale: 0.65 },
        { bar: 89, pattern: 'bass_e_2m', velocityScale: 0.5 },
      ],
    },
    {
      id: 'track_acid',
      name: 'Acid Scream',
      voice: 'acidScream',
      pan: 0,
      arrangements: [
        { bar: 27, pattern: 'acid_poly_8m' },
        { bar: 47, pattern: 'acid_crucible_78' },
        { bar: 71, pattern: 'acid_apex_harmony_8m', velocityScale: 0.92 },
        { bar: 79, pattern: 'acid_apex_harmony_8m', velocityScale: 0.98 },
      ],
    },
    {
      id: 'track_choir',
      name: 'Crystal Choir',
      voice: 'crystalChoir',
      pan: 0,
      arrangements: [
        { bar: 39, pattern: 'choir_fracture_8m' },
        { bar: 47, pattern: 'choir_crucible_78' },
        { bar: 55, pattern: 'choir_meta_a_8m' },
        { bar: 63, pattern: 'choir_meta_b_8m' },
        { bar: 71, pattern: 'choir_meta_a_8m', velocityScale: 1.04 },
        { bar: 79, pattern: 'choir_meta_b_8m', velocityScale: 1.06 },
        { bar: 87, pattern: 'choir_afterglow_8m' },
        { bar: 95, pattern: 'choir_finale_6m' },
      ],
    },
    {
      id: 'track_lead',
      name: 'Neon Lead',
      voice: 'neonLead',
      pan: 0,
      arrangements: [
        { bar: 55, pattern: 'lead_meta_a_8m' },
        { bar: 63, pattern: 'lead_meta_b_8m' },
        { bar: 71, pattern: 'lead_apex_8m' },
        { bar: 79, pattern: 'lead_apex_8m', velocityScale: 1.04 },
        { bar: 87, pattern: 'lead_afterglow_8m' },
      ],
    },
    {
      id: 'track_arp',
      name: 'Cyber Arp',
      voice: 'cyberArp',
      pan: 0,
      arrangements: [
        { bar: 55, pattern: 'arp_d' },
        { bar: 57, pattern: 'arp_e' },
        { bar: 59, pattern: 'arp_fsm' },
        { bar: 61, pattern: 'arp_a' },
        { bar: 63, pattern: 'arp_d' },
        { bar: 65, pattern: 'arp_e' },
        { bar: 67, pattern: 'arp_csm' },
        { bar: 69, pattern: 'arp_fsm' },
        { bar: 71, pattern: 'arp_d', velocityScale: 1.02 },
        { bar: 73, pattern: 'arp_e', velocityScale: 1.02 },
        { bar: 75, pattern: 'arp_fsm', velocityScale: 1.02 },
        { bar: 77, pattern: 'arp_a', velocityScale: 1.02 },
        { bar: 79, pattern: 'arp_d', velocityScale: 1.04 },
        { bar: 81, pattern: 'arp_e', velocityScale: 1.04 },
        { bar: 83, pattern: 'arp_fsm', velocityScale: 1.04 },
        { bar: 85, pattern: 'arp_a', velocityScale: 1.0 },
        { bar: 87, pattern: 'arp_d', velocityScale: 0.65 },
        { bar: 89, pattern: 'arp_e', velocityScale: 0.52 },
      ],
    },
    {
      id: 'track_pad',
      name: 'Holo Pad',
      voice: 'holoPad',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'pad_ember_dark_4m' },
        { bar: 5, pattern: 'pad_ember_78_7m' },
        { bar: 12, pattern: 'pad_forge_54_5m' },
        { bar: 17, pattern: 'pad_pressure_10m' },
        { bar: 55, pattern: 'pad_meta_8m' },
        { bar: 63, pattern: 'pad_meta_8m', velocityScale: 0.92 },
        { bar: 71, pattern: 'pad_meta_8m', velocityScale: 0.98 },
        { bar: 79, pattern: 'pad_meta_8m', velocityScale: 1.0 },
        { bar: 95, pattern: 'pad_outro_6m' },
      ],
    },
    {
      id: 'track_bell',
      name: 'Glass Bell',
      voice: 'glassBell',
      pan: 0,
      arrangements: [
        { bar: 39, pattern: 'bell_fracture_8m' },
        { bar: 55, pattern: 'bell_crystal_sparkle_4m', repeat: 2 },
        { bar: 71, pattern: 'bell_crystal_sparkle_4m', repeat: 4, velocityScale: 0.96 },
        { bar: 95, pattern: 'bell_afterglow_6m' },
      ],
    },
    {
      id: 'track_riser',
      name: 'Cyber Riser',
      voice: 'cyberRiser',
      pan: 0,
      arrangements: [
        { bar: 14, pattern: 'riser_3m_gap', velocityScale: 0.82 },
        { bar: 37, pattern: 'riser_2m_gap', velocityScale: 0.94 },
      ],
    },
  ],
};
