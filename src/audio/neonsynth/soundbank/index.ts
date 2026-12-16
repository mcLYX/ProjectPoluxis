import { CHIPTUNE_VOICE_TRIGGERS } from './chiptuneVoices';
import { createMasterEffectsChain, createNoiseBuffer, MasterEffectsChain } from './effects';
import { INSTRUMENT_LIBRARY, VOICE_IDS } from './instruments';
import {
  AudioBusTargets,
  ChannelState,
  InstrumentDefinition,
  VoiceId,
  VoiceTriggerParams,
} from './types';

export type {
  AudioBusTargets,
  BaseVoiceId,
  ChannelState,
  GlitchVoiceId,
  InstrumentCategory,
  InstrumentDefinition,
  VoiceId,
  VoiceTriggerParams,
} from './types';
export {
  BASE_INSTRUMENT_LIBRARY,
  BASE_VOICE_IDS,
  INSTRUMENT_LIBRARY,
  VOICE_IDS,
} from './instruments';

interface ChannelStripNodes {
  dry: GainNode;
  reverb: GainNode;
  delay: GainNode;
}

export type SoundbankRenderMode = 'full' | 'chiptune';

export interface SoundbankOptions {
  context?: AudioContext;
  targetNode?: AudioNode;
  bpm?: number;
  /** Render mode ('full' | 'chiptune'). Defaults to 'full'. */
  renderMode?: SoundbankRenderMode;
}

export class Soundbank {
  private ctx: AudioContext | null = null;
  private ownsContext = true;
  private externalTarget: AudioNode | null = null;
  private master: MasterEffectsChain | null = null;
  private channelStrips = new Map<VoiceId, ChannelStripNodes>();
  private channelBusTargets = new Map<VoiceId, AudioBusTargets>();
  private channelStates = new Map<VoiceId, ChannelState>();
  private anySolo = false;
  private masterVolume = 0.82;
  private currentBpm = 118;
  private renderMode: SoundbankRenderMode = 'full';

  constructor(options?: SoundbankOptions) {
    if (options?.bpm && Number.isFinite(options.bpm)) {
      this.currentBpm = options.bpm;
    }
    this.renderMode = options?.renderMode ?? 'full';
    for (const id of VOICE_IDS) {
      this.channelStates.set(id, {
        gain: INSTRUMENT_LIBRARY[id].defaultGain,
        muted: false,
        solo: false,
      });
    }
    if (options?.context && options?.targetNode) {
      this.attachExternalContext(options.context, options.targetNode);
    }
  }

  private createEffectsForMode(ctx: AudioContext, targetNode?: AudioNode): MasterEffectsChain {
    if (this.renderMode === 'chiptune') {
      const dryBus = ctx.createGain();
      dryBus.gain.value = 1.0;
      const reverbSendBus = ctx.createGain();
      reverbSendBus.gain.value = 1.0;
      const delaySendBus = ctx.createGain();
      delaySendBus.gain.value = 1.0;
      const masterGain = ctx.createGain();
      masterGain.gain.value = Math.max(0, Math.min(1.5, this.masterVolume * 1.18));
      let currentTarget: AudioNode = targetNode ?? ctx.destination;
      dryBus.connect(masterGain);
      reverbSendBus.connect(masterGain);
      delaySendBus.connect(masterGain);
      masterGain.connect(currentTarget);
      const noiseBuffer = createNoiseBuffer(ctx, 0.5);
      return {
        dryBus,
        reverbSendBus,
        delaySendBus,
        masterGain,
        analyser: null,
        getOrCreateAnalyser: () => null,
        noiseBuffer,
        syncTempo: () => {},
        setMasterVolume: (vol: number, immediate = false) => {
          const g = Math.max(0, Math.min(1.5, (Number.isFinite(vol) ? vol : 0.82) * 1.18));
          if (immediate || ctx.currentTime === 0) masterGain.gain.value = g;
          else masterGain.gain.setTargetAtTime(g, ctx.currentTime, 0.02);
        },
        setOutputTarget: (next: AudioNode) => {
          if (next === currentTarget) return;
          try { masterGain.disconnect(currentTarget); } catch { /* ignore */ }
          currentTarget = next;
          masterGain.connect(currentTarget);
        },
        disconnect: () => {
          for (const n of [dryBus, reverbSendBus, delaySendBus, masterGain]) {
            try { n.disconnect(); } catch { /* ignore */ }
          }
        },
      };
    }
    return createMasterEffectsChain(ctx, this.currentBpm, targetNode);
  }

  public setRenderMode(mode: SoundbankRenderMode): void {
    if (this.renderMode === mode) return;
    this.renderMode = mode;
    if (this.ctx) {
      const prevTarget = this.externalTarget ?? undefined;
      for (const strip of this.channelStrips.values()) {
        for (const g of [strip.dry, strip.reverb, strip.delay]) {
          try { g.disconnect(); } catch { /* ignore */ }
        }
      }
      this.channelStrips.clear();
      this.master?.disconnect();
      this.master = this.createEffectsForMode(this.ctx, prevTarget);
      this.master.setMasterVolume(this.masterVolume, true);
      this.rebuildChannelStrips();
    }
  }

  public getRenderMode(): SoundbankRenderMode {
    return this.renderMode;
  }

  /**
   * Attaches the Soundbank to an externally owned AudioContext and routes its
   * master output into `targetNode` (instead of `ctx.destination`).
   * Calling `dispose()` or `disconnectExternal()` will never close an
   * externally attached AudioContext.
   */
  public attachExternalContext(ctx: AudioContext, targetNode: AudioNode): AudioContext {
    if (this.ctx === ctx && !this.ownsContext && this.master) {
      this.externalTarget = targetNode;
      this.master.setOutputTarget(targetNode);
      if (this.channelStrips.size === 0) {
        this.rebuildChannelStrips();
      }
      return ctx;
    }

    this.teardownGraph(this.ownsContext);

    this.ctx = ctx;
    this.ownsContext = false;
    this.externalTarget = targetNode;
    this.master = this.createEffectsForMode(this.ctx, targetNode);
    this.master.setMasterVolume(this.masterVolume, true);
    this.rebuildChannelStrips();

    if (
      !('startRendering' in this.ctx) &&
      this.ctx.state === 'suspended' &&
      typeof this.ctx.resume === 'function'
    ) {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isExternalContext(): boolean {
    return !this.ownsContext && this.ctx !== null;
  }

  public getExternalTarget(): AudioNode | null {
    return this.externalTarget;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const globalObj = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = globalObj.AudioContext || globalObj.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('AudioContext is not available in this environment');
      }
      this.ctx = new AudioCtx();
      this.ownsContext = true;
      this.externalTarget = null;
      this.master = this.createEffectsForMode(this.ctx);
      this.master.setMasterVolume(this.masterVolume);
      this.rebuildChannelStrips();
    }

    if (
      !('startRendering' in this.ctx) &&
      this.ctx.state === 'suspended' &&
      typeof this.ctx.resume === 'function'
    ) {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.master?.getOrCreateAnalyser() ?? null;
  }

  public getInstruments(): InstrumentDefinition[] {
    return VOICE_IDS.map((id) => INSTRUMENT_LIBRARY[id]);
  }

  public getInstrument(id: VoiceId): InstrumentDefinition {
    return INSTRUMENT_LIBRARY[id];
  }

  public getChannelState(id: VoiceId): ChannelState {
    return this.channelStates.get(id) ?? { gain: 0.8, muted: false, solo: false };
  }

  public getAllChannelStates(): Record<VoiceId, ChannelState> {
    const out = {} as Record<VoiceId, ChannelState>;
    for (const id of VOICE_IDS) {
      out[id] = { ...this.getChannelState(id) };
    }
    return out;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.master) {
      this.master.setMasterVolume(this.masterVolume);
    }
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public syncTempo(bpm: number, atTime?: number): void {
    if (Number.isFinite(bpm)) {
      this.currentBpm = bpm;
    }
    if (this.master) {
      this.master.syncTempo(this.currentBpm, atTime);
    }
  }

  public setChannelGain(id: VoiceId, gain: number): void {
    const state = this.getChannelState(id);
    this.channelStates.set(id, { ...state, gain: Math.max(0, Math.min(1.25, gain)) });
    this.applyChannelMix();
  }

  public toggleMute(id: VoiceId): void {
    const state = this.getChannelState(id);
    this.channelStates.set(id, { ...state, muted: !state.muted });
    this.applyChannelMix();
  }

  private refreshAnySolo(): void {
    let solo = false;
    for (const st of this.channelStates.values()) {
      if (st.solo) {
        solo = true;
        break;
      }
    }
    this.anySolo = solo;
  }

  public toggleSolo(id: VoiceId): void {
    const state = this.getChannelState(id);
    this.channelStates.set(id, { ...state, solo: !state.solo });
    this.refreshAnySolo();
    this.applyChannelMix();
  }

  public resetMixer(): void {
    for (const id of VOICE_IDS) {
      this.channelStates.set(id, {
        gain: INSTRUMENT_LIBRARY[id].defaultGain,
        muted: false,
        solo: false,
      });
    }
    this.anySolo = false;
    this.applyChannelMix();
  }

  public isVoiceAudible(id: VoiceId): boolean {
    const state = this.getChannelState(id);
    if (this.anySolo) {
      return state.solo && !state.muted;
    }
    return !state.muted;
  }

  /**
   * Immediately gates off and disconnects all current disposable per-voice channel
   * strip nodes, replacing them with fresh strips. Any already-scheduled future
   * oscillators/buffer sources wired to the previous session's strips are severed
   * from the master bus and cannot sound after stop/seek.
   */
  public silencePending(): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    for (const strip of this.channelStrips.values()) {
      for (const gainNode of [strip.dry, strip.reverb, strip.delay]) {
        try {
          gainNode.gain.cancelScheduledValues(now);
          gainNode.gain.setValueAtTime(0, now);
        } catch {
          /* ignore */
        }
        try {
          gainNode.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    }
    this.channelStrips.clear();
    this.rebuildChannelStrips();
  }

  private rebuildChannelStrips(): void {
    if (!this.ctx || !this.master) return;
    this.channelStrips.clear();
    this.channelBusTargets.clear();
    for (const id of VOICE_IDS) {
      const dry = this.ctx.createGain();
      const reverb = this.ctx.createGain();
      const delay = this.ctx.createGain();
      dry.connect(this.master.dryBus);
      reverb.connect(this.master.reverbSendBus);
      delay.connect(this.master.delaySendBus);
      this.channelStrips.set(id, { dry, reverb, delay });
      this.channelBusTargets.set(id, {
        dry,
        reverbSend: reverb,
        delaySend: delay,
        noiseBuffer: this.master.noiseBuffer,
      });
    }
    this.applyChannelMix(true);
  }

  private applyChannelMix(immediate = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const id of VOICE_IDS) {
      const strip = this.channelStrips.get(id);
      if (!strip) continue;
      const audible = this.isVoiceAudible(id);
      const target = audible ? this.getChannelState(id).gain : 0;
      if (immediate) {
        strip.dry.gain.value = target;
        strip.reverb.gain.value = target;
        strip.delay.gain.value = target;
      } else {
        strip.dry.gain.setTargetAtTime(target, now, 0.015);
        strip.reverb.gain.setTargetAtTime(target, now, 0.015);
        strip.delay.gain.setTargetAtTime(target, now, 0.015);
      }
    }
  }

  public trigger(voiceId: VoiceId, params: VoiceTriggerParams): void {
    const ctx = this.ensureContext();
    if (!this.master) return;
    if (!this.isVoiceAudible(voiceId)) return;

    const def = INSTRUMENT_LIBRARY[voiceId];
    const bus = this.channelBusTargets.get(voiceId);
    if (!def || !bus) return;

    if (this.renderMode === 'chiptune') {
      CHIPTUNE_VOICE_TRIGGERS[voiceId](ctx, bus, params);
    } else {
      def.trigger(ctx, bus, params);
    }
  }

  public audition(voiceId: VoiceId, frequency: number, duration = 0.5, variant?: string): void {
    const ctx = this.ensureContext();
    if (!this.master) return;
    const def = INSTRUMENT_LIBRARY[voiceId];
    if (!def) return;

    const auditionGain = ctx.createGain();
    const g = this.getChannelState(voiceId).gain || def.defaultGain;
    auditionGain.gain.value = g;
    auditionGain.connect(this.master.dryBus);

    const auditionRev = ctx.createGain();
    auditionRev.gain.value = g;
    auditionRev.connect(this.master.reverbSendBus);

    const auditionDel = ctx.createGain();
    auditionDel.gain.value = g;
    auditionDel.connect(this.master.delaySendBus);

    def.trigger(
      ctx,
      {
        dry: auditionGain,
        reverbSend: auditionRev,
        delaySend: auditionDel,
        noiseBuffer: this.master.noiseBuffer,
      },
      {
        time: ctx.currentTime + 0.01,
        frequency,
        duration,
        velocity: 0.9,
        variant,
      }
    );

    const cleanupDelayMs = Math.max(200, Math.ceil((duration + 2.5) * 1000));
    window.setTimeout(() => {
      try { auditionGain.disconnect(); } catch { /* ignore */ }
      try { auditionRev.disconnect(); } catch { /* ignore */ }
      try { auditionDel.disconnect(); } catch { /* ignore */ }
    }, cleanupDelayMs);
  }

  /**
   * Disconnects from an external AudioContext without closing it.
   */
  public disconnectExternal(): void {
    if (this.ownsContext) return;
    this.teardownGraph(false);
  }

  private teardownGraph(closeOwnedContext: boolean): void {
    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const strip of this.channelStrips.values()) {
        for (const gainNode of [strip.dry, strip.reverb, strip.delay]) {
          try {
            gainNode.gain.cancelScheduledValues(now);
            gainNode.gain.setValueAtTime(0, now);
            gainNode.disconnect();
          } catch {
            /* ignore */
          }
        }
      }
      this.channelStrips.clear();
      this.master?.disconnect();
      this.master = null;

      if (closeOwnedContext && this.ownsContext) {
        try {
          void this.ctx.close();
        } catch {
          /* ignore */
        }
      }
      this.ctx = null;
      this.externalTarget = null;
      this.ownsContext = true;
    }
  }

  public dispose(): void {
    this.teardownGraph(this.ownsContext);
  }
}
