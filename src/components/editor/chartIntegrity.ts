import {
  NOTE_X_RANGE,
  NOTE_Y_RANGE,
  type ChartData,
  type EventData,
  type TriggerAction,
} from '../../types/game';
import { beatToSecondsMultiBpm } from '../../utils/beatTime';
import { buildLayerTree, layerOffsetAt, applyLayerTransform, unapplyLayerTransform, noteLayerIdx } from '../../utils/layers';
import { isTriggerEventUnsupported } from '../../shared/triggers';

export type CheckKind =
  | 'negativeBeat'
  | 'chainOrder'
  | 'coordRange'
  | 'bgOnNonRootLayer'
  | 'triggerUnsupported';

export interface CheckIssue {
  kind: CheckKind;
  cat: string;
  detail: string;
  targetBeat: number;
  targetId?: string;
  isEvent?: boolean;
}

export interface OffsetIssue {
  noteId: string;
  nodeIdx: number;
  beat: number;
  landing: { x: number; y: number };
  keepBase: { x: number; y: number } | null;
  clampBase: { x: number; y: number };
}

type LayerTreeT = ReturnType<typeof buildLayerTree>;
type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

const X_MIN = -NOTE_X_RANGE;
const X_MAX = NOTE_X_RANGE;
const Y_MIN = -NOTE_Y_RANGE;
const Y_MAX = NOTE_Y_RANGE;

export function runChartIntegrityCheck(chart: ChartData, t: TranslateFn): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const checkTree = buildLayerTree(chart);
  const landingOf = (x: number, y: number, beat: number, layerId?: string) => {
    const timeSec = beatToSecondsMultiBpm(
      beat,
      chart.metadata.bpm,
      chart.metadata.offset,
      chart.metadata.bpmlist,
    );
    const off = layerOffsetAt(checkTree, noteLayerIdx(checkTree, { layerId }), timeSec);
    return { x: x + off.x, y: y + off.y };
  };

  for (const note of chart.notes) {
    if (note.beat < -1e-6) {
      issues.push({
        kind: 'negativeBeat',
        cat: t('editor.checkCatNegative'),
        detail: `${t('editor.checkTypeNote')} ${note.id} · ${t('editor.beat')} ${note.beat.toFixed(2)}`,
        targetBeat: note.beat,
        targetId: note.id,
      });
    }
    const landing = landingOf(note.x, note.y, note.beat, note.layerId);
    if (
      landing.x < X_MIN - 1e-6 ||
      landing.x > X_MAX + 1e-6 ||
      landing.y < Y_MIN - 1e-6 ||
      landing.y > Y_MAX + 1e-6
    ) {
      issues.push({
        kind: 'coordRange',
        cat: t('editor.checkCatCoord'),
        detail: `${t('editor.checkTypeNote')} ${note.id} · x=${landing.x.toFixed(2)}, y=${landing.y.toFixed(2)}`,
        targetBeat: note.beat,
        targetId: note.id,
      });
    }
    if (note.nodes && note.nodes.length) {
      let prevBeat = note.beat;
      let prevLabel = t('editor.headNode');
      for (let i = 0; i < note.nodes.length; i++) {
        const sn = note.nodes[i];
        const nodeLabel = t('editor.nodeN', { n: i + 1 });
        if (sn.beat < -1e-6) {
          issues.push({
            kind: 'negativeBeat',
            cat: t('editor.checkCatNegative'),
            detail: `${t('editor.checkTypeNote')} ${note.id} · ${nodeLabel} · ${t('editor.beat')} ${sn.beat.toFixed(2)}`,
            targetBeat: sn.beat,
            targetId: note.id,
          });
        }
        const snx = typeof sn.x === 'number' ? sn.x : note.x;
        const sny = typeof sn.y === 'number' ? sn.y : note.y;
        const snLanding = landingOf(snx, sny, sn.beat, note.layerId);
        if (
          snLanding.x < X_MIN - 1e-6 ||
          snLanding.x > X_MAX + 1e-6 ||
          snLanding.y < Y_MIN - 1e-6 ||
          snLanding.y > Y_MAX + 1e-6
        ) {
          issues.push({
            kind: 'coordRange',
            cat: t('editor.checkCatCoord'),
            detail: `${t('editor.checkTypeNote')} ${note.id} · ${nodeLabel} · x=${snLanding.x.toFixed(2)}, y=${snLanding.y.toFixed(2)}`,
            targetBeat: sn.beat,
            targetId: note.id,
          });
        }
        if (sn.beat < prevBeat - 1e-6) {
          issues.push({
            kind: 'chainOrder',
            cat: t('editor.checkCatChainOrder'),
            detail: `${t('editor.checkTypeNote')} ${note.id} · ${nodeLabel} (${t('editor.beat')} ${sn.beat.toFixed(2)}) < ${prevLabel} (${prevBeat.toFixed(2)})`,
            targetBeat: sn.beat,
            targetId: note.id,
          });
        }
        prevBeat = sn.beat;
        prevLabel = nodeLabel;
      }
    }
  }

  for (const evt of chart.events ?? []) {
    if (evt.beat < -1e-6) {
      issues.push({
        kind: 'negativeBeat',
        cat: t('editor.checkCatNegative'),
        detail: `${t('editor.checkTypeEvent')} ${evt.id} · ${t('editor.beat')} ${evt.beat.toFixed(2)}`,
        targetBeat: evt.beat,
        isEvent: true,
      });
    }
  }

  const evtById: { [id: string]: EventData } = {};
  for (const e of chart.events ?? []) if (e.id) evtById[e.id] = e;
  for (const l of chart.layers ?? []) for (const e of l.events ?? []) if (e.id) evtById[e.id] = e;
  for (const note of chart.notes) {
    if (!note.trigger) continue;
    const acts: TriggerAction[] = [];
    for (const a of note.trigger.onMiss ?? []) acts.push(a);
    for (const k in note.trigger.onHit ?? {}) {
      for (const a of (note.trigger.onHit as Record<string, TriggerAction[] | undefined>)[k] ?? []) {
        acts.push(a);
      }
    }
    for (const a of acts) {
      const refId = (a as { ref?: string }).ref;
      const target = typeof refId === 'string' ? evtById[refId] : a;
      if (!target || !isTriggerEventUnsupported(target as Parameters<typeof isTriggerEventUnsupported>[0])) {
        continue;
      }
      issues.push({
        kind: 'triggerUnsupported',
        cat: t('editor.checkCatTrigger'),
        detail: `${t('editor.checkTypeNote')} ${note.id} · ${t('editor.evt.speed')}/${t('editor.evt.offset')}`,
        targetBeat: note.beat,
        targetId: note.id,
      });
    }
  }

  for (const lay of chart.layers ?? []) {
    if (!lay.parentId) continue;
    for (const evt of lay.events ?? []) {
      if (evt.eventType !== 'bg_change') continue;
      issues.push({
        kind: 'bgOnNonRootLayer',
        cat: t('editor.checkCatLayer'),
        detail: t('editor.checkBgNonRoot', { layer: lay.name || lay.id }),
        targetBeat: evt.beat,
        isEvent: true,
      });
    }
  }

  issues.sort((a, b) => a.targetBeat - b.targetBeat);
  return issues;
}

function landingXY(
  tree: LayerTreeT,
  c: ChartData,
  x: number,
  y: number,
  beat: number,
  layerId?: string,
): { x: number; y: number } {
  const t = beatToSecondsMultiBpm(beat, c.metadata.bpm, c.metadata.offset, c.metadata.bpmlist);
  const off = layerOffsetAt(tree, noteLayerIdx(tree, { layerId }), t);
  const out = { x: 0, y: 0 };
  applyLayerTransform(x, y, off, out);
  return out;
}

export function snapshotChartLandings(c: ChartData): { [key: string]: { x: number; y: number } } {
  const tree = buildLayerTree(c);
  const snap: { [key: string]: { x: number; y: number } } = {};
  for (const n of c.notes) {
    snap[n.id] = landingXY(tree, c, n.x, n.y, n.beat, n.layerId);
    (n.nodes ?? []).forEach((sn, i) => {
      snap[`${n.id}#${i + 1}`] = landingXY(tree, c, sn.x, sn.y, sn.beat, n.layerId);
    });
  }
  return snap;
}

export function computeOffsetIssues(
  c: ChartData,
  snap: { [key: string]: { x: number; y: number } },
): OffsetIssue[] {
  const tree = buildLayerTree(c);
  const issues: OffsetIssue[] = [];
  const clamp01 = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const consider = (
    baseX: number,
    baseY: number,
    beat: number,
    layerId: string | undefined,
    noteId: string,
    nodeIdx: number,
    key: string,
  ) => {
    const landing = landingXY(tree, c, baseX, baseY, beat, layerId);
    const cx = clamp01(landing.x, X_MIN, X_MAX);
    const cy = clamp01(landing.y, Y_MIN, Y_MAX);
    if (cx === landing.x && cy === landing.y) return;
    const prev = snap[key];
    if (!prev) return;
    if (
      prev.x < X_MIN - 1e-6 ||
      prev.x > X_MAX + 1e-6 ||
      prev.y < Y_MIN - 1e-6 ||
      prev.y > Y_MAX + 1e-6
    ) {
      return;
    }
    const t = beatToSecondsMultiBpm(beat, c.metadata.bpm, c.metadata.offset, c.metadata.bpmlist);
    const off = layerOffsetAt(tree, noteLayerIdx(tree, { layerId }), t);
    const keepBase = { x: 0, y: 0 };
    const clampBase = { x: 0, y: 0 };
    unapplyLayerTransform(prev.x, prev.y, off, keepBase);
    unapplyLayerTransform(cx, cy, off, clampBase);
    issues.push({
      noteId,
      nodeIdx,
      beat,
      landing,
      keepBase,
      clampBase,
    });
  };
  for (const n of c.notes) {
    consider(n.x, n.y, n.beat, n.layerId, n.id, 0, n.id);
    (n.nodes ?? []).forEach((sn, i) => {
      consider(sn.x, sn.y, sn.beat, n.layerId, n.id, i + 1, `${n.id}#${i + 1}`);
    });
  }
  return issues;
}

export function applyOffsetFixToChart(
  c: ChartData,
  issue: OffsetIssue,
  mode: 'keep' | 'clamp',
): ChartData | null {
  const base = mode === 'keep' ? issue.keepBase : issue.clampBase;
  if (!base) return null;
  const notes = c.notes.map((n) => {
    if (n.id !== issue.noteId) return n;
    if (issue.nodeIdx === 0) return { ...n, x: base.x, y: base.y };
    const nodes = (n.nodes ?? []).map((sn, i) =>
      i === issue.nodeIdx - 1 ? { ...sn, x: base.x, y: base.y } : sn,
    );
    return { ...n, nodes };
  });
  return { ...c, notes };
}
