/* === 4. LiteAudio — ported from src/audio/AudioManager.ts ===
   * Primary path: Web Audio API (modern browsers).
   * Fallback path: HTML5 <audio> element (IE10/11, which lack Web Audio API
   *   entirely). Imported audio plays via blob URL. Synth-only charts have no
   *   BGM; their hit sounds are synthesized in JS (pre-rendered buffer, live
   *   oscillator, or a short generated data URI in HTML5 mode) — the lite build
   *   never requests /sounds. IE9 has no Blob and falls back or stays silent. */
  function LiteAudio() {
    this.ctx = null; this.masterGain = null; this.bgmGain = null; this.sfxGain = null;
    this.bgmSource = null; this.synthBpm = 140;
    this.synthScoreId = null; this.synthScoreLoops = false; this.synthEndTimer = null;
    this.scoreReader = null; this.chiptuneBank = null;
    this.startTime = 0; this.pauseTime = 0; this.isPlaying = false;
    this.userOffset = 0; this.leadInTime = 0; this.musicVolume = 0.8; this.effectVolume = 0.5;
    /* 兼容模式：谱面时钟改用 performance.now() 锚定的墙钟（而非 ctx.currentTime），
     * 使低帧率 / 音频卡顿时谱面仍平滑推进，不随音频定格。音频照常播放，但不再锁住谱面。 */
    this.compatMode = false; this.chartWallMs = 0;
    this.hasUploadedAudio = false; this.forceSynth = false; this.bgmBuffer = null;
    /* 只有"编辑器里手动导入"的音频才允许跨曲目复用（自定义谱面靠它出声）；
     * 服务器音频用完即弃，否则换到无音频谱面会继续放上一首。 */
    this.uploadedLocal = false;
    this.hitSoundBuffers = {}; this.disabled = false;
    /* Skin hit sounds are layered like textures: builtin procedural buffers are
     * the final fallback, skin-decoded buffers override them per note type. */
    this.builtinHitBuffers = {}; this.skinHitBuffers = {}; this.skinSoundToken = 0;
    /* HTML5 fallback (IE10/11, old Android): when true, BGM plays via <audio>.
     * htmlMetronomeEl is a generated short click loop used when there is no
     * uploaded audio and no Web Audio; it is intentionally separate from
     * htmlAudioEl so a cached upload never leaks into a synth-only chart. */
    this.useHtml5 = false; this.htmlAudioEl = null;
    this.htmlMetronomeEl = null; this.htmlMetronomeUrl = null;
    this.htmlMetronomeBpm = 0; this.htmlMetronomeLoopSec = 0;
    this.htmlMetronomeLoading = false; this.htmlMetronomeWaiters = [];
    /* HTML5 hit sounds: generated data URIs (no /sounds request in the lite build). */
    this.htmlHitSounds = null;
    /* 自然播完回调；pause/stop 不触发。 */
    this.onBgmEnded = null;
  }
  /* decodeAudioData 两代签名：老 WebKit 只走回调，现代引擎返回 Promise，且**两者都会触发**。
   * 用 done 去重，否则 onLoad 会被调用两次。 */
  function decodeOnce(ctx, data, onOk, onFail) {
    var done = false;
    var ok = function (buffer) { if (done) return; done = true; onOk(buffer); };
    var bad = function (err) { if (done) return; done = true; onFail(err || new Error(L('errDecode'))); };
    try {
      var p = ctx.decodeAudioData(data, ok, bad);
      if (p && typeof p.then === 'function') p.then(ok, bad);
    } catch (e) { bad(e); }
  }
  /* 老 WebKit（webkitAudioContext）可能只有 noteOn/noteOff，或 disconnect 必须带目标节点。
   * 这里统一兜底；失败也不抛，避免暂停路径被旧内核差异打断。 */
  function liteStartSource(node, when, offset) {
    try {
      if (typeof node.start === 'function') {
        if (when === undefined) node.start();
        else if (offset === undefined) node.start(when);
        else node.start(when, offset);
        return;
      }
    } catch (e) { /* try legacy noteOn below */ }
    try {
      var legacy = node.noteOn || node.webkitNoteOn;
      if (typeof legacy === 'function') {
        if (when === undefined) legacy.call(node);
        else if (offset === undefined) legacy.call(node, when);
        else legacy.call(node, when, offset);
      }
    } catch (e2) { /* old kernel cannot start this source */ }
  }
  function liteStopSource(node, when) {
    try {
      if (typeof node.stop === 'function') {
        if (when === undefined) node.stop(); else node.stop(when);
        return;
      }
    } catch (e) { /* try legacy noteOff below */ }
    try {
      var legacy = node.noteOff || node.webkitNoteOff;
      if (typeof legacy === 'function') {
        if (when === undefined) legacy.call(node); else legacy.call(node, when);
      }
    } catch (e2) { /* old kernel cannot stop this source */ }
  }
  function liteDisconnectNode(node, target) {
    try {
      if (target && typeof node.disconnect === 'function') node.disconnect(target);
      else if (typeof node.disconnect === 'function') node.disconnect();
    } catch (e) {
      try { if (typeof node.disconnect === 'function') node.disconnect(0); } catch (e2) { /* nothing else to try */ }
    }
  }
  LiteAudio.prototype.init = function () {
    if (this.useHtml5) return; /* already initialized as HTML5 fallback */
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      /* No Web Audio API. Imported BGM uses HTML5 <audio>; synth-only charts
       * use generated data-URI hit sounds (nothing is fetched from /sounds). */
      this.useHtml5 = true;
      if (legacyIsIE() && window.console) {
        console.log('[Lite] HTML5 audio mode', {
          documentMode: document.documentMode,
          blob: !!window.Blob,
          i16: !!window.Int16Array,
          dataView: !!window.DataView
        });
      }
      return;
    }
    try {
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain(); this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);
      this.bgmGain = this.ctx.createGain(); this.bgmGain.gain.value = this.musicVolume;
      this.bgmGain.connect(this.masterGain);
      this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = this.effectVolume;
      this.sfxGain.connect(this.masterGain);
      /* 打击音 / UI 音全部由 WebAudio 合成，不请求 /sounds。 */
      this.preRenderHitSounds();
    } catch (e) { this.disabled = true; }
  };
  /* Pre-render per-note-type hit sounds (tap/touch/slide) + the ui plink offline.
   * These synthesised buffers are the only Web Audio hit-sound source: the lite
   * build has no skin packaging and never loads /sounds. */
  LiteAudio.prototype.preRenderHitSounds = function () {
    var sr = this.ctx ? this.ctx.sampleRate : 44100;
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return;
    var self = this;
    var render = function (key, durSec, build) {
      try {
        var off = new OAC(1, Math.ceil(sr * durSec), sr);
        var out = off.createGain(); out.connect(off.destination);
        build(off, out);
        /* 现代实现返回 Promise；旧 WebKit 的 startRendering() 返回 void 且
         * 走 oncomplete（这里没挂 oncomplete，所以旧浏览器直接用
         * playHitSound 里的实时振荡器路径）。原先那条 `else if (result)`
         * 永远不会拿到 AudioBuffer，删掉。 */
        var result = off.startRendering();
        var store = function (b) {
          if (b) { self.builtinHitBuffers[key] = b; self.syncLiteHitBuffer(key); }
        };
        if (result && typeof result.then === 'function') result.then(store, function () {});
      } catch (e) { /* fall back to oscillator path per-call */ }
    };
    /* tap: triangle 880→1760 + sine 1320→2640, 0.18s */
    render('tap', 0.22, function (ctx, out) {
      var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'triangle'; o1.frequency.setValueAtTime(880, 0);
      o1.frequency.exponentialRampToValueAtTime(1760, 0.08);
      o2.type = 'sine'; o2.frequency.setValueAtTime(1320, 0);
      o2.frequency.exponentialRampToValueAtTime(2640, 0.12);
      g.gain.setValueAtTime(0.7, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.18);
      o1.connect(g); o2.connect(g); g.connect(out);
      o1.start(0); o2.start(0); o1.stop(0.18); o2.stop(0.18);
    });
    /* touch: sine 740→1480, 0.14s */
    render('touch', 0.18, function (ctx, out) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(740, 0);
      o.frequency.exponentialRampToValueAtTime(1480, 0.1);
      g.gain.setValueAtTime(0.6, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.14);
      o.connect(g); g.connect(out); o.start(0); o.stop(0.14);
    });
    /* slide: sawtooth 480→880 through lowpass 2200→800, 0.16s */
    render('slide', 0.2, function (ctx, out) {
      var o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(2200, 0); f.frequency.linearRampToValueAtTime(800, 0.16);
      o.type = 'sawtooth'; o.frequency.setValueAtTime(480, 0);
      o.frequency.exponentialRampToValueAtTime(880, 0.16);
      g.gain.setValueAtTime(0.32, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.16);
      o.connect(f); f.connect(g); g.connect(out); o.start(0); o.stop(0.16);
    });
    /* ui: crisp 2-note plink (sine 1240 + 1860 Hz, 60ms) — same recipe as the
     * full version, used for DOM button/card clicks (the only ui sound source:
     * nothing is packaged, nothing is fetched). */
    render('ui', 0.08, function (ctx, out) {
      var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1240;
      o2.type = 'sine'; o2.frequency.value = 1860;
      g.gain.setValueAtTime(0.35, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.06);
      o1.connect(g); o2.connect(g); g.connect(out);
      o1.start(0); o2.start(0); o1.stop(0.06); o2.stop(0.06);
    });
  };

  LiteAudio.prototype.syncLiteHitBuffer = function (slot) {
    var next = this.skinHitBuffers[slot] || this.builtinHitBuffers[slot];
    if (next) this.hitSoundBuffers[slot] = next;
    else delete this.hitSoundBuffers[slot];
  };

  /* Decode the current in-memory skin sound for each tap/touch/slide slot.
   * Missing or failed slots keep their current effective buffer; there is no
   * per-import candidate chain and no reset to builtin. */
  LiteAudio.prototype.applySkinSounds = function () {
    if (!this.ctx || typeof LiteSkin === 'undefined') return;
    var token = ++this.skinSoundToken;
    var ref = { audio: this };
    var ctx = this.ctx;
    var hitBuffers = this.hitSoundBuffers;
    var builtin = this.builtinHitBuffers;
    var skins = this.skinHitBuffers;
    function sync(slot) {
      var next = skins[slot] || builtin[slot];
      if (next) hitBuffers[slot] = next;
      else delete hitBuffers[slot];
    }
    function replace(slot, blob) {
      if (!blob) return; /* slot unchanged -> keep current effective buffer */
      var fr = new FileReader();
      fr.onerror = function () { /* keep previous skin sound */ };
      fr.onload = function () {
        decodeOnce(ctx, fr.result, function (buf) {
          if (token !== ref.audio.skinSoundToken) return;
          skins[slot] = buf;
          sync(slot);
        }, function () { /* decode failed -> keep previous skin sound */ });
      };
      fr.readAsArrayBuffer(blob);
    }
    var slots = ['tap', 'touch', 'slide'];
    for (var i = 0; i < slots.length; i++) {
      replace(slots[i], LiteSkin.soundBlob(slots[i]));
    }
  };

  /* 不再有 loadBuiltinSounds()：Lite 版不请求 ../sounds/。命中音只有三条路：
   * 内存皮肤包音效、preRenderHitSounds() 合成 buffer、实时振荡器兜底。 */
  LiteAudio.prototype.playHitSound = function (type) {
    if (this.useHtml5) {
      /* Only when there is no music: an uploaded/server track owns the only
       * reliable media element in IE. */
      if (!this.forceSynth || this.hasUploadedAudio) return;
      this.playHtml5HitSound(type || 'tap');
      return;
    }
    /* 0% 音效时不要创建 source / 走音频线程。 */
    if (this.effectVolume <= 0) return;
    if (!this.ctx || !this.sfxGain || this.disabled) return;
    var cleanup = function (node) { try { if (node) node.disconnect(); } catch (e) {} };
    var buf = this.hitSoundBuffers[type];
    if (buf) {
      /* IMPORTANT: AudioBufferSourceNode is one-shot. Without an onended
       * disconnect the node stays referenced by sfxGain and is never GC'd on
       * 旧 WebKit → nodes accumulate with every hit (multi-touch makes it
       * worse) and the tab eventually chokes. Release it once it finishes. */
      var src = this.ctx.createBufferSource(); src.buffer = buf;
      src.connect(this.sfxGain);
      src.onended = function () { cleanup(src); };
      src.start();
      return;
    }
    /* Oscillator fallback (pre-render not ready / failed). Per note type. */
    var t = this.ctx.currentTime, o, g, f;
    var stopCleanup = function (nodes) {
      for (var ni = 0; ni < nodes.length; ni++) {
        try { if (nodes[ni]) nodes[ni].disconnect(); } catch (e) {}
      }
    };
    if (type === 'touch') {
      o = this.ctx.createOscillator(); g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(740, t); o.frequency.exponentialRampToValueAtTime(1480, t + 0.1);
      g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(g); g.connect(this.sfxGain); o.start(t); o.stop(t + 0.14);
      o.onended = function () { stopCleanup([o, g]); };
    } else if (type === 'slide') {
      o = this.ctx.createOscillator(); g = this.ctx.createGain(); f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(2200, t); f.frequency.linearRampToValueAtTime(800, t + 0.16);
      o.type = 'sawtooth'; o.frequency.setValueAtTime(480, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.16);
      g.gain.setValueAtTime(0.32, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(f); f.connect(g); g.connect(this.sfxGain); o.start(t); o.stop(t + 0.16);
      o.onended = function () { stopCleanup([o, f, g]); };
    } else { /* tap (default) */
      o = this.ctx.createOscillator(); var o2 = this.ctx.createOscillator(); g = this.ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(1760, t + 0.08);
      o2.type = 'sine'; o2.frequency.setValueAtTime(1320, t); o2.frequency.exponentialRampToValueAtTime(2640, t + 0.12);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g); o2.connect(g); g.connect(this.sfxGain);
      o.start(t); o2.start(t); o.stop(t + 0.18); o2.stop(t + 0.18);
      o.onended = function () { stopCleanup([o, o2, g]); };
    }
  };
  /* Play the UI click sound (pre-rendered 1240/1860Hz plink, live oscillator as
   * backstop). init() runs here because callers are always inside a click
   * handler, which is the only place AudioContext creation/resume is allowed by
   * autoplay policy. */
  LiteAudio.prototype.playUiSound = function () {
    if (this.effectVolume <= 0) return;
    this.init();
    if (this.useHtml5) return; /* IE11: no Web Audio API → silent, but no error */
    if (!this.ctx || !this.sfxGain || this.disabled) return;
    var buf = this.hitSoundBuffers['ui'];
    if (buf) {
      var src = this.ctx.createBufferSource(); src.buffer = buf;
      src.connect(this.sfxGain);
      src.onended = function () { try { src.disconnect(); } catch (e) {} };
      src.start(); return;
    }
    var t = this.ctx.currentTime;
    var o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), g = this.ctx.createGain();
    o1.type = 'sine'; o1.frequency.value = 1240;
    o2.type = 'sine'; o2.frequency.value = 1860;
    g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o1.connect(g); o2.connect(g); g.connect(this.sfxGain);
    o1.start(t); o2.start(t); o1.stop(t + 0.06); o2.stop(t + 0.06);
    o1.onended = function () { try { o1.disconnect(); o2.disconnect(); g.disconnect(); } catch (e) {} };
  };
  LiteAudio.prototype.setOffset = function (sec) { this.userOffset = sec; };
  LiteAudio.prototype.setCompatMode = function (enabled) { this.compatMode = !!enabled; };
  /* 导入本地音频：无 Web Audio（IE11 / Android 2.3）走 blob URL + <audio>，
   * 有则 FileReader.readAsArrayBuffer → decodeAudioData。 */
  LiteAudio.prototype.loadAudioFile = function (file, onLoad, onError) {
    this.init();
    var self = this;
    if (this.useHtml5) {
      var createURL = (window.URL && window.URL.createObjectURL)
        || (window.webkitURL && window.webkitURL.createObjectURL);
      if (!createURL) { if (onError) onError(new Error(L('errImport'))); return; }
      var url = createURL(file);
      var audioEl = document.createElement('audio');
      try { audioEl.preload = 'auto'; } catch (e0) {}
      attachMediaEl(audioEl);
      audioEl.src = url;
      audioEl.volume = this.musicVolume;
      try { audioEl.load(); } catch (e1) {}
      /* IE11 supports loadedmetadata; 'canplay' fires when enough data to
       * start. Use both for cross-browser reliability. */
      var done = false;
      var onReady = function () {
        if (done) return; done = true;
        self.htmlAudioEl = audioEl;
        self.hasUploadedAudio = true; self.uploadedLocal = true; self.forceSynth = false;
        if (onLoad) onLoad({ duration: audioEl.duration || 0 });
      };
      audioEl.addEventListener('loadedmetadata', onReady);
      audioEl.addEventListener('canplay', onReady);
      audioEl.addEventListener('error', function () {
        if (done) return; done = true;
        if (onError) onError(new Error(L('errAudioDecode')));
      });
      return;
    }
    if (!this.ctx) { if (onError) onError(new Error('AudioContext unavailable')); return; }
    var decodeBuffer = function (arrayBuffer) {
      if (!arrayBuffer) { if (onError) onError(new Error(L('errRead'))); return; }
      var success = function (buffer) {
        self.bgmBuffer = buffer; self.hasUploadedAudio = true; self.uploadedLocal = true; self.forceSynth = false;
        if (onLoad) onLoad(buffer);
      };
      var failure = function (err) { if (onError) onError(err || new Error(L('errDecode'))); };
      decodeOnce(self.ctx, arrayBuffer, success, failure);
    };
    if (!window.FileReader) { if (onError) onError(new Error(L('errImport'))); return; }
    var reader = new FileReader();
    reader.onload = function () { decodeBuffer(reader.result); };
    reader.onerror = function () { if (onError) onError(new Error(L('errRead'))); };
    reader.readAsArrayBuffer(file);
  };

  /* Abort a download after this long with NO bytes received. Reset on every
   * progress event, so a slow-but-moving download is never killed — only a
   * genuinely stalled one is. */
  var AUDIO_IDLE_MS = 25000;
  /* Android 2.3 的媒体元素只有在文档里才会开始加载，否则一个事件都不来（只能等到超时）。
   * 用 1px 隐藏容器而不是 display:none —— 后者同样可能不触发加载。 */
  function attachMediaEl(el) {
    if (!el || !document.body) return;
    var host = document.getElementById('lite-media-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'lite-media-host';
      host.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;';
      document.body.appendChild(host);
    }
    try { host.appendChild(el); } catch (e) {}
  }
  /* HTML5 路径空闲窗口更宽：老 Android 要攒够缓冲才报 canplay，比 XHR 全量下载还慢。 */
  var HTML5_AUDIO_IDLE_MS = 45000;

  /* lamejs uses Math.log10 internally; IE11 has every Math function except
   * this ES6 addition, which made MP3 encoding throw "对象不支持 log10 属性或方法". */
  if (!Math.log10) {
    Math.log10 = function (x) { return Math.log(x) / Math.LN10; };
  }

  /* === Generated HTML5 metronome (browsers without Web Audio) ===
   * No external audio assets: synthesize a 4-beat click loop in JS, wrap it in
   * WAV for normal browsers and only load lamejs for IE (which wants MP3).
   * IE9 has no Blob, so it stays silent; IE10+ can use this path. */
  var LAMEJS_CDNS = window.__NO_REMOTE_SCRIPTS__ ? [] : [
    'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js',
    'https://unpkg.com/lamejs@1.2.1/lame.min.js'
  ];
  var METRONOME_SAMPLE_RATE = 44100;
  var liteLameWaiters = null;

  function legacyUrlApi() {
    return window.URL || window.webkitURL || null;
  }
  function legacyCanMakeBlobAudio() {
    if (!window.Blob || !window.Int16Array || !window.DataView) return false;
    /* IE11's media stack is unreliable with blob: URLs; it uses a data: URI
     * instead, which needs no createObjectURL. Other browsers keep Blob URLs. */
    if (legacyIsIE()) return true;
    var u = legacyUrlApi();
    return !!(u && u.createObjectURL);
  }
  function legacyIsIE() {
    /* Safari 2 can be configured with an MSIE UA. documentMode exists only in
     * real IE, so behaviour must not follow a spoofed user agent. */
    return !!document.documentMode;
  }
  function legacyBpm(v) {
    v = Number(v);
    if (!isFinite(v)) return 140;
    return Math.max(20, Math.min(400, v));
  }
  function buildMetronomePcm(bpm) {
    var sr = METRONOME_SAMPLE_RATE;
    var safeBpm = legacyBpm(bpm);
    var beatSec = 60 / safeBpm;
    var loopSec = beatSec * 4;
    var len = Math.ceil(loopSec * sr);
    var data = new Int16Array(len);
    for (var beat = 0; beat < 4; beat++) {
      var accent = beat === 0;
      var freq = accent ? 1568 : 1046;
      var amp = accent ? 0.82 : 0.46;
      var start = Math.round(beat * beatSec * sr);
      var clickLen = Math.min(Math.floor(0.055 * sr), len - start);
      for (var i = 0; i < clickLen; i++) {
        var t = i / sr;
        var env = Math.exp(-t * 55);
        var v = (Math.sin(2 * Math.PI * freq * t)
          + Math.sin(2 * Math.PI * freq * 2 * t) * 0.22) * env * amp;
        v = Math.max(-1, Math.min(1, v));
        data[start + i] += Math.round(v * 32767);
      }
    }
    return { data: data, sampleRate: sr, loopSec: loopSec };
  }
  function buildHitPcm(type) {
    var sr = METRONOME_SAMPLE_RATE;
    var dur = type === 'slide' ? 0.16 : 0.11;
    var f0 = type === 'touch' ? 1320 : (type === 'slide' ? 880 : 1760);
    var f1 = type === 'touch' ? 740 : (type === 'slide' ? 480 : 880);
    var len = Math.ceil(dur * sr);
    var data = new Int16Array(len);
    for (var i = 0; i < len; i++) {
      var t = i / sr;
      var p = i / len;
      var freq = f0 + (f1 - f0) * p;
      var env = Math.exp(-t * (type === 'slide' ? 18 : 30));
      var v = Math.sin(2 * Math.PI * freq * t) * env * 0.62;
      data[i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    }
    return { data: data, sampleRate: sr, loopSec: dur };
  }
  function writeAscii(view, offset, str) {
    for (var i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }
  function encodeWavBlob(pcm) {
    var data = pcm.data;
    var buffer = new ArrayBuffer(44 + data.length * 2);
    var view = new DataView(buffer);
    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + data.length * 2, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, pcm.sampleRate, true);
    view.setUint32(28, pcm.sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, data.length * 2, true);
    for (var i = 0; i < data.length; i++) view.setInt16(44 + i * 2, data[i], true);
    return new Blob([buffer], { type: 'audio/wav' });
  }
  function loadLameJs(callback) {
    if (window.lamejs && window.lamejs.Mp3Encoder) { callback(window.lamejs); return; }
    if (liteLameWaiters) { liteLameWaiters.push(callback); return; }
    liteLameWaiters = [callback];
    var index = 0;
    var finish = function (lame) {
      var list = liteLameWaiters || [];
      liteLameWaiters = null;
      for (var i = 0; i < list.length; i++) list[i](lame || null);
    };
    var tryNext = function () {
      if (index >= LAMEJS_CDNS.length) {
        if (window.console) console.warn('[Lite] lamejs unavailable');
        finish(null);
        return;
      }
      var url = LAMEJS_CDNS[index++];
      if (window.console) console.log('[Lite] lamejs loading', url);
      var s = document.createElement('script');
      var done = false;
      var timer = window.setTimeout(function () {
        if (done) return;
        done = true;
        if (window.console) console.warn('[Lite] lamejs timeout', url);
        tryNext();
      }, 5000);
      s.onload = function () {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (window.lamejs && window.lamejs.Mp3Encoder) {
          if (window.console) console.log('[Lite] lamejs loaded');
          finish(window.lamejs);
        } else {
          if (window.console) console.warn('[Lite] lamejs loaded without global', url);
          tryNext();
        }
      };
      s.onerror = function () {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (window.console) console.warn('[Lite] lamejs load failed', url);
        tryNext();
      };
      s.src = url;
      (document.head || document.getElementsByTagName('head')[0] || document.body).appendChild(s);
    };
    tryNext();
  }
  function encodeMp3Blob(pcm, callback) {
    loadLameJs(function (lame) {
      if (!lame || !lame.Mp3Encoder) { callback(null); return; }
      try {
        /* 64 kbps mono is plenty for a click and keeps the IE data URI small. */
        var enc = new lame.Mp3Encoder(1, pcm.sampleRate, 64);
        var data = pcm.data;
        var block = 1152;
        var parts = [];
        for (var i = 0; i < data.length; i += block) {
          var out = enc.encodeBuffer(data.subarray(i, Math.min(i + block, data.length)));
          if (out.length) parts.push(new Uint8Array(out));
        }
        var tail = enc.flush();
        if (tail.length) parts.push(new Uint8Array(tail));
        if (window.console) console.log('[Lite] metronome mp3 encoded', parts.length);
        callback(new Blob(parts, { type: 'audio/mpeg' }));
      } catch (e) {
        if (window.console) console.warn('[Lite] metronome mp3 encode failed', e);
        callback(null);
      }
    });
  }
  function blobToDataUrl(blob, callback) {
    if (!window.FileReader) { callback(null); return; }
    var done = false;
    var finish = function (value) {
      if (done) return;
      done = true;
      callback(value || null);
    };
    var timer = window.setTimeout(function () {
      if (window.console) console.warn('[Lite] metronome dataurl timeout');
      finish(null);
    }, 3000);
    try {
      var reader = new FileReader();
      reader.onload = function () { window.clearTimeout(timer); finish(reader.result); };
      reader.onerror = function () { window.clearTimeout(timer); finish(null); };
      reader.readAsDataURL(blob);
    } catch (e) { window.clearTimeout(timer); finish(null); }
  }
  function makeMetronomeBlob(bpm, callback) {
    if (!legacyCanMakeBlobAudio()) { callback(null); return; }
    var pcm = buildMetronomePcm(bpm);
    if (legacyIsIE()) encodeMp3Blob(pcm, function (blob) { callback(blob, pcm.loopSec); });
    else {
      var blob = null;
      try { blob = encodeWavBlob(pcm); } catch (e) { blob = null; }
      callback(blob, pcm.loopSec);
    }
  }

  /* Fetch + decode an audio URL. The decoded AudioBuffer is handed to `onLoad`
   * WITHOUT touching this instance's state, so the menu can prefetch into its
   * own cache and adopt the buffer only when it actually starts playing — a
   * prefetched buffer must never leak into a chart that has no audio of its own.
   *
   * Slow / stalled networks: previously this had no timeout at all, so a dead
   * connection left the UI hanging with no feedback forever. Now a stalled
   * download is aborted and reported. `onProgress(loaded,total)` is XHR2-only
   * (IE10+); without it the request still works, just without a percentage and
   * with the timer acting as a plain total timeout.
   * HTML5 mode (IE11 without Web Audio) cannot decode to a buffer, so callers
   * there must use loadAudioUrl, which handles the <audio> element path.
   *
   * `onDecode()` fires once the bytes are all in and CPU-side decoding begins.
   * That phase has no progress of its own and can take a noticeable while for a
   * multi-MB file on a weak device, so the UI uses it to switch to a
   * "decoding" label instead of freezing on the last percentage. */
  LiteAudio.prototype.decodeAudioUrl = function (url, onLoad, onError, onProgress, onDecode) {
    this.init();
    var self = this;
    if (this.useHtml5 || !this.ctx) {
      if (onError) onError(new Error('decodeAudioUrl unavailable'));
      return;
    }
    var xhr = new XMLHttpRequest();
    var finished = false;
    var timer = 0;
    function finish(err, buffer) {
      if (finished) return;
      finished = true;
      if (timer) { window.clearTimeout(timer); timer = 0; }
      if (err) { if (onError) onError(err); }
      else { if (onLoad) onLoad(buffer); }
    }
    function armTimer() {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        /* Report BEFORE aborting: abort() fires readystatechange synchronously
         * with status 0, which would otherwise win the race with a vaguer error. */
        finish(new Error(L('errTimeout')));
        try { xhr.abort(); } catch (e) {}
      }, AUDIO_IDLE_MS);
    }
    try {
      xhr.open('GET', url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), true);
    } catch (e) { finish(e); return; }
    /* 这条路径只在有 Web Audio 时走到，那些浏览器都有 XHR2。 */
    xhr.responseType = 'arraybuffer';
    if (onProgress) {
      xhr.onprogress = function (e) {
        armTimer();
        onProgress(e ? e.loaded : 0, (e && e.lengthComputable) ? e.total : 0);
      };
    }
    xhr.onload = function () {
      if (xhr.status < 200 || xhr.status >= 300) { finish(new Error('HTTP ' + xhr.status)); return; }
      /* Download done — from here on it is CPU-side decode with no progress of
       * its own (this also covers a response served straight from the HTTP
       * cache, where no progress event fires at all). */
      if (onDecode) onDecode();
      var success = function (buffer) { finish(null, buffer); };
      var failure = function (err) { finish(err || new Error(L('errDecode'))); };
      decodeOnce(self.ctx, xhr.response, success, failure);
    };
    xhr.onerror = function () { finish(new Error(L('errNet'))); };
    armTimer();
    xhr.send();
  };

  /* 无 Web Audio 时用 <audio> 播放，没有解码步骤。
   * 超时按"空闲"算而不是"总时长"：慢速网络下正常下载不该被判成卡死。 */
  LiteAudio.prototype.loadAudioUrl = function (url, onLoad, onError, onProgress, onDecode) {
    this.init();
    var self = this;
    if (this.useHtml5) {
      var audioEl = document.createElement('audio');
      /* WebKit 531 (Safari 4) 只认 autobuffer，没有 preload —— 两个都设。
       * 缺了 autobuffer 时老 WebKit 可能不做主动缓冲，progress/loadeddata 一个都不来。 */
      try { audioEl.preload = 'auto'; } catch (e) {}
      try { audioEl.setAttribute('autobuffer', 'autobuffer'); } catch (e0) {}
      audioEl.volume = this.musicVolume;

      /* Safari 4 (WebKit 531) 实测 createElement('audio') 得到的元素没有媒体接口：
       * readyState/networkState/buffered 全 undefined，媒体事件零触发。此时再多的监听
       * 和轮询也等不到结果，只会 45s 后误报"网络较慢"。直接降级，别空等。 */
      if (typeof audioEl.readyState !== 'number' || typeof audioEl.canPlayType !== 'function') {
        if (onError) onError(new Error(L('errAudioLoad') + ' (no media interface)'));
        return;
      }

      var done = false;
      var timer = 0;
      var poll = 0;
      function cleanup() {
        if (timer) { window.clearTimeout(timer); timer = 0; }
        if (poll) { window.clearInterval(poll); poll = 0; }
      }
      function succeed() {
        if (done) return;
        done = true; cleanup();
        self.htmlAudioEl = audioEl;
        self.hasUploadedAudio = true; self.uploadedLocal = false; self.forceSynth = false;
        if (onLoad) onLoad({ duration: audioEl.duration || 0 });
      }
      function fail(err) {
        if (done) return;
        done = true; cleanup();
        if (onError) onError(err);
      }
      function armTimer() {
        if (done) return;
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          fail(new Error(L('errTimeout')));
        }, HTML5_AUDIO_IDLE_MS);
      }
      function onProgressEvent() { armTimer(); }

      /* 监听器先挂、src / load 后设：避免资源就绪过快时事件在监听前派发被漏掉。 */
      audioEl.addEventListener('progress', onProgressEvent);
      audioEl.addEventListener('loadeddata', onProgressEvent);
      audioEl.addEventListener('loadedmetadata', succeed);
      audioEl.addEventListener('canplay', succeed);
      audioEl.addEventListener('error', function () {
        /* 带上 code：1 中断 / 2 网络 / 3 解码 / 4 格式不支持，便于区分失败原因 */
        var code = audioEl.error ? audioEl.error.code : 0;
        fail(new Error(L('errAudioLoad') + (code ? ' (code ' + code + ')' : '')));
      });

      attachMediaEl(audioEl);
      armTimer();

      /* 事件模型兜底：部分老 WebKit 对动态创建的 <audio> 不派发上述事件（或在监听器
       * 挂上前就派发完了）。轮询 readyState —— HAVE_CURRENT_DATA(2) 足以读 duration
       * 并开播。轮询本身不重置超时计时器，避免资源卡死时永远不报错。 */
      poll = window.setInterval(function () {
        if (done) { cleanup(); return; }
        try {
          if (audioEl.readyState >= 2) { succeed(); return; }
          if (audioEl.error) {
            var code = audioEl.error.code || 0;
            fail(new Error(L('errAudioLoad') + (code ? ' (code ' + code + ')' : '')));
            return;
          }
        } catch (e1) {}
      }, 200);

      /* src / load 放到最后，确保上面的事件与轮询两条路都已就位。 */
      audioEl.src = url;
      try { audioEl.load(); } catch (e2) {}
      return;
    }
    this.decodeAudioUrl(url, function (buffer) {
      self.bgmBuffer = buffer; self.hasUploadedAudio = true; self.uploadedLocal = false; self.forceSynth = false;
      if (onLoad) onLoad(buffer);
    }, onError, onProgress, onDecode);
  };

  LiteAudio.prototype.setMusicVolume = function (v) {
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.useHtml5) {
      if (this.htmlAudioEl) this.htmlAudioEl.volume = this.musicVolume;
      if (this.htmlMetronomeEl) this.htmlMetronomeEl.volume = this.musicVolume;
      return;
    }
    if (this.bgmGain && this.ctx) {
      /* 暂停期间调音量不要顺手把 BGM 解除静音。 */
      if (!this.isPlaying) { this.bgmGain.gain.value = 0; return; }
      /* setTargetAtTime 从最早的 Web Audio 草案就在 AudioParam 上，
       * 原来那条 `else gain.value = ...` 永远不会命中。 */
      this.bgmGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.015);
    }
  };
  LiteAudio.prototype.setEffectVolume = function (v) {
    this.effectVolume = Math.max(0, Math.min(1, v));
    if (this.useHtml5) {
      if (this.htmlHitSounds) {
        for (var id in this.htmlHitSounds) {
          if (this.htmlHitSounds.hasOwnProperty(id)) this.htmlHitSounds[id].volume = this.effectVolume;
        }
      }
      return;
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.effectVolume, this.ctx.currentTime, 0.015);
    }
  };
  LiteAudio.prototype.setSynthesizedTrack = function (bpm, scoreId) {
    this.init();
    /* HTML5 mode: no BGM, but preload hit sounds; Web Audio mode uses
     * ScoreReader. */
    this.forceSynth = true; this.synthBpm = bpm; this.synthScoreId = scoreId || null;
    /* A previous server/uploaded track must not satisfy the HTML5 branch. */
    this.hasUploadedAudio = false; this.uploadedLocal = false; this.bgmBuffer = null;
    this.prepareHtml5HitSounds();
  };
  /* Lazily build/reuse the generated 4-beat click loop. WAV for normal
   * browsers; IE goes through lamejs (remote script) because IE's <audio>
   * does not accept WAV reliably. */
  LiteAudio.prototype.ensureHtmlMetronome = function (bpm, callback) {
    var self = this;
    if (!this.useHtml5 || !legacyCanMakeBlobAudio()) {
      if (legacyIsIE() && window.console) {
        console.log('[Lite] metronome unavailable', {
          html5: this.useHtml5,
          blob: !!window.Blob,
          i16: !!window.Int16Array,
          dataView: !!window.DataView
        });
      }
      callback(null);
      return;
    }
    var safeBpm = legacyBpm(bpm);
    if (this.htmlMetronomeEl && this.htmlMetronomeBpm === safeBpm) {
      callback(this.htmlMetronomeEl);
      return;
    }
    if (this.htmlMetronomeLoading) {
      this.htmlMetronomeWaiters.push(callback);
      return;
    }
    this.htmlMetronomeLoading = true;
    this.htmlMetronomeWaiters.push(callback);
    makeMetronomeBlob(safeBpm, function (blob, loopSec) {
      self.htmlMetronomeLoading = false;
      var waiters = self.htmlMetronomeWaiters;
      self.htmlMetronomeWaiters = [];
      if (!blob) {
        for (var i = 0; i < waiters.length; i++) waiters[i](null);
        return;
      }
      var finish = function (src, revoke) {
        if (legacyIsIE() && window.console) {
          console.log('[Lite] metronome source', src ? ('len=' + src.length) : 'none');
        }
        if (!src) {
          if (window.console) console.warn('[Lite] metronome source unavailable');
          for (var j = 0; j < waiters.length; j++) waiters[j](null);
          return;
        }
        var urlApi = legacyUrlApi();
        if (revoke && urlApi && self.htmlMetronomeUrl) {
          try { urlApi.revokeObjectURL(self.htmlMetronomeUrl); } catch (e0) {}
        }
        var el = document.createElement('audio');
        try { el.preload = 'auto'; } catch (e1) {}
        try { el.loop = true; } catch (e2) {}
        attachMediaEl(el);
        self.htmlMetronomeEl = el;
        self.htmlMetronomeUrl = revoke ? src : null;
        self.htmlMetronomeBpm = safeBpm;
        self.htmlMetronomeLoopSec = loopSec || (240 / safeBpm);
        el.volume = self.musicVolume;
        /* Some old media stacks ignore `loop`; restart manually on ended. */
        el.onended = function () {
          if (!self.isPlaying || self.htmlMetronomeEl !== el) return;
          try { el.currentTime = 0; el.play(); } catch (e3) {}
        };
        el.onerror = function () {
          if (window.console) {
            console.warn('[Lite] metronome media error', el.error && el.error.code);
          }
        };
        el.src = src;
        try { el.load(); } catch (e4) {}
        for (var k = 0; k < waiters.length; k++) waiters[k](el);
      };
      if (legacyIsIE()) {
        /* IE11 does not reliably play blob: URLs in <audio>. Use a data URI
         * generated from the same MP3 bytes. */
        blobToDataUrl(blob, function (dataUrl) { finish(dataUrl, false); });
      } else {
        var urlApi = legacyUrlApi();
        if (!urlApi) finish(null, false);
        else finish(urlApi.createObjectURL(blob), true);
      }
    });
  };

  /* 没有 Web Audio 时的 HTML5 命中音：直接把 buildHitPcm 生成的 PCM 包成
   * WAV / MP3（IE）data URI 交给 <audio>，**不再请求 ../sounds/**。
   * 生成失败（老浏览器缺 Blob / lamejs 不可用）时该音效保持静音，不影响游玩。 */
  LiteAudio.prototype.prepareHtml5HitSounds = function () {
    if (!this.useHtml5 || this.htmlHitSounds) return;
    var self = this;
    var types = ['tap', 'touch', 'slide'];
    this.htmlHitSounds = {};
    for (var i = 0; i < types.length; i++) {
      (function (type) {
        var el = document.createElement('audio');
        try { el.preload = 'auto'; } catch (e0) {}
        el.volume = self.effectVolume;
        attachMediaEl(el);
        el.onerror = function () {
          if (window.console) {
            console.warn('[Lite] hit sound media error', type, el.error && el.error.code);
          }
        };
        self.htmlHitSounds[type] = el;
        self.synthesizeHtml5HitSound(type, function (url) {
          if (!url) return;
          el.src = url;
          try { el.load(); } catch (e1) {}
        });
      })(types[i]);
    }
  };

  LiteAudio.prototype.synthesizeHtml5HitSound = function (type, callback) {
    /* 老浏览器可能缺 Int16Array / DataView / Blob：直接静音，不能抛错中断开游。 */
    if (!legacyCanMakeBlobAudio()) { callback(null); return; }
    var pcm;
    try { pcm = buildHitPcm(type); } catch (e0) { callback(null); return; }
    var finish = function (blob) {
      if (!blob) { callback(null); return; }
      blobToDataUrl(blob, callback);
    };
    if (legacyIsIE()) encodeMp3Blob(pcm, finish);
    else {
      var blob = null;
      try { blob = encodeWavBlob(pcm); } catch (e) { blob = null; }
      finish(blob);
    }
  };

  LiteAudio.prototype.playHtml5HitSound = function (type) {
    var el = this.htmlHitSounds && this.htmlHitSounds[type || 'tap'];
    if (!el) return;
    el.volume = this.effectVolume;
    try {
      el.currentTime = 0;
      var p = el.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  };

  /* Pre-build the click loop before the game clock starts. The menu calls this
   * from the Start button so lamejs encoding cannot burn the lead-in. */
  LiteAudio.prototype.prepareHtmlMetronome = function (bpm, callback) {
    if (!this.useHtml5 || !this.forceSynth) { callback(false); return; }
    this.ensureHtmlMetronome(bpm, function (el) { callback(!!el); });
  };

  LiteAudio.prototype.startHtmlMetronome = function (audioStartSec, leadInSec) {
    var self = this;
    if (legacyIsIE() && window.console) {
      console.log('[Lite] metronome start', this.synthBpm, 'html5=' + this.useHtml5);
    }
    this.ensureHtmlMetronome(this.synthBpm, function (el) {
      if (!el || !self.isPlaying) return;
      var loopSec = self.htmlMetronomeLoopSec || (240 / legacyBpm(self.synthBpm));
      var phase = Math.max(0, audioStartSec || 0) % loopSec;
      var playNow = function () {
        if (!self.isPlaying) return;
        try { el.currentTime = phase; } catch (e) {}
        el.volume = self.musicVolume;
        try {
          var p = el.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function () {
              if (window.console) console.warn('[Lite] metronome play rejected');
            });
          }
        } catch (e0) {
          if (window.console) console.warn('[Lite] metronome play failed', e0);
        }
      };
      var start = function () {
        if (!self.isPlaying) return;
        /* IE11 throws/silently ignores play() before metadata is ready. */
        if (el.readyState >= 2) { playNow(); return; }
        var done = false;
        var ready = function () {
          if (done) return;
          done = true;
          try {
            el.removeEventListener('canplay', ready);
            el.removeEventListener('loadedmetadata', ready);
          } catch (e1) {}
          playNow();
        };
        try {
          el.addEventListener('canplay', ready);
          el.addEventListener('loadedmetadata', ready);
        } catch (e2) {}
        window.setTimeout(ready, 900);
      };
      if (leadInSec > 0) window.setTimeout(start, leadInSec * 1000);
      else start();
    });
  };

  /* Time-coordinate contract (mirrors the full build's AudioManager):
   * every public method speaks CHART TIME, i.e. the same coordinate
   * getCurrentTime() returns. The userOffset conversion happens inside this
   * class and nowhere else — callers must never add or subtract it.
   *   chartTime = audioTime + userOffset
   * @param startChartSec chart-time position to start from. */
  LiteAudio.prototype.play = function (startChartSec, leadInSec) {
    this.init();
    leadInSec = leadInSec || 0;
    this.leadInTime = leadInSec;
    /* The single chart -> audio conversion point (mirrors AudioManager.play).
     * NOT clamped: audioStartSec may be negative (positive offset — the song
     * hasn't begun yet, stays silent) OR positive (negative offset — the song
     * is ALREADY partway when the chart starts, so audio must begin DURING the
     * lead-in rather than wait until beat 0 and then jump to a middle offset). */
    var audioStartSec = (startChartSec || 0) - this.userOffset;
    /* 兼容模式：锚定墙钟，使 getCurrentTime() 在 compat 下读到
     * startChartSec - leadInSec（(audioStartSec - leadInSec) + userOffset 化简后
     * 抵消 userOffset）。必须在 audioStartSec 求定之后——否则 undefined → NaN 定格。 */
    if (this.compatMode) this.chartWallMs = now() - (audioStartSec - leadInSec) * 1000;
    var self = this;
    /* 负延迟时歌曲已进行到 audioStartSec，lead-in 需按该值缩短（甚至无需等待）。 */
    var effLeadIn = Math.max(0, leadInSec - audioStartSec);
    if (this.useHtml5) {
      this.stop();
      this.isPlaying = true;
      /* Shift start time forward so that getCurrentTime() returns
       * startChartSec - leadInSec immediately, matching the Web Audio path. */
      this.startTime = now() - (audioStartSec - leadInSec) * 1000;
      /* No Web Audio + no uploaded audio: leave BGM silent. Hit sounds are
       * triggered per judgement instead of a long looping metronome. */
      if (this.forceSynth && !this.hasUploadedAudio) {
        return;
      }
      if (this.htmlAudioEl) {
        try { this.htmlAudioEl.currentTime = Math.max(0, audioStartSec); } catch (e) {}
        this.htmlAudioEl.volume = this.musicVolume;
        this.htmlAudioEl.onended = function () {
          if (!self.isPlaying) return;
          self.isPlaying = false;
          if (self.onBgmEnded) self.onBgmEnded();
        };
        /* Negative offset: the song is already partway, so start as soon as the
         * (possibly zero) shortened lead-in elapses instead of the full leadIn. */
        if (effLeadIn > 0) {
          window.setTimeout(function () {
            if (!self.isPlaying) return;
            var p = self.htmlAudioEl.play();
            if (p && typeof p.catch === 'function') p.catch(function () { /* autoplay blocked */ });
          }, effLeadIn * 1000);
        } else {
          var p = this.htmlAudioEl.play();
          if (p && typeof p.catch === 'function') p.catch(function () { /* autoplay blocked */ });
        }
      }
      return;
    }
    if (!this.ctx) return; this.stop();
    this.setBgmGainImmediate(this.musicVolume);
    /* startTime is anchored so getCurrentTime() returns startChartSec - leadInSec
     * right after play() and counts up normally. Real audio begins when the
     * chart clock reaches the offset (baseStart), from the song's beginning
     * (offset 0); for negative offset that is DURING the lead-in. For a mid-song
     * resume (baseStart in the past) we start now from the current audio position. */
    this.startTime = this.ctx.currentTime - audioStartSec + leadInSec;
    this.isPlaying = true;
    var useBuffer = this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer;
    var baseStart = this.ctx.currentTime + leadInSec - audioStartSec;
    if (useBuffer && this.bgmBuffer && this.bgmGain) {
      var src = this.ctx.createBufferSource(); src.buffer = this.bgmBuffer;
      this.bgmSource = src;
      src.connect(this.bgmGain);
      src.onended = function () {
        /* stop() 会先置空 bgmSource，因此这里只在自然播完时通知。 */
        if (self.bgmSource !== src) return;
        self.bgmSource = null;
        self.isPlaying = false;
        if (self.onBgmEnded) self.onBgmEnded();
      };
      if (baseStart >= this.ctx.currentTime) {
        liteStartSource(src, baseStart, 0);
      } else {
        liteStartSource(src, this.ctx.currentTime, audioStartSec);
      }
    } else {
      this.startSynthesizedMusic(Math.max(0, audioStartSec), effLeadIn);
    }
  };
  LiteAudio.prototype.seek = function (targetChartSec) {
    if (!this.isPlaying) return;
    var audioTarget = (targetChartSec || 0) - this.userOffset;
    if (this.compatMode) this.chartWallMs = now() - audioTarget * 1000;
    var self = this;
    if (this.useHtml5) {
      this.startTime = now() - audioTarget * 1000;
      if (this.htmlAudioEl && !this.forceSynth) {
        try { this.htmlAudioEl.currentTime = Math.max(0, audioTarget); } catch (e) {}
      }
      return;
    }
    if (!this.ctx) return;
    this.startTime = this.ctx.currentTime - audioTarget;
    var useBuffer = this.hasUploadedAudio && !this.forceSynth && this.bgmBuffer;
    if (useBuffer && this.bgmBuffer && this.bgmGain) {
      if (this.bgmSource) {
        var oldSrc = this.bgmSource;
        this.bgmSource = null;
        liteStopSource(oldSrc);
        liteDisconnectNode(oldSrc, this.bgmGain);
      }
      var src = this.ctx.createBufferSource(); src.buffer = this.bgmBuffer;
      this.bgmSource = src;
      src.connect(this.bgmGain);
      src.onended = function () {
        if (self.bgmSource !== src) return;
        self.bgmSource = null;
        self.isPlaying = false;
        if (self.onBgmEnded) self.onBgmEnded();
      };
      var when = audioTarget >= 0 ? this.ctx.currentTime : this.ctx.currentTime - audioTarget;
      var offset = Math.max(0, audioTarget);
      liteStartSource(src, when, offset);
    } else if (this.scoreReader && this.scoreReader.getSnapshot().isPlaying) {
      this.clearSynthEndTimer();
      this.scoreReader.seek(audioTarget);
    }
  };
  LiteAudio.prototype.setBgmGainImmediate = function (value) {
    if (!this.bgmGain) return;
    try { this.bgmGain.gain.value = value; } catch (e) { /* gain param unavailable */ }
  };
  LiteAudio.prototype.pause = function () { if (!this.isPlaying) return; this.pauseTime = this.getCurrentTime(); this.stop(); };
  LiteAudio.prototype.clearSynthEndTimer = function () {
    if (this.synthEndTimer !== null) {
      clearTimeout(this.synthEndTimer);
      this.synthEndTimer = null;
    }
  };
  LiteAudio.prototype.hasFiniteBgm = function () {
    if (this.useHtml5) return !!this.htmlAudioEl;
    if (this.hasUploadedAudio && this.bgmBuffer && !this.forceSynth) return true;
    return !!(this.forceSynth && !this.synthScoreLoops && this.synthScoreId);
  };
  LiteAudio.prototype.stop = function () {
    this.isPlaying = false;
    this.clearSynthEndTimer();
    if (this.useHtml5) {
      if (this.htmlAudioEl) { try { this.htmlAudioEl.pause(); } catch (e) {} }
      if (this.htmlMetronomeEl) { try { this.htmlMetronomeEl.pause(); } catch (e2) {} }
      return;
    }
    /* 硬静音：老内核里 stop()/disconnect() 可能不可用或抛错，但 gain.value 一定有效。 */
    this.setBgmGainImmediate(0);
    if (this.bgmSource) {
      liteStopSource(this.bgmSource);
      liteDisconnectNode(this.bgmSource, this.bgmGain);
      this.bgmSource = null;
    }
    if (this.scoreReader) { try { this.scoreReader.stop(); } catch (e) {} }
  };
  LiteAudio.prototype.getCurrentTime = function () {
    if (!this.isPlaying) return this.pauseTime;
    /* 兼容模式：谱面时钟走 performance.now() 墙钟，与音频解耦，避免音频
     * 卡顿/低帧率时谱面跟着定格。userOffset 已在 chartWallMs 锚定中体现。 */
    if (this.compatMode) return (now() - this.chartWallMs) / 1000 + this.userOffset;
    if (this.useHtml5) {
      /* Prefer audioEl.currentTime (actual playback position) over wall clock
       * for accuracy. Fall back to wall clock if no audio element (silent mode).
       *
       * Note: during the lead-in period, the audio element hasn't started
       * playing yet, so currentTime stays at offsetSec. We use the wall
       * clock (startTime-based) instead, which advances smoothly through
       * the lead-in period. Once audio starts, currentTime will be correct. */
      /* The generated metronome intentionally loops every 4 beats; its
       * currentTime cannot be the chart clock. Use the wall clock instead. */
      if (this.forceSynth && !this.hasUploadedAudio) {
        return (now() - this.startTime) / 1000 + this.userOffset;
      }
      if (this.htmlAudioEl && isFinite(this.htmlAudioEl.currentTime) &&
          now() - this.startTime >= this.leadInTime * 1000) {
        return this.htmlAudioEl.currentTime + this.userOffset;
      }
      return (now() - this.startTime) / 1000 + this.userOffset;
    }
    if (!this.ctx) return this.pauseTime;
    return (this.ctx.currentTime - this.startTime) + this.userOffset;
  };
  /* Web Audio BGM uses ScoreReader + chiptune only. It plays the chart's
   * synthScoreId when present, else the shared 4-bar fallback score. */
  LiteAudio.prototype.startSynthesizedMusic = function (startOffset, leadInSec) {
    if (!this.ctx || !this.bgmGain) return;
    if (typeof NeonLite === 'undefined' || typeof LiteChiptuneSoundbank !== 'function') return;
    var neonScore = null;
    var loops = false;
    if (this.synthScoreId && NeonLite.LITE_SCORES) {
      neonScore = NeonLite.LITE_SCORES[this.synthScoreId] || null;
    }
    if (!neonScore && NeonLite.getFallbackScore) {
      neonScore = NeonLite.getFallbackScore(this.synthBpm);
      loops = true;
    }
    if (!neonScore) return;
    if (!this.chiptuneBank) this.chiptuneBank = new LiteChiptuneSoundbank();
    if (!this.scoreReader) {
      this.scoreReader = new NeonLite.ScoreReader(this.chiptuneBank);
      var self = this;
      this.scoreReader.onEnded(function () {
        if (!self.isPlaying || self.synthScoreLoops) return;
        self.clearSynthEndTimer();
        self.synthEndTimer = setTimeout(function () {
          self.synthEndTimer = null;
          if (!self.isPlaying) return;
          self.isPlaying = false;
          if (self.onBgmEnded) self.onBgmEnded();
        }, 600);
      });
    }
    this.synthScoreLoops = loops;
    this.clearSynthEndTimer();
    try {
      this.scoreReader.startAtChartTime(this.ctx, this.bgmGain, neonScore, startOffset, leadInSec, 1, loops);
    } catch (e) {
      console.warn('[Lite] NeonSynth start failed:', e);
    }
  };
  var audio = new LiteAudio();
