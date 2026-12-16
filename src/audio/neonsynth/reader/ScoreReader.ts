import type { Soundbank } from '../soundbank';
import type { VoiceId } from '../soundbank/types';
import {
  beatToSec,
  clampBpm,
  getCompiledScore,
  getBpmAtBeat,
  secToBeat,
} from './noteParser';
import {
  CompiledNoteEvent,
  CompiledScore,
  PlaybackSnapshot,
  ScoreFile,
} from './types';

export type {
  CompiledNoteEvent,
  CompiledScore,
  CompiledTempoSegment,
  PlaybackSnapshot,
  ScoreArrangementItem,
  ScoreBpmEvent,
  ScoreFile,
  ScoreMeta,
  ScoreNote,
  ScorePattern,
  ScoreSection,
  ScoreTrack,
} from './types';
export {
  MAX_SCORE_BPM,
  MIN_SCORE_BPM,
  beatToSec,
  buildTempoMap,
  clampBpm,
  compileScore,
  getCompiledScore,
  getBeatsPerBar,
  getBpmAtBeat,
  midiToFrequency,
  parseDurationToBeats,
  parseNoteToken,
  secToBeat,
} from './noteParser';

export interface NoteTriggerNotice {
  voice: VoiceId;
  trackId: string;
  midi: number;
  noteName: string;
  velocity: number;
  startBeat: number;
  durationBeats: number;
  audioTime: number;
}

export class ScoreReader {
  private soundbank: Soundbank;
  private compiled: CompiledScore | null = null;

  private isPlaying = false;
  private loop = true;
  private bpm = 118;
  private tempoScale = 1;
  private playbackRate = 1;
  private lastSyncedBpm = 0;

  // Timeline reference anchor: song time 0 (at effectiveRate) occurs at AudioContext time anchorAudioTime.
  private anchorAudioTime = 0;
  private pausedSec = 0;
  private nextEventIndex = 0;

  private schedulerTimer: ReturnType<typeof globalThis.setInterval> | null = null;
  private readonly lookaheadMs = 25;
  private readonly scheduleAheadSec = 0.18;

  private noteListeners: Array<(notice: NoteTriggerNotice) => void> = [];
  private stateListeners: Array<(snapshot: PlaybackSnapshot) => void> = [];
  private endedCallback: (() => void) | null = null;

  constructor(soundbank: Soundbank) {
    this.soundbank = soundbank;
  }

  public getSoundbank(): Soundbank {
    return this.soundbank;
  }

  public loadScore(score: ScoreFile): CompiledScore {
    this.stop();
    if (!this.compiled || this.compiled.score !== score) {
      this.compiled = getCompiledScore(score);
    }
    this.bpm = clampBpm(score.meta.bpm);
    this.tempoScale = 1;
    this.syncTempoIfChanged(this.bpm * this.playbackRate);
    this.pausedSec = 0;
    this.nextEventIndex = 0;
    this.emitState();
    return this.compiled;
  }

  public getCompiledScore(): CompiledScore | null {
    return this.compiled;
  }

  public onNoteTriggered(listener: (notice: NoteTriggerNotice) => void): () => void {
    if (this.noteListeners.indexOf(listener) < 0) this.noteListeners.push(listener);
    return () => {
      const i = this.noteListeners.indexOf(listener);
      if (i >= 0) this.noteListeners.splice(i, 1);
    };
  }

  public onStateChange(listener: (snapshot: PlaybackSnapshot) => void): () => void {
    if (this.stateListeners.indexOf(listener) < 0) this.stateListeners.push(listener);
    return () => {
      const i = this.stateListeners.indexOf(listener);
      if (i >= 0) this.stateListeners.splice(i, 1);
    };
  }

  public onEnded(cb: (() => void) | null): void {
    this.endedCallback = cb;
  }

  /**
   * Game-engine / AudioManager playback entry point.
   * Attaches `Soundbank` to the caller's external `AudioContext` + `targetNode`,
   * compiles (or reuses) `score`, and schedules notes in sample-accurate lockstep
   * with `startAudioSec` (may be `< 0` when `chartTime < userAudioOffset`),
   * `leadInSec`, and `playbackRate` (stretching start times & durations by
   * `1 / playbackRate` while keeping musical pitch true).
   */
  public startAtChartTime(
    audioCtx: AudioContext,
    targetNode: AudioNode,
    score: ScoreFile,
    startAudioSec = 0,
    leadInSec = 0,
    playbackRate = 1,
    loop = false
  ): CompiledScore {
    this.stop();
    this.soundbank.attachExternalContext(audioCtx, targetNode);

    if (!this.compiled || this.compiled.score !== score) {
      this.compiled = getCompiledScore(score);
    }

    this.loop = loop;
    this.tempoScale = 1;
    this.bpm = clampBpm(score.meta.bpm);
    this.playbackRate = Math.max(0.05, Math.min(4, Number.isFinite(playbackRate) ? playbackRate : 1));

    const effRate = this.getEffectiveRate();
    const safeStart = Number.isFinite(startAudioSec) ? startAudioSec : 0;
    const safeLeadIn = Number.isFinite(leadInSec) ? Math.max(0, leadInSec) : 0;

    // Anchor at the exact ctx time corresponding to song time 0.
    // When baseStart >= audioCtx.currentTime (e.g. leadInSec > 0 with negative
    // userAudioOffset where startAudioSec > 0 but baseStart is still in the future),
    // the song hasn't started yet so we must begin at event index 0 instead of
    // skipping intro notes in [0, startAudioSec].
    const baseStart = audioCtx.currentTime + safeLeadIn - safeStart / effRate;
    this.anchorAudioTime = baseStart;
    const effectiveResumeSec =
      baseStart >= audioCtx.currentTime
        ? 0
        : Math.max(0, (audioCtx.currentTime - baseStart) * effRate);
    this.pausedSec = effectiveResumeSec;
    this.nextEventIndex = this.findEventIndexAtSec(effectiveResumeSec);
    this.isPlaying = true;

    const currentBeat = secToBeat(this.compiled.tempoMap, effectiveResumeSec);
    this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, currentBeat) * effRate);

    this.schedulerTick();
    this.schedulerTimer = globalThis.setInterval(() => this.schedulerTick(), this.lookaheadMs);
    this.emitState();
    return this.compiled;
  }

  public play(): void {
    if (!this.compiled || this.isPlaying) return;
    const ctx = this.soundbank.ensureContext();

    // If stopped at the very end, restart from sec 0
    if (this.pausedSec >= this.compiled.totalDurationSec - 0.05) {
      this.pausedSec = 0;
    }

    const effRate = this.getEffectiveRate();
    this.anchorAudioTime = ctx.currentTime + 0.03 - this.pausedSec / effRate;
    this.nextEventIndex = this.findEventIndexAtSec(this.pausedSec);
    this.isPlaying = true;

    const currentBeat = secToBeat(this.compiled.tempoMap, this.pausedSec);
    this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, currentBeat) * effRate);

    this.schedulerTick();
    this.schedulerTimer = globalThis.setInterval(() => this.schedulerTick(), this.lookaheadMs);
    this.emitState();
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedSec = this.getCurrentTimeSec();
    this.isPlaying = false;
    this.clearScheduler();
    this.silencePending();
    this.emitState();
  }

  public togglePlay(): void {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public silencePending(): void {
    this.soundbank.silencePending();
  }

  public stop(): void {
    this.isPlaying = false;
    this.clearScheduler();
    this.silencePending();
    this.pausedSec = 0;
    this.anchorAudioTime = 0;
    this.nextEventIndex = 0;
    this.emitState();
  }

  /**
   * Seek in song-audio seconds (1x score timeline coordinates; may be `< 0` when
   * seeking before a positive audio offset). Immediately silences any previously
   * scheduled future nodes and resumes scheduling from `audioTargetSec`.
   */
  public seek(audioTargetSec: number): void {
    if (!this.compiled) return;
    const targetSec = Number.isFinite(audioTargetSec)
      ? Math.min(Math.max(0, this.compiled.totalDurationSec - 0.005), audioTargetSec)
      : 0;
    const clampedNonNeg = Math.max(0, targetSec);

    this.silencePending();
    this.pausedSec = clampedNonNeg;
    this.nextEventIndex = this.findEventIndexAtSec(clampedNonNeg);

    if (this.isPlaying) {
      const ctx = this.soundbank.ensureContext();
      const effRate = this.getEffectiveRate();
      this.anchorAudioTime = ctx.currentTime - targetSec / effRate;
      const beat = secToBeat(this.compiled.tempoMap, clampedNonNeg);
      this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, beat) * effRate);
      this.schedulerTick();
    }

    this.emitState();
  }

  public seekToBeat(targetBeat: number): void {
    if (!this.compiled) return;
    const clampedBeat = Math.max(0, Math.min(this.compiled.totalBeats - 0.01, targetBeat));
    const targetSec = beatToSec(this.compiled.tempoMap, clampedBeat);

    this.silencePending();
    this.pausedSec = targetSec;
    this.nextEventIndex = this.findEventIndexAtSec(targetSec);

    if (this.isPlaying) {
      const ctx = this.soundbank.ensureContext();
      const effRate = this.getEffectiveRate();
      this.anchorAudioTime = ctx.currentTime + 0.025 - targetSec / effRate;
      this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, clampedBeat) * effRate);
      this.schedulerTick();
    }
    this.emitState();
  }

  public jumpToSection(sectionId: string): void {
    if (!this.compiled) return;
    const sec = this.compiled.score.sections.find((s) => s.id === sectionId);
    if (!sec) return;
    const targetBeat = (sec.startBar - 1) * this.compiled.beatsPerBar;
    this.seekToBeat(targetBeat);
  }

  public setBpm(newBpm: number): void {
    const clamped = clampBpm(newBpm);
    if (clamped === this.bpm) return;

    const baseBpm = this.compiled ? clampBpm(this.compiled.score.meta.bpm) : clamped;
    const nextTempoScale = clamped / baseBpm;

    if (this.isPlaying) {
      const ctx = this.soundbank.getContext();
      const currentRawSec = ctx
        ? (ctx.currentTime - this.anchorAudioTime) * this.getEffectiveRate()
        : this.pausedSec;
      this.bpm = clamped;
      this.tempoScale = nextTempoScale;
      if (ctx) {
        this.silencePending();
        const effRate = this.getEffectiveRate();
        this.anchorAudioTime = ctx.currentTime - currentRawSec / effRate;
        this.nextEventIndex = this.findEventIndexAtSec(Math.max(0, currentRawSec - 0.002));
        this.syncTempoIfChanged(this.bpm * this.playbackRate);
        this.schedulerTick();
      }
    } else {
      this.bpm = clamped;
      this.tempoScale = nextTempoScale;
      this.syncTempoIfChanged(this.bpm * this.playbackRate);
    }

    this.emitState();
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.05, Math.min(4, Number.isFinite(rate) ? rate : 1));
    if (Math.abs(clamped - this.playbackRate) < 1e-6) return;

    if (this.isPlaying && this.compiled) {
      const ctx = this.soundbank.getContext();
      const currentRawSec = ctx
        ? (ctx.currentTime - this.anchorAudioTime) * this.getEffectiveRate()
        : this.pausedSec;
      this.playbackRate = clamped;
      if (ctx) {
        this.silencePending();
        const effRate = this.getEffectiveRate();
        this.anchorAudioTime = ctx.currentTime - currentRawSec / effRate;
        this.nextEventIndex = this.findEventIndexAtSec(Math.max(0, currentRawSec - 0.002));
        const beat = secToBeat(this.compiled.tempoMap, Math.max(0, currentRawSec));
        this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, beat) * effRate);
        this.schedulerTick();
      }
    } else {
      this.playbackRate = clamped;
      if (this.compiled) {
        const beat = secToBeat(this.compiled.tempoMap, this.pausedSec);
        this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, beat) * this.getEffectiveRate());
      }
    }

    this.emitState();
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public setLoop(enabled: boolean): void {
    this.loop = enabled;
    this.emitState();
  }

  public getCurrentTimeSec(): number {
    if (!this.compiled) return 0;
    if (!this.isPlaying) return this.pausedSec;

    const ctx = this.soundbank.getContext();
    if (!ctx) return this.pausedSec;

    const songSec = (ctx.currentTime - this.anchorAudioTime) * this.getEffectiveRate();
    return Math.max(0, Math.min(this.compiled.totalDurationSec, songSec));
  }

  public getCurrentBeat(): number {
    if (!this.compiled) return 0;
    return Math.min(this.compiled.totalBeats, secToBeat(this.compiled.tempoMap, this.getCurrentTimeSec()));
  }

  public getSnapshot(): PlaybackSnapshot {
    const totalBeats = this.compiled?.totalBeats ?? 0;
    const totalDurationSec = this.compiled?.totalDurationSec ?? 0;
    const beatsPerBar = this.compiled?.beatsPerBar ?? 4;
    const currentTimeSec = this.getCurrentTimeSec();
    const currentBeat = this.compiled
      ? Math.min(totalBeats, secToBeat(this.compiled.tempoMap, currentTimeSec))
      : 0;

    const clampedBeat = Math.min(currentBeat, Math.max(0, totalBeats - 0.001));
    const currentBar = Math.floor(clampedBeat / beatsPerBar) + 1;
    const beatInBar = Math.floor(clampedBeat % beatsPerBar) + 1;

    let currentSectionId: string | null = null;
    if (this.compiled) {
      const sec = this.compiled.score.sections.find(
        (s) => currentBar >= s.startBar && currentBar <= s.endBar
      );
      currentSectionId = sec?.id ?? null;
    }

    const activeBpm = this.compiled
      ? getBpmAtBeat(this.compiled.tempoMap, currentBeat) * this.tempoScale
      : this.bpm;

    return {
      isPlaying: this.isPlaying,
      currentBeat,
      totalBeats,
      currentTimeSec: currentTimeSec / this.getEffectiveRate(),
      totalDurationSec: totalDurationSec / this.getEffectiveRate(),
      currentBar,
      beatInBar,
      currentSectionId,
      bpm: activeBpm,
      playbackRate: this.playbackRate,
      loop: this.loop,
    };
  }

  private getEffectiveRate(): number {
    return this.playbackRate * this.tempoScale;
  }

  private syncTempoIfChanged(effectiveBpm: number): void {
    if (Math.abs(effectiveBpm - this.lastSyncedBpm) > 0.05) {
      this.lastSyncedBpm = effectiveBpm;
      this.soundbank.syncTempo(effectiveBpm);
    }
  }

  private schedulerTick(): void {
    if (!this.isPlaying || !this.compiled) return;
    const ctx = this.soundbank.getContext();
    if (!ctx) return;

    const effRate = this.getEffectiveRate();
    const horizonTime = ctx.currentTime + this.scheduleAheadSec;
    const events = this.compiled.events;
    const totalDurationSec = this.compiled.totalDurationSec;

    const currentSongSec = Math.max(0, (ctx.currentTime - this.anchorAudioTime) * effRate);
    const currentBeat = secToBeat(this.compiled.tempoMap, currentSongSec);
    this.syncTempoIfChanged(getBpmAtBeat(this.compiled.tempoMap, currentBeat) * effRate);

    while (this.nextEventIndex < events.length) {
      const ev = events[this.nextEventIndex];
      const evAudioTime = this.anchorAudioTime + ev.startSec / effRate;

      if (evAudioTime > horizonTime) {
        break;
      }

      if (evAudioTime >= ctx.currentTime - 0.04) {
        this.dispatchEvent(ev, Math.max(ctx.currentTime, evAudioTime), effRate);
      }
      this.nextEventIndex++;
    }

    // Handle reaching the end of the score
    const endAudioTime = this.anchorAudioTime + totalDurationSec / effRate;
    if (horizonTime >= endAudioTime) {
      if (this.loop) {
        this.anchorAudioTime = endAudioTime;
        this.nextEventIndex = 0;
      } else if (ctx.currentTime >= endAudioTime) {
        this.isPlaying = false;
        this.pausedSec = totalDurationSec;
        this.clearScheduler();
        this.emitState();
        this.endedCallback?.();
      }
    }
  }

  private dispatchEvent(ev: CompiledNoteEvent, audioTime: number, effRate: number): void {
    const durationSec = Math.max(0.01, ev.durationSec / effRate);
    this.soundbank.trigger(ev.voice, {
      time: audioTime,
      frequency: ev.frequency,
      duration: durationSec,
      velocity: ev.velocity,
      pan: ev.pan,
      variant: ev.variant,
    });

    if (this.noteListeners.length > 0 && this.soundbank.isVoiceAudible(ev.voice)) {
      const notice: NoteTriggerNotice = {
        voice: ev.voice,
        trackId: ev.trackId,
        midi: ev.midi,
        noteName: ev.noteName,
        velocity: ev.velocity,
        startBeat: ev.startBeat,
        durationBeats: ev.durationBeats,
        audioTime,
      };
      this.noteListeners.forEach((fn) => fn(notice));
    }
  }

  private findEventIndexAtSec(sec: number): number {
    if (!this.compiled) return 0;
    const events = this.compiled.events;
    let lo = 0;
    let hi = events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (events[mid].startSec < sec - 0.001) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  private clearScheduler(): void {
    if (this.schedulerTimer !== null) {
      globalThis.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private emitState(): void {
    const snap = this.getSnapshot();
    this.stateListeners.forEach((fn) => fn(snap));
  }

  public dispose(): void {
    this.stop();
    this.noteListeners.length = 0;
    this.stateListeners.length = 0;
    this.endedCallback = null;
  }
}
