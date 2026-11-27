  /* Time window [firstIdx, lastIdx): notes are sorted by timeSec so a plain
   * binary search suffices. Time-based ⇒ valid for ANY speed sign; used for
   * judgement (miss / autoplay / hit-testing). Mirrors full version. */
  /* 未来窗秒数：按谱面**最小流速**（game.minSpeed，resetGame 已预算）扩宽，
   * 与完整版 GameCanvas 的正流速分支同构。慢速 / 冻结（speed→0）段里同样的
   * Δz 对应更长的 Δt，用常数流速算窗会漏掉仍然可见的音符。minSpeed=0 得到
   * +Infinity → 覆盖到谱面末尾（冻结段的正确语义）。负流速不走这里（渲染改走
   * 距离窗），保守取 1，避免误把窗口收窄。 */
  function futureBufferSec(spawnLimit) {
    var baseSpeed = game.speed * game.speedMul;
    var ms = game.minSpeed;
    var minSpeed = (typeof ms === 'number' && ms >= 0) ? ms : 1;
    return -spawnLimit / (baseSpeed * minSpeed) + 0.3;
  }

  function findWindow(curTime, spawnLimit) {
    var pastBuffer = 0.3 + (game.maxSlideSpan), futureBuffer = futureBufferSec(spawnLimit);
    var pastTh = curTime - pastBuffer, futureTh = curTime + futureBuffer;
    var lo = 0, hi = game.notes.length, mid;
    while (lo < hi) { mid = (lo + hi) >> 1; if (game.notes[mid].timeSec < pastTh) lo = mid + 1; else hi = mid; }
    var first = lo; lo = first; hi = game.notes.length;
    while (lo < hi) { mid = (lo + hi) >> 1; if (game.notes[mid].timeSec <= futureTh) lo = mid + 1; else hi = mid; }
    return { first: first, last: lo };
  }

  /* Render window. Without negative speed events it is just the time window
   * (order = null → iterate game.notes by index). With negative speed, S(t) is
   * non-monotonic so the visible set is NOT a time interval; but z depends only
   * on S(noteTime) - S(curTime), hence the visible set IS a union of contiguous
   * intervals in each layer's scroll-distance space → binary search each layer's
   * notesByLayerDist and merge. maxSlideScrollSpan widens the band so a slide
   * whose head is outside but whose child is inside is still visited.
   * Judgment remains on the time window (processAllNotes), so no note misses. */
  function renderWindow(curTime, spawnLimit, baseSpeed) {
    if (!game.hasNegativeSpeed) {
      var w0 = findWindow(curTime, spawnLimit);
      return { first: w0.first, last: w0.last, order: null };
    }
    var tables = game.notesByLayerDist;
    var u = baseSpeed;
    if (tables && u > 0) {
      var n = game.notes.length;
      var stamp = game.negStamp;
      if (!stamp || stamp.length !== n) {
        stamp = [];
        for (var si = 0; si < n; si++) stamp.push(0);
        game.negStamp = stamp;
      }
      var cand = game.negCand;
      cand.length = 0;
      var frame = (game.negFrame || 0) + 1;
      if (frame > 2147483000) frame = 1;
      game.negFrame = frame;
      var span = game.maxSlideScrollSpan + 0.5;
      var dLo = -6 / u - span;
      var dHi = -spawnLimit / u + span;

      for (var li = 0; li < tables.length; li++) {
        var order = tables[li];
        var cur = game.layerCurDist[li] || 0;
        var loDist = cur + dLo;
        var hiDist = cur + dHi;
        var a = 0, b = order.length, mid;
        while (a < b) {
          mid = (a + b) >> 1;
          if (game.notes[order[mid]].scrollDist < loDist) a = mid + 1;
          else b = mid;
        }
        var first = a;
        b = order.length;
        while (a < b) {
          mid = (a + b) >> 1;
          if (game.notes[order[mid]].scrollDist <= hiDist) a = mid + 1;
          else b = mid;
        }
        for (var k = first; k < a; k++) {
          var idx = order[k];
          if (stamp[idx] === frame) continue;
          stamp[idx] = frame;
          cand.push(idx);
        }
      }
      return { first: 0, last: cand.length, order: cand };
    }
    /* 理论兜底：索引未建立或流速尺度非法时才回全谱。 */
    return { first: 0, last: game.notes.length, order: null };
  }

  /* Compute z position using scroll distance integral (mirrors GameCanvas).
   * This ensures note spacing reflects speed changes before the event visually arrives,
   * preventing teleportation artifacts when speed_change events trigger.
   * `noteDist` is the note's precomputed scroll distance (see resetGame) — passing
   * it avoids a per-note getScrollDistance() linear scan over speed points. */
  /* curDist = 该音符**所属图层**在当前时刻的滚动距离（图层流速已积分在内），
   * 缺省时回退全局当前距离。判定时刻两者相等 → z = JUDGE_Z（不受流速影响）。 */
  function noteZPos(noteTimeSec, curTime, baseSpeed, noteDist, curDist) {
    var nd = (noteDist === undefined || noteDist === null) ? globalDistAt(noteTimeSec) : noteDist;
    var cd = (curDist === undefined || curDist === null)
      ? ((game.curScrollDist === undefined) ? globalDistAt(curTime) : game.curScrollDist)
      : curDist;
    return JUDGE_Z - (nd - cd) * baseSpeed;
  }

  /* 该音符**所属图层**在当前时刻的滚动距离（slide 子节点沿用头节点图层）。
   * 无图层树时 layerCurDist 为空数组 → 取到 undefined，由 noteZPos 回退全局距离。 */
  function layerCurDistOf(note) {
    return game.layerCurDist[note.layerIdx];
  }

  /* —— 图层（Layer）运行时（与完整版 GameCanvas 同构；ES5）—— */
  var ZERO_OFF_LITE = { x: 0, y: 0, angle: 0 };
  /* shared/layers.ts 禁止运行时 import，beat→秒 / easing / 斜坡步进都要在这注入
   * （完整版由 src/utils/layers.ts 注入）。⚠️ 直接调用 buildLayerTree(chart) 会因
   * deps 缺失而抛错 —— 必须走这个包装。 */
  /* easeLite 是**标量**缓动，只给 speed_change 的 duration 斜坡用；
   * offset_change 的 (offsetX, offsetY) 是二维过渡，交给 easingXY 的 x/y 曲线对
   * （由构建期内联 shared/easing.ts 提供，未知名字内部兜底 linear）。 */
  function easeLite(name, t) {
    var fn = EASING_FNS[name] || EASING_FNS.linear;
    return fn(t);
  }
  function buildLayerTreeLite(chart) {
    var meta = (chart && chart.metadata) || {};
    return buildLayerTree(chart, {
      beatToSec: function (beat) {
        return beatToSecondsMultiBpm(beat, meta.bpm, meta.offset, meta.bpmlist);
      },
      ease: easeLite,
      easeXY: easingXY,
      rampSteps: SPEED_RAMP_STEPS
    });
  }
  /** 全局（默认根图层基底）在时刻 t 的累计滚动距离（前缀表 → O(log N)）。 */
  function globalDistAt(t) {
    return game.speedPrefix
      ? prefixDistanceAt(game.speedPrefix, t)
      : getScrollDistance(t, game.speedPoints);
  }
  /* 图层 li 在时刻 t 的滚动距离：有自身变速事件时走该层的时间轴，否则「全局 × 常数倍率」。 */
  function layerDistAt(li, t) {
    var ld = game.layerDist ? game.layerDist[li] : null;
    if (ld && ld.points) {
      return ld.prefix ? prefixDistanceAt(ld.prefix, t) : getScrollDistance(t, ld.points);
    }
    /* 只有默认根图层以顶层 events 为基底；其余图层基底 = 常数 1（距离 = t）。 */
    var base = (ld && ld.globalBase) ? globalDistAt(t) : t;
    return (ld && ld.mul !== 1) ? ld.mul * base : base;
  }
  var slideViewCache = {};
  function layerIdxOfLite(note) {
    return game.layerTree ? noteLayerIdx(game.layerTree, note) : 0;
  }
  function offOfLite(note) {
    if (!game.layerTree) return ZERO_OFF_LITE;
    var idx = layerIdxOfLite(note);
    var offs = game.layerOffs;
    return idx >= 0 && idx < offs.length ? offs[idx] : ZERO_OFF_LITE;
  }
  function layerOffAtIdxLite(idx, t) {
    return game.layerTree ? layerOffsetAt(game.layerTree, idx, t) : ZERO_OFF_LITE;
  }
  /* 音符时间取值：`note` 结构上可能缺 timeSec，取不到即按 0（等价原先内联的
   * `typeof note.timeSec === 'number'` 三元）。原先同一表达式在两处各写一遍。 */
  function noteTimeOfLite(note) {
    return (note && typeof note.timeSec === 'number') ? note.timeSec : 0;
  }

  /* 判定落位偏移（按音符自己 timeSec）——投影引导/打击特效钉落位用。 */
  function landingOffOfLite(note) {
    if (!game.layerTree) return ZERO_OFF_LITE;
    return layerOffAtIdxLite(layerIdxOfLite(note), noteTimeOfLite(note));
  }
  /* 写入式变体：热路径（每可见音符每帧 / 每图层每帧）用，避免每次分配 {x,y}。
   * 共享 layers.ts 已提供零分配的 layerOffsetAtInto（与完整版同一份实现）。
   * 各调用点用各自的 scratch，避免被中途调用串改。 */
  var _projOffLite = { x: 0, y: 0, angle: 0 };
  var _touchOffLite = { x: 0, y: 0, angle: 0 };
  function layerOffAtIdxLiteInto(idx, t, out) {
    if (!game.layerTree) { out.x = 0; out.y = 0; out.angle = 0; return; }
    layerOffsetAtInto(game.layerTree, idx, t, out);
  }
  function landingOffOfLiteInto(note, out) {
    if (!game.layerTree) { out.x = 0; out.y = 0; out.angle = 0; return; }
    layerOffAtIdxLiteInto(layerIdxOfLite(note), noteTimeOfLite(note), out);
  }
