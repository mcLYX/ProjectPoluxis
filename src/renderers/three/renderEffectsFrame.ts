import type React from 'react';
import * as THREE from 'three';
import {
  primaryFlowDistanceAt,
  primaryFlowSpeedAt,
  type ChartRuntime,
} from '../../utils/chartRuntime';
import { recycleBurst, recycleShatter } from '../../hooks/useNoteEffects';
import {
  _visNoteMeshes,
  _visSlideNodes,
  _visSlidePipes,
  considerLight,
  getLightPoolCount,
  getLightPoolSlot,
  resetLightPool,
} from './canvasHelpers';
import {
  TAP_SIZE,
  TOUCH_SIZE,
  SLIDE_SIZE,
} from '../../shared/gameplaySpec';
import { OUTLINE_BLOOM_LAYER } from '../../gameplayConstants';
import {
  PARTICLE_NEAR_Z,
  calcParticleActiveCount,
  setClassicBgColors,
  type BloomComposerState,
  type ClassicBgState,
  type ShatterSystemItem,
  type UltraPipeLightUniforms,
} from './sceneSetup';
import type { StageBgController } from './stageBg/types';
import type { TimingBarOverlay } from './timingBarOverlay';

const NOTE_LIGHT_POOL_MAX = 8;
const _noteLightPos = Array.from(
  { length: NOTE_LIGHT_POOL_MAX },
  () => new THREE.Vector4(0, 0, 0, 0),
);
const _noteLightCol = Array.from(
  { length: NOTE_LIGHT_POOL_MAX },
  () => new THREE.Vector4(0, 0, 0, 0),
);
const _noteLightShape = Array.from(
  { length: NOTE_LIGHT_POOL_MAX },
  () => new THREE.Vector4(3.84, 1, 0, -1),
);
const _noteLightEnd = Array.from(
  { length: NOTE_LIGHT_POOL_MAX },
  () => new THREE.Vector4(0, 0, 0, 0),
);
const _noteLightDists = new Array<number>(NOTE_LIGHT_POOL_MAX).fill(Infinity);
const _tmpNoteWorldPos = new THREE.Vector3();
const _tmpNoteDir = new THREE.Vector3();
const _tmpPipeDirB = new THREE.Vector3();
const _bloomClearColor = new THREE.Color();

/**
 * 为参与描边 Bloom 的可见材质懒缓存一份专用于离屏线性空间 (sourceRT) 的克隆材质。
 *
 * 根因：Three.js 的 WebGLRenderer.setProgram 按 `material` 实例缓存 `outputColorSpace`。
 * 主 Pass 渲染到屏幕 (`SRGBColorSpace`)，紧接着 Bloom Pass 渲染到离屏 `sourceRT`
 * (`LinearSRGBColorSpace`)。若两遍复用同一材质实例，每帧每个描边/管道材质都会来回失效
 * 两次，触发昂贵的 `getParameters()` + `getProgramCacheKey()` + `getProgram()`。分离克隆材质后，
 * 主材质保持 sRGB 缓存、克隆材质保持 LinearSRGB 缓存，且监听原材质 `dispose` 自动释放。
 */
const _bloomMatCache = new WeakMap<THREE.Material, THREE.Material>();
const _bloomSwappedObjs: Array<THREE.Mesh | THREE.Line> = [];
const _bloomSwappedMats: THREE.Material[] = [];

function getOrSyncBloomMaterial(mat: THREE.Material): THREE.Material {
  let clone = _bloomMatCache.get(mat);
  if (!clone) {
    clone = mat.clone();
    // 管道裁剪平面每帧原地更新 constant，直接共享数组引用以零拷贝实时同步。
    if (mat.clippingPlanes) clone.clippingPlanes = mat.clippingPlanes;
    _bloomMatCache.set(mat, clone);
    const ownedClone = clone;
    mat.addEventListener('dispose', () => {
      ownedClone.dispose();
      _bloomMatCache.delete(mat);
    });
  }
  clone.opacity = mat.opacity;
  clone.transparent = mat.transparent;
  clone.blending = mat.blending;
  if (clone.clippingPlanes !== mat.clippingPlanes) {
    clone.clippingPlanes = mat.clippingPlanes;
  }
  if (
    (mat instanceof THREE.MeshBasicMaterial && clone instanceof THREE.MeshBasicMaterial) ||
    (mat instanceof THREE.LineBasicMaterial && clone instanceof THREE.LineBasicMaterial)
  ) {
    clone.color.copy(mat.color);
  }
  if (
    mat instanceof THREE.MeshBasicMaterial &&
    clone instanceof THREE.MeshBasicMaterial &&
    clone.map !== mat.map
  ) {
    clone.map = mat.map;
    clone.needsUpdate = true;
  }
  return clone;
}

function swapBloomObj(obj: THREE.Mesh | THREE.Line): void {
  const m = obj.material;
  if (!m || Array.isArray(m)) return;
  _bloomSwappedObjs.push(obj);
  _bloomSwappedMats.push(m);
  obj.material = getOrSyncBloomMaterial(m);
}

function swapVisibleBloomMaterials(): number {
  _bloomSwappedObjs.length = 0;
  _bloomSwappedMats.length = 0;
  for (let i = 0; i < _visNoteMeshes.length; i++) {
    const g = _visNoteMeshes[i].group;
    if (!g.visible) continue;
    const ch = g.children;
    for (let ci = 0; ci < ch.length; ci++) {
      const c = ch[ci];
      if (c.visible && c.layers.isEnabled(OUTLINE_BLOOM_LAYER) && (c instanceof THREE.Mesh || c instanceof THREE.Line)) {
        swapBloomObj(c);
      }
    }
  }
  for (let i = 0; i < _visSlideNodes.length; i++) {
    const g = _visSlideNodes[i].group;
    if (!g.visible) continue;
    const ch = g.children;
    for (let ci = 0; ci < ch.length; ci++) {
      const c = ch[ci];
      if (c.visible && c.layers.isEnabled(OUTLINE_BLOOM_LAYER) && (c instanceof THREE.Mesh || c instanceof THREE.Line)) {
        swapBloomObj(c);
      }
    }
  }
  for (let i = 0; i < _visSlidePipes.length; i++) {
    const m = _visSlidePipes[i].mesh;
    if (m.visible && m.layers.isEnabled(OUTLINE_BLOOM_LAYER)) {
      swapBloomObj(m);
    }
  }
  return _bloomSwappedObjs.length;
}

function restoreBloomMaterials(): void {
  for (let i = 0; i < _bloomSwappedObjs.length; i++) {
    _bloomSwappedObjs[i].material = _bloomSwappedMats[i];
  }
  _bloomSwappedObjs.length = 0;
  _bloomSwappedMats.length = 0;
}

const _stageBgUpdateArgs = {
  curTime: 0,
  beat: 0,
  dt: 0,
  chartSpeed: 1,
  flowSpeed: 1,
  flowDist: 0,
  playing: false,
  chartBgColors: null as { gradientStart: string; gradientEnd: string } | null,
};

let _allocNextCount = 0;

function extractNoteColor(group: THREE.Group): THREE.Color | null {
  const children = group.children;
  for (let ci = 0; ci < children.length; ci++) {
    const c = children[ci];
    if (c.userData.isBorder === 'inner') {
      if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
        return c.material.color;
      }
      if (c instanceof THREE.Line && c.material instanceof THREE.LineBasicMaterial) {
        return c.material.color;
      }
    }
  }
  for (let ci = 0; ci < children.length; ci++) {
    const c = children[ci];
    if (c.userData.isBorder === 'outer') continue;
    if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial) {
      return c.material.color;
    }
  }
  return null;
}

function allocLightSlot(dist: number, currentCount: number): number {
  if (currentCount < NOTE_LIGHT_POOL_MAX) {
    _noteLightDists[currentCount] = dist;
    _allocNextCount = currentCount + 1;
    return currentCount;
  }
  let worstIdx = 0;
  for (let k = 1; k < NOTE_LIGHT_POOL_MAX; k++) {
    if (_noteLightDists[k] > _noteLightDists[worstIdx]) worstIdx = k;
  }
  _allocNextCount = currentCount;
  if (dist < _noteLightDists[worstIdx]) {
    _noteLightDists[worstIdx] = dist;
    return worstIdx;
  }
  return -1;
}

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
  ultraWalls?: THREE.Group | null;
  ultraLightPool: THREE.PointLight[];
  activeBursts: ActiveBurstItem[];
  particleField: THREE.Points | null;
  particleVel: Float32Array | null;
  classicBg?: ClassicBgState | null;
  stageBgController: StageBgController | null;
  chartBgColors: { gradientStart: string; gradientEnd: string } | null;
  runtime: ChartRuntime | null;
  renderDist: number;
  shatterSystems: ShatterSystemItem[];
  bloomComposer: BloomComposerState | null;
  noteGlowStrength: number;
  timingBarOverlay?: TimingBarOverlay | null;
  showTimingBar?: boolean;
  showTimingBackdrop?: boolean;
  viewportCssHeight?: number;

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

/**
 * Selective outline bloom: source pass → half-res X blur → half-res Y blur →
 * Max composite. Max never pushes a color channel past the main render, so the
 * outline keeps its note color instead of being washed toward white.
 */
function renderOutlineBloom(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
  bc: BloomComposerState,
  strength: number,
): void {
  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.getClearColor(_bloomClearColor);
  const clearAlpha = renderer.getClearAlpha();

  /* 主场景先按正常 autoClear 渲染，避免离屏 pass 留下叠影。 */
  renderer.setRenderTarget(prevTarget);
  renderer.render(scene, camera);

  /* 当前帧无任何可见发光描边/管道时，跳过 3 次离屏 Bloom pass。 */
  if (swapVisibleBloomMaterials() === 0) return;

  bc.bloomCam.position.copy(camera.position);
  bc.bloomCam.quaternion.copy(camera.quaternion);
  bc.bloomCam.updateMatrixWorld();

  const prevMatrixAuto = scene.matrixWorldAutoUpdate;
  scene.matrixWorldAutoUpdate = false;
  try {
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(bc.sourceRT);
    renderer.clear(true, true, true);
    renderer.render(scene, bc.bloomCam);
  } finally {
    scene.matrixWorldAutoUpdate = prevMatrixAuto;
    restoreBloomMaterials();
  }

  bc.blurMat.uniforms.tDiffuse.value = bc.sourceRT.texture;
  bc.blurMat.uniforms.uDirection.value.set(1 / bc.sourceRT.width, 0);
  renderer.setRenderTarget(bc.blurRT);
  renderer.render(bc.blurScene, bc.blurCam);

  bc.blurMat.uniforms.tDiffuse.value = bc.blurRT.texture;
  bc.blurMat.uniforms.uDirection.value.set(0, 1 / bc.blurRT.height);
  renderer.setRenderTarget(bc.sourceRT);
  renderer.render(bc.blurScene, bc.blurCam);

  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(_bloomClearColor, clearAlpha);
  bc.overlayMat.uniforms.tDiffuse.value = bc.sourceRT.texture;
  bc.overlayMat.uniforms.uStrength.value = Math.max(0, Math.min(1, strength));
  renderer.autoClear = false;
  renderer.render(bc.overlayScene, bc.overlayCam);
  renderer.autoClear = prevAutoClear;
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
    ultraWalls,
    ultraLightPool: pool,
    activeBursts: bursts,
    particleField,
    particleVel,
    classicBg,
    stageBgController,
    chartBgColors,
    runtime: rtNow,
    renderDist,
    shatterSystems: shatters,
    bloomComposer,
    noteGlowStrength,
    timingBarOverlay,
    showTimingBar = false,
    showTimingBackdrop = true,
    viewportCssHeight = 0,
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
      const color = extractNoteColor(entry.group);
      if (color) {
        const p = entry.group.position;
        considerLight(p.z, p.x, p.y, color);
      }
    }
    for (let i = 0; i < _visSlideNodes.length; i++) {
      const nd = _visSlideNodes[i];
      if (!nd.group.visible) continue;
      const p = nd.group.position;
      considerLight(p.z, p.x, p.y, nd.fill.color);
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

  const pipeLights = ultraWalls?.userData?.pipeLights as UltraPipeLightUniforms | undefined;
  if (pipeLights) {
    for (let k = 0; k < NOTE_LIGHT_POOL_MAX; k++) {
      _noteLightDists[k] = Infinity;
    }
    let count = 0;
    const maxDist = Math.max(24, renderDist * 0.96);
    pipeLights.uPipeZFadeInv.value = 1.0 / Math.max(12.0, renderDist * 0.45);
    for (let i = 0; i < _visSlidePipes.length; i++) {
      const pp = _visSlidePipes[i];
      if (!pp.mesh.visible) continue;
      const az = pp.start.z;
      const bz = pp.end.z;
      const crossesZero = (az >= 0 && bz <= 0) || (az <= 0 && bz >= 0);
      const segDist = crossesZero ? 0 : Math.min(Math.abs(az), Math.abs(bz));
      if (segDist > maxDist) continue;
      const slot = allocLightSlot(segDist, count);
      count = _allocNextCount;
      if (slot >= 0) {
        const mat = pp.mat as THREE.MeshBasicMaterial;
        const intensity = 0.85 + mat.opacity * 1.4;
        pipeLights.uPipeLightStart.value[slot].set(pp.start.x, pp.start.y, az, 30.0);
        pipeLights.uPipeLightEnd.value[slot].set(pp.end.x, pp.end.y, bz, 1);
        pipeLights.uPipeLightCol.value[slot].set(mat.color.r, mat.color.g, mat.color.b, intensity);
      }
    }
    pipeLights.uPipeLightCount.value = count;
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
    const bChildren = b.group.children;
    for (let bi = 0; bi < bChildren.length; bi++) {
      const c = bChildren[bi] as THREE.Line;
      if (c.material) (c.material as THREE.LineBasicMaterial).opacity = fade;
    }
    bursts[writeIdx++] = b;
  }
  bursts.length = writeIdx;

  const chartSpeed = rtNow ? primaryFlowSpeedAt(rtNow, curTime) : 1;
  const flowSpeed = globalSpeed * chartSpeed;

  if (particleField && particleVel) {
    const posAttr = particleField.geometry.getAttribute('position') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const deltaChartDist = rtNow
      ? primaryFlowDistanceAt(rtNow, curTime) - primaryFlowDistanceAt(rtNow, curTime - audioDt)
      : audioDt;
    const zAdvance = deltaChartDist * 36 * globalSpeed;
    const wrapNear = PARTICLE_NEAR_Z;
    const wrapFar = -renderDist;
    const tunnelLen = wrapNear - wrapFar;
    const activeCount = calcParticleActiveCount(renderDist);
    const prevDist =
      typeof particleField.userData.particleRenderDist === 'number'
        ? (particleField.userData.particleRenderDist as number)
        : renderDist;
    const prevCount =
      typeof particleField.userData.particleActiveCount === 'number'
        ? (particleField.userData.particleActiveCount as number)
        : activeCount;

    if (renderDist !== prevDist || activeCount !== prevCount) {
      if (renderDist > prevDist) {
        const addedSpan = renderDist - prevDist;
        for (let idx = prevCount; idx < activeCount; idx++) {
          const base = idx * 3;
          posArr[base] = (Math.random() - 0.5) * 7.0;
          posArr[base + 1] = (Math.random() - 0.5) * 4.5;
          posArr[base + 2] = -renderDist + Math.random() * addedSpan;
        }
      } else {
        for (let idx = 0; idx < activeCount; idx++) {
          const base = idx * 3;
          if (posArr[base + 2] < wrapFar) {
            posArr[base] = (Math.random() - 0.5) * 7.0;
            posArr[base + 1] = (Math.random() - 0.5) * 4.5;
            posArr[base + 2] = wrapFar + Math.random() * tunnelLen;
          }
        }
      }
      particleField.geometry.setDrawRange(0, activeCount);
      particleField.userData.particleRenderDist = renderDist;
      particleField.userData.particleActiveCount = activeCount;
    }

    const activeFloats = activeCount * 3;
    for (let i = 0; i < activeFloats; i += 3) {
      posArr[i] += particleVel[i];
      posArr[i + 1] += particleVel[i + 1];
      posArr[i + 2] += zAdvance;
      if (posArr[i + 2] > wrapNear) {
        posArr[i] = (Math.random() - 0.5) * 7.0;
        posArr[i + 1] = (Math.random() - 0.5) * 4.5;
        posArr[i + 2] = wrapFar + ((posArr[i + 2] - wrapNear) % tunnelLen);
      } else if (posArr[i + 2] < wrapFar) {
        posArr[i] = (Math.random() - 0.5) * 7.0;
        posArr[i + 1] = (Math.random() - 0.5) * 4.5;
        posArr[i + 2] = wrapNear - ((wrapFar - posArr[i + 2]) % tunnelLen);
      }
    }
    posAttr.needsUpdate = true;
  }

  if (stageBgController?.setDynamicNoteLights) {
    for (let k = 0; k < NOTE_LIGHT_POOL_MAX; k++) {
      _noteLightDists[k] = Infinity;
    }
    let count = 0;
    const maxDist = Math.max(12, renderDist * 0.96);
    const STAGE_HOMOTHETY_K = 4.8;

    const considerDynamicNote = (
      group: THREE.Group,
      color: THREE.Color,
      kind: 'tap' | 'touch' | 'slide',
    ): void => {
      const p = group.position;
      const dist = Math.abs(p.z);
      if (dist > maxDist) return;

      const slot = allocLightSlot(dist, count);
      count = _allocNextCount;
      if (slot >= 0) {
        group.getWorldPosition(_tmpNoteWorldPos);
        // Perspective homothety around camera: P_world = C + K * (P_note - C)
        _tmpNoteDir
          .copy(_tmpNoteWorldPos)
          .sub(camera.position)
          .multiplyScalar(STAGE_HOMOTHETY_K)
          .add(camera.position);
        // Smooth fade past the judgement plane while notes glide toward the lens (up to z ≈ +3.8)
        const postJudgeFade = p.z > 0 ? Math.max(0, 1 - p.z / 3.8) : 1;
        // Smoothly decrease fog scatter across the full approach distance (0 at judge plane p.z >= 0)
        const fogSpan = Math.max(24, maxDist * 0.9);
        const fogWeight = p.z < 0 ? Math.min(1, -p.z / fogSpan) : 0;
        _noteLightPos[slot].set(
          _tmpNoteDir.x,
          _tmpNoteDir.y,
          _tmpNoteDir.z,
          14.5,
        );
        _noteLightEnd[slot].set(0, 0, 0, 0);
        _noteLightCol[slot].set(
          color.r,
          color.g,
          color.b,
          0.34 * postJudgeFade,
        );
        const baseHalf =
          kind === 'touch'
            ? TOUCH_SIZE * 0.5
            : kind === 'slide'
              ? SLIDE_SIZE * 0.5
              : TAP_SIZE * 0.5;
        const halfSz = baseHalf * STAGE_HOMOTHETY_K * Math.max(0.25, group.scale.x);
        const rot = group.rotation.z + (kind === 'slide' ? Math.PI * 0.25 : 0);
        const signedShapeWeight = (kind === 'touch' ? 1 : -1) * (1.0 + fogWeight);
        _noteLightShape[slot].set(
          halfSz,
          Math.cos(-rot),
          Math.sin(-rot),
          signedShapeWeight,
        );
      }
    };

    for (let i = 0; i < _visNoteMeshes.length; i++) {
      const entry = _visNoteMeshes[i];
      if (!entry.group.visible) continue;
      const color = extractNoteColor(entry.group);
      if (color) {
        const kind = entry.group.userData.noteShape === 'touch' ? 'touch' : 'tap';
        considerDynamicNote(entry.group, color, kind);
      }
    }

    for (let i = 0; i < _visSlideNodes.length; i++) {
      const nd = _visSlideNodes[i];
      if (!nd.group.visible) continue;
      considerDynamicNote(nd.group, nd.fill.color, 'slide');
    }

    const fogSpanPipe = Math.max(24, maxDist * 0.9);
    for (let i = 0; i < _visSlidePipes.length; i++) {
      const pp = _visSlidePipes[i];
      if (!pp.mesh.visible) continue;
      const az = pp.start.z;
      const bz = pp.end.z;
      const crossesZero = (az >= 0 && bz <= 0) || (az <= 0 && bz >= 0);
      const segDist = crossesZero ? 0 : Math.min(Math.abs(az), Math.abs(bz));
      if (segDist > maxDist) continue;

      const slot = allocLightSlot(segDist + 1.5, count);
      count = _allocNextCount;
      if (slot >= 0) {
        _tmpNoteDir
          .copy(pp.start)
          .sub(camera.position)
          .multiplyScalar(STAGE_HOMOTHETY_K)
          .add(camera.position);
        _tmpPipeDirB
          .copy(pp.end)
          .sub(camera.position)
          .multiplyScalar(STAGE_HOMOTHETY_K)
          .add(camera.position);
        const mat = pp.mat as THREE.MeshBasicMaterial;
        const nearZ = Math.max(az, bz);
        const postJudgeFade = nearZ > 0 ? Math.max(0, 1 - nearZ / 3.8) : 1;
        const fogWeight = Math.min(1, Math.max(0.15, segDist / fogSpanPipe));
        const intensity = (0.11 + mat.opacity * 0.18) * postJudgeFade;
        _noteLightPos[slot].set(_tmpNoteDir.x, _tmpNoteDir.y, _tmpNoteDir.z, 13.0);
        _noteLightEnd[slot].set(_tmpPipeDirB.x, _tmpPipeDirB.y, _tmpPipeDirB.z, 1);
        _noteLightCol[slot].set(mat.color.r, mat.color.g, mat.color.b, intensity);
        _noteLightShape[slot].set(3.84, 1, 0, -(1.0 + fogWeight));
      }
    }

    stageBgController.setDynamicNoteLights(
      _noteLightPos,
      _noteLightCol,
      count,
      _noteLightShape,
      _noteLightEnd,
    );
  }

  if (classicBg && chartBgColors) {
    setClassicBgColors(classicBg, chartBgColors.gradientStart, chartBgColors.gradientEnd);
  }

  if (stageBgController) {
    const scrollDist = rtNow ? primaryFlowDistanceAt(rtNow, curTime) : curTime;
    const flowDist = scrollDist * globalSpeed;
    _stageBgUpdateArgs.curTime = curTime;
    _stageBgUpdateArgs.beat = curBeat;
    _stageBgUpdateArgs.dt = audioDt;
    _stageBgUpdateArgs.chartSpeed = chartSpeed;
    _stageBgUpdateArgs.flowSpeed = flowSpeed;
    _stageBgUpdateArgs.flowDist = flowDist;
    _stageBgUpdateArgs.playing = playing;
    _stageBgUpdateArgs.chartBgColors = chartBgColors;
    stageBgController.update(_stageBgUpdateArgs);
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

  if (bloomComposer && noteGlowStrength > 0) {
    renderOutlineBloom(scene, camera, renderer, bloomComposer, noteGlowStrength);
  } else {
    renderer.render(scene, camera);
  }

  if (showTimingBar && timingBarOverlay) {
    timingBarOverlay.render(
      renderer,
      viewportCssHeight || (typeof window !== 'undefined' ? window.innerHeight : 720),
      showTimingBackdrop,
    );
  }

  if (!firstFrameReportedRef.current) {
    firstFrameReportedRef.current = true;
    onFirstFrameRef.current?.();
  }
}
