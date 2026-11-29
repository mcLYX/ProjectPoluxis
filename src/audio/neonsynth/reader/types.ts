import { VoiceId } from '../soundbank/types';

export interface ScoreNote {
  /** Beat offset inside the pattern (0-indexed, in quarter-note beats) */
  beat: number;
  /** Scientific pitch notation (e.g. "D4", "Bb2"), chord array, or drum token ("KD", "SN", "CH", "OH") */
  note: string | string[];
  /** Duration in beats (number) or notation string ("16n", "8n", "4n", "2n", "1n", "8n.", "8t", "16t", "32n", "2m") */
  duration: number | string;
  /** Note velocity 0.0 - 1.0 (default 0.85) */
  velocity?: number;
  /** Optional stereo pan override -1.0 to 1.0 */
  pan?: number;
  /** Optional voice variant (e.g. "CH" or "OH" for hi-hat, or glitchStutter variants) */
  variant?: string;
}

export interface ScorePattern {
  id: string;
  bars: number;
  /** Optional explicit quarter-note length of this pattern (overrides `bars * beatsPerBar`) */
  beats?: number;
  notes: ScoreNote[];
}

export interface ScoreArrangementItem {
  /** 1-indexed start bar */
  bar: number;
  /** Optional 0-indexed absolute start beat (takes precedence over `bar` if provided) */
  beat?: number;
  /** Reference to a pattern id in score.patterns */
  pattern: string;
  /** Number of consecutive times to repeat the pattern (default 1) */
  repeat?: number;
  /** Semitone transposition applied to melodic notes (default 0) */
  transpose?: number;
  /** Velocity multiplier (default 1.0) */
  velocityScale?: number;
}

export interface ScoreTrack {
  id: string;
  name: string;
  voice: VoiceId;
  pan?: number;
  arrangements: ScoreArrangementItem[];
}

export interface ScoreSection {
  id: string;
  /** Legacy display text from the standalone NeonSynth visualizer; not used by game playback. */
  name?: string;
  /** Legacy display text; kept optional for old TS score sources. */
  zhName?: string;
  /** 1-indexed inclusive start bar */
  startBar: number;
  /** 1-indexed inclusive end bar */
  endBar: number;
  /** Legacy display text; LMS1 keeps this in comments only. */
  description?: string;
}

export interface ScoreBpmEvent {
  /** 1-indexed bar number (converted using score beatsPerBar if `beat` omitted) */
  bar?: number;
  /** 0-indexed absolute beat in the score (takes precedence over `bar` if provided) */
  beat?: number;
  /** Target BPM (clamped to 20-400) */
  bpm: number;
}

export interface ScoreMeta {
  title: string;
  /** Legacy visualizer metadata; LMS1 keeps these in comments only. */
  subtitle?: string;
  composer?: string;
  bpm: number;
  timeSignature: [number, number];
  keySignature?: string;
  totalBars: number;
  theme: string;
  /** Optional variable-tempo events ordered by bar/beat */
  bpmEvents?: ScoreBpmEvent[];
}

export interface ScoreFile {
  formatVersion: string;
  meta: ScoreMeta;
  sections: ScoreSection[];
  patterns: Record<string, ScorePattern>;
  tracks: ScoreTrack[];
}

export interface CompiledTempoSegment {
  startBeat: number;
  startSec: number;
  bpm: number;
}

export interface CompiledNoteEvent {
  id: number;
  trackId: string;
  voice: VoiceId;
  startBeat: number;
  durationBeats: number;
  /** Absolute start time in seconds at 1x playback rate (from tempoMap) */
  startSec: number;
  /** Duration in seconds at 1x playback rate (from tempoMap) */
  durationSec: number;
  midi: number;
  frequency: number;
  noteName: string;
  velocity: number;
  pan: number;
  variant?: string;
}

export interface CompiledScore {
  score: ScoreFile;
  beatsPerBar: number;
  totalBars: number;
  totalBeats: number;
  totalDurationSec: number;
  tempoMap: CompiledTempoSegment[];
  events: CompiledNoteEvent[];
  trackEventCounts: Record<string, number>;
}

export interface PlaybackSnapshot {
  isPlaying: boolean;
  currentBeat: number;
  totalBeats: number;
  currentTimeSec: number;
  totalDurationSec: number;
  currentBar: number;
  beatInBar: number;
  currentSectionId: string | null;
  bpm: number;
  playbackRate: number;
  loop: boolean;
}
