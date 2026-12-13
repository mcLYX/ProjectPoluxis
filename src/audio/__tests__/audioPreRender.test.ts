import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 皮肤音效的文件读取走 IndexedDB（skinStore），单测里整体替身即可。
vi.mock('../../data/skinStore', () => ({
  getSkinSoundBlob: vi.fn(),
}));

import { AudioManager } from '../AudioManager';
import { getSkinSoundBlob } from '../../data/skinStore';

/** 内置合成兜底 buffer（OfflineAudioContext.startRendering 的结果）。 */
const fakeBuiltinBuffer = { duration: 0.1, sampleRate: 44100, kind: 'builtin' } as unknown as AudioBuffer;
/** 皮肤包解码出来的 buffer（与内置兜底可区分）。 */
const fakeSkinBuffer = { duration: 0.2, sampleRate: 44100, kind: 'skin' } as unknown as AudioBuffer;

const getSkinSoundBlobMock = vi.mocked(getSkinSoundBlob);

/** 当前 ctx.decodeAudioData 的行为（按字节数区分候选，便于测「第一个失败」）。 */
let decodeImpl: (bytes: ArrayBuffer) => Promise<AudioBuffer>;
let decodeCalls = 0;
let fetchSpy: ReturnType<typeof vi.fn>;

/** 最小可用的 WebAudio 节点桩：同时兼容 gain / filter / oscillator / source。 */
function makeNode() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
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
  };
}

/** 伪 Blob：只需要 arrayBuffer()，字节数用于区分不同候选。 */
function fakeBlobOf(size: number): Blob {
  return { arrayBuffer: async () => new ArrayBuffer(size) } as unknown as Blob;
}

/** 异步链路（动态 import → blob → decode → 回填）走完所需的最小刷新。
 *  动态 import 可能落在宏任务上，所以多轮 微任务 + 宏任务 交替刷新。 */
async function flushAsync(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** 只提供 OfflineAudioContext：用于纯预渲染用例（不涉及 init / ctx）。 */
function stubOfflineOnly(): void {
  class FakeOfflineAudioContext {
    destination = {};
    createGain = vi.fn(() => makeNode());
    createOscillator = vi.fn(() => makeNode());
    createBufferSource = vi.fn(() => makeNode());
    createBiquadFilter = vi.fn(() => makeNode());
    createBuffer = vi.fn((_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    }));
    startRendering = vi.fn(() => Promise.resolve(fakeBuiltinBuffer));
  }
  vi.stubGlobal('window', { OfflineAudioContext: FakeOfflineAudioContext });
}

/** 完整环境：AudioContext（init 用）+ OfflineAudioContext（预渲染用）+ fetch spy。 */
function stubAudioEnv(): void {
  stubOfflineOnly();
  const offline = (window as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext;

  class FakeAudioContext {
    state = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = {};
    createGain = vi.fn(() => makeNode());
    createBiquadFilter = vi.fn(() => makeNode());
    /** 频谱分析在单测里不需要：init() 有 try/catch 降级路径。 */
    createAnalyser = vi.fn(() => {
      throw new Error('analyser not supported in test');
    });
    createBufferSource = vi.fn(() => makeNode());
    decodeAudioData = (
      bytes: ArrayBuffer,
      ok?: (buffer: AudioBuffer) => void,
      bad?: (err?: unknown) => void,
    ): Promise<AudioBuffer> => {
      decodeCalls += 1;
      const promise = decodeImpl(bytes);
      promise.then(
        (buffer) => ok?.(buffer),
        (err) => bad?.(err),
      );
      return promise;
    };
    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => Promise.resolve());
  }

  vi.stubGlobal('window', { AudioContext: FakeAudioContext, OfflineAudioContext: offline });
  vi.stubGlobal('fetch', fetchSpy);
}

function priv(am: AudioManager) {
  return am as unknown as {
    builtinHitBuffers: Partial<Record<'tap' | 'touch' | 'slide', AudioBuffer>>;
    skinHitBuffers: Partial<Record<'tap' | 'touch' | 'slide', AudioBuffer>>;
    hitSoundBuffers: Partial<Record<'tap' | 'touch' | 'slide', AudioBuffer>>;
    skinSoundBufferCache: Map<string, AudioBuffer>;
    uiSoundBuffer: AudioBuffer | null;
    preRenderHitSounds: () => void;
  };
}

describe('AudioManager hit sounds', () => {
  beforeEach(() => {
    decodeCalls = 0;
    decodeImpl = () => Promise.resolve(fakeSkinBuffer);
    fetchSpy = vi.fn(() => {
      throw new Error('不应发起网络请求（/sounds 已移除）');
    });
    getSkinSoundBlobMock.mockReset();
    getSkinSoundBlobMock.mockResolvedValue(fakeBlobOf(8));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('正确回填异步 OfflineAudioContext.startRendering() 返回的 AudioBuffer', async () => {
    stubOfflineOnly();
    const am = new AudioManager();
    priv(am).preRenderHitSounds();

    await flushAsync();

    const view = priv(am);
    expect(view.builtinHitBuffers.tap).toBe(fakeBuiltinBuffer);
    expect(view.builtinHitBuffers.touch).toBe(fakeBuiltinBuffer);
    expect(view.builtinHitBuffers.slide).toBe(fakeBuiltinBuffer);
    expect(view.uiSoundBuffer).toBe(fakeBuiltinBuffer);
    // 没有皮肤音效时，当前生效 buffer 就是内置合成音。
    expect(view.hitSoundBuffers.tap).toBe(fakeBuiltinBuffer);
    expect(view.hitSoundBuffers.touch).toBe(fakeBuiltinBuffer);
    expect(view.hitSoundBuffers.slide).toBe(fakeBuiltinBuffer);
  });

  it('init() 直接使用合成兜底，不再 fetch /sounds', async () => {
    stubAudioEnv();
    const am = new AudioManager();
    am.init();

    await flushAsync();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeBuiltinBuffer);
    expect(priv(am).hitSoundBuffers.touch).toBe(fakeBuiltinBuffer);
    expect(priv(am).hitSoundBuffers.slide).toBe(fakeBuiltinBuffer);
    expect(priv(am).uiSoundBuffer).toBe(fakeBuiltinBuffer);
  });

  it('setSkinSoundCandidates 用皮肤音效覆盖 tap/touch/slide，但不覆盖 ui', async () => {
    stubAudioEnv();
    const am = new AudioManager();
    am.init();
    await flushAsync();

    am.setSkinSoundCandidates({ tap: ['idb://tap'], slide: ['idb://slide'] });
    await flushAsync();

    const view = priv(am);
    expect(view.hitSoundBuffers.tap).toBe(fakeSkinBuffer);
    expect(view.hitSoundBuffers.slide).toBe(fakeSkinBuffer);
    // 未提供皮肤音效的槽位继续用内置兜底。
    expect(view.hitSoundBuffers.touch).toBe(fakeBuiltinBuffer);
    // ui 永远来自合成器 plink。
    expect(view.uiSoundBuffer).toBe(fakeBuiltinBuffer);
    expect(view.skinHitBuffers.touch).toBeUndefined();

    // 同一 ref 再次设置走解码缓存，不重复 decodeAudioData。
    const before = decodeCalls;
    am.setSkinSoundCandidates({ tap: ['idb://tap'], slide: ['idb://slide'] });
    await flushAsync();
    expect(decodeCalls).toBe(before);
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeSkinBuffer);
  });

  it('候选按优先级尝试：读取缺失 / 解码失败会继续下一个', async () => {
    stubAudioEnv();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // idb://missing 读不到文件；idb://broken 解不出来；idb://good 正常。
    getSkinSoundBlobMock.mockImplementation(async (ref: string) => {
      if (ref === 'idb://missing') return null;
      return fakeBlobOf(ref === 'idb://broken' ? 4 : 8);
    });
    decodeImpl = async (bytes) => {
      if (bytes.byteLength === 4) throw new Error('decode failed');
      return fakeSkinBuffer;
    };

    const am = new AudioManager();
    am.init();
    await flushAsync();

    am.setSkinSoundCandidates({ tap: ['idb://missing', 'idb://broken', 'idb://good'] });
    await flushAsync();

    expect(priv(am).hitSoundBuffers.tap).toBe(fakeSkinBuffer);
    expect(getSkinSoundBlobMock).toHaveBeenCalledWith('idb://missing');
    expect(getSkinSoundBlobMock).toHaveBeenCalledWith('idb://broken');
    // 失败路径必须留有痕迹（不静默吞错）。
    expect(warnSpy).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('空候选或全部候选失败时回退内置合成音', async () => {
    stubAudioEnv();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const am = new AudioManager();
    am.init();
    await flushAsync();

    // 先成功应用皮肤音效。
    am.setSkinSoundCandidates({ tap: ['idb://tap'] });
    await flushAsync();
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeSkinBuffer);

    // 清空候选 → 立即回退内置兜底。
    am.setSkinSoundCandidates({});
    await flushAsync();
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeBuiltinBuffer);

    // 全部候选解码失败 → 同样回退内置兜底。
    getSkinSoundBlobMock.mockResolvedValue(fakeBlobOf(4));
    decodeImpl = async () => {
      throw new Error('decode failed');
    };
    am.setSkinSoundCandidates({ tap: ['idb://broken'] });
    await flushAsync();
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeBuiltinBuffer);
  });

  it('快速切换候选时只让最后一次生效', async () => {
    stubAudioEnv();
    const slowBuffer = { duration: 0.3, sampleRate: 44100, kind: 'slow' } as unknown as AudioBuffer;
    const fastBuffer = { duration: 0.4, sampleRate: 44100, kind: 'fast' } as unknown as AudioBuffer;
    let resolveSlow: ((buffer: AudioBuffer) => void) | undefined;
    getSkinSoundBlobMock.mockImplementation(async (ref: string) =>
      fakeBlobOf(ref === 'idb://slow' ? 4 : 8),
    );
    decodeImpl = (bytes) =>
      bytes.byteLength === 4
        ? new Promise<AudioBuffer>((resolve) => {
            resolveSlow = resolve;
          })
        : Promise.resolve(fastBuffer);

    const am = new AudioManager();
    am.init();
    await flushAsync();

    am.setSkinSoundCandidates({ tap: ['idb://slow'] });
    await flushAsync();
    // 慢候选还没解码完，此时应仍是内置兜底。
    expect(priv(am).hitSoundBuffers.tap).toBe(fakeBuiltinBuffer);

    am.setSkinSoundCandidates({ tap: ['idb://fast'] });
    await flushAsync();
    expect(priv(am).hitSoundBuffers.tap).toBe(fastBuffer);

    // 过期候选迟到完成，不得覆盖当前生效 buffer。
    resolveSlow?.(slowBuffer);
    await flushAsync();
    expect(priv(am).hitSoundBuffers.tap).toBe(fastBuffer);
  });
});
