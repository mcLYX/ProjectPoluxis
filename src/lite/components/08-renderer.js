/* === 5. Renderer — full perspective projection (mirrors Three.js camera) === */
  var canvas = document.getElementById('game-canvas');
  /* 拿不到 2d context 时不要在加载阶段抛错（否则整页白屏，菜单也一起废掉） */
  var ctx = (canvas && canvas.getContext) ? canvas.getContext('2d') : null;
  if (ctx) ctx.imageSmoothingEnabled = false;
  var view = { w: 0, h: 0, aspect: 1, cd: 4.96, dpr: 1, pxPerUnit: 0 };

  function fitCameraDistance(aspect) {
    var dV = FIT_HALF / TAN_HALF_FOV;
    var dH = FIT_HALF / (TAN_HALF_FOV * Math.max(aspect, 0.2));
    return Math.max(dV, dH, 4.4);
  }
  function resize() {
    var w = canvas.clientWidth || window.innerWidth;
    var h = canvas.clientHeight || window.innerHeight;
    /* 渲染倍率：CSS 尺寸不变，只缩放 canvas 背板。默认 1.0 保持旧行为；
     * 低倍率减少像素填充，高倍率超采样。0.25~2.0 与完整版一致。 */
    var rs = (typeof settings !== 'undefined' && settings) ? parseFloat(settings.renderScale) : 1;
    if (!isFinite(rs) || rs <= 0) rs = 1;
    view.dpr = Math.max(0.25, Math.min(2, rs));
    view.w = w; view.h = h; view.aspect = w / h;
    view.cd = fitCameraDistance(view.aspect);
    view.pxPerUnit = h / (2 * TAN_HALF_FOV * view.cd); /* world→px at z=0 */
    /* IE11 canvas backing-store leak: assigning canvas.width/height allocates a
     * NEW bitmap and discards the old one, but IE11's GPU compositor does NOT
     * promptly reclaim the discarded bitmap. On IE11 tablets, resize/orientation
     * changes (and touch-scroll-induced layout jitter) fire repeatedly during
     * play, so the canvas bitmap gets re-allocated over and over → GPU/compositor
     * memory grows without bound → gameplay steadily slows down, worse with
     * multi-touch, and survives a normal page refresh (same GPU process). Only
     * fix is a new tab / browser restart. Guard the assignment so the bitmap is
     * only (re)allocated when the pixel size actually changes. */
    var newW = Math.round(w * view.dpr), newH = Math.round(h * view.dpr);
    if (canvas.width !== newW || canvas.height !== newH) {
      canvas.width = newW;
      canvas.height = newH;
      ctx.imageSmoothingEnabled = false;
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    }
  }
  /* 转屏/切后台回来时 resize 可能早于最终布局或干脆不发；事件后测一次，再延迟补测。 */
  var resizeTimer = 0;
  function scheduleResize() {
    resize();
    if (window.requestAnimationFrame) window.requestAnimationFrame(resize);
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 80);
  }
  window.addEventListener('resize', scheduleResize);
  window.addEventListener('orientationchange', scheduleResize);
  window.addEventListener('pageshow', scheduleResize);
  window.addEventListener('focus', scheduleResize);
  document.addEventListener('visibilitychange', scheduleResize);

  /* 复用 P2 缓冲（projectInto 的写入口，消除每帧数百个临时投影对象）。
   * 与完整版 GameCanvas2D 的 _p2a/_p2b 同构；本渲染器内部即用即弃，顺序消费 —— 复用安全。 */
  function _mkP2() { return { x: 0, y: 0, scale: 0, alpha: 0 }; }
  var _p2a = _mkP2();
  var _p2b = _mkP2();
  var _planePts = [_mkP2(), _mkP2(), _mkP2(), _mkP2()];
  /* 隧道四角世界坐标（常量，避免每帧重建嵌套数组）。 */
  var _tunnelCorners = [
    [-PLANE_HALF_X, -PLANE_HALF_Y], [ PLANE_HALF_X, -PLANE_HALF_Y],
    [ PLANE_HALF_X,  PLANE_HALF_Y], [-PLANE_HALF_X,  PLANE_HALF_Y]
  ];

  /* Project world (nx,ny,nz) → 写入 out；被剔除（近/远裁剪）时返回 false。
   * Mirrors the full version's PerspectiveCamera math exactly. */
  function projectInto(out, nx, ny, nz, spawnLimit) {
    if (nz < spawnLimit) return false;
    var depth = view.cd - nz;
    if (depth <= 0.1) return false; /* at/behind camera */
    var ndcX = nx / (TAN_HALF_FOV * view.aspect * depth);
    var ndcY = (ny - CAMERA_AXIS_Y) / (TAN_HALF_FOV * depth);
    out.x = view.w * 0.5 * (1 + ndcX);
    out.y = view.h * 0.5 * (1 - ndcY);
    out.scale = view.cd / depth;
    out.alpha = Math.max(0, Math.min(1, (nz - spawnLimit) / FADE_ZONE));
    return true;
  }

  /* 兼容包装：仅剩少量「需要返回对象」的非每帧调用点使用（热路径一律走 projectInto）。 */
  function project(nx, ny, nz, spawnLimit) {
    var o = { x: 0, y: 0, scale: 0, alpha: 0 };
    return projectInto(o, nx, ny, nz, spawnLimit) ? o : null;
  }

  /* Draw a tap note (square outline + 0.94 filled plane). Mirrors mkTap. */
  function drawTap(p, color, vScale, angle) {
    var size = TAP_SIZE * view.pxPerUnit * p.scale * vScale;
    if (size < 2) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    /* Rotate the square by its angle. +angle = clockwise (screen y is down),
     * consistent with the 2D editor and the 3D view. */
    if (angle) ctx.rotate(angle * Math.PI / 180);
    ctx.globalAlpha = p.alpha * 0.18;
    ctx.fillStyle = color;
    ctx.fillRect(-size * 0.47, -size * 0.47, size * 0.94, size * 0.94);
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(-size / 2, -size / 2, size, size);
    ctx.restore();
  }
  /* Draw a touch note (filled disc + outline). Mirrors mkTouch (32 seg).
   * Touch notes ignore rotation (a rotated circle looks identical), so `angle`
   * is intentionally not applied here. */
  function drawTouch(p, color, vScale, angle) {
    var r = (TOUCH_SIZE / 2) * view.pxPerUnit * p.scale * vScale;
    if (r < 1) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.globalAlpha = p.alpha * 0.22;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  /* Draw a slide node (45° diamond)：与完整版 slide 菱形节点同形。 */
  function drawSlideNode(p, color, vScale, isHead, angle) {
    var half = SLIDE_HALF * view.pxPerUnit * p.scale * vScale;
    if (half < 1) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (angle) ctx.rotate(angle * Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(half, 0);
    ctx.lineTo(0, half);
    ctx.lineTo(-half, 0);
    ctx.closePath();
    ctx.globalAlpha = p.alpha * 0.2;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = color;
    /* Head 2px / child 1px: the 2D pipe is a single flat ribbon, so child
     * nodes need a thin outline to read as connected (3D is a solid mesh and
     * needs none). */
    ctx.lineWidth = isHead ? 2 : 1;
    ctx.stroke();
    ctx.restore();
  }
  /* Draw a slide pipe as a tapered RIBBON following an arbitrary polyline
   * (a sampled *eased* curve), instead of a single straight segment.
   * `samples` = ordered projected points {x,y,scale,alpha} from the consumed
   * edge (playhead) to node B. Each point's half-width is perspective-scaled;
   * the ribbon is built from left/right offset edges (perpendicular to the
   * local tangent) and filled/stroked with a per-vertex alpha gradient so it
   * fades at the far end — mirroring the straight-pipe version's look under a
   * 2D canvas. This is the 2D equivalent of the full version's curved tube
   * centreline (GameCanvas.buildSlideTubeGeometry: x/y follow ease(τ) while z
   * advances linearly with τ). */
  /* 管道边界复用缓冲：Lite 原实现每段每帧 new hw/left/right 和点对象，
   * 密集 slide 谱面会把 GC/分配压力放大。 */
  var _pipeHw = [];
  var _pipeLX = [];
  var _pipeLY = [];
  var _pipeRX = [];
  var _pipeRY = [];

  function drawPipeCurve(samples, color, brightness, vScale) {
    if (!samples || samples.length < 2) return;
    brightness = brightness || 1.0;
    var cr = parseInt(color.substr(1, 2), 16);
    var cg = parseInt(color.substr(3, 2), 16);
    var cb = parseInt(color.substr(5, 2), 16);
    var n = samples.length;
    _pipeHw.length = n;
    _pipeLX.length = n;
    _pipeLY.length = n;
    _pipeRX.length = n;
    _pipeRY.length = n;
    var baseHW = SLIDE_PIPE_HALF * view.pxPerUnit * vScale;
    for (var i = 0; i < n; i++) {
      _pipeHw[i] = Math.max(1.5, baseHW * samples[i].scale);
    }
    for (var i = 0; i < n; i++) {
      var pa = samples[Math.max(0, i - 1)], pb = samples[Math.min(n - 1, i + 1)];
      var tx = pb.x - pa.x, ty = pb.y - pa.y;
      var tl = Math.sqrt(tx * tx + ty * ty) || 1;
      var nx = -ty / tl, ny = tx / tl;
      var hw = _pipeHw[i];
      _pipeLX[i] = samples[i].x + nx * hw;
      _pipeLY[i] = samples[i].y + ny * hw;
      _pipeRX[i] = samples[i].x - nx * hw;
      _pipeRY[i] = samples[i].y - ny * hw;
    }
    ctx.save();
    /* When the ribbon collapses to a near-zero-length (pipe nearly consumed),
     * samples[0]≈samples[n-1] and createLinearGradient() becomes a DEGENERATE
     * (zero-length) gradient — some browsers then render it as fully transparent
     * or fully opaque and flip between frames → the whole pipe "twinkles". Guard
     * by falling back to a solid fill/stroke in that case. */
    var gDegenerate = (Math.abs(samples[n - 1].x - samples[0].x) < 0.5 &&
                      Math.abs(samples[n - 1].y - samples[0].y) < 0.5);
    var stopCount = Math.min(4, n - 1);
    /* 一个渐变同时用于填充和描边：描边 0.6α，填充 globalAlpha=0.75 → 0.45α。
     * 每段少一个 gradient / 一组 color stop；几何与渐变位置不变。 */
    var pipeStyle;
    if (gDegenerate) {
      var midA = Math.min(1, samples[Math.floor(n / 2)].alpha * 0.6 * brightness);
      pipeStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + midA + ')';
    } else {
      var grad = ctx.createLinearGradient(samples[0].x, samples[0].y, samples[n - 1].x, samples[n - 1].y);
      for (var s = 0; s <= stopCount; s++) {
        var k = Math.round((s / stopCount) * (n - 1));
        var sa = Math.min(1, samples[k].alpha * 0.6 * brightness);
        grad.addColorStop(s / stopCount, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + sa + ')');
      }
      pipeStyle = grad;
    }
    ctx.fillStyle = pipeStyle;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(_pipeLX[0], _pipeLY[0]);
    for (var i = 1; i < n; i++) ctx.lineTo(_pipeLX[i], _pipeLY[i]);
    for (var i = n - 1; i >= 0; i--) ctx.lineTo(_pipeRX[i], _pipeRY[i]);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    /* 左右两条边合并成一次 stroke。 */
    ctx.strokeStyle = pipeStyle;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(_pipeLX[i], _pipeLY[i]);
      else ctx.lineTo(_pipeLX[i], _pipeLY[i]);
    }
    for (var i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(_pipeRX[i], _pipeRY[i]);
      else ctx.lineTo(_pipeRX[i], _pipeRY[i]);
    }
    ctx.stroke();
    ctx.restore();
  }
  /* Draw a pipe cap — a filled (no wireframe) semi-transparent diamond at a
   * projected point. Used at judge-plane cross-sections to make the cut pipe
   * look like it has a solid 3D end, not a flat edge. */
  function drawPipeCap(p, color, alpha, scale, vScale) {
    if (!p) return;
    var half = Math.max(1.5, SLIDE_HALF * view.pxPerUnit * scale * vScale);
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha * 0.35);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - half);
    ctx.lineTo(p.x + half, p.y);
    ctx.lineTo(p.x, p.y + half);
    ctx.lineTo(p.x - half, p.y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  /* Judge plane border (white rectangle at z=0). */
  function drawJudgePlane() {
    var ok = projectInto(_planePts[0], -PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[1],  PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[2],  PLANE_HALF_X,  PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[3], -PLANE_HALF_X,  PLANE_HALF_Y, 0, -1000);
    if (!ok) return;
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(_planePts[0].x, _planePts[0].y);
    for (var i = 1; i < 4; i++) ctx.lineTo(_planePts[i].x, _planePts[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  /* Tunnel: 4 perspective lines from far (z=-spawnLimit) converging to plane corners. */
  function drawTunnel(spawnLimit) {
    var farZ = spawnLimit;
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = Theme.accent(); /* 与完整版隧道线同色（accentColor） */
    ctx.lineWidth = 1;
    for (var i = 0; i < 4; i++) {
      var okN = projectInto(_p2a, _tunnelCorners[i][0], _tunnelCorners[i][1], 0, -1000);
      var okF = projectInto(_p2b, _tunnelCorners[i][0], _tunnelCorners[i][1], farZ, -100000);
      if (!okN || !okF) continue;
      ctx.beginPath();
      ctx.moveTo(_p2b.x, _p2b.y);
      ctx.lineTo(_p2a.x, _p2a.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  /* 背景渐变：使用 game.bgStart / game.bgEnd 这一「当前背景」可变状态，
   * 使 bg_change 事件能在游戏过程中实时切换渐变（与完整版行为一致）。
   * 背景媒体层（§3.6）：Lite 按「只做图片」的决策实现，经 drawImage 叠在渐变上。 */
  var bgImgCacheLite = {};
  /* 背景渐变对象缓存：颜色/高度不变时复用，避免每帧 createLinearGradient。 */
  var _bgGradLite = null;
  var _bgGradKeyLite = '';
  function setBgImageLite(src) {
    if (!src) { game.bgImage = null; game.bgImgEl = null; return; }
    game.bgImage = src;
    var img = bgImgCacheLite[src];
    if (!img) { img = new Image(); img.src = src; bgImgCacheLite[src] = img; }
    game.bgImgEl = img;
  }
  function drawBackground(chart) {
    var bgKey = view.h + '|' + game.bgStart + '|' + game.bgEnd;
    if (!_bgGradLite || _bgGradKeyLite !== bgKey) {
      var g = ctx.createLinearGradient(0, 0, 0, view.h);
      g.addColorStop(0, game.bgStart);
      g.addColorStop(1, game.bgEnd);
      _bgGradLite = g;
      _bgGradKeyLite = bgKey;
    }
    ctx.fillStyle = _bgGradLite;
    ctx.fillRect(0, 0, view.w, view.h);
    var img = game.bgImgEl;
    if (img && img.complete && img.naturalWidth > 0) {
      var vw = img.naturalWidth, vh = img.naturalHeight;
      var dx = 0, dy = 0, dw = view.w, dh = view.h;
      if (game.bgFit !== 'stretch') {
        var s = game.bgFit === 'contain'
          ? Math.min(view.w / vw, view.h / vh)
          : Math.max(view.w / vw, view.h / vh);
        dw = vw * s; dh = vh * s;
        dx = (view.w - dw) / 2; dy = (view.h - dh) / 2;
      }
      ctx.save();
      ctx.globalAlpha = game.bgOpacity;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    }
  }
