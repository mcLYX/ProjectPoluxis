/** LMS1 NeonSynth score text decoder. ES3-compatible. */
import { cdUnesc, cdNum, cdQ, cdOpt, cdNormalizeRow } from './expression';
function cdDuration(tok: any): any {
  if (tok === undefined || tok === null || tok === '') return 1;
  var s = String(tok);
  if (s.charAt(0) === '=') return cdNum(s);
  if (/^-?\d+$/.test(s)) return cdQ(s);
  return s;
}

function cdPitchList(tok: any): any {
  if (tok === '-' || !tok) return '-';
  var list = String(tok).split('+');
  if (list.length === 1) return cdUnesc(list[0]);
  var out: string[] = [];
  for (var i = 0; i < list.length; i++) out.push(cdUnesc(list[i]));
  return out;
}

function cdScoreNote(p: any[]): any {
  var n: any = {
    beat: cdQ(p[1]),
    note: cdPitchList(p[2]),
    duration: cdDuration(p[3]),
  };
  var v = cdOpt(p[4]);
  var pan = cdOpt(p[5]);
  if (v !== undefined) n.velocity = v;
  if (pan !== undefined) n.pan = pan;
  if (p[6] && p[6] !== '-') n.variant = cdUnesc(p[6]);
  return n;
}

export function decodeLms1(text: string): any {
  var scores: any = {};
  var lines = String(text || '').split('\n');
  if (String(lines[0] || '').replace(/\r$/, '') !== '#LMS1') return scores;
  var cur: any = null;
  var pattern: any = null;
  var track: any = null;
  for (var i = 1; i < lines.length; i++) {
    var line = lines[i].replace(/\r$/, '');
    if (!line || line.charAt(0) === '#') continue;
    var p = cdNormalizeRow(line);
    var op = p[0];
    if (op === 'M') {
      var ts = String(p[6] || '4/4').split('/');
      cur = {
        formatVersion: cdUnesc(p[1]),
        /* Display-only legacy fields (subtitle/composer/keySignature) stay as
         * # comments in source and are intentionally not reconstructed. */
        meta: {
          title: cdUnesc(p[2]),
          bpm: cdQ(p[5]), timeSignature: [parseInt(ts[0], 10) || 4, parseInt(ts[1], 10) || 4],
          totalBars: parseInt(p[8], 10) || 0,
          theme: cdUnesc(p[9]),
        },
        sections: [], patterns: {}, tracks: [],
      };
      scores[cdUnesc(p[10]) || cdUnesc(p[2])] = cur;
      pattern = null; track = null;
    } else if (!cur) continue;
    else if (op === 'S') {
      /* Section name/zhName/description are source comments only. */
      cur.sections.push({
        id: cdUnesc(p[1]),
        startBar: parseInt(p[4], 10) || 0, endBar: parseInt(p[5], 10) || 0,
      });
    } else if (op === 'P') {
      pattern = { id: cdUnesc(p[1]), bars: parseInt(p[2], 10) || 1, notes: [] };
      var beats = cdOpt(p[3]);
      if (beats !== undefined) pattern.beats = beats;
      cur.patterns[pattern.id] = pattern;
      track = null;
    } else if (op === 'n' && pattern) {
      pattern.notes.push(cdScoreNote(p));
    } else if (op === '@arp' && pattern) {
      var count = Math.max(0, Math.min(20000, parseInt(p[1], 10) || 0));
      var b0 = cdNum(p[2]), db = cdNum(p[3]);
      var pitches = String(p[4] || '-').split('+');
      for (var a = 0; a < count; a++) {
        pattern.notes.push(cdScoreNote([
          'n', String(b0 + a * db), pitches[a % pitches.length],
          p[5], p[6], p[7], p[8],
        ]));
      }
    } else if (op === 'T') {
      track = { id: cdUnesc(p[1]), name: cdUnesc(p[2]), voice: cdUnesc(p[3]), arrangements: [] };
      var tp = cdOpt(p[4]);
      if (tp !== undefined) track.pan = tp;
      cur.tracks.push(track);
      pattern = null;
    } else if ((op === 'A' || op === 'a') && track) {
      var arr: any = {
        bar: parseInt(p[1], 10) || 1,
        pattern: cdUnesc(p[2]),
      };
      var ab = cdOpt(p[3]);
      var rep = cdOpt(p[4]);
      var tr = cdOpt(p[5]);
      var vs = cdOpt(p[6]);
      if (ab !== undefined) arr.beat = ab;
      if (rep !== undefined) arr.repeat = rep;
      if (tr !== undefined) arr.transpose = tr;
      if (vs !== undefined) arr.velocityScale = vs;
      track.arrangements.push(arr);
    } else if (op === 'B' && cur.meta) {
      if (!cur.meta.bpmEvents) cur.meta.bpmEvents = [];
      var be: any = {};
      if (p[1] && p[1] !== '-') be.bar = parseInt(p[1], 10);
      if (p[2] && p[2] !== '-') be.beat = cdQ(p[2]);
      be.bpm = cdNum(p[3]);
      cur.meta.bpmEvents.push(be);
    }
  }
  return scores;
}
