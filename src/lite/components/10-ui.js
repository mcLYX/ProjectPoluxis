/* === 7. UI wiring === */
  var menuScreen = document.getElementById('menu-screen');
  var pauseScreen = document.getElementById('pause-screen');
  var resultScreen = document.getElementById('result-screen');
  var resultCard = document.getElementById('result-card');
  var endSongBtn = document.getElementById('end-song-btn');
  var hud = document.getElementById('hud');
  var chartListEl = document.getElementById('chart-list');
  /* Menu top-left cluster (brand + album nav) and its album-name label. */
  var menuTopEl = document.getElementById('menu-top');
  var menuNavTitleEl = document.getElementById('menu-nav-title');
  var menuStatusEl = document.getElementById('menu-status');
  var settingsModal = document.getElementById('settings-modal');
  var editorModal = document.getElementById('editor-modal');
  var editorTextarea = document.getElementById('editor-textarea');
  var editorError = document.getElementById('editor-error');
  var selectedKey = null;
  var selectedDiffIdx = 0;
  var customChartKey = null; /* key of currently-loaded custom chart, if any */
  /* START button of the currently-selected card (assigned by buildMenu). The old
   * global #btn-start is gone — every card owns its own button — so the loading
   * state has to target that card's button instead of a fixed id. */
  var activeStartBtn = null;
  /* Currently highlighted menu card — a song OR an album. Kept separate from
   * currentSongItem because album cards need the same "select, then its action
   * button appears" treatment (otherwise their Enter button could never show). */
  var selectedItem = null;
  /* 当前曲目请求的背景图 URL（受「禁用附加内容」闸门控制，见 startGameWithChart）。
     记住它，是为了在设置里取消勾选时能立刻把背景恢复回来，不必重开曲目。 */
  var bgRequestUrl = null;

  /* data-role lookup: walks up from an event target. IE9 has no
   * Element.closest(), so this ES5 helper replaces the old fragile
   * `className.indexOf('diff-btn')` sniffing. */
  function closestRole(node, role) {
    for (var depth = 0; node && node.nodeType === 1 && depth < 6; depth++) {
      if (node.getAttribute && node.getAttribute('data-role') === role) return node;
      node = node.parentNode;
    }
    return null;
  }

  /* The button currently showing a download state. Pinned for the WHOLE load
   * cycle: the selection can change (or be cleared) while a download is in
   * flight, and looking up `activeStartBtn` on every update would then leave the
   * pressed card stuck on "加载中…" with no owner left to restore it. */
  var busyBtn = null;

  /* 开局会话令牌：每次 startGame() 自增。A 的加载途中又按下 B 的开始时，A 会话
   * 在各异步回调里发现自己已过期即静默退出 —— 不再写按钮/状态、不再进入游戏，
   * 最后按下的那首才是真正进入的谱面。过期的在途下载让它自然完成并落入
   * chartCache / audioCache（lite 无预取，这些字节本就是用户显式请求的，缓存
   * 复用不浪费），因此无需中止请求。 */
  var startSession = 0;

  /* Put a card's START button into / out of its busy state.
   * `text === null` restores the original label. The original is remembered on
   * the element so prefetch/retry cycles can't lose it. */
  function setStartLoading(text) {
    if (!text) {
      if (!busyBtn) return;
      var prev = busyBtn.getAttribute('data-label');
      if (prev !== null) busyBtn.textContent = prev;
      busyBtn.disabled = false;
      busyBtn = null;
      return;
    }
    if (!busyBtn) busyBtn = activeStartBtn;
    if (!busyBtn) return;
    if (busyBtn.getAttribute('data-label') === null) {
      busyBtn.setAttribute('data-label', busyBtn.textContent);
    }
    busyBtn.textContent = text;
    busyBtn.disabled = true;
  }

  /* Non-blocking status line under the carousel. This replaces alert(): a modal
   * alert blocks the touch UI, and before this a failed load could also fail
   * completely silently. */
  function setStatus(msg) {
    if (!menuStatusEl) return;
    menuStatusEl.textContent = msg || '';
    menuStatusEl.className = msg ? 'menu-status menu-status--on' : 'menu-status';
  }
  function clearStatus() { setStatus(''); }

  /* "谱面 42%" / "音频 87%" for the START button while a download runs. */
  function loadProgressText(phaseKey, loaded, total, fallbackKey) {
    if (!total) return L(fallbackKey);
    var pct = Math.round((loaded / total) * 100);
    if (pct < 0) pct = 0;
    else if (pct > 100) pct = 100;
    return L(phaseKey) + ' ' + pct + '%';
  }

  /* --- De-duplicated downloads --------------------------------------------
   * `start(succeed, fail, progress, decoding)` performs the actual request; the
   * first caller starts it and everyone else attaches to the same one.
   * IMPORTANT: `progress` / `decoding` only reach listeners that are registered
   * when the event fires — a prefetch (no listeners at all) therefore consumes
   * the early events, and a later START that joins a *finished* entry gets no
   * events simply because the transfer is already over. */
  function joinOrStart(store, key, start, onDone, onFail, onProgress, onDecode) {
    var e = store[key];
    if (e && e.state === 'done') { if (onDone) onDone(e.value); return; }
    if (e) {
      /* Already in flight (typically a prefetch) — queue behind it. */
      if (onDone) e.done.push(onDone);
      if (onFail) e.fail.push(onFail);
      if (onProgress) e.prog.push(onProgress);
      if (onDecode) e.dec.push(onDecode);
      return;
    }
    e = store[key] = { state: 'loading', value: null, done: [], fail: [], prog: [], dec: [] };
    if (onDone) e.done.push(onDone);
    if (onFail) e.fail.push(onFail);
    if (onProgress) e.prog.push(onProgress);
    if (onDecode) e.dec.push(onDecode);
    start(function (value) {
      e.state = 'done';
      e.value = value;
      var d = e.done; e.done = []; e.fail = []; e.prog = []; e.dec = [];
      for (var i = 0; i < d.length; i++) d[i](value);
    }, function (err) {
      delete store[key]; /* drop the entry so the next attempt retries */
      var f = e.fail; e.done = []; e.fail = []; e.prog = []; e.dec = [];
      for (var i = 0; i < f.length; i++) f[i](err);
    }, function (loaded, total) {
      for (var i = 0; i < e.prog.length; i++) e.prog[i](loaded, total);
    }, function () {
      for (var i = 0; i < e.dec.length; i++) e.dec[i]();
    });
  }

  function loadChartCached(cacheKey, url, onDone, onFail, onProgress) {
    joinOrStart(chartCache, cacheKey, function (ok, bad, prog) {
      loadJson(url, function (chart) {
        if (!chart || !chart.metadata || !chart.notes) { bad(new Error(L('chartErrFormat'))); return; }
        ok(chart);
      }, bad, prog);
    }, onDone, onFail, onProgress);
  }

  function loadAudioCached(url, onDone, onFail, onProgress, onDecode) {
    /* Keep at most ONE decoded buffer. An AudioBuffer is decompressed PCM (a few
     * minutes of stereo float32 is tens of MB), so holding several would be a
     * real memory hazard on the weak devices Lite targets. */
    for (var k in audioCache) {
      if (k !== url && Object.prototype.hasOwnProperty.call(audioCache, k)) delete audioCache[k];
    }
    joinOrStart(audioCache, url, function (ok, bad, prog, dec) {
      /* decodeAudioUrl only hands back a buffer; adopting it into the live audio
       * state is the caller's job (prefetch must not touch it). */
      audio.decodeAudioUrl(url, ok, bad, prog, dec);
    }, onDone, onFail, onProgress, onDecode);
  }

  /* Beatmaps manifest state */
  var manifestItems = []; /* top-level items: albums + songs */
  var currentAlbumId = null; /* null = root, string = album id (mirrors the stack) */
  /* Chain of albums from the root list down to the currently-open one.
   * Manifests can NEST albums (an album's `songs` may itself contain albums —
   * see public/beatmaps.json: from_arcaea > fanmade), so a single id cannot
   * identify the current list: the id alone is ambiguous and a top-level lookup
   * would return an empty list. The stack is the source of truth. */
  var albumStack = [];
  var currentSongItem = null; /* currently selected song item (from manifest) */
  /* --- Online asset caches -------------------------------------------------
   * Charts and audio are downloaded through these, keyed by cache key / URL.
   * There is deliberately NO prefetch: for Lite's audience bandwidth is the
   * scarce resource, so nothing is fetched until START is actually pressed. The
   * caches still avoid re-downloading what has already been fetched — replaying
   * a chart (retry / pause → restart) reuses the JSON, and re-playing the same
   * song reuses the decoded buffer.
   * Entry shape: { state, value, done:[], fail:[], prog:[] } */
  var chartCache = {}; /* cacheKey → chart JSON */
  var audioCache = {}; /* resolved url → AudioBuffer */

  /* Abort a download after this long with NO bytes received. Reset on every
   * progress event, so a slow-but-moving download is never killed — only a
   * genuinely stalled one is. */
  var LOAD_IDLE_MS = 15000;

  /* XHR helper (IE11-compatible, no fetch/Promise needed).
   *
   * Hardened for slow / stalled networks. Previously there was NO timeout, so a
   * dead or crawling connection left the caller waiting forever with no feedback
   * at all (the reported "很容易卡加载，而且没有任何提示"). Now:
   *  - a stalled request is aborted and reported as errTimeout;
   *  - the idle timer resets on every `progress` event, so a genuinely slow
   *    download keeps its full patience;
   *  - onProgress(loaded,total) is XHR2-only (IE10+); without it the request
   *    still works, just without a percentage and with the timer behaving as a
   *    plain total timeout — the only option IE9 has. */
  function loadJson(url, onSuccess, onError, onProgress, timeoutMs) {
    var xhr = new XMLHttpRequest();
    var finished = false;
    var timer = 0;
    var limit = timeoutMs || LOAD_IDLE_MS;

    function finish(err, data) {
      if (finished) return;
      finished = true;
      if (timer) { window.clearTimeout(timer); timer = 0; }
      if (err) { if (onError) onError(err); }
      else { if (onSuccess) onSuccess(data); }
    }
    function armTimer() {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        /* Report BEFORE aborting: abort() fires readystatechange synchronously
         * with status 0, which would otherwise win the race with errTimeout. */
        finish(new Error(L('errTimeout')));
        try { xhr.abort(); } catch (e) {}
      }, limit);
    }

    try {
      xhr.open('GET', encodeUrlPath(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now()), true);
    } catch (e) { finish(e); return; }
    /* 旧浏览器可能按系统 ANSI 解码 responseText；强制 UTF-8，避免日文路径先变 mojibake。 */
    try { if (xhr.overrideMimeType) xhr.overrideMimeType('application/json; charset=utf-8'); } catch (e) {}

    if (onProgress) {
      xhr.onprogress = function (e) {
        armTimer(); /* bytes are still arriving → not stalled */
        onProgress(e ? e.loaded : 0, (e && e.lengthComputable) ? e.total : 0);
      };
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        var data = null;
        try { data = JSON.parse(xhr.responseText); } catch (e) { finish(e); return; }
        finish(null, data);
      } else {
        finish(new Error(xhr.status ? 'HTTP ' + xhr.status : L('errNet')));
      }
    };
    xhr.onerror = function () { finish(new Error(L('errNet'))); };

    armTimer();
    xhr.send();
  }

  /* === Server connection (IE9-compatible, mirrors full version) ===
   * 服务器地址 = 谱面所在目录（baseUrl）。连接时依次尝试 baseUrl/beatmaps.json、
   * baseUrl/manifest.json，都失败才失败。清单内相对路径（chartFile/audio/cover）
   * 按 baseUrl 重写为绝对地址。连接成功后**替换**当前谱面列表（仅保留内置 DEMO）。
   * 不持久化（刷新即失效）。输入框留空 = 使用默认地址（当前部署的 beatmaps 目录）。 */
  var currentServerBase = null; /* 当前服务器基地址（用于重写相对路径） */

  /* 把清单内的相对路径按当前服务器基地址重写为绝对地址；已是绝对 URL 原样返回。
   * 未连接自定义服务器时（currentServerBase 为初始默认目录）也正确工作。 */
  function resolveServerUrl(u) {
    if (!u) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return encodeUrlPath(u);  /* http/https/blob/idb 等绝对 */
    if (u.indexOf('//') === 0) return encodeUrlPath(u);           /* 协议相对 //host */
    if (currentServerBase) return encodeUrlPath(currentServerBase + '/' + u.replace(/^\//, ''));
    return encodeUrlPath('../beatmaps/' + u);                     /* 兜底（通常不会走到） */
  }

  /* 默认服务器地址：当前部署的 beatmaps 目录。
   * lite 版挂在 /lite/ 子目录下，谱面目录在其上一级 /beatmaps。
   * 基于页面路径推导：去掉末尾的 index.html 与 lite 一级后拼 beatmaps。 */
  function defaultServerBaseUrl() {
    var path = location.pathname || '/';
    if (path.slice(-10) === 'index.html') path = path.slice(0, -10);
    if (path.slice(-1) === '/') path = path.slice(0, -1);
    /* 若末尾是 /lite，去掉一级目录 */
    if (path.slice(-5) === '/lite') path = path.slice(0, -5);
    if (!path) path = '';
    return (location.protocol + '//' + location.host) + path + '/beatmaps';
  }

  /* 连接服务器：目录地址 → 依次尝试 beatmaps.json / manifest.json，成功后回调 items */
  function loadServerManifest(baseUrl, onOk, onErr) {
    var base = encodeUrlPath(baseUrl.replace(/\/+$/, ''));
    var candidates = [base + '/beatmaps.json', base + '/manifest.json'];
    var idx = 0;
    var tryNext = function () {
      if (idx >= candidates.length) { onErr && onErr(new Error(L('srvFail'))); return; }
      var url = candidates[idx];
      idx++;
      loadJson(url, function (data) {
        if (data && data.items) {
          onOk && onOk(data.items);
        } else {
          tryNext(); /* 拿到但无 items → 试下一个候选 */
        }
      }, function () {
        tryNext(); /* 请求失败 → 试下一个候选 */
      });
    };
    tryNext();
  }

  /* 连接按钮文字反馈辅助：成功/失败写入按钮文字，恢复正常后恢复为"连接"。 */
  function setSrvBtnText(text, ok) {
    var srvBtn = document.getElementById('btn-srv-connect');
    if (!srvBtn) return;
    srvBtn.textContent = text;
    srvBtn.disabled = false;
    srvBtn.style.color = ok ? '#10b981' : '#ef4444';
  }

  /* 连接按钮：用目录地址获取清单并替换当前谱面列表（保留内置 DEMO）。
   * 结果通过按钮文字反馈（避免 alert 在部分浏览器上阻塞不继续执行）。 */
  function connectServer(inputUrl) {
    var srvBtn = document.getElementById('btn-srv-connect');
    if (srvBtn) { srvBtn.disabled = true; srvBtn.textContent = L('srvConnecting'); srvBtn.style.color = '#67e8f9'; }
    var encodedBase = encodeUrlPath(inputUrl.replace(/\/+$/, ''));
    loadServerManifest(encodedBase, function (items) {
      currentServerBase = encodedBase;
      var list = [];
      /* 内置 DEMO 专辑保留在最前 */
      var builtinSongs = [];
      for (var k in DEMO_CHARTS) {
        if (!DEMO_CHARTS.hasOwnProperty(k)) continue;
        var ch = DEMO_CHARTS[k];
        builtinSongs.push({
          type: 'song', id: k, title: ch.metadata.title, artist: ch.metadata.artist,
          bpm: ch.metadata.bpm, difficulties: [{ name: ch.metadata.difficulty, level: 0, chartFile: null }],
          isBuiltin: true
        });
      }
      list.push({ type: 'album', id: 'builtin', title: 'Built-in', artist: 'Various Artists', songs: builtinSongs });
      /* 服务器谱面（不建独立文件夹，直接替换原有外部项） */
      for (var i = 0; i < items.length; i++) list.push(items[i]);
      manifestItems = list;
      resetAlbumNav();
      buildMenu();
      setSrvBtnText(L('srvOk'), true);
    }, function (err) {
      setSrvBtnText(L('srvFail'), false);
    });
  }

  /* Load the default server manifest (current deployment's beatmaps dir).
   * Includes built-in DEMO_CHARTS as "Built-in" album, then server items.
   * 刚进游戏本质就是获取默认地址的谱面索引（与完整版一致）。 */
  function loadBeatmapsManifest(callback) {
    var base = defaultServerBaseUrl();
    currentServerBase = base;
    loadServerManifest(base, function (items) {
      var list = [];
      /* Built-in album first */
      var builtinSongs = [];
      for (var k in DEMO_CHARTS) {
        if (!DEMO_CHARTS.hasOwnProperty(k)) continue;
        var ch = DEMO_CHARTS[k];
        builtinSongs.push({
          type: 'song', id: k, title: ch.metadata.title, artist: ch.metadata.artist,
          bpm: ch.metadata.bpm, difficulties: [{ name: ch.metadata.difficulty, level: 0, chartFile: null }],
          isBuiltin: true
        });
      }
      list.push({ type: 'album', id: 'builtin', title: 'Built-in', artist: 'Various Artists', songs: builtinSongs });
      /* Server items (replace external part) */
      for (var i = 0; i < items.length; i++) list.push(items[i]);
      manifestItems = list;
      resetAlbumNav();
      callback && callback(null, list);
    }, function (err) {
      /* Default server unreachable — just use built-in */
      console.warn('[Lite] Failed to load default beatmaps manifest:', err);
      var list = [];
      var builtinSongs = [];
      for (var k in DEMO_CHARTS) {
        if (!DEMO_CHARTS.hasOwnProperty(k)) continue;
        var ch = DEMO_CHARTS[k];
        builtinSongs.push({
          type: 'song', id: k, title: ch.metadata.title, artist: ch.metadata.artist,
          bpm: ch.metadata.bpm, difficulties: [{ name: ch.metadata.difficulty, level: 0, chartFile: null }],
          isBuiltin: true
        });
      }
      list.push({ type: 'album', id: 'builtin', title: 'Built-in', artist: 'Various Artists', songs: builtinSongs });
      manifestItems = list;
      resetAlbumNav();
      callback && callback(null, list);
    });
  }

  /* Get current list of items to display (depends on the album stack). */
  function getCurrentListItems() {
    if (!albumStack.length) return manifestItems;
    return albumStack[albumStack.length - 1].songs || [];
  }

  /* Reset album navigation when the whole manifest is replaced. */
  function resetAlbumNav() {
    albumStack = [];
    currentAlbumId = null;
  }

  function showMenu() {
    audio.stop();
    audio.onBgmEnded = null;
    game.waitingForAudio = false;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    game.state = STATE.MENU;
    removeClass(menuScreen, 'hidden');
    addClass(resultScreen, 'hidden');
    addClass(pauseScreen, 'hidden');
    removeClass(hud, 'active');
  }
  function startGame() {
    if (!selectedKey) return;

    var session = ++startSession;
    function stale() { return session !== startSession; }

    /* Built-in chart: use DEMO_CHARTS directly (nothing to download) */
    if (DEMO_CHARTS[selectedKey]) {
      startGameWithChart(DEMO_CHARTS[selectedKey], null, session);
      return;
    }

    /* Online chart: chart JSON first, then its audio (see startGameWithChart) */
    if (!currentSongItem) return;
    var song = currentSongItem;
    var diff = song.difficulties && song.difficulties[selectedDiffIdx];
    if (!diff || !diff.chartFile) {
      setStartLoading(null);
      setStatus(L('chartNoFile'));
      return;
    }

    /* Immediate feedback: the very button the user pressed becomes the progress
     * readout. Previously a slow chart download showed NOTHING AT ALL — this is
     * the reported "卡加载且没有任何提示".
     * 先归还上一个会话钉住的按钮（恢复其原文案），再把本卡的按钮置忙 —— 否则
     * B 的进度文字会写进仍在加载中的 A 的按钮。 */
    clearStatus();
    setStartLoading(null);
    setStartLoading(L('loading'));
    loadChartCached(song.id + '_' + selectedDiffIdx, resolveServerUrl(diff.chartFile),
      function (chart) {
        if (stale()) return;
        startGameWithChart(chart, song, session);
      },
      function (err) {
        if (stale()) return;
        setStartLoading(null);
        setStatus(L('loadFailHint', { err: (err && err.message) || err }));
      },
      function (loaded, total) {
        if (stale()) return;
        setStartLoading(loadProgressText('loadPhaseChart', loaded, total, 'loading'));
      });
  }

  function startGameWithChart(chart, songItem, session) {
    if (session == null) session = ++startSession;
    function stale() { return session !== startSession; }
    Theme.apply(chart.metadata.bgScheme);
    resetGame(chart);
    audio.onBgmEnded = null;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    /* 背景媒体：歌曲目录约定文件 bg.jpg（songItem.bgImage 为索引相对路径，按服务器根
     * 重写）。优先级 视频 > 图片，但 Lite 仅支持图片 → 有视频也回落图片（若同时提供）。
     * 必须在 resetGame 之后设置（resetGame 会清空媒体层）。
     * 「禁用附加内容」勾选时连图都不请求（screen 就存在于 bgRequestUrl 里但不加载）。 */
    bgRequestUrl = (songItem && songItem.bgImage) ? resolveServerUrl(songItem.bgImage) : null;
    setBgImageLite(settings.disableExtraContent ? null : bgRequestUrl);
    game.autoPlay = document.getElementById('autoplay-toggle').checked;
    audio.init();
    audio.setMusicVolume(settings.musicVolume);
    audio.setEffectVolume(settings.effectVolume);
    audio.setOffset(settings.audioOffsetMs / 1000);

    /* 先丢掉上一首的音频，否则无音频的谱面会继续放上一首的曲子。
     * 例外：编辑器里手动导入的音频要留给自定义谱面用。 */
    if (!audio.uploadedLocal) {
      audio.bgmBuffer = null;
      if (audio.htmlAudioEl) {
        try { audio.htmlAudioEl.pause(); audio.htmlAudioEl.src = ''; } catch (e) {}
        audio.htmlAudioEl = null;
      }
    }
    audio.forceSynth = false;
    audio.stop();

    /* In-game difficulty display uses the chart file's own metadata.difficulty;
       manifest (beatmaps.json) difficulty names are for the song-select menu only */
    var diffName = chart.metadata.difficulty || '';

    /* Lead-in is a pure wall-clock delay before the song starts; the audio
     * offset is not part of it (LiteAudio applies the offset internally). */
    var firstNoteTime = getFirstNoteTime(chart);
    var leadIn = Math.max(0, 2 - firstNoteTime);

    var startPlaying = function () {
      /* Single choke point that guarantees the busy button is always handed back:
       * not every path here downloads audio (a chart without an `audio` field
       * goes straight to playing), and without this the pressed card would keep
       * showing "加载中…" after returning to the menu. */
      if (stale()) return; /* 期间玩家已按下另一首歌：本会话不得进入游戏 */
      setStartLoading(null);
      manualClock.time = 0; manualClock.lastStamp = 0;
      game.state = STATE.PLAYING;
      addClass(menuScreen, 'hidden');
      addClass(pauseScreen, 'hidden');
      addClass(resultScreen, 'hidden');
      addClass(hud, 'active');
      document.getElementById('hud-chart-info').innerHTML =
        '<div class="ci-title">' + chart.metadata.title + '</div>' +
        '<div>' + diffName + ' · BPM ' + chart.metadata.bpm + '</div>';
      audio.play(0, leadIn);
    };

    /* Load audio if song has audio file — wait for it to finish loading before starting.
     * This prevents notes from being judged before audio is ready, and avoids the
     * "snapping back" effect when audio time syncs in.
     * If user uploaded an audio file in the editor, use that directly.
     *
     * The download goes through audioCache, so a buffer already warmed by the
     * prefetch (or by a previous attempt) is adopted and playback starts with
     * no further network traffic. */
    var useSynth = function (err) {
      if (stale()) return;
      console.warn('[Lite] Audio load failed, using synth:', err);
      setStartLoading(null);
      setStatus(L('audioFailSynth', { err: (err && err.message) || err }));
      audio.hasUploadedAudio = false;
      audio.uploadedLocal = false;
      audio.forceSynth = true;
      audio.setSynthesizedTrack(chart.metadata.bpm);
      startPlaying();
    };
    var adoptBuffer = function (buffer) {
      audio.bgmBuffer = buffer;
      audio.hasUploadedAudio = true;
      /* 服务器音频：下一首若无音频必须丢掉它 */
      audio.uploadedLocal = false;
      audio.forceSynth = false;
    };

    if (songItem && songItem.audio) {
      var aurl = resolveServerUrl(songItem.audio);
      setStartLoading(L('loading'));
      if (audio.useHtml5) {
        /* IE11 without Web Audio: no buffer to cache, the <audio> element path
         * (which has its own timeout) is used instead. */
        audio.loadAudioUrl(aurl, function () {
          if (stale()) return;
          setStartLoading(null); startPlaying();
        }, useSynth);
      } else {
        loadAudioCached(aurl, function (buffer) {
          if (stale()) return;
          adoptBuffer(buffer);
          setStartLoading(null);
          startPlaying();
        }, useSynth, function (loaded, total) {
          if (stale()) return;
          /* Last byte arrived → the remaining wait is decoding, which has no
           * percentage. Showing a word beats a frozen "音频 100%". */
          if (total > 0 && loaded >= total) { setStartLoading(L('audioDecoding')); return; }
          setStartLoading(loadProgressText('loadPhaseAudio', loaded, total, 'loading'));
        }, function () {
          if (stale()) return;
          /* Covers responses served from the HTTP cache, where no progress event
           * fires at all: decode is still ahead, so say so. */
          setStartLoading(L('audioDecoding'));
        });
      }
    } else if (audio.uploadedLocal && audio.bgmBuffer) {
      // 只有编辑器里手动导入的音频才在这里复用；服务器音频已在上面被丢掉
      startPlaying();
    } else {
      audio.setSynthesizedTrack(chart.metadata.bpm);
      startPlaying();
    }
  }

  function pauseGame() {
    if (game.state !== STATE.PLAYING) return;
    audio.pause();
    game.state = STATE.PAUSED;
    removeClass(pauseScreen, 'hidden');
  }
  function resumeGame() {
    if (game.state !== STATE.PAUSED) return;
    /* pauseTime came from getCurrentTime() and play() takes the same
     * chart-time coordinate, so it round-trips as-is. */
    audio.play(audio.pauseTime);
    game.state = STATE.PLAYING;
    addClass(pauseScreen, 'hidden');
  }
  /** Lite 是否有真实音频文件（合成器不算，谱面结束即结算）。 */
  function hasRealAudio() {
    if (audio.useHtml5) return !!audio.htmlAudioEl;
    return !!(audio.hasUploadedAudio && audio.bgmBuffer && !audio.forceSynth);
  }

  /** 等待音频状态下手动结束 / 音频自然播完：立即停音频并展示结果。 */
  function finishWaitingSong(g) {
    if (!g.waitingForAudio) return;
    g.waitingForAudio = false;
    audio.onBgmEnded = null;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    audio.stop();
    showResult(g);
  }

  /** 谱面结束入口：有真实音频且仍在播 → 留在游玩画面显示“结束”。 */
  function endSong(g) {
    g.waitingForAudio = false;
    if (hasRealAudio() && audio.isPlaying) {
      g.waitingForAudio = true;
      audio.onBgmEnded = function () { finishWaitingSong(g); };
      if (endSongBtn) addClass(endSongBtn, 'active');
      return;
    }
    showResult(g);
  }

  function showResult(g) {
    g.waitingForAudio = false;
    audio.onBgmEnded = null;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    g.state = STATE.RESULT;
    audio.stop();
    removeClass(hud, 'active');
    var rank = calculateRank(g.score);
    var acc = g.judgedCount > 0
      ? ((g.counts['S-Perfect'] + g.counts['Perfect'] + g.counts['Good'] * 0.5) / g.judgedCount) * 100 : 0;
    var meta = g.chart ? g.chart.metadata : null;
    var metaHtml = '';
    if (meta) {
      /* 作者与 BPM 合并成一行省高度；难度放底部胶囊。 */
      metaHtml = '<h2 class="result-title">' + (meta.title || 'Unknown') + '</h2>' +
        '<p class="result-meta">' + (meta.artist || '') +
        (meta.bpm ? ' &middot; BPM ' + meta.bpm : '') + '</p>';
    }
    /* S-Perfect 并入 Perfect 显示：展示合并后的数量，并用橙色 "(+N)" 后缀标出其中 S-Perfect 的数量。
     * Example: 21 S-Perfect + 17 Perfect → "Perfect: 38(+21)". */
    var totalPerfect = g.counts['S-Perfect'] + g.counts['Perfect'];
    var sPerfectHtml = g.counts['S-Perfect'] > 0
      ? '<span class="s-perfect-indicator">(+' + g.counts['S-Perfect'] + ')</span>'
      : '';
    resultCard.innerHTML =
      metaHtml +
      '<div class="result-clear"><span class="result-clear-bar"></span>' + L('resultClear') + '</div>' +
      '<div class="result-line">' +
        '<div class="result-rank">' + rank + '</div>' +
        '<div class="result-score-wrap">' +
          '<div class="result-score-k">SCORE</div>' +
          '<div class="result-score">' + formatInt(g.score) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="result-stats">' +
        '<div class="result-stat result-stat--p">' +
          '<div class="result-stat-k">PERFECT</div>' +
          '<div class="result-stat-v">' + totalPerfect + sPerfectHtml + '</div>' +
        '</div>' +
        '<div class="result-stat result-stat--g">' +
          '<div class="result-stat-k">GOOD</div>' +
          '<div class="result-stat-v">' + g.counts['Good'] + '</div>' +
        '</div>' +
        '<div class="result-stat result-stat--m">' +
          '<div class="result-stat-k">MISS</div>' +
          '<div class="result-stat-v">' + g.counts['Miss'] + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="result-foot">' +
        '<div class="result-diff">' + ((meta && meta.difficulty) || '') + '</div>' +
        '<div class="result-nums">' +
          '<span class="result-nums-k">' + L('resultAcc') + '</span> ' + acc.toFixed(2) + '%' +
          '<span class="result-nums-sep">/</span>' +
          '<span class="result-nums-k">COMBO</span> ' + g.maxCombo + 'x' +
        '</div>' +
      '</div>' +
      '<div class="result-actions">' +
        '<button class="btn-tool" id="btn-back-menu">' + L('resultBack') + '</button>' +
        '<button class="btn-tool" id="btn-retry">' + L('resultRetry') + '</button>' +
      '</div>';
    removeClass(resultScreen, 'hidden');
    document.getElementById('btn-retry').onclick = function () { addClass(resultScreen, 'hidden'); startGame(); };
    document.getElementById('btn-back-menu').onclick = function () { addClass(resultScreen, 'hidden'); showMenu(); };
  }

  if (endSongBtn) {
    endSongBtn.onclick = function () { finishWaitingSong(game); };
  }

  /* Accent palette for menu cards that declare no accentColor of their own.
   * Lite loads no cover art, so a deterministic per-card accent keeps the
   * carousel lively while staying on the cyan/blue brand palette. */
  var CARD_ACCENTS = ['#06b6d4', '#38bdf8', '#2563eb', '#7c3aed', '#a855f7', '#22d3ee'];

  /* Live references to the rendered cards. Selection is applied by toggling
   * classes on these existing elements (see syncSelection) instead of rebuilding
   * the carousel: rebuilding replaces every element mid-frame, which both
   * flickers the row and prevents any CSS transition from running. */
  var cardRefs = [];

  /* Album navigation. Manifests may nest albums, so "back" pops one level
   * (parent album) while "home" jumps straight to the root list. */
  function goToRoot() {
    if (!albumStack.length) return; /* already at the root list */
    resetAlbumNav();
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(-1); /* list transition slides back from the left */
  }

  function goBack() {
    if (!albumStack.length) return;
    albumStack.pop();
    var parent = albumStack.length ? albumStack[albumStack.length - 1] : null;
    currentAlbumId = parent ? parent.id : null;
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(-1);
  }

  /* Replay the carousel slide-in so entering / leaving an album reads as a list
   * transition. `dir` is 1 when drilling in, -1 when going back.
   * The class is removed, a reflow is forced (otherwise re-adding it would be
   * ignored as a no-op class change and the animation would not restart), then
   * re-added. Browsers without CSS animations (IE9) just ignore it. */
  function playListTransition(dir) {
    if (!chartListEl) return;
    chartListEl.className = 'chart-carousel';
    void chartListEl.offsetWidth;
    chartListEl.className = 'chart-carousel ' + (dir < 0 ? 'chart-carousel--back' : 'chart-carousel--fwd');
  }

  /* Show/hide the top-left album nav and label it with the current album name. */
  function updateMenuNav(inAlbum) {
    if (menuTopEl) menuTopEl.className = 'menu-top' + (inAlbum ? ' menu-top--album' : '');
    if (!menuNavTitleEl) return;
    var name = '';
    if (inAlbum) {
      name = albumStack[albumStack.length - 1].title || '';
    }
    menuNavTitleEl.textContent = name;
  }

  function isSelected(item) {
    return !!selectedItem && selectedItem.id === item.id && selectedItem.type === item.type;
  }

  /* Selecting a card only re-applies selection state — the card elements stay
   * put, so the lift and the action-button reveal animate via CSS transition.
   * For songs this also arms the play state (currentSongItem / difficulty). */
  function selectItem(item) {
    selectedItem = item;
    if (item.type === 'song') {
      currentSongItem = item;
      selectedDiffIdx = 0;
      selectedKey = item.id;
      var scheme = (DEMO_CHARTS[item.id] && DEMO_CHARTS[item.id].metadata && DEMO_CHARTS[item.id].metadata.bgScheme) || item.bgScheme || null;
      if (scheme) Theme.apply(scheme);
    }
    syncSelection();
    clearStatus();
  }

  /* Clear the highlighted card (re-clicking a selected card deselects it). */
  function deselect() {
    selectedItem = null;
    currentSongItem = null;
    selectedKey = null;
    selectedDiffIdx = 0;
    syncSelection();
  }

  function enterAlbum(item) {
    albumStack.push(item);
    currentAlbumId = item.id;
    currentSongItem = null;
    selectedKey = null;
    selectedItem = null;
    buildMenu(1); /* different list — a real rebuild is required here */
  }

  /* Apply the current selection to the already-rendered cards. */
  function syncSelection() {
    activeStartBtn = null;
    var selEl = null;
    for (var i = 0; i < cardRefs.length; i++) {
      var el = cardRefs[i].el;
      var item = cardRefs[i].item;
      var isAlbum = item.type === 'album';
      var sel = isSelected(item);

      el.className = 'chart-card' + (isAlbum ? ' chart-card--album' : '') + (sel ? ' selected' : '');

      /* Difficulty chips live only on the selected card and are (re)built here,
       * so a freshly-selected card plays their insert animation. */
      var box = el.querySelector('.card-diffs');
      if (box && !isAlbum) {
        box.innerHTML = '';
        if (sel && item.difficulties && item.difficulties.length > 0) {
          for (var di = 0; di < item.difficulties.length; di++) {
            var diff = item.difficulties[di];
            var lvl = (typeof diff.level === 'number' && diff.level > 0) ? ' Lv.' + diff.level : '';
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'diff-btn' + (di === selectedDiffIdx ? ' active' : '');
            b.setAttribute('data-role', 'diff');
            b.setAttribute('data-idx', String(di));
            b.textContent = (diff.name || (L('diff') + (di + 1))) + lvl;
            box.appendChild(b);
          }
        }
      }
      if (sel) {
        selEl = el;
        if (!isAlbum) activeStartBtn = el.querySelector('.card-start');
      }
    }
    /* 选中卡片后不做滚动对齐：卡片原地展开，不把轮播滚到“完整可见”位置。 */
  }

  /* `dir` selects the list-transition direction (1 = drilled in, -1 = back). */
  function buildMenu(dir) {
    chartListEl.innerHTML = '';
    cardRefs = [];
    activeStartBtn = null;
    clearStatus(); /* a previous load failure no longer applies to this list */

    var items = getCurrentListItems();
    updateMenuNav(albumStack.length > 0);

    for (var i = 0; i < items.length; i++) {
      (function (item, idx) {
        var isAlbum = item.type === 'album';
        var accent = item.accentColor || CARD_ACCENTS[idx % CARD_ACCENTS.length];
        var title = item.title || 'Unknown';

        var card = document.createElement('div');
        card.className = 'chart-card' + (isAlbum ? ' chart-card--album' : '');
        card.setAttribute('data-role', isAlbum ? 'album' : 'card');

        var kindLabel, meta;
        if (isAlbum) {
          kindLabel = L('albumKw');
          meta = (item.artist || 'Various Artists') + ' · ' + (item.songs ? item.songs.length : 0) + L('songsSuffix');
        } else {
          var n = idx + 1;
          kindLabel = L('trackKw');
          meta = item.artist || 'Unknown';
        }

        /* No cover art: an accent radial glow + a bottom readability veil
         * approximate the full version's look without any image request. */
        card.innerHTML =
          '<div class="card-glow" style="background:radial-gradient(circle at 32% 26%,' +
            withAlpha(accent, 0.34) + ',transparent 68%);"></div>' +
          '<div class="card-veil"></div>' +
          /* Collapsed spine title: rotated top-to-bottom while the card is
           * narrow, cross-fading with .card-body once the card is selected.
           * Lives in the DOM from the start so selection never rebuilds DOM. */
          '<div class="card-title-v">' + title + '</div>' +
          /* Collapsed-only badge: with the narrow spine the horizontal body is
           * hidden, so albums would look exactly like songs. Mirrors the full
           * version's small 专辑 pill on its collapsed album cards. */
          '<div class="card-kind-v">' + kindLabel + '</div>' +
          '<div class="card-body">' +
            '<div class="card-kind">' + kindLabel + '</div>' +
            '<div class="chart-title">' + title + '</div>' +
            '<div class="chart-meta">' + meta + '</div>' +
            (item.bpm ? '<div class="chart-bpm">BPM ' + item.bpm + '</div>' : '') +
            '<div class="card-diffs"></div>' +
          '</div>' +
          '<button type="button" class="btn-start card-start" data-role="start">' +
            (isAlbum ? L('enterAlbum') : L('startGame')) +
          '</button>';

        card.onclick = function (e) {
          var ev = e || window.event;
          var target = ev.target || ev.srcElement;

          /* Difficulty chip: switch difficulty without touching selection. */
          var diffEl = closestRole(target, 'diff');
          if (diffEl) {
            var di = parseInt(diffEl.getAttribute('data-idx'), 10);
            if (!isNaN(di)) {
              selectedDiffIdx = di;
              syncSelection();
              clearStatus();
            }
            return;
          }
          var wasSelected = isSelected(item);
          /* In-card action: songs start the game (selecting first if needed),
           * albums drill in. The button only appears once the card is selected,
           * but this same path also covers IE9. */
          if (closestRole(target, 'start')) {
            if (isAlbum) { enterAlbum(item); return; }
            if (!wasSelected) selectItem(item);
            startGame();
            return;
          }
          /* Plain card click: select, or deselect when it is already selected. */
          if (wasSelected) deselect();
          else selectItem(item);
        };

        chartListEl.appendChild(card);
        cardRefs.push({ el: card, item: item });
      })(items[i], i);
    }

    syncSelection();
    playListTransition(dir);
  }

  /* --- Settings modal --- */
  function activateSettingsTab(name) {
    var btns = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-tab') : [];
    var panes = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-pane') : [];
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute('data-tab') === name) addClass(btns[i], 'active');
      else removeClass(btns[i], 'active');
    }
    for (var j = 0; j < panes.length; j++) {
      if (panes[j].getAttribute('data-pane') === name) addClass(panes[j], 'active');
      else removeClass(panes[j], 'active');
    }
  }
  function syncOffsetInputs() {
    var pairs = [['set-offset', 'val-offset'], ['set-offset-audio', 'val-offset-audio']];
    for (var i = 0; i < pairs.length; i++) {
      var el = document.getElementById(pairs[i][0]);
      var valEl = document.getElementById(pairs[i][1]);
      if (el) el.value = String(settings.audioOffsetMs);
      if (valEl) valEl.textContent = settings.audioOffsetMs + 'ms';
    }
  }
  function openSettings() {
    /* Sync slider values from settings */
    var map = [
      ['set-speed', settings.speedMul, 'val-speed', function (v) { return v.toFixed(1) + 'x'; }],
      ['set-size', settings.sizeScale, 'val-size', function (v) { return v.toFixed(1) + 'x'; }],
      ['set-render', settings.renderDist, 'val-render', function (v) { return String(v); }],
      ['set-maxfps', settings.maxFps, 'val-maxfps', function (v) { return v > 0 ? v + ' fps' : '∞'; }],
      ['set-renderscale', settings.renderScale, 'val-renderscale', function (v) { return Math.round(v * 100) + '%'; }],
      ['set-offset', settings.audioOffsetMs, 'val-offset', function (v) { return v + 'ms'; }],
      ['set-offset-audio', settings.audioOffsetMs, 'val-offset-audio', function (v) { return v + 'ms'; }],
      ['set-proj', settings.projectionLeadMs, 'val-proj', function (v) { return v + 'ms'; }],
      ['set-music', settings.musicVolume, 'val-music', function (v) { return Math.round(v * 100) + '%'; }],
      ['set-sfx', settings.effectVolume, 'val-sfx', function (v) { return Math.round(v * 100) + '%'; }]
    ];
    for (var i = 0; i < map.length; i++) {
      var input = document.getElementById(map[i][0]);
      var val = document.getElementById(map[i][2]);
      if (input) input.value = map[i][1];
      if (val) val.textContent = map[i][3](map[i][1]);
    }
    try { document.getElementById('set-compat').checked = !!settings.compatMode; } catch (e) {}
    try { document.getElementById('set-noextra').checked = !!settings.disableExtraContent; } catch (e) {}
    activateSettingsTab('game');
    addClass(settingsModal, 'active');
  }
  function closeSettings() { removeClass(settingsModal, 'active'); }
  (function () {
    var tabs = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-tab') : [];
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () {
        activateSettingsTab(this.getAttribute('data-tab'));
      };
    }
  })();
  /* Range slider live binding */
  (function () {
    /* Android 2.3 认得 type=range 却不画控件，只能靠 legacy 标记强制降级成数字框。
     * 只改 type 不换元素，已绑的监听和 clamp 逻辑照旧。 */
    (function () {
      var probe = document.createElement('input');
      probe.type = 'range';
      var forced = hasClass(document.documentElement, 'legacy');
      if (probe.type === 'range' && !forced) return;
      var box = document.getElementById('settings-modal');
      var inputs = box ? box.getElementsByTagName('input') : [];
      for (var i = 0; i < inputs.length; i++) {
        if (inputs[i].getAttribute('type') === 'range') inputs[i].type = 'number';
      }
    })();
    var cfg = [
      ['set-speed', 'val-speed', 'speedMul', function (v) { return v.toFixed(1) + 'x'; }, function (v) { game.speedMul = parseFloat(v); }],
      ['set-size', 'val-size', 'sizeScale', function (v) { return v.toFixed(1) + 'x'; }, function (v) { game.sizeScale = parseFloat(v); }],
      ['set-render', 'val-render', 'renderDist', function (v) { return String(v); }, function (v) { game.renderDist = parseFloat(v); }],
      /* No apply function needed — the render loop reads settings.maxFps each
       * frame (see frameGateAllows in 09-engine.js). */
      ['set-maxfps', 'val-maxfps', 'maxFps', function (v) { return v > 0 ? v + ' fps' : '∞'; }, function (v) {}],
      /* 渲染倍率只改 canvas 背板，CSS 尺寸不变；resize() 会按 0.25~2.0 夹取。 */
      ['set-renderscale', 'val-renderscale', 'renderScale', function (v) { return Math.round(v * 100) + '%'; }, function (v) { resize(); }],
      ['set-offset', 'val-offset', 'audioOffsetMs', function (v) { return v + 'ms'; }, function (v) { audio.setOffset(parseFloat(v) / 1000); syncOffsetInputs(); }],
      ['set-offset-audio', 'val-offset-audio', 'audioOffsetMs', function (v) { return v + 'ms'; }, function (v) { audio.setOffset(parseFloat(v) / 1000); syncOffsetInputs(); }],
      ['set-proj', 'val-proj', 'projectionLeadMs', function (v) { return v + 'ms'; }, function (v) {}],
      ['set-music', 'val-music', 'musicVolume', function (v) { return Math.round(v * 100) + '%'; }, function (v) { audio.setMusicVolume(parseFloat(v)); }],
      ['set-sfx', 'val-sfx', 'effectVolume', function (v) { return Math.round(v * 100) + '%'; }, function (v) { audio.setEffectVolume(parseFloat(v)); }]
    ];
    for (var i = 0; i < cfg.length; i++) {
      (function (sliderId, valId, key, fmt, applyFn) {
        var el = document.getElementById(sliderId);
        var valEl = document.getElementById(valId);
        /* Read min/max/step from HTML attributes so IE9 (which renders
         * type=range as a plain text input) still has range constraints. */
        var mn = parseFloat(el.getAttribute('min'));
        var mx = parseFloat(el.getAttribute('max'));
        var st = parseFloat(el.getAttribute('step'));
        function clamp(v) {
          if (isNaN(v)) v = settings[key];   /* preserve old value on garbage */
          if (!isNaN(mn) && v < mn) v = mn;
          if (!isNaN(mx) && v > mx) v = mx;
          if (!isNaN(st) && st > 0) {
            /* Quantize to nearest step, anchored at min. */
            var base = isNaN(mn) ? 0 : mn;
            v = base + Math.round((v - base) / st) * st;
            /* Round tiny floating point artifacts back to step precision */
            var decimals = (String(st).split('.')[1] || '').length;
            v = parseFloat(v.toFixed(decimals));
          }
          return v;
        }
        /* 文本框只在提交（失焦/回车）时夹取：输入中就夹会让用户删不干净重输。
         * range 没有非法中间态，仍然实时夹取。 */
        var isRange = el.getAttribute('type') === 'range';
        function update(commit) {
          var raw = parseFloat(el.value);
          if (isNaN(raw)) {
            /* 空 / 非法：输入中什么都不做（让用户继续打）；提交时恢复旧值 */
            if (commit) {
              try { el.value = String(settings[key]); } catch (e2) {}
              valEl.textContent = fmt(settings[key]);
            }
            return;
          }
          var v = clamp(raw);
          if (commit || isRange) {
            if (el.value !== '' && raw !== v) {
              try { el.value = String(v); } catch (e3) {}
            }
            settings[key] = v;
            valEl.textContent = fmt(v);
            applyFn(v);
            saveSettings();
          } else {
            /* 输入中：只刷新右侧读数，不落库、不夹取 */
            valEl.textContent = fmt(v);
          }
        }
        el.addEventListener('input', function () { update(false); });
        /* IE9 text input / 降级后的数字框：'change' 在失焦时触发 */
        el.addEventListener('change', function () { update(true); });
        /* 回车立即提交（不等失焦） */
        el.addEventListener('keydown', function (e) {
          if (e && (e.keyCode === 13 || e.key === 'Enter')) {
            try { e.preventDefault(); } catch (err) {}
            update(true);
            el.blur();
          }
        });
      })(cfg[i][0], cfg[i][1], cfg[i][2], cfg[i][3], cfg[i][4]);
    }
  })();
  /* Compat-mode checkbox: 谱面改用 performance.now() 墙钟，与音频解耦（应对
   * 部分现代浏览器音频时间不精确 / 低帧率时谱面随音频定格的问题）。 */
  (function () {
    var el = document.getElementById('set-compat');
    function update() {
      var on = !!el.checked;
      settings.compatMode = on;
      audio.setCompatMode(on);
      saveSettings();
    }
    el.addEventListener('change', update);
  })();

  /* 「禁用附加内容」复选框：Lite 的附加内容只有背景图（bg.jpg）一种。
     勾选 → 不加载（并立即丢掉已加载的那张）；取消勾选 → 把当前曲目的图恢复回来，
     不必重开曲目。闸门同时做在 startGameWithChart，保证开局就一次都不请求。 */
  (function () {
    var el = document.getElementById('set-noextra');
    function update() {
      var on = !!el.checked;
      settings.disableExtraContent = on;
      saveSettings();
      setBgImageLite(on ? null : bgRequestUrl);
    }
    el.addEventListener('change', update);
  })();

  /* --- Chart editor (text JSON) --- */
  /* Shared chart validator (single source of truth: src/shared/chartSchema.ts,
   * inlined into this build by scripts/build-lite.mjs). It mirrors the full
   * app's parseAndValidateChart; this wrapper adapts its {valid, chart, error}
   * shape to the {ok, chart, error} shape the editor expects. */
  function validateChart(obj) {
    var r = parseAndValidateChart(obj);
    return { ok: r.valid, chart: r.chart, error: r.error };
  }
  function openEditor() {
    editorError.textContent = '';
    editorError.style.color = '';
    /* Pre-fill with the currently-selected chart if textarea is empty */
    if (!editorTextarea.value && selectedKey && DEMO_CHARTS[selectedKey]) {
      editorTextarea.value = JSON.stringify(DEMO_CHARTS[selectedKey], null, 2);
    }
    addClass(editorModal, 'active');
  }
  function closeEditor() { removeClass(editorModal, 'active'); }
  /* 「开始游戏」：解析 → 校验 → 装成当前谱面并立刻开局。导入阶段不校验，这里才校验。 */
  function startFromEditor() {
    var obj;
    try { obj = JSON.parse(editorTextarea.value); }
    catch (e) { editorMsg(L('errJsonParse') + e.message); return; }
    var res = validateChart(obj);
    if (!res.ok) { editorMsg(res.error); return; }
    var key = customChartKey || ('custom-' + Date.now());
    DEMO_CHARTS[key] = res.chart;
    customChartKey = key;
    selectedKey = key;
    selectedItem = null; /* 自定义谱面不是列表里的卡片项（见 isSelected） */
    buildMenu();
    closeEditor();
    startGame();
  }

  /* 单一入口，按扩展名/MIME 分派：json → textarea，音频 → LiteAudio，zip → 各取第一个。
   * zip 跳过 info.json：完整版导出的包里第一份 json 恰好是清单。 */
  var EDITOR_AUDIO_EXT = ['mp3', 'ogg', 'wav', 'm4a', 'aac', 'flac', 'webm'];

  function editorMsg(text, ok) {
    editorError.style.color = ok ? '#10b981' : '';
    editorError.textContent = text;
  }
  /* Windows 压的 zip 分隔符是反斜杠 */
  function editorBaseName(name) {
    return String(name || '').replace(/^.*[\\/]/, '');
  }
  function editorExtOf(name) {
    var base = editorBaseName(name).toLowerCase();
    var dot = base.lastIndexOf('.');
    return dot < 0 ? '' : base.slice(dot + 1);
  }
  function editorMimeOf(ext) {
    if (ext === 'mp3') return 'audio/mpeg';
    if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
    return 'audio/' + ext;
  }
  function editorImportAudio(blob) {
    editorMsg(L('errDecoding'));
    audio.loadAudioFile(blob, function (buffer) {
      editorMsg(L('errAudioLoaded') + Math.round((buffer && buffer.duration) || 0) + 's)', true);
    }, function () {
      editorMsg(L('errImportFail'));
    });
  }
  function editorImportChartFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      editorTextarea.value = String(reader.result || '');
      editorMsg(L('errReadFile') + file.name + L('errClickLoad'), true);
    };
    reader.onerror = function () { editorMsg(L('errRead')); };
    reader.readAsText(file);
  }
  function editorImportZip(file) {
    /* IE9 没有 Uint8Array / readAsArrayBuffer */
    if (!window.Uint8Array || !window.FileReader || !FileReader.prototype.readAsArrayBuffer) {
      editorMsg(L('errImport'));
      return;
    }
    editorMsg(L('errDecoding'));
    var reader = new FileReader();
    reader.onload = function () {
      var entries;
      try { entries = liteUnzip(new Uint8Array(reader.result)); }
      catch (err) { editorMsg(L('errZipRead') + ((err && err.message) || err)); return; }
      var gotChart = '';
      var gotAudio = '';
      for (var i = 0; i < entries.length; i++) {
        var base = editorBaseName(entries[i].name);
        var ext = editorExtOf(base);
        if (!gotChart && (ext === 'json' || ext === 'chart') && base.toLowerCase() !== 'info.json') {
          gotChart = base;
          editorTextarea.value = liteUtf8Decode(entries[i].data);
        } else if (!gotAudio && EDITOR_AUDIO_EXT.indexOf(ext) >= 0) {
          gotAudio = base;
          editorImportAudio(new Blob([entries[i].data], { type: editorMimeOf(ext) }));
        }
        if (gotChart && gotAudio) break;
      }
      if (gotChart) {
        /* 音频的解码结果自己会报，这里只确认谱面 */
        editorMsg(L('errReadFile') + gotChart + L('errClickLoad'), true);
      } else if (!gotAudio) {
        editorMsg(L('errZipNothing'));
      }
    };
    reader.onerror = function () { editorMsg(L('errRead')); };
    reader.readAsArrayBuffer(file);
  }
  function editorImportFile(file) {
    var ext = editorExtOf(file.name);
    var mime = String(file.type || '');
    if (ext === 'zip' || mime.indexOf('zip') >= 0) { editorImportZip(file); return; }
    if (EDITOR_AUDIO_EXT.indexOf(ext) >= 0 || mime.indexOf('audio/') === 0) {
      editorImportAudio(file);
      return;
    }
    /* 其余按谱面处理（有些系统给 .json 的 MIME 是空串） */
    editorImportChartFile(file);
  }
  document.getElementById('editor-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    editorImportFile(file);
    e.target.value = ''; /* allow re-selecting same file */
  });

  /* --- Card carousel: mouse wheel → horizontal scroll ---
   * The scrollbar is hidden (see .chart-carousel) and a natively scrollable
   * container only reacts to horizontal wheels / trackpad pans, so without this
   * a plain vertical wheel would leave mouse users unable to reach the cards
   * past the first screen. Non-passive so the wheel never scrolls the page
   * instead. IE9 uses `mousewheel` and never scrolls the row (cards are
   * stacked), so this listener is inert there. */
  (function () {
    if (!chartListEl || !chartListEl.addEventListener) return;
    chartListEl.addEventListener('wheel', function (e) {
      /* e.deltaX present → the device already pans horizontally (trackpad). */
      if (e.deltaX) return;
      var d = e.deltaY;
      if (!d) return;
      var max = chartListEl.scrollWidth - chartListEl.clientWidth;
      if (max <= 0) return;
      var next = chartListEl.scrollLeft + d;
      if (next < 0) next = 0;
      else if (next > max) next = max;
      chartListEl.scrollLeft = next;
      if (e.preventDefault) e.preventDefault();
    }, { passive: false });
  })();

  /* --- Button wiring ---
   * There is no global START button anymore: each card owns its own
   * `.card-start` and the click is handled in buildMenu (via data-role). */
  /* Album nav (top-left): back pops one nesting level, home returns to root. */
  document.getElementById('btn-nav-back').onclick = goBack;
  document.getElementById('btn-nav-home').onclick = goToRoot;
  document.getElementById('btn-switch-full').onclick = function () { window.location.href = '../index.html'; };
  document.getElementById('btn-pause').onclick = pauseGame;
  document.getElementById('btn-resume').onclick = resumeGame;
  document.getElementById('btn-restart').onclick = function () { addClass(pauseScreen, 'hidden'); startGame(); };
  document.getElementById('btn-pause-menu').onclick = showMenu;
  document.getElementById('btn-settings').onclick = openSettings;
  document.getElementById('btn-settings-close').onclick = closeSettings;
  /* Server connection — input is prefilled with the default (current deployment)
   * beatmaps dir; leaving it empty reconnects to the same default. */
  var srvUrlInput = document.getElementById('srv-url');
  if (srvUrlInput) srvUrlInput.value = defaultServerBaseUrl();
  /* 玩家点击输入框时，把连接按钮文字恢复为"连接"（清除上次成功/失败反馈） */
  if (srvUrlInput) {
    srvUrlInput.onfocus = function () {
      var srvBtn = document.getElementById('btn-srv-connect');
      if (srvBtn) { srvBtn.textContent = L('srvConnect'); srvBtn.style.color = ''; srvBtn.disabled = false; }
    };
  }
  /* 服务器入口可能在构建期被剔除（平台构建），故此处必须做空值守卫。 */
  var srvConnectBtn = document.getElementById('btn-srv-connect');
  if (srvConnectBtn) srvConnectBtn.onclick = function () {
    var url = (srvUrlInput && srvUrlInput.value) ? srvUrlInput.value.replace(/^\s+|\s+$/g, '') : '';
    if (!url) url = defaultServerBaseUrl(); /* 留空 = 默认 */
    connectServer(url);
  };
  var btnEditor = document.getElementById('btn-editor');
  var btnEditorClose = document.getElementById('btn-editor-close');
  var btnEditorStart = document.getElementById('btn-editor-start');
  if (btnEditor) btnEditor.onclick = openEditor;
  if (btnEditorClose) btnEditorClose.onclick = closeEditor;
  if (btnEditorStart) btnEditorStart.onclick = startFromEditor;

  /* Android 2.3 的 WebKit 只支持整页触摸滚动，overflow 容器拖不动。
   * 只在 legacy 下补拖拽（否则和原生滚动打架），且只在真的滚动时才 preventDefault。 */
  (function () {
    if (!hasClass(document.documentElement, 'legacy')) return;
    var cards = [
      document.querySelector('#settings-modal .modal-card'),
      document.querySelector('#editor-modal .modal-card'),
      /* 结算层本身是可滚动容器（内容是 JS 生成的，元素一直存在） */
      document.getElementById('result-screen')
    ];
    for (var ci = 0; ci < cards.length; ci++) {
      (function (el) {
        if (!el || !el.addEventListener) return;
        var startY = 0;
        var startTop = 0;
        var active = false;
        el.addEventListener('touchstart', function (e) {
          if (!e.touches || e.touches.length !== 1) { active = false; return; }
          active = true;
          startY = e.touches[0].clientY;
          startTop = el.scrollTop;
        }, false);
        el.addEventListener('touchmove', function (e) {
          if (!active || !e.touches || e.touches.length !== 1) return;
          var next = startTop - (e.touches[0].clientY - startY);
          var max = el.scrollHeight - el.clientHeight;
          if (max <= 0) return;
          if (next < 0) next = 0;
          else if (next > max) next = max;
          if (next === el.scrollTop) return;
          el.scrollTop = next;
          try { e.preventDefault(); } catch (err) {}
        }, false);
        var stop = function () { active = false; };
        el.addEventListener('touchend', stop, false);
        el.addEventListener('touchcancel', stop, false);
      })(cards[ci]);
    }

    /* 卡片列表同理。方向锁避免和纵向操作打架；拖过之后吞掉紧随的 click，
     * 免得"滑一下顺手把歌开了"。 */
    (function () {
      var list = document.getElementById('chart-list');
      if (!list || !list.addEventListener) return;
      var startX = 0;
      var startY = 0;
      var startLeft = 0;
      var axis = 0; /* 0 未定 / 1 横向 / 2 纵向 */
      var dragged = false;
      list.addEventListener('touchstart', function (e) {
        if (!e.touches || e.touches.length !== 1) { axis = 2; dragged = false; return; }
        axis = 0;
        dragged = false;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startLeft = list.scrollLeft;
      }, false);
      list.addEventListener('touchmove', function (e) {
        if (!e.touches || e.touches.length !== 1 || axis === 2) return;
        var dx = e.touches[0].clientX - startX;
        var dy = e.touches[0].clientY - startY;
        if (axis === 0) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          axis = Math.abs(dx) > Math.abs(dy) ? 1 : 2;
          if (axis === 2) return;
        }
        var max = list.scrollWidth - list.clientWidth;
        if (max <= 0) return;
        var next = startLeft - dx;
        if (next < 0) next = 0;
        else if (next > max) next = max;
        if (next === list.scrollLeft) return;
        list.scrollLeft = next;
        dragged = true;
        try { e.preventDefault(); } catch (err) {}
      }, false);
      var endDrag = function () { axis = 0; };
      list.addEventListener('touchend', endDrag, false);
      list.addEventListener('touchcancel', endDrag, false);
      /* 捕获阶段拦下拖拽后的误触；没拖过就放行，卡片点击照常。 */
      list.addEventListener('click', function (e) {
        if (!dragged) return;
        dragged = false;
        try { e.stopPropagation(); e.preventDefault(); } catch (err) {}
      }, true);
    })();
  })();

  /* --- Language switch (self-contained i18n) --- */
  function highlightLang() {
    var cur = getLang();
    var btns = document.querySelectorAll('#lang-switch button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].style.fontWeight = (btns[i].getAttribute('data-lang') === cur) ? '700' : '400';
      btns[i].style.opacity = (btns[i].getAttribute('data-lang') === cur) ? '1' : '0.6';
    }
  }
  var langBtns = document.querySelectorAll('#lang-switch button');
  for (var li = 0; li < langBtns.length; li++) {
    langBtns[li].onclick = function () {
      setLang(this.getAttribute('data-lang'));
      applyI18n();
      highlightLang();
      /* Cards are built by JS, so [data-i18n] alone can't re-localize them. */
      buildMenu();
    };
  }
  applyI18n();
  highlightLang();

  /* --- Keyboard shortcuts --- */
  document.addEventListener('keydown', function (e) {
    /* Escape / 'P' toggles pause during gameplay. Modals (settings/editor)
     * swallow Escape themselves via their close buttons, so only act when no
     * modal is active. Enter starts a game from the menu. */
    var modalActive = hasClass(settingsModal, 'active') || hasClass(editorModal, 'active');
    if (modalActive) {
      if (e.key === 'Escape' || e.keyCode === 27) {
        closeSettings(); closeEditor();
      }
      return;
    }
    var k = e.key || String.fromCharCode(e.keyCode || 0);
    if (k === 'Escape' || k === 'Esc' || k === 'p' || k === 'P') {
      if (game.state === STATE.PLAYING) { e.preventDefault(); pauseGame(); }
      else if (game.state === STATE.PAUSED) { e.preventDefault(); resumeGame(); }
    } else if (k === 'Enter') {
      if (game.state === STATE.MENU) { e.preventDefault(); startGame(); }
    }
  });

  /* === 8. Demo charts ===
   * Provided by the inlined shared module src/shared/demoCharts.ts (single source
   * of truth, also used by the full app — including the "event-showcase" chart
   * that used to be missing here). Do NOT keep a copy in this file. */
