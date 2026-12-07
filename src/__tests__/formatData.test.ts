import { describe, expect, it } from 'vitest';
import { BUILTIN_LC1_TEXTS, BUILTIN_LMS1_TEXTS, BUILTIN_TRACK_IDS } from '../data/builtin';
import { SYSTEM_SCORE_TEXTS } from '../data/system-scores';
import { decodeLc1 } from '../formats/lc1';
import { decodeLms1 } from '../formats/lms1';
import {
  decodeLms1Score,
  isLms1Blob,
  isLms1Bytes,
  lc1TextToJson,
  normalizeLms1File,
  LMS1_MIME,
} from '../utils/formatImport';

const charts: Record<string, any> = {};
for (const id of BUILTIN_TRACK_IDS) Object.assign(charts, decodeLc1(BUILTIN_LC1_TEXTS[id]));

const scores: Record<string, any> = {};
for (const id of BUILTIN_TRACK_IDS) Object.assign(scores, decodeLms1(BUILTIN_LMS1_TEXTS[id]));
for (const text of [
  SYSTEM_SCORE_TEXTS.fallback,
  SYSTEM_SCORE_TEXTS.calibration,
  SYSTEM_SCORE_TEXTS.tutorial,
]) Object.assign(scores, decodeLms1(text));

describe('built-in LC1/LMS1 data', () => {
  it('decodes all checked-in built-in charts', () => {
    for (const id of BUILTIN_TRACK_IDS) {
      expect(charts[id], `missing built-in chart ${id}`).toBeDefined();
      expect(charts[id].notes.length).toBeGreaterThan(0);
      expect(charts[id].metadata.synthScoreId).toBe(id);
    }
  });

  it('keeps required per-track palette fields', () => {
    const isHexColor = (value: unknown) =>
      typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    for (const id of BUILTIN_TRACK_IDS) {
      expect(isHexColor(charts[id].metadata.noteColor), `${id} noteColor`).toBe(true);
      expect(isHexColor(charts[id].metadata.bgScheme.accentColor), `${id} accentColor`).toBe(true);
      expect(isHexColor(charts[id].metadata.bgScheme.gradientStart), `${id} gradientStart`).toBe(true);
      expect(isHexColor(charts[id].metadata.bgScheme.gradientEnd), `${id} gradientEnd`).toBe(true);
    }
  });

  it('decodes all checked-in NeonSynth scores without display-only fields', () => {
    for (const id of BUILTIN_TRACK_IDS) {
      expect(scores[id].meta).not.toHaveProperty('subtitle');
      expect(scores[id].meta).not.toHaveProperty('composer');
      expect(scores[id].meta).not.toHaveProperty('keySignature');
      expect(scores[id].sections[0]).not.toHaveProperty('name');
      expect(scores[id].sections[0]).not.toHaveProperty('zhName');
      expect(scores[id].sections[0]).not.toHaveProperty('description');
    }
  });

  it('decodes utility score sources into usable metadata', () => {
    for (const id of ['fallback-trance', 'calibration-trance', 'tutorial-trance']) {
      const score = scores[id];
      expect(score, `missing utility score ${id}`).toBeDefined();
      expect(Number.isFinite(score.meta.bpm) && score.meta.bpm > 0).toBe(true);
      expect(Number.isFinite(score.meta.totalBars) && score.meta.totalBars > 0).toBe(true);
      expect(typeof score.meta.theme).toBe('string');
    }
  });

  it('requires the magic line and allows later # comments', () => {
    const header = [
      '#LC1',
      '# design note',
      'P|#111111|0|-|-',
      'C|T|A|D|12000|0|-|-|sid|15|0|0|0',
      '# another note',
      'N|100|0|0|t',
    ].join('\n');
    expect(decodeLc1(header)['sid'].notes).toHaveLength(1);
    expect(decodeLc1(['# leading comment', ...header.slice(1)].join('\n'))).toEqual({});
    expect(decodeLms1(['# leading comment', '#LMS1', 'M|1|T|A|C|12000|4/4|key|4|theme|sid'].join('\n'))).toEqual({});
  });

  it('allows IPv6-style and trailing field omissions', () => {
    const chartText = [
      '#LC1',
      'P|#111111|0|-|-',
      'C|T|A|D|12000|0|-|-|sid|15|0|0|0',
      'N|100|100|50|t',
      'N|200|-100|-50|h::0',
      '@stack|2|4|0.5|0|0|t::0',
    ].join('\n');
    const notes = decodeLc1(chartText)['sid'].notes;
    expect(notes).toHaveLength(4);
    expect(notes[0]).toMatchObject({ beat: 1, x: 1, y: 0.5, type: 'tap' });
    expect(notes[1]).toMatchObject({ beat: 2, x: -1, y: -0.5, type: 'touch' });
    expect(notes[2]).toMatchObject({ beat: 4, x: 0, y: 0, type: 'tap' });
    expect(notes[3]).toMatchObject({ beat: 4.5, x: 0, y: 0, type: 'tap' });
  });

  it('supports hand-authored pattern generators', () => {
    const chartText = [
      '#LC1',
      'P|#111111,#222222,#333333|0|1|2',
      'C|T|A|D|12000|0|-|-|sid|15|0|1|2',
      '@gen|4|1+i*0.5|sin(i*PI/2)|cos(i*PI/2)|t|#ff0000|-|-|-|-|0',
      '@stack|3|4|0.25|-1.5|0.5|h|1|-|-|-|-|0',
      '@stair|3|6|0.5|-1|0.2|0.2|-0.1|t|2|-|-|-|-|0',
      '@weave|4|8|0.5|-1.5|0.6|1.5|-0.6|t|h|-|-|-|-|0|0',
      '@copy|1|2|4|0|0|t|0',
      '@mirror|1|2|x|0|0|3|0|0|t|0',
    ].join('\n');
    const notes = decodeLc1(chartText)['sid'].notes;
    const at = (beat: number) => notes.filter((n: any) => Math.abs(n.beat - beat) < 0.001);

    expect(notes.length).toBe(20);
    expect(at(1)[0]).toMatchObject({ x: 0, y: 1, color: '#ff0000' });
    expect(at(1.5)[0]).toMatchObject({ x: 1, y: 0, color: '#ff0000' });
    expect(at(4).map((n: any) => [n.beat, n.x, n.y, n.type])).toEqual([
      [4, -1.5, 0.5, 'touch'], [4, 0, 1, 'tap'],
    ]);
    expect(at(5).map((n: any) => [n.x, n.y])).toEqual([[0, 1], [0, -1]]);
    expect(at(8).map((n: any) => [n.x, n.y, n.type])).toEqual([[-1.5, 0.6, 'tap']]);
    expect(at(8.5).map((n: any) => [n.x, n.y, n.type])).toEqual([[1.5, -0.6, 'touch']]);
  });

  it('applies placement rules to a beat range', () => {
    const chartText = [
      '#LC1',
      'P|#111111,#222222,#333333|0|1|2',
      'C|T|A|D|12000|0|-|-|sid|15|0|1|2',
      '@gen|3|1+i|i-1|i%2?0.5:-0.5|t|1|-|-|-|-|0',
      '@map|1|2|b+1|x*2|-y|h|2|45|1|t',
    ].join('\n');
    const notes = decodeLc1(chartText)['sid'].notes;
    expect(notes.map((n: any) => [n.beat, n.x, n.y, n.type, n.color, n.angle, n.easing])).toEqual([
      [2, -2, 0.5, 'touch', '#333333', 45, 'sine-in'],
      [3, 0, -0.5, 'touch', '#333333', 45, 'sine-in'],
      [3, 1, -0.5, 'tap', '#222222', undefined, undefined],
    ]);
  });

  it('converts LC1 text to validated JSON and sniffs/normalizes LMS1 across LF/CRLF/BOM', async () => {
    const lc1Text = [
      '#LC1',
      'P|#050c1e,#1b072c,#00f0ff|0|1|2',
      'C|RouteB|Composer|Hard Lv.5|14000|0|-|-|-|15|0|1|2',
      'N|200|100|-50|t|2|-|-|-|-|0',
    ].join('\n');
    const jsonText = lc1TextToJson(lc1Text);
    const parsed = JSON.parse(jsonText);
    expect(parsed.metadata.title).toBe('RouteB');
    expect(parsed.metadata.bpm).toBe(140);
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.notes[0]).toMatchObject({ beat: 2, x: 1, y: -0.5, type: 'tap' });

    const scoreText = '#LMS1\r\nM|1.0|Custom Synth|-|-|12000|4/4|-|2|Custom Synth|custom-id\r\nS|main|-|-|1|2|-\r\nP|p1|2|-\r\nn|0|C4|4n|100|0|-\r\nT|t1|Lead|neonLead|-\r\nA|1|p1|-|-|-|-\r\n';
    const enc = new TextEncoder();
    expect(isLms1Bytes(enc.encode(scoreText))).toBe(true);
    expect(isLms1Bytes(new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode('#LMS1\nM|1.0|BOM')]))).toBe(true);
    expect(isLms1Bytes(new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]))).toBe(false);

    const extlessBlob = new Blob([scoreText]);
    expect(await isLms1Blob(extlessBlob)).toBe(true);
    const { id, score } = decodeLms1Score(scoreText);
    expect(id).toBe('custom-id');
    expect(score.meta.bpm).toBe(120);

    const normalized = normalizeLms1File(new File([scoreText], 'custom.lms1'));
    expect(normalized.type).toBe(LMS1_MIME);
  });
});
