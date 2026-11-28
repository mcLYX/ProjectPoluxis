/* ES5 兜底，必须排在所有组件之前（下面的 I18N 就用到了 Object.assign）。 */

if (!Object.assign) {
  Object.assign = function (target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  };
}

/* Android 2.3 没有 console 对象：一句 console.warn 就能打断异步回调链（清单加载失败 →
 * buildMenu 不再执行 → 卡片全空），所以补空实现。 */
(function () {
  var c = typeof window.console !== 'undefined' ? window.console : null;
  if (!c) { c = {}; window.console = c; }
  var names = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
  for (var i = 0; i < names.length; i++) {
    if (typeof c[names[i]] !== 'function') c[names[i]] = function () {};
  }
})();

/* ES5 方法兜底：esbuild 只降语法不补 API。只补打包范围内实际用到的
 * （shared 模块用到 Array.isArray / map / forEach / trim / indexOf）。 */
if (!Array.isArray) {
  Array.isArray = function (o) { return Object.prototype.toString.call(o) === '[object Array]'; };
}
if (!Array.prototype.indexOf) {
  Array.prototype.indexOf = function (item, from) {
    for (var i = from || 0; i < this.length; i++) if (this[i] === item) return i;
    return -1;
  };
}
if (!Array.prototype.forEach) {
  Array.prototype.forEach = function (fn, thisArg) {
    for (var i = 0; i < this.length; i++) fn.call(thisArg, this[i], i, this);
  };
}
if (!Array.prototype.map) {
  Array.prototype.map = function (fn, thisArg) {
    var out = [];
    for (var i = 0; i < this.length; i++) out.push(fn.call(thisArg, this[i], i, this));
    return out;
  };
}
if (!Array.prototype.filter) {
  Array.prototype.filter = function (fn, thisArg) {
    var out = [];
    for (var i = 0; i < this.length; i++) if (fn.call(thisArg, this[i], i, this)) out.push(this[i]);
    return out;
  };
}
if (!String.prototype.trim) {
  String.prototype.trim = function () { return this.replace(/^\s+|\s+$/g, ''); };
}
if (!Date.now) {
  Date.now = function () { return new Date().getTime(); };
}

/* className 工具：Android 2.3 / 老 WebKit 没有 classList，且给 DOM 原型注入访问器
 * 不可靠（defineProperty 直接抛 TypeError，__defineGetter__ 也可能被拒）。 */
function hasClass(el, cls) {
  if (!el || typeof el.className !== 'string') return false;
  return (' ' + el.className.replace(/\s+/g, ' ').replace(/^\s|\s$/g, '') + ' ').indexOf(' ' + cls + ' ') >= 0;
}
function addClass(el, cls) {
  if (!el || hasClass(el, cls)) return;
  el.className = el.className ? el.className + ' ' + cls : cls;
}
function removeClass(el, cls) {
  if (!el || typeof el.className !== 'string' || !el.className) return;
  var parts = el.className.replace(/^\s+|\s+$/g, '').split(/\s+/);
  var out = '';
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] && parts[i] !== cls) out += (out ? ' ' : '') + parts[i];
  }
  el.className = out;
}

if (!Object.keys) {
  Object.keys = function (obj) {
    var out = [];
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) out.push(k);
    return out;
  };
}
if (!Function.prototype.bind) {
  Function.prototype.bind = function (thisArg) {
    var fn = this;
    var pre = Array.prototype.slice.call(arguments, 1);
    return function () {
      return fn.apply(thisArg, pre.concat(Array.prototype.slice.call(arguments)));
    };
  };
}
if (!Array.prototype.some) {
  Array.prototype.some = function (fn, thisArg) {
    for (var i = 0; i < this.length; i++) if (fn.call(thisArg, this[i], i, this)) return true;
    return false;
  };
}
if (!Array.prototype.every) {
  Array.prototype.every = function (fn, thisArg) {
    for (var i = 0; i < this.length; i++) if (!fn.call(thisArg, this[i], i, this)) return false;
    return true;
  };
}

/* Safari 2 predates Selectors API but has getElementsByTagName. Lite only uses
 * simple id / class / tag / [attr] selectors; a tiny matcher avoids pulling in
 * a full selector engine. */
(function () {
  if (document.querySelector && document.querySelectorAll) return;
  function classHit(el, cls) {
    return (' ' + String(el.className || '').replace(/\s+/g, ' ') + ' ').indexOf(' ' + cls + ' ') >= 0;
  }
  function matchPart(el, part) {
    var i;
    if (!part) return false;
    if (part.charAt(0) === '#') return el.id === part.slice(1);
    if (part.charAt(0) === '.') return classHit(el, part.slice(1));
    if (part.charAt(0) === '[') {
      var name = part.slice(1, part.length - 1).split('=')[0];
      return !!(el.getAttribute && el.getAttribute(name) !== null);
    }
    var tag = part.toLowerCase();
    if (tag.indexOf('.') >= 0) {
      var bits = tag.split('.');
      return String(el.nodeName || '').toLowerCase() === bits[0] && classHit(el, bits[1]);
    }
    return String(el.nodeName || '').toLowerCase() === tag;
  }
  function matchesChain(el, parts, root) {
    if (!matchPart(el, parts[parts.length - 1])) return false;
    var pi = parts.length - 2;
    var node = el.parentNode;
    while (pi >= 0 && node && node !== root) {
      if (matchPart(node, parts[pi])) pi--;
      node = node.parentNode;
    }
    return pi < 0;
  }
  function collect(root, selector) {
    var parts = String(selector || '').replace(/^\s+|\s+$/g, '').split(/\s+/);
    if (!parts.length || !parts[0]) return [];
    var all = root.getElementsByTagName ? root.getElementsByTagName('*') : [];
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (matchesChain(all[i], parts, root)) out.push(all[i]);
    }
    return out;
  }
  function install(proto) {
    if (!proto) return;
    if (!proto.querySelector) proto.querySelector = function (sel) { var r = collect(this, sel); return r.length ? r[0] : null; };
    if (!proto.querySelectorAll) proto.querySelectorAll = function (sel) { return collect(this, sel); };
  }
  install(window.Document && Document.prototype);
  install(window.Element && Element.prototype);
  if (!document.querySelector) document.querySelector = function (sel) { var r = collect(document, sel); return r.length ? r[0] : null; };
  if (!document.querySelectorAll) document.querySelectorAll = function (sel) { return collect(document, sel); };
})();

/* Chrome 1 等老引擎没有原生 JSON（Chrome 1 就是卡在这一步）。手写解析而非 eval：
 * 清单来自远端，不能被当代码执行。 */
(function () {
  var g = window;
  if (g.JSON && typeof g.JSON.parse === 'function' && typeof g.JSON.stringify === 'function') return;

  function parse(source) {
    var at = 0;
    var ch = ' ';
    function error(m) { throw new SyntaxError('JSON.parse: ' + m + ' (at ' + at + ')'); }
    function next(c) {
      if (c && c !== ch) error('expected ' + c + ' instead of ' + ch);
      ch = source.charAt(at);
      at += 1;
      return ch;
    }
    function white() { while (ch && ch <= ' ') next(); }
    function string() {
      var s = '';
      if (ch !== '"') error('bad string');
      while (next()) {
        if (ch === '"') { next(); return s; }
        if (ch === '\\') {
          next();
          if (ch === 'u') {
            var hex = 0;
            for (var i = 0; i < 4; i++) {
              var d = parseInt(next(), 16);
              if (!isFinite(d)) error('bad unicode escape');
              hex = hex * 16 + d;
            }
            s += String.fromCharCode(hex);
          } else if (ch === 'b') s += '\b';
          else if (ch === 'f') s += '\f';
          else if (ch === 'n') s += '\n';
          else if (ch === 'r') s += '\r';
          else if (ch === 't') s += '\t';
          else if (ch === '"' || ch === '\\' || ch === '/') s += ch;
          else error('bad escape');
        } else if (ch < ' ') error('control character in string');
        else s += ch;
      }
      error('unterminated string');
    }
    function number() {
      var s = '';
      if (ch === '-') { s = '-'; next(); }
      if (ch < '0' || ch > '9') error('bad number');
      while (ch >= '0' && ch <= '9') { s += ch; next(); }
      if (ch === '.') {
        s += '.';
        while (next() && ch >= '0' && ch <= '9') s += ch;
      }
      if (ch === 'e' || ch === 'E') {
        s += ch;
        next();
        if (ch === '-' || ch === '+') { s += ch; next(); }
        while (ch >= '0' && ch <= '9') { s += ch; next(); }
      }
      var n = +s;
      if (!isFinite(n)) error('bad number');
      return n;
    }
    function word() {
      if (source.substr(at - 1, 4) === 'true') { at += 3; next(); return true; }
      if (source.substr(at - 1, 5) === 'false') { at += 4; next(); return false; }
      if (source.substr(at - 1, 4) === 'null') { at += 3; next(); return null; }
      error('unexpected token');
    }
    function array() {
      var a = [];
      next('[');
      white();
      if (ch === ']') { next(']'); return a; }
      while (ch) {
        a.push(value());
        white();
        if (ch === ']') { next(']'); return a; }
        next(',');
        white();
      }
      error('bad array');
    }
    function object() {
      var o = {};
      next('{');
      white();
      if (ch === '}') { next('}'); return o; }
      while (ch) {
        var k = string();
        white();
        next(':');
        o[k] = value();
        white();
        if (ch === '}') { next('}'); return o; }
        next(',');
        white();
      }
      error('bad object');
    }
    function value() {
      white();
      if (ch === '{') return object();
      if (ch === '[') return array();
      if (ch === '"') return string();
      if (ch === '-' || (ch >= '0' && ch <= '9')) return number();
      return word();
    }
    var result = value();
    white();
    if (ch) error('unexpected trailing character');
    return result;
  }

  function stringify(value, replacer, space) {
    var gap = '';
    if (typeof space === 'number') {
      for (var n = 0; n < space; n++) gap += ' ';
    } else if (typeof space === 'string') {
      gap = space;
    }
    function pad(depth) {
      var s = '';
      for (var i = 0; i < depth; i++) s += gap;
      return s;
    }
    function quote(s) {
      var out = '"';
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        var code = s.charCodeAt(i);
        if (c === '"') out += '\\"';
        else if (c === '\\') out += '\\\\';
        else if (c === '\b') out += '\\b';
        else if (c === '\f') out += '\\f';
        else if (c === '\n') out += '\\n';
        else if (c === '\r') out += '\\r';
        else if (c === '\t') out += '\\t';
        else if (code < 32) out += '\\u' + ('0000' + code.toString(16)).slice(-4);
        else out += c;
      }
      return out + '"';
    }
    function walk(key, holder, depth) {
      var v = holder[key];
      if (v && typeof v === 'object' && typeof v.toJSON === 'function') v = v.toJSON(key);
      if (typeof replacer === 'function') v = replacer.call(holder, key, v);
      if (v === null) return 'null';
      if (typeof v === 'string') return quote(v);
      if (typeof v === 'number') return isFinite(v) ? String(v) : 'null';
      if (typeof v === 'boolean') return v ? 'true' : 'false';
      if (typeof v !== 'object') return undefined;
      var i, parts = [], sep = gap ? ': ' : ':';
      if (Object.prototype.toString.call(v) === '[object Array]') {
        for (i = 0; i < v.length; i++) {
          var item = walk(String(i), v, depth + 1);
          parts.push(item === undefined ? 'null' : item);
        }
        if (!parts.length) return '[]';
        if (!gap) return '[' + parts.join(',') + ']';
        return '[\n' + pad(depth + 1) + parts.join(',\n' + pad(depth + 1)) + '\n' + pad(depth) + ']';
      }
      for (var k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
        var sv = walk(k, v, depth + 1);
        if (sv !== undefined) parts.push(quote(k) + sep + sv);
      }
      if (!parts.length) return '{}';
      if (!gap) return '{' + parts.join(',') + '}';
      return '{\n' + pad(depth + 1) + parts.join(',\n' + pad(depth + 1)) + '\n' + pad(depth) + '}';
    }
    return walk('', { '': value }, 0);
  }

  g.JSON = { parse: parse, stringify: stringify };
})();
