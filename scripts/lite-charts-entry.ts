import type { ChartData } from '../src/types/game';
import { CINDER_TO_CRYSTAL_CHART } from '../src/data/charts/cinderToCrystal.chart';
import { NEBULA_DRIFT_CHART } from '../src/data/charts/nebulaDrift.chart';
import { NEON_CYBERSPACE_CHART } from '../src/data/charts/neonCyberspace.chart';

function withSynthScore(chart: ChartData, synthScoreId: string): ChartData {
  return {
    ...chart,
    metadata: {
      ...chart.metadata,
      synthScoreId,
    },
  };
}

/** Chart data only. Safe to load without Web Audio. */
export const LITE_CHARTS: Record<string, ChartData> = {
  'neon-cyberspace': withSynthScore(NEON_CYBERSPACE_CHART, 'neon-cyberspace'),
  'nebula-drift': withSynthScore(NEBULA_DRIFT_CHART, 'nebula-drift'),
  'cinder-to-crystal': withSynthScore(CINDER_TO_CRYSTAL_CHART, 'cinder-to-crystal'),
};
