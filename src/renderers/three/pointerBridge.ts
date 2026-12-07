import type React from 'react';
import type * as THREE from 'three';
import type { StoryboardPointerBridge } from '../../types/storyboard';
import { liveDragStore } from '../../stores/liveDragStore';

export interface PointerMathCache {
  rc: THREE.Raycaster;
  ndc: THREE.Vector2;
  plane: THREE.Plane;
  hit: THREE.Vector3;
}

export interface CanvasPointerControllerDeps {
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  containerRectRef: React.MutableRefObject<DOMRect | null>;
  pointerMathRef: React.MutableRefObject<PointerMathCache | null>;
  pointersRef: React.MutableRefObject<
    Map<number, { x: number; y: number; down: boolean; active: boolean; type: string }>
  >;
  dragPointerIdRef: React.MutableRefObject<number | null>;
  pointerDownStartRef: React.MutableRefObject<{ x: number; y: number } | null>;
  dragLiveXRef: React.MutableRefObject<number>;
  dragLiveYRef: React.MutableRefObject<number>;
  dragFinalCommitRef: React.MutableRefObject<boolean>;
  isDraggingRef: React.MutableRefObject<boolean>;
  clickSelectedRef: React.MutableRefObject<boolean>;
  multiDragUnitsRef: React.MutableRefObject<Array<{ id: string; x: number; y: number; beat: number }> | null>;
  onSelectEditorNoteRef: React.MutableRefObject<((id: string | null) => void) | undefined>;
  isEditorModeRef: React.MutableRefObject<boolean>;
  getStoryboardBridge: () => StoryboardPointerBridge | null | undefined;
}

export function createCanvasPointerController(deps: CanvasPointerControllerDeps) {
  const {
    containerRef,
    cameraRef,
    containerRectRef,
    pointerMathRef,
    pointersRef,
    dragPointerIdRef,
    pointerDownStartRef,
    dragLiveXRef,
    dragLiveYRef,
    dragFinalCommitRef,
    isDraggingRef,
    clickSelectedRef,
    multiDragUnitsRef,
    onSelectEditorNoteRef,
    isEditorModeRef,
    getStoryboardBridge,
  } = deps;

  const updatePointer = (
    pointerId: number,
    cx: number,
    cy: number,
    down: boolean,
    pointerType: string = 'mouse',
  ) => {
    if (!containerRef.current || !cameraRef.current || !pointerMathRef.current) return;
    const r = containerRectRef.current ?? containerRef.current.getBoundingClientRect();
    const { rc, ndc, plane, hit } = pointerMathRef.current;
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(ndc, cameraRef.current);
    if (rc.ray.intersectPlane(plane, hit)) {
      const isTouchLike = pointerType === 'touch' || pointerType === 'pen';
      const active = isTouchLike ? down : true;
      const bridge = getStoryboardBridge();
      const blocked = !!bridge && down && bridge.blockedIds.has(pointerId);
      pointersRef.current.set(pointerId, {
        x: hit.x,
        y: hit.y,
        down: down && !blocked,
        active,
        type: pointerType,
      });
      if (down && !blocked && dragPointerIdRef.current === null) {
        dragPointerIdRef.current = pointerId;
        pointerDownStartRef.current = { x: hit.x, y: hit.y };
        dragLiveXRef.current = NaN;
        dragLiveYRef.current = NaN;
        dragFinalCommitRef.current = false;
      }
    }
  };

  const removePointer = (pointerId: number) => {
    pointersRef.current.delete(pointerId);
    if (dragPointerIdRef.current === pointerId) {
      dragPointerIdRef.current = null;
      pointerDownStartRef.current = null;
      const wasDragging = isDraggingRef.current;
      if (!wasDragging && clickSelectedRef.current) {
        clickSelectedRef.current = false;
        liveDragStore.clear();
        onSelectEditorNoteRef.current?.(null);
      }
      if (wasDragging || multiDragUnitsRef.current) dragFinalCommitRef.current = true;
      isDraggingRef.current = false;
    }
  };

  const isPointerBlocked = (pointerId: number): boolean => {
    if (isEditorModeRef.current) return false;
    const b = getStoryboardBridge();
    if (!b) return false;
    b.syncBlocked?.();
    return b.blockedIds.has(pointerId);
  };

  const isAnyPointerInside = (x: number, y: number, half: number): boolean => {
    for (const p of pointersRef.current.values()) {
      if (!p.active) continue;
      if (Math.abs(p.x - x) < half && Math.abs(p.y - y) < half) return true;
    }
    return false;
  };

  return {
    updatePointer,
    removePointer,
    isPointerBlocked,
    isAnyPointerInside,
  };
}
