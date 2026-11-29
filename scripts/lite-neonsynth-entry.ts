import { ScoreReader } from '../src/audio/neonsynth/reader/ScoreReader';
import type { ScoreFile } from '../src/audio/neonsynth/reader/types';
import { CHIPTUNE_VOICE_TRIGGERS } from '../src/audio/neonsynth/soundbank/chiptuneVoices';

declare var decodeLms1: (text: string) => Record<string, ScoreFile>;
declare var window: any;

/* Lite fallback comes from the same checked-in LMS1 source. */
var LITE_FALLBACK_TEMPLATE: ScoreFile =
  typeof window !== 'undefined' && window.__LITE_FALLBACK_TEXT__
    ? decodeLms1(window.__LITE_FALLBACK_TEXT__)['fallback-trance'] as ScoreFile
    : ({} as ScoreFile);
var liteFallbackCache: Record<string, ScoreFile> = {};
export function getFallbackScore(bpm = 120): ScoreFile {
  var safe = Math.max(20, Math.min(400, isFinite(bpm) ? bpm : 120));
  var key = String(Math.round(safe * 10) / 10);
  if (!liteFallbackCache[key]) {
    liteFallbackCache[key] = {
      ...LITE_FALLBACK_TEMPLATE,
      meta: { ...LITE_FALLBACK_TEMPLATE.meta, bpm: key },
    } as ScoreFile;
  }
  return liteFallbackCache[key];
}

/** Lite-only entry: score scheduler + 8-bit voices, without the full Soundbank. */
export { CHIPTUNE_VOICE_TRIGGERS, ScoreReader };

/* The three full scores arrive as LMS1 text in the Lite bundle and are decoded
 * by the shared ES3 interpreter; no ScoreFile JSON is embedded here. */
export const LITE_SCORES: Record<string, ScoreFile> =
  typeof window !== 'undefined' && (window as any).__LITE_SCORE_TEXT__
    ? decodeLms1((window as any).__LITE_SCORE_TEXT__)
    : {};
