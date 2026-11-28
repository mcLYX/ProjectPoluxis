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
    /* Strip any page filename, not just index.html: the diagnostic build is
     * index.lines.html and must still resolve ../beatmaps. */
    path = path.replace(/[^/]*\.html?$/i, '');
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
