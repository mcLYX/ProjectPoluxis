/* === 4. LiteAudio — ported from src/audio/AudioManager.ts ===
   * Primary path: Web Audio API (modern browsers).
   * Fallback path: HTML5 <audio> element (IE11, which lacks Web Audio API
   *   entirely). In fallback mode: imported audio plays via blob URL, but
   *   synth BGM and hit sounds are unavailable (no way to generate audio
   *   without Web Audio API). The game remains playable, just silent for
   *   demo tracks. */
  function LiteAudio() {
    this.ctx = null; this.masterGain = null; this.bgmGain = null; this.sfxGain = null;
    this.bgmSource = null; this.synthInterval = null; this.synthBpm = 140;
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
    /* HTML5 fallback (IE11): when true, BGM plays via <audio> element. */
    this.useHtml5 = false; this.htmlAudioEl = null;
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
  LiteAudio.prototype.init = function () {
    if (this.useHtml5) return; /* already initialized as HTML5 fallback */
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      /* IE11: no Web Audio API at all. Fall back to HTML5 <audio> for BGM.
       * Synth BGM and hit sounds are unavailable — the game runs silent
       * unless the user imports an audio file. */
      this.useHtml5 = true;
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
      this.loadBuiltinSounds();
    } catch (e) { this.disabled = true; }
  };
  /* Pre-render per-note-type hit sounds (tap/touch/slide) offline. These are the
   * procedural fallback; loadBuiltinSounds() may upgrade them with packaged OGG. */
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
        var store = function (b) { if (b) self.hitSoundBuffers[key] = b; };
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
     * full version, used for DOM button/card clicks when ui.ogg is absent. */
    render('ui', 0.08, function (ctx, out) {
      var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'sine'; o1.frequency.value = 1240;
      o2.type = 'sine'; o2.frequency.value = 1860;
      g.gain.setValueAtTime(0.35, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.06);
      o1.connect(g); o2.connect(g); g.connect(out);
      o1.start(0); o2.start(0); o1.stop(0.06); o2.stop(0.06);
    });
  };
  /* 打包音效：iOS / WebKit 完全无法解码 OGG Vorbis，所以每个音效按
   * ogg → mp3 → m4a → wav 依次尝试，用第一个能成功解码的（与完整版
   * AudioManager.loadBuiltinSounds 同口径）。wav 放最后：通用但体积大。
   * 全部失败时保留 preRenderHitSounds / 实时振荡器的合成音。
   * 无 Web Audio 的浏览器在 useHtml5 处已返回；有 Web Audio 但无 fetch 的
   * 老 WebKit（Chrome 22 / Safari 6）跳过整个加载，直接用合成音。 */
  var SOUND_EXTS = ['ogg', 'mp3', 'm4a', 'wav'];
  LiteAudio.prototype.loadBuiltinSounds = function () {
    if (this.useHtml5 || !this.ctx) return;
    this.preRenderHitSounds(); /* guarantee a fallback is ready immediately */
    if (!window.fetch || !this.ctx.decodeAudioData) return;
    var self = this;
    var names = ['tap', 'touch', 'slide', 'ui'];
    var tryExt = function (name, i) {
      if (i >= SOUND_EXTS.length) return; /* 全格式失败 → 合成音 */
      /* advanced 防止 404 / decode 失败 / 网络 reject 多条路径重复递归。 */
      var advanced = false;
      var next = function () { if (advanced) return; advanced = true; tryExt(name, i + 1); };
      var url = '../sounds/' + name + '.' + SOUND_EXTS[i];
      try {
        fetch(url).then(function (res) {
          if (!res || !res.ok) { next(); return null; }
          return res.arrayBuffer();
        }).then(function (ab) {
          if (!ab) { next(); return; }
          decodeOnce(self.ctx, ab, function (buf) {
            if (buf) self.hitSoundBuffers[name] = buf;
            else next();
          }, next);
        }).catch(next);
      } catch (e) { next(); }
    };
    for (var i = 0; i < names.length; i++) tryExt(names[i], 0);
  };
  LiteAudio.prototype.playHitSound = function (type) {
    if (this.useHtml5) return; /* no hit sounds in HTML5 mode (no Web Audio API) */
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
  /* Play the UI click sound (ui.ogg when shipped, synthesized plink otherwise).
   * init() runs here because callers are always inside a click handler, which is
   * the only place AudioContext creation/resume is allowed by autoplay policy. */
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
    if (this.useHtml5) { if (this.htmlAudioEl) this.htmlAudioEl.volume = this.musicVolume; return; }
    if (this.bgmGain && this.ctx) {
      /* setTargetAtTime 从最早的 Web Audio 草案就在 AudioParam 上，
       * 原来那条 `else gain.value = ...` 永远不会命中。 */
      this.bgmGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.015);
    }
  };
  LiteAudio.prototype.setEffectVolume = function (v) {
    this.effectVolume = Math.max(0, Math.min(1, v));
    if (this.useHtml5) return; /* no effect volume in HTML5 mode */
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.effectVolume, this.ctx.currentTime, 0.015);
    }
  };
  LiteAudio.prototype.setSynthesizedTrack = function (bpm) {
    this.init();
    /* IE11 (HTML5 mode): can't synthesize audio. Mark forceSynth so play()
     * knows to run the game clock without audio when no file is uploaded. */
    this.forceSynth = true; this.synthBpm = bpm;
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
        src.start(baseStart, 0);
      } else {
        src.start(this.ctx.currentTime, audioStartSec);
      }
    } else {
      this.startSynthesizedMusic(Math.max(0, audioStartSec), effLeadIn);
    }
  };
  LiteAudio.prototype.pause = function () { if (!this.isPlaying) return; this.pauseTime = this.getCurrentTime(); this.stop(); };
  LiteAudio.prototype.stop = function () {
    this.isPlaying = false;
    if (this.useHtml5) {
      if (this.htmlAudioEl) { try { this.htmlAudioEl.pause(); } catch (e) {} }
      return;
    }
    if (this.bgmSource) { try { this.bgmSource.stop(); this.bgmSource.disconnect(); } catch (e) {} this.bgmSource = null; }
    if (this.synthInterval) { window.clearInterval(this.synthInterval); this.synthInterval = null; }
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
      if (this.htmlAudioEl && isFinite(this.htmlAudioEl.currentTime) &&
          now() - this.startTime >= this.leadInTime * 1000) {
        return this.htmlAudioEl.currentTime + this.userOffset;
      }
      return (now() - this.startTime) / 1000 + this.userOffset;
    }
    if (!this.ctx) return this.pauseTime;
    return (this.ctx.currentTime - this.startTime) + this.userOffset;
  };
  /* Synth BGM — ported from AudioManager.ts L293-336 (4-chord arp + kick + hat) */
  LiteAudio.prototype.startSynthesizedMusic = function (startOffset, leadInSec) {
    if (!this.ctx || !this.bgmGain) return;
    var beatInterval = 60 / this.synthBpm;
    var step = Math.floor(startOffset / (beatInterval / 4));
    var chords = [[220,277.18,329.63,440],[174.61,220,261.63,349.23],[261.63,329.63,392,523.25],[196,246.94,293.66,392]];
    var self = this;
    var tick = function () {
      if (!self.isPlaying || !self.ctx || !self.bgmGain) return;
      var t = self.ctx.currentTime;
      var beat16 = step % 16, bar = Math.floor(step / 16) % chords.length, chord = chords[bar];
      if (beat16 % 4 === 0) {
        var o = self.ctx.createOscillator(), g = self.ctx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.08);
        g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.connect(g); g.connect(self.bgmGain); o.start(t); o.stop(t + 0.12);
      }
      if (beat16 === 4 || beat16 === 12) {
        var h = self.ctx.createOscillator(), hg = self.ctx.createGain();
        h.type = 'triangle'; h.frequency.setValueAtTime(240, t); h.frequency.exponentialRampToValueAtTime(80, t + 0.09);
        hg.gain.setValueAtTime(0.5, t); hg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        h.connect(hg); hg.connect(self.bgmGain); h.start(t); h.stop(t + 0.1);
      }
      if (beat16 % 2 === 1) {
        var hs = self.ctx.createOscillator(), hsg = self.ctx.createGain();
        hs.type = 'triangle'; hs.frequency.setValueAtTime(3000, t);
        hsg.gain.setValueAtTime(0.15, t); hsg.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
        hs.connect(hsg); hsg.connect(self.bgmGain); hs.start(t); hs.stop(t + 0.04);
      }
      var arp = chord[beat16 % chord.length];
      var ao = self.ctx.createOscillator(), ag = self.ctx.createGain();
      ao.type = (beat16 % 4 === 0) ? 'sawtooth' : 'sine'; ao.frequency.setValueAtTime(arp, t);
      ag.gain.setValueAtTime(0.25, t); ag.gain.exponentialRampToValueAtTime(0.001, t + beatInterval * 0.35);
      ao.connect(ag); ag.connect(self.bgmGain); ao.start(t); ao.stop(t + beatInterval * 0.35);
      step++;
    };
    var intervalMs = (beatInterval / 4) * 1000;
    if (leadInSec > 0) {
      /* Defer the first tick by leadInSec so the synth starts exactly when the
       * game clock reaches zero — same lockstep as buffer audio. */
      window.setTimeout(function () {
        if (!self.isPlaying) return;
        tick();
        self.synthInterval = window.setInterval(tick, intervalMs);
      }, leadInSec * 1000);
    } else {
      tick();
      this.synthInterval = window.setInterval(tick, intervalMs);
    }
  };
  var audio = new LiteAudio();
