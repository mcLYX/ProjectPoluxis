import { ScoreFile, ScoreNote } from '../reader/types';

/**
 * Floating syncopated space-bass pattern (8th + 16th orbital push) over 2 bars.
 */
function buildDriftBass(
  root: string,
  fifth: string,
  octave: string,
  bars = 2
): ScoreNote[] {
  const notes: ScoreNote[] = [];
  // Sparse, breathing groove compared to driving 16ths
  const stepTemplate: Array<{ step: number; pitch: 'root' | 'fifth' | 'oct'; dur: string; vel: number }> = [
    { step: 0, pitch: 'root', dur: '8n.', vel: 0.94 },
    { step: 3, pitch: 'root', dur: '16n', vel: 0.7 },
    { step: 4, pitch: 'fifth', dur: '8n', vel: 0.78 },
    { step: 6, pitch: 'oct', dur: '8n', vel: 0.84 },
    { step: 8, pitch: 'root', dur: '8n.', vel: 0.9 },
    { step: 11, pitch: 'root', dur: '16n', vel: 0.68 },
    { step: 12, pitch: 'oct', dur: '8n', vel: 0.82 },
    { step: 14, pitch: 'fifth', dur: '8n', vel: 0.76 },
  ];

  for (let b = 0; b < bars; b++) {
    for (const item of stepTemplate) {
      const note =
        item.pitch === 'root' ? root : item.pitch === 'fifth' ? fifth : octave;
      notes.push({
        beat: b * 4 + item.step * 0.25,
        note,
        duration: item.dur,
        velocity: item.vel,
      });
    }
  }
  return notes;
}

/**
 * Weightless stereo cascading arpeggio over 4-note extended chords.
 */
function buildNebulaArp(chord: [string, string, string, string], bars = 2): ScoreNote[] {
  // 8th-note + dotted shimmer pattern with gentle stereo sweep
  const pattern: Array<{ beatOffset: number; idx: number; dur: string; vel: number; pan: number }> = [
    { beatOffset: 0, idx: 0, dur: '8n', vel: 0.74, pan: -0.45 },
    { beatOffset: 0.5, idx: 1, dur: '8n', vel: 0.68, pan: -0.2 },
    { beatOffset: 1, idx: 2, dur: '8n', vel: 0.78, pan: 0.15 },
    { beatOffset: 1.5, idx: 3, dur: '8n.', vel: 0.86, pan: 0.45 },
    { beatOffset: 2.25, idx: 2, dur: '16n', vel: 0.62, pan: 0.25 },
    { beatOffset: 2.5, idx: 1, dur: '8n', vel: 0.7, pan: -0.15 },
    { beatOffset: 3, idx: 3, dur: '8n', vel: 0.8, pan: -0.4 },
    { beatOffset: 3.5, idx: 2, dur: '8n', vel: 0.66, pan: 0.35 },
  ];

  const notes: ScoreNote[] = [];
  for (let b = 0; b < bars; b++) {
    for (const step of pattern) {
      notes.push({
        beat: b * 4 + step.beatOffset,
        note: chord[step.idx],
        duration: step.dur,
        velocity: step.vel,
        pan: step.pan,
      });
    }
  }
  return notes;
}

/**
 * Spacious cosmic hi-hat shimmer with subtle offbeat open hats.
 */
function buildCosmicHats(withOpen: boolean): ScoreNote[] {
  const notes: ScoreNote[] = [];
  for (let step = 0; step < 16; step++) {
    if (step % 2 === 1 && step !== 7 && step !== 15) continue;
    const isOpen = withOpen && (step === 14);
    notes.push({
      beat: step * 0.25,
      note: isOpen ? 'OH' : 'CH',
      duration: isOpen ? '8n.' : '16n',
      velocity: isOpen ? 0.64 : step % 4 === 2 ? 0.56 : 0.38,
      pan: step % 4 === 0 ? -0.22 : 0.24,
    });
  }
  return notes;
}

export const nebulaDriftScore: ScoreFile = {
  formatVersion: '1.0',
  meta: {
    title: 'Nebula Drift',
    subtitle: '星云漂流 · 宇宙氛围与零重力合成器原创曲',
    composer: 'WebAudio Procedural Engine',
    bpm: 96,
    timeSignature: [4, 4],
    keySignature: 'E Minor',
    totalBars: 56,
    theme: 'Nebula Drift',
  },
  sections: [
    {
      id: 'horizon',
      name: '01. Deep Space Horizon',
      zhName: '星际地平线',
      startBar: 1,
      endBar: 8,
      description: 'E 小调九和弦全息铺底在长混响中舒展，晶格钟琴勾勒出稀疏星群，霓虹琶音于第 5 小节浮现。',
    },
    {
      id: 'solar_wind',
      name: '02. Solar Wind',
      zhName: '太阳风',
      startBar: 9,
      endBar: 20,
      description: '脉冲底鼓与错位律动贝斯开启轨道推进，带来失重漂浮的宇宙行进感。',
    },
    {
      id: 'nebula_core',
      name: '03. Nebula Core',
      zhName: '星云核心',
      startBar: 21,
      endBar: 36,
      description: '门限军鼓落于开阔反拍，赛博主音以宽广音程奏出星云主题旋律。',
    },
    {
      id: 'zero_g',
      name: '04. Zero-G Void',
      zhName: '零重力虚空',
      startBar: 37,
      endBar: 44,
      description: '鼓组与贝斯退场，和声转向 Am9 与 D9sus4，仅余钟琴雨滴与渐强的频谱推升音效。',
    },
    {
      id: 'event_horizon',
      name: '05. Event Horizon',
      zhName: '视界余晖',
      startBar: 45,
      endBar: 56,
      description: '全声部在高音区绽放，随后逐轨淡出，回归 Em9 星际余韵。',
    },
  ],
  patterns: {
    // ==================== DRUMS ====================
    kick_heartbeat: {
      id: 'kick_heartbeat',
      bars: 2,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.9 },
        { beat: 1.5, note: 'KD', duration: '8n', velocity: 0.72 },
        { beat: 2.5, note: 'KD', duration: '4n', velocity: 0.84 },
        { beat: 4, note: 'KD', duration: '4n', velocity: 0.92 },
        { beat: 5.5, note: 'KD', duration: '8n', velocity: 0.72 },
        { beat: 6.5, note: 'KD', duration: '4n', velocity: 0.84 },
        { beat: 7.75, note: 'KD', duration: '16n', velocity: 0.62 },
      ],
    },
    kick_orbital: {
      id: 'kick_orbital',
      bars: 2,
      notes: [
        { beat: 0, note: 'KD', duration: '4n', velocity: 0.95 },
        { beat: 1.5, note: 'KD', duration: '8n', velocity: 0.76 },
        { beat: 2.5, note: 'KD', duration: '4n', velocity: 0.88 },
        { beat: 4, note: 'KD', duration: '4n', velocity: 0.94 },
        { beat: 5.5, note: 'KD', duration: '8n', velocity: 0.78 },
        { beat: 6.5, note: 'KD', duration: '4n', velocity: 0.86 },
        { beat: 7.5, note: 'KD', duration: '8n', velocity: 0.72 },
      ],
    },
    snare_spacious: {
      id: 'snare_spacious',
      bars: 2,
      notes: [
        { beat: 2, note: 'SN', duration: '4n', velocity: 0.86 },
        { beat: 6, note: 'SN', duration: '4n', velocity: 0.9 },
        { beat: 7.5, note: 'SN', duration: '16n', velocity: 0.56 },
      ],
    },
    snare_climax: {
      id: 'snare_climax',
      bars: 2,
      notes: [
        { beat: 1, note: 'SN', duration: '4n', velocity: 0.78 },
        { beat: 3, note: 'SN', duration: '4n', velocity: 0.88 },
        { beat: 5, note: 'SN', duration: '4n', velocity: 0.8 },
        { beat: 6.75, note: 'SN', duration: '16n', velocity: 0.64 },
        { beat: 7, note: 'SN', duration: '4n', velocity: 0.94 },
      ],
    },
    hat_soft: {
      id: 'hat_soft',
      bars: 1,
      notes: buildCosmicHats(false),
    },
    hat_shimmer: {
      id: 'hat_shimmer',
      bars: 1,
      notes: buildCosmicHats(true),
    },

    // ==================== PULSE BASS ====================
    bass_em_2m: { id: 'bass_em_2m', bars: 2, notes: buildDriftBass('E1', 'B1', 'E2', 2) },
    bass_c_2m: { id: 'bass_c_2m', bars: 2, notes: buildDriftBass('C2', 'G2', 'C3', 2) },
    bass_g_2m: { id: 'bass_g_2m', bars: 2, notes: buildDriftBass('G1', 'D2', 'G2', 2) },
    bass_d_2m: { id: 'bass_d_2m', bars: 2, notes: buildDriftBass('D2', 'A2', 'D3', 2) },
    bass_am_2m: { id: 'bass_am_2m', bars: 2, notes: buildDriftBass('A1', 'E2', 'A2', 2) },
    bass_b_2m: { id: 'bass_b_2m', bars: 2, notes: buildDriftBass('B1', 'F#2', 'B2', 2) },

    // ==================== CYBER ARP ====================
    arp_em9: { id: 'arp_em9', bars: 2, notes: buildNebulaArp(['E4', 'G4', 'B4', 'F#5'], 2) },
    arp_cmaj7: { id: 'arp_cmaj7', bars: 2, notes: buildNebulaArp(['C4', 'E4', 'G4', 'B4'], 2) },
    arp_gmaj7: { id: 'arp_gmaj7', bars: 2, notes: buildNebulaArp(['G3', 'B3', 'D4', 'F#4'], 2) },
    arp_dadd9: { id: 'arp_dadd9', bars: 2, notes: buildNebulaArp(['D4', 'F#4', 'A4', 'E5'], 2) },
    arp_am9: { id: 'arp_am9', bars: 2, notes: buildNebulaArp(['A3', 'C4', 'E4', 'B4'], 2) },
    arp_bm7: { id: 'arp_bm7', bars: 2, notes: buildNebulaArp(['B3', 'D4', 'F#4', 'A4'], 2) },

    // ==================== HOLO PAD (CHORDS) ====================
    pad_nebula_8m: {
      id: 'pad_nebula_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['E3', 'B3', 'F#4', 'G4'], duration: '2m', velocity: 0.84 },
        { beat: 8, note: ['C3', 'G3', 'B3', 'E4'], duration: '2m', velocity: 0.82 },
        { beat: 16, note: ['G2', 'D3', 'A3', 'B3'], duration: '2m', velocity: 0.84 },
        { beat: 24, note: ['D3', 'A3', 'E4', 'F#4'], duration: '2m', velocity: 0.82 },
      ],
    },
    pad_bridge_8m: {
      id: 'pad_bridge_8m',
      bars: 8,
      notes: [
        { beat: 0, note: ['A2', 'E3', 'B3', 'C4'], duration: '2m', velocity: 0.86 },
        { beat: 8, note: ['D3', 'A3', 'C4', 'E4'], duration: '2m', velocity: 0.84 },
        { beat: 16, note: ['E3', 'B3', 'F#4', 'G4'], duration: '2m', velocity: 0.88 },
        { beat: 24, note: ['B2', 'F#3', 'A3', 'D4'], duration: '2m', velocity: 0.86 },
      ],
    },
    pad_outro_4m: {
      id: 'pad_outro_4m',
      bars: 4,
      notes: [
        { beat: 0, note: ['E3', 'B3', 'F#4', 'G4'], duration: '4m', velocity: 0.72 },
      ],
    },

    // ==================== NEON LEAD (MELODY) ====================
    lead_drift_a: {
      id: 'lead_drift_a',
      bars: 8,
      notes: [
        // Em9
        { beat: 0, note: 'B4', duration: '2n', velocity: 0.84 },
        { beat: 2, note: 'E5', duration: '4n.', velocity: 0.88 },
        { beat: 3.5, note: 'F#5', duration: '8n', velocity: 0.86 },
        { beat: 4, note: 'G5', duration: '2n.', velocity: 0.92 },
        { beat: 7, note: 'F#5', duration: '4n', velocity: 0.82 },
        // CMaj7
        { beat: 8, note: 'E5', duration: '2n', velocity: 0.88 },
        { beat: 10, note: 'B4', duration: '2n', velocity: 0.8 },
        { beat: 12, note: 'G5', duration: '2n.', velocity: 0.9 },
        { beat: 15, note: 'E5', duration: '4n', velocity: 0.82 },
        // GMaj7
        { beat: 16, note: 'D5', duration: '2n', velocity: 0.86 },
        { beat: 18, note: 'G5', duration: '4n.', velocity: 0.92 },
        { beat: 19.5, note: 'A5', duration: '8n', velocity: 0.9 },
        { beat: 20, note: 'B5', duration: '2n.', velocity: 0.96 },
        { beat: 23, note: 'A5', duration: '4n', velocity: 0.86 },
        // Dadd9
        { beat: 24, note: 'F#5', duration: '2n.', velocity: 0.9 },
        { beat: 27, note: 'E5', duration: '4n', velocity: 0.84 },
        { beat: 28, note: 'D5', duration: '1n', velocity: 0.86 },
      ],
    },
    lead_drift_b: {
      id: 'lead_drift_b',
      bars: 8,
      notes: [
        // Em9 soaring answer
        { beat: 0, note: 'G5', duration: '4n.', velocity: 0.9 },
        { beat: 1.5, note: 'A5', duration: '8n', velocity: 0.88 },
        { beat: 2, note: 'B5', duration: '2n', velocity: 0.96 },
        { beat: 4, note: 'E6', duration: '2n.', velocity: 1.0 },
        { beat: 7, note: 'D6', duration: '4n', velocity: 0.9 },
        // CMaj7
        { beat: 8, note: 'B5', duration: '2n', velocity: 0.92 },
        { beat: 10, note: 'G5', duration: '2n', velocity: 0.86 },
        { beat: 12, note: 'E5', duration: '2n.', velocity: 0.88 },
        { beat: 15, note: 'G5', duration: '4n', velocity: 0.86 },
        // GMaj7
        { beat: 16, note: 'A5', duration: '4n.', velocity: 0.92 },
        { beat: 17.5, note: 'B5', duration: '8n', velocity: 0.92 },
        { beat: 18, note: 'D6', duration: '2n', velocity: 0.96 },
        { beat: 20, note: 'B5', duration: '2n', velocity: 0.9 },
        { beat: 22, note: 'A5', duration: '2n', velocity: 0.88 },
        // Dadd9
        { beat: 24, note: 'F#5', duration: '2n', velocity: 0.9 },
        { beat: 26, note: 'A5', duration: '2n', velocity: 0.92 },
        { beat: 28, note: 'E5', duration: '1n', velocity: 0.88 },
      ],
    },
    lead_climax_8m: {
      id: 'lead_climax_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'E6', duration: '2n', velocity: 0.98 },
        { beat: 2, note: 'D6', duration: '4n', velocity: 0.92 },
        { beat: 3, note: 'B5', duration: '4n', velocity: 0.9 },
        { beat: 4, note: 'G5', duration: '2n', velocity: 0.88 },
        { beat: 6, note: 'B5', duration: '2n', velocity: 0.94 },

        { beat: 8, note: 'C6', duration: '4n.', velocity: 0.96 },
        { beat: 9.5, note: 'D6', duration: '8n', velocity: 0.94 },
        { beat: 10, note: 'E6', duration: '2n', velocity: 1.0 },
        { beat: 12, note: 'B5', duration: '2n.', velocity: 0.94 },
        { beat: 15, note: 'G5', duration: '4n', velocity: 0.88 },

        { beat: 16, note: 'A5', duration: '4n.', velocity: 0.92 },
        { beat: 17.5, note: 'B5', duration: '8n', velocity: 0.92 },
        { beat: 18, note: 'D6', duration: '2n', velocity: 0.98 },
        { beat: 20, note: 'G5', duration: '2n', velocity: 0.9 },
        { beat: 22, note: 'B5', duration: '2n', velocity: 0.92 },

        { beat: 24, note: 'A5', duration: '2n', velocity: 0.94 },
        { beat: 26, note: 'F#5', duration: '2n', velocity: 0.88 },
        { beat: 28, note: 'E5', duration: '1n', velocity: 0.9 },
      ],
    },
    lead_outro_4m: {
      id: 'lead_outro_4m',
      bars: 4,
      notes: [
        { beat: 0, note: 'B5', duration: '2n', velocity: 0.78 },
        { beat: 2, note: 'G5', duration: '2n', velocity: 0.72 },
        { beat: 4, note: 'F#5', duration: '2n', velocity: 0.68 },
        { beat: 6, note: 'E5', duration: '2n.', velocity: 0.66 },
      ],
    },

    // ==================== GLASS BELL ====================
    bell_starlight_8m: {
      id: 'bell_starlight_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'B5', duration: '2n', velocity: 0.68, pan: -0.5 },
        { beat: 3, note: 'F#6', duration: '2n', velocity: 0.62, pan: 0.5 },
        { beat: 6, note: 'E6', duration: '2n', velocity: 0.65, pan: -0.25 },
        { beat: 8, note: 'G5', duration: '2n', velocity: 0.64, pan: 0.4 },
        { beat: 12, note: 'B5', duration: '2n', velocity: 0.68, pan: -0.35 },
        { beat: 16, note: 'D6', duration: '2n', velocity: 0.7, pan: 0.45 },
        { beat: 20, note: 'B5', duration: '2n', velocity: 0.66, pan: -0.4 },
        { beat: 24, note: 'A5', duration: '2n', velocity: 0.68, pan: 0.35 },
        { beat: 28, note: 'F#5', duration: '2n', velocity: 0.66, pan: -0.3 },
        { beat: 30, note: 'B5', duration: '2n', velocity: 0.72, pan: 0.2 },
      ],
    },
    bell_void_8m: {
      id: 'bell_void_8m',
      bars: 8,
      notes: [
        { beat: 0, note: 'E6', duration: '4n.', velocity: 0.74, pan: -0.55 },
        { beat: 2, note: 'B5', duration: '2n', velocity: 0.68, pan: 0.45 },
        { beat: 5, note: 'C6', duration: '2n', velocity: 0.66, pan: -0.3 },
        { beat: 8, note: 'F#6', duration: '4n.', velocity: 0.76, pan: 0.5 },
        { beat: 10.5, note: 'E6', duration: '2n', velocity: 0.7, pan: -0.4 },
        { beat: 14, note: 'D6', duration: '2n', velocity: 0.68, pan: 0.3 },
        { beat: 16, note: 'G6', duration: '2n', velocity: 0.74, pan: -0.5 },
        { beat: 19, note: 'F#6', duration: '2n', velocity: 0.7, pan: 0.45 },
        { beat: 22, note: 'E6', duration: '2n', velocity: 0.68, pan: 0 },
        { beat: 24, note: 'D6', duration: '2n', velocity: 0.72, pan: -0.35 },
        { beat: 28, note: 'B5', duration: '1n', velocity: 0.76, pan: 0.35 },
      ],
    },

    // ==================== CYBER RISER ====================
    riser_2m: {
      id: 'riser_2m',
      bars: 2,
      notes: [{ beat: 0, note: 'E3', duration: '2m', velocity: 0.78 }],
    },
  },
  tracks: [
    {
      id: 'track_kick',
      name: 'Cyber Kick',
      voice: 'cyberKick',
      pan: 0,
      arrangements: [
        { bar: 9, pattern: 'kick_heartbeat', repeat: 6 },
        { bar: 21, pattern: 'kick_orbital', repeat: 8 },
        { bar: 45, pattern: 'kick_orbital', repeat: 4 },
        { bar: 53, pattern: 'kick_heartbeat', repeat: 1, velocityScale: 0.65 },
      ],
    },
    {
      id: 'track_snare',
      name: 'Gated Snare',
      voice: 'gatedSnare',
      pan: 0,
      arrangements: [
        { bar: 21, pattern: 'snare_spacious', repeat: 8 },
        { bar: 45, pattern: 'snare_climax', repeat: 4 },
      ],
    },
    {
      id: 'track_hat',
      name: 'Neon Hi-Hat',
      voice: 'neonHat',
      pan: 0.08,
      arrangements: [
        { bar: 9, pattern: 'hat_soft', repeat: 12 },
        { bar: 21, pattern: 'hat_shimmer', repeat: 16 },
        { bar: 45, pattern: 'hat_shimmer', repeat: 8 },
      ],
    },
    {
      id: 'track_bass',
      name: 'Pulse Bass',
      voice: 'pulseBass',
      pan: 0,
      arrangements: [
        // Solar Wind (Bars 9-20)
        { bar: 9, pattern: 'bass_em_2m', velocityScale: 0.88 },
        { bar: 11, pattern: 'bass_c_2m', velocityScale: 0.88 },
        { bar: 13, pattern: 'bass_g_2m', velocityScale: 0.9 },
        { bar: 15, pattern: 'bass_d_2m', velocityScale: 0.9 },
        { bar: 17, pattern: 'bass_em_2m', velocityScale: 0.92 },
        { bar: 19, pattern: 'bass_d_2m', velocityScale: 0.94 },
        // Nebula Core (Bars 21-36)
        { bar: 21, pattern: 'bass_em_2m' },
        { bar: 23, pattern: 'bass_c_2m' },
        { bar: 25, pattern: 'bass_g_2m' },
        { bar: 27, pattern: 'bass_d_2m' },
        { bar: 29, pattern: 'bass_em_2m' },
        { bar: 31, pattern: 'bass_c_2m' },
        { bar: 33, pattern: 'bass_g_2m' },
        { bar: 35, pattern: 'bass_d_2m' },
        // Event Horizon (Bars 45-52)
        { bar: 45, pattern: 'bass_em_2m', velocityScale: 1.04 },
        { bar: 47, pattern: 'bass_c_2m', velocityScale: 1.04 },
        { bar: 49, pattern: 'bass_g_2m', velocityScale: 1.04 },
        { bar: 51, pattern: 'bass_d_2m', velocityScale: 1.04 },
        // Drift Out (Bars 53-54)
        { bar: 53, pattern: 'bass_em_2m', velocityScale: 0.62 },
      ],
    },
    {
      id: 'track_arp',
      name: 'Cyber Arp',
      voice: 'cyberArp',
      pan: 0,
      arrangements: [
        // Late Intro (Bars 5-8)
        { bar: 5, pattern: 'arp_gmaj7', velocityScale: 0.56 },
        { bar: 7, pattern: 'arp_dadd9', velocityScale: 0.68 },
        // Solar Wind (Bars 9-20)
        { bar: 9, pattern: 'arp_em9', velocityScale: 0.82 },
        { bar: 11, pattern: 'arp_cmaj7', velocityScale: 0.82 },
        { bar: 13, pattern: 'arp_gmaj7', velocityScale: 0.84 },
        { bar: 15, pattern: 'arp_dadd9', velocityScale: 0.84 },
        { bar: 17, pattern: 'arp_em9', velocityScale: 0.86 },
        { bar: 19, pattern: 'arp_dadd9', velocityScale: 0.88 },
        // Nebula Core (Bars 21-36)
        { bar: 21, pattern: 'arp_em9', velocityScale: 0.88 },
        { bar: 23, pattern: 'arp_cmaj7', velocityScale: 0.88 },
        { bar: 25, pattern: 'arp_gmaj7', velocityScale: 0.88 },
        { bar: 27, pattern: 'arp_dadd9', velocityScale: 0.88 },
        { bar: 29, pattern: 'arp_em9', velocityScale: 0.9 },
        { bar: 31, pattern: 'arp_cmaj7', velocityScale: 0.9 },
        { bar: 33, pattern: 'arp_gmaj7', velocityScale: 0.9 },
        { bar: 35, pattern: 'arp_dadd9', velocityScale: 0.92 },
        // Zero-G Void (Bars 37-44)
        { bar: 37, pattern: 'arp_am9', velocityScale: 0.72 },
        { bar: 39, pattern: 'arp_dadd9', velocityScale: 0.72 },
        { bar: 41, pattern: 'arp_em9', velocityScale: 0.76 },
        { bar: 43, pattern: 'arp_bm7', velocityScale: 0.82 },
        // Event Horizon (Bars 45-54)
        { bar: 45, pattern: 'arp_em9', velocityScale: 0.95 },
        { bar: 47, pattern: 'arp_cmaj7', velocityScale: 0.95 },
        { bar: 49, pattern: 'arp_gmaj7', velocityScale: 0.95 },
        { bar: 51, pattern: 'arp_dadd9', velocityScale: 0.95 },
        { bar: 53, pattern: 'arp_em9', velocityScale: 0.54 },
      ],
    },
    {
      id: 'track_pad',
      name: 'Holo Pad',
      voice: 'holoPad',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'pad_nebula_8m', velocityScale: 0.94 },
        { bar: 9, pattern: 'pad_nebula_8m', velocityScale: 0.78 },
        { bar: 21, pattern: 'pad_nebula_8m', velocityScale: 0.8 },
        { bar: 29, pattern: 'pad_nebula_8m', velocityScale: 0.86 },
        { bar: 37, pattern: 'pad_bridge_8m', velocityScale: 0.96 },
        { bar: 45, pattern: 'pad_nebula_8m', velocityScale: 0.92 },
        { bar: 53, pattern: 'pad_outro_4m', velocityScale: 0.82 },
      ],
    },
    {
      id: 'track_lead',
      name: 'Neon Lead',
      voice: 'neonLead',
      pan: 0,
      arrangements: [
        { bar: 21, pattern: 'lead_drift_a', velocityScale: 0.9 },
        { bar: 29, pattern: 'lead_drift_b', velocityScale: 0.94 },
        { bar: 45, pattern: 'lead_climax_8m', velocityScale: 0.98 },
        { bar: 53, pattern: 'lead_outro_4m', velocityScale: 0.76 },
      ],
    },
    {
      id: 'track_bell',
      name: 'Glass Bell',
      voice: 'glassBell',
      pan: 0,
      arrangements: [
        { bar: 1, pattern: 'bell_starlight_8m', velocityScale: 0.92 },
        { bar: 13, pattern: 'bell_starlight_8m', velocityScale: 0.78 },
        { bar: 37, pattern: 'bell_void_8m', velocityScale: 0.96 },
        { bar: 49, pattern: 'bell_starlight_8m', velocityScale: 0.86 },
      ],
    },
    {
      id: 'track_riser',
      name: 'Cyber Riser',
      voice: 'cyberRiser',
      pan: 0,
      arrangements: [
        { bar: 19, pattern: 'riser_2m', velocityScale: 0.68 },
        { bar: 43, pattern: 'riser_2m', velocityScale: 0.92 },
      ],
    },
  ],
};
