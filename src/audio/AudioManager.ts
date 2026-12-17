import { NoteType, type HitSoundSlot } from '../types/game';
import type { SkinSoundCandidates } from '../data/skinComposer';
import { clamp } from '../utils/math';
import { readBodyWithProgress } from '../utils/bodyProgress';
import type { StoryboardMasterEffect } from '../types/storyboard';
import { Soundbank } from './neonsynth/soundbank';
import { getCompiledScore, ScoreReader, type ScoreFile } from './neonsynth/reader/ScoreReader';
import { getCalibrationScore, getFallbackScore, getScoreByIdOrTitle } from './neonsynth/scoreCatalog';
import { decodeLms1Score, isLms1Bytes, isLms1File } from '../utils/formatImport';
import { getSkinSoundBlob } from '../data/skinStore';
import { renderHitSfx } from './hitSfxSynth';
import { triggerHitVoice } from './neonsynth/soundbank/hitVoices';
import { isInputDebugEnabled, logInputDebug } from '../utils/inputDebug';

/** 主输出总效果的旁路默认值（= "什么都不做"）。 */
export const MASTER_EFFECT_RESET: Required<StoryboardMasterEffect> = {
  gain: 1,
  lowpassHz: 20000,
  highpassHz: 20,
  q: 1,
};

/** 频率下限（20Hz 以下人耳几乎无感，且 biquad 在极低频处数值不稳）。 */
const MIN_HZ = 20;
/** 频率上限：20kHz ≈ 无滤波（Nyquist 附近再高也没有可听的差别）。 */
const MAX_HZ = 20000;

/** 打击音槽位：tap / touch / slide。ui 点击音不属于皮肤音效范围（永远用内置 plink）。 */
const HIT_SLOTS: readonly HitSoundSlot[] = ['tap', 'touch', 'slide'];

/**
 * 纯函数（便于单测）：把故事板给的主输出效果裁剪到安全范围。
 *
 * - `gain` → 0~1（超过 1 交给宿主自己 clamp 到 0~1.5，避免把游戏直接静音到无声也
 *   不至于把用户音量顶爆）；
 * - 截止频率 → 20~20000（20000 视作旁路；低端夹到 20，滤掉基本没用的超低频）；
 * - `q` → 0.0001~30（Q 过高会自激振荡啸叫）。
 *
 * 非数值一律沿用 `prev`，并保证至少低通不高于高通（否则等于把频谱挖空成静音的
 * " 既不是低通也不是高通"状态，容易被误当成 bug）。
 */
export function clampMasterEffect(
  effect: StoryboardMasterEffect | null | undefined,
  prev: Required<StoryboardMasterEffect>,
): Required<StoryboardMasterEffect> {
  const out: Required<StoryboardMasterEffect> = { ...prev };
  if (!effect || typeof effect !== 'object') return out;
  if (typeof effect.gain === 'number' && Number.isFinite(effect.gain)) {
    out.gain = clamp(effect.gain, 0, 1);
  }
  if (typeof effect.lowpassHz === 'number' && Number.isFinite(effect.lowpassHz)) {
    out.lowpassHz = clamp(effect.lowpassHz, MIN_HZ, MAX_HZ);
  }
  if (typeof effect.highpassHz === 'number' && Number.isFinite(effect.highpassHz)) {
    out.highpassHz = clamp(effect.highpassHz, MIN_HZ, MAX_HZ);
  }
  if (typeof effect.q === 'number' && Number.isFinite(effect.q)) {
    out.q = clamp(effect.q, 0.0001, 30);
  }
  // 频率窗不能倒挂。
  if (out.highpassHz > out.lowpassHz) {
    const mid = (out.highpassHz + out.lowpassHz) / 2;
    out.highpassHz = mid;
    out.lowpassHz = mid;
  }
  return out;
}

/** 加载阶段上报：下载中（含已下/总长）或解码中。供 UI 显示
 *  「音频 42%」/「解码中」，避免网络慢时只有一个笼统的「加载中」。 */
export type AudioLoadPhase =
  | { phase: 'download'; loaded: number; total: number }
  | { phase: 'decode' };

export class AudioManager {
  private ctx: AudioContext | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmBuffer: AudioBuffer | null = null;
  /** 自然播完回调（不含 pause/stop/seek）。 */
  private bgmEndedCallback: (() => void) | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  /* §3.7 v3：主输出总效果链（故事板 api.audio.setMasterEffect 写入侧）。
     拓扑：masterGain → postFilter(lowpass|highpass) → postGain → destination。
     放在 masterGain **之后** 是为了"音乐 + 音效 + 打击音"作为一个整体被处理
     （故事板要的是"整个声场被介质吃掉"的效果）；analyser 仍旁路挂在 masterGain 上，
     保证 api.audio.levels() 读到的是**未被故事板改动**的原始频谱。 */
  private postFilter: BiquadFilterNode | null = null;
  private postGain: GainNode | null = null;
  /** 总效果的当前生效值（脏检查用：值未变则完全不碰音频参数）。 */
  private masterEffect: Required<StoryboardMasterEffect> = { ...MASTER_EFFECT_RESET };
  /** 表现层频谱分析节点（§3.7 v2：故事板 api.audio）。挂在主输出上做旁路，
   *  不接入 destination —— 纯观测，不改变任何音频路由与音量。 */
  private analyser: AnalyserNode | null = null;
  private spectrumBuf: Uint8Array | null = null;
  private readonly spectrumOut = { bass: 0, mid: 0, treble: 0, level: 0 };
  private musicVolume: number = 0.8;
  private effectVolume: number = 0.5;

  private startTime: number = 0;
  private pauseTime: number = 0;
  private isPlaying: boolean = false;
  private userAudioOffset: number = 0;
  private leadInTime: number = 0;
  // ====== 兼容模式（音频跟随谱面）=====
  // 背景：HarmonyOS ArkWeb 上 AudioContext.currentTime 可能停滞（音频输出停摆）
  // 但 rAF/渲染仍走。原架构谱面时钟完全绑定 ctx.currentTime，音频一停谱面跟着停。
  // 兼容模式把谱面时钟切到 performance.now() 锚定的墙钟，音频 buffer 仍由音频
  // 时钟驱动；App 周期检测偏差，超阈值时仅重建 buffer（nudgeAudio）让音频追谱面。
  // chartWallMs = 墙钟上 audio time 0 的时刻（play/seek/setPlaybackRate 重锚）。
  private compatMode: boolean = false;
  private chartWallMs: number = 0;
  /* 编辑器预览：音频播完后继续走静音谱面时间，并允许拖回音频区间重新出声。 */
  private editorSilentTail: boolean = false;
  /** 开启/关闭编辑器预览静音尾段（仅 editor 模式为 true）。 */
  public setEditorSilentTail(enabled: boolean): void {
    if (!enabled && this.editorSilentTail && this.isPlaying && !this.bgmSource) {
      this.pauseTime = this.getCurrentTime();
      this.stop();
    }
    this.editorSilentTail = enabled;
  }
  /** 开启/关闭兼容模式（外部设置项驱动）。 */
  public setCompatMode(enabled: boolean): void {
    this.compatMode = enabled;
  }
  public isCompatMode(): boolean {
    return this.compatMode;
  }
  /** 调试：仅 ?inputDebug=1 时记录音频状态转换，便于定位编辑器预览卡住。 */
  private logAudio(kind: string, extra: Record<string, unknown> = {}): void {
    if (!isInputDebugEnabled()) return;
    logInputDebug('audio-' + kind, {
      ctxState: this.ctx ? this.ctx.state : null,
      ctxTime: this.ctx ? this.ctx.currentTime : null,
      isPlaying: this.isPlaying,
      pauseTime: this.pauseTime,
      chartTime: this.getCurrentTime(),
      compatMode: this.compatMode,
      rate: this.playbackRate,
      hasUploaded: this.hasUploadedAudio,
      forceSynth: this.forceSynth,
      bufferDuration: this.bgmBuffer ? this.bgmBuffer.duration : null,
      hasBgmSource: !!this.bgmSource,
      ...extra,
    });
  }
  private audioCallStack(): string {
    try {
      return (new Error().stack || '').split('\n').slice(2, 6).join(' <- ');
    } catch {
      return '';
    }
  }
  public getAudioContextState(): string | null {
    return this.ctx ? this.ctx.state : null;
  }

  public suspendContext(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  /** 返回当前已加载的非合成器 BGM AudioBuffer（无真实音频时返回 null）。 */
  public getBgmBuffer(): AudioBuffer | null {
    return !this.forceSynth && this.hasUploadedAudio ? this.bgmBuffer : null;
  }
  private soundbank: Soundbank | null = null;
  private scoreReader: ScoreReader | null = null;
  private synthScore: ScoreFile | null = null;
  /** Fallback / generated scores are short loops; chart-backed scores are not. */
  private synthScoreLoops = false;
  private synthScoreDuration: number = 0;
  private synthQuality: 'chiptune' | 'full' = 'chiptune';
  private synthFadeTimers: number[] = [];
  private synthEndTimer: number | null = null;
  /** Editor-only playback rate multiplier (0.25x / 0.5x / 1x / 2x). 1 = normal.
   *  Applied directly to the AudioBufferSource (so the pitch shifts with speed —
   *  acceptable for a chart-making aid). The game clock (getCurrentTime) is also
   *  scaled by the same rate so notes scroll in lockstep with the audio. Reset to
   *  1 whenever a real game / play-test / editor-exit starts. */
  private playbackRate: number = 1;

  /** True = use uploaded audio buffer; false = procedural synth */
  private hasUploadedAudio: boolean = false;
  /** True = explicitly told to use synth (demo tracks) */
  private forceSynth: boolean = false;
  /** 单调递增的加载令牌，用于丢弃过期的音频加载结果（避免切到合成器后旧缓冲仍被应用） */
  private loadToken: number = 0;
  /** 已解码 AudioBuffer 的 URL 缓存（P1-3）。解码结果体积大，复用避免同一谱面往返重复解码；
   *  仅按 URL 作键，文件上传走一次性路径不进缓存。上限防止长会话/多谱面累积。
   *  注意：AudioBuffer 无 close() 方法，淘汰时只需从 Map 移除引用交由 GC 回收。 */
  private bufferCache = new Map<string, AudioBuffer>();
  private scoreCache = new Map<string, ScoreFile>();
  private inFlightUrlLoads = new Map<string, Promise<AudioBuffer>>();
  private static readonly BUFFER_CACHE_MAX = 4;
  /** 当前活动 BGM 缓冲（bgmBuffer）对应的音频 URL。null = 合成器曲目 / 上传文件 /
   *  尚未加载。调用方（如选歌界面）用它判断"活动缓冲是否就是目标曲目"，
   *  避免上一首残留的缓冲被误认为已就绪。 */
  private activeUrl: string | null = null;

  /** 内置（WebAudio 合成）兜底打击音：`preRenderHitSounds()` 用 NeonSynth 的
   *  tap / touch / slide 配方离线烘出，**永远不会**被皮肤音效覆盖 —— 皮肤解包
   *  失败 / 解码失败时它就是这一槽位的最终答案。
   *  （音效不再来自 /sounds：内置合成 + 可选皮肤包是仅有的两个来源。） */
  private builtinHitBuffers: Partial<Record<HitSoundSlot, AudioBuffer>> = {};
  /** 皮肤包解码成功的 buffer：存在则覆盖同槽位的内置兜底。 */
  private skinHitBuffers: Partial<Record<HitSoundSlot, AudioBuffer>> = {};
  /** **当前生效**的打击音 buffer —— `playHitSound()` 只读这里。
   *  逐槽位取值：`skinHitBuffers[slot] ?? builtinHitBuffers[slot]`（见
   *  `syncEffectiveHitBuffer`）。空槽位 = 连合成兜底都还没烘好，此时
   *  `playHitSound()` 走实时 `triggerHitVoice` 兜底。 */
  private hitSoundBuffers: Partial<Record<NoteType, AudioBuffer>> = {};
  /** UI 点击音：hitVoices 的 1240/1860Hz plink，从不从 /sounds 加载，
   *  也不接受皮肤覆盖（皮肤只提供 tap/touch/slide）。 */
  private uiSoundBuffer: AudioBuffer | null = null;
  /** 皮肤音效候选（每槽位按皮肤优先级排列的 `idb://` 引用）。
   *  允许在 `init()` 之前设置：ctx 就绪后由 `init()` 统一应用。 */
  private skinSoundCandidates: SkinSoundCandidates = {};
  /** 解码成功的皮肤 buffer，按 `idb://` ref 缓存 —— 来回切皮肤不必重复
   *  `decodeAudioData`。与 BGM 缓存同样的上限语义：超限只移除 Map 引用
   *  （AudioBuffer 没有 close()，交给 GC）。 */
  private skinSoundBufferCache = new Map<string, AudioBuffer>();
  private static readonly SKIN_SOUND_CACHE_MAX = 8;
  /** 候选版本号：快速连续切换皮肤时只让最后一次候选写入生效 buffer。 */
  private skinSoundToken = 0;
  public init() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      // 主输出总效果链：默认全旁路（低通 20k / 高通 20 / 增益 1），听感与旧拓扑一致。
      this.postFilter = this.ctx.createBiquadFilter();
      this.postFilter.type = 'lowpass';
      this.postFilter.frequency.value = MAX_HZ;
      this.postFilter.Q.value = this.masterEffect.q;
      this.postGain = this.ctx.createGain();
      this.postGain.gain.value = this.masterEffect.gain;
      this.masterGain.connect(this.postFilter);
      this.postFilter.connect(this.postGain);
      this.postGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.musicVolume;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.effectVolume;
      this.sfxGain.connect(this.masterGain);

      // 表现层频谱（故事板 / 可视化）：旁路挂在主输出上，不接 destination。
      // 失败（旧浏览器 / 受限上下文）时静默降级 —— getSpectrum() 返回全 0。
      try {
        const an = this.ctx.createAnalyser();
        an.fftSize = 1024;
        an.smoothingTimeConstant = 0.8;
        this.masterGain.connect(an);
        this.analyser = an;
      } catch {
        this.analyser = null;
      }

      // 打击音 / UI 音**全部**由 WebAudio 合成（neonsynth hitVoices 配方），
      // 不再请求 /sounds：预渲染同步调度 + 异步回填，兜底立即可用。
      this.preRenderHitSounds();
      // 皮肤包提供的 tap/touch/slide 音效在合成兜底之上异步覆盖；
      // 文件缺失 / 解码失败时该槽位保持内置兜底（见 applySkinSoundCandidates）。
      this.applySkinSoundCandidates();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  /** Resume the AudioContext (call after a user gesture on mobile). */
  public async resume(): Promise<void> {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public getActiveBuffer(): AudioBuffer | null {
    return this.bgmBuffer;
  }

  /** 注册 BGM 自然播放结束回调；pause/stop/seek 不触发。 */
  public setOnBgmEnded(cb: (() => void) | null): void {
    this.bgmEndedCallback = cb;
  }

  /** 当前活动 BGM 缓冲对应的 URL；null = 合成器 / 上传文件 / 未加载。 */
  public getActiveURL(): string | null {
    return this.activeUrl;
  }

  /** True when playback uses a real decoded audio file rather than the built-in
   *  procedural synthesizer — i.e. exactly the case in which there IS sample
   *  data to draw (the editor's waveform overlay keys off this). Mirrors the
   *  `useBuffer` test used by play()/seek() so the two can never disagree. */
  public isUsingRealAudio(): boolean {
    return !!(this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer);
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  /** 只读音频环境诊断快照（用于「设置 - 关于」；不会触发创建 AudioContext）。 */
  public getDiagnostics(): {
    webAudioSupported: boolean;
    contextState: AudioContextState | 'uninitialized' | 'unsupported';
    sampleRate: number | null;
    baseLatencyMs: number | null;
    outputLatencyMs: number | null;
  } {
    const hasWebAudio =
      typeof window !== 'undefined' &&
      Boolean(
        window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext,
      );
    const ctx = this.ctx;
    if (!ctx) {
      return {
        webAudioSupported: hasWebAudio,
        contextState: hasWebAudio ? 'uninitialized' : 'unsupported',
        sampleRate: null,
        baseLatencyMs: null,
        outputLatencyMs: null,
      };
    }
    const extCtx = ctx as AudioContext & { baseLatency?: number; outputLatency?: number };
    const toMs = (sec: unknown): number | null =>
      typeof sec === 'number' && Number.isFinite(sec) && sec >= 0 ? Math.round(sec * 1000 * 10) / 10 : null;
    return {
      webAudioSupported: true,
      contextState: ctx.state,
      sampleRate: Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : null,
      baseLatencyMs: toMs(extCtx.baseLatency),
      outputLatencyMs: toMs(extCtx.outputLatency),
    };
  }

  /**
   * 实时频谱能量（0~1），供**表现层**使用（§3.7 v2 故事板 `api.audio.levels()`）。
   *
   * ⚠️ 语义边界：
   *  - 依赖真实播放状态 —— **非 seek 安全**（seek / 暂停后数值不代表该时刻），
   *    只能用于非关键调制（呼吸感、闪烁强度），不得驱动结构性画面；
   *  - 合成器模式 / 未初始化 / 受限 AudioContext 时返回全 0，调用方需能降级；
   *  - 每帧最多调用一次（内部有 buffer 复用，无分配）。
   */
  private bandEnergy(buf: Uint8Array, nyquist: number, bins: number, lo: number, hi: number): number {
    const from = Math.max(0, Math.floor((lo / nyquist) * bins));
    const to = Math.min(bins, Math.max(from + 1, Math.ceil((hi / nyquist) * bins)));
    let sum = 0;
    for (let i = from; i < to; i++) sum += buf[i];
    return sum / (to - from) / 255;
  }

  public getSpectrum(): { bass: number; mid: number; treble: number; level: number } {
    const an = this.analyser;
    const ctx = this.ctx;
    const out = this.spectrumOut;
    if (!an || !ctx) {
      out.bass = 0;
      out.mid = 0;
      out.treble = 0;
      out.level = 0;
      return out;
    }
    const bins = an.frequencyBinCount;
    if (!this.spectrumBuf || this.spectrumBuf.length !== bins) {
      this.spectrumBuf = new Uint8Array(bins);
    }
    const buf = this.spectrumBuf;
    // 新版 TS 的 TypedArray 泛型差异：这里只做一次结构化断言，避免 lib 版本抖动。
    an.getByteFrequencyData(buf as unknown as Parameters<AnalyserNode['getByteFrequencyData']>[0]);
    const nyquist = ctx.sampleRate / 2;
    out.bass = this.bandEnergy(buf, nyquist, bins, 20, 250);
    out.mid = this.bandEnergy(buf, nyquist, bins, 250, 2000);
    out.treble = this.bandEnergy(buf, nyquist, bins, 2000, 8000);
    out.level = this.bandEnergy(buf, nyquist, bins, 20, 12000);
    return out;
  }

  /**
   * Pre-render the built-in synthesised hit buffers (tap / touch / slide) and
   * the UI click. Waveforms come from the shared NeonSynth hit-voice module
   * (filtered noise bursts with short attack and exponential decay); ui stays
   * the 1240Hz + 1860Hz plink. Rendered once through an OfflineAudioContext so
   * real gameplay only starts an AudioBufferSourceNode per hit.
   *
   * 结果写进 `builtinHitBuffers`（+ `uiSoundBuffer`），**始终保留**为兜底：
   * 皮肤音效只覆盖 tap/touch/slide 的“当前生效”buffer，ui 永不接受皮肤覆盖。
   */
  private preRenderHitSounds() {
    const sampleRate = this.ctx?.sampleRate ?? 44100;
    const OAC = window.OfflineAudioContext
      || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return;

    for (const slot of HIT_SLOTS) {
      if (this.builtinHitBuffers[slot]) continue;
      renderHitSfx(slot, sampleRate, OAC, (b) => {
        if (this.builtinHitBuffers[slot]) return;
        this.builtinHitBuffers[slot] = b;
        // 皮肤 buffer 还没到（或该槽位没有皮肤音效）时立即顶上，避免静音空窗。
        this.syncEffectiveHitBuffer(slot);
      });
    }
    if (!this.uiSoundBuffer) {
      renderHitSfx('ui', sampleRate, OAC, (b) => {
        if (!this.uiSoundBuffer) this.uiSoundBuffer = b;
      });
    }
  }

  /** 逐槽位刷新“当前生效”buffer：皮肤优先，其次内置合成兜底。
   *  两者都没有时删掉键，让 `playHitSound()` 走实时 `triggerHitVoice`。 */
  private syncEffectiveHitBuffer(slot: HitSoundSlot): void {
    const next = this.skinHitBuffers[slot] ?? this.builtinHitBuffers[slot];
    if (next) this.hitSoundBuffers[slot] = next;
    else delete this.hitSoundBuffers[slot];
  }

  /**
   * 设置皮肤包提供的打击音候选（每槽位按皮肤优先级排列的 ref 列表）。
   *
   * - 空对象 / 空数组 = 没有皮肤音效，全部回退内置合成音；
   * - 允许在 `init()` 之前调用（设置项加载早于首次用户手势）：候选先存下，
   *   ctx 就绪后由 `init()` 统一应用；
   * - 每次调用都会让生效 buffer **立即**退回内置兜底，再异步用新候选覆盖，
   *   因此切换皮肤不会残留上一套皮肤的音；
   * - 内部用版本号处理竞态：只有最后一次调用能写入生效 buffer。
   */
  public setSkinSoundCandidates(candidates: SkinSoundCandidates): void {
    this.skinSoundCandidates = candidates ?? {};
    if (!this.ctx) {
      // 还没有 AudioContext：作废进行中的候选，先退回内置兜底，等 init。
      this.skinSoundToken += 1;
      this.resetSkinHitBuffers();
      return;
    }
    this.applySkinSoundCandidates();
  }

  /** 把当前候选交给解码流程（ctx 未就绪时什么都不做）。 */
  private applySkinSoundCandidates(): void {
    if (!this.ctx) return;
    const token = ++this.skinSoundToken;
    void this.loadSkinSoundCandidates(this.skinSoundCandidates, token);
  }

  /** 所有槽位退回内置兜底（不等解码，切皮肤时立即生效）。 */
  private resetSkinHitBuffers(): void {
    this.skinHitBuffers = {};
    for (const slot of HIT_SLOTS) this.syncEffectiveHitBuffer(slot);
  }

  /** 逐槽位解码候选：成功的槽位覆盖内置兜底，失败的槽位保持兜底。 */
  private async loadSkinSoundCandidates(
    candidates: SkinSoundCandidates,
    token: number,
  ): Promise<void> {
    // 新候选解码完成前不能继续播旧皮肤的音。
    this.resetSkinHitBuffers();
    await Promise.all(
      HIT_SLOTS.map(async (slot) => {
        const refs = candidates[slot];
        if (!refs || refs.length === 0) return;
        const buffer = await this.decodeSkinSlot(refs, token);
        if (!buffer || token !== this.skinSoundToken) return;
        this.skinHitBuffers[slot] = buffer;
        this.syncEffectiveHitBuffer(slot);
      }),
    );
  }

  /**
   * 按皮肤优先级依次尝试一个槽位的全部候选 ref，返回第一个解码成功的
   * buffer。文件缺失 / 读取失败 / 解码失败都只告警并继续下一个；全部失败
   * 返回 null（调用方保留内置兜底）。
   */
  private async decodeSkinSlot(refs: readonly string[], token: number): Promise<AudioBuffer | null> {
    for (const ref of refs) {
      if (token !== this.skinSoundToken) return null;
      const cached = this.skinSoundBufferCache.get(ref);
      if (cached) {
        // LRU：命中即刷新顺序，避免仍在用的音效被后续插入挤掉。
        this.skinSoundBufferCache.delete(ref);
        this.skinSoundBufferCache.set(ref, cached);
        return cached;
      }
      const buffer = await this.decodeSkinSoundRef(ref);
      if (!buffer) continue;
      if (token !== this.skinSoundToken) return null;
      this.cacheSkinSoundBuffer(ref, buffer);
      return buffer;
    }
    return null;
  }

  /** 读取 + 解码单个皮肤音效 ref（`idb://...`）；任何一步失败都返回 null。 */
  private async decodeSkinSoundRef(ref: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return null;
    let blob: Blob | null;
    try {
      blob = await getSkinSoundBlob(ref);
    } catch (err) {
      console.error('[Audio] 读取皮肤音效失败，尝试下一个候选 / 回退内置打击音:', ref, err);
      return null;
    }
    if (!blob) {
      console.warn('[Audio] 皮肤音效文件缺失，回退内置打击音:', ref);
      return null;
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await blob.arrayBuffer();
    } catch (err) {
      console.error('[Audio] 读取皮肤音效字节失败，回退内置打击音:', ref, err);
      return null;
    }
    try {
      // slice(0)：decodeAudioData 会 detach 传入的 ArrayBuffer，不能交出共享引用。
      return await this.decodeAudioDataCompat(ctx, bytes.slice(0));
    } catch (err) {
      console.error('[Audio] 皮肤音效解码失败，回退内置打击音:', ref, err);
      return null;
    }
  }

  /** decodeAudioData 两代签名兼容：老 WebKit 只走回调，现代引擎返回 Promise
   *  （且两种回调都可能触发），用 settled 去重。 */
  private decodeAudioDataCompat(ctx: AudioContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
    return new Promise<AudioBuffer>((resolve, reject) => {
      let settled = false;
      const ok = (buffer: AudioBuffer) => {
        if (settled) return;
        settled = true;
        resolve(buffer);
      };
      const bad = (err?: unknown) => {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error('decodeAudioData failed'));
      };
      try {
        const maybe = ctx.decodeAudioData(bytes, ok, bad);
        if (maybe && typeof maybe.then === 'function') maybe.then(ok, bad);
      } catch (err) {
        bad(err);
      }
    });
  }

  /** 皮肤 buffer 入缓存并维持上限（只移除 Map 引用，AudioBuffer 无 close()）。 */
  private cacheSkinSoundBuffer(ref: string, buffer: AudioBuffer): void {
    this.skinSoundBufferCache.set(ref, buffer);
    while (this.skinSoundBufferCache.size > AudioManager.SKIN_SOUND_CACHE_MAX) {
      const oldest = this.skinSoundBufferCache.keys().next().value;
      if (oldest === undefined) break;
      this.skinSoundBufferCache.delete(oldest);
    }
  }

  public setOffset(seconds: number) {
    this.userAudioOffset = seconds;
  }

  /* ===== Time-coordinate contract ===========================================
   * There are exactly TWO time coordinates in this codebase:
   *
   *   audio time — the playback position inside the audio buffer (or synth
   *                loop). Starts at 0 at the first sample. NEVER leaves this
   *                class.
   *   chart time — the clock the chart / notes / editor / HUD live in.
   *                chartTime = audioTime + userAudioOffset * playbackRate.
   *
   *  The offset is scaled by playbackRate because it compensates for OUTPUT
   *  LATENCY (Bluetooth etc.), a REAL-TIME delay L. Since the chart clock runs
   *  at `playbackRate` relative to wall time, a real delay L is L*rate chart
   *  seconds. Without this scaling the compensation is only correct at rate 1
   *  and audio drifts vs. the chart at other speeds. See toAudioTime below.
   *
   * EVERY public method of AudioManager speaks CHART TIME (play, seek,
   * getCurrentTime, pause position). Callers must never add or subtract the
   * offset themselves — the conversion happens here and only here.
   * ------------------------------------------------------------------------ */

  /** chart time -> audio time. NOTE: NOT clamped. The audio time may go
   *  negative (before the buffer's first sample), which just means "the song
   *  hasn't started yet — stay silent". The chart clock (getCurrentTime) must
   *  stay exact and keep reading the real chart time even when it is below the
   *  offset (including negative values during lead-in). The buffer is started
   *  later (at the ctx time when audio time reaches 0, i.e. chart time ==
   *  userAudioOffset * playbackRate) so the two coordinates never desync.
   *
   *  The user offset compensates OUTPUT LATENCY (a real-time delay). Because the
   *  chart clock runs at `playbackRate`, that real delay must be expressed as
   *  `userAudioOffset * playbackRate` chart seconds — otherwise the compensation
   *  is only correct at rate 1 and audio drifts vs. the chart at other speeds. */
  /** chart time -> audio time（公开给正解音调度器等与音乐同基的模块使用）。 */
  public toAudioTime(chartSec: number): number {
    return chartSec - this.userAudioOffset * this.playbackRate;
  }

  /** audio time -> chart time. Mirrors toAudioTime (offset scaled by rate). */
  private toChartTime(audioSec: number): number {
    return audioSec + this.userAudioOffset * this.playbackRate;
  }

  /** 兼容模式下的墙钟秒数（audio-time 坐标）：不依赖 ctx.currentTime，不受
   *  AudioContext 时钟停滞影响。`chartWallMs` 为 audio time 0 对应的墙钟时刻。 */
  private wallClockSec(): number {
    return ((performance.now() - this.chartWallMs) / 1000) * this.playbackRate;
  }

  /** Live audio-buffer position derived from the AudioContext clock.
   *  `startTime` is the ctx timestamp at which the buffer position was 0.
   *  兼容模式下改用墙钟（谱面不被音频时钟拖累），非兼容模式保持原逻辑。 */
  private getAudioTime(): number {
    if (this.compatMode) return this.wallClockSec();
    if (!this.ctx) return 0;
    return (this.ctx.currentTime - this.startTime) * this.playbackRate;
  }

  public getLeadInTime(): number {
    return this.leadInTime;
  }

  public setMusicVolume(value: number) {
    this.musicVolume = Math.max(0, Math.min(1, value));
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.015);
    }
  }

  public setEffectVolume(value: number) {
    this.effectVolume = Math.max(0, Math.min(1, value));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.effectVolume, this.ctx.currentTime, 0.015);
    }
  }

  /**
   * 主输出总效果（§3.7 v3；故事板 `api.audio.setMasterEffect`）。
   *
   * **每帧调用安全**：先钳制（`clampMasterEffect`），再与当前值做脏检查 ——
   * 值未变直接返回，不碰任何音频参数。这一点很关键：故事板习惯在 `update()` 里
   * 无条件下发，若无脑 `setTargetAtTime` 每帧重算，会产生可听的 zipper noise。
   * 真正变化时用 `setTargetAtTime`（时间常数 0.04s ≈ 60ms 过渡）避免爆音。
   *
   * 与 `setMusicVolume` 等用户设置是**乘法关系**（本节点在 masterGain 之后），
   * 因此不会覆盖玩家的音量选择。
   */
  public setMasterEffect(effect: StoryboardMasterEffect): void {
    const next = clampMasterEffect(effect, this.masterEffect);
    const cur = this.masterEffect;
    const unchanged =
      next.gain === cur.gain &&
      next.lowpassHz === cur.lowpassHz &&
      next.highpassHz === cur.highpassHz &&
      next.q === cur.q;
    if (unchanged) return;
    this.masterEffect = next;
    if (!this.ctx || !this.postFilter || !this.postGain) return;
    const t = this.ctx.currentTime;
    const TC = 0.04;
    this.postFilter.frequency.setTargetAtTime(next.lowpassHz, t, TC);
    this.postFilter.Q.setTargetAtTime(next.q, t, TC);
    this.postGain.gain.setTargetAtTime(next.gain, t, TC);
  }

  /** 复位为原声（重开局 / 切歌 / 故事板卸载时由宿主调用）。 */
  public resetMasterEffect(): void {
    this.setMasterEffect(MASTER_EFFECT_RESET);
  }

  private activateLoadedLms1(score: ScoreFile, url: string | null): void {
    this.bgmBuffer = null;
    this.hasUploadedAudio = false;
    this.forceSynth = true;
    this.activeUrl = url;
    this.synthScore = score;
    this.synthScoreLoops = false;
    this.synthScoreDuration = 0;
  }

  /** Load an uploaded audio file (or LMS1 NeonSynth score). */
  public async loadAudioFile(file: File): Promise<void> {
    this.init();
    if (!this.ctx) throw new Error('AudioContext failed to initialize');
    const token = ++this.loadToken;
    const arrayBuffer = await file.arrayBuffer();
    // 若期间已切换到其它音频或合成器曲目，丢弃本次结果，避免旧缓冲覆盖新曲目
    if (token !== this.loadToken) return;
    if (isLms1File(file) || isLms1Bytes(new Uint8Array(arrayBuffer))) {
      let score: ScoreFile;
      try {
        ({ score } = decodeLms1Score(new TextDecoder().decode(arrayBuffer)));
      } catch {
        throw new Error('无法解析 LMS1 乐谱「' + file.name + '」');
      }
      if (token !== this.loadToken) return;
      this.activateLoadedLms1(score, null);
      return;
    }
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    } catch {
      // Safari/WebKit cannot decode OGG Vorbis at all — surface a clear,
      // actionable error instead of a cryptic decode failure.
      const isOgg = /\.ogg$/i.test(file.name);
      const hint = isOgg
        ? ' (Safari 不支持 OGG 格式，请改用 MP3 / M4A / WAV)'
        : ' (格式可能不被当前浏览器支持)';
      throw new Error('无法解码音频文件「' + file.name + '」' + hint);
    }
    if (token !== this.loadToken) return;
    this.bgmBuffer = audioBuffer;
    this.hasUploadedAudio = true;
    this.forceSynth = false;
    this.activeUrl = null; // 上传文件不走 URL 缓存，活动缓冲不再是任何 URL 的产物
    this.synthScore = null;
    this.synthScoreDuration = 0;
  }

  /** Load audio from a URL (e.g. /beatmaps/...mp3). Sets it as the active BGM
   *  buffer if `setActive` is true. `onPhase` reports download progress and the
   *  start of decoding so the caller can show a stage label. */
  public async loadAudioURL(
    url: string,
    setActive = true,
    onPhase?: (p: AudioLoadPhase) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    this.init();
    if (!this.ctx) throw new Error('AudioContext failed to initialize');
    // 命中 URL 缓存：刷新 LRU 顺序并直接复用已解码缓冲，避免重复 fetch + decodeAudioData。
    const cached = this.bufferCache.get(url);
    if (cached) {
      this.bufferCache.delete(url);
      this.bufferCache.set(url, cached);
      if (setActive) {
        this.bgmBuffer = cached;
        this.hasUploadedAudio = true;
        this.forceSynth = false;
        this.activeUrl = url;
        this.synthScore = null;
        this.synthScoreDuration = 0;
      }
      return;
    }
    const cachedScore = this.scoreCache.get(url);
    if (cachedScore) {
      this.scoreCache.delete(url);
      this.scoreCache.set(url, cachedScore);
      if (setActive) {
        this.activateLoadedLms1(cachedScore, url);
      }
      return;
    }
    const inFlight = !signal && !onPhase ? this.inFlightUrlLoads.get(url) : undefined;
    if (inFlight) {
      const buf = await inFlight;
      if (setActive) {
        this.bgmBuffer = buf;
        this.hasUploadedAudio = true;
        this.forceSynth = false;
        this.activeUrl = url;
        this.synthScore = null;
        this.synthScoreDuration = 0;
      }
      return;
    }
    const token = ++this.loadToken;
    const res = await fetch(url, { signal });
    if (token !== this.loadToken) return;
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    const arrayBuffer = await readBodyWithProgress(
      res,
      onPhase && ((loaded, total) => onPhase({ phase: 'download', loaded, total })),
    );
    if (token !== this.loadToken) return;
    if (signal?.aborted) {
      // 字节虽已到齐，但调用方已不关心本曲：省掉解码的 CPU 开销。
      throw new DOMException('Audio load aborted', 'AbortError');
    }
    if (isLms1Bytes(new Uint8Array(arrayBuffer)) || /\.lms1(\?|$)/i.test(url)) {
      onPhase?.({ phase: 'decode' });
      let score: ScoreFile;
      try {
        ({ score } = decodeLms1Score(new TextDecoder().decode(arrayBuffer)));
      } catch {
        throw new Error(`无法解析 LMS1 乐谱: ${url}`);
      }
      if (token !== this.loadToken) return;
      this.scoreCache.set(url, score);
      this.evictScores();
      if (setActive) {
        this.activateLoadedLms1(score, url);
      }
      return;
    }
    let audioBuffer: AudioBuffer;
    const decodePromise = (async () => {
      try {
        /* 字节已到齐，剩下的是 CPU 侧解码：它自身没有进度可报，但几 MB 的文件
         * 在弱设备上可能明显耗时，所以单独告知一声，避免 UI 停在「音频 100%」。 */
        onPhase?.({ phase: 'decode' });
        return await this.ctx!.decodeAudioData(arrayBuffer);
      } catch {
        const isOgg = /\.ogg(\?|$)/i.test(url);
        const hint = isOgg
          ? ' (Safari 不支持 OGG 格式，请改用 MP3 / M4A / WAV)'
          : ' (格式可能不被当前浏览器支持)';
        throw new Error(`无法解码音频: ${url}${hint}`);
      }
    })();
    if (!signal) {
      this.inFlightUrlLoads.set(url, decodePromise);
    }
    try {
      audioBuffer = await decodePromise;
    } finally {
      if (this.inFlightUrlLoads.get(url) === decodePromise) {
        this.inFlightUrlLoads.delete(url);
      }
    }
    if (token !== this.loadToken) return;
    // 解码成功后入缓存（即便 setActive=false 也值得缓存，供后续 setActive 复用）。
    this.bufferCache.set(url, audioBuffer);
    this.evictBuffers();
    if (setActive) {
      this.bgmBuffer = audioBuffer;
      this.hasUploadedAudio = true;
      this.forceSynth = false;
      this.activeUrl = url;
      this.synthScore = null;
      this.synthScoreDuration = 0;
    }
  }

  /** 淘汰最旧的 URL 缓存项（仅移除引用，AudioBuffer 由 GC 回收，无 close()）。 */
  private evictBuffers(): void {
    while (this.bufferCache.size > AudioManager.BUFFER_CACHE_MAX) {
      const oldest = this.bufferCache.keys().next().value;
      if (oldest === undefined) break;
      this.bufferCache.delete(oldest);
    }
  }

  private evictScores(): void {
    while (this.scoreCache.size > AudioManager.BUFFER_CACHE_MAX) {
      const oldest = this.scoreCache.keys().next().value;
      if (oldest === undefined) break;
      this.scoreCache.delete(oldest);
    }
  }

  /** 主动丢弃最旧的已解码缓冲，供内存压力场景（如长会话、移动端）调用。 */
  public pruneBuffers(): void {
    this.evictBuffers();
  }

  /** 进程级 / HMR 卸载时销毁：关闭 AudioContext、清空缓存与活动缓冲。
   *  注意：本类为全局单例，组件卸载不得调用（会误伤仍依赖它的 UI 音效）；
   *  仅可由 import.meta.hot.dispose 或页面卸载等真正进程级卸载点调用（P1-3）。 */
  private ensureNeonSynth(): { soundbank: Soundbank; scoreReader: ScoreReader } {
    if (!this.soundbank) {
      this.soundbank = new Soundbank({ renderMode: this.synthQuality });
    } else if (this.soundbank.getRenderMode() !== this.synthQuality) {
      this.soundbank.setRenderMode(this.synthQuality);
    }
    if (!this.scoreReader) {
      this.scoreReader = new ScoreReader(this.soundbank);
      this.scoreReader.onEnded(() => {
        if (!this.isPlaying || this.synthScoreLoops) return;
        // 乐谱最后一拍到达时，长音 release（holoPad 0.85s）与混响/延迟（1.6s IR）仍在余响；
        // 等延音自然消退后再触发 bgmEndedCallback，避免尾音被结算切掉。
        this.clearSynthEndTimer();
        const tailMs = Math.round(this.getSynthTailSec() * 1000);
        this.synthEndTimer = window.setTimeout(() => {
          this.synthEndTimer = null;
          if (!this.isPlaying) return;
          this.logAudio('synth-end', { tailMs });
          this.pauseTime = this.getCurrentTime();
          if (this.editorSilentTail) {
            this.logAudio('synth-ended-silent-tail', {});
            return;
          }
          this.isPlaying = false;
          this.bgmEndedCallback?.();
        }, tailMs);
      });
    }
    return { soundbank: this.soundbank, scoreReader: this.scoreReader };
  }

  private getSynthTailSec(): number {
    return this.synthQuality === 'full' ? 1.6 : 0.6;
  }

  private clearSynthEndTimer(): void {
    if (this.synthEndTimer !== null) {
      window.clearTimeout(this.synthEndTimer);
      this.synthEndTimer = null;
    }
  }

  public setSynthQuality(mode: 'chiptune' | 'full'): void {
    this.synthQuality = mode;
    if (this.soundbank) {
      this.soundbank.setRenderMode(mode);
    }
  }

  public getSynthQuality(): 'chiptune' | 'full' {
    return this.synthQuality;
  }

  private clearFadeTimers(): void {
    if (this.synthFadeTimers.length === 0) return;
    for (const id of this.synthFadeTimers) {
      window.clearTimeout(id);
    }
    this.synthFadeTimers = [];
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.bgmGain.gain.setValueAtTime(this.musicVolume, this.ctx.currentTime);
    }
  }

  public dispose(): void {
    try {
      this.stop();
    } catch {
      /* ignore */
    }
    if (this.scoreReader) {
      try {
        this.scoreReader.dispose();
      } catch {
        /* ignore */
      }
      this.scoreReader = null;
    }
    if (this.soundbank) {
      try {
        this.soundbank.disconnectExternal();
      } catch {
        /* ignore */
      }
      this.soundbank = null;
    }
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        /* ignore */
      }
      this.ctx = null;
    }
    this.bgmBuffer = null;
    this.activeUrl = null;
    this.synthScore = null;
    this.synthScoreDuration = 0;
    this.bufferCache.clear();
    this.scoreCache.clear();
    this.loadToken++;
    // 打击音缓存：作废进行中的皮肤候选解码，清掉所有 buffer（重建 ctx 后需重新预渲染）。
    this.skinSoundToken++;
    this.skinHitBuffers = {};
    this.hitSoundBuffers = {};
    this.builtinHitBuffers = {};
    this.skinSoundBufferCache.clear();
    this.uiSoundBuffer = null;
  }

  public hasNeonSynthScore(): boolean {
    return this.synthScore !== null;
  }

  /** 当前是否正在使用有明确终点（非循环）的 NeonSynth 合成乐谱作为 BGM（内置曲目 / .lms1）。 */
  public hasFiniteSynthBgm(): boolean {
    return !this.isUsingRealAudio() && this.synthScore !== null && !this.synthScoreLoops;
  }

  public getNeonSynthDuration(): number {
    if (!this.synthScore) return 0;
    if (this.synthScoreDuration <= 0) {
      this.synthScoreDuration = getCompiledScore(this.synthScore).totalDurationSec;
    }
    return this.synthScoreDuration;
  }

  /** Mark this session as using the procedural synth (demo tracks). */
  public setSynthesizedTrack(bpm: number, scoreIdOrTitle?: string) {
    this.init();
    // 取消任何进行中的音频加载，并清掉可能过期的旧缓冲，
    // 避免切到合成器曲目后仍播放上一首曲目的音频。
    this.loadToken++;
    this.hasUploadedAudio = false;
    this.bgmBuffer = null;
    this.activeUrl = null;
    this.forceSynth = true;
    const resolvedScore = scoreIdOrTitle ? (getScoreByIdOrTitle(scoreIdOrTitle) ?? null) : null;
    const nextScore = resolvedScore ?? getFallbackScore(bpm);
    this.synthScoreLoops = resolvedScore === null;
    if (nextScore !== this.synthScore) {
      this.synthScore = nextScore;
      this.synthScoreDuration = 0;
    }
  }

  /** Visual-settings calibration: 4-bar loop with a strong offbeat tick. */
  public setCalibrationTrack(bpm = 60) {
    this.setSynthesizedTrack(bpm);
    this.synthScore = getCalibrationScore(bpm);
    this.synthScoreLoops = true;
    this.synthScoreDuration = 0;
  }

  /** Decide what to play: uploaded audio takes priority unless forceSynth is set.
   *  @param startChartSec - CHART-TIME position to start at (seconds). The
   *                     offset conversion is done internally; callers pass the
   *                     same coordinate getCurrentTime() returns.
   *  @param leadInSec - extra lead-in time before the start position. When > 0,
   *                     the audio is delayed by leadInSec so that the first note
   *                     arrives at least leadInSec seconds after play() is called.
   *                     Game time advances normally from the start (going negative
   *                     during the lead-in period) so note motion is smooth.
   *                     Only affects this play() call.
   */
  /** 创建并启动一段 BGM AudioBufferSourceNode，统一挂载自然播完（onended）回调。 */
  private startBgmBufferSource(when: number, offset: number): void {
    if (!this.ctx || !this.bgmBuffer || !this.bgmGain) return;
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
        /* already stopped */
      }
      this.bgmSource = null;
    }
    const safeOffset = Math.max(0, offset);
    if (safeOffset >= this.bgmBuffer.duration) {
      this.logAudio('pcm-safe-offset-past-end', { when, offset: safeOffset });
      this.pauseTime = this.toChartTime(safeOffset * this.playbackRate);
      if (this.editorSilentTail) {
        /* 编辑器允许越过音频末尾继续走时间轴：保持 isPlaying/chart 锚点不变。 */
        return;
      }
      this.isPlaying = false;
      this.bgmEndedCallback?.();
      return;
    }
    const src = this.ctx.createBufferSource();
    const bufferDuration = this.bgmBuffer.duration;
    this.bgmSource = src;
    src.buffer = this.bgmBuffer;
    src.playbackRate.value = this.playbackRate;
    src.connect(this.bgmGain);
    src.onended = () => {
      /* stop()/seek()/nudgeAudio() 会先把 this.bgmSource 置空或替换，因此这里只在自然播完时回调。 */
      if (this.bgmSource !== src) return;
      const endChartTime = this.getCurrentTime();
      this.logAudio('pcm-source-ended', {
        offset: safeOffset,
        when,
        remainingSec: Math.max(0, bufferDuration - safeOffset),
        endChartTime,
      });
      this.pauseTime = endChartTime;
      this.bgmSource = null;
      if (this.editorSilentTail) {
        this.logAudio('pcm-ended-silent-tail', { endChartTime });
        return;
      }
      this.isPlaying = false;
      this.bgmEndedCallback?.();
    };
    src.start(when, safeOffset);
    this.logAudio('pcm-source-start', {
      when,
      offset: safeOffset,
      remainingSec: Math.max(0, this.bgmBuffer.duration - safeOffset),
    });
  }

  public play(startChartSec = 0, leadInSec = 0) {
    this.init();
    if (!this.ctx) return;
    this.stop();

    this.leadInTime = leadInSec;
    /* Convert once, here. `audioStartSec` is the buffer position that
     * corresponds to `startChartSec` (may be negative — the song hasn't begun
     * yet). `startTime` anchors the chart clock so getCurrentTime() reads the
     * exact chart time, even below the offset (negative during lead-in).
     * The buffer itself is started separately, at the ctx time when audio time
     * reaches 0 (chart time == userAudioOffset), with offset 0. */
    const audioStartSec = this.toAudioTime(startChartSec);
    this.startTime = this.ctx.currentTime - audioStartSec / this.playbackRate + leadInSec;
    // 兼容模式：同步锚定墙钟，使 play() 后 getAudioTime() 与原实现一致，即
    // `audioStartSec - leadInSec*rate`（lead-in 期间谱面从负值走起，音频延迟
    // leadInSec 后开始）。公式推导：wallClockSec() = (now - chartWallMs)/1000 * rate，
    // 令其等于 audioStartSec - leadInSec*rate → chartWallMs = now - audioStartSec*1000/rate
    // + leadInSec*1000。此处 + leadInSec*1000 对应原 startTime 的 + leadInSec。
    this.chartWallMs = performance.now() - (audioStartSec * 1000) / this.playbackRate + leadInSec * 1000;
    this.isPlaying = true;

    const useBuffer = this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer;
    // The ctx time at which audio time reaches 0 (chart time == offset). The
    // buffer begins its true start there (offset 0); before that the chart
    // clock keeps advancing but no audio plays.
    const baseStart = this.ctx.currentTime + leadInSec - audioStartSec / this.playbackRate;

    if (useBuffer && this.bgmBuffer && this.bgmGain) {
      /* Plain rate change: apply playbackRate directly to the source. The pitch
       * shifts with speed (acceptable for an editor chart-making aid). The game
       * clock is scaled by the same rate so notes scroll in lockstep with audio.
       * If the song hasn't started yet (baseStart still in the future) we begin
       * it at offset 0 when the chart clock reaches the offset; otherwise we're
       * seeking into the middle and start now at the correct offset. */
      if (baseStart >= this.ctx.currentTime) {
        this.startBgmBufferSource(baseStart, 0);
      } else {
        this.startBgmBufferSource(this.ctx.currentTime, audioStartSec);
      }
    } else {
      /* The synthesizer is a setInterval-based loop. We delay its first tick
       * until the chart clock reaches the offset (audio time 0), so synth audio
       * begins in lockstep with the buffer path — including during lead-in when
       * the offset is negative (song starts partway) or positive (silence until
       * the offset). */
      this.startSynthesizedMusic(audioStartSec, leadInSec);
    }
    this.logAudio('play', {
      startChartSec,
      leadInSec,
      audioStartSec,
      useBuffer: !!useBuffer,
      baseStart,
    });
  }

  public pause() {
    if (!this.isPlaying) {
      this.logAudio('pause-ignored-not-playing');
      return;
    }
    const captured = this.getCurrentTime();
    this.logAudio('pause', { capturedTime: captured, stack: this.audioCallStack() });
    this.pauseTime = captured;
    this.stop();
  }

  /** Fade out audio over `duration` seconds, then stop.
   *  Respects the user's music volume setting — fades from current volume to 0. */
  public fadeOutAndStop(duration = 1.0) {
    if (!this.isPlaying) return;
    if (!this.ctx || !this.bgmGain) {
      this.stop();
      return;
    }
    this.clearFadeTimers();
    this.clearSynthEndTimer();
    const now = this.ctx.currentTime;
    // Fade to 0 over duration seconds
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setValueAtTime(this.bgmGain.gain.value, now);
    this.bgmGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    // Stop the source after fade completes
    const stopTime = now + duration + 0.05;
    if (this.bgmSource) {
      try {
        this.bgmSource.stop(stopTime);
      } catch {}
    }
    if (this.scoreReader?.getSnapshot().isPlaying) {
      const stopTimer = window.setTimeout(() => {
        this.clearSynth();
      }, duration * 1000);
      this.synthFadeTimers.push(stopTimer);
    }
    // NOTE: intentionally do NOT set this.isPlaying = false here. Doing so would
    // make getCurrentTime() fall back to the stale pauseTime, freezing the game
    // clock (and thus the canvas particles) for the whole post-song-end window.
    // Playback truly ends when bgmSource.stop() fires; isPlaying is reset by the
    // stop() call in the song-end sequence (App.handleSongEnd).

    // Restore music volume setting (but not the gain — it'll be re-applied on next play)
    const restoreTimer = window.setTimeout(() => {
      this.synthFadeTimers = [];
      if (this.bgmGain && this.ctx) {
        this.bgmGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.bgmGain.gain.value = this.musicVolume;
      }
    }, duration * 1000 + 100);
    this.synthFadeTimers.push(restoreTimer);
  }

  public stop() {
    this.logAudio('stop', { stack: this.audioCallStack() });
    this.isPlaying = false;
    this.clearFadeTimers();
    this.clearSynthEndTimer();
    if (this.bgmSource) {
      try { this.bgmSource.stop(); this.bgmSource.disconnect(); } catch {}
      this.bgmSource = null;
    }
    this.clearSynth();
  }

  /** 把谱面时钟归零（未播放态下 getCurrentTime 的回退值）。开局流程在挂载画布、
   *  等待首帧期间调用：画布此刻应以 t=0 渲染场景，而不是上一局残留的 pauseTime
   *  （stop() 故意不清它，暂停-恢复依赖原值）。 */
  public resetClock(): void {
    this.pauseTime = 0;
  }

  /** In-place position jump while staying in the playing state — no stop/play
   *  cycle, no lead-in delay, no audible gap on buffer audio. Designed for
   *  editor scrubbing and timeline seeks. The game clock is adjusted so
   *  getCurrentTime() reads `targetChartSec` immediately after the call.
   *
   *  @param targetChartSec CHART-TIME target (same coordinate as
   *         getCurrentTime()); the offset conversion happens internally.
   *
   *  - Buffer audio: stop the current source and start a new one from the
   *    matching audio position, reusing the existing gain node so there's no
   *    volume jump.
   *  - Synthesised audio: clear the interval, recalculate the step, and restart
   *    the tick loop. */
  private seekSerial = 0;

  public getSeekSerial(): number {
    return this.seekSerial;
  }

  public seek(targetChartSec: number) {
    if (!this.isPlaying || !this.ctx) {
      this.logAudio('seek-ignored', { targetChartSec });
      return;
    }
    this.logAudio('seek', { targetChartSec, stack: this.audioCallStack() });
    this.seekSerial += 1;
    const useBuffer = this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer;

    // Single conversion point: chart time in, audio time used everywhere below.
    // The audio time may be negative (the song hasn't begun yet); the chart
    // clock is anchored so getCurrentTime() reads the exact target immediately.
    const audioTarget = this.toAudioTime(targetChartSec);
    this.startTime = this.ctx.currentTime - audioTarget / this.playbackRate;
    // 兼容模式：同步锚定墙钟，seek 后 getCurrentTime() 立即读到 targetChartSec。
    this.chartWallMs = performance.now() - (audioTarget * 1000) / this.playbackRate;

    if (useBuffer && this.bgmBuffer && this.bgmGain) {
      this.clearSynth();
      // Stop old source, start new one. If the target is before the song's true
      // start (audioTarget < 0) the buffer begins silently at offset 0 when the
      // audio time reaches 0 (a future ctx time); otherwise start now at the
      // exact offset.
      const when = audioTarget >= 0
        ? this.ctx.currentTime
        : this.ctx.currentTime + (-audioTarget) / this.playbackRate;
      const offset = Math.max(0, audioTarget);
      this.startBgmBufferSource(when, offset);
    } else if (this.synthScore && this.bgmGain) {
      this.clearSynthEndTimer();
      const { scoreReader } = this.ensureNeonSynth();
      if (scoreReader.getSnapshot().isPlaying) {
        scoreReader.seek(audioTarget);
      } else {
        scoreReader.startAtChartTime(
          this.ctx,
          this.bgmGain,
          this.synthScore,
          audioTarget,
          0,
          this.playbackRate,
          this.synthScoreLoops,
        );
      }
    } else {
      // Synthesised: restart the lookahead scheduler from the matching step.
      // The scheduler anchors the first step to the AudioContext clock (silent
      // until audio time reaches 0 if the target precedes the song start);
      // startSynthesizedMusic 开头会 clearSynth 清理上一轮调度。
      this.startSynthesizedMusic(audioTarget, 0);
    }
  }

  /** The chart clock — the single time source for notes, HUD and the editor.
   *  Scaled by the editor playback rate R so that when the music is slowed to
   *  0.5x the chart scrolls at half speed too, in lockstep with the
   *  (pitch-shifted) audio. `pauseTime` is stored in the same coordinate, so a
   *  paused clock can be fed straight back into play()/seek(). */
  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) return this.pauseTime;
    return this.toChartTime(this.getAudioTime());
  }

  /** 谱面时钟是否正在运行（true = `getCurrentTime()` 是实时的；false = 返回陈旧的
   *  `pauseTime`）。调用方据此决定能否把音频时钟当作时间源 —— 编辑器未预览、
   *  游戏暂停/曲终等未运行状态下，必须退回宿主的 playhead 时间，否则外设（故事板）
   *  会停在旧位置不随 seek 变化。 */
  public isRunning(): boolean {
    return this.isPlaying && !!this.ctx;
  }

  /** 真实音频位置（chart-time 坐标）：始终由 AudioContext 时钟驱动，不随兼容模式
   *  墙钟分叉。App 校准循环用它对比谱面墙钟，判断音频是否落后。 */
  public getRawAudioTime(): number {
    if (!this.isPlaying || !this.ctx) return this.pauseTime;
    return this.toChartTime((this.ctx.currentTime - this.startTime) * this.playbackRate);
  }

  /** 兼容模式校准动作：把音频 buffer 跳到 `targetChartSec`，但**不重锚谱面墙钟**。
   *  谱面/判定/粒子/HUD 的位置完全不受影响——音频跟随谱面，允许音频跳变。
   *  仅 buffer 音频有效（合成路径无独立音轨可校准，直接忽略）。 */
  public nudgeAudio(targetChartSec: number): void {
    if (!this.compatMode) return;
    if (!this.isPlaying || !this.ctx) return;
    if (!(this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer)) return;
    if (!this.bgmGain) return;
    if (!this.bgmSource) return;
    this.logAudio('nudge', { targetChartSec });
    const audioTarget = this.toAudioTime(targetChartSec);
    // 复用 buffer 重建（stop 旧源 + 新源从 offset 播），但不改 chartWallMs。
    const when = audioTarget >= 0
      ? this.ctx.currentTime
      : this.ctx.currentTime + (-audioTarget) / this.playbackRate;
    const offset = Math.max(0, audioTarget);
    this.startBgmBufferSource(when, offset);
  }

  /** Set the editor playback rate (0.25 / 0.5 / 1 / 2). The rate is applied
   *  directly to the running AudioBufferSource (so the pitch shifts with speed),
   *  and the game clock is re-anchored so the current gameTime stays continuous
   *  across the speed change. When not playing, the rate is just stored and
   *  applied on the next play(). */
  public setPlaybackRate(rate: number): void {
    const clamped = clamp(rate, 0.05, 4);
    this.logAudio('set-playback-rate', { rate, clamped, stack: this.audioCallStack() });
    if (!this.isPlaying || !this.ctx) {
      this.playbackRate = clamped;
      this.scoreReader?.setPlaybackRate(clamped);
      return;
    }
    // Preserve the current CHART position across the rate switch. Because the
    // offset is now scaled by playbackRate (toAudioTime/toChartTime), the
    // `chartTime = audioTime + offset*rate` term changes with the rate, so we
    // must shift the audio anchor by that delta to keep the current chartTime
    // continuous (otherwise the chart would jump by offset*(rate_new-rate_old)
    // the instant you change speed).
    const audioTime = this.getAudioTime();
    const prevOffsetRate = this.userAudioOffset * this.playbackRate;
    const nextOffsetRate = this.userAudioOffset * clamped;
    this.playbackRate = clamped;
    const anchoredAudioTime = audioTime + (prevOffsetRate - nextOffsetRate);
    this.startTime = this.ctx.currentTime - anchoredAudioTime / this.playbackRate;
    // 兼容模式：同步重锚墙钟，使 getCurrentTime() 在变速后保持连续。
    this.chartWallMs = performance.now() - (anchoredAudioTime * 1000) / this.playbackRate;
    // Update the running source's rate in place, or re-anchor buffer offset if
    // userAudioOffset shifted anchoredAudioTime away from the old audioTime.
    const useBuffer = this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer && this.bgmGain;
    if (useBuffer && Math.abs(prevOffsetRate - nextOffsetRate) > 1e-6) {
      const when = anchoredAudioTime >= 0
        ? this.ctx.currentTime
        : this.ctx.currentTime + (-anchoredAudioTime) / clamped;
      const offset = Math.max(0, anchoredAudioTime);
      this.startBgmBufferSource(when, offset);
    } else if (this.bgmSource) {
      this.bgmSource.playbackRate.value = clamped;
    } else if (!useBuffer && this.synthScore) {
      const { scoreReader } = this.ensureNeonSynth();
      scoreReader.setPlaybackRate(clamped);
      if (Math.abs(prevOffsetRate - nextOffsetRate) > 1e-6) {
        scoreReader.seek(anchoredAudioTime);
      }
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  /** Play the note-type-specific hit sound.
   *  type: NoteType ('tap' | 'touch' | 'slide') — 播放“当前生效”buffer：
   *  皮肤包提供的音效优先，其次内置 WebAudio 合成音（均为 tap / touch /
   *  slide 各一）。Notes with a Miss judgement are simply NOT played by the
   *  caller (GameCanvas), so this function does not need a "silent" branch.
   *  The sound is keyed by the MECHANICAL identity of the note, not by the
   *  judgement accuracy — this is the requested behaviour.
   */
  public playHitSound(type: NoteType) {
    /* 0% 音效时不要创建 source / 走音频线程：否则仍是“静音播放”，
     * AutoPlay 密集段会白白消耗节点创建与混音。 */
    if (this.effectVolume <= 0) return;
    // Guarantee ctx + SFX graph exist. During the editor or a preview-then-
    // real-play flow the graph might not have been built yet, so this ensures
    // we never silently drop a hit because the lazy init hasn't fired.
    this.init();
    if (!this.ctx || !this.sfxGain) return;
    const buffer = this.hitSoundBuffers[type];
    if (buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.sfxGain);
      /* AudioBufferSourceNode 是一次性节点：不主动 disconnect 时，旧 WebKit
       * 会把它继续挂在 sfxGain 上，AutoPlay 密集段每秒几十次命中会持续累积，
       * 最终表现为偶发长 GC / 音频卡顿。Lite 版早已有同样清理。 */
      src.onended = () => {
        try { src.disconnect(); } catch { /* already disconnected */ }
      };
      src.start();
      return;
    }
    // Last-resort fallback：皮肤和内置 buffer 都还没有（预渲染未完成 /
    // OfflineAudioContext 不可用）。用同一套 NeonSynth hit-voice 图实时发声。
    triggerHitVoice(type, this.ctx, this.sfxGain, this.ctx.currentTime);
  }

  /** Play the built-in ui plink for DOM button/card interactions.
   *  ui 音效不来自 /sounds，也不接受皮肤覆盖（皮肤只提供 tap/touch/slide）。 */
  public playUiSound() {
    if (this.effectVolume <= 0) return;
    // Init must run inside a user gesture in order for AudioContext.resume()
    // to succeed (Chrome/FF/Safari autoplay policy). Callers always invoke
    // from a click/pointer handler, so creating the ctx here is safe and
    // fixes the "no UI sound until a song is selected" problem.
    this.init();
    if (!this.ctx || !this.sfxGain) return;
    if (this.uiSoundBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.uiSoundBuffer;
      src.connect(this.sfxGain);
      src.onended = () => {
        try { src.disconnect(); } catch { /* already disconnected */ }
      };
      src.start();
      return;
    }
    // Last-resort fallback: use the same NeonSynth hit-voice graph.
    triggerHitVoice('ui', this.ctx, this.sfxGain, this.ctx.currentTime);
  }

  private startSynthesizedMusic(startOffset: number, leadInSec = 0) {
    if (!this.ctx || !this.bgmGain || !this.synthScore) return;
    // 清理上一轮调度（防御，stop/seek 也会走 clearSynth）。
    this.clearSynth();
    const { scoreReader } = this.ensureNeonSynth();
    scoreReader.startAtChartTime(
      this.ctx,
      this.bgmGain,
      this.synthScore,
      startOffset,
      leadInSec,
      this.playbackRate,
      this.synthScoreLoops,
    );
  }

  /** 取消合成调度；ScoreReader 负责停表并静默已排布的音符。 */
  private clearSynth(): void {
    this.clearSynthEndTimer();
    this.scoreReader?.stop();
  }
}

export const globalAudio = new AudioManager();

// HMR 进程级卸载：销毁单例持有的 AudioContext，避免模块重挂时旧 ctx 累积（P1-3 / R2-2）。
// 仅模块被热替换时触发；生产构建中 import.meta.hot 为 undefined，此分支不执行。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    globalAudio.dispose();
  });
}
