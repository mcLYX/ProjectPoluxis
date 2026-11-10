/* 最小 ZIP 读取器（ES5，零依赖）：只挑出「第一个 json 和第一个音频」。
 * 支持 stored / deflate（内置 raw inflate）；尺寸取中央目录（兼容 data descriptor）。
 * 不支持 ZIP64 / 加密 / 其它压缩方法 —— 这类条目跳过而不抛错，别让一个怪文件毁掉整次导入。
 * liteUnzip(bytes) -> [{ name, data }]；归档本身读不了才抛 Error。 */

function liteZipU16(b, o) { return b[o] | (b[o + 1] << 8); }
function liteZipU32(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/* UTF-8 解码：zip 里是裸字节，而 TextDecoder 在老引擎上不存在。
 * 非法序列输出 U+FFFD 而不是抛错 —— 谱面交给 JSON.parse 判定。 */
function liteUtf8Decode(bytes) {
  var out = '';
  var i = 0;
  var n = bytes.length;
  /* BOM */
  if (n >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) i = 3;
  while (i < n) {
    var b0 = bytes[i++];
    if (b0 < 0x80) { out += String.fromCharCode(b0); continue; }
    var cp = 0;
    var need = 0;
    if (b0 >= 0xC2 && b0 <= 0xDF) { cp = b0 & 0x1F; need = 1; }
    else if (b0 >= 0xE0 && b0 <= 0xEF) { cp = b0 & 0x0F; need = 2; }
    else if (b0 >= 0xF0 && b0 <= 0xF4) { cp = b0 & 0x07; need = 3; }
    else { out += '\uFFFD'; continue; }
    while (need > 0) {
      if (i >= n) { out += '\uFFFD'; return out; }
      var b1 = bytes[i];
      if ((b1 & 0xC0) !== 0x80) { out += '\uFFFD'; break; }
      i++; cp = (cp << 6) | (b1 & 0x3F); need--;
    }
    if (need > 0) continue; /* 已在上面补了 U+FFFD，继续吞后续字节 */
    if (cp > 0xFFFF) {
      cp -= 0x10000;
      out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
    } else {
      out += String.fromCharCode(cp);
    }
  }
  return out;
}

/* ---- raw DEFLATE（RFC 1951）：逐位 canonical Huffman，慢但简单好审 ---- */

var LITE_LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var LITE_LEXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var LITE_DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var LITE_DEXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var LITE_CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function liteInflateRaw(src, sizeHint) {
  var pos = 0;
  var bitBuf = 0;
  var bitCnt = 0;
  var out = new Uint8Array(sizeHint > 0 ? sizeHint : 65536);
  var op = 0;

  function grow(n) {
    if (op + n <= out.length) return;
    var cap = out.length;
    while (cap < op + n) cap *= 2;
    var next = new Uint8Array(cap);
    next.set(out.subarray(0, op));
    out = next;
  }
  function bits(n) {
    /* n <= 13，填充后 bitCnt <= 20，不会撞到 32 位符号位 */
    while (bitCnt < n) {
      if (pos >= src.length) throw new Error('deflate: unexpected end of data');
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    var v = bitBuf & ((1 << n) - 1);
    bitBuf = bitBuf >>> n;
    bitCnt -= n;
    return v;
  }
  function buildHuff(lengths, from, count) {
    var counts = new Int32Array(16);
    var offs = new Int32Array(16);
    var symbols = new Uint16Array(count);
    var i;
    for (i = 0; i < count; i++) {
      var len = lengths[from + i];
      if (len > 15) throw new Error('deflate: bad code length');
      counts[len]++;
    }
    counts[0] = 0;
    for (i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
    for (i = 0; i < count; i++) {
      var l = lengths[from + i];
      if (l) symbols[offs[l]++] = i;
    }
    return { counts: counts, symbols: symbols };
  }
  function decodeSym(h) {
    var code = 0;
    var first = 0;
    var index = 0;
    for (var len = 1; len < 16; len++) {
      code |= bits(1);
      var count = h.counts[len];
      if (code - first < count) return h.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('deflate: bad huffman code');
  }

  var fixedLit = null;
  var fixedDist = null;
  function ensureFixed() {
    if (fixedLit) return;
    var l = new Uint8Array(288);
    var i;
    for (i = 0; i < 144; i++) l[i] = 8;
    for (i = 144; i < 256; i++) l[i] = 9;
    for (i = 256; i < 280; i++) l[i] = 7;
    for (i = 280; i < 288; i++) l[i] = 8;
    fixedLit = buildHuff(l, 0, 288);
    var d = new Uint8Array(30);
    for (i = 0; i < 30; i++) d[i] = 5;
    fixedDist = buildHuff(d, 0, 30);
  }

  var last = 0;
  while (!last) {
    last = bits(1);
    var type = bits(2);
    if (type === 0) {
      /* stored：丢掉半个字节里的余位，按字节对齐后读 LEN/NLEN */
      bitBuf = 0; bitCnt = 0;
      if (pos + 4 > src.length) throw new Error('deflate: truncated stored block');
      var len = src[pos] | (src[pos + 1] << 8);
      var nlen = src[pos + 2] | (src[pos + 3] << 8);
      pos += 4;
      if ((len ^ 0xFFFF) !== nlen) throw new Error('deflate: bad stored length');
      if (pos + len > src.length) throw new Error('deflate: truncated stored block');
      grow(len);
      out.set(src.subarray(pos, pos + len), op);
      op += len; pos += len;
    } else if (type === 1 || type === 2) {
      var lit;
      var dist;
      if (type === 1) {
        ensureFixed();
        lit = fixedLit; dist = fixedDist;
      } else {
        var hlit = bits(5) + 257;
        var hdist = bits(5) + 1;
        var hclen = bits(4) + 4;
        var cl = new Uint8Array(19);
        var i2;
        for (i2 = 0; i2 < hclen; i2++) cl[LITE_CLORDER[i2]] = bits(3);
        var clh = buildHuff(cl, 0, 19);
        var lens = new Uint8Array(hlit + hdist);
        var k = 0;
        while (k < hlit + hdist) {
          var sym = decodeSym(clh);
          if (sym < 16) { lens[k++] = sym; continue; }
          var rep;
          var val = 0;
          if (sym === 16) {
            if (k === 0) throw new Error('deflate: repeat with no previous length');
            val = lens[k - 1];
            rep = 3 + bits(2);
          } else if (sym === 17) {
            rep = 3 + bits(3);
          } else {
            rep = 11 + bits(7);
          }
          if (k + rep > hlit + hdist) throw new Error('deflate: code lengths overflow');
          while (rep > 0) { lens[k++] = val; rep--; }
        }
        lit = buildHuff(lens, 0, hlit);
        dist = buildHuff(lens, hlit, hdist);
      }
      for (;;) {
        var s = decodeSym(lit);
        if (s < 256) { grow(1); out[op++] = s; continue; }
        if (s === 256) break;
        s -= 257;
        if (s >= 29) throw new Error('deflate: bad length symbol');
        var length = LITE_LBASE[s] + bits(LITE_LEXTRA[s]);
        var ds = decodeSym(dist);
        if (ds >= 30) throw new Error('deflate: bad distance symbol');
        var distance = LITE_DBASE[ds] + bits(LITE_DEXTRA[ds]);
        if (distance > op) throw new Error('deflate: distance out of range');
        grow(length);
        for (var n = 0; n < length; n++) { out[op] = out[op - distance]; op++; }
      }
    } else {
      throw new Error('deflate: bad block type');
    }
  }
  return out.subarray(0, op);
}

/* 单条目解压；不支持的形态返回 null（跳过，不抛错）。 */
function liteZipEntryData(bytes, offset, method, csize, usize) {
  if (usize > 512 * 1024 * 1024) return null; /* 单条目上限，防被垃圾头拖垮 */
  if (offset + 30 > bytes.length) return null;
  if (liteZipU32(bytes, offset) !== 0x04034B50) return null;
  var nameLen = liteZipU16(bytes, offset + 26);
  var extraLen = liteZipU16(bytes, offset + 28);
  var start = offset + 30 + nameLen + extraLen;
  if (start + csize > bytes.length) return null;
  if (method === 0) return bytes.subarray(start, start + csize);
  if (method === 8) return liteInflateRaw(bytes.subarray(start, start + csize), usize);
  return null;
}

function liteUnzip(bytes) {
  if (typeof Uint8Array === 'undefined') throw new Error('zip: typed arrays unsupported');
  var len = bytes.length;
  if (len < 22) throw new Error('zip: too small');

  /* EOCD 从尾部往前找（可能带 64KB 以内的注释） */
  var eocd = -1;
  var floor = len - 22 - 65535;
  if (floor < 0) floor = 0;
  for (var i = len - 22; i >= floor; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4B && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      eocd = i; break;
    }
  }
  if (eocd < 0) throw new Error('zip: central directory not found');

  var total = liteZipU16(bytes, eocd + 10);
  var cdOffset = liteZipU32(bytes, eocd + 16);
  if (total > 4096) throw new Error('zip: too many entries');

  var out = [];
  var p = cdOffset;
  for (var n = 0; n < total; n++) {
    if (p + 46 > len || liteZipU32(bytes, p) !== 0x02014B50) break;
    var flags = liteZipU16(bytes, p + 8);
    var method = liteZipU16(bytes, p + 10);
    var csize = liteZipU32(bytes, p + 20);
    var usize = liteZipU32(bytes, p + 24);
    var nameLen = liteZipU16(bytes, p + 28);
    var extraLen = liteZipU16(bytes, p + 30);
    var commentLen = liteZipU16(bytes, p + 32);
    var localOffset = liteZipU32(bytes, p + 42);
    var name = '';
    if (p + 46 + nameLen <= len) {
      name = liteUtf8Decode(bytes.subarray(p + 46, p + 46 + nameLen));
    }
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x0001) continue; /* 加密 */
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) continue; /* ZIP64 */
    var data;
    try {
      data = liteZipEntryData(bytes, localOffset, method, csize, usize);
    } catch (e) {
      data = null; /* 单条目坏掉就跳过，别拖着整包一起失败 */
    }
    if (data) out.push({ name: name, data: data });
  }
  return out;
}
