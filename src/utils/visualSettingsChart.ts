import type { ChartData, NoteData } from '../types/game';

/**
 * Generates an endless-length (default 300 cycles ≈ 1 hour at 120 BPM)
 * interactive calibration chart for Visual Settings mode:
 *  - 120 BPM (1 beat = 0.5s, 4 beats = 2.0s)
 *  - Every 4 beats: tap -> tap -> touch -> touch -> 4-beat slide, repeating.
 */
export function createVisualSettingsChart(cycles = 300, mode: 'mixed' | 'tapOnly' = 'mixed'): ChartData {
  const notes: NoteData[] = [];
  for (let c = 0; c < cycles; c++) {
    const b = 4 + c * 24;
    // Place notes on the right half (x ∈ [0.25, 1.15]) so they stay well clear
    // of the expanded left sidebar while still comfortable to hit when collapsed.
    const xA = c % 2 === 0 ? 0.25 : 1.15;
    const xB = c % 2 === 0 ? 1.15 : 0.25;
    const xTA = c % 2 === 0 ? 0.35 : 1.05;
    const xTB = c % 2 === 0 ? 1.05 : 0.35;
    if (mode === 'tapOnly') {
      notes.push(
        { id: `vs-${c}-tap1`, type: 'tap', beat: b, x: xA, y: 0.2 },
        { id: `vs-${c}-tap2`, type: 'tap', beat: b + 4, x: xB, y: -0.2 },
        { id: `vs-${c}-tap3`, type: 'tap', beat: b + 8, x: xTA, y: -0.25 },
        { id: `vs-${c}-tap4`, type: 'tap', beat: b + 12, x: xTB, y: 0.25 },
        { id: `vs-${c}-tap5`, type: 'tap', beat: b + 16, x: xA, y: -0.15 },
        { id: `vs-${c}-tap6`, type: 'tap', beat: b + 20, x: xB, y: 0.15 },
      );
      continue;
    }
    notes.push(
      {
        id: `vs-${c}-tap1`,
        type: 'tap',
        beat: b,
        x: xA,
        y: 0.2,
      },
      {
        id: `vs-${c}-tap2`,
        type: 'tap',
        beat: b + 4,
        x: xB,
        y: -0.2,
      },
      {
        id: `vs-${c}-touch1`,
        type: 'touch',
        beat: b + 8,
        x: xTA,
        y: -0.35,
      },
      {
        id: `vs-${c}-touch2`,
        type: 'touch',
        beat: b + 12,
        x: xTB,
        y: 0.35,
      },
      {
        id: `vs-${c}-slide`,
        type: 'slide',
        beat: b + 16,
        x: xA,
        y: -0.25,
        easing: 'sine-io',
        nodes: [
          {
            beat: b + 20,
            x: xB,
            y: 0.25,
            easing: 'sine-io',
          },
        ],
      },
    );
  }

  return {
    metadata: {
      title: 'Visual Settings',
      artist: 'Poluxis',
      bpm: 120,
      offset: 0,
      difficulty: 'Calibration',
      noteColor: '#00f0ff',
      bgScheme: {
        gradientStart: '#050c1e',
        gradientEnd: '#1b072c',
        accentColor: '#00f0ff',
      },
      effectToggles: {
        bloom: true,
        particles: true,
        projection: true,
        gridLines: true,
      },
    },
    notes,
    events: [],
  };
}
