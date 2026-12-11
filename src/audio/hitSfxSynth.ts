import {
  HIT_VOICE_DURATIONS,
  triggerHitVoice,
  type HitVoiceKind,
} from './neonsynth/soundbank/hitVoices';

export type HitSfxKind = HitVoiceKind;

type OfflineAudioContextCtor = typeof OfflineAudioContext;

/**
 * 用 OfflineAudioContext 预渲染一次命中/UI 音效。
 *
 * 音色构造放在 neonsynth/soundbank/hitVoices.ts 中，这里只负责离线渲染，
 * 避免每次命中都现场搭节点图。Promise 回填由调用方 onReady 决定，便于复用
 * 现有缓冲缓存。
 */
/** 轻度瞬态削波限幅到 [-1, 1]，确保高响度打击音输出标准幅值且不爆音。 */
function clampBufferInPlace(buffer: AudioBuffer): AudioBuffer {
  if (typeof buffer.getChannelData !== 'function' || !buffer.numberOfChannels) {
    return buffer;
  }
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const s = data[i];
      if (s > 1) data[i] = 1;
      else if (s < -1) data[i] = -1;
    }
  }
  return buffer;
}

export function renderHitSfx(
  kind: HitSfxKind,
  sampleRate: number,
  OAC: OfflineAudioContextCtor,
  onReady: (buffer: AudioBuffer) => void,
): void {
  try {
    const duration = HIT_VOICE_DURATIONS[kind];
    const off = new OAC(1, Math.ceil(sampleRate * duration), sampleRate);
    const out = off.createGain();
    // 各音色相对响度由 hitVoices.ts 的 outputGain 统一标定，预渲染与实时兜底保持一致。
    out.gain.value = 1;
    out.connect(off.destination);

    triggerHitVoice(kind, off, out, 0);

    const buffer = off.startRendering();
    if (typeof (buffer as Promise<AudioBuffer>)?.then === 'function') {
      (buffer as Promise<AudioBuffer>)
        .then((resolved) => { if (resolved) onReady(clampBufferInPlace(resolved)); })
        .catch(() => {});
      return;
    }
    if (buffer) onReady(clampBufferInPlace(buffer as unknown as AudioBuffer));
  } catch {
    // ignore pre-render errors; live oscillator fallback remains active.
  }
}
