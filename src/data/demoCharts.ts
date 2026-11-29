import { BUILTIN_LC1_TEXTS, BUILTIN_TRACK_IDS } from './builtin';
import { decodeLc1 } from '../formats/lc1';
import type { ChartData } from '../types/game';
import { DEMO_CHARTS as SHARED_DEMO_CHARTS } from '../shared/demoCharts';

const decoded: Record<string, ChartData> = {};
for (const id of BUILTIN_TRACK_IDS) {
  const charts = decodeLc1(BUILTIN_LC1_TEXTS[id]);
  decoded[id] = charts[id] as ChartData;
}

/** Built-in demo charts decoded from one LC1 file per track. */
export const DEMO_CHARTS: Record<string, ChartData> = {
  'neon-cyberspace': decoded['neon-cyberspace'],
  'nebula-drift': decoded['nebula-drift'],
  'cinder-to-crystal': decoded['cinder-to-crystal'],
  'event-showcase': SHARED_DEMO_CHARTS['event-showcase'] as unknown as ChartData,
};
