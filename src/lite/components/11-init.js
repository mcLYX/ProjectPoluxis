/* === Init === */
  /* 与完整版同款：移动端/触屏 Chromium 首次用户交互静默进全屏；
   * Toy / standalone PWA / 桌面鼠标 / Safari 等环境由共享工具自行跳过。 */
  installSeamlessFullscreen(window.__LITE_PLATFORM__ || 'web');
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
