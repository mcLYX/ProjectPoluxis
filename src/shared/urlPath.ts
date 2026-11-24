/**
 * URL 路径/URL 字符串的 UTF-8 percent-encoding，ES5 兼容且幂等。
 *
 * 背景：日文目录名以原始 Unicode 交给 fetch/XHR/img.src 时，编码权在浏览器。
 * 现代浏览器按 UTF-8 序列化，但旧 IE / 某些区域设置会按系统 ANSI 代码页序列化，
 * 服务端按 UTF-8 解码后就 404。所有相对资源路径在进入 URL 边界前统一走这里。
 *
 * 保留：
 * - `/` 路径分隔符
 * - scheme/authority（`http://host`、`//host`）原样
 * - 已经合法的 `%XX` 转义（幂等）
 * - 查询串/片元里的常见 URL 分隔符 `? # & = + / : ; , $ @`
 *
 * 编码：
 * - 路径段的非 ASCII、空格、`?`、`#` 等（按 UTF-8）
 *
 * 注意：本文件会被引擎内联进 Lite 单文件构建（esbuild target=es5），
 * 只能用 var / function，不能用 const / let / 箭头函数。
 */

var URL_UNRESERVED = /[A-Za-z0-9\-_.!~*'()]/;

function urlIsPercentEscape(s: string, i: number): boolean {
  return s.charAt(i) === '%'
    && /[0-9A-Fa-f]/.test(s.charAt(i + 1))
    && /[0-9A-Fa-f]/.test(s.charAt(i + 2));
}

function urlEncodeSegment(seg: string, queryMode: boolean): string {
  var out = '';
  var i = 0;
  var ch;
  var code;
  var low;
  for (i = 0; i < seg.length; i++) {
    ch = seg.charAt(i);
    if (urlIsPercentEscape(seg, i)) {
      out += seg.slice(i, i + 3);
      i += 2;
      continue;
    }
    if (URL_UNRESERVED.test(ch)) {
      out += ch;
      continue;
    }
    if (queryMode && '?&=+/:;,$@#'.indexOf(ch) >= 0) {
      out += ch;
      continue;
    }
    /* 保留代理对，避免把 emoji 之类的非 BMP 字符拆成两个孤立代理再编码。 */
    code = seg.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < seg.length) {
      low = seg.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        out += encodeURIComponent(seg.slice(i, i + 2));
        i += 2;
        continue;
      }
    }
    out += encodeURIComponent(ch);
  }
  return out;
}

export function encodeUrlPath(value: string): string {
  if (!value) return value;
  var s = String(value);
  var prefix = '';
  var rest = s;
  var schemeAt = s.indexOf('://');
  if (schemeAt >= 0) {
    prefix = s.slice(0, schemeAt + 3);
    rest = s.slice(prefix.length);
  } else if (s.slice(0, 2) === '//') {
    prefix = '//';
    rest = s.slice(2);
  }

  var authorityEnd = rest.length;
  var i;
  for (i = 0; i < rest.length; i++) {
    var ach = rest.charAt(i);
    if (ach === '/' || ach === '?' || ach === '#') { authorityEnd = i; break; }
  }
  var authority = rest.slice(0, authorityEnd);
  var tail = rest.slice(authorityEnd);

  var split = tail.length;
  for (i = 0; i < tail.length; i++) {
    var tch = tail.charAt(i);
    if (tch === '?' || tch === '#') { split = i; break; }
  }
  var pathPart = tail.slice(0, split);
  var queryPart = tail.slice(split);

  var encodedPath = pathPart.split('/').map(function (seg) {
    return urlEncodeSegment(seg, false);
  }).join('/');
  var encodedQuery = queryPart ? urlEncodeSegment(queryPart, true) : '';
  return prefix + authority + encodedPath + encodedQuery;
}
