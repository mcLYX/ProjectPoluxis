import type { ChartData } from '../types/game';
import { DEMO_CHARTS as SHARED_DEMO_CHARTS } from '../shared/demoCharts';
import { NEON_CYBERSPACE_CHART } from './charts/neonCyberspace.chart';
import { NEBULA_DRIFT_CHART } from './charts/nebulaDrift.chart';
import { CINDER_TO_CRYSTAL_CHART } from './charts/cinderToCrystal.chart';

function withSynthScore(chart: ChartData, synthScoreId: string): ChartData {
  return {
    ...chart,
    metadata: {
      ...chart.metadata,
      synthScoreId,
    },
  };
}

/**
 * Built-in demo charts for the full app.
 *
 * Replaces the first three demo tracks with the NeonSynth procedural tracks
 * while preserving Event Showcase from src/shared/demoCharts.ts.
 * Note: the Lite build bundles these same chart modules (plus the matching
 * scores) through scripts/lite-neonsynth-entry.ts.
 */
export const DEMO_CHARTS: Record<string, ChartData> = {
  'neon-cyberspace': withSynthScore(NEON_CYBERSPACE_CHART, 'neon-cyberspace'),
  'nebula-drift': withSynthScore(NEBULA_DRIFT_CHART, 'nebula-drift'),
  'cinder-to-crystal': withSynthScore(CINDER_TO_CRYSTAL_CHART, 'cinder-to-crystal'),
  'event-showcase': SHARED_DEMO_CHARTS['event-showcase'] as unknown as ChartData,
};
