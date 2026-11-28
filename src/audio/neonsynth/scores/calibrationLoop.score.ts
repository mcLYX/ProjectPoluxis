import type { ScoreFile, ScoreNote } from '../reader/types';
import { getFallbackScore } from './fallbackLoop.score';

/**
 * Calibration variant of the 4-bar fallback. Same music bed, plus a clear
 * backbeat accent on beats 2 and 4 (0-indexed 1 and 3) of every bar. The
 * visual-settings chart places one tap on each accent (2s apart at 60 BPM).
 */
function buildTicks(): ScoreNote[] {
  return [
    { beat: 1, note: 'SN', duration: '4n', velocity: 1.0, pan: 0 },
    { beat: 3, note: 'SN', duration: '4n', velocity: 0.9, pan: 0 },
  ];
}

export function getCalibrationScore(bpm = 60): ScoreFile {
  const base = getFallbackScore(bpm);
  return {
    ...base,
    meta: {
      ...base.meta,
      title: 'Poluxis Calibration Loop',
      subtitle: '4 小节反拍校准循环',
      theme: 'calibration-trance',
    },
    patterns: {
      ...base.patterns,
      calibrationTick: {
        id: 'calibrationTick',
        bars: 1,
        notes: buildTicks(),
      },
    },
    tracks: [
      ...base.tracks,
      {
        id: 'calibration-tick',
        name: 'Calibration Tick',
        voice: 'gatedSnare',
        arrangements: [{ bar: 1, pattern: 'calibrationTick', repeat: 4 }],
      },
    ],
  };
}
