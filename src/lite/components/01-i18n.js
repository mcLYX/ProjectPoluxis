/* === 0.5 i18n (self-contained; Lite is a standalone build) === */
  var I18N = {
    zh: {
      pause: '暂停', paused: '已暂停', resume: '继续', restart: '重新开始', backMenu: '返回菜单',
      settings: '设置', editor: '导入和编辑', switchFull: '切换完整版',
      autoplay: 'Auto-Play',
      setTitle: '设置', setSpeed: '音符速度', setSize: '音符大小', setRender: '渲染距离',
      setMaxFps: '帧率上限', setRenderScale: '渲染倍率',
      setOffset: '音频偏移', setProj: '判定框浮现', setMusic: '音乐音量', setSfx: '音效音量', setCompat: '兼容模式',
      setNoExtra: '禁用背景图', setClose: '关闭',
      endSong: '结束',
      fastForward: '快进',
      setTabGame: '游戏', setTabGraphics: '图形', setTabAudio: '音频', setTabAbout: '关于',
      aboutIntro: 'Poluxis Lite 是一个可离线运行的单文件音乐节奏游戏。',
      edTitle: '导入和编辑', edHint: '粘贴 JSON 格式的谱面，或点「导入文件」直接选谱面 JSON / 音频 / zip（zip 取包内第一个 json 与第一个音频）。notes 支持 type: tap / touch / slide（slide 带 nodes 数组）。',
      edImportFile: '导入文件', edStart: '开始游戏', edClose: '关闭',
      resultAcc: 'Accuracy', resultRetry: '重试', resultBack: '返回菜单', resultClear: '关卡完成',
      chartErrFormat: '谱面格式错误', chartLoadFail: '加载谱面失败: ', loading: '加载中...',
      loadPhaseChart: '谱面', loadPhaseAudio: '音频', audioDecoding: '解码中...',
      errTimeout: '加载超时（网络较慢）', chartNoFile: '该难度没有谱面文件',
      loadFailHint: '加载失败：{err}。可再次点击开始重试。',
      audioFailSynth: '音频加载失败：{err}，已改用合成音。',
      backUp: '← 返回上一级', backAlbum: '返回专辑列表', diff: '难度 ',
      startGame: '开始', enterAlbum: '进入', albumKw: '专辑', trackKw: '曲目',
      navBack: '← 返回', navHome: '主页',
      errImport: '不支持文件导入', errAudioDecode: '音频解码失败（请尝试 MP3 / M4A / WAV 格式）',
      errRead: '读取失败', errDecode: '解码失败', errAudioLoad: '音频加载失败', errNet: '网络错误',
      lang: '语言', songsSuffix: '首',
      srvLabel: '服务器', srvConnect: '连接', srvConnecting: '连接中...', srvOk: '已连接', srvFail: '连接失败'
    },
    en: {
      pause: 'Pause', paused: 'Paused', resume: 'Resume', restart: 'Restart', backMenu: 'Back to Menu',
      settings: 'Settings', editor: 'Import & Edit', switchFull: 'Switch to Full',
      autoplay: 'Auto-Play',
      setTitle: 'Settings', setSpeed: 'Scroll Speed', setSize: 'Note Size', setRender: 'Render Distance',
      setMaxFps: 'Frame Rate Cap', setRenderScale: 'Render Scale',
      setOffset: 'Audio Offset', setProj: 'Hitbox Lead', setMusic: 'Music Volume', setSfx: 'SFX Volume', setCompat: 'Compat Mode',
      setNoExtra: 'Disable background image', setClose: 'Close',
      endSong: 'End',
      fastForward: 'Fast Forward',
      setTabGame: 'Game', setTabGraphics: 'Graphics', setTabAudio: 'Audio', setTabAbout: 'About',
      aboutIntro: 'Poluxis Lite is a single-file offline rhythm game.',
      edTitle: 'Import & Edit', edHint: 'Paste a JSON chart, or use "Import File" to pick a chart JSON / audio / zip (zip: first json and first audio inside). notes support type: tap / touch / slide (slide carries a nodes array).',
      edImportFile: 'Import File', edStart: 'Start Game', edClose: 'Close',
      resultAcc: 'Accuracy', resultRetry: 'Retry', resultBack: 'Back to Menu', resultClear: 'Clear',
      chartErrFormat: 'Chart format error', chartLoadFail: 'Chart load failed: ', loading: 'Loading...',
      loadPhaseChart: 'Chart', loadPhaseAudio: 'Audio', audioDecoding: 'Decoding...',
      errTimeout: 'Timed out (slow network)', chartNoFile: 'No chart file for this difficulty',
      loadFailHint: 'Load failed: {err}. Press Start to retry.',
      audioFailSynth: 'Audio failed: {err}. Using synth track.',
      backUp: '← Back', backAlbum: 'Back to album list', diff: 'Diff ',
      startGame: 'Start', enterAlbum: 'Enter', albumKw: 'Album', trackKw: 'Track',
      navBack: '← Back', navHome: 'Home',
      errImport: 'File import unsupported', errAudioDecode: 'Audio decode failed (try MP3 / M4A / WAV)',
      errRead: 'Read failed', errDecode: 'Decode failed', errAudioLoad: 'Audio load failed', errNet: 'Network error',
      lang: 'Language', songsSuffix: ' songs',
      srvLabel: 'Server', srvConnect: 'Connect', srvConnecting: 'Connecting...', srvOk: 'Connected', srvFail: 'Connect failed'
    },
    ja: {
      pause: '一時停止', paused: '停止中', resume: '再開', restart: '最初から', backMenu: 'メニューへ戻る',
      settings: '設定', editor: 'インポートと編集', switchFull: '完全版へ',
      autoplay: 'Auto-Play',
      setTitle: '設定', setSpeed: 'ノーツ速度', setSize: 'ノーツサイズ', setRender: '描画距離',
      setMaxFps: 'FPS上限', setRenderScale: '描画倍率',
      setOffset: '音声オフセット', setProj: '判定枠表示', setMusic: '音楽音量', setSfx: 'SE音量', setCompat: '互換モード',
      setNoExtra: '背景画像を無効化', setClose: '閉じる',
      endSong: '終了',
      fastForward: '早送り',
      setTabGame: 'ゲーム', setTabGraphics: '描画', setTabAudio: '音声', setTabAbout: '概要',
      aboutIntro: 'Poluxis Lite はオフラインで動作する単一ファイル音楽ゲームです。',
      edTitle: 'インポートと編集', edHint: 'JSON 譜面を貼り付けるか、「ファイルを読み込む」で譜面 JSON / 音声 / zip を選択（zip は先頭の json と先頭の音声を使用）。notes は type: tap / touch / slide に対応（slide は nodes 配列を持つ）。',
      edImportFile: 'ファイルを読み込む', edStart: 'ゲーム開始', edClose: '閉じる',
      resultAcc: '精度', resultRetry: 'リトライ', resultBack: 'メニューへ戻る', resultClear: 'クリア',
      chartErrFormat: '譜面形式エラー', chartLoadFail: '譜面読込失敗: ', loading: '読込中...',
      loadPhaseChart: '譜面', loadPhaseAudio: '音声', audioDecoding: 'デコード中...',
      errTimeout: 'タイムアウト（回線が遅い）', chartNoFile: 'この難易度に譜面ファイルがありません',
      loadFailHint: '読み込み失敗: {err}。スタートで再試行できます。',
      audioFailSynth: '音声読み込み失敗: {err}。合成音を使用します。',
      backUp: '← 上へ戻る', backAlbum: 'アルバム一覧へ', diff: '難易度 ',
      startGame: 'スタート', enterAlbum: '進む', albumKw: 'アルバム', trackKw: '曲',
      navBack: '← 戻る', navHome: 'ホーム',
      errImport: 'ファイル入力非対応', errAudioDecode: '音声デコード失敗（MP3 / M4A / WAV を試してください）',
      errRead: '読取り失敗', errDecode: 'デコード失敗', errAudioLoad: '音声読込失敗', errNet: 'ネットワークエラー',
      lang: '言語', songsSuffix: '曲',
      srvLabel: 'サーバー', srvConnect: '接続', srvConnecting: '接続中...', srvOk: '接続済み', srvFail: '接続失敗'
    }
  };
  var LANG_KEY = 'poluxis-lite-lang';
  function getLang() {
    try { var s = localStorage.getItem(LANG_KEY); if (s === 'zh' || s === 'en' || s === 'ja') return s; } catch (e) {}
    var nav = (navigator.language || 'zh').toLowerCase();
    if (nav.indexOf('ja') === 0) return 'ja';
    if (nav.indexOf('en') === 0) return 'en';
    return 'zh';
  }
  function setLang(l) { try { localStorage.setItem(LANG_KEY, l); } catch (e) {} }
  function L(key, vars) {
    var dict = I18N[getLang()] || I18N.zh;
    var str = dict[key] != null ? dict[key] : (I18N.en[key] != null ? I18N.en[key] : key);
    if (vars) { for (var k in vars) { if (vars.hasOwnProperty(k)) { str = str.split('{' + k + '}').join(String(vars[k])); } } }
    return str;
  }
  function applyI18n() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      nodes[i].textContent = L(key);
    }
    /* Icon-only controls (e.g. the modal ✕): localize the tooltip and the
     * accessible name instead of the glyph itself. */
    var titled = document.querySelectorAll('[data-i18n-title]');
    for (var j = 0; j < titled.length; j++) {
      var tKey = L(titled[j].getAttribute('data-i18n-title'));
      titled[j].setAttribute('title', tKey);
      titled[j].setAttribute('aria-label', tKey);
    }
  }

  I18N.zh = Object.assign(I18N.zh, {
    errRootObj: '根对象必须为对象', errNoMeta: '缺少 metadata', errBpm: 'metadata.bpm 必须为正数',
    errTitle: 'metadata.title 不能为空', errNotesArr: 'notes 必须为数组',
    errNoteBeat: 'note #{i} 缺少 beat', errNoteXY: 'note #{i} 缺少 x/y',
    errNoteType: 'note #{i} type 非法', errSlideNodes: 'slide note #{i} 缺少 nodes',
    errJsonParse: 'JSON 解析失败: ', errReadFile: '已读取 ',
    errDecoding: '解码中…', errAudioLoaded: '音频已加载(', errImportFail: '导入失败', errClickLoad: '，点击「开始游戏」生效',
    errZipRead: '压缩包读取失败: ', errZipNothing: '压缩包里没有找到谱面或音频',
    skinLabel: '皮肤', skinImport: '导入', skinImportHint: '仅本次有效；按槽位覆盖当前皮肤，未提供的槽位保持不变，刷新恢复默认',
    skinImporting: '导入中…', skinImportOk: '皮肤已生效', skinImportFail: '导入失败',
    aboutEnvTitle: '运行环境', aboutCopy: '复制', aboutCopied: '已复制',
    aboutLicTitle: '开源与许可', aboutBuildTools: '构建工具',
    aboutToolEsbuild: 'JS / CSS 打包与压缩工具', aboutToolTs: 'JavaScript 静态类型编译器',
    aboutEnvVer: '版本', aboutEnvDisplay: '屏幕', aboutEnvRender: '渲染', aboutEnvAudio: '音频', aboutEnvInput: '输入',
    aboutAudioWeb: 'Web Audio', aboutAudioHtml5: 'HTML5 Audio', aboutAudioNone: '无音频',
    aboutTouchYes: '触控 ({n}点)', aboutTouchNo: '指针/鼠标'
  });
  I18N.en = Object.assign(I18N.en, {
    errRootObj: 'Root object must be an object', errNoMeta: 'Missing metadata', errBpm: 'metadata.bpm must be positive',
    errTitle: 'metadata.title must not be empty', errNotesArr: 'notes must be an array',
    errNoteBeat: 'note #{i} missing beat', errNoteXY: 'note #{i} missing x/y',
    errNoteType: 'note #{i} has invalid type', errSlideNodes: 'slide note #{i} missing nodes',
    errJsonParse: 'JSON parse failed: ', errReadFile: 'Read ',
    errDecoding: 'Decoding…', errAudioLoaded: 'Audio loaded (', errImportFail: 'Import failed', errClickLoad: ', click "Start Game" to apply',
    errZipRead: 'Failed to read archive: ', errZipNothing: 'No chart or audio found in the archive',
    skinLabel: 'Skin', skinImport: 'Import', skinImportHint: 'Session only; patches provided slots, keeps the rest, refresh restores default',
    skinImporting: 'Importing...', skinImportOk: 'Skin applied', skinImportFail: 'Import failed',
    aboutEnvTitle: 'Environment', aboutCopy: 'Copy', aboutCopied: 'Copied',
    aboutLicTitle: 'Open Source', aboutBuildTools: 'Build Tools',
    aboutToolEsbuild: 'JavaScript & CSS bundler', aboutToolTs: 'Typed JavaScript compiler',
    aboutEnvVer: 'Version', aboutEnvDisplay: 'Display', aboutEnvRender: 'Render', aboutEnvAudio: 'Audio', aboutEnvInput: 'Input',
    aboutAudioWeb: 'Web Audio', aboutAudioHtml5: 'HTML5 Audio', aboutAudioNone: 'Unavailable',
    aboutTouchYes: 'Touch ({n} pts)', aboutTouchNo: 'Mouse / Pointer'
  });
  I18N.ja = Object.assign(I18N.ja, {
    errRootObj: 'ルートオブジェクトはオブジェクトである必要があります', errNoMeta: 'metadata がありません', errBpm: 'metadata.bpm は正の数である必要があります',
    errTitle: 'metadata.title は空にできません', errNotesArr: 'notes は配列である必要があります',
    errNoteBeat: 'note #{i} に beat がありません', errNoteXY: 'note #{i} に x/y がありません',
    errNoteType: 'note #{i} の type が不正です', errSlideNodes: 'slide note #{i} に nodes がありません',
    errJsonParse: 'JSON 解析失敗: ', errReadFile: '読取り完了 ',
    errDecoding: 'デコード中…', errAudioLoaded: '音声読込完了(', errImportFail: 'インポート失敗', errClickLoad: '、「ゲーム開始」をクリックして適用',
    errZipRead: 'アーカイブ読取り失敗: ', errZipNothing: 'アーカイブに譜面も音声も見つかりません',
    skinLabel: 'スキン', skinImport: '読み込む', skinImportHint: '今回のみ有効。含まれる槽位だけ上書きし、未指定は維持。更新すると既定に戻ります',
    skinImporting: '読み込み中…', skinImportOk: 'スキン適用済み', skinImportFail: '読み込み失敗',
    aboutEnvTitle: '動作環境', aboutCopy: 'コピー', aboutCopied: 'コピー済み',
    aboutLicTitle: 'オープンソース', aboutBuildTools: 'ビルドツール',
    aboutToolEsbuild: 'JS・CSS バンドラー', aboutToolTs: '静的型付き JS コンパイラ',
    aboutEnvVer: 'バージョン', aboutEnvDisplay: '画面', aboutEnvRender: '描画', aboutEnvAudio: '音声', aboutEnvInput: '入力',
    aboutAudioWeb: 'Web Audio', aboutAudioHtml5: 'HTML5 Audio', aboutAudioNone: '非対応',
    aboutTouchYes: 'タッチ ({n}点)', aboutTouchNo: 'マウス / ポインタ'
  });
