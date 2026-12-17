// Capability detection — runs as a classic script BEFORE the ES module loads.
// Kept ES5-only so it executes even on very old browsers / IE11.
// NOTE: referenced from index.html as /capability.js (a public asset, served
// as-is, NOT bundled as a module) so it can run synchronously before the
// module and still use document.write() for the fallback.
//
// 设计要点（与 vite.config.ts 的 build.target = Chromium99 / Safari15.4 配套）：
// 1) 不再用"泛泛的 ES6 检测"：真正卡住老浏览器的是构建产物里的更新语法
//    （对象展开 / optional catch / 可选链 ?. / 空值合并 ?? …）。这些一旦解析失败，
//    整个 module script 一行都跑不了，页面表现为"打不开"。这里用 canary 探测，
//    门限与 Chromium99 / Safari15.4 / es2020 产物一致。
// 2) WebGL2 不再阻断进入：Three r163+ 只支持 WebGL2，Mali-400 这类 GLES2
//    设备必须走 Lite/2D。这里只检测 WebGL2 并置位 __POLUXIS_NO_WEBGL__，
//    由 qualityStore 强制锁定 Lite；只有连 Canvas 2D 都没有时才显示兜底卡片。
// 3) 暴露 window.__POLUXIS_FALLBACK__ 供 index.html 的"启动看门狗"复用同一张
//    兜底卡片——用于兜住任何这里没检测到的未知缺口（无需预先知道具体版本）。
(function () {
  var MIN_NOTE = 'Chromium 99+ / Safari 15.4+ / iOS 15.4+';

  var CAUSE = {
    browser_too_old: '当前浏览器版本过旧，无法运行完整版',
    no_canvas: '当前浏览器不支持 Canvas 2D，无法渲染游戏画面',
    missing_api: '当前浏览器缺少必要接口',
    boot_failed: '完整版启动失败（可能是浏览器版本过旧或脚本被拦截）',
  };

  function causeOf(reason, extra) {
    if (reason === 'missing_api' && extra) {
      return CAUSE[reason] + '：' + extra;
    }
    return CAUSE[reason] || CAUSE.boot_failed;
  }

  /** 渲染兜底卡片（ES5 字符串拼接，IE11 也安全）。 */
  function render(reason, extra) {
    // 告诉 index.html 看门狗与 main.tsx：已有明确诊断，别再覆盖成 boot_failed，
    // 也不要在 capability 已 document.write 替换页面后继续挂载 React。
    window.__POLUXIS_FALLBACK_DONE__ = true;
    var cause = causeOf(reason, extra);
    var needLine = reason === 'browser_too_old'
      ? '<br>（需要 ' + MIN_NOTE + '）'
      : '';
    // Split </style> and </script> so this string can never be mis-parsed as
    // a real closing tag by any HTML processor.
    var html =
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">' +
      '<title>浏览器不兼容 - Project:Poluxis</title><style>' +
      '*{box-sizing:border-box;}' +
      'html,body{margin:0;padding:0;height:100%;width:100%;background:#0a0d12;color:#e8edf4;' +
      'font-family:"Segoe UI",Roboto,Arial,sans-serif;}' +
      '.wrap{position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%;padding:24px;}' +
      '.card{max-width:480px;width:100%;margin:0 auto;position:relative;top:50%;' +
      '-ms-transform:translateY(-50%);transform:translateY(-50%);' +
      'background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.16);' +
      '-webkit-backdrop-filter:blur(16px) saturate(140%);backdrop-filter:blur(16px) saturate(140%);' +
      'border-radius:20px;padding:40px 32px;text-align:center;' +
      'box-shadow:0 8px 32px rgba(0,0,0,0.45),inset 0 1px 0 rgba(255,255,255,0.18);}' +
      '.title{font-size:22px;font-weight:800;color:#fff;margin:0 0 12px 0;letter-spacing:.5px;}' +
      '.cause{font-size:14px;color:#9aa7b8;margin:0 0 28px 0;line-height:1.6;}' +
      '.btn{display:inline-block;text-decoration:none;padding:14px 32px;border-radius:14px;' +
      'background:#06b6d4;color:#fff;font-weight:800;font-size:15px;' +
      'letter-spacing:1px;box-shadow:0 0 25px rgba(6,182,212,0.5);}' +
      '.hint{margin-top:18px;font-size:12px;color:#6b7888;}' +
      '</sty' + 'le></head><body><div class="wrap"><div class="card">' +
      '<h1 class="title">当前浏览器无法运行完整版</h1>' +
      '<p class="cause">' + cause + '。' + needLine + '<br>请更换浏览器（推荐最新版 Chrome / Edge / Firefox），或尝试轻量版。</p>' +
      '<a class="btn" id="cap-lite-btn" href="lite/index.html">尝试 Lite 版</a>' +
      '<p class="hint">Lite 版基于 Canvas 2D，兼容 Chrome 30+ / IE 11+ 及无 WebGL 设备</p>' +
      '</div></div></body></html>';
    var customNav = window.__CAPABILITY_LITE_NAV__;
    try {
      document.open();
      document.write(html);
      document.close();
      if (typeof customNav === 'function') {
        var btn = document.getElementById('cap-lite-btn');
        if (btn) {
          btn.onclick = function (e) {
            if (customNav()) {
              if (e && e.preventDefault) e.preventDefault();
              return false;
            }
          };
        }
      }
    } catch (e) {
      /* 兜底失败时不再抛出，避免二次错误掩盖原始原因 */
    }
  }

  // 供 index.html 的启动看门狗复用。
  window.__POLUXIS_FALLBACK__ = render;

  // 1) 语法 canary：与 build.target=Chromium99 / Safari15.4 / es2020 对齐。
  //    对象展开（ES2018）+ optional catch（ES2019）+ 可选链/空值合并（ES2020）。
  //    用 new Function 在运行时解析，能捕获 SyntaxError——这正是老浏览器"打不开"
  //    的失败模式，且是唯一能在脚本真正执行前发现它的办法。
  try {
    /* jshint -W054 */
    new Function('var o={...{a:1}};try{throw 0}catch{}return o.a;')();
    new Function('var o={a:1};return o?.a ?? 0;')();
  } catch (e) {
    render('browser_too_old');
    return;
  }

  // 2) Canvas 2D：没有它既渲染不了 2D 也渲染不了 3D，只能去 Lite。
  try {
    var c = document.createElement('canvas');
    if (!c.getContext || !c.getContext('2d')) {
      render('no_canvas');
      return;
    }
  } catch (e) {
    render('no_canvas');
    return;
  }

  // 3) 真正用到的运行时 API（逐个给出门槛，避免"猜版本"）。
  var NEED = [
    ['ResizeObserver', 'ResizeObserver'], // 画布尺寸自适应；Chrome 64+
    ['AbortController', 'AbortController'], // 谱面加载中断；Chrome 66+
    ['fetch', 'fetch'],
    ['Promise', 'Promise'],
    ['requestAnimationFrame', 'requestAnimationFrame'],
  ];
  var missing = [];
  for (var i = 0; i < NEED.length; i++) {
    if (typeof window[NEED[i][0]] === 'undefined') missing.push(NEED[i][1]);
  }
  // Chromium 99 / Safari 15.4 项目的实际使用面：谱面清单 / zip 与音频读取都依赖这些 API。
  if (typeof Object.fromEntries !== 'function') missing.push('Object.fromEntries()');
  if (typeof Blob === 'undefined' || typeof Blob.prototype.arrayBuffer !== 'function') {
    missing.push('Blob.arrayBuffer()');
  }
  if (typeof File !== 'undefined' && typeof File.prototype.arrayBuffer !== 'function') {
    missing.push('File.arrayBuffer()');
  }
  // 音频：节奏游戏的核心能力（Chrome 35+，含 webkit 前缀）。
  var hasAudio = !!(window.AudioContext || window.webkitAudioContext);
  if (!hasAudio) missing.push('WebAudio');
  if (missing.length) {
    render('missing_api', missing.join('、'));
    return;
  }

  // 4) WebGL2：**不阻断**，但 WebGL1-only 设备必须走 Lite。
  //    Three.js r163+ 不再支持 WebGL1；把 WebGL1 当作可用会导致 3D 初始化抛错黑屏。
  var webgl2 = false;
  var webgl1 = false;
  try {
    var c2 = document.createElement('canvas');
    webgl2 = !!c2.getContext('webgl2');
  } catch (e) {
    webgl2 = false;
  }
  try {
    var c3 = document.createElement('canvas');
    webgl1 = !!(c3.getContext('webgl') || c3.getContext('experimental-webgl'));
  } catch (e) {
    webgl1 = false;
  }
  // 应用据此强制 qualityStore 锁定 Lite（无 WebGL2 时）。
  window.__POLUXIS_NO_WEBGL__ = !webgl2;
  window.__POLUXIS_CAPABILITY__ = {
    webgl2: webgl2,
    webgl1: webgl1,
    canvas2d: true,
    webAudio: true,
  };

  // 全部通过 —— 让模块正常加载。
})();
