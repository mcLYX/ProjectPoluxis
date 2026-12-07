import { compileScore } from '../audio/neonsynth/reader/noteParser';
import { getScoreByIdOrTitle } from '../audio/neonsynth/scoreCatalog';
import type { NoteData } from '../types/game';
import { createTutorialChart } from '../utils/tutorialChart';
import type { TutorialDefinition } from './types';

const EPSILON = 0.01;
const CUE_TRACKS = {
  tap: 'tutorial-tap',
  touch: 'tutorial-touch',
  slide: 'tutorial-slide',
} as const;

function notePoints(note: NoteData): number[] {
  return [note.beat, ...(note.nodes ?? []).map((node) => node.beat)];
}

function playableCount(notes: NoteData[], type: NoteData['type']): number {
  return notes
    .filter((note) => note.type === type)
    .reduce((sum, note) => sum + 1 + (note.nodes?.length ?? 0), 0);
}

function validateDifficulty(notes: NoteData[], errors: string[]): void {
  const points = notes.flatMap(notePoints).sort((a, b) => a - b);
  const playable = notes.reduce((sum, note) => sum + 1 + (note.nodes?.length ?? 0), 0);
  if (playable > 60) errors.push(`教程可判定音符 ${playable} 个，超过 Lv.1~2 上限 60`);

  for (let i = 1; i < points.length; i++) {
    const gap = points[i] - points[i - 1];
    if (gap < 0.5 - EPSILON) {
      errors.push(`教程音符最小间隔 ${gap.toFixed(2)} beat，小于 0.5 beat`);
      break;
    }
  }

  for (let start = 0; start < points.length; start++) {
    const end = points[start] + 4 - EPSILON;
    const inBar = points.filter((point) => point >= points[start] && point <= end);
    if (inBar.length > 3) {
      errors.push(`教程在 beat ${points[start]} 起的 4 拍内出现 ${inBar.length} 个判定点，超过 3 个`);
      break;
    }
  }
}

function validateMusicAlignment(
  definition: TutorialDefinition,
  notes: NoteData[],
  errors: string[],
): void {
  const score = getScoreByIdOrTitle(definition.song.synthScoreId);
  if (!score) {
    errors.push(`找不到教程音乐 ${definition.song.synthScoreId}`);
    return;
  }
  if (score.meta.bpm !== definition.song.bpm) {
    errors.push(`教程谱面 BPM=${definition.song.bpm}，音乐 BPM=${score.meta.bpm}`);
  }
  if (score.meta.totalBars !== definition.chart.totalBars) {
    errors.push(`教程谱面 ${definition.chart.totalBars} 小节，音乐为 ${score.meta.totalBars} 小节`);
  }

  const compiled = compileScore(score);
  const quietTracks = new Set([
    ...Object.values(CUE_TRACKS),
    'tutorial-kick',
    'tutorial-hats',
    'tutorial-bass',
    'tutorial-clap',
    'tutorial-arp',
  ]);
  for (const section of definition.sections) {
    const readingBeats = section.readingBeats ?? 0;
    if (readingBeats <= 0) continue;
    const readingEnd = section.startBeat + readingBeats;
    const dense = compiled.events.filter((event) =>
      quietTracks.has(event.trackId)
      && event.startBeat >= section.startBeat - EPSILON
      && event.startBeat < readingEnd - EPSILON);
    if (dense.length > 0) {
      errors.push(`${section.id}: 阅读空拍内仍有 ${dense.length} 个鼓点/低音/玩法提示事件`);
    }
  }

  for (const note of notes) {
    const trackId = CUE_TRACKS[note.type as keyof typeof CUE_TRACKS];
    if (!trackId) continue;
    const events = compiled.events.filter((event) => event.trackId === trackId);
    for (const point of notePoints(note)) {
      const aligned = note.type === 'slide'
        ? events.some((event) =>
          point >= event.startBeat - EPSILON
          && point <= event.startBeat + event.durationBeats + EPSILON)
        : events.some((event) => Math.abs(event.startBeat - point) <= EPSILON);
      if (!aligned) errors.push(`${note.id}@${point}: ${trackId} 没有对应的音乐提示`);
    }
  }
}

function validateThumbLayout(notes: NoteData[], errors: string[]): void {
  const yRange = (values: number[]) => Math.max(...values) - Math.min(...values);
  const touchGroups = new Map<number, NoteData[]>();
  const touchNotes = notes
    .filter((note) => note.type === 'touch')
    .sort((a, b) => a.beat - b.beat);
  let group: NoteData[] = [];
  const flushGroup = () => {
    if (group.length > 0) touchGroups.set(group[0].beat, group);
    group = [];
  };
  for (const note of touchNotes) {
    if (group.length > 0 && note.beat - group[group.length - 1].beat > 1) flushGroup();
    group.push(note);
  }
  flushGroup();

  for (const [beat, group] of touchGroups) {
    if (group.some((note) => note.x < 0) && group.some((note) => note.x > 0)) {
      errors.push(`Touch 组 @${beat} 跨越左右半屏，不适合拇指操作`);
    }
    const ys = group.map((note) => note.y ?? 0);
    if (yRange(ys) < 0.6) {
      errors.push(`Touch 组 @${beat} 的 Y 轴移动幅度不足 0.6，按住即可通过`);
    }
  }
  for (const note of notes) {
    if (note.type !== 'slide') continue;
    const xs = [note.x, ...(note.nodes ?? []).map((node) => node.x)];
    if (xs.some((x) => x < 0) && xs.some((x) => x > 0)) {
      errors.push(`Slide ${note.id} 跨越左右半屏，不适合拇指操作`);
    }
    const ys = [note.y ?? 0, ...(note.nodes ?? []).map((node) => node.y ?? 0)];
    if (yRange(ys) < 0.6) {
      errors.push(`Slide ${note.id} 的 Y 轴移动幅度不足 0.6，按住即可通过`);
    }
  }
}

export function validateTutorialDefinition(definition: TutorialDefinition): string[] {
  const errors: string[] = [];
  const sections = definition.sections;

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    if (section.startBeat >= section.endBeat) {
      errors.push(`${section.id}: startBeat 必须小于 endBeat`);
    }
    if (i > 0 && sections[i - 1].endBeat > section.startBeat) {
      errors.push(`${section.id}: 与上一章节的 beat 区间重叠`);
    }
    if (section.task?.kind === 'hit' && section.task.target <= 0) {
      errors.push(`${section.id}: 命中任务目标必须大于 0`);
    }
    if (section.task?.kind === 'score' && section.task.target <= 0) {
      errors.push(`${section.id}: 分数任务目标必须大于 0`);
    }
  }

  const chart = createTutorialChart(definition);
  const points = chart.notes.flatMap(notePoints);
  const lastBeat = points.reduce((max, beat) => Math.max(max, beat), 0);
  const totalBeats = definition.chart.totalBars * 4;
  const lastSection = sections[sections.length - 1];
  const chartEnd = (lastSection?.endBeat ?? 0) + definition.chart.outroBeats;
  if (lastBeat >= totalBeats) {
    errors.push(`谱面最后音符 beat=${lastBeat} 超出歌曲总拍数 ${totalBeats}`);
  }
  if (chartEnd > totalBeats) {
    errors.push(`谱面尾奏结束 beat=${chartEnd} 超出歌曲总拍数 ${totalBeats}`);
  }

  for (const section of sections) {
    const notes = chart.notes.filter(
      (note) => note.beat >= section.startBeat && note.beat < section.endBeat,
    );
    if (section.pattern !== 'none' && notes.length === 0) {
      errors.push(`${section.id}: pattern=${section.pattern} 但没有生成任何音符`);
    }

    const readingEnd = section.startBeat + (section.readingBeats ?? 0);
    if (notes.flatMap(notePoints).some((point) => point < readingEnd)) {
      errors.push(`${section.id}: 阅读空拍 ${section.readingBeats ?? 0} 内仍有音符`);
    }

    const task = section.task;
    if (task?.kind === 'hit') {
      const available = playableCount(notes, task.noteType);
      if (available < task.target) {
        errors.push(
          `${section.id}: ${task.noteType} 可判定音符只有 ${available} 个，少于目标 ${task.target}`,
        );
      }
    }
  }

  const outroStart = lastSection?.endBeat ?? 0;
  if (points.some((point) => point >= outroStart)) {
    errors.push('尾奏区间内不应有音符');
  }

  validateDifficulty(chart.notes, errors);
  validateThumbLayout(chart.notes, errors);
  validateMusicAlignment(definition, chart.notes, errors);
  return errors;
}
