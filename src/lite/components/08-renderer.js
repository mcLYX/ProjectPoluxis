/* === 5. Renderer — full perspective projection (mirrors Three.js camera) === */
  var canvas = document.getElementById('game-canvas');
  /* 拿不到 2d context 时不要在加载阶段抛错（否则整页白屏，菜单也一起废掉）。
   * 与完整版 GameCanvas2D 对齐：不透明画布跳过整屏 alpha 合成，desynchronized
   * 走低延迟提交；?nodesync=1 保留给不支持该选项的设备兜底。 */
  var _liteDesyncDisabled = false;
  try { _liteDesyncDisabled = /[?&]nodesync=1/.test(window.location.search || ''); } catch (eSearch) {}
  var ctx = null;
  if (canvas && canvas.getContext) {
    try {
      ctx = canvas.getContext('2d', {
        alpha: false,
        desynchronized: !_liteDesyncDisabled
      });
    } catch (eCtx) { ctx = null; }
    if (!ctx) ctx = canvas.getContext('2d');
  }
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
  }
  var view = { w: 0, h: 0, aspect: 1, cd: 4.96, dpr: 1, pxPerUnit: 0 };

  function fitCameraDistance(aspect) {
    return fitCameraDistance2D(aspect);
  }
  function resize() {
    var w = canvas.clientWidth || window.innerWidth;
    var h = canvas.clientHeight || window.innerHeight;
    /* 渲染倍率：CSS 尺寸不变，只缩放 canvas 背板。默认 1.0 保持旧行为；
     * 低倍率减少像素填充，高倍率超采样。0.25~2.0 与完整版一致。 */
    var rs = (typeof settings !== 'undefined' && settings) ? parseFloat(settings.renderScale) : 1;
    if (!isFinite(rs) || rs <= 0) rs = 1;
    view.dpr = Math.max(0.25, Math.min(2, rs));
    /* renderScale 相对 CSS 逻辑像素；真实采样比 = view.dpr / devicePixelRatio。
     * 只有 backing store 比物理像素更密时才让浏览器平滑缩小，其余保持最近邻。 */
    var screenDpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
    canvas.style.imageRendering = view.dpr > screenDpr ? 'auto' : 'pixelated';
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
      /* Assigning width/height resets the transform, so scale() is equivalent
       * to setTransform(dpr,0,0,dpr,0,0) here and works on Safari 2 as well. */
      ctx.scale(view.dpr, view.dpr);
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
    return projectInto2D(out, view, nx, ny, nz, spawnLimit);
  }

  /* 兼容包装：仅剩少量「需要返回对象」的非每帧调用点使用（热路径一律走 projectInto）。 */
  function project(nx, ny, nz, spawnLimit) {
    var o = { x: 0, y: 0, scale: 0, alpha: 0 };
    return projectInto(o, nx, ny, nz, spawnLimit) ? o : null;
  }

  /* Draw a tap note (square outline + 0.94 filled plane). Mirrors mkTap. */
  function drawTap(p, color, vScale, angle) {
    var a = angle ? (angle * Math.PI / 180) : 0;
    var scale = view.pxPerUnit * p.scale * vScale;
    var tex = liteSkinImage('tap');
    if (tex) { drawLiteSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, p.alpha, a); return; }
    drawTap2D(ctx, p, color, scale, TAP_SIZE, a, p.alpha);
  }
  /* Draw a touch note (filled disc + outline). Mirrors mkTouch (32 seg). */
  function drawTouch(p, color, vScale) {
    var tex = liteSkinImage('touch');
    var scale = view.pxPerUnit * p.scale * vScale;
    if (tex) { drawLiteSkinImage(tex, p.x, p.y, TOUCH_SIZE * scale, color, p.alpha, 0); return; }
    drawTouch2D(ctx, p, color, scale, TOUCH_SIZE, p.alpha);
  }
  /* Draw a slide node (45° diamond)：与完整版 slide 菱形节点同形。 */
  function drawSlideNode(p, color, vScale, isHead, angle) {
    var tex = liteSkinImage('slide');
    var scale = view.pxPerUnit * p.scale * vScale;
    if (tex) { drawLiteSkinImage(tex, p.x, p.y, TAP_SIZE * scale, color, p.alpha, 0); return; }
    drawSlideNode2D(ctx, p, color, scale, SLIDE_HALF, isHead, angle ? (angle * Math.PI / 180) : 0, p.alpha);
  }
  /* 内存皮肤贴图着色：与完整版 GameCanvas2D 的 tintCache 同构，但 Lite 必须
   * 保持 ES3 友好，因此缓存挂在图片对象上，不用 WeakMap。 */
  function liteTintedImage(src, color) {
    if (!src.__liteSkinTint) src.__liteSkinTint = { color: '', canvas: null };
    var cache = src.__liteSkinTint;
    if (cache.canvas && cache.color === color) return cache.canvas;
    var cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    var c = cv.getContext('2d');
    if (c) {
      c.imageSmoothingEnabled = false;
      c.drawImage(src, 0, 0, 128, 128);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = color;
      c.fillRect(0, 0, 128, 128);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(src, 0, 0, 128, 128);
    }
    cache.color = color; cache.canvas = cv;
    return cv;
  }
  function drawLiteSkinImage(src, cx, cy, sizePx, color, alpha, angle) {
    if (!src || sizePx < 2) return;
    ctx.save();
    ctx.translate(cx, cy);
    if (angle) ctx.rotate(angle);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(liteTintedImage(src, color), -sizePx / 2, -sizePx / 2, sizePx, sizePx);
    ctx.restore();
  }
  function liteSkinImage(slot) {
    return (typeof LiteSkin !== 'undefined' && LiteSkin) ? LiteSkin.image(slot) : null;
  }
  var _pipeBuf = { hw: [], lx: [], ly: [], rx: [], ry: [] };
  function drawPipeCurve(samples, color, brightness, vScale) {
    drawPipeCurve2D(ctx, samples, color, brightness, SLIDE_PIPE_HALF * view.pxPerUnit * vScale, _pipeBuf);
  }
  function drawPipeCap(p, color, alpha, scale, vScale) {
    drawPipeCap2D(ctx, p, color, alpha, SLIDE_HALF * view.pxPerUnit * scale * vScale);
  }
  /* Judge plane border (white rectangle at z=0). */
  function drawJudgePlane() {
    var ok = projectInto(_planePts[0], -PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[1],  PLANE_HALF_X, -PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[2],  PLANE_HALF_X,  PLANE_HALF_Y, 0, -1000);
    projectInto(_planePts[3], -PLANE_HALF_X,  PLANE_HALF_Y, 0, -1000);
    if (!ok) return;
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(_planePts[0].x, _planePts[0].y);
    for (var i = 1; i < 4; i++) ctx.lineTo(_planePts[i].x, _planePts[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  /* Tunnel: 4 perspective lines from far (z=-spawnLimit) converging to plane corners. */
  function drawTunnel(spawnLimit) {
    var farZ = spawnLimit;
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = Theme.accent(); /* 与完整版隧道线同色（accentColor） */
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 0; i < 4; i++) {
      var okN = projectInto(_p2a, _tunnelCorners[i][0], _tunnelCorners[i][1], 0, -1000);
      var okF = projectInto(_p2b, _tunnelCorners[i][0], _tunnelCorners[i][1], farZ, -100000);
      if (!okN || !okF) continue;
      ctx.moveTo(_p2b.x, _p2b.y);
      ctx.lineTo(_p2a.x, _p2a.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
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
