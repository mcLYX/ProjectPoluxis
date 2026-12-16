  /* === Note landing projection guide (mirrors mkProj) ===
   * Faint outline of the note at the judge plane (z=0) that fades in as the
   * note approaches. Opacity = clamp(1 - timeToHitMs / leadMs, 0, 0.95).
   * leadMs is configurable via settings.projectionLeadMs (0 = disabled).
   * If chart.metadata.effectToggles.projection === false, the projection guide
   * is forcibly disabled regardless of the user's leadMs setting. */
  var _projPos = { x: 0, y: 0 };
  var _tPos = { x: 0, y: 0 };
  var _slideProjNote = { type: 'slide', timeSec: 0, x: 0, y: 0, angle: 0 };
  var _toDrawNotes = [];
  var _toDrawPool = [];
  function _toDrawAt(i) {
    var e = _toDrawPool[i];
    if (!e) {
      e = {
        p: { x: 0, y: 0, scale: 0, alpha: 0 },
        kind: 'tap', color: '', isHead: false, noteId: '', nodeIdx: 0,
        wx: 0, wy: 0, timeSec: 0, angle: 0
      };
      _toDrawPool[i] = e;
    }
    return e;
  }
  function drawProjection(note, color, vScale, curTime) {
    /* game.chart is the global chart reference (render() uses a local `chart`
     * shadow which we cannot see here — must access via game.chart). */
    var md = (game.chart && game.chart.metadata) || {};
    var toggles = md.effectToggles || {};
    var projEnabled = toggles.projection !== false;
    if (!projEnabled) return; /* chart disabled projection guide */
    var leadMs = settings.projectionLeadMs;
    if (leadMs <= 0) return; /* 0 = projection guide disabled */
    var timeToHitMs = (note.timeSec - curTime) * 1000;
    if (timeToHitMs < 0 || timeToHitMs > leadMs) return;
    var po = Math.max(0, Math.min(0.95, 1 - timeToHitMs / leadMs));
    if (po <= 0.01) return;
    /* 投影引导 = 落点提示，钉在「最终落位」（base + 音符自己 timeSec 的图层偏移），
     * 不随播放中的整列平移跑动（与完整版一致）。 */
    landingOffOfLiteInto(note, _projOffLite);
    applyLayerTransform(note.x, note.y, _projOffLite, _projPos);
    if (!projectInto(_projP2, _projPos.x, _projPos.y, 0, -1000)) return;
    var _projAngle = (note.angle || 0) + _projOffLite.angle;
    var projTex = (typeof LiteSkin !== 'undefined' && LiteSkin) ? LiteSkin.projection(note.type) : null;
    if (projTex) {
      var projSize = note.type === 'touch' ? TOUCH_SIZE : TAP_SIZE;
      drawLiteSkinImage(projTex, _projP2.x, _projP2.y,
        projSize * view.pxPerUnit * _projP2.scale * vScale,
        color, po, _projAngle * Math.PI / 180);
      return;
    }
    ctx.globalAlpha = po;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    if (_projAngle) {
      ctx.save();
      /* Rotate the projection guide to match the note's direction (angle in
       * degrees, +angle = clockwise) so the player can read the orientation
       * before the note falls. */
      ctx.translate(_projP2.x, _projP2.y);
      ctx.rotate(_projAngle * Math.PI / 180);
      if (note.type === 'tap') {
        var szR = TAP_SIZE * view.pxPerUnit * _projP2.scale * vScale;
        ctx.strokeRect(-szR / 2, -szR / 2, szR, szR);
      } else if (note.type === 'touch') {
        var rR = (TOUCH_SIZE / 2) * view.pxPerUnit * _projP2.scale * vScale;
        ctx.beginPath(); ctx.arc(0, 0, rR * 0.92, 0, Math.PI * 2); ctx.stroke();
      } else {
        var halfR = SLIDE_HALF * view.pxPerUnit * _projP2.scale * vScale;
        ctx.beginPath();
        ctx.moveTo(0, -halfR); ctx.lineTo(halfR, 0);
        ctx.lineTo(0, halfR); ctx.lineTo(-halfR, 0); ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    } else {
      var px = _projP2.x, py = _projP2.y;
      if (note.type === 'tap') {
        var sz = TAP_SIZE * view.pxPerUnit * _projP2.scale * vScale;
        ctx.strokeRect(px - sz / 2, py - sz / 2, sz, sz);
      } else if (note.type === 'touch') {
        var r = (TOUCH_SIZE / 2) * view.pxPerUnit * _projP2.scale * vScale;
        ctx.beginPath(); ctx.arc(px, py, r * 0.92, 0, Math.PI * 2); ctx.stroke();
      } else {
        var half = SLIDE_HALF * view.pxPerUnit * _projP2.scale * vScale;
        ctx.beginPath();
        ctx.moveTo(px, py - half); ctx.lineTo(px + half, py);
        ctx.lineTo(px, py + half); ctx.lineTo(px - half, py); ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  function render() {
    var chart = game.chart;
    if (!chart || !ctx) return;
    var curTime = game.curTime;
    var baseSpeed = game.speed * game.speedMul;
    var spawnLimit = -game.renderDist;
    /* 当前时刻的滚动距离：每帧只算一次（原实现 noteZPos 每音符都算一遍 → O(音符×变速点)）。 */
    game.curScrollDist = globalDistAt(curTime);
    var vScale = game.sizeScale;
    var colorHex = game.currentNoteColor || chart.metadata.noteColor || '#00f0ff';

    /* 图层偏移 + 各图层当前滚动距离：每帧每图层一次（与完整版同构）。 */
    if (game.layerTree) {
      if (!game.layerCurDist) game.layerCurDist = [];
      for (var _li = 0; _li < game.layerTree.nodes.length; _li++) {
        /* 直接写入 game.layerOffs[_li]，不再每次 new {x,y}（原为 layerOffsetAt 返回新对象）。 */
        layerOffsetAtInto(game.layerTree, _li, curTime, game.layerOffs[_li]);
        game.layerCurDist[_li] = layerDistAt(_li, curTime);
      }
    }

    /* Process events first (speed changes, text, note color, etc.) */
    processEvents(curTime);

    /* Per-frame judgment pass (slides + touch hover + tap miss + AutoPlay).
     * Replaces the inline AutoPlay/miss logic that previously lived here. */
    processAllNotes(curTime);

    drawBackground(chart);
    /* effectToggles.gridLines === false hides both the tunnel perspective lines
     * and the judge plane border. Default true if chart omits effectToggles. */
    var _toggles = (chart.metadata && chart.metadata.effectToggles) || {};
    if (_toggles.gridLines !== false) {
      drawTunnel(spawnLimit);
    }

    /* Combo number BEHIND everything (mirrors full version z-[1] layer). */
    drawCombo();

    var win = renderWindow(curTime, spawnLimit, baseSpeed);
    var _ord = win.order;

    /* Two-pass: pipes + projections first (behind), then notes (front). */
    var toDrawNotes = _toDrawNotes;
    toDrawNotes.length = 0;
    for (var i = win.first; i < win.last; i++) {
      var note = _ord === null ? game.notes[i] : game.notes[_ord[i]];
      /* 有效音符色：note.color → 图层色（就近继承 / 图层内 note_color_change）→ 全局 */
    var nc = note.color || (game.layerTree ? layerColorAt(game.layerTree, layerIdxOfLite(note), curTime, colorHex) : colorHex);

      if (note.type === 'slide') {
        var allNodes = getAllSlideNodes(note);
        /* Pipes between consecutive nodes — drawn as tapered ribbons with
         * perspective-scaled width for a 3D "pipe in space" look.
         *
         * CROSS-SECTION APPROACH:
         *   Imagine a physical pipe from A to B. We cut it with two planes:
         *   the judge plane (z=0) and the far render plane (z=spawnLimit).
         *   The visible pipe segment is the portion between these cuts.
         *   Each endpoint's x/y is interpolated along the A→B segment at
         *   the cut z — NOT the node's own position. This ensures the pipe
         *   follows the slide path exactly, even when nodes are judged or
         *   beyond the render distance. */
        for (var pi = 0; pi < allNodes.length - 1; pi++) {
          var nodeA = allNodes[pi];
          var nodeB = allNodes[pi + 1];
          /* 图层滚动距离：slide 子节点沿用头节点图层。 */
          var slideCD = layerCurDistOf(note);
          var zA = noteZPos(nodeA.timeSec, curTime, baseSpeed, nodeA.scrollDist, slideCD);
          var zB = noteZPos(nodeB.timeSec, curTime, baseSpeed, nodeB.scrollDist, slideCD);
          var keyA = note.id + '#' + pi;
          var keyB = note.id + '#' + (pi + 1);
          var judgedA = !!game.judged[keyA];
          var judgedB = !!game.judged[keyB];

          /* Skip when both judged, both far, or both past plane */
          if (judgedA && judgedB) continue;
          if (zA < spawnLimit && zB < spawnLimit) continue;
          if (zA > 0 && zB > 0) continue;

          /* Curve-eased slide pipe (mirrors GameCanvas slide tube).
           * The pipe CENTRELINE is a curve: x/y follow ease(τ), while the depth
           * z follows the scroll-distance profile (linear in time when no
           * speed_change sits inside the segment). So the pipe still connects
           * nodes A and B exactly but BOWS along the travel direction — NOT a
           * straight line. The visible pipe is the portion from the playhead
           * (τ = linear time fraction) to node B, clamped to [spawnLimit, 0].
           * CRITICAL: easing must NOT touch z (time) — only x/y. */
          var ex = nodeB.x - nodeA.x, ey = nodeB.y - nodeA.y;
          var dz = zB - zA;
          var segDur = Math.max(1e-4, nodeB.timeSec - nodeA.timeSec);
          var tau = (curTime - nodeA.timeSec) / segDur;
          if (tau < 0) tau = 0; else if (tau > 1) tau = 1;
          /* Gate on TIME, not eased position: for sine-out etc. ease(τ) hits
           * ~0.999 well before τ=1, which would hide a long tail too early. */
          if (tau >= 0.999) continue;
          /* 二维轨迹缓动：x/y 各自独立曲线（EASING_XY_FNS / easingXY 由构建期
           * 内联 shared/easing.ts 提供）。采样、按住判定点、两端 cap 都用同一对。 */
          var segPair = easingXY(nodeB.easing || 'linear');
          var easeX = segPair.x, easeY = segPair.y;

          /* A speed_change strictly between A and B makes z(τ) non-linear; sample
           * the real scroll-distance profile so the pipe length / playhead honour
           * the speed change (mirrors GameCanvas's zAt). Otherwise cheap linear. */
          /* 用该音符**所属图层**的时间轴采样（含图层自身的 speed_change）。 */
          var nli2 = note.layerIdx;
          var ld2 = game.layerDist[nli2];
          var spArr = (ld2 && ld2.points) ? ld2.points : game.speedPoints;
          var midSpeed = false;
          for (var si = 0; si < spArr.length; si++) {
            if (spArr[si].timeSec > nodeA.timeSec && spArr[si].timeSec < nodeB.timeSec) { midSpeed = true; break; }
          }
          var scrollDistA = midSpeed ? layerDistAt(nli2, nodeA.timeSec) : 0;
          function zAtTau(tt) {
            if (!midSpeed) return zA + tt * dz;
            return zA - (layerDistAt(nli2, nodeA.timeSec + tt * segDur) - scrollDistA) * baseSpeed;
          }

          /* Visible z-band τ-range (z ∈ [spawnLimit, 0]). Linear case solves
           * directly; midSpeed scans (z monotonic for non-negative speeds). */
          var tauBandLo, tauBandHi;
          if (!midSpeed) {
            if (Math.abs(dz) > 1e-6) {
              var tf = (spawnLimit - zA) / dz;   /* z = spawnLimit (far plane) */
              var tj = (0 - zA) / dz;            /* z = 0 (judge plane) */
              tauBandLo = Math.min(tf, tj);
              tauBandHi = Math.max(tf, tj);
            } else {
              tauBandLo = -Infinity; tauBandHi = Infinity;
            }
          } else {
            var blo = Infinity, bhi = -Infinity;
            for (var bq = 0; bq <= 24; bq++) {
              var bzq = zAtTau(bq / 24);
              if (bzq >= spawnLimit && bzq <= 0) {
                if (bq / 24 < blo) blo = bq / 24;
                if (bq / 24 > bhi) bhi = bq / 24;
              }
            }
            if (blo === Infinity) continue;
            /* The 24-step scan only localises the visible band to 1/24 τ.
             * Refine both edges by bisecting the actual z=0 / far-plane
             * crossing; otherwise the pipe tail jumps by ~4% every frame
             * while a speed_change sits inside the segment. */
            var refineEdge = function (insideT, outsideT) {
              var zin = zAtTau(insideT);
              var zout = zAtTau(outsideT);
              var target = NaN;
              if ((zin - 0) * (zout - 0) <= 0) target = 0;
              else if ((zin - spawnLimit) * (zout - spawnLimit) <= 0) target = spawnLimit;
              if (target !== target) return insideT;
              var ba = insideT, bb = outsideT;
              for (var bi = 0; bi < 24; bi++) {
                var bm = (ba + bb) * 0.5;
                if ((zAtTau(bm) - target) * (zin - target) <= 0) bb = bm;
                else ba = bm;
              }
              return (ba + bb) * 0.5;
            };
            var scanStep = 1 / 24;
            tauBandLo = blo <= 0 ? 0 : refineEdge(blo, Math.max(0, blo - scanStep));
            tauBandHi = bhi >= 1 ? 1 : refineEdge(bhi, Math.min(1, bhi + scanStep));
          }
          /* Intersect band with [0,1] and with [τ,1] (nothing before playhead). */
          var visLo = Math.max(tau, tauBandLo, 0);
          var visHi = Math.min(1, tauBandHi);
          if (visLo >= visHi) continue;

          /* Sample the eased curve within the visible band. Adaptive: linear straight
           * segments need only 2 endpoints (or 3 when straddling the far fade knee);
           * curved or midSpeed segments keep 8 samples. */
          var isLinearStraight = !midSpeed && (!nodeB.easing || nodeB.easing === 'linear');
          /* 采样点复用缓冲（每段重置；drawPipeCurve 即时消费，可跨段复用）。 */
          var samples = _samples;
          samples.length = 0;
          if (isLinearStraight) {
            var zFade = spawnLimit + FADE_ZONE;
            var wzLo = zAtTau(visLo);
            var wzHi = zAtTau(visHi);
            var tFade = -1;
            if (Math.abs(dz) > 1e-6 && ((wzLo > zFade && wzHi < zFade) || (wzLo < zFade && wzHi > zFade))) {
              var tfKnee = (zFade - zA) / dz;
              if (tfKnee > visLo + 1e-5 && tfKnee < visHi - 1e-5) tFade = tfKnee;
            }
            var tCount = tFade >= 0 ? 3 : 2;
            for (var sk = 0; sk < tCount; sk++) {
              var tt = sk === 0 ? visLo : ((sk === 1 && tFade >= 0) ? tFade : visHi);
              var wx = nodeA.x + tt * ex;
              var wy = nodeA.y + tt * ey;
              var wz = zAtTau(tt);
              var sp = _sampleAt(samples.length);
              if (!projectInto(sp, wx, wy, wz, spawnLimit)
                && !projectInto(sp, wx, wy, Math.max(spawnLimit, wz), spawnLimit)) continue;
              sp.alpha = Math.max(0.1, Math.min(1, (wz - spawnLimit) / FADE_ZONE));
              samples.push(sp);
            }
          } else {
            var SEGS = 8;
            for (var sk = 0; sk <= SEGS; sk++) {
              var tt = visLo + (visHi - visLo) * (sk / SEGS);
              var wx = nodeA.x + easeX(tt) * ex;
              var wy = nodeA.y + easeY(tt) * ey;
              var wz = zAtTau(tt);
              var sp = _sampleAt(samples.length);
              if (!projectInto(sp, wx, wy, wz, spawnLimit)
                && !projectInto(sp, wx, wy, Math.max(spawnLimit, wz), spawnLimit)) continue;
              sp.alpha = Math.max(0.1, Math.min(1, (wz - spawnLimit) / FADE_ZONE));
              samples.push(sp);
            }
          }
          if (samples.length < 2) continue;

          /* --- Slide pipe color/brightness effects (mirrors GameCanvas.tsx) ---
           * 1. Red: destination node has missLocked → SLIDE_RED.
           * 2. Holding: ANY bound pointer is down AND within the hit zone of the
           *    judge-plane cross-section (curve point at z=0, not the chord). */
          var slideRt = getSlideRt(note.id, allNodes.length);
          var nextNodeRt = slideRt.nodes[pi + 1];
          var isRed = !!nextNodeRt && nextNodeRt.missLocked && !judgedB;
          var isHolding = false;
          if (!isRed) {
            var hasAnyBound = false;
            var straddles = (zA > 0 && zB < 0) || (zA < 0 && zB > 0);
            var tCross = null;
            if (straddles) {
              if (!midSpeed) {
                tCross = (0 - zA) / dz;
              } else {
                /* Bisection for the τ where z(τ)=0 (z monotonic for non-neg speed). */
                var ca = 0, cb = 1;
                for (var bi = 0; bi < 20; bi++) {
                  var bm = (ca + cb) / 2;
                  if ((zAtTau(bm) > 0) === (zA > 0)) ca = bm; else cb = bm;
                }
                tCross = (ca + cb) / 2;
              }
            }
            for (var hbpid in slideRt.boundPointerIds) {
              if (!slideRt.boundPointerIds.hasOwnProperty(hbpid)) continue;
              hasAnyBound = true;
              var hbp = game.pointers[hbpid];
              if (hbp && hbp.down && tCross !== null) {
                var cx = nodeA.x + easeX(tCross) * ex;
                var cy = nodeA.y + easeY(tCross) * ey;
                if (Math.abs(hbp.x - cx) < SLIDE_HIT_HALF && Math.abs(hbp.y - cy) < SLIDE_HIT_HALF) {
                  isHolding = true;
                  break;
                }
              }
            }
            if (!hasAnyBound) isHolding = false;
          }
          var brightness = 1.0;
          if (isHolding) brightness = isRed ? 2.7 : 2.3;
          else if (isRed) brightness = 1.7;
          var pipeColor = isRed ? SLIDE_RED : nc;
          drawPipeCurve(samples, pipeColor, brightness, vScale);

          /* Cross-section caps at the pipe ENDS (playhead edge + node B), fading
           * in smoothly as each end nears the judge plane (z≈0). Drawing the cap at
           * the *ends* — a fixed node position, or the smoothly-moving playhead —
           * (instead of a point that slides along the curve at z=0) is what removes
           * the previous cross-section flicker. Cap alpha ∝ 1-|z|/capZ so it eases
           * in/out with no pop. */
          var capZ = 0.4;
          var wz0 = zAtTau(visLo), wzN = zAtTau(visHi);
          var capA0 = Math.max(0, 1 - Math.abs(wz0) / capZ);
          var capAN = Math.max(0, 1 - Math.abs(wzN) / capZ);
          if (capA0 > 0.01
            && projectInto(_capP2a, nodeA.x + easeX(visLo) * ex, nodeA.y + easeY(visLo) * ey, wz0, spawnLimit)) {
            drawPipeCap(_capP2a, pipeColor, capA0 * Math.min(1, brightness), _capP2a.scale, vScale);
          }
          if (capAN > 0.01
            && projectInto(_capP2b, nodeA.x + easeX(visHi) * ex, nodeA.y + easeY(visHi) * ey, wzN, spawnLimit)) {
            drawPipeCap(_capP2b, pipeColor, capAN * Math.min(1, brightness), _capP2b.scale, vScale);
          }
        }
        /* Slide nodes + projection guides */
        for (var nj = 0; nj < allNodes.length; nj++) {
          var slideNodeKey = note.id + '#' + nj;
          if (game.judged[slideNodeKey]) continue;
          var nz = noteZPos(allNodes[nj].timeSec, curTime, baseSpeed, allNodes[nj].scrollDist, layerCurDistOf(note));
          var slideEnt = _toDrawAt(toDrawNotes.length);
          if (projectInto(slideEnt.p, allNodes[nj].x, allNodes[nj].y, nz, spawnLimit)) {
            slideEnt.kind = 'slide'; slideEnt.color = nc; slideEnt.isHead = nj === 0;
            slideEnt.noteId = note.id; slideEnt.nodeIdx = nj; slideEnt.angle = allNodes[nj].angle;
            toDrawNotes.push(slideEnt);
          }
          /* Projection guide for slide head only (children inherit head's path).
           * 传头节点原始 base（allNodes 已嵌入 curTime 偏移），由 drawProjection 内部钉落位。 */
          if (nj === 0) {
            _slideProjNote.timeSec = note.timeSec;
            _slideProjNote.x = note.x;
            _slideProjNote.y = note.y;
            _slideProjNote.angle = note.angle;
            drawProjection(_slideProjNote, nc, vScale, curTime);
          }
        }
      } else {
        /* tap / touch */
        var tkey = note.id;
        if (game.judged[tkey]) continue;
        var tz = noteZPos(note.timeSec, curTime, baseSpeed, note.scrollDist, layerCurDistOf(note));
        var tOff = offOfLite(note);
        applyLayerTransform(note.x, note.y, tOff, _tPos);
        var noteEnt = _toDrawAt(toDrawNotes.length);
        if (projectInto(noteEnt.p, _tPos.x, _tPos.y, tz, spawnLimit)) {
          noteEnt.kind = note.type; noteEnt.color = nc; noteEnt.noteId = note.id;
          noteEnt.wx = note.x; noteEnt.wy = note.y; noteEnt.timeSec = note.timeSec;
          noteEnt.angle = (note.angle || 0) + tOff.angle;
          toDrawNotes.push(noteEnt);
          /* Landing projection guide at the judge plane. */
          drawProjection(note, nc, vScale, curTime);
        }
      }
    }

    if (_toggles.gridLines !== false) {
      drawJudgePlane();
    }

    for (var d = 0; d < toDrawNotes.length; d++) {
      var item = toDrawNotes[d];
      if (item.kind === 'tap') drawTap(item.p, item.color, vScale, item.angle);
      else if (item.kind === 'touch') drawTouch(item.p, item.color, vScale, item.angle);
      else {
        drawSlideNode(item.p, item.color, vScale, item.isHead, item.angle);
      }
    }

    drawBursts();
    drawComboBursts();
    drawTimingBar();

    /* Event text display (mirrors GameCanvas event text overlay) */
    if (game.currentText && typeof ctx.fillText === 'function') {
      ctx.save();
      var fontSize = Math.round(view.h * 0.05);
      ctx.font = 'bold ' + fontSize + 'px "Rajdhani", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = chart.metadata.bgScheme ? (chart.metadata.bgScheme.accentColor || '#00f0ff') : '#00f0ff';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 10;
      ctx.fillText(game.currentText, view.w / 2, view.h * 0.35);
      ctx.restore();
    }

    /* Song-end check */
    if (game.state === STATE.PLAYING && !game.songEnded && game.totalNotes > 0) {
      if (game.judgedCount >= game.totalNotes || curTime > game.lastNoteTime + 1.5) {
        game.songEnded = true;
        var self = game;
        window.setTimeout(function () { endSong(self); }, 600);
      }
    }
  }

  /* HUD 元素引用与「上次写入值」缓存。
   * 原实现每帧 4 次 document.getElementById（未缓存）+ 无条件写 textContent / style.width
   * （style.width 每帧写还会触发样式/布局计算）。HUD 节点在 index.template.html 里静态存在
   * （10-ui.js 只增删 #hud 的 .active class 与 #hud-chart-info 的内容，不重建这些节点），
   * 故引用可缓存；值未变时跳过写入。 */
  var _hudEl = null;
  var _hudPrev = { score: '', scoreVal: -1, acc: '', rank: '', judged: -1, totalNotes: -1, pct: -1 };
  var _hudProgressNextMs = 0;
  function _writeHudProgress(el, ratio, immediate) {
    var tr = 'scaleX(' + ratio + ')';
    if (immediate) {
      var oldT = el.style.transition;
      var oldWT = el.style.webkitTransition;
      el.style.transition = 'none';
      el.style.webkitTransition = 'none';
      el.style.transform = tr;
      el.style.webkitTransform = tr;
      /* 强制一次样式落地再恢复 80ms 补间，避免归零/Seek 倒滑。 */
      void el.offsetWidth;
      el.style.transition = oldT || '';
      el.style.webkitTransition = oldWT || '';
    } else {
      el.style.transform = tr;
      el.style.webkitTransform = tr;
    }
  }
  function updateHUD() {
    if (!_hudEl) {
      _hudEl = {
        score: document.getElementById('hud-score'),
        acc: document.getElementById('hud-acc'),
        rank: document.getElementById('hud-rank'),
        fill: document.getElementById('hud-progress-fill'),
      };
    }
    if (game.score !== _hudPrev.scoreVal) {
      var scoreTxt = formatInt(game.score);
      if (scoreTxt !== _hudPrev.score) { _hudEl.score.textContent = scoreTxt; _hudPrev.score = scoreTxt; }
      _hudPrev.scoreVal = game.score;
    }
    var judged = game.judgedCount;
    var totalNotes = game.totalNotes || 1;
    /* 只有判定数 / 总音符数变化时才重算 ACC 与潜在 RANK。 */
    if (judged !== _hudPrev.judged || totalNotes !== _hudPrev.totalNotes) {
      var acc = judged > 0
        ? ((game.counts['S-Perfect'] + game.counts['Perfect'] + game.counts['Good'] * 0.5) / judged) * 100
        : 100;
      /* ACC 保留 2 位小数，与完整版 App 同口径。 */
      var accTxt = acc.toFixed(2) + '%';
      if (accTxt !== _hudPrev.acc) { _hudEl.acc.textContent = accTxt; _hudPrev.acc = accTxt; }
      /* RANK: shows the HIGHEST rank still achievable, not current rank.
       * Assumes all remaining notes will be S-Perfect — 与完整版 App 的 potentialRank 同口径：
       *   potentialRank = calculateRank(score + remainingNotes * sPerfectScore) */
      var remaining = Math.max(0, totalNotes - judged);
      var sPerfectScore = calculateNoteScore('S-Perfect', Math.max(1, totalNotes));
      var rankTxt = calculateRank(game.score + remaining * sPerfectScore);
      if (rankTxt !== _hudPrev.rank) { _hudEl.rank.textContent = rankTxt; _hudPrev.rank = rankTxt; }
      _hudPrev.judged = judged;
      _hudPrev.totalNotes = totalNotes;
    }
    /* Progress bar — mirrors full version's TimingBar: 66ms 更新 + CSS 80ms 补间。 */
    var dur = game.lastNoteTime + 1.5;
    var ratio = dur > 0 ? Math.max(0, Math.min(1, game.curTime / dur)) : 0;
    var nowMs = now();
    var rewound = ratio < _hudPrev.pct - 0.002;
    if (rewound || (nowMs >= _hudProgressNextMs && Math.round(ratio * 10000) !== Math.round(_hudPrev.pct * 10000))) {
      _writeHudProgress(_hudEl.fill, Math.round(ratio * 10000) / 10000, rewound);
      _hudPrev.pct = ratio;
      _hudProgressNextMs = nowMs + 66;
    }
    if (game.fastForwardActive && (game.firstNoteTime - game.curTime <= 2)) {
      game.fastForwardActive = false;
      if (fastForwardBtn) removeClass(fastForwardBtn, 'active');
    }
  }

  /* Combo number + wireframe burst are drawn on canvas by drawCombo/drawComboBursts
   * (called from render). Judgment feedback is the rainbow timing bar at the top,
   * also drawn on canvas. The old text popup (hud-judge-text) has been removed. */

  var animId = 0;
  var manualClock = { time: 0, lastStamp: 0, paused: true };
  function getGameTime() {
    if (audio.useHtml5 && audio.isPlaying) return audio.getCurrentTime();
    if (!audio.disabled && audio.ctx && audio.isPlaying) {
      return audio.getCurrentTime();
    }
    return manualClock.time;
  }
  /* ---- Frame-rate gate (mirrors the full version's utils/frameLimiter) ----
   * A PHASE ACCUMULATOR, not a "compare against the previous frame" check: the
   * latter drifts low on non-integer refresh ratios (144Hz targeting 60fps lands
   * on 48). Here an ideal "next allowed time" is advanced by a fixed
   * 1000/maxFps step, so the average rate equals maxFps on 90/120/144/165Hz.
   * A skipped frame does NO work (no render, no judgment pass, no HUD write) but
   * the rAF chain keeps running, which is where the saving comes from.
   * `maxFps <= 0` = unlimited. */
  var _fpsInterval = -1; /* -1 = not initialised */
  var _fpsNext = 0;
  var _fpsLastTick = 0;
  var _fpsTickMs = 0; /* smoothed display frame period (ms) */
  function frameGateAllows(t, maxFps) {
    /* Track the display's own frame period (EWMA, gaps > 100ms ignored so a
     * backgrounded tab can't distort it). Used for the pass-through below. */
    if (_fpsLastTick > 0) {
      var d = t - _fpsLastTick;
      if (d > 0 && d < 100) _fpsTickMs = _fpsTickMs ? (_fpsTickMs * 0.9 + d * 0.1) : d;
    }
    _fpsLastTick = t;

    var iv = (maxFps > 0 && isFinite(maxFps)) ? 1000 / maxFps : 0;
    /* One refinement over the plain phase accumulator: a cap that is at or above
     * the actual refresh rate passes straight through. Otherwise a 60 cap on a
     * 60Hz panel fights the 16.67ms rounding and silently drops ~1 frame in 10
     * (measured 54fps instead of 60) — the gate must only ever LOWER the rate. */
    if (iv === 0 || (_fpsTickMs > 0 && iv <= _fpsTickMs * 1.05)) {
      _fpsInterval = 0;
      return true;
    }
    if (iv !== _fpsInterval) {
      /* First gated call / the cap changed: reset the phase, let this frame run. */
      _fpsInterval = iv;
      _fpsNext = t + iv;
      return true;
    }
    if (t < _fpsNext - 0.5) return false;
    /* Advance by whole steps so the average rate stays exact and a long stall
     * (backgrounded tab) never bursts a queue of frames. */
    do { _fpsNext += iv; } while (_fpsNext <= t);
    return true;
  }

  function loop() {
    /* Frame-rate cap. Skipped frames do nothing at all; game time comes from the
     * wall clock / audio position, so dropping frames never slows the chart down.
     * Only applied with a real rAF (see hasNativeRAF in 02-polyfills): the IE9
     * setTimeout fallback is already ~60Hz and too jittery for an exact gate. */
    if (hasNativeRAF && !frameGateAllows(now(), settings.maxFps)) {
      animId = rAF(loop);
      return;
    }
    if (game.state === STATE.PLAYING) {
      var t = now();
      if (!manualClock.lastStamp) manualClock.lastStamp = t;
      var dt = (t - manualClock.lastStamp) / 1000;
      manualClock.lastStamp = t;
      if (dt > 0 && dt < 1) manualClock.time += dt;
      game.curTime = getGameTime();
      /* Apply coalesced multi-touch moves once per frame, right before the
       * per-frame judgment pass (processAllNotes) reads game.pointers. This
       * is the single flush point for the IE11 pointermove buffer. */
      flushPointerMoves();
      render();
      updateHUD();
    }
    animId = rAF(loop);
  }
