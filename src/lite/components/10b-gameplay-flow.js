  function showMenu() {
    audio.stop();
    audio.onBgmEnded = null;
    game.waitingForAudio = false;
    game.fastForwardActive = false;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
    game.state = STATE.MENU;
    removeClass(menuScreen, 'hidden');
    addClass(resultScreen, 'hidden');
    addClass(pauseScreen, 'hidden');
    setHudActive(false);
  }
  function startGame() {
    if (!selectedKey) return;

    /* 仍在点击/按键手势栈内：若玩家此前主动退过全屏，这里重新拉回。 */
    requestFullscreenOnGameplayStart(window.__LITE_PLATFORM__ || 'web');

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
    if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
    game.fastForwardActive = false;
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
    game.firstNoteTime = firstNoteTime;
    var canFastForward = !!(chart.notes && chart.notes.length > 0 && firstNoteTime > 5);
    game.fastForwardActive = canFastForward;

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
      setHudActive(true);
      if (fastForwardBtn) {
        if (game.fastForwardActive) addClass(fastForwardBtn, 'active');
        else removeClass(fastForwardBtn, 'active');
      }
      document.getElementById('hud-chart-info').innerHTML =
        '<div class="ci-title">' + chart.metadata.title + '</div>' +
        '<div>' + diffName + ' · BPM ' + chart.metadata.bpm + '</div>';
      audio.play(0, leadIn);
    };

    /* HTML5 fallback: encode the click loop BEFORE starting the game clock.
     * Otherwise lamejs blocks the main thread while the chart clock is already
     * running, and the player enters mid-song. */
    var startSynthPlaying = function () {
      audio.setSynthesizedTrack(chart.metadata.bpm, chart.metadata.synthScoreId);
      startPlaying();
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
      startSynthPlaying();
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
      startSynthPlaying();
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
    requestFullscreenOnGameplayStart(window.__LITE_PLATFORM__ || 'web');
    /* pauseTime came from getCurrentTime() and play() takes the same
     * chart-time coordinate, so it round-trips as-is. */
    audio.play(audio.pauseTime);
    game.state = STATE.PLAYING;
    addClass(pauseScreen, 'hidden');
  }
  /** Lite 是否有可等待播完的有限长 BGM（真实音频文件或非循环合成乐谱）。 */
  function hasRealAudio() {
    return audio.hasFiniteBgm();
  }

  /** 等待音频状态下手动结束 / 音频自然播完：立即停音频并展示结果。 */
  function finishWaitingSong(g) {
    if (!g.waitingForAudio) return;
    g.waitingForAudio = false;
    audio.onBgmEnded = null;
    if (endSongBtn) removeClass(endSongBtn, 'active');
    if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
    game.fastForwardActive = false;
    audio.stop();
    showResult(g);
  }

  /** 谱面结束入口：有真实音频且仍在播 → 留在游玩画面显示“结束”。 */
  function endSong(g) {
    g.waitingForAudio = false;
    g.fastForwardActive = false;
    if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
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
    if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
    game.fastForwardActive = false;
    g.state = STATE.RESULT;
    audio.stop();
    setHudActive(false);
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
  if (fastForwardBtn) {
    fastForwardBtn.onclick = function () {
      if (!game.fastForwardActive || game.state !== STATE.PLAYING) return;
      var targetTime = game.firstNoteTime - 2;
      game.fastForwardActive = false;
      removeClass(fastForwardBtn, 'active');
      audio.seek(targetTime);
      game.curTime = targetTime;
      manualClock.time = targetTime;
      manualClock.lastStamp = now();
    };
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
