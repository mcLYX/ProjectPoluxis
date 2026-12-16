import { decodeLc1 } from '../formats/lc1';
import { decodeLms1 } from '../formats/lms1';
import type { ChartData } from '../types/game';
import type { ScoreFile } from '../audio/neonsynth/reader/types';
import { exportChartJson, parseAndValidateChart } from './chartParser';

export const LMS1_MIME = 'text/x-lms1';

export function isLc1File(file: File): boolean {
  return /\.lc1$/i.test(file.name);
}

export function isLms1File(file: File): boolean {
  return /\.lms1$/i.test(file.name);
}

export function isLc1Text(text: string): boolean {
  return /^\uFEFF?\s*#LC1(?:\r?\n|$)/.test(text);
}

export function isLms1Text(text: string): boolean {
  return /^\uFEFF?\s*#LMS1(?:\r?\n|$)/.test(text);
}

export function isLms1Bytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 5) return false;
  const slice = bytes.subarray(0, Math.min(bytes.length, 64));
  return isLms1Text(new TextDecoder().decode(slice));
}

export async function isLms1Blob(blob: Blob | null | undefined): Promise<boolean> {
  if (!blob) return false;
  const named = (blob as File).name;
  if (typeof named === 'string' && /\.lms1$/i.test(named)) return true;
  if ((blob.type || '').toLowerCase().includes('lms1')) return true;
  if (blob.size < 5) return false;
  try {
    const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    return isLms1Bytes(head);
  } catch {
    return false;
  }
}

/** Decode an LC1 text into a single chart. Throws on empty/invalid text. */
export function decodeLc1Chart(text: string): ChartData {
  const charts = decodeLc1(text);
  const first = Object.keys(charts)[0];
  if (!first) throw new Error('LC1 中没有谱面');
  return charts[first] as ChartData;
}

/** Convert LC1 source text into validated, canonical v2 JSON string. */
export function lc1TextToJson(text: string): string {
  const chart = decodeLc1Chart(text);
  const res = parseAndValidateChart(chart);
  if (!res.valid || !res.chart) {
    throw new Error(res.error || 'LC1 谱面校验失败');
  }
  return exportChartJson(res.chart);
}

/** Decode an LMS1 text and return its id and parsed ScoreFile. */
export function decodeLms1Score(text: string): { id: string; score: ScoreFile } {
  const scores = decodeLms1(text);
  const id = Object.keys(scores)[0];
  if (!id) throw new Error('LMS1 中没有乐谱');
  return { id, score: scores[id] as ScoreFile };
}

/** Ensure `.lms1` Files carry a recognizable MIME type across IDB/ZIP round-trips. */
export function normalizeLms1File(file: File): File {
  if ((file.type || '').toLowerCase().includes('lms1')) return file;
  return new File([file], file.name || 'score.lms1', { type: LMS1_MIME });
}
