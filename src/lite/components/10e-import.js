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
  function editorImportChartFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      editorTextarea.value = String(reader.result || '');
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
      var gotAudio = '';
      for (var i = 0; i < entries.length; i++) {
        var base = editorBaseName(entries[i].name);
        var ext = editorExtOf(base);
        if (!gotChart && (ext === 'json' || ext === 'chart') && base.toLowerCase() !== 'info.json') {
          gotChart = base;
          editorTextarea.value = liteUtf8Decode(entries[i].data);
        } else if (!gotAudio && EDITOR_AUDIO_EXT.indexOf(ext) >= 0) {
          gotAudio = base;
          editorImportAudio(new Blob([entries[i].data], { type: editorMimeOf(ext) }));
        }
        if (gotChart && gotAudio) break;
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
    /* 其余按谱面处理（有些系统给 .json 的 MIME 是空串） */
    editorImportChartFile(file);
  }
  document.getElementById('editor-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    editorImportFile(file);
    e.target.value = ''; /* allow re-selecting same file */
  });
