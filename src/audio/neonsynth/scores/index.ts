import { ScoreFile } from '../reader/types';
import { cinderToCrystalScore } from './cinderToCrystal.score';
import { nebulaDriftScore } from './nebulaDrift.score';
import { neonCyberspaceScore } from './neonCyberspace.score';

export interface ScoreCatalogEntry {
  id: string;
  filePath: string;
  score: ScoreFile;
}

export const SCORE_CATALOG: ScoreCatalogEntry[] = [
  {
    id: 'neon-cyberspace',
    filePath: 'src/audio/neonsynth/scores/neonCyberspace.score.ts',
    score: neonCyberspaceScore,
  },
  {
    id: 'nebula-drift',
    filePath: 'src/audio/neonsynth/scores/nebulaDrift.score.ts',
    score: nebulaDriftScore,
  },
  {
    id: 'cinder-to-crystal',
    filePath: 'src/audio/neonsynth/scores/cinderToCrystal.score.ts',
    score: cinderToCrystalScore,
  },
];

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Resolves a ScoreFile by catalog id (e.g. "neon-cyberspace"), score meta.title
 * (e.g. "Neon Cyberspace"), or meta.theme, case-insensitively.
 */
export function getScoreByIdOrTitle(idOrTitle: string): ScoreFile | undefined {
  const needle = normalizeKey(idOrTitle);
  if (!needle) return undefined;
  const entry = SCORE_CATALOG.find(
    (item) =>
      normalizeKey(item.id) === needle ||
      normalizeKey(item.score.meta.title) === needle ||
      normalizeKey(item.score.meta.theme) === needle
  );
  return entry?.score;
}

export function getScoreCatalogEntry(idOrTitle: string): ScoreCatalogEntry | undefined {
  const needle = normalizeKey(idOrTitle);
  if (!needle) return undefined;
  return SCORE_CATALOG.find(
    (item) =>
      normalizeKey(item.id) === needle ||
      normalizeKey(item.score.meta.title) === needle ||
      normalizeKey(item.score.meta.theme) === needle
  );
}

export { getFallbackScore } from './fallbackLoop.score';
export { getCalibrationScore } from './calibrationLoop.score';
export { getTutorialTranceScore } from './tutorialTrance.score';
export { cinderToCrystalScore, nebulaDriftScore, neonCyberspaceScore };
