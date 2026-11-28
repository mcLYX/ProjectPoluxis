/* === 1. Polyfill (only what old browsers lack) === */

  /* IE9 / Safari 419 / Chrome 1~3 ignore pointer-events:none on HTML elements.
   * Mark those engines so input uses document-level DOM0 mouse events and the
   * HUD is reparented. */
  (function () {
    /* Safari 2 may report a spoofed MSIE UA, so UA is only a hint here. The
     * head script already marks known bad engines with `legacy`; otherwise
     * fall back to pointer-events / PointerEvent capability checks. */
    var hasPointerEvents = false;
    try {
      var probe = document.createElement('div');
      hasPointerEvents = ('pointerEvents' in probe.style)
        || !!(document.documentElement && typeof document.documentElement.style.pointerEvents !== 'undefined');
    } catch (e) {}
    var hasPointerEvt = !!(window.PointerEvent || window.MSPointerEvent);
    var hasTouchEvt = ('ontouchstart' in window);
    var hasModernEvents = hasPointerEvt || hasTouchEvt;
    /* Safari 419 exposes pointerEvents on style but does not apply it to HTML
     * elements. Detect the old WebKit engine by vendor/UA instead; a spoofed
     * MSIE user agent still keeps Apple in navigator.vendor. */
    var ua = navigator.userAgent || '';
    var webKitish = /Apple/i.test(navigator.vendor || '') || /WebKit/i.test(ua);
    var chrome = /Chrome\/(\d+)/.exec(ua);
    var oldChrome = chrome && parseInt(chrome[1], 10) < 4;
    var legacyMarked = !!(document.documentElement && hasClass(document.documentElement, 'legacy'));
    var needDocMouse = legacyMarked || oldChrome
      || (!hasModernEvents && (webKitish || !hasPointerEvents));
    if (needDocMouse) {
      window._ie9NoPointerEvents = true;
      if (document.documentElement) addClass(document.documentElement, 'legacy-hud');
    }
  })();
  /* True only when a real requestAnimationFrame exists. The setTimeout fallback
  * (IE9) fires ~60Hz with jitter, and the frame-rate gate compares against an
  * exact ideal schedule — on such a timer the gate would drop ~1 in 3 frames
  * and make things *worse*. So the cap is only applied when this is true. */
  var hasNativeRAF = !!(window.requestAnimationFrame
    || window.webkitRequestAnimationFrame
    || window.mozRequestAnimationFrame);
  var rAF = window.requestAnimationFrame
    || window.webkitRequestAnimationFrame
    || window.mozRequestAnimationFrame
    || function (cb) { return window.setTimeout(cb, 16); };
  var now = (window.performance && performance.now)
    ? function () { return performance.now(); }
    : function () { return Date.now(); };

  /* --- Integer thousands-separator formatter.
  *   Why not Number.prototype.toLocaleString()?
  *   IE9 / IE10 ship a non-standard locale formatter that appends ".00"
  *   to integer values (old NumberFormat defaulted to fractionDigits:2).
  *   Modern browsers agree that toLocaleString() on an integer shows no
  *   decimals, but we can't rely on that on IE<11, so we hand-roll a
  *   small, deterministic formatter that never touches browser locale. */
  function formatInt(n) {
    var v = Math.round(Number(n) || 0);
    var sign = v < 0 ? '-' : '';
    var s = String(Math.abs(v));
    var out = '';
    for (var i = s.length - 1, j = 0; i >= 0; i--, j++) {
      if (j > 0 && j % 3 === 0) out = ',' + out;
      out = s.charAt(i) + out;
    }
    return sign + out;
  }
