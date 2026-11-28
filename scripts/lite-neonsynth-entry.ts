import { ScoreReader } from '../src/audio/neonsynth/reader/ScoreReader';
import type { ScoreFile } from '../src/audio/neonsynth/reader/types';
import { CHIPTUNE_VOICE_TRIGGERS } from '../src/audio/neonsynth/soundbank/chiptuneVoices';
import { getFallbackScore } from '../src/audio/neonsynth/scores/fallbackLoop.score';
import { cinderToCrystalScore } from '../src/audio/neonsynth/scores/cinderToCrystal.score';
import { nebulaDriftScore } from '../src/audio/neonsynth/scores/nebulaDrift.score';
import { neonCyberspaceScore } from '../src/audio/neonsynth/scores/neonCyberspace.score';

/** Lite-only entry: score scheduler + 8-bit voices, without the full Soundbank. */
export { CHIPTUNE_VOICE_TRIGGERS, ScoreReader, getFallbackScore };

export const LITE_SCORES: Record<string, ScoreFile> = {
  'neon-cyberspace': neonCyberspaceScore,
  'nebula-drift': nebulaDriftScore,
  'cinder-to-crystal': cinderToCrystalScore,
};
