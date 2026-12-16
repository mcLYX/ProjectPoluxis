/* LITE_UGC_BEGIN */
  /* --- Chart editor (text JSON) --- */
  /* Shared chart validator (single source of truth: src/shared/chartSchema.ts,
   * inlined into this build by scripts/build-lite.mjs). It mirrors the full
   * app's parseAndValidateChart; this wrapper adapts its {valid, chart, error}
   * shape to the {ok, chart, error} shape the editor expects. */
  function validateChart(obj) {
    var r = parseAndValidateChart(obj);
    return { ok: r.valid, chart: r.chart, error: r.error };
  }
  function openEditor() {
    editorError.textContent = '';
    editorError.style.color = '';
    /* Pre-fill with the currently-selected chart if textarea is empty */
    if (!editorTextarea.value && selectedKey && DEMO_CHARTS[selectedKey]) {
      editorTextarea.value = JSON.stringify(DEMO_CHARTS[selectedKey], null, 2);
    }
    addClass(editorModal, 'active');
  }
  function closeEditor() { removeClass(editorModal, 'active'); }
  /* 「开始游戏」：解析 → 校验 → 装成当前谱面并立刻开局。导入阶段不校验，这里才校验。 */
  function startFromEditor() {
    var obj;
    try { obj = JSON.parse(editorTextarea.value); }
    catch (e) { editorMsg(L('errJsonParse') + e.message); return; }
    if (editorSynthScoreId && obj && obj.metadata) {
      obj.metadata.synthScoreId = editorSynthScoreId;
    }
    var res = validateChart(obj);
    if (!res.ok) { editorMsg(res.error); return; }
    var key = customChartKey || ('custom-' + Date.now());
    DEMO_CHARTS[key] = res.chart;
    customChartKey = key;
    selectedKey = key;
    selectedItem = null; /* 自定义谱面不是列表里的卡片项（见 isSelected） */
    buildMenu();
    closeEditor();
    startGame();
  }

  /* 单一入口，按扩展名/MIME 分派：json → textarea，音频 → LiteAudio，zip → 各取第一个。
   * zip 跳过 info.json：完整版导出的包里第一份 json 恰好是清单。 */
  var EDITOR_AUDIO_EXT = ['mp3', 'ogg', 'wav', 'm4a', 'aac', 'flac', 'webm'];
  var editorSynthScoreId = '';

  function editorMsg(text, ok) {
    editorError.style.color = ok ? '#10b981' : '';
    editorError.textContent = text;
  }
  /* Windows 压的 zip 分隔符是反斜杠 */
  function editorBaseName(name) {
    return String(name || '').replace(/^.*[\\/]/, '');
  }
  function editorExtOf(name) {
    var base = editorBaseName(name).toLowerCase();
    var dot = base.lastIndexOf('.');
    return dot < 0 ? '' : base.slice(dot + 1);
  }
  function editorMimeOf(ext) {
    if (ext === 'mp3') return 'audio/mpeg';
    if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
    return 'audio/' + ext;
  }
  function editorImportAudio(blob) {
    editorMsg(L('errDecoding'));
    audio.loadAudioFile(blob, function (buffer) {
      editorMsg(L('errAudioLoaded') + Math.round((buffer && buffer.duration) || 0) + 's)', true);
    }, function () {
      editorMsg(L('errImportFail'));
    });
  }
  var LITE_BUILTIN_SCORE_IDS = {
    'neon-cyberspace': 1,
    'nebula-drift': 1,
    'cinder-to-crystal': 1,
    'tutorial-trance': 1,
    'fallback-trance': 1,
    'calibration-trance': 1
  };
  function editorImportLms1Text(text, label) {
    var scores = decodeLms1(text);
    var id = '';
    for (var k in scores) { if (scores.hasOwnProperty(k)) { id = k; break; } }
    if (!id) { editorMsg(L('errImportFail')); return false; }
    var targetId = LITE_BUILTIN_SCORE_IDS[id] ? ('imported:' + id) : id;
    if (typeof NeonLite !== 'undefined' && NeonLite && NeonLite.LITE_SCORES) {
      NeonLite.LITE_SCORES[targetId] = scores[id];
    }
    editorSynthScoreId = targetId;
    editorMsg('LMS1: ' + (label || id) + ' — ' + L('errAudioLoaded'), true);
    return true;
  }
  function editorImportChartFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      var ext = editorExtOf(file.name);
      if (ext === 'lc1') {
        try {
          var charts = decodeLc1(text);
          var first = '';
          for (var k in charts) { if (charts.hasOwnProperty(k)) { first = k; break; } }
          if (!first) throw new Error('empty LC1');
          text = JSON.stringify(charts[first], null, 2);
        } catch (err) { editorMsg(L('errImportFail')); return; }
      }
      editorTextarea.value = text;
      editorMsg(L('errReadFile') + file.name + L('errClickLoad'), true);
    };
    reader.onerror = function () { editorMsg(L('errRead')); };
    reader.readAsText(file);
  }
  function editorImportZip(file) {
    /* IE9 没有 Uint8Array / readAsArrayBuffer */
    if (!window.Uint8Array || !window.FileReader || !FileReader.prototype.readAsArrayBuffer) {
      editorMsg(L('errImport'));
      return;
    }
    editorMsg(L('errDecoding'));
    var reader = new FileReader();
    reader.onload = function () {
      var entries;
      try { entries = liteUnzip(new Uint8Array(reader.result)); }
      catch (err) { editorMsg(L('errZipRead') + ((err && err.message) || err)); return; }
      var gotChart = '';
      var realAudioEntry = null;
      var realAudioExt = '';
      var lms1Entry = null;
      for (var i = 0; i < entries.length; i++) {
        var base = editorBaseName(entries[i].name);
        var ext = editorExtOf(base);
        var text = '';
        if (!gotChart && (ext === 'json' || ext === 'chart' || ext === 'lc1') && base.toLowerCase() !== 'info.json') {
          text = liteUtf8Decode(entries[i].data);
          if (ext === 'lc1') {
            try {
              var charts = decodeLc1(text);
              var firstChart = '';
              for (var ck in charts) { if (charts.hasOwnProperty(ck)) { firstChart = ck; break; } }
              if (!firstChart) throw new Error('empty LC1');
              text = JSON.stringify(charts[firstChart], null, 2);
            } catch (err) { text = ''; }
          }
          if (text) { gotChart = base; editorTextarea.value = text; }
        } else if (EDITOR_AUDIO_EXT.indexOf(ext) >= 0) {
          /* Real audio wins over .lms1; prefer base.mp3 over arbitrary real audio files. */
          if (!realAudioEntry || base.toLowerCase() === 'base.mp3') {
            realAudioEntry = entries[i];
            realAudioExt = ext;
          }
        } else if (!lms1Entry && ext === 'lms1') {
          lms1Entry = entries[i];
        }
      }
      var gotAudio = '';
      if (realAudioEntry) {
        gotAudio = editorBaseName(realAudioEntry.name);
        editorImportAudio(new Blob([realAudioEntry.data], { type: editorMimeOf(realAudioExt) }));
      } else if (lms1Entry) {
        var lmsBase = editorBaseName(lms1Entry.name);
        if (editorImportLms1Text(liteUtf8Decode(lms1Entry.data), lmsBase)) gotAudio = lmsBase;
      }
      if (gotChart) {
        /* 音频的解码结果自己会报，这里只确认谱面 */
        editorMsg(L('errReadFile') + gotChart + L('errClickLoad'), true);
      } else if (!gotAudio) {
        editorMsg(L('errZipNothing'));
      }
    };
    reader.onerror = function () { editorMsg(L('errRead')); };
    reader.readAsArrayBuffer(file);
  }
  function editorImportFile(file) {
    var ext = editorExtOf(file.name);
    var mime = String(file.type || '');
    if (ext === 'zip' || mime.indexOf('zip') >= 0) { editorImportZip(file); return; }
    if (EDITOR_AUDIO_EXT.indexOf(ext) >= 0 || mime.indexOf('audio/') === 0) {
      editorImportAudio(file);
      return;
    }
    if (ext === 'lms1') {
      var lmsReader = new FileReader();
      lmsReader.onload = function () { editorImportLms1Text(String(lmsReader.result || ''), file.name); };
      lmsReader.onerror = function () { editorMsg(L('errRead')); };
      lmsReader.readAsText(file);
      return;
    }
    /* 其余按谱面处理（有些系统给 .json 的 MIME 是空串） */
    editorImportChartFile(file);
  }
  document.getElementById('editor-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    editorImportFile(file);
    e.target.value = ''; /* allow re-selecting same file */
  });
/* LITE_UGC_END */
