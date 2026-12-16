import type React from 'react';
import type * as THREE from 'three';
import type { JudgementType, ResolvedEvent } from '../../types/game';
import type { PreparedNote } from '../../utils/chartRuntime';
import { resolveTriggerEvents, isTriggerEventUnsupported } from '../../shared/triggers';
import { recycleBurst } from '../../hooks/useNoteEffects';
import type { TouchJudgeState } from '../../systems/tapJudge';
import { isSharedGeo } from './softShapeTextures';
import type { SlideMeshSet, SlideRt } from './canvasHelpers';
import { disposeGroup } from './noteMeshFactory';
import type { ActiveBurstItem } from './renderEffectsFrame';

export interface PlayStateControllerDeps {
  eventsRef: React.MutableRefObject<ResolvedEvent[]>;
  nextEventIdxRef: React.MutableRefObject<number>;
  currentTextRef: React.MutableRefObject<{
    text: string;
    endTime: number | null;
    x?: number;
    y?: number;
    fontSize?: number;
    color?: string;
  } | null>;
  currentNoteColorRef: React.MutableRefObject<string | null>;
  currentBgRef: React.MutableRefObject<{ gradientStart: string; gradientEnd: string } | null>;
  noteMeshesRef: React.MutableRefObject<
    Map<string, { group: THREE.Group; projectionGroup: THREE.Group }>
  >;
  slideMeshesRef: React.MutableRefObject<Map<string, SlideMeshSet>>;
  activeBurstsRef: React.MutableRefObject<ActiveBurstItem[]>;
  judgedNotesRef: React.MutableRefObject<Set<string>>;
  songEndedRef: React.MutableRefObject<boolean>;
  resolvedRef: React.MutableRefObject<PreparedNote[]>;
  lastWindowRef: React.MutableRefObject<{
    firstIdx: number;
    lastIdx: number;
    notes: PreparedNote[] | null;
  }>;
  totalNotesRef: React.MutableRefObject<number>;
  lastNoteTimeRef: React.MutableRefObject<number>;
  maxSlideSpanRef: React.MutableRefObject<number>;
  judgedCountRef: React.MutableRefObject<number>;
  touchTrackRef: React.MutableRefObject<Map<string, TouchJudgeState>>;
  slideStateRef: React.MutableRefObject<Map<string, SlideRt>>;
  playStartTimeRef: React.MutableRefObject<number>;
  gameTimeRef: React.MutableRefObject<number>;
  lastTickTimeRef: React.MutableRefObject<number>;
  eventByIdRef: React.MutableRefObject<Map<string, ResolvedEvent>>;

  resetAmbientBg: () => void;
  applyBgEvent: (evt: { gradientStart?: string; gradientEnd?: string; duration?: number }) => void;
}

export function disposeNoteMeshEntry(entry: { group: THREE.Group; projectionGroup: THREE.Group }): void {
  entry.group.removeFromParent();
  entry.projectionGroup.removeFromParent();
  disposeGroup(entry.group);
  disposeGroup(entry.projectionGroup);
}

export function disposeSlideMeshSet(sm: SlideMeshSet): void {
  sm.nodes.forEach((nd) => {
    nd.group.removeFromParent();
    if (nd.proj) nd.proj.removeFromParent();
    disposeGroup(nd.group);
    if (nd.proj) disposeGroup(nd.proj);
  });
  sm.pipes.forEach((p) => {
    p.mesh.removeFromParent();
    if (!isSharedGeo(p.geo)) p.geo.dispose();
    p.mat.dispose();
  });
}

export function createPlayStateController(deps: PlayStateControllerDeps) {
  const {
    eventsRef,
    nextEventIdxRef,
    currentTextRef,
    currentNoteColorRef,
    currentBgRef,
    noteMeshesRef,
    slideMeshesRef,
    activeBurstsRef,
    judgedNotesRef,
    songEndedRef,
    resolvedRef,
    lastWindowRef,
    totalNotesRef,
    lastNoteTimeRef,
    maxSlideSpanRef,
    judgedCountRef,
    touchTrackRef,
    slideStateRef,
    playStartTimeRef,
    gameTimeRef,
    lastTickTimeRef,
    eventByIdRef,
    resetAmbientBg,
    applyBgEvent,
  } = deps;

  const rebuildEventState = (upToTime: number) => {
    const events = eventsRef.current;
    nextEventIdxRef.current = 0;
    currentTextRef.current = null;
    currentNoteColorRef.current = null;
    currentBgRef.current = null;
    resetAmbientBg();

    while (
      nextEventIdxRef.current < events.length &&
      events[nextEventIdxRef.current].timeSec <= upToTime
    ) {
      const evt = events[nextEventIdxRef.current];
      switch (evt.eventType) {
        case 'speed_change':
          break;
        case 'text_display':
          if (evt.text) {
            const duration = evt.textDuration ?? 2;
            const endTime = duration > 0 ? evt.timeSec + duration : null;
            if (endTime == null || endTime > upToTime) {
              currentTextRef.current = {
                text: evt.text,
                endTime,
                x: evt.x,
                y: evt.y,
                fontSize: evt.fontSize,
                color: evt.color,
              };
            } else {
              currentTextRef.current = null;
            }
          }
          break;
        case 'note_color_change':
          if (evt.noteColor) currentNoteColorRef.current = evt.noteColor;
          break;
        case 'bg_change':
          applyBgEvent(evt);
          break;
        default:
          break;
      }
      nextEventIdxRef.current++;
    }
  };

  const computeChartStats = () => {
    const resolved = resolvedRef.current;
    let total = 0;
    let lastT = 0;
    let maxSlideSpan = 0;
    for (const n of resolved) {
      const counted = !(n.fake || n.noScore);
      if (counted) total++;
      if (n.type === 'slide') {
        const childCount = n.resolvedNodes?.length ?? 0;
        if (counted) total += childCount;
        let lastChildT = n.timeSec;
        if (n.resolvedNodes) {
          for (const nd of n.resolvedNodes) {
            if (nd.timeSec > lastChildT) lastChildT = nd.timeSec;
            if (nd.timeSec > lastT) lastT = nd.timeSec;
          }
        }
        const span = lastChildT - n.timeSec;
        if (span > maxSlideSpan) maxSlideSpan = span;
      }
      if (n.timeSec > lastT) lastT = n.timeSec;
    }
    totalNotesRef.current = total;
    lastNoteTimeRef.current = lastT;
    maxSlideSpanRef.current = maxSlideSpan;
  };

  /**
   * 编辑器改谱增量同步：只销毁被删除或类型/节点数发生改变的音符 Mesh，
   * 其余仍有效的 Mesh 原地保留并先置为不可见（下帧 renderNotesFrame 会按新窗口恢复可见并更新变换），
   * 避免每次增删改音符都销毁重建整屏 GPU 资源。
   */
  const syncEditorChartState = (noteIndex: Map<string, PreparedNote>) => {
    noteMeshesRef.current.forEach((entry, id) => {
      const n = noteIndex.get(id);
      if (!n || n.type === 'slide' || entry.group.userData.noteShape !== n.type) {
        disposeNoteMeshEntry(entry);
        noteMeshesRef.current.delete(id);
      } else {
        entry.group.visible = false;
        entry.projectionGroup.visible = false;
      }
    });
    slideMeshesRef.current.forEach((sm, id) => {
      const n = noteIndex.get(id);
      const nodeCount = n ? 1 + (n.resolvedNodes?.length ?? 0) : -1;
      if (!n || n.type !== 'slide' || sm.nodes.length !== nodeCount) {
        disposeSlideMeshSet(sm);
        slideMeshesRef.current.delete(id);
      } else {
        sm.nodes.forEach((nd) => {
          nd.group.visible = false;
          if (nd.proj) nd.proj.visible = false;
        });
        sm.pipes.forEach((p) => {
          p.mesh.visible = false;
        });
      }
    });
    lastWindowRef.current = { firstIdx: 0, lastIdx: 0, notes: null };
    computeChartStats();
    rebuildEventState(gameTimeRef.current);
  };

  const resetPlayState = (startSecOverride?: number) => {
    noteMeshesRef.current.forEach(disposeNoteMeshEntry);
    noteMeshesRef.current.clear();
    slideMeshesRef.current.forEach(disposeSlideMeshSet);
    slideMeshesRef.current.clear();
    activeBurstsRef.current.forEach((b) => {
      b.group.removeFromParent();
      recycleBurst(b.group);
    });
    activeBurstsRef.current = [];
    judgedNotesRef.current.clear();
    songEndedRef.current = false;
    for (const n of resolvedRef.current) n.extraHitRegions = undefined;
    lastWindowRef.current = { firstIdx: 0, lastIdx: 0, notes: null };

    const resolved = resolvedRef.current;
    computeChartStats();
    judgedCountRef.current = 0;
    touchTrackRef.current.clear();
    slideStateRef.current.clear();

    playStartTimeRef.current =
      typeof startSecOverride === 'number' && Number.isFinite(startSecOverride) && startSecOverride >= 0
        ? startSecOverride
        : gameTimeRef.current;
    if (playStartTimeRef.current > 0) {
      for (const n of resolved) {
        if (n.timeSec < playStartTimeRef.current) judgedNotesRef.current.add(n.id);
        if (n.type === 'slide') {
          const count = 1 + (n.resolvedNodes?.length ?? 0);
          for (let i = 0; i < count; i++) {
            const t = i === 0 ? n.timeSec : (n.resolvedNodes?.[i - 1]?.timeSec ?? n.timeSec);
            if (t < playStartTimeRef.current) judgedNotesRef.current.add(`${n.id}#${i}`);
          }
        }
      }
    }
    nextEventIdxRef.current = 0;
    currentTextRef.current = null;
    currentNoteColorRef.current = null;
    currentBgRef.current = null;
    resetAmbientBg();
    lastTickTimeRef.current = 0;
  };

  const handleEvent = (evt: ResolvedEvent, currentTime: number) => {
    switch (evt.eventType) {
      case 'speed_change':
        break;
      case 'text_display':
        if (evt.text) {
          const duration = evt.textDuration ?? 2;
          currentTextRef.current = {
            text: evt.text,
            endTime: duration > 0 ? currentTime + duration : null,
            x: evt.x,
            y: evt.y,
            fontSize: evt.fontSize,
            color: evt.color,
          };
        }
        break;
      case 'note_color_change':
        if (evt.noteColor) {
          currentNoteColorRef.current = evt.noteColor;
        }
        break;
      case 'bg_change':
        applyBgEvent(evt);
        break;
      default:
        break;
    }
  };

  const dispatchNoteTrigger = (note: PreparedNote, judgement: JudgementType): void => {
    if (!note.trigger) return;
    const evts = resolveTriggerEvents(note, judgement, (id) => eventByIdRef.current.get(id));
    const now = gameTimeRef.current;
    for (const e of evts) {
      if (isTriggerEventUnsupported(e)) continue;
      handleEvent({ ...e, timeSec: now } as ResolvedEvent, now);
    }
  };

  return {
    rebuildEventState,
    resetPlayState,
    syncEditorChartState,
    handleEvent,
    dispatchNoteTrigger,
  };
}
