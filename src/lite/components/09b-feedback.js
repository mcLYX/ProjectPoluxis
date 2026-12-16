  /* Spawn a hit burst at world (wx,wy). The 4th arg `nt` is the note type
   * ('tap'/'touch'/'slide') so the burst shape matches the note (mirrors
   * full version spawnBurst using _tapOutlineGeo/_touchOutlineGeo/_slideOutlineGeo).
   * baseSize = the note's projected size at the judge plane (z=0).
   * scaleTarget = per-judgment growth factor (1.2/1.1/1.05/1.0) from JUDGE_SCALE.
   * Animation: size = baseSize * (1 + (scaleTarget-1) * sin(p*π/2)), 300ms, linear fade.
   * 与 GameCanvas 的命中爆发动画同口径（缓动与 300ms 时长）。 */
  var burstPool = [];
  /* 复用 P2 / 采样缓冲：消除每帧每音符 / 每采样点的临时对象分配。
   * 各缓冲即用即弃、单线程顺序消费 —— 复用安全。 */
  var _burstP2 = { x: 0, y: 0, scale: 0, alpha: 0 };
  var _projP2 = { x: 0, y: 0, scale: 0, alpha: 0 };
  var _capP2a = { x: 0, y: 0, scale: 0, alpha: 0 };
  var _capP2b = { x: 0, y: 0, scale: 0, alpha: 0 };
  var _samples = [];
  var _samplePool = [];
  function _sampleAt(i) {
    var o = _samplePool[i];
    if (!o) { o = { x: 0, y: 0, scale: 0, alpha: 0 }; _samplePool[i] = o; }
    return o;
  }
  function spawnBurst(wx, wy, jType, nt, angle) {
    if (!projectInto(_burstP2, wx, wy, 0, -1000)) return;
    var kind = nt || 'tap';
    var vs = game.sizeScale;
    /* Same formula as drawProjection at z=0 (p.scale = 1).
     * NOTE: drawBursts uses `r` as the HALF-size for shapes:
     *   tap  → strokeRect(-r, -r, r*2, r*2) → r is half-width
     *   touch→ arc(0, 0, r) → r is radius (already half)
     *   slide→ diamond with r as half-diagonal (already half)
     * So tap's baseSize must be HALVED to match the projection guide. */
    var baseSize;
    if (kind === 'touch') {
      baseSize = (TOUCH_SIZE / 2) * view.pxPerUnit * _burstP2.scale * vs;
    } else if (kind === 'slide') {
      baseSize = SLIDE_HALF * view.pxPerUnit * _burstP2.scale * vs;
    } else {
      baseSize = (TAP_SIZE / 2) * view.pxPerUnit * _burstP2.scale * vs;
    }
    var b = burstPool.pop() || {};
    b.x = _burstP2.x; b.y = _burstP2.y; b.start = now(); b.dur = 300;
    b.color = JUDGE_COLORS[jType]; b.kind = kind; b.baseSize = baseSize;
    b.scaleTarget = JUDGE_SCALE[jType] || 1.0;
    b.angle = (typeof angle === 'number') ? angle : 0;
    game.bursts.push(b);
  }
  /* Draw active bursts. Shape varies by note type:
   *   tap → square, touch → circle, slide → diamond.
   * Size: starts at baseSize (note size at judge plane), grows to
   *   baseSize * scaleTarget via sine curve (1.2× max for S-Perfect).
   *   与 GameCanvas 的命中爆发动画同口径。 */
  function drawBursts() {
    var bursts = game.bursts;
    if (bursts.length === 0) return;
    var t = now();
    /* 原地压缩（代替每帧 new kept 数组）——无 burst 时也零分配。 */
    var write = 0;
    ctx.lineWidth = 3;
    for (var i = 0; i < bursts.length; i++) {
      var b = bursts[i];
      var prog = (t - b.start) / b.dur;
      if (prog >= 1) { burstPool.push(b); continue; }
      /* Sine-eased scale: 1 at start → scaleTarget at end (p=1).
       * multiplier = 1 + (scaleTarget - 1) * sin(p * π / 2) */
      var multiplier = 1 + (b.scaleTarget - 1) * Math.sin(prog * Math.PI * 0.5);
      var r = b.baseSize * multiplier;
      ctx.globalAlpha = (1 - prog) * 0.95;
      ctx.strokeStyle = b.color;
      if (b.angle) {
        ctx.save();
        ctx.translate(b.x, b.y);
        /* Rotate the burst outline to match the note's direction (angle in degrees,
         * +angle = clockwise, consistent with the note visuals and full version). */
        ctx.rotate(b.angle * Math.PI / 180);
        if (b.kind === 'touch') {
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        } else if (b.kind === 'slide') {
          /* diamond (45° square) */
          ctx.beginPath();
          ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath();
          ctx.stroke();
        } else {
          /* tap: square */
          ctx.strokeRect(-r, -r, r * 2, r * 2);
        }
        ctx.restore();
      } else {
        if (b.kind === 'touch') {
          ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.stroke();
        } else if (b.kind === 'slide') {
          ctx.beginPath();
          ctx.moveTo(b.x, b.y - r); ctx.lineTo(b.x + r, b.y); ctx.lineTo(b.x, b.y + r); ctx.lineTo(b.x - r, b.y); ctx.closePath();
          ctx.stroke();
        } else {
          ctx.strokeRect(b.x - r, b.y - r, r * 2, r * 2);
        }
      }
      bursts[write++] = b;
    }
    ctx.globalAlpha = 1;
    bursts.length = write;
  }

  function commitJudge(id, j, dt, wx, wy, nt, angle) {
    if (game.judged[id]) return;
    game.judged[id] = true;
    /* 不计分音符（noScore）：参与判定，但不计分 / 不计数量（judgedCount）/ 不计连击。
     * id 形如 `headId` 或 `headId#idx`，按头节点查旗标（slide 子节点继承头语义）。 */
    var _hn = game.noteById ? game.noteById[id.split('#')[0]] : null;
    var _noteType = nt || (_hn && _hn.type) || 'tap';
    var noScore = !!(_hn && _hn.noScore);
    if (!noScore) game.judgedCount++;
    var sc = noScore ? 0 : calculateNoteScore(j, game.totalNotes);
    if (!noScore) {
      game.score += sc;
      if (j === 'Miss') { game.combo = 0; } else { game.combo++; if (game.combo > game.maxCombo) game.maxCombo = game.combo; }
      game.counts[j]++;
      if (j !== 'Miss' && game.combo > 0 && game.combo % 10 === 0) {
        comboBursts.push({ value: game.combo, start: now(), dur: 600 });
      }
    }
    if (typeof wx === 'number' && typeof wy === 'number' && _noteType) {
      spawnBurst(wx, wy, j, _noteType, angle);
    }
    /* 音符触发器（§3.4）：slide 子节点沿用头节点的 trigger。 */
    if (_hn) dispatchTriggerLite(_hn, j);
    addTimingMarker(j, dt);
    return sc;
  }

  /* === 音符触发器（§3.4，ES5；与 3D/2D 同语义）===
   * { ref } 形式需要 id → 事件表（顶层 + 各图层事件轴），在 resetGame 里建好。
   * 只执行运行时可即时生效的类型：文本 / 音符色 / 背景。
   * 变速与偏移已预先积分进滚动距离与落点，判定时刻无法改变 → 忽略。 */
  function dispatchTriggerLite(note, j) {
    if (!note.trigger) return;
    var evts = resolveTriggerEvents(note, j, function (id) { return game.eventById[id]; });
    for (var i = 0; i < evts.length; i++) {
      var e = evts[i];
      if (isTriggerEventUnsupported(e)) continue;
      if (e.eventType === 'text_display') {
        game.currentText = e.text || '';
        var dur = (typeof e.textDuration === 'number') ? e.textDuration : 2;
        game.currentTextTimeout = game.curTime + dur;
      } else if (e.eventType === 'note_color_change' && e.noteColor) {
        game.currentNoteColor = e.noteColor;
      } else if (e.eventType === 'bg_change') {
        if (typeof e.gradientStart === 'string') game.bgStart = e.gradientStart;
        if (typeof e.gradientEnd === 'string') game.bgEnd = e.gradientEnd;
      }
    }
  }

  /* === Combo 显示 + 线框爆发（与 App.tsx 的 combo 显示同口径） ===
   * 不再依赖系统字体：用近 Orbitron 的闭合字形轮廓自绘。主数字 fill 字形，
   * burst 对同一字形路径 stroke（描字体外轮廓），不会退化成线框放大。 */
  var comboBursts = [];
  /* 字形坐标：高 100；数字宽 86，COMBO 字母宽 60。
   * 每个字形是若干闭合轮廓（外轮廓顺时针，孔逆时针）。 */
  var COMBO_DIGIT_GLYPHS = [
    [ /* 0 */
    [[14,0],[72,0],[86,14],[86,86],[72,100],[14,100],[0,86],[0,14]],
      [[61,15],[20,15],[15,20],[15,73]],
      [[71,27],[25,85],[66,85],[71,80]]
  ],
  [ /* 1 */
    [[52,0],[67,0],[67,100],[52,100],[52,21],[42,31],[21,31]]
  ],
  [ /* 2 */
    [[0,0],[72,0],[86,14],[86,43],[72,57],[20,57],[15,62],[15,85],[86,85],[86,100],[0,100],[0,56],[14,42],[66,42],[71,37],[71,20],[66,15],[0,15]]
  ],
  [ /* 3 */
    [[0,0],[72,0],[86,14],[86,86],[72,100],[0,100],[0,85],[66,85],[71,80],[71,58],[22,58],[22,42],[71,42],[71,20],[66,15],[0,15]]
  ],
  [ /* 4 */
    [[0,0],[15,0],[15,49],[20,54],[56,54],[56,0],[71,0],[71,54],[86,54],[86,69],[71,69],[71,100],[56,100],[56,69],[14,69],[0,55]]
  ],
  [ /* 5 */
    [[0,0],[84,0],[84,15],[15,15],[15,42],[72,42],[86,56],[86,86],[72,100],[0,100],[0,85],[66,85],[71,80],[71,62],[66,57],[0,57]]
  ],
  [ /* 6 */
    [[14,0],[78,0],[78,15],[20,15],[15,20],[15,42],[72,42],[86,56],[86,86],[72,100],[14,100],[0,86],[0,14]],
    [[66,57],[15,57],[15,80],[20,85],[66,85],[71,80],[71,62]]
    ],
  [ /* 7 */
    [[0,0],[72,0],[86,14],[86,100],[71,100],[71,20],[66,15],[0,15]]
  ],
  [ /* 8 */
    [[14,0],[72,0],[86,14],[86,86],[72,100],[14,100],[0,86],[0,14]],
    [[66,15],[20,15],[15,20],[15,42],[71,42],[71,20]],
    [[71,58],[15,58],[15,80],[20,85],[66,85],[71,80]]
    ],
  [ /* 9 */
    [[14,0],[72,0],[86,14],[86,86],[72,100],[8,100],[8,85],[66,85],[71,80],[71,58],[14,58],[0,44],[0,14]],
    [[66,15],[20,15],[15,20],[15,38],[20,43],[71,43],[71,20]]
  ]
  ];
  var COMBO_LETTER_GLYPHS = {
    C: [[[0,12],[12,0],[48,0],[60,12],[60,30],[48,30],[48,14],[14,14],[14,86],[48,86],[48,70],[60,70],[60,88],[48,100],[12,100],[0,88]]],
    O: [
      [[12,0],[48,0],[60,12],[60,88],[48,100],[12,100],[0,88],[0,12]],
      [[12,12],[12,88],[48,88],[48,12]]
    ],
    M: [[[0,100],[0,0],[12,0],[30,46],[48,0],[60,0],[60,100],[48,100],[48,34],[30,72],[12,34],[12,100]]],
    B: [
      [[0,12],[12,0],[48,0],[60,12],[60,36],[52,48],[60,60],[60,88],[48,100],[12,100],[0,88]],
      [[12,12],[12,44],[48,44],[48,12]],
      [[12,56],[12,88],[48,88],[48,56]]
    ]
  };
  function drawComboGlyphs(g, text, glyphs, numberMode, glyphWidth, cx, cy, height, color, alpha, strokeOnly, strokeWidth) {
    var len = text.length;
    if (len <= 0) return;
    var scale = height / 100;
    var charW = glyphWidth * scale;
    var gap = 12 * scale;
    var totalW = len * charW + (len - 1) * gap;
    var left = cx - totalW * 0.5;
    var top = cy - height * 0.5;
    g.save();
    g.globalAlpha = alpha;
    if (strokeOnly) {
      g.strokeStyle = color;
      g.lineWidth = strokeWidth;
      g.lineJoin = 'round';
      g.lineCap = 'round';
    } else {
      g.fillStyle = color;
    }
    g.beginPath();
    for (var i = 0; i < len; i++) {
      var glyph = numberMode ? glyphs[text.charCodeAt(i) - 48] : glyphs[text.charAt(i)];
      if (!glyph) continue;
      var ox = left + i * (charW + gap);
      for (var gi = 0; gi < glyph.length; gi++) {
        var pts = glyph[gi];
        g.moveTo(ox + pts[0][0] * scale, top + pts[0][1] * scale);
        for (var p = 1; p < pts.length; p++) {
          g.lineTo(ox + pts[p][0] * scale, top + pts[p][1] * scale);
        }
        g.closePath();
      }
    }
    if (strokeOnly) g.stroke(); else g.fill();
    g.restore();
  }
  var _comboCache = null;
  var _comboCacheKey = '';
  var _comboCacheW = 0;
  var _comboCacheH = 0;
  function drawCombo() {
    if (game.combo <= 0) return;
    var cx = view.w * 0.5, cy = view.h * 0.5;
    var size = Math.min(view.w, view.h) * 0.22;
    var digitH = size * 0.82;
    var labelH = size * 0.085;
    var text = String(game.combo);
    var dpr = view.dpr || 1;
    var key = text + '|' + Math.round(size * 100) + '|' + Math.round(dpr * 100) + '|' + view.w + '|' + view.h;
    if (key !== _comboCacheKey || !_comboCache) {
      var dScale = digitH / 100;
      var numW = text.length * 86 * dScale + (text.length - 1) * 12 * dScale;
      var lScale = labelH / 100;
      var labelW = 5 * 60 * lScale + 4 * 12 * lScale;
      var logicalW = Math.max(numW, labelW);
      var logicalH = digitH + labelH * 1.75;
      var cw = Math.max(1, Math.ceil(logicalW * dpr));
      var ch = Math.max(1, Math.ceil(logicalH * dpr));
      var c = _comboCache || document.createElement('canvas');
      if (c.width !== cw) c.width = cw;
      if (c.height !== ch) c.height = ch;
      var g = c.getContext('2d');
      if (!g) {
        _comboCache = null; _comboCacheKey = '';
        /* 极端环境无二级 canvas：退回直接绘制。 */
        drawComboGlyphs(ctx, text, COMBO_DIGIT_GLYPHS, true, 86, cx, cy, digitH, '#ffffff', 0.07, false, 0);
        drawComboGlyphs(ctx, 'COMBO', COMBO_LETTER_GLYPHS, false, 60, cx, cy + digitH * 0.5 + labelH * 1.25, labelH, '#ffffff', 0.12, false, 0);
        return;
      }
      g.clearRect(0, 0, cw, ch);
      drawComboGlyphs(g, text, COMBO_DIGIT_GLYPHS, true, 86, cw * 0.5, digitH * dpr * 0.5, digitH * dpr, '#ffffff', 0.07, false, 0);
      drawComboGlyphs(g, 'COMBO', COMBO_LETTER_GLYPHS, false, 60, cw * 0.5, (digitH + labelH * 1.25) * dpr, labelH * dpr, '#ffffff', 0.12, false, 0);
      _comboCache = c;
      _comboCacheKey = key;
      _comboCacheW = logicalW;
      _comboCacheH = logicalH;
    }
    ctx.drawImage(_comboCache, cx - _comboCacheW * 0.5, cy - digitH * 0.5, _comboCacheW, _comboCacheH);
  }
  function drawComboBursts() {
    var t = now();
    /* 原地压缩（代替每帧 new kept 数组）。 */
    var cx = view.w * 0.5, cy = view.h * 0.5;
    var baseHeight = Math.min(view.w, view.h) * 0.18 * 0.82;
    var write = 0;
    for (var i = 0; i < comboBursts.length; i++) {
      var b = comboBursts[i];
      var prog = (t - b.start) / b.dur;
      if (prog >= 1) continue;
      /* 对齐完整版 WAAPI：ease-out，scale 1→1.8，外层 opacity 0.7→0；
       * 描边色本身为 accent alpha 0.6（完整版 pal.comboBurstStroke）。 */
      var eased = 1 - (1 - prog) * (1 - prog);
      var scale = 1 + 0.8 * eased;
      var alpha = 0.7 * (1 - eased);
      drawComboGlyphs(
        ctx, String(b.value), COMBO_DIGIT_GLYPHS, true, 86, cx, cy, baseHeight * scale,
        withAlpha(Theme.accent(), 0.6), alpha, true, 2
      );
      comboBursts[write++] = b;
    }
    comboBursts.length = write;
  }

  /* === Rainbow timing bar (canvas 版，与 GameCanvas2D 的判定条同源) ===
   * 全宽语义色带：横向语义渐变 × 纵向羽化（顶部实、向下迅速化成雾），
   * 顶边再叠一层**加法**白光（只提亮语义色，不盖成纯白）。
   * 命中时在对应 Δt 位置点亮一个光点：出生即最亮，随后按 (1-t)² 单调衰减，
   * 尺寸固定（与 3D 版 shader 的 fade 曲线一致）。 */
  var TIMING_BAR_H = TIMING_BAR_HEIGHT_PX;
  var TIMING_MARK_LIFE = 0.7;
  var timingMarkers = [];
  var timingBarCache = null;
  var timingBarCacheW = 0;
  var timingMarkSprites = {};
  function addTimingMarker(j, dt) {
    timingMarkers.push({ x: timingMarkerX(j, dt), color: JUDGE_COLORS[j] || '#ffffff', birth: now() });
    /* 上限保护：长曲子里不能无限增长。 */
    if (timingMarkers.length > 8) timingMarkers.shift();
  }
  /** 语义色带（横向渐变 × 纵向羽化 × 顶边加法高光），按宽度缓存。 */
  function getTimingBarCache(w) {
    if (timingBarCache && timingBarCacheW === w) return timingBarCache;
    var c = timingBarCache || document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = TIMING_BAR_H;
    var g = c.getContext('2d');
    if (!g) return null;
    g.clearRect(0, 0, c.width, c.height);
    var lg = g.createLinearGradient(0, 0, c.width, 0);
    for (var i = 0; i < TIMING_BAND_STOPS.length; i++) {
      lg.addColorStop(TIMING_BAND_STOPS[i][0], TIMING_BAND_STOPS[i][1]);
    }
    g.fillStyle = lg;
    g.fillRect(0, 0, c.width, c.height);
    /* 顶边高光：加法叠加（只提亮语义色，不覆盖成白）。 */
    g.globalCompositeOperation = 'lighter';
    var hg = g.createLinearGradient(0, 0, 0, TIMING_BAR_H * 0.22);
    hg.addColorStop(0, 'rgba(255,255,255,0.42)');
    hg.addColorStop(0.35, 'rgba(255,255,255,0.2)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg;
    g.fillRect(0, 0, c.width, TIMING_BAR_H * 0.22);
    g.globalCompositeOperation = 'source-over';
    /* 纵向羽化：顶部实、向下迅速化成雾。 */
    var vg = g.createLinearGradient(0, 0, 0, TIMING_BAR_H);
    vg.addColorStop(0, 'rgba(0,0,0,1)');
    vg.addColorStop(0.10, 'rgba(0,0,0,0.70)');
    vg.addColorStop(0.25, 'rgba(0,0,0,0.40)');
    vg.addColorStop(0.45, 'rgba(0,0,0,0.20)');
    vg.addColorStop(0.70, 'rgba(0,0,0,0.06)');
    vg.addColorStop(0.90, 'rgba(0,0,0,0.01)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = vg;
    g.fillRect(0, 0, c.width, c.height);
    /* 将顶部 1px 亮边直接烘焙进缓存纹理，避免每帧额外切 lighter 通道绘制。 */
    var rim = g.createLinearGradient(0, 0, c.width, 0);
    rim.addColorStop(0, 'rgba(255,255,255,0)');
    rim.addColorStop(0.24, 'rgba(255,255,255,0.24)');
    rim.addColorStop(0.5, 'rgba(255,255,255,0.32)');
    rim.addColorStop(0.76, 'rgba(255,255,255,0.24)');
    rim.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.5 / 0.78;
    g.fillStyle = rim;
    g.fillRect(0, 0, c.width, 1);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    timingBarCache = c;
    timingBarCacheW = c.width;
    return c;
  }
  /** 命中光点预渲染精灵：按判定色缓存，预压缩 sy=0.5，避免每帧 save/translate/scale。
   *  绘制时横向 ×1.5、纵向 ×34/32，保持优化前的有效半径。 */
  function getTimingMarkSprite(color) {
    var cached = timingMarkSprites[color];
    if (cached) return cached;
    var R = 32;
    var c = document.createElement('canvas');
    c.width = R * 2;
    c.height = 16;
    var g = c.getContext('2d');
    if (!g) return null;
    g.save();
    g.translate(R, 0);
    g.scale(1, 0.5);
    var rg = g.createRadialGradient(0, 0, 0, 0, 0, R);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.2, 'rgba(255,255,255,1)');
    rg.addColorStop(0.4, mixWhite(color, 0.55, 0.9));
    rg.addColorStop(0.56, mixWhite(color, 0.85, 0.67));
    rg.addColorStop(0.7, withAlpha(color, 0.3));
    rg.addColorStop(0.86, withAlpha(color, 0.05));
    rg.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = rg;
    g.fillRect(-R, 0, R * 2, R * 2);
    g.restore();
    timingMarkSprites[color] = c;
    return c;
  }

  function drawTimingBar() {
    var w = view.w;
    if (w <= 0) return;
    /* 语义色带按 backing-store 像素宽度缓存，再 1:1 拷回逻辑宽度；避免高
     * renderScale 下每帧把低分辨率纹理放大采样。 */
    var cache = getTimingBarCache(Math.max(1, Math.round(w * view.dpr)));
    if (cache) {
      ctx.globalAlpha = 0.78;
      ctx.drawImage(cache, 0, 0, w, TIMING_BAR_H);
      ctx.globalAlpha = 1;
    }

    if (timingMarkers.length > 0) {
      var t = now();
      ctx.globalCompositeOperation = 'lighter';
      for (var m = 0; m < timingMarkers.length; m++) {
        var mk = timingMarkers[m];
        var age = (t - mk.birth) / 1000 / TIMING_MARK_LIFE;
        if (age < 0 || age > 1) continue;
        /* 出生即最亮，之后 (1-t)² 单调衰减，尺寸不变。 */
        var fade = 1 - age;
        var alpha = Math.min(1, fade * fade * 1.05);
        var cx = mk.x * w;
        var sprite = getTimingMarkSprite(mk.color);
        if (!sprite) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, cx - 48, -12, 96, 34);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      /* 过期清理（原地压缩，避免每帧 new 数组）。 */
      var write = 0;
      for (var k = 0; k < timingMarkers.length; k++) {
        var kept = timingMarkers[k];
        if ((t - kept.birth) / 1000 / TIMING_MARK_LIFE > 1) continue;
        timingMarkers[write++] = kept;
      }
      timingMarkers.length = write;
    }
  }
