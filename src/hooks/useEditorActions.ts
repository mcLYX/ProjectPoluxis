import { useCallback } from 'react';
import type React from 'react';
import { globalAudio } from '../audio/AudioManager';
import type { EditorTool, MarqueeMode, QuickCreateDelta } from '../components/VisualChartEditor';
import { playheadStore } from '../playheadStore';
import { selectionStore } from '../selectionStore';
import type { ChartData, NoteData } from '../types/game';
import { beatToSecondsMultiBpm } from '../utils/beatTime';
import { firstSlideNodeLaterThan, normalizePlaceBeat, roundCoord, shiftSelectedChildIds } from '../utils/editorCoords';
import { applyDslToNote } from '../utils/editorRules';
import { buildLayerTree, layerOffsetAt, unapplyLayerTransform, type LayerOffset } from '../utils/layers';

type ChartUpdateOpts = { labelKey?: string; coalesceKey?: string; skipHistory?: boolean };

export interface UseEditorActionsParams {
  gameState: 'menu' | 'playing' | 'paused' | 'editor';
  currentChart: ChartData;
  currentChartRef: React.RefObject<ChartData>;
  setCurrentChart: (updater: ChartData | ((prev: ChartData) => ChartData), opts?: ChartUpdateOpts) => void;
  gameTime: number;
  setGameTime: React.Dispatch<React.SetStateAction<number>>;
  audioOffsetMs: number;
  hasCustomAudio: boolean;
  editorPreviewPlaying: boolean;
  setEditorPreviewPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  snapSubdivision: number;
  editorTool: EditorTool;
  setEditorTool: React.Dispatch<React.SetStateAction<EditorTool>>;
  editorToolRef: React.RefObject<EditorTool>;
  setIsMultiSelect: React.Dispatch<React.SetStateAction<boolean>>;
  effectiveMultiSelect: boolean;
  selectedNoteId: string | null;
  placeTargetLayerId: string;
  editorDslRef: React.RefObject<string>;
}

type QcSlideEntry = NonNullable<QuickCreateDelta['slides']>[number];

export function useEditorActions(p: UseEditorActionsParams) {
  const {
    gameState,
    currentChart,
    currentChartRef,
    setCurrentChart,
    gameTime,
    setGameTime,
    audioOffsetMs,
    hasCustomAudio,
    editorPreviewPlaying,
    setEditorPreviewPlaying,
    snapSubdivision,
    editorTool,
    setEditorTool,
    editorToolRef,
    setIsMultiSelect,
    effectiveMultiSelect,
    selectedNoteId,
    placeTargetLayerId,
    editorDslRef,
  } = p;

  const pauseEditorPreview = useCallback(() => {
    if (!editorPreviewPlaying) return;
    globalAudio.pause();
    setGameTime(globalAudio.getCurrentTime());
    setEditorPreviewPlaying(false);
  }, [editorPreviewPlaying, setGameTime, setEditorPreviewPlaying]);

  const handleEditorTogglePlay = useCallback(() => {
    if (editorPreviewPlaying) {
      pauseEditorPreview();
    } else {
      globalAudio.setOffset(audioOffsetMs / 1000);
      if (!hasCustomAudio) {
        const scoreKey = currentChart.metadata.synthScoreId ?? currentChart.metadata.title;
        globalAudio.setSynthesizedTrack(currentChart.metadata.bpm, scoreKey);
      }
      globalAudio.play(gameTime);
      setEditorPreviewPlaying(true);
    }
  }, [editorPreviewPlaying, pauseEditorPreview, audioOffsetMs, hasCustomAudio, currentChart.metadata.bpm, currentChart.metadata.synthScoreId, currentChart.metadata.title, gameTime, setEditorPreviewPlaying]);

  const handleSeekBeat = useCallback((beat: number, opts?: { snap?: boolean }) => {
    const snappedBeat = opts?.snap === false ? beat : Math.round(beat / snapSubdivision) * snapSubdivision;
    const targetSec = beatToSecondsMultiBpm(
      snappedBeat,
      currentChart.metadata.bpm,
      currentChart.metadata.offset || 0,
      currentChart.metadata.bpmlist,
    );
    setGameTime(targetSec);
    if (gameState === 'playing' || (gameState === 'editor' && editorPreviewPlaying)) {
      globalAudio.seek(targetSec);
    }
  }, [snapSubdivision, currentChart.metadata.bpm, currentChart.metadata.offset, currentChart.metadata.bpmlist, setGameTime, gameState, editorPreviewPlaying]);

  const handleEditorStepBeat = useCallback((dir: 1 | -1) => {
    pauseEditorPreview();
    const step = snapSubdivision || 0.25;
    const cur = playheadStore.getSnapshot().beat;
    const eps = 1e-6;
    handleSeekBeat(
      dir > 0
        ? Math.ceil((cur + eps) / step) * step
        : Math.floor((cur - eps) / step) * step,
    );
  }, [pauseEditorPreview, snapSubdivision, handleSeekBeat]);

  const handleEditorWheel = useCallback((e: React.WheelEvent) => {
    if (gameState !== 'editor') return;
    handleEditorStepBeat(e.deltaY > 0 ? 1 : -1);
  }, [gameState, handleEditorStepBeat]);

  const handlePlaceEditorNote = useCallback((x: number, y: number, beat?: number, offset?: { x: number; y: number; angle?: number }): { id: string; x: number; y: number; beat: number } | null => {
    const exactBeat = normalizePlaceBeat(beat ?? playheadStore.getSnapshot().beat);
    const bPos = { x: 0, y: 0 };
    if (offset) unapplyLayerTransform(x, y, offset, bPos);
    else { bPos.x = x; bPos.y = y; }
    const bx = roundCoord(bPos.x);
    const by = roundCoord(bPos.y);

    const noteType: NoteData['type'] =
      editorTool === 'place-slide' ? 'slide' : editorTool === 'place-touch' ? 'touch' : 'tap';

    const base = selectedNoteId ? selectedNoteId.split('#')[0] : null;
    const sel = base ? currentChartRef.current.notes.find((n) => n.id === base) : undefined;

    if (editorTool === 'place-slide' && sel && sel.type === noteType) {
      const hash = selectedNoteId ? selectedNoteId.indexOf('#') : -1;
      const selIdx = hash >= 0 ? parseInt(selectedNoteId!.slice(hash + 1), 10) - 1 : -1;
      const selNode = hash >= 0 ? sel.nodes?.[selIdx] : undefined;
      const selBeat = selNode ? selNode.beat : sel.beat;
      if (exactBeat >= selBeat - 0.001) {
        const existingNodes = sel.nodes ?? [];
        const insertAt = firstSlideNodeLaterThan(existingNodes, exactBeat);
        const newBeat = exactBeat;
        const childIndex = insertAt >= 0 ? insertAt : existingNodes.length;
        const childId = `${sel.id}#${childIndex + 1}`;
        setCurrentChart((prev) => {
          const updatedNotes = prev.notes.map((n) => {
            if (n.id !== sel.id) return n;
            const nodes = n.nodes ?? [];
            const newNode = { beat: newBeat, x: bx, y: by };
            return {
              ...n,
              nodes: insertAt >= 0 && insertAt <= nodes.length
                ? [...nodes.slice(0, insertAt), newNode, ...nodes.slice(insertAt)]
                : [...nodes, newNode],
            };
          });
          return { ...prev, notes: updatedNotes };
        });
        const prevIds = selectionStore.getSnapshot().ids;
        const idsForNew = insertAt >= 0 ? shiftSelectedChildIds(prevIds, sel.id, insertAt) : prevIds;
        selectionStore.setFocus(childId);
        if (effectiveMultiSelect) {
          selectionStore.setIds(idsForNew.includes(childId) ? idsForNew : [...idsForNew, childId]);
        } else {
          selectionStore.setIds([childId]);
        }
        return { id: childId, x: bx, y: by, beat: newBeat };
      }
    }

    const newNoteId = `ed-${Math.random().toString(36).slice(2, 9)}`;
    const dslNote = applyDslToNote(
      { id: newNoteId, beat: exactBeat, x: bx, y: by, type: noteType, nodes: [] },
      editorDslRef.current,
      offset,
    );
    const newNote: NoteData =
      placeTargetLayerId && placeTargetLayerId !== ''
        ? { ...dslNote, layerId: placeTargetLayerId }
        : dslNote;
    selectionStore.setFocus(newNoteId);
    if (effectiveMultiSelect) {
      selectionStore.setIds((prev) => (prev.includes(newNoteId) ? prev : [...prev, newNoteId]));
    } else {
      selectionStore.setIds([newNoteId]);
    }
    setCurrentChart((prev) => ({ ...prev, notes: [...prev.notes, newNote].sort((a, b) => a.beat - b.beat) }));
    return { id: newNoteId, x: newNote.x, y: newNote.y, beat: newNote.beat };
  }, [editorTool, selectedNoteId, placeTargetLayerId, effectiveMultiSelect, currentChartRef, setCurrentChart, editorDslRef]);

  const handleMoveEditorNote = useCallback((id: string, x: number, y: number, beat?: number) => {
    const hashIdx = id.indexOf('#');
    if (hashIdx >= 0) {
      const base = id.slice(0, hashIdx);
      const childIdx = parseInt(id.slice(hashIdx + 1)) - 1;
      setCurrentChart((prev) => {
        const updatedNotes = prev.notes.map((n) => {
          if (n.id !== base || !n.nodes || childIdx < 0 || childIdx >= n.nodes.length) return n;
          const nodes = n.nodes.map((sn, i) => (i === childIdx ? { ...sn, x, y, ...(beat != null ? { beat } : {}) } : sn));
          return { ...n, nodes };
        });
        return { ...prev, notes: updatedNotes };
      });
      return;
    }
    setCurrentChart((prev) => {
      const updatedNotes = prev.notes.map((n) => (n.id === id ? { ...n, x, y, ...(beat != null ? { beat } : {}) } : n));
      return { ...prev, notes: updatedNotes };
    });
  }, [setCurrentChart]);

  const handleSelectEditorNote = useCallback((id: string | null) => {
    if (id === null) {
      selectionStore.setFocus(null);
      if (!effectiveMultiSelect) selectionStore.setIds([]);
      return;
    }
    if (effectiveMultiSelect) {
      const wasSelected = selectionStore.getSnapshot().ids.includes(id);
      selectionStore.setIds((prev) => (wasSelected ? prev.filter((x) => x !== id) : [...prev, id]));
      if (wasSelected) {
        selectionStore.setFocus((cur) => (cur === id ? null : cur));
      } else {
        selectionStore.setFocus(id);
      }
    } else {
      selectionStore.setFocus(id);
      selectionStore.setIds([id]);
    }
  }, [effectiveMultiSelect]);

  const handleToggleMultiSelect = useCallback(() => {
    setIsMultiSelect((v) => !v);
  }, [setIsMultiSelect]);

  const handleSetEditorTool = useCallback((tool: EditorTool) => {
    const prev = editorToolRef.current;
    setEditorTool(tool);
    if (tool === 'select' && prev !== 'select') {
      setIsMultiSelect(false);
    }
  }, [editorToolRef, setEditorTool, setIsMultiSelect]);

  const handleSelectNotes = useCallback((ids: string[] | null) => {
    selectionStore.setIds(ids ?? []);
    selectionStore.setFocus(null);
  }, []);

  const handleMarqueeSelect = useCallback((hitIds: string[], mode: MarqueeMode) => {
    selectionStore.setIds((prev) => {
      const set = new Set(prev);
      if (mode === 'normal') return hitIds;
      if (mode === 'add') {
        for (const id of hitIds) set.add(id);
        return Array.from(set);
      }
      if (mode === 'subtract') {
        for (const id of hitIds) set.delete(id);
        return Array.from(set);
      }
      for (const id of hitIds) {
        if (set.has(id)) set.delete(id);
        else set.add(id);
      }
      return Array.from(set);
    });
    selectionStore.setFocus(null);
  }, []);

  const handleMoveEditorNotes = useCallback((positions: Array<{ id: string; x: number; y: number; beat: number }>) => {
    if (positions.length === 0) return;
    const headMap = new Map<string, { x: number; y: number; beat: number }>();
    const childMap = new Map<string, { x: number; y: number; beat: number }>();
    for (const pos of positions) {
      if (pos.id.includes('#')) childMap.set(pos.id, pos);
      else headMap.set(pos.id, pos);
    }
    setCurrentChart((prev) => {
      const updatedNotes = prev.notes.map((n) => {
        const hp = headMap.get(n.id);
        let next = n;
        let changed = false;
        if (hp) {
          next = { ...n, x: hp.x, y: hp.y, beat: hp.beat };
          changed = true;
        }
        if (n.nodes && n.nodes.length > 0) {
          const nodes = n.nodes.map((sn, i) => {
            const cp = childMap.get(`${n.id}#${i + 1}`);
            if (!cp) return sn;
            changed = true;
            return { ...sn, x: cp.x, y: cp.y, beat: cp.beat };
          });
          if (changed) next = { ...next, nodes };
        }
        return changed ? next : n;
      }).sort((a, b) => a.beat - b.beat);
      return { ...prev, notes: updatedNotes };
    });
  }, [setCurrentChart]);

  const handleApplyQuickCreateDelta = useCallback((delta: QuickCreateDelta) => {
    const qcTree = buildLayerTree(currentChartRef.current);
    const qcIdx = qcTree.byId[placeTargetLayerId] ?? 0;
    const qcMeta = currentChartRef.current.metadata;
    const qcBase = (x: number, y: number, beat: number) => {
      const o = layerOffsetAt(
        qcTree,
        qcIdx,
        beatToSecondsMultiBpm(beat, qcMeta.bpm, qcMeta.offset, qcMeta.bpmlist),
      );
      const bPos = { x: 0, y: 0 };
      unapplyLayerTransform(x, y, o, bPos);
      return { x: roundCoord(bPos.x), y: roundCoord(bPos.y), off: o };
    };
    const qcLayer = placeTargetLayerId ? { layerId: placeTargetLayerId } : {};

    const newTaps: NoteData[] = (delta.taps ?? []).map((t) => {
      const b = qcBase(t.x, t.y, t.beat);
      return {
        ...applyDslToNote(
          { id: `qc-${Math.random().toString(36).slice(2, 9)}`, beat: t.beat, x: b.x, y: b.y, type: 'tap' },
          editorDslRef.current,
          b.off,
        ),
        ...qcLayer,
      };
    });
    const newTouches: NoteData[] = (delta.touches ?? []).map((t) => {
      const b = qcBase(t.x, t.y, t.beat);
      return {
        ...applyDslToNote(
          { id: `qc-${Math.random().toString(36).slice(2, 9)}`, beat: t.beat, x: b.x, y: b.y, type: 'touch' },
          editorDslRef.current,
          b.off,
        ),
        ...qcLayer,
      };
    });

    const slidePatches: Array<{ matchId: string | null; head: QcSlideEntry; off: LayerOffset }> =
      (delta.slides ?? []).map((s: QcSlideEntry) => {
        const hb = qcBase(s.headX, s.headY, s.headBeat);
        return {
          matchId: null,
          off: hb.off,
          head: {
            ...s,
            headX: hb.x,
            headY: hb.y,
            nodes: (s.nodes ?? []).map((nd) => {
              const nb = qcBase(nd.x, nd.y, nd.beat);
              return { ...nd, x: nb.x, y: nb.y };
            }),
          },
        };
      });

    setCurrentChart((prev) => {
      const slidesUpdate = [...prev.notes];
      for (const patch of slidePatches) {
        const h = patch.head;
        const existingIdx = slidesUpdate.findIndex((n) =>
          n.type === 'slide'
          && Math.abs(n.beat - h.headBeat) < 1e-3
          && Math.abs(n.x - h.headX) < 1e-2
          && Math.abs(n.y - h.headY) < 1e-2,
        );
        if (existingIdx >= 0) {
          patch.matchId = slidesUpdate[existingIdx].id;
          const existing = slidesUpdate[existingIdx];
          const curNodes = existing.nodes ? [...existing.nodes] : [];
          for (const newNode of h.nodes) {
            const dupIdx = curNodes.findIndex((n) => Math.abs(n.beat - newNode.beat) < 1e-3);
            if (dupIdx >= 0) {
              curNodes[dupIdx] = { ...curNodes[dupIdx], ...newNode };
            } else {
              curNodes.push(newNode);
            }
          }
          curNodes.sort((a, b) => a.beat - b.beat);
          slidesUpdate[existingIdx] = { ...existing, nodes: curNodes };
        }
      }

      const newSlides: NoteData[] = slidePatches
        .filter((s) => s.matchId === null)
        .map((s) => ({
          ...applyDslToNote(
            {
              id: `qc-${Math.random().toString(36).slice(2, 9)}`,
              beat: s.head.headBeat,
              x: s.head.headX,
              y: s.head.headY,
              type: 'slide',
              nodes: [...s.head.nodes],
            },
            editorDslRef.current,
            s.off,
          ),
          ...qcLayer,
        }));

      const updatedNotes = [...slidesUpdate, ...newTaps, ...newTouches, ...newSlides]
        .sort((a, b) => a.beat - b.beat);
      return { ...prev, notes: updatedNotes };
    }, { labelKey: 'editor.historyQuickCreate', coalesceKey: 'quick-create' });

    selectionStore.clear();
  }, [placeTargetLayerId, currentChartRef, setCurrentChart, editorDslRef]);

  const handlePlaceEditorNoteFromViewport = useCallback(
    (x: number, y: number, beatArg?: number) => {
      const meta = currentChartRef.current.metadata;
      const b = beatArg ?? playheadStore.getSnapshot().beat;
      const t = beatToSecondsMultiBpm(b, meta.bpm, meta.offset, meta.bpmlist);
      const tree = buildLayerTree(currentChartRef.current);
      const idx = tree.byId[placeTargetLayerId] ?? 0;
      const off = layerOffsetAt(tree, idx, t);
      return handlePlaceEditorNote(x, y, b, off);
    },
    [placeTargetLayerId, handlePlaceEditorNote, currentChartRef],
  );

  return {
    pauseEditorPreview,
    handleEditorTogglePlay,
    handleSeekBeat,
    handleEditorStepBeat,
    handleEditorWheel,
    handlePlaceEditorNote,
    handleMoveEditorNote,
    handleSelectEditorNote,
    handleToggleMultiSelect,
    handleSetEditorTool,
    handleSelectNotes,
    handleMarqueeSelect,
    handleMoveEditorNotes,
    handleApplyQuickCreateDelta,
    handlePlaceEditorNoteFromViewport,
  };
}
