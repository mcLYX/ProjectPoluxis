import { decodeLc1 } from '../formats/lc1';
import { decodeLms1 } from '../formats/lms1';
import type { ChartData } from '../types/game';
import type { ScoreFile } from '../audio/neonsynth/reader/types';
import { registerImportedScore } from '../audio/neonsynth/scoreCatalog';

export function isLc1File(file: File): boolean {
  return /\.lc1$/i.test(file.name);
}

export function isLms1File(file: File): boolean {
  return /\.lms1$/i.test(file.name);
}

/** Decode an LC1 text into a single chart. Throws on empty/invalid text. */
export function decodeLc1Chart(text: string): ChartData {
  const charts = decodeLc1(text);
  const first = Object.keys(charts)[0];
  if (!first) throw new Error('LC1 中没有谱面');
  return charts[first] as ChartData;
}

/** Decode an LMS1 text, register it as a session score, and return its id. */
export function importLms1Score(text: string): { id: string; score: ScoreFile } {
  const scores = decodeLms1(text);
  const id = Object.keys(scores)[0];
  if (!id) throw new Error('LMS1 中没有乐谱');
  const score = scores[id] as ScoreFile;
  registerImportedScore(id, score);
  return { id, score };
}
