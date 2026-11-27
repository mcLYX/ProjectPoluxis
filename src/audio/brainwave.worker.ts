import type { ChartMetadata } from '../types/game';
import {
  generateBrainwaveChart,
  type BrainwaveOptions,
  type BrainwaveResult,
} from './brainwaveGenerator';

export interface BrainwaveWorkerRequest {
  id: number;
  samples: Float32Array;
  sampleRate: number;
  metadata: ChartMetadata;
  options: BrainwaveOptions;
}

export interface BrainwaveWorkerResponse {
  id: number;
  result?: BrainwaveResult;
  error?: string;
}

self.onmessage = (e: MessageEvent<BrainwaveWorkerRequest>) => {
  const { id, samples, sampleRate, metadata, options } = e.data;
  try {
    const result = generateBrainwaveChart(samples, sampleRate, metadata, options);
    const resp: BrainwaveWorkerResponse = { id, result };
    self.postMessage(resp);
  } catch (err) {
    const resp: BrainwaveWorkerResponse = {
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
};
