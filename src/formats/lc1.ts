/** LC1 chart text decoder and hand-authoring generators. ES3-compatible. */
import { cdUnesc, cdNum, cdQ, cdOpt, cdColor, cdEase, cdFlags, cdEval, cdScaled, cdExprValue, cdExprOptional, cdNormalizeRow } from './expression';
function cdSplitNodes(s: any): any[] {
  var out: any[] = [];
  if (!s || s === '-') return out;
  var list = String(s).split(';');
  for (var i = 0; i < list.length; i++) {
    var p = list[i].split(':');
    if (p.length < 3) continue;
    var node: any = { beat: cdQ(p[0]), x: cdQ(p[1]), y: cdQ(p[2]) };
    var a = cdOpt(p[3]);
    var e = cdEase(p[4]);
    if (a !== undefined) node.angle = a;
    if (e !== undefined) node.easing = e;
    out.push(node);
  }
  return out;
}

function cdApplyExtra(note: any, extra: any, palette: string[]) {
  var color = cdColor(palette, extra[5]);
  if (color) note.color = color;
  var angle = cdOpt(extra[6]);
  if (angle !== undefined) note.angle = angle;
  var ease = cdEase(extra[7]);
  if (ease !== undefined) note.easing = ease;
  if (extra[8] && extra[8] !== '-') note.layerId = cdUnesc(extra[8]);
  var flags = cdFlags(extra[10]);
  for (var k in flags) if (flags.hasOwnProperty(k)) note[k] = flags[k];
}

function cdNoteFromParts(p: any[], palette: string[]): any {
  var note: any = {
    id: '',
    beat: cdQ(p[1]),
    x: cdQ(p[2]),
    y: cdQ(p[3]),
    type: p[4] === 'h' ? 'touch' : (p[4] === 's' ? 'slide' : 'tap'),
  };
  cdApplyExtra(note, p, palette);
  var nodes = cdSplitNodes(p[9]);
  if (nodes.length) note.nodes = nodes;
  return note;
}

function cdParseMeta(p: any[], palette: string[]): any {
  var fx = parseInt(p[9], 10);
  if (!isFinite(fx)) fx = 15;
  var accent = cdColor(palette, p[12]) || '#00f0ff';
  var meta: any = {
    title: cdUnesc(p[1]),
    artist: cdUnesc(p[2]),
    difficulty: cdUnesc(p[3]),
    bpm: cdQ(p[4]),
    offset: cdQ(p[5]),
    bgScheme: {
      gradientStart: cdColor(palette, p[10]) || '#050c1e',
      gradientEnd: cdColor(palette, p[11]) || '#1a0d2e',
      accentColor: accent,
    },
    noteColor: accent,
    effectToggles: {
      bloom: !!(fx & 1),
      dynamicBackground: !!(fx & 2),
      particles: !!(fx & 2),
      projection: !!(fx & 4),
      gridLines: !!(fx & 8),
    },
  };
  if (p[6] && p[6] !== '-') meta.schemaVersion = cdUnesc(p[6]);
  if (p[8] && p[8] !== '-') meta.synthScoreId = cdUnesc(p[8]);
  return meta;
}

function cdEventFromParts(p: any[], palette: string[]): any {
  var ev: any = { id: '', type: 'event', eventType: 'speed_change', beat: cdQ(p[1]) };
  var kind = p[2];
  if (kind === 'sp') {
    ev.eventType = 'speed_change';
    ev.speed = cdQ(p[3]);
    var speedFrom = cdOpt(p[4]);
    var duration = cdOpt(p[5]);
    var ease = cdEase(p[6]);
    if (speedFrom !== undefined) ev.speedFrom = speedFrom;
    if (duration !== undefined) ev.duration = duration;
    if (ease !== undefined) ev.easing = ease;
  } else if (kind === 'bg') {
    ev.eventType = 'bg_change';
    var bg0 = cdColor(palette, p[3]);
    var bg1 = cdColor(palette, p[4]);
    if (bg0) ev.gradientStart = bg0;
    if (bg1) ev.gradientEnd = bg1;
    var bgDuration = cdOpt(p[5]);
    if (bgDuration !== undefined) ev.duration = bgDuration;
    var bgEase = cdEase(p[6]);
    if (bgEase !== undefined) ev.easing = bgEase;
  } else if (kind === 'nc') {
    ev.eventType = 'note_color_change';
    var nc = cdColor(palette, p[3]);
    if (nc) ev.noteColor = nc;
    var ncDuration = cdOpt(p[4]);
    if (ncDuration !== undefined) ev.duration = ncDuration;
    var ncEase = cdEase(p[5]);
    if (ncEase !== undefined) ev.easing = ncEase;
  } else if (kind === 'tx') {
    ev.eventType = 'text_display';
    ev.text = cdUnesc(p[3]);
    var td = cdOpt(p[4]);
    if (td !== undefined) ev.textDuration = td;
    var fs = cdOpt(p[5]);
    if (fs !== undefined) ev.fontSize = Math.round(fs);
    var tc = cdColor(palette, p[6]);
    if (tc) ev.color = tc;
    var tx = cdOpt(p[7]);
    var ty = cdOpt(p[8]);
    if (tx !== undefined) ev.x = tx;
    if (ty !== undefined) ev.y = ty;
  } else if (kind === 'of') {
    ev.eventType = 'offset_change';
    var ox = cdOpt(p[3]);
    var oy = cdOpt(p[4]);
    var oa = cdOpt(p[5]);
    if (ox !== undefined) ev.offsetX = ox;
    if (oy !== undefined) ev.offsetY = oy;
    if (oa !== undefined) ev.angle = oa;
    var od = cdOpt(p[6]);
    if (od !== undefined) ev.duration = od;
    var oe = cdEase(p[7]);
    if (oe !== undefined) ev.easing = oe;
  }
  return ev;
}

function cdPushNote(cur: any, note: any): void {
  note.id = 'n' + (cur.notes.length + 1);
  cur.notes.push(note);
}

function cdAddGenerated(cur: any, palette: string[], beat: number, x: number, y: number,
  type: string, color: string, angle: number | undefined, ease: string,
  layer: string, nodes: string, flags: string): void {
  cdPushNote(cur, cdNoteFromParts([
    'N', String(cdScaled(beat)), String(cdScaled(x)), String(cdScaled(y)),
    type, color, angle === undefined ? '-' : String(cdScaled(angle)),
    ease, layer, nodes, flags,
  ], palette));
}

function cdTypeCode(t: string): string {
  return t === 'touch' ? 'h' : (t === 'slide' ? 's' : 't');
}

function cdTypeFromCode(code: string, current: string): string {
  if (!code || code === '-') return current;
  if (code === 'h') return 'touch';
  if (code === 's') return 'slide';
  return 'tap';
}

function cdTypeMatch(note: any, filter: string): boolean {
  if (!filter || filter === '-') return true;
  return filter.indexOf(cdTypeCode(note.type)) >= 0;
}

function cdCloneNote(note: any): any {
  var out: any = {};
  for (var k in note) {
    if (!note.hasOwnProperty(k)) continue;
    if (k === 'nodes' && note.nodes) {
      var nodes: any[] = [];
      for (var ni = 0; ni < note.nodes.length; ni++) {
        var src = note.nodes[ni];
        var dst: any = {};
        for (var nk in src) if (src.hasOwnProperty(nk)) dst[nk] = src[nk];
        nodes.push(dst);
      }
      out.nodes = nodes;
    } else {
      out[k] = note[k];
    }
  }
  return out;
}

function cdTransformCopied(note: any, from: number, to: number, axis: string,
  cx: number, cy: number, db: number, dx: number, dy: number, reverse: boolean): void {
  var beat = reverse ? (from + to - note.beat + db) : (note.beat + db);
  var x = note.x, y = note.y;
  if (axis === 'x' || axis === 'xy') x = 2 * cx - x;
  if (axis === 'y' || axis === 'xy') y = 2 * cy - y;
  note.beat = beat;
  note.x = x + dx;
  note.y = y + dy;
  if (note.nodes) {
    for (var i = 0; i < note.nodes.length; i++) {
      var node = note.nodes[i];
      var nb = reverse ? (from + to - node.beat + db) : (node.beat + db);
      var nx = node.x, ny = node.y;
      if (axis === 'x' || axis === 'xy') nx = 2 * cx - nx;
      if (axis === 'y' || axis === 'xy') ny = 2 * cy - ny;
      node.beat = nb;
      node.x = nx + dx;
      node.y = ny + dy;
    }
  }
}

function cdCopyRange(cur: any, from: number, to: number, axis: string, cx: number, cy: number,
  db: number, dx: number, dy: number, filter: string, reverse: boolean): void {
  var source: any[] = [];
  for (var i = 0; i < cur.notes.length; i++) {
    var n = cur.notes[i];
    if (n.beat < from || n.beat > to) continue;
    if (!cdTypeMatch(n, filter)) continue;
    source.push(n);
  }
  for (var j = 0; j < source.length; j++) {
    var copy = cdCloneNote(source[j]);
    cdTransformCopied(copy, from, to, axis, cx, cy, db, dx, dy, reverse);
    cdPushNote(cur, copy);
  }
}

function cdSortNotes(cur: any): void {
  for (var i = 1; i < cur.notes.length; i++) {
    var item = cur.notes[i];
    var j = i - 1;
    while (j >= 0 && cur.notes[j].beat > item.beat) {
      cur.notes[j + 1] = cur.notes[j];
      j--;
    }
    cur.notes[j + 1] = item;
  }
}

export function decodeLc1(text: string): any {
  var charts: any = {};
  var lines = String(text || '').split('\n');
  if (String(lines[0] || '').replace(/\r$/, '') !== '#LC1') return charts;
  var cur: any = null;
  var palette: string[] = [];
  var currentLayer: any = null;
  var eventSeq = 0;
  for (var i = 1; i < lines.length; i++) {
    var line = lines[i].replace(/\r$/, '');
    if (!line || line.charAt(0) === '#') continue;
    var p = cdNormalizeRow(line);
    var op = p[0];
    if (op === 'P') {
      /* Palette is emitted before the chart header. */
      palette = p.length > 1 ? p[1].split(',') : [];
    } else if (op === 'C') {
      cur = { metadata: cdParseMeta(p, palette), notes: [], events: [] };
      charts[cur.metadata.synthScoreId || ('chart-' + i)] = cur;
      currentLayer = null;
      eventSeq = 0;
    } else if (!cur) {
      continue;
    } else if (op === 'L') {
      currentLayer = {
        id: cdUnesc(p[1]), parentId: p[2] && p[2] !== '-' ? cdUnesc(p[2]) : undefined,
        name: cdUnesc(p[3]),
      };
      var lox = cdOpt(p[4]), loy = cdOpt(p[5]), lang = cdOpt(p[6]), lsm = cdOpt(p[7]);
      if (lox !== undefined) currentLayer.offsetX = lox;
      if (loy !== undefined) currentLayer.offsetY = loy;
      if (lang !== undefined) currentLayer.angle = lang;
      if (lsm !== undefined) currentLayer.speedMul = lsm;
      currentLayer.noteColor = cdColor(palette, p[8]);
      currentLayer.events = [];
      if (!cur.layers) cur.layers = [];
      cur.layers.push(currentLayer);
    } else if (op === 'N') {
      var note = cdNoteFromParts(p, palette);
      note.id = 'n' + (cur.notes.length + 1);
      cur.notes.push(note);
    } else if (op === '@seq') {
      var count = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var b0 = cdNum(p[2]), db = cdNum(p[3]);
      var x0 = cdNum(p[4]), dx = cdNum(p[5]);
      var y0 = cdNum(p[6]), dy = cdNum(p[7]);
      for (var s = 0; s < count; s++) {
        var gen = cdNoteFromParts(['N', String(b0 + s * db), String(x0 + s * dx),
          String(y0 + s * dy), p[8], p[9], p[10], p[11], p[12], p[14], p[13]], palette);
        gen.id = 'n' + (cur.notes.length + 1);
        cur.notes.push(gen);
      }
    } else if (op === '@slide') {
      var sc = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var sb = cdNum(p[2]), sdb = cdNum(p[3]);
      var sx = cdNum(p[4]), sdx = cdNum(p[5]);
      var sy = cdNum(p[6]), sdy = cdNum(p[7]);
      var nb = cdNum(p[8]), ndx = cdNum(p[9]), ndy = cdNum(p[10]);
      for (var t = 0; t < sc; t++) {
        var head = cdNoteFromParts(['N', String(sb + t * sdb), String(sx + t * sdx),
          String(sy + t * sdy), p[14], p[15], p[16], p[17], p[18], '-', p[19]], palette);
        head.id = 'n' + (cur.notes.length + 1);
        head.type = 'slide';
        head.nodes = [{ beat: cdQ(String(cdNum(String(sb + t * sdb)) + nb)),
          x: cdQ(String(cdNum(String(sx + t * sdx)) + ndx)),
          y: cdQ(String(cdNum(String(sy + t * sdy)) + ndy)) }];
        cur.notes.push(head);
      }
    } else if (op === '@gen') {
      /* Hand-authored generator: all numbers are natural units (beats, -2.4..2.4,
       * degrees), not q(×100). Expressions may use i, n, t, b, x, y and math fns. */
      var gn = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      for (var gi = 0; gi < gn; gi++) {
        var genv = { i: gi, n: gn, t: gn > 1 ? gi / (gn - 1) : 0, b: 0, x: 0, y: 0 };
        cdAddGenerated(cur, palette,
          cdEval(p[2], genv), cdEval(p[3], genv), cdEval(p[4], genv),
          p[5] || 't', p[6] || '-', cdExprOptional(p[7], genv),
          p[8] || '-', p[9] || '-', p[10] || '-', p[11] || '0');
      }
    } else if (op === '@stack') {
      var sn = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var sb0 = cdEval(p[2], {}), sdb = cdEval(p[3], {});
      for (var si = 0; si < sn; si++) {
        var senv = { i: si, n: sn, t: sn > 1 ? si / (sn - 1) : 0, b: sb0 + si * sdb, x: 0, y: 0 };
        cdAddGenerated(cur, palette, sb0 + si * sdb,
          cdEval(p[4], senv), cdEval(p[5], senv),
          p[6] || 't', p[7] || '-', cdExprOptional(p[8], senv),
          p[9] || '-', p[10] || '-', p[11] || '-', p[12] || '0');
      }
    } else if (op === '@stair') {
      var tn = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var tb0 = cdEval(p[2], {}), tdb = cdEval(p[3], {});
      var tx0 = cdEval(p[4], {}), ty0 = cdEval(p[5], {});
      var tdx = cdEval(p[6], {}), tdy = cdEval(p[7], {});
      for (var ti = 0; ti < tn; ti++) {
        var tenv = { i: ti, n: tn, t: tn > 1 ? ti / (tn - 1) : 0, b: tb0 + ti * tdb, x: 0, y: 0 };
        cdAddGenerated(cur, palette, tb0 + ti * tdb, tx0 + ti * tdx, ty0 + ti * tdy,
          p[8] || 't', p[9] || '-', cdExprOptional(p[10], tenv),
          p[11] || '-', p[12] || '-', p[13] || '-', p[14] || '0');
      }
    } else if (op === '@weave') {
      var wn = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var wb0 = cdEval(p[2], {}), wdb = cdEval(p[3], {});
      var wphase = parseInt(p[14] || '0', 10) || 0;
      for (var wi = 0; wi < wn; wi++) {
        var onRight = ((wi + wphase) % 2) === 1;
        var wenv = { i: wi, n: wn, t: wn > 1 ? wi / (wn - 1) : 0, b: wb0 + wi * wdb, x: 0, y: 0 };
        cdAddGenerated(cur, palette, wb0 + wi * wdb,
          cdEval(onRight ? p[6] : p[4], wenv), cdEval(onRight ? p[7] : p[5], wenv),
          onRight ? (p[9] || p[8] || 't') : (p[8] || 't'),
          p[10] || '-', cdExprOptional(p[11], wenv),
          p[12] || '-', p[13] || '-', '-', p[14 + 1] || '0');
      }
    } else if (op === '@copy') {
      cdCopyRange(cur, cdEval(p[1], {}), cdEval(p[2], {}), '-', 0, 0,
        cdEval(p[3], {}), cdEval(p[4], {}), cdEval(p[5], {}),
        p[6] || '-', parseInt(p[7] || '0', 10) === 1);
      cdSortNotes(cur);
    } else if (op === '@mirror') {
      cdCopyRange(cur, cdEval(p[1], {}), cdEval(p[2], {}), p[3] || 'x',
        cdEval(p[4], {}), cdEval(p[5], {}), cdEval(p[6], {}),
        cdEval(p[7], {}), cdEval(p[8], {}), p[9] || '-',
        parseInt(p[10] || '0', 10) === 1);
      cdSortNotes(cur);
    } else if (op === '@map') {
      var mn = 0;
      for (var mj = 0; mj < cur.notes.length; mj++) {
        if (cur.notes[mj].beat >= cdEval(p[1], {}) && cur.notes[mj].beat <= cdEval(p[2], {})
          && cdTypeMatch(cur.notes[mj], p[10] || '-')) mn++;
      }
      var mi = 0;
      for (var mk = 0; mk < cur.notes.length; mk++) {
        var note = cur.notes[mk];
        if (note.beat < cdEval(p[1], {}) || note.beat > cdEval(p[2], {})
          || !cdTypeMatch(note, p[10] || '-')) continue;
        var oldB = note.beat, oldX = note.x, oldY = note.y;
        var menv = { i: mi, n: mn, t: mn > 1 ? mi / (mn - 1) : 0, b: oldB, x: oldX, y: oldY };
        var newB = cdExprValue(p[3], menv, oldB);
        var newX = cdExprValue(p[4], menv, oldX);
        var newY = cdExprValue(p[5], menv, oldY);
        note.beat = newB;
        note.x = newX;
        note.y = newY;
        var db = newB - oldB, dx = newX - oldX, dy = newY - oldY;
        if (note.nodes) {
          for (var nk = 0; nk < note.nodes.length; nk++) {
            note.nodes[nk].beat += db;
            note.nodes[nk].x += dx;
            note.nodes[nk].y += dy;
          }
        }
        if (p[6] && p[6] !== '-') note.type = cdTypeFromCode(p[6], note.type);
        var mcolor = cdColor(palette, p[7]);
        if (mcolor) note.color = mcolor;
        var mangle = cdExprOptional(p[8], menv);
        if (mangle !== undefined) note.angle = mangle;
        if (p[9] && p[9] !== '-') note.easing = cdEase(p[9]) || note.easing;
        mi++;
      }
      cdSortNotes(cur);
    } else if (op === 'E' || op === 'EL') {
      var ev = cdEventFromParts(op === 'EL' ? ['EL'].concat(p.slice(2)) : p, palette);
      ev.id = 'evt-' + (++eventSeq);
      if (currentLayer && op === 'EL') currentLayer.events.push(ev);
      else cur.events.push(ev);
    } else if (op === 'B') {
      var bpmPoint: any = { beat: cdQ(p[1]), bpm: cdQ(p[2]) };
      if (!cur.metadata.bpmlist) cur.metadata.bpmlist = [];
      cur.metadata.bpmlist.push(bpmPoint);
    }
  }
  for (var ck in charts) {
    if (!charts.hasOwnProperty(ck)) continue;
    var chartNotes = charts[ck].notes;
    for (var ri = 0; ri < chartNotes.length; ri++) chartNotes[ri].id = 'n' + (ri + 1);
  }
  return charts;
}

