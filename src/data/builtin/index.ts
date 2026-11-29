import neonChart from './neon-cyberspace/chart.lc1?raw';
import neonScore from './neon-cyberspace/score.lms1?raw';
import nebulaChart from './nebula-drift/chart.lc1?raw';
import nebulaScore from './nebula-drift/score.lms1?raw';
import cinderChart from './cinder-to-crystal/chart.lc1?raw';
import cinderScore from './cinder-to-crystal/score.lms1?raw';

export const BUILTIN_TRACK_IDS = [
  'neon-cyberspace',
  'nebula-drift',
  'cinder-to-crystal',
] as const;

export type BuiltinTrackId = typeof BUILTIN_TRACK_IDS[number];

export const BUILTIN_LC1_TEXTS: Record<BuiltinTrackId, string> = {
  'neon-cyberspace': neonChart,
  'nebula-drift': nebulaChart,
  'cinder-to-crystal': cinderChart,
};

export const BUILTIN_LMS1_TEXTS: Record<BuiltinTrackId, string> = {
  'neon-cyberspace': neonScore,
  'nebula-drift': nebulaScore,
  'cinder-to-crystal': cinderScore,
};

export function builtinLc1Text(id: BuiltinTrackId): string {
  return BUILTIN_LC1_TEXTS[id];
}

export function builtinLms1Text(id: BuiltinTrackId): string {
  return BUILTIN_LMS1_TEXTS[id];
}
