/* === 1. Polyfill (only what old browsers lack) === */

  /* IE9 忽略 HTML 元素的 pointer-events:none，overlay/hud 会挡住 canvas 的点击，
   * 这里给 IE9 装一个点击转发层（临时隐藏本层、elementFromPoint 探到下层、重派事件）。
   * 只认 documentMode —— 用 'pointerEvents' in style 判断会把 Android 2.3 一起误判。 */
  (function () {
    if (document.documentMode === 9) {
      window._ie9NoPointerEvents = true;
    }
  })();
  function installPointerEventsFallback() {
    if (!window._ie9NoPointerEvents) return;
    var targets = [document.getElementById('hud'), document.querySelector('.overlay')];
    for (var ti = 0; ti < targets.length; ti++) {
      (function (layer) {
        if (!layer) return;
        /* Only forward when the real event target IS the layer itself — i.e.
         * the user clicked on a transparent/uncovered part of overlay/hud.
         * If the target is a child (e.g. a button inside .screen), the normal
         * DOM event flow already delivers it — forwarding would double-fire. */
        function forward(e) {
          var realTarget = e.target || e.srcElement;
          if (realTarget !== layer) return;
          /* Find the topmost element that would be under the cursor if this
           * layer wasn't here. Temporarily hide this layer, probe, restore. */
          var prevDisplay = layer.style.display;
          var below;
          try {
            layer.style.display = 'none';
            below = document.elementFromPoint(e.clientX, e.clientY);
          } finally {
            layer.style.display = prevDisplay;
          }
          if (!below || below === layer) return;
          /* Re-dispatch a synthetic mouse event at the newly revealed element
           * so that its own handlers (canvas mouse/tap binding, buttons etc.)
           * see the interaction exactly as if the layer hadn't intercepted. */
          var evtName = e.type;
          try {
            var ev;
            if (document.createEvent) {
              ev = document.createEvent('MouseEvents');
              ev.initMouseEvent(evtName, true, true, window, 1,
                e.clientX, e.clientY, e.clientX, e.clientY,
                e.ctrlKey, e.altKey, e.shiftKey, e.metaKey, 0, null);
              below.dispatchEvent(ev);
            }
          } catch (err) { /* swallow */ }
          /* Stop the original event so the layer doesn't also claim it. */
          try { e.stopPropagation(); e.preventDefault(); } catch (err2) {}
        }
        /* Forward all primary mouse interaction events. mousemove is critical
         * for slide-note drag tracking in gameplay. contextmenu / dblclick
         * omitted (they aren't used by this app). */
        /* 用普通 for：这个文件本身是「补老浏览器缺失能力」的，不应该反过来
         * 依赖 Array.prototype.forEach（iOS 4 / 旧 WebKit 上未必有）。 */
        var MOUSE_EVTS = ['mousedown', 'mouseup', 'click', 'mousemove', 'mouseover', 'mouseout'];
        for (var mi = 0; mi < MOUSE_EVTS.length; mi++) {
          layer.addEventListener(MOUSE_EVTS[mi], forward, true);
        }
      })(targets[ti]);
    }
  }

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
    : function () { return new Date().getTime(); };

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
