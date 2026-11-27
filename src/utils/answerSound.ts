import { useSyncExternalStore } from 'react';
import type { ChartData, NoteData, NoteType } from '../types/game';
import { beatToSecondsMultiBpm } from './beatTime';
import { safeStorage } from './storage';

const STORAGE_KEY = 'poluxis_use_answer_sound';

let answerSoundEnabled = safeStorage.getItem(STORAGE_KEY) === '1';
const listeners = new Set<() => void>();

export function isAnswerSoundEnabled(): boolean {
  return answerSoundEnabled;
}

export function setAnswerSoundEnabled(enabled: boolean): void {
  if (answerSoundEnabled === enabled) return;
  answerSoundEnabled = enabled;
  safeStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  listeners.forEach((cb) => cb());
}

export function useAnswerSound(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => answerSoundEnabled,
  );
}

export interface AnswerSoundEvent {
  timeSec: number;
  type: NoteType;
}

function noteTimeSec(chart: ChartData, beat: number): number {
  const md = chart.metadata;
  return beatToSecondsMultiBpm(beat, md.bpm, md.offset || 0, md.bpmlist);
}

/** 从谱面提取所有真实音符的正解音时间线（跳过 fake 音符；兼容未解析 `nodes` 与已解析 `resolvedNodes` 子节点）。 */
export function buildAnswerSoundTimeline(chart: ChartData): AnswerSoundEvent[] {
  const events: AnswerSoundEvent[] = [];
  for (const raw of chart.notes as NoteData[]) {
    if (raw.fake) continue;
    const head = raw as NoteData & {
      timeSec?: number;
      resolvedNodes?: Array<{ beat: number; timeSec?: number }>;
    };
    const headSec = typeof head.timeSec === 'number' ? head.timeSec : noteTimeSec(chart, head.beat);
    events.push({ timeSec: headSec, type: head.type });

    const children = Array.isArray(head.resolvedNodes)
      ? head.resolvedNodes
      : Array.isArray(head.nodes)
        ? head.nodes
        : null;
    if (children) {
      for (const sn of children) {
        const subSec = typeof (sn as { timeSec?: number }).timeSec === 'number'
          ? (sn as { timeSec: number }).timeSec
          : noteTimeSec(chart, sn.beat);
        events.push({ timeSec: subSec, type: head.type });
      }
    }
  }
  events.sort((a, b) => a.timeSec - b.timeSec);
  return events;
}

function lowerBound(events: AnswerSoundEvent[], targetSec: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (events[mid].timeSec < targetSec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * 正解音游标调度器：按音频时间 `audioTime = toAudioTime(chartTime)` 推进，
 * 保证与音乐输出处于同一时基，受相同的 `audioOffsetMs`（延迟调整）控制。
 */
export class AnswerSoundScheduler {
  private events: AnswerSoundEvent[] = [];
  private cursor = 0;
  private lastAudioTime = -Infinity;
  private lastSeekSerial = -1;

  public setChart(chart: ChartData, currentAudioTime?: number): void {
    this.events = buildAnswerSoundTimeline(chart);
    if (typeof currentAudioTime === 'number' && Number.isFinite(currentAudioTime)) {
      this.seek(currentAudioTime);
    } else {
      this.cursor = 0;
      this.lastAudioTime = -Infinity;
    }
  }

  public seek(audioTime: number, seekSerial?: number): void {
    this.cursor = lowerBound(this.events, audioTime - 0.02);
    this.lastAudioTime = audioTime;
    if (typeof seekSerial === 'number') this.lastSeekSerial = seekSerial;
  }

  /** 推进到指定音频时间，对经过的音符触发 `emit(type)`。 */
  public update(
    audioTime: number,
    emit: (type: NoteType) => void,
    opts?: { playbackRate?: number; seekSerial?: number },
  ): void {
    if (!Number.isFinite(audioTime) || this.events.length === 0) return;

    const seekSerial = opts?.seekSerial;
    if (typeof seekSerial === 'number' && this.lastSeekSerial !== -1 && seekSerial !== this.lastSeekSerial) {
      this.seek(audioTime, seekSerial);
      return;
    }
    if (typeof seekSerial === 'number') this.lastSeekSerial = seekSerial;

    const rate = opts?.playbackRate ?? 1;
    const maxForwardStep = Math.max(0.25, 0.2 * rate);
    // 检测到时间回跳或大幅向后跳跃（如拖动进度条 seek），重新对齐游标，避免连响一串音符
    if (
      audioTime < this.lastAudioTime - 0.05 ||
      (this.lastAudioTime !== -Infinity && audioTime - this.lastAudioTime > maxForwardStep)
    ) {
      this.seek(audioTime, seekSerial);
      return;
    }

    this.lastAudioTime = audioTime;
    while (this.cursor < this.events.length && this.events[this.cursor].timeSec <= audioTime) {
      emit(this.events[this.cursor].type);
      this.cursor += 1;
    }
  }
}
