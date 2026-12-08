import { BUILTIN_LMS1_TEXTS, BUILTIN_TRACK_IDS } from '../../data/builtin';
import { SYSTEM_SCORE_TEXTS } from '../../data/system-scores';
import { decodeLms1 } from '../../formats/lms1';
import type { ScoreFile } from './reader/types';

const allScores = decodeLms1([
  ...BUILTIN_TRACK_IDS.map((id) => BUILTIN_LMS1_TEXTS[id]),
  SYSTEM_SCORE_TEXTS.fallback,
  SYSTEM_SCORE_TEXTS.calibration,
  SYSTEM_SCORE_TEXTS.tutorial,
].join('\n'));

export interface ScoreCatalogEntry {
  id: string;
  filePath: string;
  score: ScoreFile;
}

export const SCORE_CATALOG: ScoreCatalogEntry[] = BUILTIN_TRACK_IDS.map((id) => ({
  id,
  filePath: `src/data/builtin/${id}/score.lms1`,
  score: allScores[id] as ScoreFile,
}));

export const TUTORIAL_SCORE_ENTRY: ScoreCatalogEntry = {
  id: 'tutorial-trance',
  filePath: 'src/data/system-scores/tutorial.lms1',
  score: allScores['tutorial-trance'] as ScoreFile,
};

export const BUILTIN_SCORE_ENTRIES: ScoreCatalogEntry[] = [
  ...SCORE_CATALOG,
  TUTORIAL_SCORE_ENTRY,
];

const importedScores: Record<string, ScoreFile> = {};

export function registerImportedScore(id: string, score: ScoreFile): void {
  importedScores[id] = score;
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function resolveScore(idOrTitle: string): ScoreFile | undefined {
  const needle = normalizeKey(idOrTitle);
  if (!needle) return undefined;
  for (const id of Object.keys(importedScores)) {
    const score = importedScores[id];
    if (normalizeKey(id) === needle || normalizeKey(score.meta.title) === needle
      || normalizeKey(score.meta.theme) === needle) return score;
  }
  const entry = BUILTIN_SCORE_ENTRIES.find((item) =>
    normalizeKey(item.id) === needle
    || normalizeKey(item.score.meta.title) === needle
    || normalizeKey(item.score.meta.theme) === needle);
  if (entry) return entry.score;
  // 内置谱面目录里的教程曲 id 是 'tutorial'（embedded://tutorial），
  // 而系统乐句 id 是 'tutorial-trance'；卡片预览必须识别这个别名，否则会回退。
  if (needle === 'tutorial' || needle === 'tutorialtrance' || needle === 'poluxistutorialtrance') {
    return allScores['tutorial-trance'] as ScoreFile | undefined;
  }
  return undefined;
}

export function getScoreByIdOrTitle(idOrTitle: string): ScoreFile | undefined {
  return resolveScore(idOrTitle);
}

export function getScoreCatalogEntry(idOrTitle: string): ScoreCatalogEntry | undefined {
  const needle = normalizeKey(idOrTitle);
  if (!needle) return undefined;
  const entry = BUILTIN_SCORE_ENTRIES.find((item) =>
    normalizeKey(item.id) === needle
    || normalizeKey(item.score.meta.title) === needle
    || normalizeKey(item.score.meta.theme) === needle);
  if (entry) return entry;
  if (needle === 'tutorial' || needle === 'tutorialtrance' || needle === 'poluxistutorialtrance') {
    return TUTORIAL_SCORE_ENTRY;
  }
  return undefined;
}

function safeBpm(bpm: number, fallback = 120): number {
  return Math.max(20, Math.min(400, Number.isFinite(bpm) ? bpm : fallback));
}

function withBpm(template: any, bpm: number, fallback = 120): ScoreFile {
  return { ...template, meta: { ...template.meta, bpm: safeBpm(bpm, fallback) } } as ScoreFile;
}

const fallbackCache: Record<string, ScoreFile> = {};
const calibrationCache: Record<string, ScoreFile> = {};
const tutorialCache: Record<string, ScoreFile> = {};

export function getFallbackScore(bpm = 120): ScoreFile {
  const key = String(Math.round(safeBpm(bpm) * 10) / 10);
  if (!fallbackCache[key]) fallbackCache[key] = withBpm(allScores['fallback-trance'], Number(key));
  return fallbackCache[key];
}

export function getCalibrationScore(bpm = 60): ScoreFile {
  const key = String(Math.round(safeBpm(bpm, 60) * 10) / 10);
  if (!calibrationCache[key]) calibrationCache[key] = withBpm(allScores['calibration-trance'], Number(key), 60);
  return calibrationCache[key];
}

export function getTutorialTranceScore(bpm = 96): ScoreFile {
  const key = String(Math.round(safeBpm(bpm) * 10) / 10);
  if (!tutorialCache[key]) tutorialCache[key] = withBpm(allScores['tutorial-trance'], Number(key));
  return tutorialCache[key];
}

export const neonCyberspaceScore = SCORE_CATALOG[0].score;
export const nebulaDriftScore = SCORE_CATALOG[1].score;
export const cinderToCrystalScore = SCORE_CATALOG[2].score;
