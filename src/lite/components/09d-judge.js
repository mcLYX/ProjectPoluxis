  /* tap 命中检索（pointerdown 即时判定）已下沉 shared/tapJudge.judgeTapCore
   * （构建期内联为本作用域的 judgeTapCore）。Touch notes 仍是悬停触发，逐帧由
   * processTouchNote 处理，不经 tap。候选仍取 tap 子集 + 二分时间窗，保持
   * 「只扫窗口内 tap」的既有优化。 */
  var tapNotesCache = null, tapNotesCacheKey = null;
  function getTapNotes() {
    if (tapNotesCache && tapNotesCacheKey === game.notes) return tapNotesCache;
    tapNotesCache = game.notes.filter(function (n) { return n.type === 'tap'; });
    tapNotesCacheKey = game.notes;
    return tapNotesCache;
  }
  function findWindowOf(notes, curTime, spawnLimit) {
    var pastBuffer = 0.3 + (game.maxSlideSpan), futureBuffer = futureBufferSec(spawnLimit);
    var pastTh = curTime - pastBuffer, futureTh = curTime + futureBuffer;
    var lo = 0, hi = notes.length, mid;
    while (lo < hi) { mid = (lo + hi) >> 1; if (notes[mid].timeSec < pastTh) lo = mid + 1; else hi = mid; }
    var first = lo; lo = first; hi = notes.length;
    while (lo < hi) { mid = (lo + hi) >> 1; if (notes[mid].timeSec <= futureTh) lo = mid + 1; else hi = mid; }
    return { first: first, last: lo };
  }
  /* tap / touch 判定核心的环境面与依赖注入。
   * 依赖符号全部来自构建期内联的 shared/gameplaySpec.ts，与完整版
   * src/systems/tapJudge.ts 同源（判定窗口 / 命中盒半宽 / 档位评定 / 盒内与窗口判定）。 */
  var _TAP_DEPS = {
    hitWindowMs: HIT_WINDOW_MS,
    tapHitHalf: TAP_HIT_HALF,
    touchHitHalf: TOUCH_HIT_HALF,
    isWithinBox: isWithinBox,
    withinHitWindow: withinHitWindow,
    evaluateJudgement: evaluateJudgement
  };
  /* 合成立即位置 = base + 该音符图层偏移（渲染与判定同一份值）；偏移为 0 时直接返回
   * 音符本身，省一次分配。 */
  function _effectivePosLite(n) {
    var o = offOfLite(n);
    if (o.x === 0 && o.y === 0 && o.angle === 0) return n;
    var out = { x: 0, y: 0 };
    applyLayerTransform(n.x, n.y, o, out);
    return out;
  }
  var _tapEnvLite = {
    getEffectivePos: _effectivePosLite,
    isJudged: function (n) { return !!game.judged[n.id]; }
  };
  var _touchEnvLite = {
    getEffectivePos: _effectivePosLite,
    isAnyPointerInside: isAnyPointerInside,
    findHitTimeInWindow: function (x, y, half, winStart, winEnd) {
      return findPointerHitTimeInWindow(litePointerTimeline, x, y, half, winStart, winEnd, false);
    }
  };

  /* Is any active pointer within square half-size `half` of (x,y)?
   * Uses `active` (not `down`): mouse pointers are active on hover (no click),
   * touch/pen pointers are active only while pressed — matches full version's
   * `active = isTouchLike ? down : true`. Used for touch notes (hover-trigger). */
  function isAnyPointerInside(x, y, half) {
    for (var pid in game.pointers) {
      if (!game.pointers.hasOwnProperty(pid)) continue;
      var p = game.pointers[pid];
      if (!p.active) continue;
      if (Math.abs(p.x - x) < half && Math.abs(p.y - y) < half) return true;
    }
    return false;
  }

  /* Slide chain state helpers — mirror GameCanvas slideStateRef. */
  function getAllSlideNodes(note) {
    var cached = slideViewCache[note.id];
    if (!cached) {
      cached = [{ x: note.x, y: note.y, timeSec: note.timeSec, scrollDist: note.scrollDist, angle: note.angle || 0 }];
      if (note.resolvedNodes) {
        for (var s = 0; s < note.resolvedNodes.length; s++) {
          var rn = note.resolvedNodes[s];
          cached.push({ x: rn.x, y: rn.y, timeSec: rn.timeSec, scrollDist: rn.scrollDist, angle: rn.angle || 0 });
        }
      }
      slideViewCache[note.id] = cached;
    }
    /* 每帧重同步：图层变换(base)（与完整版 getAllNodesEff 同构——
     * 渲染（节点/管线采样/截面/端帽）与判定共用同一份「合成后坐标与角度」）。
     * 注意不能直接改写 resolvedNodes 原对象（那是谱面数据），这里全是副本。 */
    var off = offOfLite(note);
    applyLayerTransform(note.x, note.y, off, cached[0]);
    cached[0].angle = (note.angle || 0) + off.angle;
    if (note.resolvedNodes) {
      for (var i = 0; i < note.resolvedNodes.length; i++) {
        var rni = note.resolvedNodes[i];
        applyLayerTransform(rni.x, rni.y, off, cached[i + 1]);
        cached[i + 1].angle = (rni.angle || 0) + off.angle;
      }
    }
    return cached;
  }
  function getSlideRt(noteId, nodeCount) {
    var rt = game.slideStates[noteId];
    if (!rt || rt.nodes.length !== nodeCount) {
      /* 节点运行态由共享内核创建（字段与原手抄版逐字一致）；headReleasePending 是
       * 内核头窗口逻辑所需的标志，必须显式初始化（原实现依赖 undefined 为假值）。 */
      rt = { boundPointerIds: {}, nodes: createSlideJudgeNodes(nodeCount), headReleasePending: false };
      game.slideStates[noteId] = rt;
    }
    return rt;
  }

  /* Point on the slide segment A→B at fraction f∈[0,1] — kept for reference /
   * potential editor use. The gameplay pipe now samples the eased curve
   * directly (see the slide-pipe block in render()), so this is unused there. */
  function slideSegPoint(nodeA, nodeB, zA, zB, spawnLimit, f) {
    var z = zA + f * (zB - zA);
    var x = nodeA.x + f * (nodeB.x - nodeA.x);
    var y = nodeA.y + f * (nodeB.y - nodeA.y);
    var dz = zB - zA;
    if (z > 0) {
      var t0 = dz !== 0 ? (0 - zA) / dz : 0;
      x = nodeA.x + t0 * (nodeB.x - nodeA.x);
      y = nodeA.y + t0 * (nodeB.y - nodeA.y);
      z = 0;
    } else if (z < spawnLimit) {
      var t1 = dz !== 0 ? (spawnLimit - zA) / dz : 1;
      x = nodeA.x + t1 * (nodeB.x - nodeA.x);
      y = nodeA.y + t1 * (nodeB.y - nodeA.y);
      z = spawnLimit;
    }
    return { x: x, y: y, z: z };
  }

  /* === processSlide 的复用缓冲与无闭包 helper ===
   * 判定内核已下沉到 src/shared/slideJudge.ts（构建期内联），这里只剩「把 Lite
   * 运行时形态翻译成内核输入」所需的复用缓冲。processSlide 同步、不可重入，
   * 且每条 slide 顺序处理 —— 复用安全。 */
  var _slideLandTmp = { x: 0, y: 0 };
  var _slideLandOut = { x: 0, y: 0 };
  /** 绑定数（for..in 计数，避免每帧 Object.keys 分配）。 */
  function _boundCount(obj) {
    var n = 0;
    for (var k in obj) { if (obj.hasOwnProperty(k)) n++; }
    return n;
  }
  /** 落点偏移 = base - 当前帧偏移 + 该节点 timeSec 的落点偏移；写入复用缓冲（无分配）。 */
  function _slideLanding(note, nd) {
    layerOffAtIdxLiteInto(layerIdxOfLite(note), nd.timeSec, _slideLandTmp);
    var hoff = offOfLite(note);
    unapplyLayerTransform(nd.x, nd.y, hoff, _slideLandOut);
    applyLayerTransform(_slideLandOut.x, _slideLandOut.y, _slideLandTmp, _slideLandOut);
    _slideLandOut.angle = (nd.angle || 0) - hoff.angle + _slideLandTmp.angle;
    return _slideLandOut;
  }
  /* ---------------------------------------------------------------------------
   * slide 判定的跨端复用层。
   *
   * 判定内核已下沉到 src/shared/slideJudge.ts（3D / 2D / Lite 单一真相），由
   * build-lite 内联成本作用域的 processSlideCore / createSlideJudgeNodes。手抄的
   * 状态机（红锁 / 头节点特殊窗口 / 早锁 S-Perfect / 多指绑定剪枝）已删除，
   * 本层只负责形态翻译：
   *   - game.pointers 是对象映射，内核要数组 → _slidePtrs 复用缓冲（零分配）；
   *   - rt.boundPointerIds 是普通对象，内核要 SlideBinding → 单个复用适配器 +
   *     可变目标引用（不用 WeakMap —— IE9 没有）。
   * ------------------------------------------------------------------------- */

  /** 当前正在判定的 slide（供 commit 回调查阅；processSlide 开头设置）。 */
  var _slideCurNote = null;
  var _slideCurNodes = null;
  /** 复用适配器当前的绑定容器目标。 */
  var _slideBoundTarget = null;

  /** 指针数组复用缓冲：每个槽位是同一个对象，逐帧原地改写，热路径零分配。 */
  var _slidePtrs = [];
  function _slidePointersFrom() {
    var n = 0;
    for (var k in game.pointers) {
      if (!game.pointers.hasOwnProperty(k)) continue;
      var p = game.pointers[k];
      var slot = _slidePtrs[n];
      if (!slot) { slot = { id: '', x: 0, y: 0, down: false }; _slidePtrs[n] = slot; }
      slot.id = k; slot.x = p.x; slot.y = p.y; slot.down = !!p.down;
      n++;
    }
    _slidePtrs.length = n;
    return _slidePtrs;
  }

  /** rt.boundPointerIds（普通对象）→ 内核要求的 SlideBinding 接口。 */
  var _slideBoundAdapter = {
    has: function (id) { return _slideBoundTarget.hasOwnProperty(id); },
    add: function (id) { _slideBoundTarget[id] = true; },
    /* 关键字作键名需加引号（ES3 解析器友好）。 */
    'delete': function (id) { delete _slideBoundTarget[id]; },
    size: function () { return _boundCount(_slideBoundTarget); },
    ids: function () {
      var out = [];
      for (var k in _slideBoundTarget) { if (_slideBoundTarget.hasOwnProperty(k)) out.push(k); }
      return out;
    },
    idsInto: function (out) {
      out.length = 0;
      for (var k in _slideBoundTarget) { if (_slideBoundTarget.hasOwnProperty(k)) out.push(k); }
    }
  };

  /* 内核的依赖注入。这些符号全部来自构建期内联的 shared/gameplaySpec.ts，
   * 与完整版同源（判定窗口 / 命中盒半宽 / 档位评定 / 盒内判定 / 窗口判定）。 */
  var _SLIDE_DEPS = {
    hitWindowMs: HIT_WINDOW_MS,
    slideHitHalf: SLIDE_HIT_HALF,
    evaluateJudgement: evaluateJudgement,
    isWithinBox: isWithinBox,
    withinHitWindow: withinHitWindow
  };

  /** 内核的 commit 回调；语义与原 _commitSlideNode 逐字一致，但区分两种提交形态：
   *   - Miss（超窗）：带落点提交，**不**播音效、不爆花；
   *   - 其余档位（命中）：额外播音效 + 爆花。
   *  judged 标记与绑定入链由内核的 applyJudge 完成，此处不重复。 */
  function _commitSlideNodeLite(idx, j, dt) {
    var note = _slideCurNote;
    var cnd = _slideCurNodes[idx];
    if (j === 'Miss') {
      var lm = _slideLanding(note, cnd);
      commitJudge(note.id + '#' + idx, 'Miss', dt, lm.x, lm.y, 'slide', lm.angle);
      return;
    }
    commitJudge(note.id + '#' + idx, j, dt, undefined, undefined, 'slide');
    audio.playHitSound('slide');
    var lp = _slideLanding(note, cnd);
    spawnBurst(lp.x, lp.y, j, 'slide', lp.angle);
  }

  /* Per-frame slide judgment — faithful port of GameCanvas.processSlide.
   * Key rule: nodes are judged ONLY when dt>=0 (node reached the plane),
   * never early on proximity alone. This fixes the "early judgment" bug. */
  /* Per-frame slide judgment.
   *
   * 判定内核见 src/shared/slideJudge.ts（构建期内联为本作用域的 processSlideCore）。
   * 本函数只做「形态翻译 + 提交」：节点仅在 dt>=0（到达判定面）时判定，绝不因临近
   * 而提前判定。原先手抄的 250 行状态机已删除。 */
  function processSlide(note, curTime) {
    if (note.fake) return; /* 假音符：整条 slide 链不判定、不产生 Miss */
    var allNodes = getAllSlideNodes(note);
    var rt = getSlideRt(note.id, allNodes.length);
    /* 供 commit 回调读取当前 slide 上下文（内核同步调用，不会跨帧残留）。 */
    _slideCurNote = note;
    _slideCurNodes = allNodes;
    _slideBoundTarget = rt.boundPointerIds;
    processSlideCore({
      nodes: allNodes,
      rt: rt,
      bound: _slideBoundAdapter,
      pointers: _slidePointersFrom(),
      curTime: curTime,
      autoPlay: !!game.autoPlay,
      commit: _commitSlideNodeLite
    }, _SLIDE_DEPS);
  }

  /* Per-frame touch note judgment — 与 GameCanvas 的 touch 判定同口径。
   * Touch notes are hover-triggered: any held pointer inside the zone during
   * the timing window counts. No tap/click required.
   *
   * 判定核心见 shared/tapJudge.processTouchCore（构建期内联）：早扫记账 / 到面结算 /
   * 超窗 Miss 的状态机由核心负责，状态就地写回 game.touchStates（跨帧保留），本函数
   * 只做「提交」（音效 / 特效 / 落位）。 */
  function processTouchNote(note, curTime) {
    if (note.fake) return; /* 假音符：完全不参与判定 */
    var track = game.touchStates[note.id];
    if (!track) { track = createTouchJudgeState(); game.touchStates[note.id] = track; }
    var dec = processTouchCore(note, curTime, !!game.autoPlay, track, _touchEnvLite, _TAP_DEPS);
    if (!dec) return;
    landingOffOfLiteInto(note, _touchOffLite);
    var lo = _touchOffLite; /* 落点 = 自身 timeSec 的图层偏移 */
    var _tlp = { x: 0, y: 0 };
    applyLayerTransform(note.x, note.y, lo, _tlp);
    var _tAng = (note.angle || 0) + lo.angle;
    if (dec.judgement === 'Miss') {
      /* 超窗 Miss：带落点提交，不播音效、不爆花（与抽出前一致）。 */
      commitJudge(note.id, 'Miss', dec.dtMs, _tlp.x, _tlp.y, 'touch', _tAng);
      return;
    }
    commitJudge(note.id, dec.judgement, dec.dtMs, _tlp.x, _tlp.y, 'touch', _tAng);
    audio.playHitSound('touch'); spawnBurst(_tlp.x, _tlp.y, dec.judgement, 'touch', _tAng);
  }

  /* Per-frame judgment pass for ALL notes (slides + touch + tap miss).
   * Replaces the inline AutoPlay/miss logic that was in render(). Tap notes
   * are still hit via judgeTapCore on pointerdown; here we only detect misses. */
  /* 处理已发生的事件（与 GameCanvas 的事件循环同口径）。
   * 支持 speed_change / text_display / note_color_change；
   * bg_change 在 Lite 无效（Lite 没有背景层实现），仅留空处理。 */
  function processEvents(curTime) {
    var evts = game.events;
    if (!evts || evts.length === 0) return;
    while (game.nextEventIdx < evts.length && evts[game.nextEventIdx].timeSec <= curTime) {
      var evt = evts[game.nextEventIdx];
      if (evt.eventType === 'speed_change' && typeof evt.speed === 'number') {
        /* Note: visual spacing is precomputed via scroll distance, so speedMul here
         * only affects future movement speed, not current note positions. */
        game.currentSpeedMul = evt.speed;
      } else if (evt.eventType === 'bg_change') {
        /* 只改渐变色；媒体层由歌曲文件决定（旧谱面的 bgImage 字段忽略）。 */
        if (typeof evt.gradientStart === 'string') game.bgStart = evt.gradientStart;
        if (typeof evt.gradientEnd === 'string') game.bgEnd = evt.gradientEnd;
      } else if (evt.eventType === 'text_display') {
        game.currentText = evt.text || '';
        var dur = typeof evt.textDuration === 'number' ? evt.textDuration : 2;
        game.currentTextTimeout = curTime + dur;
      } else if (evt.eventType === 'note_color_change' && evt.noteColor) {
        game.currentNoteColor = evt.noteColor;
      }
      game.nextEventIdx++;
    }
    /* Clear text if timeout expired */
    if (game.currentText && curTime > game.currentTextTimeout) {
      game.currentText = null;
    }
  }

  function processAllNotes(curTime) {
    if (curTime < game.lastJudgeTime - 0.5) {
      game.judgeCursor = 0;
      clearPointerTimeline(litePointerTimeline);
    }
    game.lastJudgeTime = curTime;

    var futureCutoff = curTime + HIT_WINDOW_MS / 1000 + 0.05;
    var cursor = game.judgeCursor || 0;
    if (cursor < 0 || cursor > game.notes.length) cursor = 0;
    while (cursor < game.notes.length) {
      var cn = game.notes[cursor];
      if (cn.fake) { cursor++; continue; }
      if (cn.type === 'slide') {
        var nodesCount = 1 + (cn.resolvedNodes ? cn.resolvedNodes.length : 0);
        var rt = game.slideStates[cn.id];
        var allDone = !!(rt && rt.nodes.length === nodesCount);
        if (allDone && rt) {
          for (var k = 0; k < rt.nodes.length; k++) {
            if (!rt.nodes[k].judged) { allDone = false; break; }
          }
        }
        if (!allDone) break;
        cursor++;
      } else {
        if (!game.judged[cn.id]) break;
        cursor++;
      }
    }
    game.judgeCursor = cursor;

    for (var i = cursor; i < game.notes.length; i++) {
      var n = game.notes[i];
      if (n.timeSec > futureCutoff) break;
      if (n.fake) continue; /* 假音符：不判定（仍渲染） */
      if (n.type === 'slide') {
        processSlide(n, curTime);
      } else if (n.type === 'touch') {
        if (!game.judged[n.id]) processTouchNote(n, curTime);
      } else {
        /* tap: only miss detection here; hits via judgeTapCore on pointerdown */
        if (!game.autoPlay && !game.judged[n.id] && curTime > n.timeSec + HIT_WINDOW_MS / 1000) {
          var lo = landingOffOfLite(n);
          var _mp = { x: 0, y: 0 };
          applyLayerTransform(n.x, n.y, lo, _mp);
          commitJudge(n.id, 'Miss', 0, _mp.x, _mp.y, 'tap', (n.angle || 0) + lo.angle);
        } else if (game.autoPlay && !game.judged[n.id] && curTime >= n.timeSec) {
          var dt = (curTime - n.timeSec) * 1000;
          var lo = landingOffOfLite(n);
          var _ap = { x: 0, y: 0 };
          applyLayerTransform(n.x, n.y, lo, _ap);
          commitJudge(n.id, 'S-Perfect', dt);
          audio.playHitSound('tap'); spawnBurst(_ap.x, _ap.y, 'S-Perfect', 'tap', (n.angle || 0) + lo.angle);
        }
      }
    }
    prunePointerTimeline(litePointerTimeline, curTime - 0.5);
  }
