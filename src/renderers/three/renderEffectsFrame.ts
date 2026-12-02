import type React from 'react';
import * as THREE from 'three';
import {
  primaryFlowDistanceAt,
  primaryFlowSpeedAt,
  type ChartRuntime,
} from '../../utils/chartRuntime';
import { recycleBurst, recycleShatter } from '../../hooks/useNoteEffects';
import {
  _vLightMid,
  _visNoteMeshes,
  _visSlideNodes,
  _visSlidePipes,
  considerLight,
  getLightPoolCount,
  getLightPoolSlot,
  resetLightPool,
} from './canvasHelpers';
import type { BloomComposerState, ShatterSystemItem } from './sceneSetup';
import type { StageBgController } from './stageBg/types';

export interface ActiveBurstItem {
  group: THREE.Group;
  startTime: number;
  duration: number;
  baseScale: number;
  scaleTarget: number;
}

export interface RenderEffectsFrameOpts {
  now: number;
  curTime: number;
  curBeat: number;
  audioDt: number;
  globalSpeed: number;
  playing: boolean;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  ultraLightPool: THREE.PointLight[];
  activeBursts: ActiveBurstItem[];
  particleField: THREE.Points | null;
  particleVel: Float32Array | null;
  stageBgController: StageBgController | null;
  chartBgColors: { gradientStart: string; gradientEnd: string } | null;
  runtime: ChartRuntime | null;
  renderDist: number;
  shatterSystems: ShatterSystemItem[];
  bloomComposer: BloomComposerState | null;

  songEndedRef: React.MutableRefObject<boolean>;
  isEditorModeRef: React.MutableRefObject<boolean>;
  totalNotesRef: React.MutableRefObject<number>;
  judgedCountRef: React.MutableRefObject<number>;
  lastNoteTimeRef: React.MutableRefObject<number>;
  songEndTimerRef: React.MutableRefObject<number | null>;
  onSongEndRef: React.MutableRefObject<(() => void) | undefined>;
  firstFrameReportedRef: React.MutableRefObject<boolean>;
  onFirstFrameRef: React.MutableRefObject<(() => void) | undefined>;
}

export function renderEffectsAndCommitFrame(opts: RenderEffectsFrameOpts): void {
  const {
    now,
    curTime,
    curBeat,
    audioDt,
    globalSpeed,
    playing,
    scene,
    camera,
    renderer,
    ultraLightPool: pool,
    activeBursts: bursts,
    particleField,
    particleVel,
    stageBgController,
    chartBgColors,
    runtime: rtNow,
    renderDist,
    shatterSystems: shatters,
    bloomComposer,
    songEndedRef,
    isEditorModeRef,
    totalNotesRef,
    judgedCountRef,
    lastNoteTimeRef,
    songEndTimerRef,
    onSongEndRef,
    firstFrameReportedRef,
    onFirstFrameRef,
  } = opts;

  if (pool.length > 0) {
    resetLightPool(pool.length);
    for (let i = 0; i < _visNoteMeshes.length; i++) {
      const entry = _visNoteMeshes[i];
      if (!entry.group.visible) continue;
      const p = entry.group.position;
      let color: THREE.Color | null = null;
      const children = entry.group.children;
      for (let ci = 0; ci < children.length; ci++) {
        const c = children[ci];
        if (c.userData.isBorder === 'inner') {
          if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
            color = c.material.color;
            break;
          }
          if (c instanceof THREE.Line && c.material instanceof THREE.LineBasicMaterial) {
            color = c.material.color;
            break;
          }
        }
      }
      if (!color) {
        for (let ci = 0; ci < children.length; ci++) {
          const c = children[ci];
          if (c.userData.isBorder === 'outer') continue;
          if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
            color = c.material.color;
            break;
          }
        }
      }
      if (color) considerLight(p.z, p.x, p.y, color);
    }
    for (let i = 0; i < _visSlideNodes.length; i++) {
      const nd = _visSlideNodes[i];
      if (!nd.group.visible) continue;
      const p = nd.group.position;
      considerLight(p.z, p.x, p.y, nd.fill.color);
    }
    for (let i = 0; i < _visSlidePipes.length; i++) {
      const pp = _visSlidePipes[i];
      if (!pp.mesh.visible) continue;
      _vLightMid.copy(pp.mid);
      const mat = pp.mat as THREE.MeshBasicMaterial;
      considerLight(_vLightMid.z, _vLightMid.x, _vLightMid.y, mat.color);
    }
    const lightCnt = getLightPoolCount();
    for (let i = 0; i < pool.length; i++) {
      const pl = pool[i];
      if (i < lightCnt) {
        const slot = getLightPoolSlot(i);
        pl.position.set(slot.x, slot.y, slot.z);
        if (slot.color) pl.color.copy(slot.color);
        pl.intensity = Math.max(0, 4.5 - Math.abs(slot.z) * 0.18);
      } else {
        pl.position.set(0, 0, -1000);
        pl.intensity = 0;
      }
    }
  }

  let writeIdx = 0;
  for (let readIdx = 0; readIdx < bursts.length; readIdx++) {
    const b = bursts[readIdx];
    const p = (now - b.startTime) / b.duration;
    if (p >= 1) {
      b.group.removeFromParent();
      recycleBurst(b.group);
      continue;
    }
    const multiplier = 1 + (b.scaleTarget - 1) * Math.sin(p * Math.PI * 0.5);
    const s = b.baseScale * multiplier;
    b.group.scale.set(s, s, 1);
    const fade = 1 - p;
    b.group.children.forEach((c) => {
      if ((c as THREE.Line).material) ((c as THREE.Line).material as THREE.LineBasicMaterial).opacity = fade;
    });
    bursts[writeIdx++] = b;
  }
  bursts.length = writeIdx;

  const chartSpeed = rtNow ? primaryFlowSpeedAt(rtNow, curTime) : 1;
  const flowSpeed = globalSpeed * chartSpeed;

  if (particleField && particleVel) {
    const posAttr = particleField.geometry.getAttribute('position') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const zAdvance = audioDt * 36 * flowSpeed;
    const wrapFar = -renderDist;
    const tunnelLen = 5 - wrapFar;
    for (let i = 0; i < posArr.length; i += 3) {
      posArr[i] += particleVel[i];
      posArr[i + 1] += particleVel[i + 1];
      posArr[i + 2] += zAdvance;
      if (posArr[i + 2] > 5) {
        posArr[i] = (Math.random() - 0.5) * 7.0;
        posArr[i + 1] = (Math.random() - 0.5) * 4.5;
        posArr[i + 2] = wrapFar + ((posArr[i + 2] - 5) % tunnelLen);
      } else if (posArr[i + 2] < wrapFar) {
        posArr[i] = (Math.random() - 0.5) * 7.0;
        posArr[i + 1] = (Math.random() - 0.5) * 4.5;
        posArr[i + 2] = 5 - ((wrapFar - posArr[i + 2]) % tunnelLen);
      }
    }
    posAttr.needsUpdate = true;
  }

  if (stageBgController) {
    const scrollDist = rtNow ? primaryFlowDistanceAt(rtNow, curTime) : curTime;
    const flowDist = scrollDist * globalSpeed;
    stageBgController.update({
      curTime,
      beat: curBeat,
      dt: audioDt,
      chartSpeed,
      flowSpeed,
      flowDist,
      playing,
      chartBgColors,
    });
  }

  let sWrite = 0;
  for (let i = 0; i < shatters.length; i++) {
    const s = shatters[i];
    const p = (now - s.startMs) / s.duration;
    if (p >= 1) {
      s.points.removeFromParent();
      recycleShatter(s.points);
      continue;
    }
    const posAttr = s.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const dt = audioDt;
    const dragLat = Math.max(0.1, 1 - p * 1.2);
    const zDamp = Math.exp(-2.5 * dt);
    for (let k = 0; k < posArr.length; k += 3) {
      posArr[k] += s.velocities[k] * dt * dragLat;
      posArr[k + 1] += s.velocities[k + 1] * dt * dragLat;
      s.velocities[k + 2] *= zDamp;
      posArr[k + 2] += s.velocities[k + 2] * dt;
    }
    posAttr.needsUpdate = true;
    const opacity = Math.pow(1 - p, 2.2);
    (s.points.material as THREE.PointsMaterial).opacity = opacity;
    (s.points.material as THREE.PointsMaterial).size = 0.09 * (1 - p * 0.3);
    shatters[sWrite++] = s;
  }
  shatters.length = sWrite;

  if (playing && !songEndedRef.current && !isEditorModeRef.current) {
    const totalNotes = totalNotesRef.current;
    const ended =
      totalNotes > 0
        ? judgedCountRef.current >= totalNotes || curTime > lastNoteTimeRef.current + 2
        : curTime > 2;
    if (ended) {
      songEndedRef.current = true;
      songEndTimerRef.current = window.setTimeout(() => {
        onSongEndRef.current?.();
        songEndTimerRef.current = null;
      }, 800);
    }
  }

  if (bloomComposer) {
    const bc = bloomComposer;
    bc.bloomCam.position.copy(camera.position);
    bc.bloomCam.quaternion.copy(camera.quaternion);
    bc.bloomCam.updateMatrixWorld();

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(bc.bloomRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, bc.bloomCam);

    bc.bloomPass.render(renderer, bc.bloomRT, bc.bloomRT, 0, false);

    bc.overlayMat.uniforms.tDiffuse.value = bc.bloomRT.texture;
    renderer.setRenderTarget(null);
    renderer.autoClear = false;
    renderer.render(bc.overlayScene, bc.overlayCam);
    renderer.autoClear = true;
  } else {
    renderer.render(scene, camera);
  }

  if (!firstFrameReportedRef.current) {
    firstFrameReportedRef.current = true;
    onFirstFrameRef.current?.();
  }
}
