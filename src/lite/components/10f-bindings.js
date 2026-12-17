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
  var switchFullBtn = document.getElementById('btn-switch-full');
  if (switchFullBtn) {
    if (window.__LITE_HIDE_SWITCH_FULL__) {
      switchFullBtn.style.display = 'none';
    } else {
      switchFullBtn.onclick = function () {
        /* 切换版本前主动退出全屏，避免浏览器把导航留在全屏/视频播放器态。 */
        exitSeamlessFullscreen();
        if (window.__LITE_FULL_TOY_ID__ && window.__PLATFORM_HOST__ && typeof window.__PLATFORM_HOST__.navigate === 'function') {
          window.__PLATFORM_HOST__.navigate({ type: 'toy', id: window.__LITE_FULL_TOY_ID__ });
          return;
        }
        window.location.href = '../index.html';
      };
    }
  }
  var pauseBtn = document.getElementById('btn-pause');
  if (pauseBtn) pauseBtn.onclick = pauseGame;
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
/* LITE_UGC_BEGIN */
  var btnEditor = document.getElementById('btn-editor');
  var btnEditorClose = document.getElementById('btn-editor-close');
  var btnEditorStart = document.getElementById('btn-editor-start');
  if (btnEditor) btnEditor.onclick = openEditor;
  if (btnEditorClose) btnEditorClose.onclick = closeEditor;
  if (btnEditorStart) btnEditorStart.onclick = startFromEditor;
/* LITE_UGC_END */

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
      renderLiteAbout();
      /* Cards are built by JS, so [data-i18n] alone can't re-localize them. */
      buildMenu();
    };
  }
  applyI18n();
  highlightLang();

/* LITE_UGC_BEGIN */
  /* --- In-memory skin pack import (About pane, next to language) --- */
  var skinImportBtn = document.getElementById('set-skin-import');
  var skinImportInput = document.getElementById('skin-import-file');
  if (skinImportBtn && skinImportInput && typeof LiteSkin !== 'undefined') {
    skinImportBtn.onclick = function () { skinImportInput.click(); };
    skinImportInput.onchange = function () {
      var file = this.files && this.files[0];
      if (!file) return;
      skinImportBtn.disabled = true;
      skinImportBtn.textContent = L('skinImporting');
      LiteSkin.importZip(file, function (ok) {
        skinImportBtn.disabled = false;
        skinImportBtn.textContent = L(ok ? 'skinImportOk' : 'skinImportFail');
        try { skinImportInput.value = ''; } catch (err) { /* old input implementations */ }
        window.setTimeout(function () {
          skinImportBtn.textContent = L('skinImport');
        }, 1600);
      });
    };
  }
/* LITE_UGC_END */

  /* --- Keyboard shortcuts --- */
  document.addEventListener('keydown', function (e) {
    /* Escape / 'P' toggles pause during gameplay. Modals (settings/editor)
     * swallow Escape themselves via their close buttons, so only act when no
     * modal is active. Enter starts a game from the menu. */
    var modalActive = hasClass(settingsModal, 'active');
/* LITE_UGC_BEGIN */
    modalActive = modalActive || hasClass(editorModal, 'active');
/* LITE_UGC_END */
    if (modalActive) {
      if (e.key === 'Escape' || e.keyCode === 27) {
        closeSettings();
/* LITE_UGC_BEGIN */
        closeEditor();
/* LITE_UGC_END */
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
   * Provided by the inlined DEMO_CHARTS override in 06a-neonsynth.js: the
   * 3 decoded NeonSynth charts plus the generated Tutorial chart. Do NOT keep
   * a copy in this file. */

