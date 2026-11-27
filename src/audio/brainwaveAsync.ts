import type { ChartMetadata } from '../types/game';
import { audioBufferToMonoPcm } from './bpmDetector';
import {
  generateBrainwaveChart,
  type BrainwaveOptions,
  type BrainwaveResult,
} from './brainwaveGenerator';
import type { BrainwaveWorkerRequest, BrainwaveWorkerResponse } from './brainwave.worker';

let workerSeq = 0;

/**
 * 异步非阻塞执行脑电波写谱（优先使用 Web Worker，不阻塞主线程与音频播放）。
 */
export function generateBrainwaveChartAsync(
  buffer: AudioBuffer,
  metadata: ChartMetadata,
  options: BrainwaveOptions,
  onProgress?: (percent: number) => void,
): Promise<BrainwaveResult> {
  const mono = audioBufferToMonoPcm(buffer);
  const sampleRate = buffer.sampleRate;

  if (typeof Worker === 'undefined') {
    return Promise.resolve(generateBrainwaveChart(mono, sampleRate, metadata, options, onProgress));
  }

  const transferable =
    mono.buffer.byteLength === mono.byteLength ? mono.slice() : new Float32Array(mono);

  return new Promise<BrainwaveResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./brainwave.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(generateBrainwaveChart(transferable, sampleRate, metadata, options, onProgress));
      return;
    }

    const id = ++workerSeq;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (e: MessageEvent<BrainwaveWorkerResponse>) => {
      if (e.data.id !== id) return;
      if (typeof e.data.progress === 'number' && !e.data.result && !e.data.error) {
        onProgress?.(e.data.progress);
        return;
      }
      cleanup();
      if (e.data.error || !e.data.result) {
        reject(new Error(e.data.error || 'Brainwave generation failed'));
      } else {
        resolve(e.data.result);
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'Brainwave worker error'));
    };

    const req: BrainwaveWorkerRequest = {
      id,
      samples: transferable,
      sampleRate,
      metadata,
      options,
    };
    worker.postMessage(req, [transferable.buffer]);
  });
}
