/** Shared helpers for LC1/LMS1 text formats. ES3-compatible. */
var LC_EASING = [
  'linear', 'sine-in', 'sine-out', 'sine-io',
  'xiyo', 'xoyi', 'xsine-in', 'xsine-out', 'ysine-in', 'ysine-out',
];

export function cdUnesc(s: string): string {
  if (s === '-' || s === undefined || s === null) return '';
  return String(s).replace(/\\p/g, '|').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}

export function cdNum(s: any): number {
  if (s === '-' || s === undefined || s === null || s === '') return 0;
  /* `=value` preserves a float that cannot be represented by q(int/100). */
  if (typeof s === 'string' && s.charAt(0) === '=') s = s.slice(1);
  var n = parseFloat(s);
  return isFinite(n) ? n : 0;
}

export function cdQ(s: any): number {
  if (typeof s === 'string' && s.charAt(0) === '=') return cdNum(s);
  return cdNum(s) / 100;
}

export function cdOpt(s: any): number | undefined {
  if (s === '-' || s === undefined || s === null || s === '') return undefined;
  return cdQ(s);
}

export function cdColor(palette: string[], s: any): string | undefined {
  if (s === '-' || s === undefined || s === null || s === '') return undefined;
  if (typeof s === 'string' && s.charAt(0) === '#') return cdUnesc(s);
  if (!palette) return undefined;
  var n = parseInt(s, 10);
  return palette[n] || undefined;
}

export function cdEase(s: any): string | undefined {
  if (s === '-' || s === undefined || s === null || s === '') return undefined;
  var n = parseInt(s, 10);
  return LC_EASING[n] || undefined;
}

export function cdFlags(s: any): any {
  var f = parseInt(s, 10);
  if (!isFinite(f)) f = 0;
  var out: any = {};
  if (f & 1) out.fake = true;
  if (f & 2) out.noScore = true;
  if (f & 4) out.hit = true;
  return out;
}

/* Tiny arithmetic expression parser for hand-written LC1 generators.
 * Supports + - * / % ^, comparisons, ?:, parentheses, constants PI/TAU/E and
 * common math functions. Deliberately no eval / Function in the Lite build. */
function cdExprTokens(src: string): any[] {
  var out: any[] = [];
  var i = 0;
  while (i < src.length) {
    var ch = src.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }
    var m: any;
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      m = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) break;
      out.push(['num', parseFloat(m[0])]);
      i += m[0].length;
      continue;
    }
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_') {
      m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      out.push(['id', m[0]]);
      i += m[0].length;
      continue;
    }
    var two = src.substr(i, 2);
    if (two === '<=' || two === '>=' || two === '==' || two === '!=') {
      out.push(['op', two]); i += 2; continue;
    }
    out.push(['op', ch]);
    i++;
  }
  out.push(['end', '']);
  return out;
}

function cdExprPeek(p: any[], s: any): any { return p[s.i] || ['end', '']; }
function cdExprEat(p: any[], s: any, token: string): boolean {
  if (cdExprPeek(p, s)[1] === token) { s.i++; return true; }
  return false;
}

function cdExprParseTernary(p: any[], s: any, env: any): number {
  var cond = cdExprParseCompare(p, s, env);
  if (!cdExprEat(p, s, '?')) return cond;
  var yes = cdExprParseTernary(p, s, env);
  if (!cdExprEat(p, s, ':')) return yes;
  var no = cdExprParseTernary(p, s, env);
  return cond ? yes : no;
}

function cdExprParseCompare(p: any[], s: any, env: any): number {
  var a = cdExprParseAdd(p, s, env);
  while (true) {
    var op = cdExprPeek(p, s)[1];
    if (op !== '<' && op !== '<=' && op !== '>' && op !== '>=' && op !== '==' && op !== '!=') break;
    s.i++;
    var b = cdExprParseAdd(p, s, env);
    if (op === '<') a = a < b ? 1 : 0;
    else if (op === '<=') a = a <= b ? 1 : 0;
    else if (op === '>') a = a > b ? 1 : 0;
    else if (op === '>=') a = a >= b ? 1 : 0;
    else if (op === '==') a = a === b ? 1 : 0;
    else a = a !== b ? 1 : 0;
  }
  return a;
}

function cdExprParseAdd(p: any[], s: any, env: any): number {
  var a = cdExprParseMul(p, s, env);
  while (true) {
    var op = cdExprPeek(p, s)[1];
    if (op !== '+' && op !== '-') break;
    s.i++;
    var b = cdExprParseMul(p, s, env);
    a = op === '+' ? a + b : a - b;
  }
  return a;
}

function cdExprParseMul(p: any[], s: any, env: any): number {
  var a = cdExprParsePower(p, s, env);
  while (true) {
    var op = cdExprPeek(p, s)[1];
    if (op !== '*' && op !== '/' && op !== '%') break;
    s.i++;
    var b = cdExprParsePower(p, s, env);
    if (op === '*') a = a * b;
    else if (op === '/') a = b === 0 ? 0 : a / b;
    else a = b === 0 ? 0 : a % b;
  }
  return a;
}

function cdExprParsePower(p: any[], s: any, env: any): number {
  var a = cdExprParseUnary(p, s, env);
  if (cdExprEat(p, s, '^')) return Math.pow(a, cdExprParsePower(p, s, env));
  return a;
}

function cdExprParseUnary(p: any[], s: any, env: any): number {
  if (cdExprEat(p, s, '+')) return cdExprParseUnary(p, s, env);
  if (cdExprEat(p, s, '-')) return -cdExprParseUnary(p, s, env);
  if (cdExprEat(p, s, '!')) return cdExprParseUnary(p, s, env) ? 0 : 1;
  return cdExprParsePrimary(p, s, env);
}

function cdExprParsePrimary(p: any[], s: any, env: any): number {
  var t = cdExprPeek(p, s);
  s.i++;
  if (t[0] === 'num') return t[1];
  if (t[1] === '(') {
    var v = cdExprParseTernary(p, s, env);
    if (cdExprPeek(p, s)[1] === ')') s.i++;
    return v;
  }
  if (t[0] !== 'id') return 0;
  var name = String(t[1]).toLowerCase();
  if (cdExprPeek(p, s)[1] === '(') {
    s.i++;
    var args: number[] = [];
    while (cdExprPeek(p, s)[1] !== ')' && cdExprPeek(p, s)[0] !== 'end') {
      args.push(cdExprParseTernary(p, s, env));
      if (!cdExprEat(p, s, ',')) break;
    }
    if (cdExprPeek(p, s)[1] === ')') s.i++;
    var a = args[0] || 0, b = args[1] || 0, c = args[2] || 0;
    if (name === 'abs') return Math.abs(a);
    if (name === 'floor') return Math.floor(a);
    if (name === 'ceil') return Math.ceil(a);
    if (name === 'round') return Math.round(a);
    if (name === 'sqrt') return Math.sqrt(Math.max(0, a));
    if (name === 'sin') return Math.sin(a);
    if (name === 'cos') return Math.cos(a);
    if (name === 'tan') return Math.tan(a);
    if (name === 'min') return Math.min(a, b, c);
    if (name === 'max') return Math.max(a, b, c);
    if (name === 'pow') return Math.pow(a, b);
    if (name === 'clamp') return Math.max(b, Math.min(c, a));
    if (name === 'lerp') return a + (b - a) * c;
    return 0;
  }
  if (name === 'pi') return Math.PI;
  if (name === 'tau') return Math.PI * 2;
  if (name === 'e') return Math.E;
  var ev = env ? env[name] : 0;
  return isFinite(ev) ? ev : 0;
}

export function cdEval(src: any, env: any): number {
  if (src === undefined || src === null || src === '' || src === '-') return 0;
  var p = cdExprTokens(String(src));
  var state = { i: 0 };
  var v = cdExprParseTernary(p, state, env || {});
  return isFinite(v) ? v : 0;
}

export function cdScaled(v: number): number { return Math.round(v * 100); }

export function cdExprValue(src: any, env: any, fallback: number): number {
  if (src === '-' || src === undefined || src === null || src === '') return fallback;
  return cdEval(src, env);
}

export function cdExprOptional(src: any, env: any): number | undefined {
  if (src === '-' || src === undefined || src === null || src === '') return undefined;
  return cdEval(src, env);
}

/* Row normalization: trailing fields may be omitted, and `::` expands to the
 * number of default fields needed to reach the row's fixed width. Like IPv6,
 * fields before `::` stay left-aligned; fields after it stay right-aligned. */
var CD_ROW_WIDTH: any = {
  'N': 11, 'L': 9, 'B': 3, 'C': 13, 'P': 5,
  '@seq': 15, '@slide': 20, '@gen': 12, '@stack': 13,
  '@stair': 15, '@weave': 16, '@copy': 8, '@mirror': 11, '@map': 11,
  'M': 11, 'S': 7, 'n': 7, '@arp': 9, 'T': 5, 'A': 7, 'a': 7,
};

function cdRowWidth(raw: any[]): number {
  var op = raw.length ? raw[0] : '';
  if (op === 'E' || op === 'EL') {
    var kind = op === 'E' ? raw[2] : raw[3];
    var normal = 9;
    if (kind === 'sp') normal = 7;
    else if (kind === 'bg') normal = 7;
    else if (kind === 'nc') normal = 6;
    else if (kind === 'of') normal = 8;
    return op === 'EL' ? normal + 1 : normal;
  }
  return CD_ROW_WIDTH[op] || raw.length;
}

export function cdNormalizeRow(line: string): any[] {
  var raw = line.split('|');
  var op = raw.length ? raw[0] : '';
  /* Embedded `value::next` is only safe on numeric/generator rows; text in
   * C/S/E rows may legitimately contain `::`. */
  var allowEmbedded = op === 'N' || op === 'B' || op === 'L' || op.charAt(0) === '@';
  if (allowEmbedded) {
    for (var r = 0; r < raw.length; r++) {
      var at = raw[r].indexOf('::');
      if (at < 0) continue;
      var left = raw[r].slice(0, at);
      var right = raw[r].slice(at + 2);
      var split: any[] = [];
      if (left !== '') split.push(left);
      split.push('::');
      if (right !== '') split.push(right);
      (raw as any).splice.apply(raw, [r, 1].concat(split));
      break;
    }
  }
  var expected = cdRowWidth(raw);
  var dd = -1;
  for (var d = 0; d < raw.length; d++) {
    if (raw[d] === '::') { dd = d; break; }
  }
  if (dd >= 0) {
    var before = raw.slice(0, dd);
    var after = raw.slice(dd + 1);
    var missing = expected - before.length - after.length;
    if (missing < 0) return before.concat(after);
    var out = before;
    for (var f = 0; f < missing; f++) out.push('-');
    return out.concat(after);
  }
  if (raw.length < expected) {
    for (var t = raw.length; t < expected; t++) raw.push('-');
  }
  return raw;
}

