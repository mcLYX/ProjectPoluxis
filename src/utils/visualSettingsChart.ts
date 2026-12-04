import type { ChartData, NoteData } from '../types/game';

/**
 * Generates an endless-length calibration chart for Visual Settings mode.
 *
 * Audio side is intentionally 60 BPM (1 beat = 1s). Notes sit on the backbeat
 * (beats 2 and 4) every 2 beats, i.e. 2s apart. That is the minimum gap needed
 * for the ±1s audio-offset range: an error of one beat cannot be confused with
 * the next note.
 */
export function createVisualSettingsChart(cycles = 300, mode: 'mixed' | 'tapOnly' = 'mixed'): ChartData {
  const notes: NoteData[] = [];

  if (mode === 'tapOnly') {
    for (let c = 0; c < cycles; c++) {
      const b = c * 24;
      const xA = c % 2 === 0 ? 0.25 : 1.15;
      const xB = c % 2 === 0 ? 1.15 : 0.25;
      // 12 notes per 24-beat cycle: backbeat (beats 2/4) every 2 beats,
      // first note at beat 2 (1s at 60 BPM), including a 2s gap across
      // the cycle boundary.
      for (let k = 0; k < 12; k++) {
        notes.push({
          id: `vs-${c}-tap${k + 1}`,
          type: 'tap',
          beat: b + 1 + k * 2,
          x: k % 2 === 0 ? xA : xB,
          y: k % 4 < 2 ? 0.2 : -0.25,
        });
      }
    }
  } else {
    // Mixed preview has the same 2-beat cadence, but uses tap/touch/slide so
    // the visual settings can still preview every note type. The slide is
    // shortened to 2 beats to preserve the cadence.
    for (let c = 0; c < cycles; c++) {
      const b = c * 12;
      const xA = c % 2 === 0 ? 0.25 : 1.15;
      const xB = c % 2 === 0 ? 1.15 : 0.25;
      const xTA = c % 2 === 0 ? 0.35 : 1.05;
      const xTB = c % 2 === 0 ? 1.05 : 0.35;
      notes.push(
        { id: `vs-${c}-tap1`, type: 'tap', beat: b + 1, x: xA, y: 0.2 },
        { id: `vs-${c}-tap2`, type: 'tap', beat: b + 3, x: xB, y: -0.2 },
        { id: `vs-${c}-touch1`, type: 'touch', beat: b + 5, x: xTA, y: -0.35 },
        { id: `vs-${c}-touch2`, type: 'touch', beat: b + 7, x: xTB, y: 0.35 },
        {
          id: `vs-${c}-slide`,
          type: 'slide',
          beat: b + 9,
          x: xA,
          y: -0.25,
          easing: 'sine-io',
          nodes: [
            {
              beat: b + 11,
              x: xB,
              y: 0.25,
              easing: 'sine-io',
            },
          ],
        },
      );
    }
  }

  return {
    metadata: {
      title: 'Visual Settings',
      artist: 'Poluxis',
      bpm: 60,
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
        dynamicBackground: true,
        particles: true,
        projection: true,
        gridLines: true,
      },
    },
    notes,
    events: [],
  };
}
