import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compileScore,
  parseDurationToBeats,
  buildTempoMap,
  beatToSec,
  secToBeat,
  clampBpm,
  MIN_SCORE_BPM,
  MAX_SCORE_BPM,
} from '../neonsynth/reader/noteParser';
import { ScoreReader } from '../neonsynth/reader/ScoreReader';
import { Soundbank, VOICE_IDS } from '../neonsynth/soundbank';
import { GLITCH_VOICE_IDS } from '../neonsynth/soundbank/glitchVoices';
import {
  BUILTIN_SCORE_ENTRIES,
  SCORE_CATALOG,
  getScoreByIdOrTitle,
  getScoreCatalogEntry,
  getCalibrationScore,
  getFallbackScore,
  getTutorialTranceScore,
  neonCyberspaceScore,
  nebulaDriftScore,
  cinderToCrystalScore,
} from '../neonsynth/scoreCatalog';
import type { ScoreFile } from '../neonsynth/reader/types';
import { AudioManager } from '../AudioManager';

function createMockAudioParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

class MockAudioNode {
  public connections: unknown[] = [];
  public connect = vi.fn((dest: unknown) => {
    this.connections.push(dest);
    return dest;
  });
  public disconnect = vi.fn((dest?: unknown) => {
    if (dest) {
      this.connections = this.connections.filter((c) => c !== dest);
    } else {
      this.connections = [];
    }
  });
}

class MockGainNode extends MockAudioNode {
  public gain = createMockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public frequency = createMockAudioParam(350);
  public Q = createMockAudioParam(1);
  public gain = createMockAudioParam(0);
}

class MockDynamicsCompressorNode extends MockAudioNode {
  public threshold = createMockAudioParam(-24);
  public knee = createMockAudioParam(30);
  public ratio = createMockAudioParam(12);
  public attack = createMockAudioParam(0.003);
  public release = createMockAudioParam(0.25);
}

class MockWaveShaperNode extends MockAudioNode {
  public curve: Float32Array | null = null;
  public oversample: OverSampleType = 'none';
}

class MockConvolverNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
}

class MockDelayNode extends MockAudioNode {
  public delayTime = createMockAudioParam(0);
}

class MockStereoPannerNode extends MockAudioNode {
  public pan = createMockAudioParam(0);
}

class MockAnalyserNode extends MockAudioNode {
  public fftSize = 1024;
  public frequencyBinCount = 512;
  public smoothingTimeConstant = 0.8;
  public getByteFrequencyData = vi.fn((arr: Uint8Array) => {
    arr.fill(0);
  });
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = 'sine';
  public frequency = createMockAudioParam(440);
  public detune = createMockAudioParam(0);
  public onended: (() => void) | null = null;
  public start = vi.fn();
  public stop = vi.fn();
}

class MockAudioBufferSourceNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
  public playbackRate = createMockAudioParam(1);
  public onended: (() => void) | null = null;
  public start = vi.fn();
  public stop = vi.fn();
}

class MockAudioBuffer {
  public numberOfChannels: number;
  public length: number;
  public sampleRate: number;
  private channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  public getChannelData(ch: number): Float32Array {
    return this.channels[ch];
  }
}

class MockAudioContext {
  public currentTime = 1.0;
  public sampleRate = 44100;
  public state: AudioContextState = 'running';
  public destination = new MockAudioNode();
  public createdOscillators: MockOscillatorNode[] = [];
  public createdBufferSources: MockAudioBufferSourceNode[] = [];
  public createdDelays: MockDelayNode[] = [];
  public createdGains: MockGainNode[] = [];

  public resume = vi.fn(async () => {
    this.state = 'running';
  });
  public close = vi.fn(async () => {
    this.state = 'closed';
  });
  public createGain = vi.fn(() => {
    const g = new MockGainNode();
    this.createdGains.push(g);
    return g;
  });
  public createBiquadFilter = vi.fn(() => new MockBiquadFilterNode());
  public createDynamicsCompressor = vi.fn(() => new MockDynamicsCompressorNode());
  public createWaveShaper = vi.fn(() => new MockWaveShaperNode());
  public createConvolver = vi.fn(() => new MockConvolverNode());
  public createDelay = vi.fn(() => {
    const d = new MockDelayNode();
    this.createdDelays.push(d);
    return d;
  });
  public createStereoPanner = vi.fn(() => new MockStereoPannerNode());
  public createAnalyser = vi.fn(() => new MockAnalyserNode());
  public createOscillator = vi.fn(() => {
    const o = new MockOscillatorNode();
    this.createdOscillators.push(o);
    return o;
  });
  public createBufferSource = vi.fn(() => {
    const s = new MockAudioBufferSourceNode();
    this.createdBufferSources.push(s);
    return s;
  });
  public createBuffer = vi.fn(
    (channels: number, length: number, sampleRate: number) =>
      new MockAudioBuffer(channels, length, sampleRate),
  );
  public decodeAudioData = vi.fn(async () => new MockAudioBuffer(2, 44100, 44100));
}

class MockOfflineAudioContext extends MockAudioContext {
  public static instances: MockOfflineAudioContext[] = [];
  public readonly numberOfChannels: number;
  public readonly length: number;

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    super();
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.currentTime = 0;
    // Use lightweight non-retaining node factories so rendering full 2800-event scores
    // does not accumulate vi.fn() call histories or large Float32Arrays in heap.
    const noop = () => {};
    const mkParam = (v = 0) => ({
      value: v,
      setValueAtTime: noop,
      linearRampToValueAtTime: noop,
      exponentialRampToValueAtTime: noop,
      setTargetAtTime: noop,
      cancelScheduledValues: noop,
    });
    const mkNode = () => ({ connect: () => mkNode(), disconnect: noop });
    this.createGain = (() => ({ ...mkNode(), gain: mkParam(1) })) as unknown as typeof this.createGain;
    this.createBiquadFilter = (() => ({
      ...mkNode(),
      type: 'lowpass',
      frequency: mkParam(350),
      Q: mkParam(1),
      gain: mkParam(0),
    })) as unknown as typeof this.createBiquadFilter;
    this.createDynamicsCompressor = (() => ({
      ...mkNode(),
      threshold: mkParam(-24),
      knee: mkParam(30),
      ratio: mkParam(12),
      attack: mkParam(0.003),
      release: mkParam(0.25),
    })) as unknown as typeof this.createDynamicsCompressor;
    this.createWaveShaper = (() => ({
      ...mkNode(),
      curve: null,
      oversample: 'none',
    })) as unknown as typeof this.createWaveShaper;
    this.createConvolver = (() => ({ ...mkNode(), buffer: null })) as unknown as typeof this.createConvolver;
    this.createDelay = (() => ({ ...mkNode(), delayTime: mkParam(0) })) as unknown as typeof this.createDelay;
    this.createStereoPanner = (() => ({ ...mkNode(), pan: mkParam(0) })) as unknown as typeof this.createStereoPanner;
    this.createOscillator = (() => ({
      ...mkNode(),
      type: 'sine',
      frequency: mkParam(440),
      detune: mkParam(0),
      onended: null,
      start: noop,
      stop: noop,
    })) as unknown as typeof this.createOscillator;
    this.createBufferSource = (() => ({
      ...mkNode(),
      buffer: null,
      playbackRate: mkParam(1),
      onended: null,
      start: noop,
      stop: noop,
    })) as unknown as typeof this.createBufferSource;
    this.createBuffer = ((ch: number, len: number, sr: number) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      duration: len / sr,
      getChannelData: () => new Float32Array(Math.min(len, 64)),
    })) as unknown as typeof this.createBuffer;
    MockOfflineAudioContext.instances.push(this);
  }

  public startRendering = vi.fn(async () => {
    return {
      numberOfChannels: this.numberOfChannels,
      length: this.length,
      sampleRate: this.sampleRate,
      duration: this.length / this.sampleRate,
      getChannelData: () => new Float32Array(0),
    } as unknown as AudioBuffer;
  });
}

describe('NeonSynth scores, Soundbank, ScoreReader, and AudioManager integration', () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const origAudioContext = (globalThis as Record<string, unknown>).AudioContext;
  const origOfflineAudioContext = (globalThis as Record<string, unknown>).OfflineAudioContext;
  const origFetch = (globalThis as Record<string, unknown>).fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    MockOfflineAudioContext.instances = [];
    const g = globalThis as Record<string, unknown>;
    g.AudioContext = MockAudioContext;
    g.OfflineAudioContext = undefined;
    g.fetch = vi.fn(async () => {
      throw new Error('offline test env');
    });
    g.window = {
      AudioContext: MockAudioContext,
      OfflineAudioContext: undefined,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
    };
  });

  afterEach(async () => {
    await vi.runAllTimersAsync();
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
    vi.useRealTimers();
    const g = globalThis as Record<string, unknown>;
    if (origWindow === undefined) delete g.window;
    else g.window = origWindow;
    if (origAudioContext === undefined) delete g.AudioContext;
    else g.AudioContext = origAudioContext;
    if (origOfflineAudioContext === undefined) delete g.OfflineAudioContext;
    else g.OfflineAudioContext = origOfflineAudioContext;
    if (origFetch === undefined) delete g.fetch;
    else g.fetch = origFetch;
  });

  it('compiles all 3 scores cleanly with finite positive events and full section coverage', () => {
    expect(SCORE_CATALOG.map((e) => e.id)).toEqual([
      'neon-cyberspace',
      'nebula-drift',
      'cinder-to-crystal',
    ]);
    expect(getScoreByIdOrTitle('Neon Cyberspace')).toBe(neonCyberspaceScore);
    expect(getScoreByIdOrTitle('nebula-drift')).toBe(nebulaDriftScore);
    expect(getScoreByIdOrTitle('Cinder to Crystal')).toBe(cinderToCrystalScore);

    const scores = [neonCyberspaceScore, nebulaDriftScore, cinderToCrystalScore];
    for (const score of scores) {
      const compiled = compileScore(score);
      expect(compiled.totalDurationSec).toBeGreaterThan(120);
      expect(compiled.totalBeats).toBeGreaterThan(200);
      expect(compiled.events.length).toBeGreaterThan(500);

      for (const ev of compiled.events) {
        expect(Number.isFinite(ev.frequency) && ev.frequency > 0).toBe(true);
        expect(Number.isFinite(ev.midi)).toBe(true);
        expect(Number.isFinite(ev.velocity) && ev.velocity > 0).toBe(true);
        expect(Number.isFinite(ev.durationSec) && ev.durationSec > 0).toBe(true);
        expect(Number.isFinite(ev.durationBeats) && ev.durationBeats > 0).toBe(true);
        expect(Number.isFinite(ev.startSec) && ev.startSec >= 0).toBe(true);
        expect(Number.isFinite(ev.startBeat) && ev.startBeat >= 0).toBe(true);
      }

      // Every section should have at least one compiled event inside its bar span
      for (const sec of score.sections) {
        const startBeat = (sec.startBar - 1) * compiled.beatsPerBar;
        const endBeat = sec.endBar * compiled.beatsPerBar;
        const hasEvents = compiled.events.some(
          (ev) => ev.startBeat >= startBeat - 1e-6 && ev.startBeat < endBeat + 1e-6,
        );
        expect(hasEvents, `${score.meta.title} section ${sec.id} should contain events`).toBe(true);
      }
    }

    // Cinder to Crystal must use all 5 new glitch voices
    const cinderCompiled = compileScore(cinderToCrystalScore);
    const usedVoices = new Set(cinderCompiled.events.map((e) => e.voice));
    for (const gv of GLITCH_VOICE_IDS) {
      expect(usedVoices.has(gv), `cinderToCrystalScore should use ${gv}`).toBe(true);
    }
    expect(VOICE_IDS.length).toBe(14);
  });

  it('supports extended BPM bounds (20-400), tuplets/dotted durations, and tempo maps', () => {
    expect(MIN_SCORE_BPM).toBe(20);
    expect(MAX_SCORE_BPM).toBe(400);
    expect(clampBpm(184)).toBe(184);
    expect(clampBpm(240)).toBe(240);
    expect(clampBpm(10)).toBe(20);
    expect(clampBpm(500)).toBe(400);

    expect(parseDurationToBeats('8t')).toBeCloseTo(1 / 3, 5);
    expect(parseDurationToBeats('16t')).toBeCloseTo(1 / 6, 5);
    expect(parseDurationToBeats('32n')).toBeCloseTo(0.125, 5);
    expect(parseDurationToBeats('4n.')).toBeCloseTo(1.5, 5);
    expect(parseDurationToBeats('4n..')).toBeCloseTo(1.75, 5);
    expect(parseDurationToBeats('1/3')).toBeCloseTo(1 / 3, 5);
    expect(parseDurationToBeats(0.75)).toBeCloseTo(0.75, 5);

    const map = buildTempoMap(120, [{ beat: 4, bpm: 240 }]);
    // First 4 beats at 120 BPM = 2.0s; next 4 beats at 240 BPM = 1.0s => beat 8 = 3.0s
    expect(beatToSec(map, 4)).toBeCloseTo(2.0, 6);
    expect(beatToSec(map, 8)).toBeCloseTo(3.0, 6);
    expect(secToBeat(map, 3.0)).toBeCloseTo(8, 6);
  });

  it('attaches Soundbank to an external AudioContext, syncs high BPM, triggers glitch voices, and never closes external ctx', () => {
    const extCtx = new MockAudioContext() as unknown as AudioContext;
    const extTarget = new MockGainNode() as unknown as GainNode;
    const sb = new Soundbank({ bpm: 184 });

    sb.attachExternalContext(extCtx, extTarget);
    expect(sb.isExternalContext()).toBe(true);
    expect(sb.getExternalTarget()).toBe(extTarget);

    // Tempo sync above 160 BPM updates delay times (0.75 * 60/240 = 0.1875s)
    sb.syncTempo(240);
    const delays = (extCtx as unknown as MockAudioContext).createdDelays;
    expect(delays.length).toBeGreaterThanOrEqual(2);
    expect(delays[0].delayTime.setTargetAtTime).toHaveBeenCalledWith(
      expect.closeTo(0.1875, 4),
      expect.any(Number),
      expect.any(Number),
    );

    // Trigger every glitch voice and variant cleanly
    for (const gv of GLITCH_VOICE_IDS) {
      sb.trigger(gv, { time: 1.05, frequency: 220, duration: 0.25, velocity: 0.9, pan: 0.1 });
    }
    for (const variant of ['burst', 'crush', 'rewind', 'zap']) {
      sb.trigger('glitchStutter', { time: 1.1, frequency: 440, duration: 0.2, velocity: 0.85, variant });
    }
    for (const variant of ['spark', 'hammer']) {
      sb.trigger('industrialClang', { time: 1.1, frequency: 330, duration: 0.3, velocity: 0.9, variant });
    }
    expect((extCtx as unknown as MockAudioContext).createdOscillators.length).toBeGreaterThan(20);

    // Trigger onended cleanup on one anchor oscillator
    const withEnded = (extCtx as unknown as MockAudioContext).createdOscillators.find(
      (o) => typeof o.onended === 'function',
    );
    expect(withEnded).toBeDefined();
    withEnded?.onended?.();

    // disconnectExternal and dispose must never close external AudioContext
    sb.disconnectExternal();
    sb.dispose();
    expect((extCtx as unknown as MockAudioContext).close).not.toHaveBeenCalled();
  });

  it('drives ScoreReader with startAtChartTime, playbackRate scaling, seek cleanup, high BPM, and stop/onEnded', () => {
    const extCtx = new MockAudioContext();
    const extTarget = new MockGainNode();
    const sb = new Soundbank();
    const reader = new ScoreReader(sb);

    const miniScore: ScoreFile = {
      formatVersion: '1.0',
      meta: {
        title: 'Mini Test',
        subtitle: 'Unit Test',
        composer: 'Verifier',
        bpm: 240, // 0.25s per beat
        timeSignature: [4, 4],
        keySignature: 'Am',
        totalBars: 2, // 8 beats = 2.0s at 1x
        theme: 'test',
      },
      sections: [{ id: 's1', name: 'S1', zhName: 'S1', startBar: 1, endBar: 2, description: 'test' }],
      patterns: {
        lead: {
          id: 'lead',
          bars: 1,
          notes: [
            { beat: 0, note: 'A4', duration: '4n', velocity: 0.9 },
            { beat: 1, note: 'C5', duration: '4n', velocity: 0.85 },
          ],
        },
      },
      tracks: [
        {
          id: 't1',
          name: 'Lead',
          voice: 'acidScream',
          arrangements: [{ bar: 1, pattern: 'lead' }, { bar: 2, pattern: 'lead' }],
        },
      ],
    };

    const triggered: Array<{ startBeat: number; audioTime: number; durationSec?: number }> = [];
    const triggerSpy = vi.spyOn(sb, 'trigger').mockImplementation((_voice, params) => {
      triggered.push({ startBeat: params.frequency, audioTime: params.time, durationSec: params.duration });
    });
    const endedSpy = vi.fn();
    reader.onEnded(endedSpy);

    // Start at chart time 0 with 0.5x playback rate and 0.1s lead-in:
    // beat 0 starts at ctx.currentTime + 0.1 = 1.10; duration 0.25s / 0.5 = 0.50s
    reader.startAtChartTime(
      extCtx as unknown as AudioContext,
      extTarget as unknown as GainNode,
      miniScore,
      0,
      0.1,
      0.5,
    );
    expect(reader.getSnapshot().bpm).toBe(240);
    expect(reader.getSnapshot().playbackRate).toBe(0.5);
    expect(triggered.length).toBeGreaterThanOrEqual(1);
    expect(triggered[0].audioTime).toBeCloseTo(1.1, 4);
    expect(triggered[0].durationSec).toBeCloseTo(0.5, 4);

    // Seek should call silencePending and reschedule from the new position
    const silenceSpy = vi.spyOn(sb, 'silencePending');
    triggered.length = 0;
    extCtx.currentTime = 1.2;
    reader.seek(1.0); // beat 4
    expect(silenceSpy).toHaveBeenCalledTimes(1);
    expect(reader.getCurrentBeat()).toBeCloseTo(4, 2);

    // Change playbackRate to 2.0x -> note duration halves (0.25 / 2 = 0.125s)
    triggered.length = 0;
    reader.setPlaybackRate(2.0);
    expect(reader.getPlaybackRate()).toBe(2.0);

    // Advance past end of score at 2.0x and run timer tick -> fires onEnded
    extCtx.currentTime = 10.0;
    vi.advanceTimersByTime(30);
    expect(endedSpy).toHaveBeenCalledTimes(1);
    expect(reader.getSnapshot().isPlaying).toBe(false);

    // Stop resets state cleanly
    reader.startAtChartTime(
      extCtx as unknown as AudioContext,
      extTarget as unknown as GainNode,
      miniScore,
      0,
      0,
      1.0,
    );
    reader.stop();
    expect(reader.getSnapshot().isPlaying).toBe(false);
    expect(reader.getCurrentTimeSec()).toBe(0);

    triggerSpy.mockRestore();
    reader.dispose();
    sb.dispose();
  });

  it('integrates AudioManager with NeonSynth scores and uses the looped fallback score for non-score tracks', () => {
    const am = new AudioManager();

    am.setSynthesizedTrack(184, 'cinder-to-crystal');
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getNeonSynthDuration()).toBeCloseTo(compileScore(cinderToCrystalScore).totalDurationSec, 3);

    am.play(0, 0.2);
    expect(am.isRunning()).toBe(true);

    // Seek and rate change on NeonSynth path
    am.seek(30);
    expect(am.getCurrentTime()).toBeCloseTo(30, 2);
    am.setPlaybackRate(0.5);
    expect(am.getPlaybackRate()).toBe(0.5);

    am.stop();
    expect(am.isRunning()).toBe(false);

    // Event Showcase (no matching score) uses the shared looped fallback score
    am.setSynthesizedTrack(120, 'event-showcase');
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getNeonSynthDuration()).toBeCloseTo(
      compileScore(getFallbackScore(120)).totalDurationSec,
      3,
    );
    am.play(0, 0);
    expect(am.isRunning()).toBe(true);
    am.dispose();
    expect(am.isRunning()).toBe(false);
  });

  it('resolves the tutorial chart id to the tutorial score for card preview', () => {
    const score = getScoreByIdOrTitle('tutorial');
    expect(score).toBeDefined();
    expect(score?.meta.theme).toBe('tutorial-trance');

    const am = new AudioManager();
    am.setSynthesizedTrack(96, 'tutorial');
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getNeonSynthDuration()).toBeCloseTo(
      compileScore(getTutorialTranceScore(96)).totalDurationSec,
      3,
    );
    am.dispose();
  });

  it('builds a 4-bar fallback trance phrase with accented downbeats', () => {
    const score = getFallbackScore(120);
    const compiled = compileScore(score);
    expect(score.meta.totalBars).toBe(4);
    expect(compiled.totalDurationSec).toBeCloseTo(8, 3);
    expect(compiled.events.length).toBeGreaterThan(80);

    const kicks = compiled.events.filter(
      (ev) => ev.trackId === 'fallback-kick' && Math.abs(ev.startBeat % 4) < 1e-6,
    );
    expect(kicks).toHaveLength(4);
    expect(Math.max(...kicks.map((ev) => ev.velocity))).toBeCloseTo(1, 2);

    const extCtx = new MockAudioContext();
    const extTarget = new MockGainNode();
    const sb = new Soundbank();
    const reader = new ScoreReader(sb);
    reader.startAtChartTime(
      extCtx as unknown as AudioContext,
      extTarget as unknown as GainNode,
      score,
      0,
      0,
      1,
      true,
    );
    expect(reader.getSnapshot().loop).toBe(true);
    reader.stop();
    reader.dispose();
    sb.dispose();
  });

  it('adds a strong backbeat calibration accent on beats 2 and 4 of each bar', () => {
    const score = getCalibrationScore(60);
    const compiled = compileScore(score);
    expect(score.meta.theme).toBe('calibration-trance');
    expect(compiled.totalBars).toBe(4);
    const ticks = compiled.events.filter((ev) => ev.trackId === 'calibration-tick');
    expect(ticks).toHaveLength(8);
    expect(ticks.map((ev) => ev.startBeat)).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
    expect(Math.max(...ticks.map((ev) => ev.velocity))).toBeCloseTo(1, 2);
  });

  it('compiles the tutorial score into finite events with gameplay cue tracks', () => {
    const score = getTutorialTranceScore();
    const compiled = compileScore(score);

    expect(compiled.events.length).toBeGreaterThan(300);
    expect(Number.isFinite(compiled.totalDurationSec) && compiled.totalDurationSec > 0).toBe(true);
    for (const event of compiled.events) {
      expect(Number.isFinite(event.startBeat) && event.startBeat >= 0).toBe(true);
      expect(Number.isFinite(event.durationBeats) && event.durationBeats >= 0).toBe(true);
    }

    const trackIds = new Set(compiled.events.map((event) => event.trackId));
    for (const id of ['tutorial-tap', 'tutorial-touch', 'tutorial-slide']) {
      expect(trackIds.has(id), `missing tutorial cue track ${id}`).toBe(true);
    }
  });

  it('keeps scheduling the fallback score after its loop boundary', () => {
    const extCtx = new MockAudioContext();
    extCtx.currentTime = 0;
    const extTarget = new MockGainNode();
    const sb = new Soundbank();
    const reader = new ScoreReader(sb);
    const times: number[] = [];
    const triggerSpy = vi.spyOn(sb, 'trigger').mockImplementation((_voice, params) => {
      times.push(params.time);
    });

    reader.startAtChartTime(
      extCtx as unknown as AudioContext,
      extTarget as unknown as GainNode,
      getFallbackScore(120),
      0,
      0,
      1,
      true,
    );
    extCtx.currentTime = 7.95;
    vi.advanceTimersByTime(50);
    extCtx.currentTime = 8.05;
    vi.advanceTimersByTime(50);

    expect(times.some((time) => time >= 8)).toBe(true);
    triggerSpy.mockRestore();
    reader.stop();
    reader.dispose();
    sb.dispose();
  });

  it('preserves beat-0 intro notes in ScoreReader.startAtChartTime when startAudioSec > 0 and leadInSec > 0 (negative userAudioOffset)', () => {
    const extCtx = new MockAudioContext();
    extCtx.currentTime = 1.0;
    const extTarget = new MockGainNode();
    const sb = new Soundbank();
    const reader = new ScoreReader(sb);

    const introScore: ScoreFile = {
      formatVersion: '1.0',
      meta: {
        title: 'Intro Offset Test',
        subtitle: 'Unit Test',
        composer: 'Verifier',
        bpm: 120, // 0.5s per beat
        timeSignature: [4, 4],
        keySignature: 'C',
        totalBars: 1,
        theme: 'test',
      },
      sections: [{ id: 's1', name: 'S1', zhName: 'S1', startBar: 1, endBar: 1, description: 'test' }],
      patterns: {
        lead: {
          id: 'lead',
          bars: 1,
          notes: [
            { beat: 0, note: 'A4', duration: '4n', velocity: 0.9 },
            { beat: 1, note: 'C5', duration: '4n', velocity: 0.85 },
          ],
        },
      },
      tracks: [{ id: 't1', name: 'Lead', voice: 'glassBell', arrangements: [{ bar: 1, pattern: 'lead' }] }],
    };

    const triggered: Array<{ frequency: number; time: number }> = [];
    const triggerSpy = vi.spyOn(sb, 'trigger').mockImplementation((_voice, params) => {
      triggered.push({ frequency: params.frequency, time: params.time });
    });

    // Simulate userAudioOffset = -0.25s with leadInSec = 1.5s => startAudioSec = 0.25, baseStart = 1.0 + 1.5 - 0.25 = 2.25 >= now
    reader.startAtChartTime(
      extCtx as unknown as AudioContext,
      extTarget as unknown as GainNode,
      introScore,
      0.25,
      1.5,
      1.0,
    );

    // Advance ctx.currentTime into lookahead range of beat-0 (2.25s)
    extCtx.currentTime = 2.15;
    vi.advanceTimersByTime(30);
    reader.stop();

    // Beat-0 A4 (440 Hz) MUST NOT be skipped and must be scheduled at baseStart = 2.25s
    expect(triggered.length).toBeGreaterThanOrEqual(1);
    expect(triggered[0].frequency).toBeCloseTo(440, 1);
    expect(triggered[0].time).toBeCloseTo(2.25, 4);

    triggerSpy.mockRestore();
    reader.dispose();
    sb.dispose();
  });

  it('defaults AudioManager synthQuality to chiptune and switches live to full', () => {
    const am = new AudioManager();
    expect(am.getSynthQuality()).toBe('chiptune');
    am.setSynthesizedTrack(118, 'neon-cyberspace');
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getActiveBuffer()).toBeNull();

    am.setSynthQuality('full');
    expect(am.getSynthQuality()).toBe('full');
    am.setSynthQuality('chiptune');
    expect(am.getSynthQuality()).toBe('chiptune');
    am.dispose();
  });

  it('resolves tutorial score across embedded alias, synthScoreId, title, and catalog entry (P0-3)', () => {
    expect(BUILTIN_SCORE_ENTRIES.map((e) => e.id)).toContain('tutorial-trance');
    const byId = getScoreByIdOrTitle('tutorial-trance');
    expect(byId).toBeDefined();
    expect(getScoreByIdOrTitle('tutorial')).toBe(byId);
    expect(getScoreByIdOrTitle('Poluxis Tutorial')).toBe(byId);
    expect(getScoreCatalogEntry('tutorial')?.score).toBe(byId);
    expect(getScoreCatalogEntry('Poluxis Tutorial')?.score).toBe(byId);
    expect(getScoreCatalogEntry('tutorial-trance')?.id).toBe('tutorial-trance');
  });

  it('loads .lms1 files and URLs as first-class audio sources without populating bgmBuffer (Route B)', async () => {
    const lms1Sample = [
      '#LMS1',
      'M|1.0|Imported Synth|-|-|12800|4/4|-|2|Imported Synth|imported-synth',
      'S|main|-|-|1|2|-',
      'P|lead|2|-',
      'n|0|C4|4n|100|0|-',
      'T|t1|Lead|neonLead|-',
      'A|1|lead|-|-|-|-',
    ].join('\n');

    const am = new AudioManager();
    const lmsFile = new File([lms1Sample], 'custom.lms1', { type: 'text/x-lms1' });
    await am.loadAudioFile(lmsFile);
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getBgmBuffer()).toBeNull();
    expect(am.getActiveURL()).toBeNull();

    const bytes = new TextEncoder().encode(lms1Sample);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => bytes.buffer.slice(0),
    }));
    (globalThis as Record<string, unknown>).fetch = fetchMock;

    await am.loadAudioURL('blob:idb-lms1-track', true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(am.hasNeonSynthScore()).toBe(true);
    expect(am.getBgmBuffer()).toBeNull();
    expect(am.getActiveURL()).toBe('blob:idb-lms1-track');

    // Second load of the same URL hits scoreCache without re-fetching
    await am.loadAudioURL('blob:idb-lms1-track', true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    am.dispose();
  });

  it('tracks hasFiniteSynthBgm and waits for synth release/reverb tail before firing onBgmEnded', () => {
    const am = new AudioManager();

    // Built-in finite synth score vs looping fallback/calibration
    am.setSynthesizedTrack(118, 'neon-cyberspace');
    expect(am.hasFiniteSynthBgm()).toBe(true);

    am.setSynthesizedTrack(120);
    expect(am.hasFiniteSynthBgm()).toBe(false);

    am.setCalibrationTrack(100);
    expect(am.hasFiniteSynthBgm()).toBe(false);

    // Finite synth track waits for tail (0.6s in chiptune, 1.6s in full) after ScoreReader ends
    am.setSynthesizedTrack(118, 'neon-cyberspace');
    am.setSynthQuality('full');
    const endedCb = vi.fn();
    am.setOnBgmEnded(endedCb);
    am.play(0, 0);

    const extCtx = (am as unknown as { ctx: MockAudioContext }).ctx;
    const dur = am.getNeonSynthDuration();
    expect(dur).toBeGreaterThan(0);

    // Advance AudioContext past score end (anchor ~ currentTime + 0.03) -> starts 1.6s tail timer
    extCtx.currentTime = extCtx.currentTime + dur + 0.2;
    vi.advanceTimersByTime(40);
    expect(endedCb).not.toHaveBeenCalled();
    expect(am.isRunning()).toBe(true);

    // Still waiting before 1.6s tail completes
    vi.advanceTimersByTime(1400);
    expect(endedCb).not.toHaveBeenCalled();
    expect(am.isRunning()).toBe(true);

    // Fires after 1.6s tail finishes
    vi.advanceTimersByTime(250);
    expect(endedCb).toHaveBeenCalledTimes(1);
    expect(am.isRunning()).toBe(false);

    // stop() during tail cancels pending onBgmEnded
    am.setSynthQuality('chiptune');
    am.play(0, 0);
    extCtx.currentTime = extCtx.currentTime + dur + 0.2;
    vi.advanceTimersByTime(40);
    expect(endedCb).toHaveBeenCalledTimes(1);
    am.stop();
    vi.advanceTimersByTime(700);
    expect(endedCb).toHaveBeenCalledTimes(1);

    am.dispose();
  });

  it('preserves onended -> onBgmEnded across seek() and nudgeAudio() on PCM buffer tracks', async () => {
    const am = new AudioManager();
    const endedCb = vi.fn();
    am.setOnBgmEnded(endedCb);
    am.setCompatMode(true);

    const buf = new MockAudioBuffer(2, 44100 * 10, 44100) as MockAudioBuffer & { duration: number };
    buf.duration = 10;
    const g = globalThis as unknown as { fetch: ReturnType<typeof vi.fn> };
    g.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => new ArrayBuffer(16),
    }));
    // Inject decoded buffer via MockAudioContext.decodeAudioData
    am.init();
    const extCtx = (am as unknown as { ctx: MockAudioContext }).ctx;
    extCtx.decodeAudioData = vi.fn(async () => buf);
    await am.loadAudioURL('https://example.com/test.mp3', true);

    am.play(0, 0);
    const src1 = extCtx.createdBufferSources.at(-1)!;
    expect(typeof src1.onended).toBe('function');

    // seek() replaces bgmSource; old source's onended must be ignored, new source must fire endedCb
    am.seek(3);
    const src2 = extCtx.createdBufferSources.at(-1)!;
    expect(src2).not.toBe(src1);
    expect(typeof src2.onended).toBe('function');
    src1.onended?.();
    expect(endedCb).not.toHaveBeenCalled();

    // nudgeAudio() replaces bgmSource; old source's onended ignored, new source fires endedCb
    am.nudgeAudio(5);
    const src3 = extCtx.createdBufferSources.at(-1)!;
    expect(src3).not.toBe(src2);
    expect(typeof src3.onended).toBe('function');
    src2.onended?.();
    expect(endedCb).not.toHaveBeenCalled();

    src3.onended?.();
    expect(endedCb).toHaveBeenCalledTimes(1);
    expect(am.isRunning()).toBe(false);

    am.dispose();
  });
});
