import { describe, expect, it } from 'vitest';
import { DEMO_CHARTS } from '../demoCharts';
import { DEMO_CHARTS as SHARED_DEMO_CHARTS } from '../../shared/demoCharts';
import { parseAndValidateChart } from '../../shared/chartSchema';
import { runChartIntegrityCheck } from '../../components/editor/chartIntegrity';
import { getScoreByIdOrTitle } from '../../audio/neonsynth/scoreCatalog';
import { compileScore } from '../../audio/neonsynth/reader/noteParser';
import { NOTE_X_RANGE, NOTE_Y_RANGE, type ChartData, type NoteData } from '../../types/game';
import { beatToSecondsMultiBpm, extractSpeedPoints } from '../../utils/beatTime';
import { buildChartRuntime } from '../../utils/chartRuntime';
import {
  applyLayerTransform,
  buildLayerTree,
  layerOffsetAt,
  layerSpeedTimeline,
  noteLayerIdx,
} from '../../utils/layers';

const NEON_CYBERSPACE_CHART = DEMO_CHARTS['neon-cyberspace'] as ChartData;
const NEBULA_DRIFT_CHART = DEMO_CHARTS['nebula-drift'] as ChartData;
const CINDER_TO_CRYSTAL_CHART = DEMO_CHARTS['cinder-to-crystal'] as ChartData;

interface ActiveStats {
  maxActive: number;
  maxActiveBeat: number;
  violationsOverMax: Array<{ beat: number; active: number }>;
  slideOverlapCount: number;
  maxNotesPerSec: number;
  avgNotesPerSec: number;
  playableCount: number;
}

function getPlayableCount(notes: NoteData[]): number {
  let count = 0;
  for (const n of notes) {
    count += 1;
    if (n.type === 'slide' && n.nodes) {
      count += n.nodes.length;
    }
  }
  return count;
}

/**
 * Evaluates simultaneous finger demand across a chart:
 * - Each tap/touch/slide-head at beat `b` demands 1 finger at `b` (grouping
 *   events within `eps = 1e-4` beats as simultaneous).
 * - Each slide holds 1 finger strictly over `[head.beat, tail.beat]`, so any
 *   other note landing inside `(head.beat, tail.beat]` (or simultaneous with
 *   head) adds to the active finger count at that beat.
 */
function analyzeChartPlayability(chart: ChartData, maxAllowedFingers: number): ActiveStats {
  const eps = 1e-4;
  const slideSpans: Array<{ id: string; start: number; end: number }> = [];
  const checkBeats = new Set<number>();

  for (const note of chart.notes) {
    checkBeats.add(note.beat);
    if (note.type === 'slide' && note.nodes && note.nodes.length > 0) {
      const endBeat = note.nodes[note.nodes.length - 1].beat;
      slideSpans.push({ id: note.id, start: note.beat, end: endBeat });
      for (const sn of note.nodes) {
        checkBeats.add(sn.beat);
      }
    }
  }

  let maxActive = 0;
  let maxActiveBeat = 0;
  const violationsOverMax: Array<{ beat: number; active: number }> = [];
  let slideOverlapCount = 0;

  for (const b of checkBeats) {
    let active = 0;
    let nonSlideOrHeadAtB = 0;
    let heldSlidesAtB = 0;

    for (const note of chart.notes) {
      if (Math.abs(note.beat - b) <= eps) {
        active += 1;
        nonSlideOrHeadAtB += 1;
        continue;
      }
      if (note.type === 'slide' && note.nodes && note.nodes.length > 0) {
        const endBeat = note.nodes[note.nodes.length - 1].beat;
        if (b > note.beat + eps && b <= endBeat + eps) {
          active += 1;
          heldSlidesAtB += 1;
        }
      }
    }

    if (heldSlidesAtB > 0 && nonSlideOrHeadAtB > 0) {
      slideOverlapCount += 1;
    }
    if (heldSlidesAtB > 1) {
      slideOverlapCount += 1;
    }

    if (active > maxActive) {
      maxActive = active;
      maxActiveBeat = b;
    }
    if (active > maxAllowedFingers) {
      violationsOverMax.push({ beat: b, active });
    }
  }

  const beats = chart.notes.map((n) => n.beat).sort((a, b) => a - b);
  const firstBeat = beats[0] ?? 0;
  const lastBeat = chart.notes.reduce((mx, n) => {
    const tail = n.nodes && n.nodes.length > 0 ? n.nodes[n.nodes.length - 1].beat : n.beat;
    return Math.max(mx, tail);
  }, firstBeat);

  const firstSec = beatToSecondsMultiBpm(firstBeat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist);
  const lastSec = beatToSecondsMultiBpm(lastBeat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist);
  const playableCount = getPlayableCount(chart.notes);
  const spanSec = Math.max(1, lastSec - firstSec);
  const avgNotesPerSec = playableCount / spanSec;

  // Peak 2-second rolling window NPS
  const eventSecs: number[] = [];
  for (const n of chart.notes) {
    eventSecs.push(beatToSecondsMultiBpm(n.beat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist));
    if (n.type === 'slide' && n.nodes) {
      for (const sn of n.nodes) {
        eventSecs.push(beatToSecondsMultiBpm(sn.beat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist));
      }
    }
  }
  eventSecs.sort((a, b) => a - b);
  let maxWindowCount = 0;
  let lo = 0;
  for (let hi = 0; hi < eventSecs.length; hi++) {
    while (eventSecs[hi] - eventSecs[lo] > 2.0) lo++;
    maxWindowCount = Math.max(maxWindowCount, hi - lo + 1);
  }

  return {
    maxActive,
    maxActiveBeat,
    violationsOverMax,
    slideOverlapCount,
    maxNotesPerSec: maxWindowCount / 2.0,
    avgNotesPerSec,
    playableCount,
  };
}

describe('Full-mode DEMO_CHARTS and NeonSynth charts', () => {
  it('keeps full-mode demo charts registered with matching scores', () => {
    expect(Object.keys(DEMO_CHARTS).length).toBeGreaterThan(0);
    expect(DEMO_CHARTS['tutorial']).toBeDefined();
    expect(DEMO_CHARTS['tutorial'].notes.length).toBeGreaterThan(0);
    expect(DEMO_CHARTS['event-showcase']).toBeUndefined();
    expect(Object.keys(SHARED_DEMO_CHARTS)).not.toContain('event-showcase');

    for (const [id, chart] of Object.entries(DEMO_CHARTS)) {
      expect(chart.notes.length).toBeGreaterThan(0);
      if (chart.metadata.synthScoreId) {
        expect(getScoreByIdOrTitle(chart.metadata.synthScoreId), `missing score for ${id}`).toBeDefined();
      }
    }
    for (const [id, chart] of Object.entries(SHARED_DEMO_CHARTS)) {
      expect(DEMO_CHARTS[id]).toBe(chart);
    }
  });

  it('passes parseAndValidateChart with 0 warnings and runChartIntegrityCheck with 0 issues for every demo chart', () => {
    const t = (key: string) => key;
    for (const [id, chart] of Object.entries(DEMO_CHARTS)) {
      const parsed = parseAndValidateChart(chart);
      expect(parsed.valid, `${id} should be valid`).toBe(true);
      expect(parsed.warnings ?? [], `${id} should have 0 warnings`).toEqual([]);

      const issues = runChartIntegrityCheck(chart, t);
      expect(issues, `${id} should have 0 integrity issues`).toEqual([]);
    }
  });

  it('validates bounds, unique IDs, monotonic slide beats, and matching song duration on all 3 new charts', () => {
    const entries = [
      { id: 'neon-cyberspace', chart: NEON_CYBERSPACE_CHART },
      { id: 'nebula-drift', chart: NEBULA_DRIFT_CHART },
      { id: 'cinder-to-crystal', chart: CINDER_TO_CRYSTAL_CHART },
    ];

    for (const { id, chart } of entries) {
      const noteIds = new Set<string>();
      const eventIds = new Set<string>();
      let lastBeat = 0;

      for (const n of chart.notes) {
        expect(noteIds.has(n.id), `${id} duplicate note id ${n.id}`).toBe(false);
        noteIds.add(n.id);
        expect(n.x).toBeGreaterThanOrEqual(-NOTE_X_RANGE);
        expect(n.x).toBeLessThanOrEqual(NOTE_X_RANGE);
        expect(n.y).toBeGreaterThanOrEqual(-NOTE_Y_RANGE);
        expect(n.y).toBeLessThanOrEqual(NOTE_Y_RANGE);
        expect(n.beat).toBeGreaterThanOrEqual(0);
        lastBeat = Math.max(lastBeat, n.beat);

        if (n.nodes) {
          let prev = n.beat;
          for (const sn of n.nodes) {
            expect(sn.beat).toBeGreaterThanOrEqual(prev);
            if (typeof sn.x === 'number') {
              expect(sn.x).toBeGreaterThanOrEqual(-NOTE_X_RANGE);
              expect(sn.x).toBeLessThanOrEqual(NOTE_X_RANGE);
            }
            if (typeof sn.y === 'number') {
              expect(sn.y).toBeGreaterThanOrEqual(-NOTE_Y_RANGE);
              expect(sn.y).toBeLessThanOrEqual(NOTE_Y_RANGE);
            }
            prev = sn.beat;
            lastBeat = Math.max(lastBeat, sn.beat);
          }
        }
      }

      for (const evt of chart.events ?? []) {
        expect(eventIds.has(evt.id), `${id} duplicate event id ${evt.id}`).toBe(false);
        eventIds.add(evt.id);
      }

      const score = getScoreByIdOrTitle(id);
      expect(score).toBeDefined();
      if (!score) throw new Error(`Missing score for ${id}`);
      const compiled = compileScore(score);
      expect(chart.metadata.bpm).toBe(score.meta.bpm);
      const chartEndSec = beatToSecondsMultiBpm(lastBeat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist);
      expect(chartEndSec).toBeGreaterThan(120);
      expect(chartEndSec).toBeLessThanOrEqual(compiled.totalDurationSec + 0.5);
    }
  });

  it('enforces strict 1-finger playability and gentle travel speed on Nebula Drift (Lv.4)', () => {
    const stats = analyzeChartPlayability(NEBULA_DRIFT_CHART, 1);
    expect(stats.maxActive).toBe(1);
    expect(stats.violationsOverMax).toEqual([]);
    expect(stats.slideOverlapCount).toBe(0);

    // Check consecutive 1-finger travel speed is reasonable
    const sorted = [...NEBULA_DRIFT_CHART.notes].sort((a, b) => a.beat - b.beat);
    let maxTravelPerBeat = 0;
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const prevEndBeat =
        prev.type === 'slide' && prev.nodes && prev.nodes.length > 0
          ? prev.nodes[prev.nodes.length - 1].beat
          : prev.beat;
      const prevEndX =
        prev.type === 'slide' && prev.nodes && prev.nodes.length > 0
          ? (prev.nodes[prev.nodes.length - 1].x ?? prev.x)
          : prev.x;
      const prevEndY =
        prev.type === 'slide' && prev.nodes && prev.nodes.length > 0
          ? (prev.nodes[prev.nodes.length - 1].y ?? prev.y)
          : prev.y;
      const dtBeats = curr.beat - prevEndBeat;
      expect(dtBeats).toBeGreaterThanOrEqual(0.49);
      const dist = Math.hypot(curr.x - prevEndX, curr.y - prevEndY);
      maxTravelPerBeat = Math.max(maxTravelPerBeat, dist / dtBeats);
    }
    expect(maxTravelPerBeat).toBeLessThanOrEqual(3.5);
  });

  it('enforces <=2 simultaneous fingers on Neon Cyberspace (Lv.8) and Cinder to Crystal (Lv.12) and proper difficulty progression', () => {
    const nebulaStats = analyzeChartPlayability(NEBULA_DRIFT_CHART, 1);
    const neonStats = analyzeChartPlayability(NEON_CYBERSPACE_CHART, 2);
    const cinderStats = analyzeChartPlayability(CINDER_TO_CRYSTAL_CHART, 2);

    expect(neonStats.maxActive).toBeLessThanOrEqual(2);
    expect(neonStats.violationsOverMax).toEqual([]);

    expect(cinderStats.maxActive).toBeLessThanOrEqual(2);
    expect(cinderStats.violationsOverMax).toEqual([]);

    // Difficulty progression: Lv.4 < Lv.8 < Lv.12 in playable notes, avg NPS, and peak NPS
    expect(nebulaStats.playableCount).toBeLessThan(neonStats.playableCount);
    expect(neonStats.playableCount).toBeLessThan(cinderStats.playableCount);
    expect(nebulaStats.avgNotesPerSec).toBeLessThan(neonStats.avgNotesPerSec);
    expect(neonStats.avgNotesPerSec).toBeLessThan(cinderStats.avgNotesPerSec);
    expect(nebulaStats.maxNotesPerSec).toBeLessThan(neonStats.maxNotesPerSec);
    expect(neonStats.maxNotesPerSec).toBeLessThan(cinderStats.maxNotesPerSec);
  });

  it('verifies wide spatial plane usage and varied non-circular geometry across the 3 updated charts', () => {
    for (const [name, chart] of [
      ['Neon Cyberspace', NEON_CYBERSPACE_CHART],
      ['Cinder to Crystal', CINDER_TO_CRYSTAL_CHART],
    ] as const) {
      let maxAbsX = 0;
      let maxAbsY = 0;
      let outerCount = 0;
      let totalPoints = 0;

      for (const n of chart.notes) {
        maxAbsX = Math.max(maxAbsX, Math.abs(n.x));
        maxAbsY = Math.max(maxAbsY, Math.abs(n.y));
        if (Math.abs(n.x) >= 1.5 || Math.abs(n.y) >= 0.9) outerCount++;
        totalPoints++;
        for (const sn of n.nodes ?? []) {
          const sx = sn.x ?? n.x;
          const sy = sn.y ?? n.y;
          maxAbsX = Math.max(maxAbsX, Math.abs(sx));
          maxAbsY = Math.max(maxAbsY, Math.abs(sy));
          if (Math.abs(sx) >= 1.5 || Math.abs(sy) >= 0.9) outerCount++;
          totalPoints++;
        }
      }

      expect(maxAbsX, `${name} maxAbsX`).toBeGreaterThanOrEqual(1.5);
      expect(maxAbsY, `${name} maxAbsY`).toBeGreaterThanOrEqual(0.8);
      expect(outerCount / totalPoints, `${name} outer fraction`).toBeGreaterThan(0.1);
    }

    // Nebula Drift: wide 1-finger spread + frequent turning direction reversals (not circular spinning)
    const sorted = [...NEBULA_DRIFT_CHART.notes].sort((a, b) => a.beat - b.beat);
    const pts: Array<{ x: number; y: number }> = [];
    let maxNebX = 0;
    let maxNebY = 0;
    for (const n of sorted) {
      pts.push({ x: n.x, y: n.y });
      maxNebX = Math.max(maxNebX, Math.abs(n.x));
      maxNebY = Math.max(maxNebY, Math.abs(n.y));
      for (const sn of n.nodes ?? []) {
        const sx = sn.x ?? n.x;
        const sy = sn.y ?? n.y;
        pts.push({ x: sx, y: sy });
        maxNebX = Math.max(maxNebX, Math.abs(sx));
        maxNebY = Math.max(maxNebY, Math.abs(sy));
      }
    }
    expect(maxNebX).toBeGreaterThanOrEqual(1.5);
    expect(maxNebY).toBeGreaterThanOrEqual(0.8);

    let cw = 0;
    let ccw = 0;
    for (let i = 2; i < pts.length; i++) {
      const dx1 = pts[i - 1].x - pts[i - 2].x;
      const dy1 = pts[i - 1].y - pts[i - 2].y;
      const dx2 = pts[i].x - pts[i - 1].x;
      const dy2 = pts[i].y - pts[i - 1].y;
      const cross = dx1 * dy2 - dy1 * dx2;
      if (cross > 0.05) ccw++;
      else if (cross < -0.05) cw++;
    }
    expect(cw).toBeGreaterThan(15);
    expect(ccw).toBeGreaterThan(15);
  });

  it('verifies Cinder to Crystal v2 multi-layer choreography, endurance/diagonal patterns, and AQ SV spacing conservation', () => {
    const chart = CINDER_TO_CRYSTAL_CHART;
    expect(chart.metadata.schemaVersion).toBe('v2');
    expect(chart.layers?.length ?? 0).toBeGreaterThanOrEqual(2);

    const layers = chart.layers ?? [];
    expect(layers.some((l) => (l.events ?? []).some((e) => e.eventType === 'offset_change'))).toBe(true);
    expect(layers.some((l) => typeof l.speedMul === 'number' && l.speedMul < 1)).toBe(true);
    expect(layers.some((l) => typeof l.speedMul === 'number' && l.speedMul > 1)).toBe(true);

    for (const l of layers) {
      const hasChildren = layers.some((other) => other.parentId === l.id);
      if (!hasChildren) {
        expect(chart.notes.some((n) => n.layerId === l.id), `layer ${l.id} has notes`).toBe(true);
      }
    }

    // Spatial coverage: true extremes (±2.4 / ±1.5) + sparse dead-center + cardinal mid-edges + corners
    let maxC2cX = 0;
    let maxC2cY = 0;
    let centerConeCount = 0;
    let horizEdgeCount = 0;
    let vertEdgeCount = 0;
    let cornerCount = 0;
    for (const n of chart.notes) {
      maxC2cX = Math.max(maxC2cX, Math.abs(n.x));
      maxC2cY = Math.max(maxC2cY, Math.abs(n.y));
      if (Math.abs(n.x) <= 0.35 && Math.abs(n.y) <= 0.35) centerConeCount++;
      if (Math.abs(n.x) >= 2.1 && Math.abs(n.y) <= 0.4) horizEdgeCount++;
      if (Math.abs(n.x) <= 0.4 && Math.abs(n.y) >= 1.3) vertEdgeCount++;
      if (Math.abs(n.x) >= 1.8 && Math.abs(n.y) >= 1.0) cornerCount++;
    }
    expect(maxC2cX).toBeGreaterThanOrEqual(2.0);
    expect(maxC2cY).toBeGreaterThanOrEqual(1.2);
    expect(centerConeCount).toBeLessThanOrEqual(chart.notes.length * 0.05);
    expect(horizEdgeCount + vertEdgeCount + cornerCount).toBeGreaterThan(0);

    // Check transformed landing bounds under layers stay inside playable plane
    const tree = buildLayerTree(chart);
    const out = { x: 0, y: 0 };
    for (const n of chart.notes) {
      const li = noteLayerIdx(tree, n);
      const t = beatToSecondsMultiBpm(n.beat, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist);
      applyLayerTransform(n.x, n.y, layerOffsetAt(tree, li, t), out);
      expect(Math.abs(out.x)).toBeLessThanOrEqual(NOTE_X_RANGE + 1e-4);
      expect(Math.abs(out.y)).toBeLessThanOrEqual(NOTE_Y_RANGE + 1e-4);
    }

    // Check endurance spots (active slide while other hand plays >=3 notes during its span) are present but sparse (<= 3)
    const slides = chart.notes.filter(
      (n): n is NoteData & { nodes: NonNullable<NoteData['nodes']> } =>
        n.type === 'slide' && Array.isArray(n.nodes) && n.nodes.length > 0,
    );
    const enduranceSlides = slides.filter((s) => {
      const endBeat = s.nodes[s.nodes.length - 1].beat;
      const innerNotes = chart.notes.filter(
        (other) => other.id !== s.id && other.beat > s.beat + 1e-4 && other.beat < endBeat - 1e-4,
      );
      return innerNotes.length >= 3;
    });
    expect(enduranceSlides.length).toBeGreaterThanOrEqual(1);
    expect(enduranceSlides.length).toBeLessThanOrEqual(3);

    // Check diagonal / vertical split chords exist
    const byBeat = new Map<number, NoteData[]>();
    for (const n of chart.notes) {
      const key = Math.round(n.beat * 1000);
      const list = byBeat.get(key) ?? [];
      list.push(n);
      byBeat.set(key, list);
    }
    const chords = [...byBeat.values()].filter((g) => g.length === 2);
    expect(chords.some(([a, b]) => a.x * b.x < 0 && a.y * b.y < 0 && Math.abs(a.y - b.y) >= 1.2)).toBe(true);
    expect(chords.some(([a, b]) => Math.abs(a.x - b.x) <= 1.2 && Math.abs(a.y - b.y) >= 1.5)).toBe(true);

    // Check AQ-style SV glitch events: speed === 0 + readable pulses + multi-layer lockstep + integral conservation
    const speedEvts = (chart.events ?? []).filter((e) => e.eventType === 'speed_change');
    expect(speedEvts.some((e) => e.speed === 0)).toBe(true);
    expect(speedEvts.some((e) => (e.speed ?? 0) > 2)).toBe(true);
    const maxSvSpeed = Math.max(...speedEvts.map((e) => e.speed ?? 0));
    expect(maxSvSpeed).toBeLessThanOrEqual(15);

    const rt = buildChartRuntime(chart);
    const basePoints = extractSpeedPoints(rt.events);
    const reeseIdx = noteLayerIdx(tree, { layerId: 'reese-anchor' });
    const wingIdx = noteLayerIdx(tree, { layerId: 'crystal-wing' });
    const reeseTimeline = layerSpeedTimeline(tree, reeseIdx, basePoints);
    const wingTimeline = layerSpeedTimeline(tree, wingIdx, basePoints);

    const speedFromTimeline = (tl: Array<{ timeSec: number; speed: number }>, tSec: number): number => {
      let spd = 1;
      for (const p of tl) {
        if (p.timeSec <= tSec + 1e-7) spd = p.speed;
        else break;
      }
      return spd;
    };

    // During every root speed === 0 freeze, reese-anchor and crystal-wing must ALSO be at speed 0 and offsets must not drift
    for (let i = 0; i < basePoints.length; i++) {
      if (basePoints[i].speed !== 0) continue;
      const tStart = basePoints[i].timeSec;
      const tEnd = i + 1 < basePoints.length ? basePoints[i + 1].timeSec : tStart + 0.01;
      const freezeBeatSpan = ((tEnd - tStart) * chart.metadata.bpm) / 60;
      expect(freezeBeatSpan).toBeLessThanOrEqual(0.5 + 1e-4);

      const tMid = (tStart + tEnd) * 0.5;
      expect(speedFromTimeline(reeseTimeline, tMid)).toBe(0);
      expect(speedFromTimeline(wingTimeline, tMid)).toBe(0);

      for (const li of [reeseIdx, wingIdx]) {
        const offStart = layerOffsetAt(tree, li, tStart + 1e-4);
        const offEnd = layerOffsetAt(tree, li, tEnd - 1e-4);
        expect(Math.abs(offStart.x - offEnd.x)).toBeLessThan(1e-4);
        expect(Math.abs(offStart.y - offEnd.y)).toBeLessThan(1e-4);
      }
    }

    // Default-layer notes keep non-decreasing scrollDist
    const rootNotes = rt.notes.filter((n) => n.layerIdx === 0);
    for (let i = 1; i < rootNotes.length; i++) {
      expect(rootNotes[i].scrollDist).toBeGreaterThanOrEqual(rootNotes[i - 1].scrollDist - 1e-6);
    }
  });

  it('enforces tap-touch discipline, reduced (0, 0) center occlusion, and intra-phrase hand continuity across all 3 charts', () => {
    const specs: Array<{ name: string; chart: ChartData; maxCenterCone: number; minSmoothRatio: number }> = [
      { name: 'Neon Cyberspace', chart: NEON_CYBERSPACE_CHART, maxCenterCone: 6, minSmoothRatio: 0.75 },
      { name: 'Nebula Drift', chart: NEBULA_DRIFT_CHART, maxCenterCone: 6, minSmoothRatio: 1.0 },
      { name: 'Cinder to Crystal', chart: CINDER_TO_CRYSTAL_CHART, maxCenterCone: 8, minSmoothRatio: 0 },
    ];

    for (const { name, chart, maxCenterCone, minSmoothRatio } of specs) {
      const sorted = [...chart.notes].sort((a, b) => a.beat - b.beat);

      // 1. No isolated single touch sandwiched (<= 0.5 beats on both sides) between tap notes
      let strayTouches = 0;
      for (let i = 1; i < sorted.length - 1; i++) {
        const n = sorted[i];
        if (n.type !== 'touch') continue;
        const prev = sorted[i - 1];
        const next = sorted[i + 1];
        if (
          n.beat - prev.beat <= 0.5 + 1e-4 &&
          next.beat - n.beat <= 0.5 + 1e-4 &&
          prev.type === 'tap' &&
          next.type === 'tap'
        ) {
          strayTouches++;
        }
      }
      expect(strayTouches, `${name} stray touches`).toBe(0);

      // 2. Reduced (0, 0) center-cone occlusion (|x| <= 0.35 && |y| <= 0.35)
      const centerNotes = sorted.filter((n) => Math.abs(n.x) <= 0.35 && Math.abs(n.y) <= 0.35);
      expect(centerNotes.length, `${name} center cone count`).toBeLessThanOrEqual(maxCenterCone);

      let occlusionPairs = 0;
      for (let i = 0; i < centerNotes.length; i++) {
        for (let j = i + 1; j < centerNotes.length; j++) {
          if (centerNotes[j].beat - centerNotes[i].beat <= 1.0 + 1e-4) {
            const dist = Math.hypot(centerNotes[j].x - centerNotes[i].x, centerNotes[j].y - centerNotes[i].y);
            if (dist <= 0.3) occlusionPairs++;
          }
        }
      }
      expect(occlusionPairs, `${name} center occlusion pairs`).toBe(0);

      // 3. Intra-phrase hand continuity & motif transitions
      let totalIntra = 0;
      let smoothIntra = 0;
      let tightFastCount = 0;
      let maxTightFastStep = 0;
      let motifRelocations = 0;
      if (name === 'Nebula Drift') {
        for (let i = 1; i < sorted.length; i++) {
          const prev = sorted[i - 1];
          const curr = sorted[i];
          const prevNodes = prev.nodes ?? [];
          const pEndBeat = prevNodes.length > 0 ? prevNodes[prevNodes.length - 1].beat : prev.beat;
          const pEndX = prevNodes.length > 0 ? (prevNodes[prevNodes.length - 1].x ?? prev.x) : prev.x;
          const pEndY = prevNodes.length > 0 ? (prevNodes[prevNodes.length - 1].y ?? prev.y) : prev.y;
          if (curr.beat - pEndBeat < 1.0 - 1e-4) {
            totalIntra++;
            if (Math.hypot(curr.x - pEndX, curr.y - pEndY) <= 0.95) smoothIntra++;
          }
        }
      } else {
        const hands: Array<{ endBeat: number; endX: number; endY: number }> = [
          { endBeat: -10, endX: -1, endY: 0 },
          { endBeat: -10, endX: 1, endY: 0 },
        ];
        for (let i = 0; i < sorted.length; ) {
          const b = sorted[i].beat;
          const group: NoteData[] = [];
          while (i < sorted.length && Math.abs(sorted[i].beat - b) < 1e-4) {
            group.push(sorted[i]);
            i++;
          }
          const assign = (idx: number, n: NoteData) => {
            const dt = b - hands[idx].endBeat;
            const dist = Math.hypot(n.x - hands[idx].endX, n.y - hands[idx].endY);
            if (dt > 0 && dt <= 0.3 + 1e-4) {
              tightFastCount++;
              maxTightFastStep = Math.max(maxTightFastStep, dist);
            }
            if (dt > 0 && dist > 0.9) {
              motifRelocations++;
            }
            if (dt < 0.75 - 1e-4) {
              totalIntra++;
              if (dist <= 0.95) smoothIntra++;
            }
            const nNodes = n.nodes ?? [];
            hands[idx] = {
              endBeat: nNodes.length > 0 ? nNodes[nNodes.length - 1].beat : n.beat,
              endX: nNodes.length > 0 ? (nNodes[nNodes.length - 1].x ?? n.x) : n.x,
              endY: nNodes.length > 0 ? (nNodes[nNodes.length - 1].y ?? n.y) : n.y,
            };
          };
          if (group.length === 1) {
            const n = group[0];
            const d0 = Math.hypot(n.x - hands[0].endX, n.y - hands[0].endY);
            const d1 = Math.hypot(n.x - hands[1].endX, n.y - hands[1].endY);
            const avail0 = hands[0].endBeat <= b - 1e-4;
            const avail1 = hands[1].endBeat <= b - 1e-4;
            const idx = avail0 && avail1 ? (d0 <= d1 ? 0 : 1) : avail0 ? 0 : 1;
            assign(idx, n);
          } else if (group.length === 2) {
            const [a, c] = group;
            const dDirect =
              Math.hypot(a.x - hands[0].endX, a.y - hands[0].endY) +
              Math.hypot(c.x - hands[1].endX, c.y - hands[1].endY);
            const dSwap =
              Math.hypot(c.x - hands[0].endX, c.y - hands[0].endY) +
              Math.hypot(a.x - hands[1].endX, a.y - hands[1].endY);
            if (dDirect <= dSwap) {
              assign(0, a);
              assign(1, c);
            } else {
              assign(0, c);
              assign(1, a);
            }
          }
        }
      }
      if (name === 'Cinder to Crystal') {
        expect(tightFastCount).toBeGreaterThan(0);
        expect(maxTightFastStep).toBeLessThanOrEqual(1.25);
        expect(motifRelocations).toBeGreaterThanOrEqual(20);
      } else {
        expect(totalIntra, `${name} intra-phrase step count`).toBeGreaterThan(0);
        expect(smoothIntra / totalIntra, `${name} smooth intra-phrase ratio`).toBeGreaterThanOrEqual(minSmoothRatio);
      }
    }
  });
});
