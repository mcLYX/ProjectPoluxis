  /* === 6.5 Input handling — pointer/touch/mouse unified ===
   * Mirrors GameCanvas.tsx hit detection. Inverse of project() at z=0:
   *   depth = cd (since z=0)
   *   ndcX = 2*sx/W - 1   →   wx = ndcX * TAN_HALF_FOV * aspect * depth
   *   ndcY = 1 - 2*sy/H   →   wy = ndcY * TAN_HALF_FOV * depth + CAMERA_AXIS_Y
   * For tap/touch: nearest unjudged note within (HIT_WINDOW_MS, hitRadius).
   * For slide: once a pointer enters a slide's head zone, it "owns" that slide
   * and subsequent nodes are judged by proximity along the drag path. */
  var _worldTmp = { x: 0, y: 0 };
  var _lpTmp = { x: 0, y: 0 };
  var _offsetTmp = { x: 0, y: 0 };
  function screenToWorld(sx, sy) {
    var depth = view.cd;
    var ndcX = (2 * sx / view.w) - 1;
    var ndcY = 1 - (2 * sy / view.h);
    _worldTmp.x = ndcX * TAN_HALF_FOV * view.aspect * depth;
    _worldTmp.y = ndcY * TAN_HALF_FOV * depth + CAMERA_AXIS_Y;
    return _worldTmp;
  }
  /* `type` is 'mouse'/'touch'/'pen'. For mouse, active=true always (hover works
   * for touch notes); for touch/pen, active = down (must be pressed). This
   * mirrors the full version's updatePointer active logic. */
  function getLiveInputTime(eventTimeStamp) {
    var baseT = audio.isPlaying ? audio.getCurrentTime() : game.curTime;
    return eventToChartTime(eventTimeStamp, now(), baseT, 1);
  }
  function handleTapInput(sx, sy, pid, type, eventTimeStamp) {
    if (game.state !== STATE.PLAYING || game.autoPlay) return;
    var w = screenToWorld(sx, sy);
    var isMouse = type === 'mouse';
    game.pointers[pid] = { x: w.x, y: w.y, down: true, active: true, type: type };
    var curTime = getLiveInputTime(eventTimeStamp);
    recordPointerSample(litePointerTimeline, pid, w.x, w.y, true, true, curTime);
    /* Tap notes are click-triggered (immediate judgment on pointerdown).
     * Slide/touch are hover-triggered and handled per-frame by processAllNotes.
     * 判定核心见 shared/tapJudge.judgeTapCore（同刻重叠合并「方案二」内含），
     * 候选仍取 tap 子集 + 二分时间窗。 */
    var tapNotes = getTapNotes();
    var win = findWindowOf(tapNotes, curTime, -game.renderDist);
    var dec = judgeTapCore(tapNotes.slice(win.first, win.last), w.x, w.y, curTime, _tapEnvLite, _TAP_DEPS);
    if (!dec) return; /* no hittable tap / outside judgement window → per-frame miss detection handles it */
    commitJudge(dec.note.id, dec.judgement, dec.dtMs, undefined, undefined, 'tap');
    /* 特效钉落位：`note.x/note.y` 是裸 base，必须补上该音符**自己 timeSec** 的图层偏移
     * （与完整版及本文件 touch/slide 的落位口径一致）——漏掉会让命中的环出现在 base 处，
     * 与渲染中的音符（base+offset）错位。 */
    var lo = landingOffOfLite(dec.note);
    applyLayerTransform(dec.note.x, dec.note.y, lo, _lpTmp);
    audio.playHitSound('tap'); spawnBurst(_lpTmp.x, _lpTmp.y, dec.judgement, 'tap', (dec.note.angle || 0) + lo.angle);
  }
  function handleMoveInput(sx, sy, pid, type, eventTimeStamp) {
    if (game.state !== STATE.PLAYING) return;
    /* Always track pointer position — slides (check down) & touch notes (check
     * active) read it per-frame. For mouse we track even when not pressing, so
     * hover can trigger touch notes (mirrors full version mouse active=true). */
    var existing = game.pointers[pid];
    var w = screenToWorld(sx, sy);
    var isMouse = type === 'mouse';
    var down = existing ? existing.down : false;
    var active = isMouse ? true : down;
    game.pointers[pid] = { x: w.x, y: w.y, down: down, active: active, type: type };
    recordPointerSample(litePointerTimeline, pid, w.x, w.y, down, active, getLiveInputTime(eventTimeStamp));
  }
  function handleReleaseInput(pid) { delete game.pointers[pid]; }

  /* Per-frame coalesced pointer-move buffer. IE11 does NOT coalesce pointermove
   * events (no getCoalescedEvents API), so multi-touch floods the main thread
   * with one event per hardware touch sample per finger. pointermove writes
   * only the latest position here; flushPointerMoves() applies them once per
   * rAF frame before render(). Render reads pointer state once per frame, so
   * coalescing loses no precision. Legacy mouse fallback also uses this buffer:
   * old Safari dispatches very high-frequency mousemove; doing screenToWorld /
   * timeline work per event starves rAF and freezes the game until the mouse
   * stops. `record` marks buffers that should add one timeline sample per flush. */
  var pendingMoves = {};
  function flushPointerMoves() {
    for (var pid in pendingMoves) {
      if (!pendingMoves.hasOwnProperty(pid)) continue;
      var pm = pendingMoves[pid];
      /* Convert screen→world ONCE per frame per pointer (not per event). */
      var w = screenToWorld(pm.sx, pm.sy);
      var ex = game.pointers[pid];
      if (ex) { ex.x = w.x; ex.y = w.y; ex.down = pm.down; ex.active = pm.active; ex.type = pm.type; }
      else game.pointers[pid] = { x: w.x, y: w.y, down: pm.down, active: pm.active, type: pm.type };
      if (pm.record && pm.fresh && game.state === STATE.PLAYING) {
        recordPointerSample(litePointerTimeline, pid, w.x, w.y, pm.down, pm.active, getLiveInputTime(pm.ts));
        pm.fresh = false;
      }
    }
  }

  /* Unified pointer/touch/mouse binding.
   * Pointer Events（IE11+/现代）、MSPointer Events（IE10 专有前缀）、
   * Touch Events（老 Safari / Android / Chrome）、Mouse（纯桌面）四级降级。
   * IE10 既没有 window.PointerEvent，也不支持 W3C Touch Events，必须单独接
   * 带 MSPointer 前缀的那套事件，否则触摸设备会掉进单指 mouse 分支。 */
  function bindInput() {
    var canvasEl = document.getElementById('game-canvas');
    /* Cached canvas rect. Recomputing getBoundingClientRect() on every
     * pointermove is expensive on IE11: updateHUD() dirties layout each frame
     * (progress bar style.width + score/acc/rank textContent), so each per-event
     * getBoundingClientRect forces a synchronous layout reflow. With IE11
     * firing one pointermove per hardware touch sample per finger (no
     * coalescing — IE11 has no getCoalescedEvents), multi-touch produced
     * hundreds of forced reflows/sec → framerate collapse on weak CPUs like
     * the Atom Z3735G. Cache the rect; invalidate on resize/scroll/orientation. */
    var cachedRect = null;
    function legacyRect() {
      var left = 0, top = 0, el = canvasEl;
      while (el) {
        left += el.offsetLeft || 0;
        top += el.offsetTop || 0;
        el = el.offsetParent;
      }
      var sx = window.pageXOffset || (document.documentElement && document.documentElement.scrollLeft)
        || (document.body && document.body.scrollLeft) || 0;
      var sy = window.pageYOffset || (document.documentElement && document.documentElement.scrollTop)
        || (document.body && document.body.scrollTop) || 0;
      return { left: left - sx, top: top - sy, width: canvasEl.offsetWidth || 0, height: canvasEl.offsetHeight || 0 };
    }
    function rect() {
      if (!cachedRect) {
        cachedRect = canvasEl.getBoundingClientRect
          ? canvasEl.getBoundingClientRect()
          : legacyRect();
      }
      return cachedRect;
    }
    function invalidateRect() { cachedRect = null; }
    var _supportsPassive = false;
    try {
      if (Object.defineProperty) {
        var _po = Object.defineProperty({}, 'passive', {
          get: function () { _supportsPassive = true; return true; }
        });
        window.addEventListener('testpassive', function () {}, _po);
        window.removeEventListener('testpassive', function () {}, _po);
      }
    } catch (err) {}
    var _passiveOpt = _supportsPassive ? { passive: true } : false;
    var _passiveCaptureOpt = _supportsPassive ? { capture: true, passive: true } : true;
    window.addEventListener('resize', invalidateRect, _passiveOpt);
    window.addEventListener('scroll', invalidateRect, _passiveCaptureOpt);
    window.addEventListener('orientationchange', invalidateRect, _passiveOpt);
    function offset(e) { var r = rect(); _offsetTmp.x = e.clientX - r.left; _offsetTmp.y = e.clientY - r.top; return _offsetTmp; }
    function touchOffset(t) { var r = rect(); _offsetTmp.x = t.clientX - r.left; _offsetTmp.y = t.clientY - r.top; return _offsetTmp; }

    /* iOS: kill the "double-tap and hold" magnifier bubble (loupe).
       Same approach as the full build's 3D canvas (GameCanvas.tsx) — all three
       parts are needed:
         1) CSS `-webkit-touch-callout: none` (see styles/base.css) turns off
            the long-press callout;
         2) a NON-PASSIVE touchstart whose preventDefault() actually suppresses
            the loupe. Browsers default touchstart to passive on the root but
            also honour `{passive:true}` if anything sets it, and in a passive
            listener preventDefault() is a silent no-op — so the option object
            must be explicit. CSS alone still pops the bubble on some iOS
            versions;
         3) touch-action / -webkit-touch-select / -webkit-touch-callout are set
            on the canvas itself, since that is the real hit target and none of
            these inherit reliably.
       Legacy engines (IE9/IE11) treat the options object as a truthy `capture`
       flag, which is harmless — the listener just runs in the capture phase. */
    if (canvasEl.addEventListener) {
      canvasEl.addEventListener('touchstart', function (e) {
        if (e.preventDefault) e.preventDefault();
      }, { passive: false });
    }

    /* Shared UI filter: Pointer Events, MSPointer and the legacy DOM0 mouse
     * path all need to ignore buttons/menus. Must NOT live inside the Pointer
     * branch — Safari 419 has no PointerEvent and would call an undefined x. */
    var uiHit = function (e) {
      var t = e.target || e.srcElement;
      for (var d = 0; t && d < 6; d++) {
        var tag = t.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (t.id === 'btn-pause' || t.id === 'end-song-btn') return true;
        var cn = t.className;
        if (typeof cn === 'string' && /(^|\s)(screen|hud-pause-btn|btn-tool|pause-btn|end-song-btn)(\s|$)/.test(cn)) return true;
        if (t === document || t === document.body || t === document.documentElement) break;
        t = t.parentNode;
      }
      return false;
    };
    var isMSPointer = !window.PointerEvent && !!window.MSPointerEvent;
    if (window.PointerEvent || isMSPointer) {
      /* 事件名 / 捕捉方法在 IE10 全带 MSPointer 前缀。MSPointerOut 不在结尾绑定：
       * 老 WebKit / IE 会在多指之间派发 out，绑了就会把仍按住的触点提前释放
       * （与 Safari 双 slide 断触同理），只靠 up / cancel 收尾最稳。 */
      var PE = isMSPointer
        ? { down: 'MSPointerDown', move: 'MSPointerMove', up: 'MSPointerUp', cancel: 'MSPointerCancel' }
        : { down: 'pointerdown', move: 'pointermove', up: 'pointerup', cancel: 'pointercancel', leave: 'pointerleave' };
      var capFn = isMSPointer ? 'msSetPointerCapture' : 'setPointerCapture';
      var relFn = isMSPointer ? 'msReleasePointerCapture' : 'releasePointerCapture';
      /* IE10 的 MSPointerEvent.pointerType 是数字（2=touch / 3=pen / 4=mouse），
       * IE11+ 是字符串；下游只用 `type === 'mouse'` 区分 hover 语义，必须归一。 */
      var pointerKind = function (e) {
        var t = e.pointerType;
        if (typeof t === 'number') return t === 2 ? 'touch' : (t === 3 ? 'pen' : 'mouse');
        return t || 'mouse';
      };
      /* IE10 忽略 HTML 元素上的 `pointer-events:none`，`.overlay` / `#hud` 会挡在
       * canvas 前面：真正的触摸目标是它们，不是 canvas。仅把监听器绑在 canvas 上
       * 时，第二根手指（以及第一指之后的 move/up）很容易落到别的层而丢事件。
       * 所以 IE10 改为绑到 document 的**捕获阶段**，无论落点在哪都能收到；
       * 再用 uiHit() 把菜单 / 按钮上的触点排除掉。IE11+ 的 pointer-events 生效，
       * 仍绑 canvas，避免全文档拦截。
       * 注意：这里不再走 02-polyfills 的事件转发（会与 document 捕获重复判定）。 */
      var useDocInput = isMSPointer;
      var inputEl = useDocInput ? document : canvasEl;
      /* IE11 (and modern) Pointer Events. pointerdown judges taps immediately
       * (timing-critical). pointermove only updates the per-frame coalesced
       * buffer (pendingMoves) — flushed once per rAF frame via
       * flushPointerMoves() in loop(). Collapses N_fingers × ~100Hz events
       * down to one update per pointer per frame, with no precision loss
       * (render reads pointer state once per frame anyway). */
      var onDown = function (e) {
        if (uiHit(e)) return;
        observeInputEventTimeStamp(e.timeStamp);
        var p = offset(e);
        if (e.preventDefault) e.preventDefault();
        /* setPointerCapture routes ALL subsequent events for this pointer
         * straight to canvasEl, so IE11's touch-input stack stops hit-testing
         * every ancestor on every move. This cuts per-move routing cost (a real
         * multiplier under 2+ fingers on weak Atoms). Also stops pointerleave
         * firing as the finger slides across child/edge regions. */
        try { canvasEl[capFn](e.pointerId); } catch (err) {}
        handleTapInput(p.x, p.y, e.pointerId, pointerKind(e), e.timeStamp);
        /* Store raw SCREEN coords in pendingMoves — defer screenToWorld to the
         * once-per-frame flush. On IE11 (no coalesced events) multi-touch floods
         * pointermove at ~100Hz/finger, and screenToWorld costs a matrix multiply
         * per event. Doing it per-frame-per-pointer instead of per-event is a
         * large CPU win for 2+ fingers on weak Atoms (the "multi-touch slows
         * down over time" symptom). */
        var prev = pendingMoves[e.pointerId];
        if (prev) { prev.sx = p.x; prev.sy = p.y; prev.down = true; prev.active = true; prev.type = pointerKind(e); }
        else pendingMoves[e.pointerId] = { sx: p.x, sy: p.y, down: true, active: true, type: pointerKind(e) };
      };
      inputEl.addEventListener(PE.down, onDown, useDocInput);
      /* Disable the right-click context menu — long-press on IE / touch also
       * fires contextmenu, which would pop a menu mid-play. */
      canvasEl.addEventListener('contextmenu', function (e) {
        if (e.preventDefault) e.preventDefault();
        return false;
      });
      /* 老 Safari 可能把按住拖动的 canvas 当成可拖拽对象，双保险禁掉。 */
      try { canvasEl.setAttribute('draggable', 'false'); } catch (eDragAttr) {}
      canvasEl.ondragstart = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        return false;
      };
      var onMove = function (e) {
        if (uiHit(e)) return;
        observeInputEventTimeStamp(e.timeStamp);
        var p = offset(e);
        var prev = pendingMoves[e.pointerId];
        var type = prev ? prev.type : pointerKind(e);
        var down = prev ? prev.down : false;
        var active = prev ? prev.active : (type === 'mouse');
        if (prev) { prev.sx = p.x; prev.sy = p.y; }       /* mutate in place — no per-event allocation */
        else {
          pendingMoves[e.pointerId] = { sx: p.x, sy: p.y, down: false, active: active, type: type };
        }
        if (game.state === STATE.PLAYING) {
          var w = screenToWorld(p.x, p.y);
          recordPointerSample(litePointerTimeline, e.pointerId, w.x, w.y, down, active, getLiveInputTime(e.timeStamp));
        }
      };
      var _peMoveOpt = useDocInput ? true : _passiveOpt;
      inputEl.addEventListener(PE.move, onMove, _peMoveOpt);
      /* Function *expression*, not a declaration: IE11 strict mode forbids
       * function declarations nested inside a block (SCRIPT1044). */
      var release = function (pid) {
        try { canvasEl[relFn](pid); } catch (err) {}
        delete pendingMoves[pid]; handleReleaseInput(pid);
      };
      var onUp = function (e) {
        observeInputEventTimeStamp(e.timeStamp);
        release(e.pointerId);
      };
      /* up / cancel 不做 uiHit 过滤：即使在按钮上抬起也必须释放，否则指针残留。 */
      inputEl.addEventListener(PE.up, onUp, _peMoveOpt);
      inputEl.addEventListener(PE.cancel, onUp, _peMoveOpt);
      /* IE10 不绑 out/leave：多指之间会派发 out，绑了会误删仍按住的触点。 */
      if (PE.leave) inputEl.addEventListener(PE.leave, onUp, _peMoveOpt);
      return;
    }
    /* Touch fallback (old Safari — IE11 uses Pointer Events above). Cached
     * rect still applies, so no per-event reflow here either. */
    canvasEl.addEventListener('touchstart', function (e) {
      e.preventDefault();
      observeInputEventTimeStamp(e.timeStamp);
      for (var i = 0; i < e.changedTouches.length; i++) {
        var p = touchOffset(e.changedTouches[i]);
        handleTapInput(p.x, p.y, e.changedTouches[i].identifier, 'touch', e.timeStamp);
      }
    }, false);
    canvasEl.addEventListener('touchmove', function (e) {
      e.preventDefault();
      observeInputEventTimeStamp(e.timeStamp);
      for (var i = 0; i < e.changedTouches.length; i++) {
        var p = touchOffset(e.changedTouches[i]);
        handleMoveInput(p.x, p.y, e.changedTouches[i].identifier, 'touch', e.timeStamp);
      }
    }, false);
    canvasEl.addEventListener('touchend', function (e) {
      observeInputEventTimeStamp(e.timeStamp);
      for (var i = 0; i < e.changedTouches.length; i++) handleReleaseInput(e.changedTouches[i].identifier);
    }, false);
    canvasEl.addEventListener('touchcancel', function (e) {
      observeInputEventTimeStamp(e.timeStamp);
      for (var i = 0; i < e.changedTouches.length; i++) handleReleaseInput(e.changedTouches[i].identifier);
    }, false);
    /* Mouse fallback (no touch at all). Track movement even when not pressing
     * so hover can trigger touch notes (active=true for mouse).
     * IE9 / Safari 419 ignore pointer-events:none, so #hud and .overlay cover
     * the canvas. Bind mouse events at document capture in that case and let
     * uiHit() exclude buttons/menus; synthetic forwarding was unreliable. */
    var mouseDown = false;
    var onMouseDown = function (e) {
      if (uiHit(e)) return;
      /* 游玩画布不需要后续 click；必须阻止 mousedown 默认行为，否则老 Safari
       * 在按住拖动时会进入原生拖拽/选区循环，期间 rAF/timer 被挂起，画面像定住。 */
      if (e.preventDefault) e.preventDefault();
      mouseDown = true;
      /* 丢弃按下前积压的 hover 缓冲，避免 flush 时把 down 覆盖回 false。 */
      delete pendingMoves.mouse;
      var p = offset(e);
      handleTapInput(p.x, p.y, 'mouse', 'mouse', e.timeStamp);
      return false;
    };
    var onMouseMove = function (e) {
      if (uiHit(e)) { delete pendingMoves.mouse; handleReleaseInput('mouse'); return; }
      if (game.state !== STATE.PLAYING) { delete pendingMoves.mouse; return; }
      var p = offset(e);
      var existing = game.pointers.mouse;
      var down = existing ? existing.down : false;
      var prev = pendingMoves.mouse;
      if (prev) {
        prev.sx = p.x; prev.sy = p.y; prev.down = down; prev.active = true;
        prev.type = 'mouse'; prev.ts = e.timeStamp; prev.fresh = true;
      } else {
        pendingMoves.mouse = {
          sx: p.x, sy: p.y, down: down, active: true, type: 'mouse',
          ts: e.timeStamp, record: true, fresh: true
        };
      }
    };
    var onMouseUp = function () {
      mouseDown = false;
      delete pendingMoves.mouse;
      handleReleaseInput('mouse');
    };
    if (window._ie9NoPointerEvents) {
      /* Safari 419 has addEventListener but does not fire DOM-Level-2
       * mousemove/mousedown listeners; DOM0 properties do work. Event bubbling
       * still delivers child-element events to document, and uiHit() below
       * excludes buttons/menus so their own onclick handlers stay intact. */
      document.onmousedown = onMouseDown;
      document.onmousemove = onMouseMove;
      document.onmouseup = onMouseUp;
      window.addEventListener('blur', onMouseUp);
    } else {
      canvasEl.addEventListener('mousedown', onMouseDown);
      canvasEl.addEventListener('mousemove', onMouseMove);
      canvasEl.addEventListener('mouseleave', onMouseUp);
      document.addEventListener('mouseup', onMouseUp);
    }
  }
  bindInput();

