import { detectBpmTimelineFromPcm, type BpmTimelineOptions, type BpmTimelineResult } from './bpmDetector';

export interface BpmWorkerRequest {
  id: number;
  samples: Float32Array;
  sampleRate: number;
  options?: BpmTimelineOptions;
}

export interface BpmWorkerResponse {
  id: number;
  result?: BpmTimelineResult;
  error?: string;
}

self.onmessage = (e: MessageEvent<BpmWorkerRequest>) => {
  const { id, samples, sampleRate, options } = e.data;
  try {
    const result = detectBpmTimelineFromPcm(samples, sampleRate, options);
    const resp: BpmWorkerResponse = { id, result };
    self.postMessage(resp);
  } catch (err) {
    const resp: BpmWorkerResponse = {
      id,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
};
