import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '../AudioManager';

describe('AudioManager.preRenderHitSounds', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('正确回填异步 OfflineAudioContext.startRendering() 返回的 AudioBuffer', async () => {
    const fakeRendered = { duration: 0.1, sampleRate: 44100 } as unknown as AudioBuffer;
    const makeNode = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      frequency: {
        value: 440,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      },
      Q: { value: 1 },
      type: 'sine',
      buffer: null as AudioBuffer | null,
    });

    class FakeOfflineAudioContext {
      destination = {};
      createGain = vi.fn(() => makeNode());
      createOscillator = vi.fn(() => makeNode());
      createBufferSource = vi.fn(() => makeNode());
      createBiquadFilter = vi.fn(() => makeNode());
      createBuffer = vi.fn((_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      startRendering = vi.fn(() => Promise.resolve(fakeRendered));
    }

    vi.stubGlobal('window', {
      OfflineAudioContext: FakeOfflineAudioContext,
    });

    const am = new AudioManager();
    (am as unknown as { preRenderHitSounds: () => void }).preRenderHitSounds();

    await Promise.resolve();
    await Promise.resolve();

    const priv = am as unknown as {
      hitSoundBuffers: Partial<Record<'tap' | 'touch' | 'slide', AudioBuffer>>;
      uiSoundBuffer: AudioBuffer | null;
    };
    expect(priv.hitSoundBuffers.tap).toBe(fakeRendered);
    expect(priv.hitSoundBuffers.touch).toBe(fakeRendered);
    expect(priv.hitSoundBuffers.slide).toBe(fakeRendered);
    expect(priv.uiSoundBuffer).toBe(fakeRendered);
  });
});
