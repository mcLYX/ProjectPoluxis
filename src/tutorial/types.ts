import type { ChartData, NoteType } from '../types/game';
import type { TranslationKey } from '../i18n/translations';

export type TutorialPhase = 'idle' | 'intro' | 'calibration' | 'gameplay' | 'result';

export type CalibrationStep = 'audio' | 'speed' | 'hit';

export type TutorialHudTarget = 'song' | 'score' | 'progress';

export type TutorialRank = 'EX+' | 'EX' | 'S' | 'A' | 'B' | 'C' | 'F';

export type TutorialPattern = 'none' | 'tap' | 'touch' | 'slide' | 'mixed';

export type TutorialTask =
  | { kind: 'hit'; noteType: NoteType; target: number }
  | { kind: 'score'; target: number; minRank: TutorialRank };

export interface TutorialCue {
  badge: TranslationKey;
  title: TranslationKey;
  desc: TranslationKey;
  spotlight?: TutorialHudTarget;
}

/** 显式教程音符；`at` 与节点 `at` 都是相对本节起点的 beat。 */
export interface TutorialNoteSpec {
  type: NoteType;
  at: number;
  x: number;
  y?: number;
  nodes?: Array<{ at: number; x: number; y?: number }>;
}

export interface TutorialSection {
  id: string;
  /** 章节起点（含），beat 坐标。 */
  startBeat: number;
  /** 章节终点（不含），beat 坐标。 */
  endBeat: number;
  pattern: TutorialPattern;
  /** 显式音符布局；存在时优先于 pattern 的默认几何生成。 */
  notes?: TutorialNoteSpec[];
  task?: TutorialTask;
  cue: TutorialCue;
  /** 失败后是否允许“重开本节”。 */
  retryable: boolean;
  /** 是否作为分数回退检查点。 */
  checkpoint: boolean;
  /** 本节开头留给字幕阅读的空拍数，期间不生成音符。 */
  readingBeats?: number;
  /** 字幕逐字完成后的额外停留时间。 */
  textHoldMs?: number;
  /** 本节需要的动画示意。 */
  demo?: 'tap' | 'touch' | 'slide';
}

export interface TutorialDefinition {
  id: string;
  song: {
    title: string;
    artist: string;
    bpm: number;
    synthScoreId: string;
    difficulty: string;
    noteColor: string;
    accentColor: string;
    gradientStart: string;
    gradientEnd: string;
  };
  chart: {
    /** 当前为生成谱面；后续可增加 json / 外部谱面来源。 */
    source: 'generated';
    totalBars: number;
    /** 尾奏空拍数；换歌后应由音乐本身提供对应留白。 */
    outroBeats: number;
  };
  intro: {
    eyebrow: TranslationKey;
    title: string;
    subtitle: TranslationKey;
    calibrationLead: TranslationKey;
    timing: {
      typeSpeed: number;
      welcomeHoldMs: number;
      titleHoldMs: number;
      subtitleHoldMs: number;
      fadeMs: number;
    };
  };
  calibration: {
    readingMs: number;
    dockDelayMs: number;
    dockMoveMs: number;
    sampleCount: number;
    holdAfterApplyMs: number;
  };
  sections: TutorialSection[];
  outro: {
    typeSpeed: number;
    holdMs: number;
    delayMs: number;
  };
  endings: {
    failed: TranslationKey;
    normal: TranslationKey;
    exPlus: TranslationKey;
    apPlus: TranslationKey;
  };
}

export interface TutorialJudgementStats {
  tap: number;
  touch: number;
  slide: number;
}

export interface TutorialCheckpoint {
  sectionId: string;
  stats: import('../types/game').GameStats;
  hits: TutorialJudgementStats;
}

export interface TutorialBuildResult {
  chart: ChartData;
  sectionNoteCounts: Record<string, number>;
}
