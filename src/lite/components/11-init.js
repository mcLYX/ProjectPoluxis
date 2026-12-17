/* === Init === */
  /* 与完整版同款：移动端/触屏 Chromium 首次用户交互静默进全屏；
   * Toy / standalone PWA / 桌面鼠标 / Safari 等环境由共享工具自行跳过。 */
  installSeamlessFullscreen(window.__LITE_PLATFORM__ || 'web');
  /* 宿主容器（如 App 内嵌 WebView）：同步安全区并请求横屏沉浸模式。 */
  (function () {
    var host = window.__PLATFORM_HOST__;
    if (!host || typeof host.isSupport !== 'function') return;
    var applySafeArea = function (sa) {
      if (!sa || !document.documentElement || !document.documentElement.style || !document.documentElement.style.setProperty) return;
      var st = document.documentElement.style;
      if (typeof sa.top === 'number' && isFinite(sa.top) && sa.top >= 0) st.setProperty('--platform-safe-top', sa.top + 'px');
      if (typeof sa.right === 'number' && isFinite(sa.right) && sa.right >= 0) st.setProperty('--platform-safe-right', sa.right + 'px');
      if (typeof sa.bottom === 'number' && isFinite(sa.bottom) && sa.bottom >= 0) st.setProperty('--platform-safe-bottom', sa.bottom + 'px');
      if (typeof sa.left === 'number' && isFinite(sa.left) && sa.left >= 0) st.setProperty('--platform-safe-left', sa.left + 'px');
    };
    try {
      if (typeof host.onContainerChange === 'function') {
        host.isSupport('onContainerChange').then(function (ok) {
          if (ok) host.onContainerChange(function (s) { if (s && s.safeArea) applySafeArea(s.safeArea); });
        }, function () {});
      }
      if (typeof host.getContainerState === 'function') {
        host.isSupport('getContainerState').then(function (ok) {
          if (!ok) return;
          host.getContainerState().then(function (s) { if (s && s.safeArea) applySafeArea(s.safeArea); }, function () {});
        }, function () {});
      }
      if (typeof host.setContainerMode === 'function') {
        host.isSupport('setContainerMode').then(function (ok) {
          if (ok) host.setContainerMode({ orientation: 'landscape', immersive: true }).then(function () {}, function () {});
        }, function () {});
      }
    } catch (e) {}
  })();
  resize();
  /* Old engines that ignore pointer-events:none: detach HUD children from the
   * full-screen #hud so the pause button is not swallowed by the overlay.
   * #app is already the positioned viewport for canvas/menu layers. */
  if (window._ie9NoPointerEvents) {
    var legacyHud = document.getElementById('hud');
    var legacyApp = document.getElementById('app');
    window.__liteLegacyHud = !!(legacyHud && legacyApp);
    if (window.__liteLegacyHud) {
      while (legacyHud.firstChild) {
        var part = legacyHud.firstChild;
        if (part.nodeType === 1) addClass(part, 'lite-hud-part');
        legacyApp.appendChild(part);
      }
    }
  }
  /* Load beatmaps manifest, then build menu */
  loadBeatmapsManifest(function () {
    buildMenu();
  });
  showMenu();
  /* 提前识别没有 Web Audio 的浏览器（IE11 等）：那类环境只能靠导入音频出声。 */
  if (!(window.AudioContext || window.webkitAudioContext)) {
    audio.useHtml5 = true;
  }
  /* UI click sound — delegated from the document so every button/card gets it
   * without touching each handler. Walks a few levels up from the event target
   * because buttons may contain inline elements. */
  (function () {
    var UI_HIT = /(^|\s)(btn-tool|btn-start|card-start|upload-btn|pause-btn|chart-card|diff-btn)(\s|$)/;
    document.addEventListener('click', function (e) {
      var el = e.target || e.srcElement;
      for (var depth = 0; el && el.nodeType === 1 && depth < 4; depth++) {
        var cn = el.className;
        /* SVG elements expose an SVGAnimatedString here, hence the typeof guard */
        if (typeof cn === 'string' && UI_HIT.test(cn)) { audio.playUiSound(); return; }
        el = el.parentNode;
      }
    }, false);
  })();

  Theme.apply(FALLBACK_SCHEME);
  loop();
