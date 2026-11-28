export type BaseVoiceId =
  | 'cyberKick'
  | 'gatedSnare'
  | 'neonHat'
  | 'pulseBass'
  | 'cyberArp'
  | 'holoPad'
  | 'neonLead'
  | 'glassBell'
  | 'cyberRiser';

export type GlitchVoiceId =
  | 'subReese'
  | 'glitchStutter'
  | 'industrialClang'
  | 'crystalChoir'
  | 'acidScream';

export type VoiceId = BaseVoiceId | GlitchVoiceId;

export type InstrumentCategory = 'drums' | 'bass' | 'synth' | 'fx';

export interface VoiceTriggerParams {
  time: number;
  frequency: number;
  duration: number;
  velocity: number;
  pan?: number;
  variant?: string;
}

export interface AudioBusTargets {
  dry: AudioNode;
  reverbSend: AudioNode;
  delaySend: AudioNode;
  noiseBuffer: AudioBuffer;
}

export interface InstrumentDefinition<TId extends VoiceId = VoiceId> {
  id: TId;
  name: string;
  zhName: string;
  category: InstrumentCategory;
  topology: string;
  description: string;
  defaultGain: number;
  accentColor: string;
  auditionNotes: Array<{ label: string; note: string; duration?: number; variant?: string }>;
  trigger: (ctx: AudioContext, bus: AudioBusTargets, params: VoiceTriggerParams) => void;
}

export interface ChannelState {
  gain: number;
  muted: boolean;
  solo: boolean;
}
