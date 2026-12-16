import type {
  BpmPoint,
  ChartData,
  EventData,
  EventType,
  LayerData,
  NoteData,
  SlideNodeData,
} from '../../types/game';
import { beatToSecondsMultiBpm } from '../../utils/beatTime';
import { roundCoord } from '../../utils/editorCoords';
import { applyDslToNote } from '../../utils/editorRules';
import { buildLayerTree, layerOffsetAt, applyLayerTransform, unapplyLayerTransform, noteLayerIdx } from '../../utils/layers';
import { TEXT_SAFETY_SCENES } from '../../utils/textSafety';
import { playheadStore } from '../../stores/playheadStore';
import { confirmAction } from '../../stores/confirmStore';
import { safePrompt } from '../SafeTextInput';

export interface EditorMutationsOpts {
  chart: ChartData;
  snapSubdivision: number;
  editorLayerId: string | null;
  editorDsl: string;
  validBatchRange: { start: number; end: number } | null;
  notesInBatch: NoteData[];
  t: (key: string, params?: Record<string, string | number>) => string;
  chainOffsetAt: (layerId: string | undefined, beat: number) => { x: number; y: number };
  scheduleOffsetRecheck: () => void;
  onUpdateChart: (
    updated: ChartData,
    opts?: { labelKey?: string; coalesceKey?: string | null; reset?: boolean },
  ) => void;
  onEditorLayerChange: (id: string | null) => void;
  onSetBatchSelection: (sel: { startBeat: number | null; endBeat: number | null }) => void;
  onSelectNote: (id: string | null) => void;
  setConfirmBatchDelete: (v: boolean) => void;
}

export function useEditorMutations(opts: EditorMutationsOpts) {
  const {
    chart,
    snapSubdivision,
    editorLayerId,
    editorDsl,
    validBatchRange,
    notesInBatch,
    t,
    chainOffsetAt,
    scheduleOffsetRecheck,
    onUpdateChart,
    onEditorLayerChange,
    onSetBatchSelection,
    onSelectNote,
    setConfirmBatchDelete,
  } = opts;

  const getBpmList = (): BpmPoint[] => chart.metadata.bpmlist ?? [];

  const getBpmAtBeatLocal = (beat: number): number => {
    const bpmlist = getBpmList();
    if (bpmlist.length === 0) return chart.metadata.bpm;
    let bpm = chart.metadata.bpm;
    for (const p of bpmlist) {
      if (p.beat > beat) break;
      bpm = p.bpm;
    }
    return bpm;
  };

  const handleAddBpmPoint = () => {
    const snappedBeat =
      Math.round(playheadStore.getSnapshot().beat / snapSubdivision) * snapSubdivision;
    if (snappedBeat <= 0) return;
    const currentBpm = getBpmAtBeatLocal(snappedBeat);
    const newPoint: BpmPoint = { beat: snappedBeat, bpm: currentBpm };
    const bpmlist = [...getBpmList(), newPoint].sort((a, b) => a.beat - b.beat);
    onUpdateChart({ ...chart, metadata: { ...chart.metadata, bpmlist } });
  };

  const handleUpdateBpmPoint = (idx: number, updates: Partial<BpmPoint>) => {
    const bpmlist = getBpmList()
      .map((p, i) => (i === idx ? { ...p, ...updates } : p))
      .sort((a, b) => a.beat - b.beat)
      .filter((p) => p.beat > 0);
    onUpdateChart({
      ...chart,
      metadata: { ...chart.metadata, bpmlist: bpmlist.length > 0 ? bpmlist : undefined },
    });
  };

  const handleDeleteBpmPoint = (idx: number) => {
    const bpmlist = getBpmList().filter((_, i) => i !== idx);
    onUpdateChart({
      ...chart,
      metadata: { ...chart.metadata, bpmlist: bpmlist.length > 0 ? bpmlist : undefined },
    });
  };

  const layerList: LayerData[] = chart.layers ?? [];
  const layerNoteCounts = new Map<string, number>();
  for (const n of chart.notes) {
    const k = n.layerId ?? '';
    layerNoteCounts.set(k, (layerNoteCounts.get(k) ?? 0) + 1);
  }
  const layerNoteCount = (id: string) => layerNoteCounts.get(id) ?? 0;

  const setLayers = (layers: LayerData[]) =>
    onUpdateChart({ ...chart, layers: layers.length > 0 ? layers : undefined });

  const handleAddLayer = (asChild: boolean) => {
    const id = `lyr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const name = `${t('editor.layer.newName')} ${layerList.length + 1}`;
    const parent = asChild && editorLayerId ? editorLayerId : undefined;
    setLayers([...layerList, parent ? { id, parentId: parent, name } : { id, name }]);
    onEditorLayerChange(id);
  };

  const handleDeleteLayer = (id: string) => {
    void confirmAction({
      title: t('common.delete'),
      message: t('editor.layer.confirmDelete'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      const doomed = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const l of layerList) {
          if (l.parentId && doomed.has(l.parentId) && !doomed.has(l.id)) {
            doomed.add(l.id);
            grew = true;
          }
        }
      }
      const next = layerList.filter((l) => !doomed.has(l.id));
      onUpdateChart({
        ...chart,
        layers: next.length > 0 ? next : undefined,
        notes: chart.notes.filter((n) => !n.layerId || !doomed.has(n.layerId)),
      });
      if (editorLayerId && doomed.has(editorLayerId)) onEditorLayerChange(null);
    });
  };

  const handleRenameLayer = async (id: string) => {
    const cur = layerList.find((l) => l.id === id)?.name ?? '';
    const name = await safePrompt(
      t('editor.layer.renamePrompt'),
      cur,
      TEXT_SAFETY_SCENES.layerName,
      t('editor.layers'),
    );
    if (name === null) return;
    const trimmed = name.trim();
    setLayers(layerList.map((l) => (l.id === id ? { ...l, name: trimmed || l.name } : l)));
  };

  const layerTreeRows: Array<{ l: LayerData; depth: number }> = [];
  {
    const byParent = new Map<string | undefined, LayerData[]>();
    for (const l of layerList) {
      const key = l.parentId || undefined;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key)!.push(l);
    }
    const walk = (parent: string | undefined, depth: number) => {
      for (const l of byParent.get(parent) ?? []) {
        layerTreeRows.push({ l, depth });
        walk(l.id, depth + 1);
      }
    };
    walk(undefined, 0);
  }

  const eventTargetLayerId = editorLayerId ?? '';
  const eventTargetName =
    eventTargetLayerId === ''
      ? t('editor.layer.defaultRoot')
      : layerList.find((l) => l.id === eventTargetLayerId)?.name || eventTargetLayerId;

  const getEvents = (): EventData[] => {
    if (eventTargetLayerId === '') return chart.events ?? [];
    return layerList.find((l) => l.id === eventTargetLayerId)?.events ?? [];
  };

  const handleAddEvent = (type: EventType) => {
    if (type === 'offset_change') scheduleOffsetRecheck();
    const snappedBeat =
      Math.round(playheadStore.getSnapshot().beat / snapSubdivision) * snapSubdivision;
    const newEvent: EventData = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'event',
      eventType: type,
      beat: snappedBeat,
      ...(type === 'speed_change' ? { speed: 1.0 } : {}),
      ...(type === 'text_display' ? { text: 'New Text', textDuration: 2 } : {}),
      ...(type === 'note_color_change' ? { noteColor: '#00f0ff' } : {}),
      ...(type === 'bg_change' ? { gradientStart: '#050c1e', gradientEnd: '#1b072c' } : {}),
      ...(type === 'offset_change'
        ? { offsetX: 0, offsetY: 0, angle: 0, duration: 0, easing: 'linear' }
        : {}),
    };
    const targetIsLayer =
      eventTargetLayerId !== '' && layerList.some((l) => l.id === eventTargetLayerId);
    if (!targetIsLayer) {
      const events = [...(chart.events ?? []), newEvent].sort((a, b) => a.beat - b.beat);
      onUpdateChart({ ...chart, events });
      return;
    }
    const layers = layerList.map((l) =>
      l.id === eventTargetLayerId
        ? { ...l, events: [...(l.events ?? []), newEvent].sort((a, b) => a.beat - b.beat) }
        : l,
    );
    onUpdateChart({ ...chart, layers });
  };

  const handleUpdateEvent = (id: string, updates: Partial<EventData>) => {
    const prevEvt = getEvents().find((e) => e.id === id);
    if (prevEvt?.eventType === 'offset_change' || updates.eventType === 'offset_change') {
      scheduleOffsetRecheck();
    }
    let topHit = false;
    let nextTop = chart.events;
    if (nextTop?.some((e) => e.id === id)) {
      topHit = true;
      nextTop = nextTop
        .map((e) => (e.id === id ? { ...e, ...updates } : e))
        .sort((a, b) => a.beat - b.beat);
    }
    let layerHit = false;
    const nextLayers = layerList.map((l) => {
      if (!l.events?.some((e) => e.id === id)) return l;
      layerHit = true;
      return {
        ...l,
        events: l.events
          .map((e) => (e.id === id ? { ...e, ...updates } : e))
          .sort((a, b) => a.beat - b.beat),
      };
    });
    if (!topHit && !layerHit) return;
    const updated: ChartData = { ...chart };
    if (topHit) updated.events = nextTop;
    if (layerHit) updated.layers = nextLayers;
    onUpdateChart(updated);
  };

  const handleDeleteEvent = (id: string) => {
    if (getEvents().find((e) => e.id === id)?.eventType === 'offset_change') {
      scheduleOffsetRecheck();
    }
    let topHit = false;
    const topEvents = chart.events ?? [];
    const nextTop = topEvents.filter((e) => e.id !== id);
    if (nextTop.length !== topEvents.length) topHit = true;
    let layerHit = false;
    const nextLayers = layerList.map((l) => {
      if (!l.events?.some((e) => e.id === id)) return l;
      layerHit = true;
      const ne = l.events.filter((e) => e.id !== id);
      return { ...l, events: ne.length > 0 ? ne : undefined };
    });
    if (!topHit && !layerHit) return;
    const updated: ChartData = { ...chart };
    if (topHit) updated.events = nextTop.length > 0 ? nextTop : undefined;
    if (layerHit) updated.layers = nextLayers;
    onUpdateChart(updated);
  };

  const handleBatchClone = () => {
    if (!validBatchRange || notesInBatch.length === 0) return;
    const targets =
      editorLayerId === null
        ? notesInBatch
        : notesInBatch.filter((n) => (n.layerId ?? '') === editorLayerId);
    if (targets.length === 0) return;
    const deltaBeat = playheadStore.getSnapshot().beat - validBatchRange.start;
    const clonedNotes: NoteData[] = targets.map((n, idx) => ({
      ...n,
      id: `clone-${Date.now().toString().slice(-4)}-${idx}`,
      beat: Math.round((n.beat + deltaBeat) * 1000) / 1000,
      nodes: n.nodes?.map((sn) => ({
        ...sn,
        beat: Math.round((sn.beat + deltaBeat) * 1000) / 1000,
      })),
    }));
    const updatedNotes = [...chart.notes, ...clonedNotes].sort((a, b) => a.beat - b.beat);
    onUpdateChart({ ...chart, notes: updatedNotes });
  };

  const handleBatchDelete = () => {
    if (!validBatchRange) return;
    const remaining = chart.notes.filter(
      (n) => n.beat < validBatchRange.start - 0.001 || n.beat > validBatchRange.end + 0.001,
    );
    onUpdateChart({ ...chart, notes: remaining });
    onSetBatchSelection({ startBeat: null, endBeat: null });
    setConfirmBatchDelete(false);
    onSelectNote(null);
  };

  const flipAxis = (bx: number, by: number, layerId: string | undefined, beat: number, axis: 'x' | 'y') => {
    const off = chainOffsetAt(layerId, beat);
    const scr = { x: 0, y: 0 };
    const out = { x: 0, y: 0 };
    applyLayerTransform(bx, by, off, scr);
    if (axis === 'x') scr.x = -scr.x;
    else scr.y = -scr.y;
    unapplyLayerTransform(scr.x, scr.y, off, out);
    return { x: roundCoord(out.x), y: roundCoord(out.y) };
  };

  const handleBatchFlipX = () => {
    if (!validBatchRange || notesInBatch.length === 0) return;
    const flipIds = new Set(notesInBatch.map((n) => n.id));
    const updatedNotes = chart.notes.map((n) =>
      flipIds.has(n.id)
        ? {
            ...n,
            ...flipAxis(n.x, n.y, n.layerId, n.beat, 'x'),
            nodes: n.nodes?.map((sn) => ({
              ...sn,
              ...flipAxis(sn.x, sn.y, n.layerId, sn.beat, 'x'),
            })),
          }
        : n,
    );
    onUpdateChart({ ...chart, notes: updatedNotes });
  };

  const handleBatchFlipY = () => {
    if (!validBatchRange || notesInBatch.length === 0) return;
    const flipIds = new Set(notesInBatch.map((n) => n.id));
    const updatedNotes = chart.notes.map((n) =>
      flipIds.has(n.id)
        ? {
            ...n,
            ...flipAxis(n.x, n.y, n.layerId, n.beat, 'y'),
            nodes: n.nodes?.map((sn) => ({
              ...sn,
              ...flipAxis(sn.x, sn.y, n.layerId, sn.beat, 'y'),
            })),
          }
        : n,
    );
    onUpdateChart({ ...chart, notes: updatedNotes });
  };

  const handleBatchApplyRule = () => {
    if (!validBatchRange || notesInBatch.length === 0) return;
    const dsl = editorDsl;
    const ruleIds = new Set(notesInBatch.map((n) => n.id));
    const dslTree = buildLayerTree(chart);
    const dslMeta = chart.metadata;
    const offAt = (n: NoteData, beat: number) =>
      layerOffsetAt(
        dslTree,
        noteLayerIdx(dslTree, n),
        beatToSecondsMultiBpm(beat, dslMeta.bpm, dslMeta.offset, dslMeta.bpmlist),
      );
    const updatedNotes = chart.notes.map((n) => {
      if (!ruleIds.has(n.id)) return n;
      const applied = applyDslToNote(n, dsl, offAt(n, n.beat));
      if (!n.nodes || n.nodes.length === 0) return applied;
      const nodes = n.nodes.map((sn) => {
        const tmp = applyDslToNote(
          {
            ...applied,
            beat: sn.beat,
            x: sn.x,
            y: sn.y,
            angle: sn.angle ?? applied.angle,
            easing: sn.easing ?? applied.easing,
            nodes: undefined,
          },
          dsl,
          offAt(n, sn.beat),
        );
        const out: SlideNodeData = {
          beat: tmp.beat,
          x: tmp.x,
          y: tmp.y,
        };
        if (tmp.angle != null) out.angle = tmp.angle;
        if (tmp.easing != null) out.easing = tmp.easing;
        return out;
      });
      return { ...applied, nodes };
    });
    onUpdateChart({ ...chart, notes: updatedNotes });
  };

  return {
    getBpmList,
    getBpmAtBeatLocal,
    handleAddBpmPoint,
    handleUpdateBpmPoint,
    handleDeleteBpmPoint,
    layerList,
    layerNoteCount,
    setLayers,
    handleAddLayer,
    handleDeleteLayer,
    handleRenameLayer,
    layerTreeRows,
    eventTargetLayerId,
    eventTargetName,
    getEvents,
    handleAddEvent,
    handleUpdateEvent,
    handleDeleteEvent,
    handleBatchClone,
    handleBatchDelete,
    handleBatchFlipX,
    handleBatchFlipY,
    handleBatchApplyRule,
  };
}
