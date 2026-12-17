// build-lite.mjs
// Build the Lite single-file HTML from modular source under src/lite/.
//
// Pipeline:
//   1. concatenate src/lite/components/*.js (sorted, shared-scope IIFE)
//   2. esbuild: transpile to ES5 + minify  (IE11-compatible syntax)
//   3. inline minified JS + base.css + IE9.css into src/lite/index.template.html
//   4. write public/lite/index.html  (one self-contained file)
//
// Env: LITE_MINIFY=false  -> skip minification (for debugging the bundle)
// CLI: --lines             -> debug build with preserved newlines; never part of npm run build

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import ts from 'typescript';
import { getDependencyVersions } from './dep-versions.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const depVersions = getDependencyVersions();
const OUT_DIR = path.join(root, 'src', 'lite');
const COMP_DIR = path.join(OUT_DIR, 'components');
const STYLE_DIR = path.join(OUT_DIR, 'styles');
const TPL = path.join(OUT_DIR, 'index.template.html');
const debugLines = process.argv.includes('--lines');
const OUT = path.join(root, 'public', 'lite', debugLines ? 'index.lines.html' : 'index.html');

const minify = process.env.LITE_MINIFY !== 'false';

/* esbuild's CSS minifier emits two constructs that break older Chromium/WebKit
 * (regression seen on Chrome 57 result card fully transparent, Chrome 74 cards):
 *   - rgba(r,g,b,a) is folded to 8-digit hex #RRGGBBAA  (Chrome 62+ only;
 *     52-61 default-off; Chrome 57 drops the whole declaration → transparent)
 *   - top:0;right:0;bottom:0;left:0 is merged to `inset:0` (Chrome 87+ only;
 *     older engines lose positioning of .overlay/.screen/#hud/.modal-backdrop)
 * Undo both after minification — keep the size win, restore the compatibility. */
function legacyCssFixups(css) {
  /* #RRGGBBAA → rgba(r,g,b,a). Keep decimal alpha (a/255) so the value is exact.
   * Match a word boundary after so #RRGGBB (6-digit) is never touched. */
  css = css.replace(/#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})\b/g,
    function (_, r, g, b, a) {
      /* round to 2 decimals: 0xf2/255 → 0.95, not 0.9490196078431372 */
      var alpha = Math.round(parseInt(a, 16) / 255 * 100) / 100;
      return 'rgba(' + parseInt(r, 16) + ',' + parseInt(g, 16) + ',' + parseInt(b, 16)
        + ',' + alpha + ')';
    });
  /* inset:0 → the four longhands. esbuild always emits exactly `inset:0`. */
  css = css.replace(/\binset:0(?=[;}])/g, 'top:0;right:0;bottom:0;left:0');
  return css;
}

/* Strip comments / whitespace from CSS via esbuild (keeps -webkit- prefixed
 * declarations, drops the explanatory /* *\/ blocks). */
async function minifyCss(src) {
  if (!minify) return src;
  return legacyCssFixups((await transform(src, { loader: 'css', minify: true })).code);
}

/* Minify the template's inline <script> blocks (head UA detection + boot
 * sentinel) so their JS comments and whitespace don't reach the product.
 * Runs before placeholder substitution, so it never touches <!--LITE_*-->. */
async function minifyInlineScripts(html) {
  if (!minify) return html;
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g;
  let out = '', last = 0, m;
  while ((m = re.exec(html))) {
    out += html.slice(last, m.index);
    const attrs = m[1] || '';
    let code = m[2];
    if (code.trim()) {
      try {
        code = (await transform(code, { loader: 'js', target: ['es5'], minify: true })).code;
      } catch (e) { /* keep original on parse failure */ }
    }
    out += '<script' + attrs + '>' + code + '</script>';
    last = m.index + m[0].length;
  }
  out += html.slice(last);
  return out;
}

/* Embedding toggles (CLI flag wins; env var kept for compatibility):
 *  - --no-pwa    : drop the PWA manifest <link> and the service-worker registration.
 *  - --no-server : drop the user-facing "custom server" row from the Lite settings modal.
 *  - --no-editor : drop the "导入和编辑" entry (UGC text input not allowed on Toy).
 *  - --no-external : drop remote script URLs / external links.
 *  - --no-ugc    : physically remove every UGC entry: the chart-editor modal + its
 *                  import JS, the skin-ZIP import row + binding. The editor button
 *                  is dropped as well (so --no-ugc alone is self-contained).
 * Platform builds disable these: no PWA artifacts, no user-entered server endpoint,
 * no free-form chart editor, no user-supplied packages/links. */
const argv = process.argv.slice(2);
const enablePwa = !argv.includes('--no-pwa') && process.env.LITE_PWA !== 'false';
const enableServer = !argv.includes('--no-server') && process.env.LITE_SERVER !== 'false';
const noExternalLinks = argv.includes('--no-external') || process.env.LITE_NO_EXTERNAL === 'true';
const noUgc = argv.includes('--no-ugc') || process.env.LITE_NO_UGC === 'true';
const enableEditor = !argv.includes('--no-editor') && process.env.LITE_EDITOR !== 'false' && !noUgc;
/* 版本号后缀（通用）：平台构建脚本传 --version-suffix=_toy / c_toy，公开源码不含平台名。 */
const versionSuffixArg = argv.find((a) => a.startsWith('--version-suffix='));
const versionSuffix = versionSuffixArg
  ? versionSuffixArg.slice('--version-suffix='.length)
  : (process.env.LITE_VERSION_SUFFIX || '');
const fullToyIdArg = argv.find((a) => a.startsWith('--full-toy-id='));
const fullToyId = fullToyIdArg
  ? fullToyIdArg.slice('--full-toy-id='.length)
  : (process.env.LITE_FULL_TOY_ID || '');
const hostGlobalArg = argv.find((a) => a.startsWith('--host-global='));
const hostGlobal = hostGlobalArg
  ? hostGlobalArg.slice('--host-global='.length)
  : (process.env.LITE_HOST_GLOBAL || '');
const noSwitchFull = argv.includes('--no-switch-full') || process.env.LITE_NO_SWITCH_FULL === 'true';

/* UGC-only JS blocks are wrapped in LITE_UGC_BEGIN/END markers inside the
 * component sources. no-ugc builds cut them out physically (not just hidden),
 * so no editor/file-import code reaches the product. Balanced markers are
 * enforced in every build. */
const UGC_BLOCK_RE = /\/\* LITE_UGC_BEGIN \*\/([\s\S]*?)\/\* LITE_UGC_END \*\//g;
function applyUgcMarkers(src, label) {
  const begins = (src.match(/\/\* LITE_UGC_BEGIN \*\//g) || []).length;
  const ends = (src.match(/\/\* LITE_UGC_END \*\//g) || []).length;
  if (begins !== ends) {
    throw new Error(label + ': unbalanced LITE_UGC_BEGIN/END markers (' + begins + '/' + ends + ')');
  }
  return noUgc ? src.replace(UGC_BLOCK_RE, '') : src;
}

/* 0. Shared modules — single source of truth shared by the full app and the
 *    Lite build. Each is transpiled to ES5, its `export` keywords stripped (so
 *    each `var`/`function` becomes a plain shared-scope binding), and prepended
 *    to the IIFE. Editing any of these updates BOTH versions.
 *    - gameplaySpec.ts : gameplay *spec* constants (judge windows, scoring, …)
 *    - chartSchema.ts   : chart validation / normalization (one rule set for both)
 *    - demoCharts.ts    : built-in demo charts (one dataset for both)
 *    - beatTime.ts      : chart *resolution* (beat→sec, slide/node expansion, …)
 *    - easing.ts        : EASING_FNS / EASING_XY_FNS + easingXY (slide pipe easing)
 *    - layers.ts        : 图层树 + offset / speed / noteColor 三通道合成
 *    - triggers.ts      : 音符触发器（§3.4）的纯解析（动作 → 事件）
 *    - slideJudge.ts    : slide 链式判定的纯逻辑核心（外部能力经 SlideJudgeDeps 注入）
 *    - tapJudge.ts      : tap 命中检索 / touch 逐帧判定的纯逻辑核心（外部能力经 TapHitEnv /
 *                         TouchJudgeEnv 注入；与完整版 src/systems/tapJudge.ts 同一份实现）
 *    Order only affects readability; all are in scope before the components run. */
const SHARED_FILES = [
  'shared/gameplaySpec.ts',
  'shared/chartSchema.ts',
  'shared/demoCharts.ts',
  'shared/beatTime.ts',
  'shared/easing.ts',
  'shared/layers.ts',
  'shared/triggers.ts',
  'shared/slideJudge.ts',
  'shared/tapJudge.ts',
  'shared/inputTimeline.ts',
  'shared/urlPath.ts',
  'shared/perspective2d.ts',
  'shared/colors.ts',
  'shared/timingBarMath.ts',
  /* 与完整版共用同一份无感全屏判定/监听器实现；Lite 侧只注入平台标记并调用。 */
  'utils/fullscreen.ts',
  'formats/expression.ts',
  'formats/lc1.ts',
  'formats/lms1.ts',
  'shared/canvas2dPrimitives.ts',
];
let sharedFragment = '';
for (const f of SHARED_FILES) {
  const raw = fs.readFileSync(path.join(root, 'src', f), 'utf8');
  let frag;
  if (f === 'utils/fullscreen.ts') {
    /* 完整版 TS（const / ?? / ?.）不能由 esbuild 降到 ES5；先剥 export，
     * 再和 NeonSynth 片段一样交给 TS emitter，保持两版共用同一份实现。 */
    frag = ts.transpileModule(raw.replace(/export\s+/g, ''), {
      compilerOptions: {
        target: ts.ScriptTarget.ES5,
        module: ts.ModuleKind.None,
        removeComments: true,
      },
    }).outputText;
  } else {
    const res = await transform(raw, { loader: 'ts', target: ['es5'] });
    frag = res.code.replace(/export\s+/g, '');
  }
  /* Format modules use ES imports in the full app; in the shared Lite scope
   * they are already concatenated in dependency order. */
  if (f.indexOf('formats/') === 0) frag = frag.replace(/^\s*import[^;]*;\s*$/gm, '');
  if (/\bexport\b/.test(frag)) {
    throw new Error('shared module still contained `export` after stripping: ' + f);
  }
  sharedFragment += '\n/* ===== shared: ' + f + ' ===== */\n' + frag + '\n';
}

/* 0b. Built-in LC1/LMS1 data — one chart and one score per track directory.
 *     Author comments stay in the checked-in sources; the product embeds only
 *     data lines. Both formats are decoded at runtime by the ES3 modules. */
const BUILTIN_TRACKS = ['neon-cyberspace', 'nebula-drift', 'cinder-to-crystal'];
function stripFormatComments(text, magic, keepMagic) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.charAt(0) === '#') {
      if (i === 0 && keepMagic) out.push(line);
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}
function readBuiltinText(id, file) {
  return fs.readFileSync(path.join(root, 'src', 'data', 'builtin', id, file), 'utf8');
}
const chartText = BUILTIN_TRACKS.map((id, i) =>
  stripFormatComments(readBuiltinText(id, 'chart.lc1'), '#LC1', i === 0)).join('\n');
const tutorialScoreText = stripFormatComments(
  fs.readFileSync(path.join(root, 'src', 'data', 'system-scores', 'tutorial.lms1'), 'utf8'),
  '#LMS1', false);
const scoreText = [
  ...BUILTIN_TRACKS.map((id, i) =>
    stripFormatComments(readBuiltinText(id, 'score.lms1'), '#LMS1', i === 0)),
  tutorialScoreText,
].join('\n');
const fallbackScoreText = stripFormatComments(
  fs.readFileSync(path.join(root, 'src', 'data', 'system-scores', 'fallback.lms1'), 'utf8'),
  '#LMS1', true);
if (!chartText || !scoreText || !fallbackScoreText || !tutorialScoreText) {
  throw new Error('Built-in LC1/LMS1 data sources are empty');
}
const jsString = function (s) { return JSON.stringify(s).replace(/</g, '\\u003c'); };
/* The Tutorial chart is generated from TS at build time, not decoded from LC1.
 * Evaluate the builder in Node once and inline plain JSON so Lite stays ES3-safe
 * and does not need to run modern JS (flatMap/spread/optional fields) at load. */
const tutorialBuild = await build({
  entryPoints: [path.join(root, 'src', 'tutorial', 'tutorialChart.ts')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  target: ['node18'],
  legalComments: 'none',
});
const tutorialModule = { exports: {} };
new Function('module', 'exports', tutorialBuild.outputFiles[0].text)(
  tutorialModule, tutorialModule.exports);
const tutorialChart = tutorialModule.exports.createTutorialChart();
if (!tutorialChart || !tutorialChart.notes || tutorialChart.notes.length === 0) {
  throw new Error('Tutorial chart generation returned no notes');
}
const liteMeta = {
  version: (rootPkg.version || '0.0.0') + versionSuffix,
  esbuild: depVersions.esbuild || '',
  typescript: depVersions.typescript || '',
};
/* Lite 平台标记（通用）：由 --lite-platform=<name> 显式指定，不再依赖 --no-editor，
 * 因为带 UGC 的平台构建要保留编辑器入口。缺省仍兼容旧推导（VITE_PLATFORM / --no-editor）。 */
const litePlatformArg = argv.find((a) => a.startsWith('--lite-platform='));
const litePlatform = litePlatformArg
  ? litePlatformArg.slice('--lite-platform='.length)
  : ((process.env.VITE_PLATFORM === 'toy' || argv.includes('--no-editor')) ? 'toy' : 'web');
const chartFragment =
  'window.__LITE_META__=' + JSON.stringify(liteMeta) + ';\n' +
  'window.__LITE_PLATFORM__=' + JSON.stringify(litePlatform) + ';\n' +
  (fullToyId ? ('window.__LITE_FULL_TOY_ID__=' + JSON.stringify(fullToyId) + ';\n') : '') +
  (hostGlobal ? ('window.__PLATFORM_HOST__=window[' + JSON.stringify(hostGlobal) + '];\n') : '') +
  (noSwitchFull ? 'window.__LITE_HIDE_SWITCH_FULL__=true;\n' : '') +
  'window.__LITE_CHART_TEXT__=' + jsString(chartText) + ';\n' +
  'window.LiteChartData=decodeLc1(window.__LITE_CHART_TEXT__);\n' +
  'window.LiteTutorialChart=' + jsString(tutorialChart) + ';\n' +
  'window.__LITE_SCORE_TEXT__=' + jsString(scoreText) + ';\n' +
  'window.__LITE_FALLBACK_TEXT__=' + jsString(fallbackScoreText) + ';\n';

/* 0c. NeonSynth Lite subset — only the score scheduler + chiptune voices. The
 *     full Soundbank, instruments and effects must not be pulled into Lite. */
const neonBuild = await build({
  entryPoints: [path.join(root, 'scripts', 'lite-neonsynth-entry.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'NeonLite',
  platform: 'browser',
  target: ['es2015'],
  legalComments: 'none',
});
let neonFragment = neonBuild.outputFiles[0].text;
if (!neonFragment) throw new Error('empty NeonSynth Lite bundle');
/* esbuild cannot lower const/let/default params to ES5; run the bundled
 * fragment through TypeScript's ES5 emitter before it enters the Lite IIFE. */
neonFragment = ts.transpileModule(neonFragment, {
  compilerOptions: {
    target: ts.ScriptTarget.ES5,
    module: ts.ModuleKind.None,
    downlevelIteration: true,
    removeComments: true,
  },
}).outputText;
/* Guard: Lite must stay chiptune-only. Pulling the full Soundbank by accident
 * would drag in instruments/convolution effects and double the bundle. */
if (/createConvolver|createMasterEffectsChain|INSTRUMENT_LIBRARY/.test(neonFragment)) {
  throw new Error('NeonSynth Lite bundle pulled in the full Soundbank');
}
/* Guard: this subset is evaluated at page load. ES6 Map/Set would throw
 * immediately in IE9 / early WebKit, where Web Audio is unavailable and the
 * entire subset is never used. Keep caches/listeners on plain ES5 objects. */
if (/\bnew (Map|Set)\b/.test(neonFragment)) {
  throw new Error('NeonSynth Lite bundle uses Map/Set and is not IE9-safe');
}
/* Only evaluate the subset when Web Audio exists. Keep it inside a real
 * function scope: an `if` block gets flattened by the final minifier and the
 * module init (Object.defineProperty export getters) would still run in IE9.
 * Returning early keeps that init completely unevaluated on old browsers. */
const neonGuarded =
  'var NeonLite = (function(){\n' +
  'if (typeof window === "undefined" || !(window.AudioContext || window.webkitAudioContext)) return;\n' +
  neonFragment +
  '\nreturn NeonLite;\n' +
  '})();\n';

/* 1. Concatenate component files in order (numeric prefixes guarantee order). */
const files = fs.readdirSync(COMP_DIR).filter((f) => f.endsWith('.js')).sort();
if (files.length === 0) throw new Error('no component files found in ' + COMP_DIR);
let bundle =
  '/* ===== shared modules (single source of truth) ===== */\n' +
  sharedFragment +
  '\n/* ===== Lite chart data (no Web Audio required) ===== */\n' +
  chartFragment +
  '\n/* ===== NeonSynth Lite (scores + chiptune only) ===== */\n' +
  neonGuarded +
  '\n';
for (const f of files) {
  /* 启动断点：把"最后开始执行的组件文件"记到 window，供页面里的哨兵报告 */
  const source = applyUgcMarkers(fs.readFileSync(path.join(COMP_DIR, f), 'utf8'), f);
  bundle += '\n/* ===== ' + f + ' ===== */\nwindow.__liteBootStep=' + JSON.stringify(f) + ';\n'
    + source;
}
/* IE9 / TheWorld 6 等目标内核没有 Map/Set/WeakMap/WeakSet。任何在主脚本
 * 求值阶段 new 这些内建都会直接中断启动（@ main-start），构建期拦下。 */
if (/\bnew (Map|Set|WeakMap|WeakSet)\b/.test(bundle)) {
  throw new Error('Lite bundle uses ES2015 collections and is not IE9-safe');
}
/* Shared scope: one IIFE for all components. __liteBooted = 整个 IIFE 跑完了。 */
const wrapped = '(function(){"use strict";window.__liteBootStep="main-start";' + bundle + '\nwindow.__liteBooted=1;})();';

/* 2. esbuild: ES5 + optional minify. Source is already ES5, so this is mostly
 *    a safety down-level + minify pass that guarantees no ES2015+ leaks. */
const jsOptions = {
  loader: 'js',
  target: ['es5'],
  legalComments: 'none',
};
if (debugLines) {
  /* Debug-only: keep identifier/syntax minification but preserve line breaks. */
  jsOptions.minifyIdentifiers = true;
  jsOptions.minifySyntax = true;
  jsOptions.minifyWhitespace = false;
} else {
  jsOptions.minify = minify;
}
const result = await transform(wrapped, jsOptions);
let appJs = result.code;
/* 保留字当属性名是 ES5 才放宽的写法，老 V8 / 早期 WebKit 会整段 SyntaxError
 * （页面渲染出来但脚本一行没跑）。改成方括号，对现代浏览器等价。 */
appJs = appJs
  .replace(/\.default\b/g, "['default']")
  .replace(/\.delete\b/g, "['delete']")
  .replace(/\.catch\b/g, "['catch']")
  .replace(/\.return\b/g, "['return']")
  /* `lines` mode keeps comments, so allow a comment between the opening
   * brace/comma and the reserved-word key. */
  .replace(/([{,]\s*(?:\/\*[\s\S]*?\*\/\s*)*)delete\s*:/g, "$1'delete':");
/* 护栏：源码再引入这类写法就直接构建失败，别等真机白屏 */
const leftover = appJs.match(/\.(delete|default|catch|return)\b|\{\s*(?:\/\*[\s\S]*?\*\/\s*)*delete\s*:/);
if (leftover) {
  throw new Error('lite bundle still has a reserved-word property access: ' + leftover[0]);
}
/* Guard against a literal </script> inside the bundle breaking the HTML. */
appJs = appJs.replace(/<\/script>/gi, '<\\/script>');

/* 禁用外链的构建不加载远程脚本：构建期抹掉 URL 字面量，
 * 运行期由 __NO_REMOTE_SCRIPTS__ 让 lamejs 候选列表为空。 */
if (noExternalLinks) {
  appJs =
    'window.__NO_REMOTE_SCRIPTS__=true;' +
    appJs
      .replace(/url\s*:\s*(['"])https?:\/\/[^'"]+\1/g, "url: ''")
      .replace(
        /https:\/\/cdn\.jsdelivr\.net\/npm\/lamejs@1\.2\.1\/lame\.min\.js|https:\/\/unpkg\.com\/lamejs@1\.2\.1\/lame\.min\.js/g,
        '',
      );
}

/* 3. Read styles.
 * ie9.css is now plain, standard CSS whose every rule is scoped to `.ie9`
 * (the class the head script in the template adds to <html> for IE9). It is
 * inlined unconditionally — no IE conditional comments anywhere in the build. */
const baseCssRaw = fs.readFileSync(path.join(STYLE_DIR, 'base.css'), 'utf8');
const ieCssRaw = fs.readFileSync(path.join(STYLE_DIR, 'ie9.css'), 'utf8');
const baseCss = await minifyCss(baseCssRaw);
const ieCss = await minifyCss(ieCssRaw);

/* 4. Inline into the template. */
let tpl = fs.readFileSync(TPL, 'utf8');
/* 压缩内联脚本 + 剥掉非占位符的 HTML 注释（结构说明性注释不进产物）。 */
tpl = await minifyInlineScripts(tpl);
tpl = tpl.replace(/<!--(?!LITE_).*?-->/gs, '');
const PLACEHOLDERS = [
  '<!--LITE_BASE_CSS-->',
  '<!--LITE_IE_CSS-->',
  '<!--LITE_APP_JS-->',
  '<!--LITE_PWA_MANIFEST-->',
  '<!--LITE_PWA_SW-->',
  '<!--LITE_SERVER-->',
  '<!--LITE_EDITOR_BUTTON-->',
  '<!--LITE_EDITOR_BUTTON_END-->',
  '<!--LITE_SKIN_IMPORT-->',
  '<!--LITE_SKIN_IMPORT_END-->',
  '<!--LITE_EDITOR_MODAL-->',
  '<!--LITE_EDITOR_MODAL_END-->',
];
for (const ph of PLACEHOLDERS) {
  if (!tpl.includes(ph)) throw new Error('template missing ' + ph + ' placeholder');
}

/* Optional blocks — kept here (not in the template) so one template can produce
 * both the default build and a platform build. */
const PWA_MANIFEST =
  '<!-- PWA manifest (relative so it works under a sub-path like /poluxis/lite/) -->\n' +
  '<link rel="manifest" href="../manifest.webmanifest">';
const PWA_SW =
  '<!-- Register the PWA service worker (relative path so it works under a sub-path like /poluxis/lite/) -->\n' +
  '<script type="module" src="../registerSW.js"></script>';
const SERVER_ROW =
  '<!-- Server connection (IE9-compatible, no persistence). Address = beatmaps dir. -->\n' +
  '      <div class="modal-row" style="-webkit-box-align:center;-webkit-align-items:center;align-items:center;">\n' +
  '        <label data-i18n="srvLabel" style="margin-right:8px;">服务器</label>\n' +
  '        <input type="text" id="srv-url" placeholder="https://host/beatmaps" spellcheck="false"\n' +
  '               style="-webkit-box-flex:1;-webkit-flex:1 1 auto;-ms-flex:1 1 auto;flex:1 1 auto;min-width:0;padding:6px 8px;background:#05070d;border:1px solid rgba(6,182,212,0.3);border-radius:6px;color:#e2e8f0;font-family:inherit;font-size:12px;">\n' +
  '        <button type="button" class="btn-tool" id="btn-srv-connect" data-i18n="srvConnect" style="margin-left:8px;">连接</button>\n' +
  '      </div>';

/* Replace with FUNCTIONS (not strings) so `$&`/`$'`/`$$` sequences inside the
 * minified JS / CSS are treated literally and never as replacement patterns. */
tpl = tpl.replace('<!--LITE_BASE_CSS-->', () => '<style>\n' + baseCss + '\n</style>');
tpl = tpl.replace('<!--LITE_IE_CSS-->', () => '<style>\n' + ieCss + '\n</style>');
tpl = tpl.replace('<!--LITE_APP_JS-->', () => '<script>\n' + appJs + '\n</script>');
tpl = tpl.replace('<!--LITE_PWA_MANIFEST-->', () => (enablePwa ? PWA_MANIFEST : ''));
tpl = tpl.replace('<!--LITE_PWA_SW-->', () => (enablePwa ? PWA_SW : ''));
tpl = tpl.replace('<!--LITE_SERVER-->', () => (enableServer ? SERVER_ROW : ''));
tpl = tpl.replace(
  /<!--LITE_EDITOR_BUTTON-->([\s\S]*?)<!--LITE_EDITOR_BUTTON_END-->/,
  (_match, inner) => (enableEditor ? inner : ''),
);
tpl = tpl.replace(
  /<!--LITE_SKIN_IMPORT-->([\s\S]*?)<!--LITE_SKIN_IMPORT_END-->/,
  (_match, inner) => (noUgc ? '' : inner),
);
tpl = tpl.replace(
  /<!--LITE_EDITOR_MODAL-->([\s\S]*?)<!--LITE_EDITOR_MODAL_END-->/,
  (_match, inner) => (noUgc ? '' : inner),
);

/* 禁用外链的构建：移除关于页里的 GitHub / License 跳转。 */
if (noExternalLinks) {
  tpl = tpl.replace(/<a\b[^>]*href="https:\/\/github\.com\/[^"]*"[^>]*>[\s\S]*?<\/a>/g, '');
}

/* Strip any remaining HTML comments (e.g. the ones baked into the PWA / server
 * row strings) so the product carries none. */
tpl = tpl.replace(/<!--.*?-->/gs, '');

/* no-ugc 硬卡口：产物中不得残留任何 UGC 入口或配套 JS。 */
if (noUgc) {
  const ugcMarkers = [
    'id="btn-editor"', 'id="editor-modal"', 'id="editor-textarea"', 'id="editor-file"',
    'id="set-skin-import"', 'id="skin-import-file"', 'LITE_UGC_BEGIN', 'LITE_UGC_END',
  ];
  const survivors = ugcMarkers.filter((m) => tpl.indexOf(m) >= 0 || appJs.indexOf(m) >= 0);
  if (survivors.length) {
    throw new Error('no-ugc build still contains UGC entries: ' + survivors.join(', '));
  }
}

fs.writeFileSync(OUT, tpl);

const kb = (s) => (Buffer.byteLength(s, 'utf8') / 1024).toFixed(1) + ' KB';
console.log('build:lite complete');
console.log('  out : ' + path.relative(root, OUT));
console.log('  js  : ' + kb(appJs) + (debugLines ? ' (debug lines)' : (minify ? ' (minified)' : ' (unminified)')));
console.log('  css : ' + kb(baseCss) + ' + ' + kb(ieCss) + ' (IE9, scoped)');
console.log('  pwa : ' + (enablePwa ? 'on' : 'off') + ' | server row: ' + (enableServer ? 'on' : 'off')
  + ' | editor: ' + (enableEditor ? 'on' : 'off')
  + ' | external: ' + (noExternalLinks ? 'off' : 'on')
  + ' | ugc: ' + (noUgc ? 'off' : 'on'));
