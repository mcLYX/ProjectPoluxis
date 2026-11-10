/* === Init === */
  resize();
  /* IE9: install click-forwarding layer so overlay/hud (pointer-events:none
   * in CSS, which IE9 ignores) don't block clicks to the canvas. */
  installPointerEventsFallback();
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
