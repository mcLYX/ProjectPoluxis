/* === 7. UI wiring === */
  var menuScreen = document.getElementById('menu-screen');
  var pauseScreen = document.getElementById('pause-screen');
  var resultScreen = document.getElementById('result-screen');
  var resultCard = document.getElementById('result-card');
  var endSongBtn = document.getElementById('end-song-btn');
  var fastForwardBtn = document.getElementById('fast-forward-btn');
  var hud = document.getElementById('hud');
  var appEl = document.getElementById('app');
  function setHudActive(on) {
    if (on) {
      addClass(hud, 'active');
      if (window.__liteLegacyHud) addClass(appEl, 'hud-active');
    } else {
      removeClass(hud, 'active');
      if (window.__liteLegacyHud) removeClass(appEl, 'hud-active');
    }
  }
  var chartListEl = document.getElementById('chart-list');
  /* Menu top-left cluster (brand + album nav) and its album-name label. */
  var menuTopEl = document.getElementById('menu-top');
  var menuNavTitleEl = document.getElementById('menu-nav-title');
  var menuStatusEl = document.getElementById('menu-status');
  var settingsModal = document.getElementById('settings-modal');
/* LITE_UGC_BEGIN */
  var editorModal = document.getElementById('editor-modal');
  var editorTextarea = document.getElementById('editor-textarea');
  var editorError = document.getElementById('editor-error');
/* LITE_UGC_END */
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
