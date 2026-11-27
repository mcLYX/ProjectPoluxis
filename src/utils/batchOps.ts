import type { ChartData, EasingType, NoteData, NoteType, SlideNodeData } from '../types/game';
import { easingXY } from './easing';
import { applyLayerTransform, unapplyLayerTransform } from './layers';
import { roundCoord } from './editorCoords';
import { applyDslToNote } from './editorRules';

export type BatchOp =
  | 'ToTap' | 'ToTouch' | 'ToSlide' | 'MkChain' | 'SplitChain'
  | 'Fill'
  | 'FlipX' | 'FlipY' | 'FlipXY' | 'UseRule' | 'MoveToLayer'
  | 'Clone' | 'Delete';

export interface SelectedUnit {
  id: string;
  isChild: boolean;
  beat: number;
  x: number;
  y: number;
  type: NoteType;
  color?: string;
  angle?: number;
  easing?: EasingType;
  headId: string;
  childIndex?: number;
}

export interface BatchOpContext {
  chart: ChartData;
  selectedNoteIds: string[];
  selectedUnits: SelectedUnit[];
  /** 实际填充步长（自由吸附已在调用方折算为 1/16）。 */
  snap: number;
  currentBeat: number;
  /** 指定图层在指定拍的合成偏移；用时停止/图层流速无关的时间语义。 */
  offsetAt: (layerId: string | undefined, beat: number) => { x: number; y: number };
  dsl: string;
  /** MoveToLayer 的目标图层 id；'' 表示默认根图层。 */
  targetLayerId?: string;
  /** Fill 的二维轨迹缓动名（EASING_TYPES 之一）。 */
  easing?: string;
}

export interface BatchOpResult {
  notes: NoteData[];
  /** undefined = 保持当前选择；null = 清空；数组 = 重新选中这些 id。 */
  selection?: string[] | null;
}

type ChainUnit = {
  id: string;
  beat: number;
  x: number;
  y: number;
  angle?: number;
  easing?: EasingType;
  selected: boolean;
};

const rnd = () => Math.random().toString(36).slice(2, 8);

export function resolveSelectedUnits(chart: ChartData, selectedNoteIds: string[]): SelectedUnit[] {
  const sel = new Set(selectedNoteIds);
  const units: SelectedUnit[] = [];
  for (const n of chart.notes) {
    if (sel.has(n.id)) {
      units.push({
        id: n.id, isChild: false, beat: n.beat, x: n.x, y: n.y,
        type: n.type, color: n.color, angle: n.angle, easing: n.easing, headId: n.id,
      });
    }
    n.nodes?.forEach((nd, i) => {
      const id = `${n.id}#${i + 1}`;
      if (!sel.has(id)) return;
      units.push({
        id, isChild: true, beat: nd.beat, x: nd.x, y: nd.y,
        type: n.type, color: n.color,
        angle: nd.angle ?? n.angle, easing: nd.easing ?? n.easing,
        headId: n.id, childIndex: i + 1,
      });
    });
  }
  return units.sort((a, b) => a.beat - b.beat);
}

function chainUnits(head: NoteData, sel: Set<string>): ChainUnit[] {
  return [
    { id: head.id, beat: head.beat, x: head.x, y: head.y, angle: head.angle, easing: head.easing, selected: sel.has(head.id) },
    ...(head.nodes ?? []).map((nd, i) => ({
      id: `${head.id}#${i + 1}`, beat: nd.beat, x: nd.x, y: nd.y,
      angle: nd.angle, easing: nd.easing, selected: sel.has(`${head.id}#${i + 1}`),
    })),
  ];
}

function splitRuns<U extends { selected: boolean }>(units: U[]): U[][] {
  const runs: U[][] = [];
  for (const u of units) {
    const last = runs[runs.length - 1];
    if (last && last[0].selected === u.selected) last.push(u);
    else runs.push([u]);
  }
  return runs;
}

function affectedHeads(sel: Set<string>): Set<string> {
  const heads = new Set<string>();
  for (const id of sel) heads.add(id.indexOf('#') >= 0 ? id.split('#')[0] : id);
  return heads;
}

function buildNote(
  head: NoteData,
  run: ChainUnit[],
  opts: {
    type?: NoteType;
    layerId?: string;
    pos?: (u: ChainUnit) => { x: number; y: number };
    beatDelta?: number;
    keepId?: boolean;
    idPrefix?: string;
  } = {},
): NoteData {
  const first = run[0];
  const p = opts.pos ? opts.pos(first) : first;
  const keep = opts.keepId !== false && first.id === head.id;
  const note: NoteData = {
    id: keep ? head.id : `${opts.idPrefix ?? head.id}-${rnd()}`,
    beat: first.beat + (opts.beatDelta ?? 0),
    x: p.x,
    y: p.y,
    type: opts.type ?? head.type,
    ...(opts.layerId != null ? { layerId: opts.layerId } : {}),
    ...(head.color != null ? { color: head.color } : {}),
    ...((first.angle ?? head.angle) != null ? { angle: first.angle ?? head.angle } : {}),
    ...((first.easing ?? head.easing) != null ? { easing: first.easing ?? head.easing } : {}),
  };
  const children = run.slice(1).map((u) => {
    const cp = opts.pos ? opts.pos(u) : u;
    return {
      beat: u.beat + (opts.beatDelta ?? 0),
      x: cp.x,
      y: cp.y,
      ...(u.angle != null ? { angle: u.angle } : {}),
      ...(u.easing != null ? { easing: u.easing } : {}),
    };
  });
  if (children.length > 0) note.nodes = children;
  return note;
}

function rebuild(chart: ChartData, heads: Set<string>, convert: (head: NoteData) => NoteData[]): NoteData[] {
  const out: NoteData[] = [];
  for (const n of chart.notes) {
    if (heads.has(n.id)) out.push(...convert(n));
    else out.push(n);
  }
  return out.sort((a, b) => a.beat - b.beat);
}

function cloneOp(ctx: BatchOpContext): BatchOpResult | null {
  const sel = new Set(ctx.selectedNoteIds);
  const dBeat = ctx.currentBeat - ctx.selectedUnits[0].beat;
  const heads = affectedHeads(sel);
  const cloned: NoteData[] = [];
  for (const head of ctx.chart.notes) {
    if (!heads.has(head.id)) continue;
    for (const run of splitRuns(chainUnits(head, sel))) {
      if (run.length === 0 || !run[0].selected) continue;
      cloned.push(buildNote(head, run, {
        beatDelta: dBeat, layerId: head.layerId, keepId: false, idPrefix: 'clone',
      }));
    }
  }
  if (cloned.length === 0) return null;
  return {
    notes: [...ctx.chart.notes, ...cloned].sort((a, b) => a.beat - b.beat),
    selection: ctx.selectedNoteIds,
  };
}

function deleteOp(ctx: BatchOpContext): BatchOpResult {
  const sel = new Set(ctx.selectedNoteIds);
  const heads = affectedHeads(sel);
  const notes = rebuild(ctx.chart, heads, (head) => {
    const out: NoteData[] = [];
    for (const run of splitRuns(chainUnits(head, sel))) {
      if (run.length === 0 || run[0].selected) continue;
      out.push(buildNote(head, run));
    }
    return out;
  });
  return { notes, selection: null };
}

function changeTypeOp(ctx: BatchOpContext, op: Extract<BatchOp, 'ToTap' | 'ToTouch' | 'ToSlide'>): BatchOpResult {
  const sel = new Set(ctx.selectedNoteIds);
  const type: NoteType = op === 'ToTap' ? 'tap' : op === 'ToTouch' ? 'touch' : 'slide';
  const heads = affectedHeads(sel);
  const notes = rebuild(ctx.chart, heads, (head) => {
    if (head.type === type) return [head];
    return splitRuns(chainUnits(head, sel)).map((run) => buildNote(head, run, {
      type: run[0].selected ? type : head.type,
    }));
  });
  return { notes, selection: null };
}

function makeChainOp(ctx: BatchOpContext): BatchOpResult | null {
  const types = new Set(ctx.selectedUnits.map((u) => u.type));
  if (types.size !== 1 || ctx.selectedUnits.length < 2) return null;
  const sorted = [...ctx.selectedUnits].sort((a, b) => a.beat - b.beat);
  const s0 = sorted[0];
  const sn = sorted[sorted.length - 1];
  const chainUnitsOf = (head: NoteData) => chainUnits(head, new Set<string>());
  const toNode = (u: ChainUnit): SlideNodeData => ({
    beat: u.beat,
    x: u.x,
    y: u.y,
    ...(u.angle != null ? { angle: u.angle } : {}),
    ...(u.easing != null ? { easing: u.easing } : {}),
  });

  const s0Head = ctx.chart.notes.find((n) => n.id === s0.headId)!;
  const s0Chain = chainUnitsOf(s0Head);
  const s0Idx = s0Chain.findIndex((u) => u.id === s0.id);
  const prefix = s0Idx > 0 ? s0Chain.slice(0, s0Idx) : [];
  const snHead = ctx.chart.notes.find((n) => n.id === sn.headId)!;
  const snChain = chainUnitsOf(snHead);
  const snIdx = snChain.findIndex((u) => u.id === sn.id);
  const suffix = snIdx >= 0 && snIdx < snChain.length - 1 ? snChain.slice(snIdx + 1) : [];

  const headFromPrefix = prefix.length > 0;
  const headId = headFromPrefix
    ? prefix[0].id
    : (s0.isChild ? `${s0.headId}-${rnd()}` : s0.id);
  const headUnit = headFromPrefix ? prefix[0] : s0;
  const children: SlideNodeData[] = [
    ...(headFromPrefix ? prefix.slice(1) : []),
    ...(headFromPrefix ? sorted : sorted.slice(1)).map((u) => toNode({
      id: u.id, beat: u.beat, x: u.x, y: u.y, angle: u.angle, easing: u.easing, selected: true,
    })),
    ...suffix,
  ];
  const newHead: NoteData = {
    id: headId,
    beat: headUnit.beat,
    x: headUnit.x,
    y: headUnit.y,
    type: s0.type,
    ...(s0Head.color != null ? { color: s0Head.color } : {}),
    ...((headUnit.angle ?? s0Head.angle) != null ? { angle: headUnit.angle ?? s0Head.angle } : {}),
    ...((headUnit.easing ?? s0Head.easing) != null ? { easing: headUnit.easing ?? s0Head.easing } : {}),
    ...(children.length > 0 ? { nodes: children } : {}),
  };

  const heads = new Set(ctx.selectedUnits.map((u) => u.headId));
  const taken = new Set<string>([
    ...sorted.map((u) => u.id), ...prefix.map((u) => u.id), ...suffix.map((u) => u.id),
  ]);
  const notes = rebuild(ctx.chart, heads, (head) => {
    const marked = chainUnitsOf(head).map((u) => ({ ...u, taken: taken.has(u.id) }));
    if (marked.every((u) => u.taken)) return [];
    const runs: Array<Array<ChainUnit & { taken: boolean }>> = [];
    let cur: Array<ChainUnit & { taken: boolean }> = [];
    for (const u of marked) {
      if (u.taken) { if (cur.length) runs.push(cur); cur = []; }
      else cur.push(u);
    }
    if (cur.length) runs.push(cur);
    return runs.map((run) => buildNote(head, run.map((u) => ({ ...u, selected: false }))));
  });
  notes.push(newHead);
  notes.sort((a, b) => a.beat - b.beat);
  return { notes, selection: [newHead.id] };
}

function splitChainOp(ctx: BatchOpContext): BatchOpResult | null {
  const sel = new Set(ctx.selectedNoteIds);
  const heads = affectedHeads(sel);
  const valid = new Set<string>();
  for (const chainId of heads) {
    const head = ctx.chart.notes.find((n) => n.id === chainId);
    if (!head) continue;
    const units = chainUnits(head, sel);
    for (let i = 1; i < units.length; i++) {
      if (units[i - 1].selected && units[i].selected) { valid.add(chainId); break; }
    }
  }
  if (valid.size === 0) return null;
  const notes = rebuild(ctx.chart, valid, (head) => {
    const units = chainUnits(head, sel);
    const runs: ChainUnit[][] = [];
    let cur: ChainUnit[] = [];
    for (let i = 0; i < units.length; i++) {
      cur.push(units[i]);
      if (units[i].selected && units[i + 1]?.selected) { runs.push(cur); cur = []; }
    }
    if (cur.length) runs.push(cur);
    return runs.map((run) => buildNote(head, run));
  });
  return { notes, selection: null };
}

function flipOp(ctx: BatchOpContext, op: 'FlipX' | 'FlipY' | 'FlipXY'): BatchOpResult {
  const sel = new Set(ctx.selectedNoteIds);
  const flipX = op !== 'FlipY';
  const flipY = op !== 'FlipX';
  const flip = (p: { x: number; y: number }, layerId: string | undefined, beat: number) => {
    const off = ctx.offsetAt(layerId, beat) as { x: number; y: number; angle?: number };
    const scr = { x: 0, y: 0 };
    const out = { x: 0, y: 0 };
    applyLayerTransform(p.x, p.y, off, scr);
    if (flipX) scr.x = -scr.x;
    if (flipY) scr.y = -scr.y;
    unapplyLayerTransform(scr.x, scr.y, off, out);
    return {
      x: roundCoord(out.x),
      y: roundCoord(out.y),
    };
  };
  const notes = ctx.chart.notes.map((n) => {
    let next = n;
    let changed = false;
    if (sel.has(n.id)) { next = { ...n, ...flip(n, n.layerId, n.beat) }; changed = true; }
    if (n.nodes) {
      const nodes = n.nodes.map((sn, i) => {
        if (!sel.has(`${n.id}#${i + 1}`)) return sn;
        changed = true;
        return { ...sn, ...flip(sn, n.layerId, sn.beat) };
      });
      if (changed) next = { ...next, nodes };
    }
    return changed ? next : n;
  });
  return { notes };
}

function moveToLayerOp(ctx: BatchOpContext): BatchOpResult {
  const sel = new Set(ctx.selectedNoteIds);
  const toLayer = ctx.targetLayerId || undefined;
  const heads = affectedHeads(sel);
  const notes = rebuild(ctx.chart, heads, (head) => {
    if ((head.layerId ?? '') === (toLayer ?? '')) return [head];
    const keepLanding = (u: ChainUnit, layerId?: string) => {
      const from = ctx.offsetAt(head.layerId, u.beat);
      const to = ctx.offsetAt(layerId, u.beat);
      return { x: u.x + from.x - to.x, y: u.y + from.y - to.y };
    };
    return splitRuns(chainUnits(head, sel)).map((run) => {
      const layerId = run[0].selected ? toLayer : head.layerId;
      return buildNote(head, run, { layerId, pos: (u) => keepLanding(u, layerId) });
    });
  });
  return { notes, selection: null };
}

function applyRuleOp(ctx: BatchOpContext): BatchOpResult {
  const sel = new Set(ctx.selectedNoteIds);
  const notes = ctx.chart.notes.map((n) => {
    let next = n;
    let changed = false;
    if (sel.has(n.id)) {
      next = applyDslToNote(n, ctx.dsl, ctx.offsetAt(n.layerId, n.beat));
      changed = true;
    }
    if (n.nodes) {
      const nodes = n.nodes.map((sn, i) => {
        const cid = `${n.id}#${i + 1}`;
        if (!sel.has(cid)) return sn;
        changed = true;
        const tmp = applyDslToNote(
          { ...n, beat: sn.beat, x: sn.x, y: sn.y, angle: sn.angle ?? n.angle, easing: sn.easing ?? n.easing, nodes: undefined },
          ctx.dsl,
          ctx.offsetAt(n.layerId, sn.beat),
        );
        const out: SlideNodeData = { beat: tmp.beat, x: tmp.x, y: tmp.y };
        if (tmp.angle != null) out.angle = tmp.angle;
        if (tmp.easing != null) out.easing = tmp.easing;
        return out;
      });
      if (changed) next = { ...next, nodes };
    }
    return changed ? next : n;
  });
  return { notes };
}

function fillOp(ctx: BatchOpContext): BatchOpResult | null {
  // 填充轨迹是二维路径：走 easingXY 的曲线对，支持 EASING_TYPES 全部名字。
  const pair = easingXY(ctx.easing ?? 'linear');
  const out: NoteData[] = [];
  for (let i = 0; i < ctx.selectedUnits.length - 1; i++) {
    const a = ctx.selectedUnits[i];
    const b = ctx.selectedUnits[i + 1];
    let beat = Math.round((a.beat + ctx.snap) / ctx.snap) * ctx.snap;
    while (beat < b.beat - 1e-6) {
      const t = Math.max(0, Math.min(1, (beat - a.beat) / (b.beat - a.beat || 1)));
      const nx = a.x + (b.x - a.x) * pair.x(t);
      const ny = a.y + (b.y - a.y) * pair.y(t);
      out.push({
        id: `fill-${Date.now().toString().slice(-5)}-${out.length}-${i}`,
        beat: Math.round(beat * 1000) / 1000,
        x: Math.round(nx * 1000) / 1000,
        y: Math.round(ny * 1000) / 1000,
        type: a.type,
        ...(a.color != null ? { color: a.color } : {}),
        ...(a.angle != null ? { angle: a.angle } : {}),
        ...(a.easing != null ? { easing: a.easing } : {}),
      });
      beat += ctx.snap;
    }
  }
  if (out.length === 0) return null;
  return { notes: [...ctx.chart.notes, ...out].sort((a, b) => a.beat - b.beat) };
}

/** 批量操作唯一入口：所有变更一次性返回，由调用方提交 chart/selection。 */
export function runBatchOp(ctx: BatchOpContext, op: BatchOp): BatchOpResult | null {
  if (ctx.selectedUnits.length < 1) return null;
  if (op === 'Clone') return cloneOp(ctx);
  if (op === 'Delete') return deleteOp(ctx);
  if (op === 'ToTap' || op === 'ToTouch' || op === 'ToSlide') return changeTypeOp(ctx, op);
  if (op === 'MkChain') return makeChainOp(ctx);
  if (op === 'SplitChain') return splitChainOp(ctx);
  if (op === 'FlipX' || op === 'FlipY' || op === 'FlipXY') return flipOp(ctx, op);
  if (op === 'MoveToLayer') return moveToLayerOp(ctx);
  if (op === 'UseRule') return applyRuleOp(ctx);
  return fillOp(ctx);
}
