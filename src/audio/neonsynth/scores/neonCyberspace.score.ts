import { ScoreFile, ScoreNote } from '../reader/types';

/**
 * Helper to generate driving 16th-note synthwave bass patterns with natural groove velocity & octave leaps.
 */
function buildDrivingBass(
  root: string,
  octave: string,
  fifth: string,
  bars = 2
): ScoreNote[] {
  const notes: ScoreNote[] = [];
  const totalSteps = bars * 16;
  for (let step = 0; step < totalSteps; step++) {
    const beat = step * 0.25;
    const stepInBar = step % 16;
    let note = root;
    let velocity = 0.72;

    if (stepInBar === 0 || stepInBar === 8) {
      velocity = 0.96;
    } else if (stepInBar === 3 || stepInBar === 11) {
      note = octave;
      velocity = 0.84;
    } else if (stepInBar === 6 || stepInBar === 14) {
      note = stepInBar === 14 ? fifth : octave;
      velocity = 0.8;
    } else if (stepInBar % 2 === 0) {
      velocity = 0.78;
    } else {
      velocity = 0.62;
    }

    notes.push({
      beat,
      note,
      duration: '16n',
      velocity,
    });
  }
  return notes;
}

/**
 * Helper to generate sparkling 16th-note stereo arpeggio patterns over a 4-note voicing.
 */
function buildCyberArp(chord: [string, string, string, string], bars = 2): ScoreNote[] {
  const patternIdx = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 3, 1, 3, 2, 1, 2];
  const notes: ScoreNote[] = [];
  for (let bar = 0; bar < bars; bar++) {
    for (let step = 0; step < 16; step++) {
      const idx = patternIdx[step];
      const beat = bar * 4 + step * 0.25;
      const pan = step % 2 === 0 ? -0.34 : 0.34;
      const velocity = step % 4 === 0 ? 0.88 : step % 2 === 0 ? 0.72 : 0.58;
      notes.push({
        beat,
        note: chord[idx],
        duration: '16n',
        velocity,
        pan,
      });
    }
  }
  return notes;
}

/**
 * Helper to build crisp 16th hi-hat groove with open hi-hat offbeat shimmer.
 */
function buildHatGroove(intense: boolean): ScoreNote[] {
  const notes: ScoreNote[] = [];
  for (let step = 0; step < 16; step++) {
    const beat = step * 0.25;
    const isOffbeat8th = step === 2 || step === 6 || step === 10 || step === 14;
    const isOpen = intense && (step === 6 || step === 14);

    if (!intense && step % 2 === 1 && step !== 7 && step !== 15) {
      continue;
    }

    notes.push({
      beat,
      note: isOpen ? 'OH' : 'CH',
      duration: isOpen ? '8n' : '16n',
      velocity: isOpen ? 0.76 : isOffbeat8th ? 0.72 : step % 4 === 0 ? 0.55 : 0.4,
      pan: step % 2 === 0 ? 0.16 : -0.1,
    });
  }
  return notes;
}

export const neonCyberspaceScore: ScoreFile = {
  formatVersion: '1.0',
  meta: {
    title: 'Neon Cyberspace',
    subtitle: '霓虹赛博空间 · 纯 WebAudio 程序合成原创曲',
    composer: 'WebAudio Procedural Engine',
    bpm: 118,
    timeSignature: [4, 4],
    keySignature: 'D Minor',
    totalBars: 64,
    theme: 'Neon Cyberspace',
  },
  sections: [
    {
      id: 'intro',
      name: '01. Boot Sequence',
      zhName: '启动序列',
      startBar: 1,
      endBar: 8,
      description: '全息铺底与晶格钟琴在卷积混响中苏醒，霓虹琶音在第 5 小节渐入。',
    },
    {
      id: 'grid',
      name: '02. Neon Grid',
      zhName: '霓虹网格',
      startBar: 9,
      endBar: 16,
      description: '十六分律动贝斯与脉冲底鼓锁定节拍，构建高速赛博网格律动。',
    },
    {
      id: 'mainframe',
      name: '03. Cyberspace Mainframe',
      zhName: '核心主网',
      startBar: 17,
      endBar: 32,
      description: '门限军鼓全面展开，赛博主音奏响核心主题旋律与高八度呼应。',
    },
    {
      id: 'breakdown',
      name: '04. Hologram Rain',
      zhName: '全息雨幕',
      startBar: 33,
      endBar: 40,
      description: '鼓组隐去，晶格 FM 钟琴如霓虹雨滴般洒落在宽广的氛围和声之上。',
    },
    {
      id: 'overdrive',
      name: '05. Overdrive Horizon',
      zhName: '超频地平线',
      startBar: 41,
      endBar: 56,
      description: '和声上行推进至高潮段落，全声部能量释放并攀升至最高音区。',
    },
    {
      id: 'outro',
      name: '06. Signal Decay',
      zhName: '信号余韵',
      startBar: 57,
      endBar: 64,
      description: '节拍逐层剥离，主音回归 D 小调主音，最终消融在混响尾音中。',
    },
  ],
  patterns: {
    // ==================== DRUMS ====================
    kick_four: {
      id: 'kick_four',
      bars: 1,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.96 },
        { beat: 1, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 2, note: 'KD', duration: '4n', velocity: 0.94 },
        { beat: 3, note: 'KD', duration: '4n', velocity: 0.9 },
      ],
    },
    kick_drive: {
      id: 'kick_drive',
      bars: 2,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.98 },
        { beat: 1, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 2, note: 'KD', duration: '4n', velocity: 0.96 },
        { beat: 3, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 3.75, note: 'KD', duration: '16n', velocity: 0.78 },
        { beat: 4, note: 'KD', duration: '4n', velocity: 0.98 },
        { beat: 5, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 6, note: 'KD', duration: '4n', velocity: 0.95 },
        { beat: 6.75, note: 'KD', duration: '16n', velocity: 0.74 },
        { beat: 7, note: 'KD', duration: '4n', velocity: 0.92 },
      ],
    },
    snare_backbeat: {
      id: 'snare_backbeat',
      bars: 1,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.96 },
      ],
    },
    snare_fill_build: {
      id: 'snare_fill_build',
      bars: 2,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.72 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.78 },
        { beat: 4, note: 'SN', duration: '8n', velocity: 0.65 },
        { beat: 4.5, note: 'SN', duration: '8n', velocity: 0.72 },
        { beat: 5, note: 'SN', duration: '8n', velocity: 0.78 },
        { beat: 5.5, note: 'SN', duration: '8n', velocity: 0.84 },
        { beat: 6, note: 'SN', duration: '16n', velocity: 0.8 },
        { beat: 6.25, note: 'SN', duration: '16n', velocity: 0.84 },
        { beat: 6.5, note: 'SN', duration: '16n', velocity: 0.88 },
        { beat: 6.75, note: 'SN', duration: '16n', velocity: 0.92 },
        { beat: 7, note: 'SN', duration: '8n', velocity: 0.98 },
        { beat: 7.5, note: 'SN', duration: '8n', velocity: 1.0 },
      ],
    },
    snare_turnaround: {
      id: 'snare_turnaround',
      bars: 1,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.92 },
        { beat: 2.75, note: 'SN', duration: '16n', velocity: 0.74 },
        { beat: 3, note: 'SN', duration: '8n', velocity: 0.96 },
        { beat: 3.5, note: 'SN', duration: '16n', velocity: 0.84 },
        { beat: 3.75, note: 'SN', duration: '16n', velocity: 0.94 },
      ],
    },
    hat_light: {
      id: 'hat_light',
      bars: 1,
      notes: buildHatGroove(false),
    },
    hat_full: {
      id: 'hat_full',
      bars: 1,
      notes: buildHatGroove(true),
    },

    // ==================== PULSE BASS ====================
    bass_dm_2m: { id: 'bass_dm_2m', bars: 2, notes: buildDrivingBass('D2', 'D3', 'A2', 2) },
    bass_bb_2m: { id: 'bass_bb_2m', bars: 2, notes: buildDrivingBass('Bb1', 'Bb2', 'F2', 2) },
    bass_gm_2m: { id: 'bass_gm_2m', bars: 2, notes: buildDrivingBass('G1', 'G2', 'D2', 2) },
    bass_a_2m: {
      id: 'bass_a_2m',
      bars: 2,
      notes: [
        ...buildDrivingBass('A1', 'A2', 'E2', 1),
        ...buildDrivingBass('A1', 'A2', 'C#2', 1).map((n) => ({ ...n, beat: n.beat + 4 })),
      ],
    },
    bass_f_2m: { id: 'bass_f_2m', bars: 2, notes: buildDrivingBass('F1', 'F2', 'C2', 2) },
    bass_c_2m: { id: 'bass_c_2m', bars: 2, notes: buildDrivingBass('C2', 'C3', 'G2', 2) },
    bass_gm_a_2m: {
      id: 'bass_gm_a_2m',
      bars: 2,
      notes: [
        ...buildDrivingBass('G1', 'G2', 'D2', 1),
        ...buildDrivingBass('A1', 'A2', 'C#2', 1).map((n) => ({ ...n, beat: n.beat + 4 })),
      ],
    },
    bass_swell_build: {
      id: 'bass_swell_build',
      bars: 4,
      notes: [
        ...buildDrivingBass('D2', 'D3', 'A2', 2).map((n, idx) => ({
          ...n,
          velocity: 0.35 + (idx / 64) * 0.35,
        })),
        ...buildDrivingBass('A1', 'A2', 'E2', 2).map((n, idx) => ({
          ...n,
          beat: n.beat + 8,
          velocity: 0.6 + (idx / 64) * 0.35,
        })),
      ],
    },

    // ==================== CYBER ARP ====================
    arp_dm9: { id: 'arp_dm9', bars: 2, notes: buildCyberArp(['D4', 'F4', 'A4', 'E5'], 2) },
    arp_bbmaj7: { id: 'arp_bbmaj7', bars: 2, notes: buildCyberArp(['Bb3', 'D4', 'F4', 'A4'], 2) },
    arp_gm9: { id: 'arp_gm9', bars: 2, notes: buildCyberArp(['G3', 'Bb3', 'D4', 'A4'], 2) },
    arp_a7: {
      id: 'arp_a7',
      bars: 2,
      notes: [
        ...buildCyberArp(['A3', 'D4', 'E4', 'G4'], 1),
        ...buildCyberArp(['A3', 'C#4', 'E4', 'G4'], 1).map((n) => ({ ...n, beat: n.beat + 4 })),
      ],
    },
    arp_fmaj7: { id: 'arp_fmaj7', bars: 2, notes: buildCyberArp(['F4', 'A4', 'C5', 'E5'], 2) },
    arp_cadd9: { id: 'arp_cadd9', bars: 2, notes: buildCyberArp(['C4', 'E4', 'G4', 'D5'], 2) },
    arp_gm_a: {
      id: 'arp_gm_a',
      bars: 2,
      notes: [
        ...buildCyberArp(['G3', 'Bb3', 'D4', 'F4'], 1),
        ...buildCyberArp(['A3', 'C#4', 'E4', 'A4'], 1).map((n) => ({ ...n, beat: n.beat + 4 })),
      ],
    },

    // ==================== HOLO PAD (CHORDS) ====================
    pad_theme_8m: {
      id: 'pad_theme_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['D3', 'A3', 'E4', 'F4'], duration: '2m', velocity: 0.85 },
        { beat: 8, note: ['Bb2', 'F3', 'A3', 'D4'], duration: '2m', velocity: 0.82 },
        { beat: 16, note: ['G2', 'D3', 'A3', 'Bb3'], duration: '2m', velocity: 0.84 },
        { beat: 24, note: ['A2', 'E3', 'G3', 'D4'], duration: '1m', velocity: 0.8 },
        { beat: 28, note: ['A2', 'E3', 'G3', 'C#4'], duration: '1m', velocity: 0.88 },
      ],
    },
    pad_breakdown_8m: {
      id: 'pad_breakdown_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['Bb2', 'F3', 'A3', 'D4'], duration: '2m', velocity: 0.86 },
        { beat: 8, note: ['C3', 'G3', 'A3', 'E4'], duration: '2m', velocity: 0.84 },
        { beat: 16, note: ['D3', 'A3', 'E4', 'F4'], duration: '2m', velocity: 0.88 },
        { beat: 24, note: ['A2', 'E3', 'G3', 'D4'], duration: '1m', velocity: 0.85 },
        { beat: 28, note: ['A2', 'E3', 'A3', 'C#4'], duration: '1m', velocity: 0.92 },
      ],
    },
    pad_overdrive_a_8m: {
      id: 'pad_overdrive_a_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['D3', 'A3', 'D4', 'F4'], duration: '2m', velocity: 0.92 },
        { beat: 8, note: ['F3', 'C4', 'E4', 'A4'], duration: '2m', velocity: 0.9 },
        { beat: 16, note: ['C3', 'G3', 'D4', 'E4'], duration: '2m', velocity: 0.88 },
        { beat: 24, note: ['G2', 'D3', 'Bb3', 'F4'], duration: '1m', velocity: 0.88 },
        { beat: 28, note: ['A2', 'E3', 'A3', 'C#4'], duration: '1m', velocity: 0.94 },
      ],
    },
    pad_overdrive_b_8m: {
      id: 'pad_overdrive_b_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['Bb2', 'F3', 'A3', 'D4'], duration: '2m', velocity: 0.94 },
        { beat: 8, note: ['C3', 'G3', 'D4', 'E4'], duration: '2m', velocity: 0.92 },
        { beat: 16, note: ['D3', 'A3', 'E4', 'F4'], duration: '2m', velocity: 0.96 },
        { beat: 24, note: ['G2', 'D3', 'Bb3', 'F4'], duration: '1m', velocity: 0.88 },
        { beat: 28, note: ['A2', 'E3', 'G3', 'C#4'], duration: '1m', velocity: 0.95 },
      ],
    },
    pad_outro_8m: {
      id: 'pad_outro_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['D3', 'A3', 'E4', 'F4'], duration: '2m', velocity: 0.78 },
        { beat: 8, note: ['Bb2', 'F3', 'A3', 'D4'], duration: '2m', velocity: 0.72 },
        { beat: 16, note: ['D3', 'A3', 'E4', 'F4'], duration: '4m', velocity: 0.68 },
      ],
    },

    // ==================== NEON LEAD (MELODY) ====================
    lead_theme_a1: {
      id: 'lead_theme_a1',
      bars: 8,
      notes: [
        // Bars 1-2 (Dm9)
        { beat: 0, note: 'D5', duration: '4n.', velocity: 0.92 },
        { beat: 1.5, note: 'F5', duration: '8n', velocity: 0.86 },
        { beat: 2, note: 'A5', duration: '2n', velocity: 0.96 },
        { beat: 4, note: 'G5', duration: '4n', velocity: 0.88 },
        { beat: 5, note: 'F5', duration: '4n', velocity: 0.86 },
        { beat: 6, note: 'E5', duration: '4n.', velocity: 0.84 },
        { beat: 7.5, note: 'D5', duration: '8n', velocity: 0.82 },

        // Bars 3-4 (BbMaj7)
        { beat: 8, note: 'F5', duration: '2n', velocity: 0.92 },
        { beat: 10, note: 'D5', duration: '4n', velocity: 0.84 },
        { beat: 11, note: 'C5', duration: '4n', velocity: 0.82 },
        { beat: 12, note: 'D5', duration: '2n.', velocity: 0.9 },
        { beat: 15, note: 'F5', duration: '4n', velocity: 0.86 },

        // Bars 5-6 (Gm9)
        { beat: 16, note: 'G5', duration: '4n.', velocity: 0.94 },
        { beat: 17.5, note: 'A5', duration: '8n', velocity: 0.9 },
        { beat: 18, note: 'Bb5', duration: '2n', velocity: 0.98 },
        { beat: 20, note: 'A5', duration: '4n', velocity: 0.9 },
        { beat: 21, note: 'G5', duration: '4n', velocity: 0.86 },
        { beat: 22, note: 'F5', duration: '2n', velocity: 0.88 },

        // Bars 7-8 (A7sus4 -> A7)
        { beat: 24, note: 'E5', duration: '2n', velocity: 0.9 },
        { beat: 26, note: 'G5', duration: '4n', velocity: 0.88 },
        { beat: 27, note: 'F5', duration: '4n', velocity: 0.86 },
        { beat: 28, note: 'E5', duration: '2n', velocity: 0.92 },
        { beat: 30, note: 'C#5', duration: '2n', velocity: 0.88 },
      ],
    },
    lead_theme_a2: {
      id: 'lead_theme_a2',
      bars: 8,
      notes: [
        // Elevated answering statement
        { beat: 0, note: 'D5', duration: '4n.', velocity: 0.94 },
        { beat: 1.5, note: 'F5', duration: '8n', velocity: 0.88 },
        { beat: 2, note: 'A5', duration: '4n.', velocity: 0.96 },
        { beat: 3.5, note: 'C6', duration: '8n', velocity: 0.98 },
        { beat: 4, note: 'A5', duration: '2n', velocity: 0.92 },
        { beat: 6, note: 'G5', duration: '4n', velocity: 0.86 },
        { beat: 7, note: 'F5', duration: '4n', velocity: 0.86 },

        { beat: 8, note: 'D5', duration: '4n.', velocity: 0.9 },
        { beat: 9.5, note: 'F5', duration: '8n', velocity: 0.88 },
        { beat: 10, note: 'A5', duration: '2n', velocity: 0.94 },
        { beat: 12, note: 'Bb5', duration: '4n', velocity: 0.96 },
        { beat: 13, note: 'A5', duration: '4n', velocity: 0.9 },
        { beat: 14, note: 'F5', duration: '2n', velocity: 0.86 },

        { beat: 16, note: 'G5', duration: '4n.', velocity: 0.94 },
        { beat: 17.5, note: 'Bb5', duration: '8n', velocity: 0.92 },
        { beat: 18, note: 'D6', duration: '2n', velocity: 1.0 },
        { beat: 20, note: 'C6', duration: '4n', velocity: 0.94 },
        { beat: 21, note: 'Bb5', duration: '4n', velocity: 0.9 },
        { beat: 22, note: 'A5', duration: '2n', velocity: 0.92 },

        { beat: 24, note: 'G5', duration: '4n', velocity: 0.88 },
        { beat: 25, note: 'A5', duration: '4n', velocity: 0.92 },
        { beat: 26, note: 'E5', duration: '2n', velocity: 0.88 },
        { beat: 28, note: 'A5', duration: '2n', velocity: 0.92 },
        { beat: 30, note: 'G5', duration: '4n', velocity: 0.84 },
        { beat: 31, note: 'E5', duration: '4n', velocity: 0.82 },
      ],
    },
    lead_breakdown_echo: {
      id: 'lead_breakdown_echo',
      bars: 8,
      notes: [
        { beat: 2, note: 'A5', duration: '2n.', velocity: 0.72 },
        { beat: 6, note: 'F5', duration: '2n', velocity: 0.66 },
        { beat: 10, note: 'G5', duration: '2n.', velocity: 0.72 },
        { beat: 14, note: 'E5', duration: '2n', velocity: 0.65 },
        { beat: 18, note: 'F5', duration: '2n', velocity: 0.74 },
        { beat: 20, note: 'A5', duration: '2n.', velocity: 0.78 },
        { beat: 26, note: 'G5', duration: '4n', velocity: 0.76 },
        { beat: 27, note: 'F5', duration: '4n', velocity: 0.78 },
        { beat: 28, note: 'E5', duration: '1n', velocity: 0.84 },
      ],
    },
    lead_overdrive_a: {
      id: 'lead_overdrive_a',
      bars: 8,
      notes: [
        // Soaring Anthem (Dm -> F -> C -> Gm/A)
        { beat: 0, note: 'D6', duration: '4n.', velocity: 1.0 },
        { beat: 1.5, note: 'C6', duration: '8n', velocity: 0.94 },
        { beat: 2, note: 'A5', duration: '2n', velocity: 0.96 },
        { beat: 4, note: 'F5', duration: '4n', velocity: 0.9 },
        { beat: 5, note: 'G5', duration: '4n', velocity: 0.92 },
        { beat: 6, note: 'A5', duration: '2n', velocity: 0.96 },

        { beat: 8, note: 'C6', duration: '4n.', velocity: 0.98 },
        { beat: 9.5, note: 'D6', duration: '8n', velocity: 0.96 },
        { beat: 10, note: 'E6', duration: '2n', velocity: 1.0 },
        { beat: 12, note: 'D6', duration: '4n', velocity: 0.94 },
        { beat: 13, note: 'C6', duration: '4n', velocity: 0.92 },
        { beat: 14, note: 'A5', duration: '2n', velocity: 0.92 },

        { beat: 16, note: 'G5', duration: '4n.', velocity: 0.94 },
        { beat: 17.5, note: 'A5', duration: '8n', velocity: 0.92 },
        { beat: 18, note: 'C6', duration: '2n', velocity: 0.98 },
        { beat: 20, note: 'B5', duration: '4n', velocity: 0.9 },
        { beat: 21, note: 'C6', duration: '4n', velocity: 0.94 },
        { beat: 22, note: 'G5', duration: '2n', velocity: 0.9 },

        { beat: 24, note: 'Bb5', duration: '4n.', velocity: 0.96 },
        { beat: 25.5, note: 'A5', duration: '8n', velocity: 0.92 },
        { beat: 26, note: 'G5', duration: '2n', velocity: 0.92 },
        { beat: 28, note: 'A5', duration: '2n', velocity: 0.96 },
        { beat: 30, note: 'E5', duration: '4n', velocity: 0.88 },
        { beat: 31, note: 'A5', duration: '4n', velocity: 0.92 },
      ],
    },
    lead_overdrive_b: {
      id: 'lead_overdrive_b',
      bars: 8,
      notes: [
        // Climax Peak (Bb -> C -> Dm -> Gm/A)
        { beat: 0, note: 'Bb5', duration: '4n.', velocity: 0.98 },
        { beat: 1.5, note: 'A5', duration: '8n', velocity: 0.94 },
        { beat: 2, note: 'F5', duration: '2n', velocity: 0.94 },
        { beat: 4, note: 'D5', duration: '4n', velocity: 0.88 },
        { beat: 5, note: 'F5', duration: '4n', velocity: 0.92 },
        { beat: 6, note: 'A5', duration: '2n', velocity: 0.96 },

        { beat: 8, note: 'G5', duration: '4n.', velocity: 0.96 },
        { beat: 9.5, note: 'A5', duration: '8n', velocity: 0.94 },
        { beat: 10, note: 'C6', duration: '2n', velocity: 0.98 },
        { beat: 12, note: 'E6', duration: '4n', velocity: 1.0 },
        { beat: 13, note: 'D6', duration: '4n', velocity: 0.96 },
        { beat: 14, note: 'C6', duration: '2n', velocity: 0.94 },

        { beat: 16, note: 'D6', duration: '2n.', velocity: 1.0 },
        { beat: 19, note: 'C6', duration: '4n', velocity: 0.94 },
        { beat: 20, note: 'A5', duration: '2n', velocity: 0.94 },
        { beat: 22, note: 'F5', duration: '4n', velocity: 0.9 },
        { beat: 23, note: 'G5', duration: '4n', velocity: 0.92 },

        { beat: 24, note: 'Bb5', duration: '2n', velocity: 0.96 },
        { beat: 26, note: 'A5', duration: '4n', velocity: 0.92 },
        { beat: 27, note: 'G5', duration: '4n', velocity: 0.9 },
        { beat: 28, note: 'A5', duration: '2n', velocity: 0.96 },
        { beat: 30, note: 'C#6', duration: '2n', velocity: 0.96 },
      ],
    },
    lead_outro_resolve: {
      id: 'lead_outro_resolve',
      bars: 4,
      notes: [
        { beat: 0, note: 'D6', duration: '2n', velocity: 0.86 },
        { beat: 2, note: 'A5', duration: '2n', velocity: 0.78 },
        { beat: 4, note: 'F5', duration: '2n.', velocity: 0.74 },
        { beat: 7, note: 'E5', duration: '4n', velocity: 0.7 },
        { beat: 8, note: 'D5', duration: '2m', velocity: 0.76 },
      ],
    },

    // ==================== GLASS BELL (FM SPARKLES) ====================
    bell_intro_8m: {
      id: 'bell_intro_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'A5', duration: '2n', velocity: 0.72, pan: -0.45 },
        { beat: 3, note: 'E6', duration: '2n', velocity: 0.66, pan: 0.45 },
        { beat: 6, note: 'D6', duration: '2n', velocity: 0.68, pan: -0.25 },
        { beat: 8, note: 'F5', duration: '2n', velocity: 0.66, pan: 0.35 },
        { beat: 11, note: 'A5', duration: '2n', velocity: 0.7, pan: -0.4 },
        { beat: 14, note: 'D6', duration: '2n', velocity: 0.68, pan: 0.4 },
        { beat: 16, note: 'Bb5', duration: '2n', velocity: 0.72, pan: -0.35 },
        { beat: 20, note: 'A5', duration: '2n', velocity: 0.68, pan: 0.35 },
        { beat: 24, note: 'G5', duration: '2n', velocity: 0.7, pan: -0.3 },
        { beat: 28, note: 'E5', duration: '2n', velocity: 0.72, pan: 0.3 },
        { beat: 30, note: 'A5', duration: '2n', velocity: 0.76, pan: 0 },
      ],
    },
    bell_counter_8m: {
      id: 'bell_counter_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'E6', duration: '4n', velocity: 0.68, pan: -0.45 },
        { beat: 2, note: 'D6', duration: '4n', velocity: 0.64, pan: 0.45 },
        { beat: 6, note: 'A5', duration: '2n', velocity: 0.66, pan: -0.35 },
        { beat: 8, note: 'D6', duration: '4n', velocity: 0.7, pan: 0.4 },
        { beat: 12, note: 'A5', duration: '2n', velocity: 0.64, pan: -0.4 },
        { beat: 16, note: 'D6', duration: '4n', velocity: 0.72, pan: 0.45 },
        { beat: 20, note: 'Bb5', duration: '4n', velocity: 0.68, pan: -0.45 },
        { beat: 24, note: 'A5', duration: '4n', velocity: 0.7, pan: 0.35 },
        { beat: 28, note: 'E6', duration: '2n', velocity: 0.76, pan: 0 },
      ],
    },
    bell_rain_8m: {
      id: 'bell_rain_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'D6', duration: '8n', velocity: 0.76, pan: -0.55 },
        { beat: 1, note: 'A5', duration: '8n', velocity: 0.68, pan: 0.45 },
        { beat: 2.5, note: 'F5', duration: '4n', velocity: 0.64, pan: -0.3 },
        { beat: 4, note: 'D6', duration: '8n', velocity: 0.74, pan: 0.55 },
        { beat: 5.5, note: 'A5', duration: '4n', velocity: 0.68, pan: -0.4 },

        { beat: 8, note: 'E6', duration: '8n', velocity: 0.78, pan: -0.5 },
        { beat: 9, note: 'C6', duration: '8n', velocity: 0.7, pan: 0.5 },
        { beat: 10.5, note: 'G5', duration: '4n', velocity: 0.66, pan: -0.35 },
        { beat: 12, note: 'D6', duration: '4n', velocity: 0.74, pan: 0.4 },
        { beat: 14, note: 'C6', duration: '4n', velocity: 0.68, pan: -0.4 },

        { beat: 16, note: 'F6', duration: '8n', velocity: 0.76, pan: 0.55 },
        { beat: 17.5, note: 'E6', duration: '8n', velocity: 0.72, pan: -0.45 },
        { beat: 19, note: 'D6', duration: '4n', velocity: 0.74, pan: 0.35 },
        { beat: 21, note: 'A5', duration: '2n', velocity: 0.68, pan: -0.3 },

        { beat: 24, note: 'E6', duration: '4n', velocity: 0.76, pan: 0.4 },
        { beat: 26, note: 'D6', duration: '4n', velocity: 0.74, pan: -0.4 },
        { beat: 28, note: 'C#6', duration: '2n', velocity: 0.8, pan: 0.25 },
        { beat: 30, note: 'E6', duration: '2n', velocity: 0.84, pan: -0.25 },
      ],
    },
    bell_outro_4m: {
      id: 'bell_outro_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'A5', duration: '2n', velocity: 0.68, pan: -0.4 },
        { beat: 4, note: 'E6', duration: '2n', velocity: 0.62, pan: 0.4 },
        { beat: 8, note: 'D6', duration: '1n', velocity: 0.72, pan: 0 },
      ],
    },

    // ==================== CYBER RISER (FX) ====================
    riser_2m: {
      id: 'riser_2m',
      bars: 2,
      notes: [{ beat: 0, note: 'D3', duration: '2m', velocity: 0.82 }],
    },
  },
  tracks: [
    {
      id: 'track_kick',
      name: 'Cyber Kick',
      voice: 'cyberKick',
      pan: 0,
      arrangements: [
        { bar: 9, pattern: 'kick_four', repeat: 8 },
        { bar: 17, pattern: 'kick_drive', repeat: 8 },
        { bar: 41, pattern: 'kick_drive', repeat: 8 },
        { bar: 57, pattern: 'kick_four', repeat: 4, velocityScale: 0.75 },
      ],
    },
    {
      id: 'track_snare',
      name: 'Gated Snare',
      voice: 'gatedSnare',
      pan: 0,
      arrangements: [
        { bar: 15, pattern: 'snare_fill_build', repeat: 1 },
        { bar: 17, pattern: 'snare_backbeat', repeat: 7 },
        { bar: 24, pattern: 'snare_turnaround', repeat: 1 },
        { bar: 25, pattern: 'snare_backbeat', repeat: 7 },
        { bar: 32, pattern: 'snare_turnaround', repeat: 1 },
        { bar: 39, pattern: 'snare_fill_build', repeat: 1 },
        { bar: 41, pattern: 'snare_backbeat', repeat: 7 },
        { bar: 48, pattern: 'snare_turnaround', repeat: 1 },
        { bar: 49, pattern: 'snare_backbeat', repeat: 7 },
        { bar: 56, pattern: 'snare_turnaround', repeat: 1 },
      ],
    },
    {
      id: 'track_hat',
      name: 'Neon Hi-Hat',
      voice: 'neonHat',
      pan: 0.1,
      arrangements: [
        { bar: 9, pattern: 'hat_light', repeat: 8 },
        { bar: 17, pattern: 'hat_full', repeat: 16 },
        { bar: 41, pattern: 'hat_full', repeat: 16 },
        { bar: 57, pattern: 'hat_light', repeat: 4, velocityScale: 0.65 },
      ],
    },
    {
      id: 'track_bass',
      name: 'Pulse Bass',
      voice: 'pulseBass',
      pan: 0,
      arrangements: [
        // Section 2: Neon Grid (Bars 9-16)
        { bar: 9, pattern: 'bass_dm_2m' },
        { bar: 11, pattern: 'bass_bb_2m' },
        { bar: 13, pattern: 'bass_gm_2m' },
        { bar: 15, pattern: 'bass_a_2m' },
        // Section 3: Mainframe (Bars 17-32)
        { bar: 17, pattern: 'bass_dm_2m' },
        { bar: 19, pattern: 'bass_bb_2m' },
        { bar: 21, pattern: 'bass_gm_2m' },
        { bar: 23, pattern: 'bass_a_2m' },
        { bar: 25, pattern: 'bass_dm_2m' },
        { bar: 27, pattern: 'bass_bb_2m' },
        { bar: 29, pattern: 'bass_gm_2m' },
        { bar: 31, pattern: 'bass_a_2m' },
        // Section 4: Breakdown build-in (Bars 37-40)
        { bar: 37, pattern: 'bass_swell_build' },
        // Section 5: Overdrive Horizon (Bars 41-56)
        { bar: 41, pattern: 'bass_dm_2m', velocityScale: 1.05 },
        { bar: 43, pattern: 'bass_f_2m', velocityScale: 1.05 },
        { bar: 45, pattern: 'bass_c_2m', velocityScale: 1.05 },
        { bar: 47, pattern: 'bass_gm_a_2m', velocityScale: 1.05 },
        { bar: 49, pattern: 'bass_bb_2m', velocityScale: 1.05 },
        { bar: 51, pattern: 'bass_c_2m', velocityScale: 1.05 },
        { bar: 53, pattern: 'bass_dm_2m', velocityScale: 1.05 },
        { bar: 55, pattern: 'bass_gm_a_2m', velocityScale: 1.05 },
        // Section 6: Signal Decay (Bars 57-60)
        { bar: 57, pattern: 'bass_dm_2m', velocityScale: 0.68 },
        { bar: 59, pattern: 'bass_bb_2m', velocityScale: 0.52 },
      ],
    },
    {
      id: 'track_arp',
      name: 'Cyber Arp',
      voice: 'cyberArp',
      pan: 0,
      arrangements: [
        // Fade in late intro (Bars 5-8)
        { bar: 5, pattern: 'arp_gm9', velocityScale: 0.58 },
        { bar: 7, pattern: 'arp_a7', velocityScale: 0.72 },
        // Neon Grid (Bars 9-16)
        { bar: 9, pattern: 'arp_dm9', velocityScale: 0.86 },
        { bar: 11, pattern: 'arp_bbmaj7', velocityScale: 0.86 },
        { bar: 13, pattern: 'arp_gm9', velocityScale: 0.88 },
        { bar: 15, pattern: 'arp_a7', velocityScale: 0.94 },
        // Mainframe (Bars 17-32)
        { bar: 17, pattern: 'arp_dm9', velocityScale: 0.9 },
        { bar: 19, pattern: 'arp_bbmaj7', velocityScale: 0.9 },
        { bar: 21, pattern: 'arp_gm9', velocityScale: 0.9 },
        { bar: 23, pattern: 'arp_a7', velocityScale: 0.92 },
        { bar: 25, pattern: 'arp_dm9', velocityScale: 0.94 },
        { bar: 27, pattern: 'arp_bbmaj7', velocityScale: 0.94 },
        { bar: 29, pattern: 'arp_gm9', velocityScale: 0.94 },
        { bar: 31, pattern: 'arp_a7', velocityScale: 0.96 },
        // Overdrive Horizon (Bars 41-56)
        { bar: 41, pattern: 'arp_dm9', velocityScale: 0.96 },
        { bar: 43, pattern: 'arp_fmaj7', velocityScale: 0.96 },
        { bar: 45, pattern: 'arp_cadd9', velocityScale: 0.96 },
        { bar: 47, pattern: 'arp_gm_a', velocityScale: 0.96 },
        { bar: 49, pattern: 'arp_bbmaj7', velocityScale: 0.98 },
        { bar: 51, pattern: 'arp_cadd9', velocityScale: 0.98 },
        { bar: 53, pattern: 'arp_dm9', velocityScale: 1.0 },
        { bar: 55, pattern: 'arp_gm_a', velocityScale: 0.98 },
        // Outro (Bars 57-62)
        { bar: 57, pattern: 'arp_dm9', velocityScale: 0.72 },
        { bar: 59, pattern: 'arp_bbmaj7', velocityScale: 0.56 },
        { bar: 61, pattern: 'arp_dm9', velocityScale: 0.4 },
      ],
    },
    {
      id: 'track_pad',
      name: 'Holo Pad',
      voice: 'holoPad',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'pad_theme_8m', velocityScale: 0.95 },
        { bar: 9, pattern: 'pad_theme_8m', velocityScale: 0.78 },
        { bar: 17, pattern: 'pad_theme_8m', velocityScale: 0.75 },
        { bar: 25, pattern: 'pad_theme_8m', velocityScale: 0.85 },
        { bar: 33, pattern: 'pad_breakdown_8m', velocityScale: 1.0 },
        { bar: 41, pattern: 'pad_overdrive_a_8m', velocityScale: 0.92 },
        { bar: 49, pattern: 'pad_overdrive_b_8m', velocityScale: 0.96 },
        { bar: 57, pattern: 'pad_outro_8m', velocityScale: 0.88 },
      ],
    },
    {
      id: 'track_lead',
      name: 'Neon Lead',
      voice: 'neonLead',
      pan: 0,
      arrangements: [
        { bar: 17, pattern: 'lead_theme_a1' },
        { bar: 25, pattern: 'lead_theme_a2' },
        { bar: 33, pattern: 'lead_breakdown_echo', velocityScale: 0.82 },
        { bar: 41, pattern: 'lead_overdrive_a' },
        { bar: 49, pattern: 'lead_overdrive_b' },
        { bar: 57, pattern: 'lead_outro_resolve' },
      ],
    },
    {
      id: 'track_bell',
      name: 'Glass Bell',
      voice: 'glassBell',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'bell_intro_8m' },
        { bar: 25, pattern: 'bell_counter_8m', velocityScale: 0.85 },
        { bar: 33, pattern: 'bell_rain_8m', velocityScale: 0.95 },
        { bar: 49, pattern: 'bell_counter_8m', velocityScale: 0.92 },
        { bar: 61, pattern: 'bell_outro_4m', velocityScale: 0.85 },
      ],
    },
    {
      id: 'track_riser',
      name: 'Cyber Riser',
      voice: 'cyberRiser',
      pan: 0,
      arrangements: [
        { bar: 7, pattern: 'riser_2m', velocityScale: 0.72 },
        { bar: 15, pattern: 'riser_2m', velocityScale: 0.84 },
        { bar: 39, pattern: 'riser_2m', velocityScale: 0.95 },
      ],
    },
  ],
};
