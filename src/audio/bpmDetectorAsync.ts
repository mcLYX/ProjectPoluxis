import {
  audioBufferToMonoPcm,
  detectBpmTimelineFromPcm,
  type BpmTimelineOptions,
  type BpmTimelineResult,
} from './bpmDetector';
import type { BpmWorkerRequest, BpmWorkerResponse } from './bpmDetector.worker';

let workerSeq = 0;

/**
 * 异步非阻塞检测 AudioBuffer 的 BPM 与 bpmlist（优先使用 Web Worker，不阻塞主线程 UI）。
 */
export function detectBpmTimelineAsync(
  buffer: AudioBuffer,
  options?: BpmTimelineOptions,
): Promise<BpmTimelineResult> {
  const mono = audioBufferToMonoPcm(buffer);
  const sampleRate = buffer.sampleRate;

  if (typeof Worker === 'undefined') {
    return Promise.resolve(detectBpmTimelineFromPcm(mono, sampleRate, options));
  }

  // 若单声道直接引用了 AudioBuffer 内部缓冲，拷贝一份再 transfer，避免 detach 正在播放的缓冲
  const transferable = mono.buffer.byteLength === mono.byteLength ? mono.slice() : new Float32Array(mono);

  return new Promise<BpmTimelineResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./bpmDetector.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(detectBpmTimelineFromPcm(transferable, sampleRate, options));
      return;
    }

    const id = ++workerSeq;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (e: MessageEvent<BpmWorkerResponse>) => {
      if (e.data.id !== id) return;
      cleanup();
      if (e.data.error || !e.data.result) {
        reject(new Error(e.data.error || 'BPM detection failed'));
      } else {
        resolve(e.data.result);
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'BPM worker error'));
    };

    const req: BpmWorkerRequest = { id, samples: transferable, sampleRate, options };
    worker.postMessage(req, [transferable.buffer]);
  });
}
