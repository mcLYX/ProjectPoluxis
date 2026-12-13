/* === 6. Game loop === */
  var STATE = { MENU: 0, PLAYING: 1, PAUSED: 2, RESULT: 3 };
  var game = {
    state: STATE.MENU,
    chart: null, notes: [], totalNotes: 0, lastNoteTime: 0,
    events: [], speedPoints: [], nextEventIdx: 0,
    /* 图层（Layer）：树 + 每帧偏移 + 各图层滚动距离时间轴 / 当前距离。 */
    layerTree: null, layerOffs: [], layerDist: [], layerCurDist: [], minLayerSpeed: 1,
    /* 负速逐层距离索引 + 每帧候选缓冲（resetGame 建；渲染时原地复用）。 */
    notesByLayerDist: null, negStamp: null, negCand: [], negFrame: 0,
    currentSpeedMul: 1.0, currentNoteColor: null, currentText: null, currentTextTimeout: 0,
    /* 背景媒体层（§3.6，仅图片）。 */
    bgImage: null, bgImgEl: null, bgFit: 'cover', bgOpacity: 1,
    /* 触发器 { ref } 的 id→事件表（resetGame 建）。 */
    eventById: {},
    /* 背景渐变当前状态：随 bg_change 事件变化（见 processEvents），开局用谱面 bgScheme 初始化。 */
    bgStart: null, bgEnd: null,
    speed: 36, speedMul: 1.0, renderDist: 70, sizeScale: 1.0, autoPlay: false,
    curTime: 0, judged: {}, judgedCount: 0,
    score: 0, combo: 0, maxCombo: 0, counts: { 'S-Perfect': 0, 'Perfect': 0, 'Good': 0, 'Miss': 0 },
    bursts: [], songEnded: false, waitingForAudio: false,
    /* Pointer tracking (mirrors GameCanvas pointersRef). pid → {x,y,down,active}.
     * Used by per-frame processSlide/processTouchNote to detect hover-style hits. */
    pointers: {},
    /* Slide chain state (mirrors GameCanvas slideStateRef): noteId → SlideRt.
     * Each SlideRt tracks boundPointerIds (multiple) + per-node flags so nodes are judged
     * only when they reach the plane (dt>=0), not early on pointer proximity. */
    slideStates: {},
    /* Touch note state (mirrors GameCanvas touchTrackRef): noteId →
     * {lastInsideTime, arrivalChecked}. Touch notes are hover-triggered. */
    touchStates: {},
    judgeCursor: 0,
    lastJudgeTime: 0
  };
  var litePointerTimeline = createPointerTimeline();
  /* Settings — persisted to localStorage when changed. Mirrors the full version's
   * SettingsModal defaults so both versions feel the same. */
  var settings = {
    speedMul: 1.0,
    audioOffsetMs: 0,
    projectionLeadMs: 500,
    renderDist: 70,
    sizeScale: 1.0,
    musicVolume: 0.8,
    effectVolume: 0.5,
    /* 默认开启：多数设备关闭后音画同步更好，但部分设备音频时钟不稳会出问题，
     * 故以兼容模式为默认，异常时反而更稳。仅改默认值，文案与完整版不同步。 */
    compatMode: true,
    /* 禁用附加内容：勾选后不再加载歌曲目录的背景图（bg.jpg），画面退回渐变背景。
     * Lite 的"附加内容"只有背景图这一种（无视频、无故事板）。低配设备或只想读谱时
     * 用它省内存 —— 与完整版设置同名，便于两版互相迁移认知。 */
    disableExtraContent: false,
    /* Render frame-rate cap (0 = unlimited). Mirrors the full version's
     * qualityStore.maxFps default: on 90/120/144Hz screens this drops the drawn
     * frame count (and with it power draw) with almost no visual difference. */
    maxFps: 60,
    /* Canvas backing-store multiplier, mirroring the full app's 0.25~2.0. */
    renderScale: 1.0
  };
  try {
    var saved = window.localStorage && localStorage.getItem('poluxis-lite-settings');
    if (saved) {
      var parsed = JSON.parse(saved);
      if (parsed) for (var sk in parsed) if (Object.prototype.hasOwnProperty.call(settings, sk))
        settings[sk] = parsed[sk];
    }
  } catch (e) { /* private mode / old browser — keep defaults */ }
  audio.setCompatMode(settings.compatMode);
  function saveSettings() {
    try { window.localStorage && localStorage.setItem('poluxis-lite-settings', JSON.stringify(settings)); } catch (e) {}
  }

  function resetGame(chart) {
    game.chart = chart;
    game.notes = resolveChart(chart);
    game.events = resolveEvents(chart);
    /* 传入 easing：speed_change 的 duration>0 时间过渡需要它来离散斜坡。 */
    game.speedPoints = extractSpeedPoints(game.events, easeLite);
    /* ---- 谱面预处理（一次性，镜像完整版 utils/chartRuntime）----
     *  - 预计算每个音符 / slide 子节点的滚动距离（timeSec 一局内恒定）；
     *  - 预计算 hasNegativeSpeed / minSpeed，省掉每帧对变速点的两遍全扫；
     *  - 负流速时按图层建立 scrollDist 索引 + maxSlideScrollSpan，供「距离窗口」
     *    二分（时间窗口在负流速下不再连续；各图层距离空间不同源，不能共用一份）。 */
    var _sp = game.speedPoints;
    /* 变速点前缀表：使「任意时刻的滚动距离」可 O(log N)（原为每帧 / 每图层线性扫描）。
     * 与完整版 utils/chartRuntime 共用同一份实现（共享 beatTime.ts，Lite 侧内联）。 */
    game.speedPrefix = buildSpeedPrefix(_sp);
    var _hasNeg = false;
    var _minSpeed = 1;
    for (var _si = 0; _si < _sp.length; _si++) {
      /* 零流速时过去窗仍按 curTime 前进，会把冻结在可见区的音符裁掉。 */
      if (_sp[_si].speed <= 0) _hasNeg = true;
      if (_sp[_si].speed < _minSpeed) _minSpeed = _sp[_si].speed;
    }
    game.hasNegativeSpeed = _hasNeg;
    game.minSpeed = _minSpeed;
    /* 图层（Layer）运行时：树随谱面重建。
     * 流速是 Π 相乘，各层自身的 speed_change 会让倍率**时变**，因此每个图层要有
     * 自己的滚动距离时间轴 S_layer(t) = ∫(speed_global × Π 各层自身 speed × Π speedMul)；
     * 只有链上各层都没有自身变速事件时，才退化为「全局距离 × 常数倍率」。 */
    game.layerTree = buildLayerTreeLite(chart);
    game.layerOffs = [];
    game.layerDist = [];
    var _minLayerSpeed = 1;
    for (var _lt = 0; _lt < game.layerTree.nodes.length; _lt++) {
      game.layerOffs.push({ x: 0, y: 0, angle: 0 });
      var _lmul = layerSpeedMul(game.layerTree, _lt);
      var _lpts = layerHasOwnSpeed(game.layerTree, _lt)
        ? layerSpeedTimeline(game.layerTree, _lt, _sp)
        : null;
      game.layerDist.push({
        mul: _lmul, globalBase: _lt === 0, points: _lpts,
        /* 图层自身时间轴的前缀表（无自身变速事件时 points/prefix 均为 null）。 */
        prefix: _lpts ? buildSpeedPrefix(_lpts) : null
      });
      /* 图层自身的非正流速（负/零）同样让时间窗失效，必须降级。 */
      if (_lmul <= 0) _hasNeg = true;
      if (_lpts) {
        for (var _lpi = 0; _lpi < _lpts.length; _lpi++) {
          if (_lpts[_lpi].speed <= 0) { _hasNeg = true; break; }
        }
      }
      var _lrel = layerMinRelSpeed(game.layerTree, _lt);
      if (_lrel > 0 && _lrel < _minLayerSpeed) _minLayerSpeed = _lrel;
    }
    game.hasNegativeSpeed = _hasNeg;
    game.minLayerSpeed = _minLayerSpeed;
    var _maxSlideScrollSpan = 0;
    for (var _ni = 0; _ni < game.notes.length; _ni++) {
      var _n = game.notes[_ni];
      var _li = noteLayerIdx(game.layerTree, _n);
      _n.layerIdx = _li;
      _n.globalDist = prefixDistanceAt(game.speedPrefix, _n.timeSec);
      var _nd = layerDistAt(_li, _n.timeSec);
      _n.scrollDist = _nd;
      if (_n.resolvedNodes) {
        for (var _ci = 0; _ci < _n.resolvedNodes.length; _ci++) {
          var _cn = _n.resolvedNodes[_ci];
          _cn.globalDist = prefixDistanceAt(game.speedPrefix, _cn.timeSec);
          _cn.scrollDist = layerDistAt(_li, _cn.timeSec);
          var _ds = _cn.scrollDist - _nd;
          if (_ds < 0) _ds = -_ds;
          if (_ds > _maxSlideScrollSpan) _maxSlideScrollSpan = _ds;
        }
      }
    }
    game.maxSlideScrollSpan = _maxSlideScrollSpan;
    /* 负速专用：按图层各自按 scrollDist 排序。图层数通常 1~4，只在进谱时做一次；
     * 正速谱面不需要，避免无谓的全谱排序开销。 */
    game.notesByLayerDist = null;
    if (game.hasNegativeSpeed) {
      var _layerOrders = [];
      for (var _lo = 0; _lo < game.layerDist.length; _lo++) _layerOrders.push([]);
      for (var _li2 = 0; _li2 < game.notes.length; _li2++) {
        _layerOrders[game.notes[_li2].layerIdx].push(_li2);
      }
      for (var _lo2 = 0; _lo2 < _layerOrders.length; _lo2++) {
        (function (order) {
          order.sort(function (a, b) {
            return game.notes[a].scrollDist - game.notes[b].scrollDist;
          });
        })(_layerOrders[_lo2]);
      }
      game.notesByLayerDist = _layerOrders;
    }
    game.negStamp = null;
    game.negCand = [];
    game.negFrame = 0;
    game.nextEventIdx = 0;
    game.currentSpeedMul = 1.0;
    game.currentNoteColor = null;
    game.currentText = null;
    game.currentTextTimeout = 0;
    /* 初始化背景渐变：用谱面 bgScheme 作为基础配色（bg_change 事件会覆盖）。 */
    var _bg = (chart.metadata && chart.metadata.bgScheme) || {};
    game.bgStart = typeof _bg.gradientStart === 'string' ? _bg.gradientStart : '#050816';
    game.bgEnd = typeof _bg.gradientEnd === 'string' ? _bg.gradientEnd : '#02040c';
    /* 背景媒体层：图片来自歌曲目录约定文件 bg.jpg（由 10-ui 的 startGameWithChart
     * 依据 songItem.bgImage 注入，Lite 仅支持图片）；谱面不再携带媒体背景。 */
    game.bgFit = 'cover';
    game.bgOpacity = 1;
    setBgImageLite(null);
    game.totalNotes = countPlayableNotes(chart);
    /* id→音符表供 commitJudge 查 noScore（图层树 / 图层距离已在上面建好）。 */
    game.noteById = {};
    for (var _nn = 0; _nn < game.notes.length; _nn++) game.noteById[game.notes[_nn].id] = game.notes[_nn];
    /* 触发器 { ref } 查找表：顶层 events + 各图层事件轴。 */
    game.eventById = {};
    var _regEvt = function (ev) { if (ev && ev.id) game.eventById[ev.id] = ev; };
    for (var _re = 0; _re < game.events.length; _re++) _regEvt(game.events[_re]);
    var _lyrs = chart.layers;
    if (_lyrs) {
      for (var _rl = 0; _rl < _lyrs.length; _rl++) {
        var _lev = _lyrs[_rl].events || [];
        for (var _rl2 = 0; _rl2 < _lev.length; _rl2++) _regEvt(_lev[_rl2]);
      }
    }
    slideViewCache = {};
    game.lastNoteTime = 0;
    /* maxSlideSpan = max over slides of (lastChildTime - headTime).
     * Ported from full version commit 9f04e42: without this, a slide whose
     * head has left the sliding window's pastBuffer drops out of iteration
     * while its later child nodes are still upcoming → children never judged. */
    var maxSlideSpan = 0;
    for (var i = 0; i < game.notes.length; i++) {
      var n = game.notes[i];
      if (n.timeSec > game.lastNoteTime) game.lastNoteTime = n.timeSec;
      if (n.resolvedNodes && n.resolvedNodes.length > 0) {
        var lastChildT = n.resolvedNodes[n.resolvedNodes.length - 1].timeSec;
        for (var k = 0; k < n.resolvedNodes.length; k++)
          if (n.resolvedNodes[k].timeSec > game.lastNoteTime) game.lastNoteTime = n.resolvedNodes[k].timeSec;
        var span = lastChildT - n.timeSec;
        if (span > maxSlideSpan) maxSlideSpan = span;
      }
    }
    game.maxSlideSpan = maxSlideSpan;
    game.judged = {}; game.judgedCount = 0;
    game.score = 0; game.combo = 0; game.maxCombo = 0;
    game.counts = { 'S-Perfect': 0, 'Perfect': 0, 'Good': 0, 'Miss': 0 };
    game.bursts = []; game.songEnded = false; game.waitingForAudio = false; game.curTime = 0;
    game.pointers = {}; game.slideStates = {}; game.touchStates = {};
    game.judgeCursor = 0; game.lastJudgeTime = 0;
    clearPointerTimeline(litePointerTimeline);
    /* Clear per-game visual feedback so markers/bursts don't bleed across songs. */
    timingMarkers = []; comboBursts = [];
    /* Apply persisted settings to per-game runtime fields */
    game.speedMul = settings.speedMul;
    game.renderDist = settings.renderDist;
    game.sizeScale = settings.sizeScale;
  }

