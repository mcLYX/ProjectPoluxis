  /* --- Settings modal --- */
  /* 滑条读数点击后可变成输入框；保存临时编辑器以便关窗/重开时复位。 */
  var valueEditors = [];
  function endValueEditors() {
    for (var i = valueEditors.length - 1; i >= 0; i--) {
      try { valueEditors[i](); } catch (e) { /* ignore */ }
    }
    valueEditors.length = 0;
  }
  function activateSettingsTab(name) {
    var btns = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-tab') : [];
    var panes = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-pane') : [];
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute('data-tab') === name) addClass(btns[i], 'active');
      else removeClass(btns[i], 'active');
    }
    for (var j = 0; j < panes.length; j++) {
      if (panes[j].getAttribute('data-pane') === name) addClass(panes[j], 'active');
      else removeClass(panes[j], 'active');
    }
    if (name === 'about') renderLiteAbout();
  }
  function syncOffsetInputs() {
    var pairs = [['set-offset', 'val-offset'], ['set-offset-audio', 'val-offset-audio']];
    for (var i = 0; i < pairs.length; i++) {
      var el = document.getElementById(pairs[i][0]);
      var valEl = document.getElementById(pairs[i][1]);
      if (el) el.value = String(settings.audioOffsetMs);
      if (valEl) valEl.textContent = settings.audioOffsetMs + 'ms';
    }
  }
  function openSettings() {
    endValueEditors();
    /* Sync slider values from settings */
    var map = [
      ['set-speed', settings.speedMul, 'val-speed', function (v) { return v.toFixed(1) + 'x'; }],
      ['set-size', settings.sizeScale, 'val-size', function (v) { return v.toFixed(2) + 'x'; }],
      ['set-render', settings.renderDist, 'val-render', function (v) { return String(v); }],
      ['set-maxfps', settings.maxFps, 'val-maxfps', function (v) { return v > 0 ? v + ' fps' : '∞'; }],
      ['set-renderscale', settings.renderScale, 'val-renderscale', function (v) { return Math.round(v * 100) + '%'; }],
      ['set-offset', settings.audioOffsetMs, 'val-offset', function (v) { return v + 'ms'; }],
      ['set-offset-audio', settings.audioOffsetMs, 'val-offset-audio', function (v) { return v + 'ms'; }],
      ['set-proj', settings.projectionLeadMs, 'val-proj', function (v) { return v + 'ms'; }],
      ['set-music', settings.musicVolume, 'val-music', function (v) { return Math.round(v * 100) + '%'; }],
      ['set-sfx', settings.effectVolume, 'val-sfx', function (v) { return Math.round(v * 100) + '%'; }]
    ];
    for (var i = 0; i < map.length; i++) {
      var input = document.getElementById(map[i][0]);
      var val = document.getElementById(map[i][2]);
      if (input) input.value = map[i][1];
      if (val) val.textContent = map[i][3](map[i][1]);
    }
    try { document.getElementById('set-compat').checked = !!settings.compatMode; } catch (e) {}
    try { document.getElementById('set-noextra').checked = !!settings.disableExtraContent; } catch (e) {}
    renderLiteAbout();
    activateSettingsTab('game');
    addClass(settingsModal, 'active');
  }
  function closeSettings() {
    endValueEditors();
    removeClass(settingsModal, 'active');
  }
  (function () {
    var tabs = settingsModal.querySelectorAll ? settingsModal.querySelectorAll('.settings-tab') : [];
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () {
        activateSettingsTab(this.getAttribute('data-tab'));
      };
    }
  })();
  /* Range slider live binding */
  (function () {
    /* Some old engines (Android 2.3, Chrome 1~3) accept type=range but don't
     * draw a usable slider, so the `legacy` class forces a number/text input.
     * Safari is not forced: probe.type already tells us when range is truly
     * unsupported, and HTML will fall back to text in that case. */
    (function () {
      var probe = document.createElement('input');
      probe.type = 'range';
      var forced = hasClass(document.documentElement, 'legacy');
      if (probe.type === 'range' && !forced) return;
      var numProbe = document.createElement('input');
      numProbe.type = 'number';
      var fallbackType = numProbe.type === 'number' ? 'number' : 'text';
      var box = document.getElementById('settings-modal');
      var inputs = box ? box.getElementsByTagName('input') : [];
      for (var i = 0; i < inputs.length; i++) {
        if (inputs[i].getAttribute('type') !== 'range') continue;
        addClass(inputs[i], 'range-fallback');
        inputs[i].setAttribute('type', fallbackType);
        try { inputs[i].type = fallbackType; } catch (e) {}
      }
    })();
    var cfg = [
      ['set-speed', 'val-speed', 'speedMul', function (v) { return v.toFixed(1) + 'x'; }, function (v) { game.speedMul = parseFloat(v); }],
      ['set-size', 'val-size', 'sizeScale', function (v) { return v.toFixed(2) + 'x'; }, function (v) { game.sizeScale = parseFloat(v); }],
      ['set-render', 'val-render', 'renderDist', function (v) { return String(v); }, function (v) { game.renderDist = parseFloat(v); }],
      /* No apply function needed — the render loop reads settings.maxFps each
       * frame (see frameGateAllows in 09-engine.js). */
      ['set-maxfps', 'val-maxfps', 'maxFps', function (v) { return v > 0 ? v + ' fps' : '∞'; }, function (v) {}],
      /* 渲染倍率只改 canvas 背板，CSS 尺寸不变；resize() 会按 0.25~2.0 夹取。 */
      ['set-renderscale', 'val-renderscale', 'renderScale', function (v) { return Math.round(v * 100) + '%'; }, function (v) { resize(); }],
      ['set-offset', 'val-offset', 'audioOffsetMs', function (v) { return v + 'ms'; }, function (v) { audio.setOffset(parseFloat(v) / 1000); syncOffsetInputs(); }],
      ['set-offset-audio', 'val-offset-audio', 'audioOffsetMs', function (v) { return v + 'ms'; }, function (v) { audio.setOffset(parseFloat(v) / 1000); syncOffsetInputs(); }],
      ['set-proj', 'val-proj', 'projectionLeadMs', function (v) { return v + 'ms'; }, function (v) {}],
      ['set-music', 'val-music', 'musicVolume', function (v) { return Math.round(v * 100) + '%'; }, function (v) { audio.setMusicVolume(parseFloat(v)); }],
      ['set-sfx', 'val-sfx', 'effectVolume', function (v) { return Math.round(v * 100) + '%'; }, function (v) { audio.setEffectVolume(parseFloat(v)); }]
    ];
    for (var i = 0; i < cfg.length; i++) {
      (function (sliderId, valId, key, fmt, applyFn) {
        var el = document.getElementById(sliderId);
        var valEl = document.getElementById(valId);
        /* Read min/max/step from HTML attributes so IE9 (which renders
         * type=range as a plain text input) still has range constraints. */
        var mn = parseFloat(el.getAttribute('min'));
        var mx = parseFloat(el.getAttribute('max'));
        var st = parseFloat(el.getAttribute('step'));
        function clamp(v) {
          if (isNaN(v)) v = settings[key];   /* preserve old value on garbage */
          if (!isNaN(mn) && v < mn) v = mn;
          if (!isNaN(mx) && v > mx) v = mx;
          if (!isNaN(st) && st > 0) {
            /* Quantize to nearest step, anchored at min. */
            var base = isNaN(mn) ? 0 : mn;
            v = base + Math.round((v - base) / st) * st;
            /* Round tiny floating point artifacts back to step precision */
            var decimals = (String(st).split('.')[1] || '').length;
            v = parseFloat(v.toFixed(decimals));
          }
          return v;
        }
        /* 文本框只在提交（失焦/回车）时夹取：输入中就夹会让用户删不干净重输。
         * range 没有非法中间态，仍然实时夹取。 */
        var isRange = el.getAttribute('type') === 'range' && !hasClass(el, 'range-fallback');
        var isPercent = key === 'renderScale' || key === 'musicVolume' || key === 'effectVolume';
        var editor = null;
        /* 输入框里显示的是带单位的读数（80% / 0.80x / 60 fps / ∞），
         * 提交时还原成 settings 里的原始数值。 */
        function parseEdited(text) {
          var s = String(text).replace(/^\s+|\s+$/g, '');
          if (!s) return NaN;
          if (s.indexOf('\u221e') >= 0) return 0;
          var n = parseFloat(s.replace(/[^0-9+\-.]/g, ''));
          if (isNaN(n)) return NaN;
          if (isPercent && (s.indexOf('%') >= 0 || Math.abs(n) > 1)) n /= 100;
          return n;
        }
        function update(commit, fromEditor) {
          var raw = fromEditor ? parseEdited(editor.value) : parseFloat(el.value);
          if (isNaN(raw)) {
            /* 空 / 非法：输入中什么都不做（让用户继续打）；提交时恢复旧值 */
            if (commit) {
              try { el.value = String(settings[key]); } catch (e2) { /* ignore */ }
              if (editor) { try { editor.value = fmt(settings[key]); } catch (e2b) { /* ignore */ } }
              valEl.textContent = fmt(settings[key]);
            }
            return;
          }
          var v = clamp(raw);
          /* 滑条拖动是实时提交；读数框输入时只预览，等回车/失焦再提交，
           * 否则每敲一个字都会被 fmt(v) 重写回去。 */
          if (commit || (isRange && !fromEditor)) {
            /* 从读数框提交时 raw 已是目标值，仍需同步滑条拇指。 */
            if (fromEditor || (el.value !== '' && raw !== v)) {
              try { el.value = String(v); } catch (e3) { /* ignore */ }
            }
            settings[key] = v;
            if (editor) { try { editor.value = fmt(v); } catch (e4) { /* ignore */ } }
            valEl.textContent = fmt(v);
            applyFn(v);
            saveSettings();
          } else {
            /* 输入中：只刷新右侧读数，不落库、不夹取 */
            if (editor && !fromEditor) { try { editor.value = fmt(v); } catch (e5) { /* ignore */ } }
            valEl.textContent = fmt(v);
          }
        }
        function restoreEditor() {
          if (!editor) return;
          var node = editor;
          editor = null;
          if (node.parentNode) node.parentNode.removeChild(node);
          valEl.style.display = '';
          for (var j = valueEditors.length - 1; j >= 0; j--) {
            if (valueEditors[j] === restoreEditor) valueEditors.splice(j, 1);
          }
        }
        function commitEditor() {
          if (!editor) return;
          update(true, true);
          restoreEditor();
        }
        function cancelEditor() {
          if (!editor) return;
          valEl.textContent = fmt(settings[key]);
          restoreEditor();
        }
        function beginEditor() {
          if (editor || !valEl.parentNode) return;
          editor = document.createElement('input');
          editor.type = 'text';
          editor.className = 'val val-input';
          try { editor.setAttribute('inputmode', 'decimal'); } catch (e6) { /* ignore */ }
          editor.value = valEl.textContent;
          valEl.parentNode.insertBefore(editor, valEl);
          valEl.style.display = 'none';
          valueEditors.push(restoreEditor);
          editor.oninput = function () { update(false, true); };
          editor.onchange = function () { commitEditor(); };
          editor.onblur = function () { commitEditor(); };
          editor.onkeydown = function (e) {
            if (e && (e.keyCode === 13 || e.key === 'Enter')) {
              try { e.preventDefault(); } catch (err) { /* ignore */ }
              commitEditor();
            } else if (e && (e.keyCode === 27 || e.key === 'Escape')) {
              try { e.preventDefault(); } catch (err2) { /* ignore */ }
              cancelEditor();
            }
          };
          try { editor.focus(); if (editor.select) editor.select(); } catch (e7) { /* ignore */ }
        }
        valEl.onclick = beginEditor;
        el.addEventListener('input', function () { update(false, false); });
        /* IE9 text input / 降级后的数字框：'change' 在失焦时触发 */
        el.addEventListener('change', function () { update(true, false); });
        /* 回车立即提交（不等失焦） */
        el.addEventListener('keydown', function (e) {
          if (e && (e.keyCode === 13 || e.key === 'Enter')) {
            try { e.preventDefault(); } catch (err) {}
            update(true, false);
            el.blur();
          }
        });
      })(cfg[i][0], cfg[i][1], cfg[i][2], cfg[i][3], cfg[i][4]);
    }
  })();
  /* Compat-mode checkbox: 谱面改用 performance.now() 墙钟，与音频解耦（应对
   * 部分现代浏览器音频时间不精确 / 低帧率时谱面随音频定格的问题）。 */
  (function () {
    var el = document.getElementById('set-compat');
    function update() {
      var on = !!el.checked;
      settings.compatMode = on;
      audio.setCompatMode(on);
      saveSettings();
    }
    el.addEventListener('change', update);
  })();

  /* 「禁用附加内容」复选框：Lite 的附加内容只有背景图（bg.jpg）一种。
     勾选 → 不加载（并立即丢掉已加载的那张）；取消勾选 → 把当前曲目的图恢复回来，
     不必重开曲目。闸门同时做在 startGameWithChart，保证开局就一次都不请求。 */
  (function () {
    var el = document.getElementById('set-noextra');
    function update() {
      var on = !!el.checked;
      settings.disableExtraContent = on;
      saveSettings();
      setBgImageLite(on ? null : bgRequestUrl);
    }
    el.addEventListener('change', update);
  })();

  /* --- About pane: minimal environment info & collapsed build tools (ES5/IE9-safe) --- */
  var lastLiteEnvReport = '';
  function buildLiteEnvReport() {
    var meta = window.__LITE_META__ || {};
    var ver = meta.version || '0.0.0';
    var dm = document.documentMode;
    var ua = (navigator && navigator.userAgent) ? navigator.userAgent : '';
    var vw = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
    var vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
    var sw = (window.screen && screen.width) || 0;
    var sh = (window.screen && screen.height) || 0;
    var dpr = window.devicePixelRatio || 1;
    dpr = Math.round(dpr * 100) / 100;
    var touchPts = (navigator && typeof navigator.maxTouchPoints === 'number')
      ? navigator.maxTouchPoints
      : (('ontouchstart' in window) ? 1 : 0);
    var renderTag = 'Canvas 2D';
    if (hasClass(document.documentElement, 'legacy')) renderTag += ' (legacy)';
    if (dm) renderTag += ' / IE' + dm;
    renderTag += ' · ' + Math.round((settings.renderScale || 1) * 100) + '%';
    var audioTag;
    var hasWA = !!(window.AudioContext || window.webkitAudioContext);
    if (audio && audio.ctx) {
      audioTag = L('aboutAudioWeb') + ' (' + (audio.ctx.state || 'ok') + (audio.ctx.sampleRate ? ', ' + audio.ctx.sampleRate + 'Hz' : '') + ')';
    } else if (hasWA && !(audio && audio.useHtml5)) {
      audioTag = L('aboutAudioWeb');
    } else if (typeof Audio !== 'undefined') {
      audioTag = L('aboutAudioHtml5');
    } else {
      audioTag = L('aboutAudioNone');
    }
    var lines = [
      L('aboutEnvVer') + ': Poluxis Lite v' + ver + ' (' + getLang() + ')',
      L('aboutEnvDisplay') + ': ' + vw + 'x' + vh + ' / ' + sw + 'x' + sh + ' @' + dpr + 'x',
      L('aboutEnvRender') + ': ' + renderTag,
      L('aboutEnvAudio') + ': ' + audioTag,
      L('aboutEnvInput') + ': ' + (touchPts > 0 ? L('aboutTouchYes', { n: touchPts }) : L('aboutTouchNo')),
      'UA: ' + (ua || '-')
    ];
    return lines.join('\n');
  }
  function renderLiteAbout() {
    var meta = window.__LITE_META__ || {};
    var verEl = document.getElementById('about-ver');
    if (verEl) verEl.textContent = 'v' + (meta.version || '0.0.0');
    lastLiteEnvReport = buildLiteEnvReport();
    var envEl = document.getElementById('about-env-body');
    if (envEl) envEl.textContent = lastLiteEnvReport;
    var toolsEl = document.getElementById('about-tools-list');
    if (toolsEl) {
      while (toolsEl.firstChild) toolsEl.removeChild(toolsEl.firstChild);
      var tools = [
        { name: 'esbuild', ver: meta.esbuild, desc: L('aboutToolEsbuild'), lic: 'MIT', url: 'https://esbuild.github.io/' },
        { name: 'TypeScript', ver: meta.typescript, desc: L('aboutToolTs'), lic: 'Apache-2.0', url: 'https://www.typescriptlang.org/' }
      ];
      for (var i = 0; i < tools.length; i++) {
        var row = document.createElement('a');
        row.className = 'about-tool-row';
        if (tools[i].url) row.href = tools[i].url;
        row.target = '_blank';
        row.rel = 'noopener noreferrer';
        var left = document.createElement('span');
        left.className = 'about-tool-left';
        var nm = document.createElement('span');
        nm.className = 'about-tool-name';
        nm.textContent = tools[i].name + (tools[i].ver ? ' v' + tools[i].ver : '');
        var ds = document.createElement('span');
        ds.className = 'about-tool-desc';
        ds.textContent = tools[i].desc;
        left.appendChild(nm);
        left.appendChild(ds);
        var lic = document.createElement('span');
        lic.className = 'about-tool-lic';
        lic.textContent = tools[i].lic;
        row.appendChild(left);
        row.appendChild(lic);
        toolsEl.appendChild(row);
      }
    }
  }
  function copyLiteText(text, onDone) {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        var p = navigator.clipboard.writeText(text);
        if (p && typeof p.then === 'function') {
          p.then(function () { onDone(true); }, function () { onDone(copyLiteFallback(text)); });
          return;
        }
      } catch (e) {}
    }
    onDone(copyLiteFallback(text));
  }
  function copyLiteFallback(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.cssText = 'position:fixed;opacity:0;left:-9999px;top:0;';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  (function () {
    var copyBtn = document.getElementById('btn-about-copy');
    if (copyBtn) {
      copyBtn.onclick = function () {
        lastLiteEnvReport = buildLiteEnvReport();
        var envEl = document.getElementById('about-env-body');
        if (envEl) envEl.textContent = lastLiteEnvReport;
        copyLiteText(lastLiteEnvReport, function (ok) {
          if (!ok) return;
          copyBtn.textContent = L('aboutCopied');
          setTimeout(function () { copyBtn.textContent = L('aboutCopy'); }, 1600);
        });
      };
    }
    function bindFold(btnId, bodyId, arrowId) {
      var btn = document.getElementById(btnId);
      var body = document.getElementById(bodyId);
      var arrow = document.getElementById(arrowId);
      if (!btn || !body) return;
      btn.onclick = function () {
        if (hasClass(body, 'hidden')) {
          removeClass(body, 'hidden');
          if (arrow) arrow.textContent = '▾';
        } else {
          addClass(body, 'hidden');
          if (arrow) arrow.textContent = '▸';
        }
      };
    }
    bindFold('btn-about-env', 'about-env-body', 'about-env-arrow');
    bindFold('btn-about-lic', 'about-lic-body', 'about-lic-arrow');
  })();
