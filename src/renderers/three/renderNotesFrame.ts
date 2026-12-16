import type React from 'react';
import * as THREE from 'three';
import type { JudgementType, NoteType } from '../../types/game';
import type { getScrollDistance } from '../../utils/beatTime';
import { layerDistAt, type ChartRuntime, type PreparedNote } from '../../utils/chartRuntime';
import { layerColorAt, applyLayerTransform, type LayerTree, type LayerOffset } from '../../utils/layers';
import { easingXY } from '../../utils/easing';
import { applyJudgeOffset } from '../../stores/judgeOffsetStore';
import { prunePointerTimeline, type PointerTimeline } from '../../shared/inputTimeline';
import { HIT_WINDOW_MS, JUDGE_Z, SLIDE_HIT_HALF } from '../../gameplayConstants';
import {
  createTouchJudgeState,
  processTouchCore,
  tapJudgeDeps,
  type TouchJudgeEnv,
  type TouchJudgeState,
} from '../../systems/tapJudge';
import type { SceneGroups } from './sceneGroups';
import { buildSlideTubeGeometry, type SlideNodeSnapshot } from './slideGeometry';
import { slidePipeFadeUniforms } from './noteMeshFactory';
import {
  SLIDE_PIPE_HALF,
  SLIDE_RED,
  _geoSig,
  _landingOff,
  _slideZs,
  _vConsP,
  _vCrossPoint,
  _vNaturalA,
  _vNaturalB,
  _vTubeEnd,
  _visNoteMeshes,
  _visSlideNodes,
  _visSlidePipes,
  cachedColor,
  q3,
  q4,
  type SlideMeshSet,
  type SlideRt,
} from './canvasHelpers';

export interface RenderNotesFrameOpts {
  firstIdx: number;
  lastIdx: number;
  winOrder: Int32Array | null;
  notes: PreparedNote[];
  layerTree: LayerTree | null;
  colorHex: string;
  curTime: number;
  spawnLimit: number;
  unitPerSecond: number;
  vScale: number;
  playing: boolean;
  layerCurDist: ArrayLike<number>;
  negativeWindowed: boolean;
  negativeCandSet: Set<PreparedNote>;
  noteIndex: Map<string, PreparedNote>;
  speedPoints: Parameters<typeof getScrollDistance>[1];
  runtime: ChartRuntime;

  isEditorModeRef: React.MutableRefObject<boolean>;
  isPausedRef: React.MutableRefObject<boolean>;
  autoPlayRef: React.MutableRefObject<boolean>;
  judgedNotesRef: React.MutableRefObject<Set<string>>;
  judgeCursorRef: React.MutableRefObject<number>;
  pointerTimeline?: PointerTimeline;
  slideMeshesRef: React.MutableRefObject<Map<string, SlideMeshSet>>;
  noteMeshesRef: React.MutableRefObject<Map<string, { group: THREE.Group; projectionGroup: THREE.Group }>>;
  slideStateRef: React.MutableRefObject<Map<string, SlideRt>>;
  touchTrackRef: React.MutableRefObject<Map<string, TouchJudgeState>>;
  pointersRef: React.MutableRefObject<
    Map<number, { x: number; y: number; down: boolean; active: boolean; type: string }>
  >;
  groupsRef: React.MutableRefObject<SceneGroups | null>;
  defaultSkinInnerEnabledRef: React.MutableRefObject<boolean>;
  defaultSkinOuterEnabledRef: React.MutableRefObject<boolean>;
  defaultSkinOuterColorRef: React.MutableRefObject<string>;
  defaultSkinOuterAlphaRef: React.MutableRefObject<number>;
  projectionLeadRef: React.MutableRefObject<number>;
  effectTogglesRef: React.MutableRefObject<{
    bloom: boolean;
    dynamicBg: boolean;
    projection: boolean;
    gridLines: boolean;
  }>;

  layerIdxOf: (note: PreparedNote) => number;
  offOf: (note: PreparedNote) => LayerOffset;
  layerOffAtIdx: (layerIdx: number, t: number) => LayerOffset;
  landingOffOfInto: (note: PreparedNote, out: LayerOffset) => void;
  getAllNodesEff: (note: PreparedNote) => SlideNodeSnapshot[];
  processSlide: (note: PreparedNote, curTime: number) => void;
  ensureSlideMeshes: (note: PreparedNote, colorHex: string) => SlideMeshSet | null;
  getSlideRt: (id: string, nodeCount: number) => SlideRt;
  mkTap: (c: string) => THREE.Group;
  mkTouch: (c: string) => THREE.Group;
  mkProj: (type: NoteType, c: string) => THREE.Group;
  acquireNoteEntry?: (type: 'tap' | 'touch', colorHex: string) => { group: THREE.Group; projectionGroup: THREE.Group };
  commitJudgement: (note: PreparedNote, judgement: JudgementType, dtMs: number) => void;
  touchEnv: TouchJudgeEnv<PreparedNote>;
  retireNoteMeshes: (note: PreparedNote) => void;
}

const _posTmp = { x: 0, y: 0 };
const _DEG_TO_RAD = Math.PI / 180;

export function renderNotesFrame(opts: RenderNotesFrameOpts): void {
  const {
    firstIdx,
    lastIdx,
    winOrder,
    notes,
    layerTree,
    colorHex,
    curTime,
    spawnLimit,
    unitPerSecond,
    vScale,
    playing,
    layerCurDist,
    negativeWindowed,
    negativeCandSet,
    noteIndex,
    speedPoints,
    runtime,
    isEditorModeRef,
    isPausedRef,
    autoPlayRef,
    judgedNotesRef,
    judgeCursorRef,
    pointerTimeline,
    slideMeshesRef,
    noteMeshesRef,
    slideStateRef,
    touchTrackRef,
    pointersRef,
    groupsRef,
    defaultSkinInnerEnabledRef,
    defaultSkinOuterEnabledRef,
    defaultSkinOuterColorRef,
    defaultSkinOuterAlphaRef,
    projectionLeadRef,
    effectTogglesRef,
    layerIdxOf,
    offOf,
    layerOffAtIdx,
    landingOffOfInto,
    getAllNodesEff,
    processSlide,
    ensureSlideMeshes,
    getSlideRt,
    mkTap,
    mkTouch,
    mkProj,
    acquireNoteEntry,
    commitJudgement,
    touchEnv,
    retireNoteMeshes,
  } = opts;

  _visNoteMeshes.length = 0;
  _visSlideNodes.length = 0;
  _visSlidePipes.length = 0;
  const fadeZone = Math.max(1, -spawnLimit / 6);
  slidePipeFadeUniforms.uPipeSpawnLimit.value = spawnLimit;
  slidePipeFadeUniforms.uPipeFadeZone.value = isEditorModeRef.current ? 0 : fadeZone;
  const iterTotal = lastIdx - firstIdx;

  for (let q = 0; q < iterTotal; q++) {
    const note = winOrder === null ? notes[firstIdx + q] : notes[winOrder[firstIdx + q]];
    const noteEffectiveColor =
      note.color || (layerTree ? layerColorAt(layerTree, layerIdxOf(note), curTime, colorHex) : colorHex);

    if (note.type === 'slide') {
      const allNodes = getAllNodesEff(note);
      const nliPre = note.layerIdx;
      let anyNodeInBand = false;
      for (let i = 0; i < allNodes.length; i++) {
        const nd = (allNodes[i] as { scrollDist?: number }).scrollDist;
        const nodeDist = nd !== undefined ? nd : layerDistAt(runtime, nliPre, allNodes[i].timeSec);
        const z = -(nodeDist - layerCurDist[nliPre]) * unitPerSecond;
        if (z >= spawnLimit && z <= 6) {
          anyNodeInBand = true;
          break;
        }
      }
      const sm =
        anyNodeInBand && (playing || isPausedRef.current || isEditorModeRef.current)
          ? ensureSlideMeshes(note, noteEffectiveColor)
          : (slideMeshesRef.current.get(note.id) ?? null);
      if (!sm) continue;
      const rt =
        playing && !isEditorModeRef.current
          ? getSlideRt(note.id, allNodes.length)
          : slideStateRef.current.get(note.id);

      _slideZs.length = 0;
      for (let i = 0; i < allNodes.length; i++) {
        const nd = (allNodes[i] as { scrollDist?: number }).scrollDist;
        const nli = note.layerIdx;
        const nodeScrollDist = nd !== undefined ? nd : layerDistAt(runtime, nli, allNodes[i].timeSec);
        const z = JUDGE_Z - (nodeScrollDist - layerCurDist[nli]) * unitPerSecond;
        _slideZs.push(z);
        const key = sm.nodes[i].key;
        const judged = judgedNotesRef.current.has(key);
        const nodeRt = rt?.nodes[i];
        const isRed = !!nodeRt && nodeRt.missLocked && !judged;
        const vis =
          (isEditorModeRef.current
            ? z >= spawnLimit && z <= 6
            : z >= spawnLimit && z <= 6 && !judged) &&
          (playing || isPausedRef.current || isEditorModeRef.current);
        const nm = sm.nodes[i];
        nm.group.visible = vis;
        if (vis) {
          _visSlideNodes.push(nm);
          nm.group.position.set(allNodes[i].x, allNodes[i].y, z);
          nm.group.scale.set(vScale, vScale, 1);
          nm.group.rotation.z = -(allNodes[i].angle ?? 0);
          if (nm.proj) nm.proj.rotation.z = -(allNodes[i].angle ?? 0);
          const innerColor = cachedColor(isRed ? SLIDE_RED : noteEffectiveColor);
          const outerColor = cachedColor(defaultSkinOuterColorRef.current);
          nm.fill.color.copy(innerColor);

          const fadeInAlpha = isEditorModeRef.current
            ? 1
            : THREE.MathUtils.clamp((z - spawnLimit) / fadeZone, 0, 1);
          nm.fill.opacity =
            nm.fill.map && !nm.fill.userData.defaultFill
              ? fadeInAlpha
              : (isRed ? 0.4 : i === 0 ? 0.2 : 0.26) * fadeInAlpha;
          if (nm.innerWire) {
            nm.innerWire.color.copy(innerColor);
            nm.innerWire.opacity =
              i === 0 && defaultSkinInnerEnabledRef.current ? fadeInAlpha : 0;
          }
          if (nm.outerWire) {
            nm.outerWire.color.copy(outerColor);
            nm.outerWire.opacity =
              i === 0 && defaultSkinOuterEnabledRef.current
                ? defaultSkinOuterAlphaRef.current * fadeInAlpha
                : 0;
          }
        }
        if (nm.proj && nm.projMat) {
          const timeToHitMs = (allNodes[i].timeSec - curTime) * 1000;
          const leadMs = projectionLeadRef.current;
          const projEnabled = effectTogglesRef.current.projection !== false;
          const po =
            !vis || !projEnabled || leadMs <= 0 || timeToHitMs < 0 || judged
              ? 0
              : THREE.MathUtils.clamp(1 - timeToHitMs / leadMs, 0, 0.95);
          if (po <= 0) {
            nm.proj.visible = false;
          } else {
            nm.proj.visible = true;
            const headOff = offOf(note);
            const projLanding = layerOffAtIdx(layerIdxOf(note), allNodes[i].timeSec);
            nm.proj.position.set(
              allNodes[i].x - headOff.x + projLanding.x,
              allNodes[i].y - headOff.y + projLanding.y,
              JUDGE_Z + 0.01,
            );
            nm.proj.scale.set(vScale, vScale, 1);
            nm.projMat.color.copy(cachedColor(noteEffectiveColor));
            nm.projMat.opacity = po;
          }
        }
      }

      const pipeFrameNow = performance.now();
      for (let i = 0; i < sm.pipes.length; i++) {
        const nextKey = sm.nodes[i + 1].key;
        const nextJudged = judgedNotesRef.current.has(nextKey);
        const naturalA = _vNaturalA.set(allNodes[i].x, allNodes[i].y, _slideZs[i]);
        const naturalB = _vNaturalB.set(allNodes[i + 1].x, allNodes[i + 1].y, _slideZs[i + 1]);
        const pipe = sm.pipes[i];
        const segPair = easingXY(allNodes[i + 1].easing ?? 'linear');

        if (
          !isEditorModeRef.current &&
          (nextJudged || Math.max(naturalA.z, naturalB.z) < spawnLimit)
        ) {
          pipe.mesh.visible = false;
          continue;
        }

        if (isEditorModeRef.current) {
          if (naturalA.z < spawnLimit && naturalB.z < spawnLimit) {
            pipe.mesh.visible = false;
            continue;
          }
          if (naturalA.z < spawnLimit && naturalB.z >= spawnLimit) {
            const t = THREE.MathUtils.clamp(
              (spawnLimit - naturalA.z) / (naturalB.z - naturalA.z || 1),
              0,
              1,
            );
            naturalA.lerp(naturalB, t);
            naturalA.z = spawnLimit;
          } else if (naturalB.z < spawnLimit && naturalA.z >= spawnLimit) {
            const t = THREE.MathUtils.clamp(
              (spawnLimit - naturalA.z) / (naturalB.z - naturalA.z || 1),
              0,
              1,
            );
            naturalB.lerpVectors(naturalA, naturalB, t);
            naturalB.z = spawnLimit;
          }
        }

        const crossesPlane =
          (naturalA.z >= JUDGE_Z && naturalB.z <= JUDGE_Z) ||
          (naturalA.z <= JUDGE_Z && naturalB.z >= JUDGE_Z);

        let crossPoint: THREE.Vector3 | null = null;
        if (crossesPlane) {
          const t = THREE.MathUtils.clamp(
            (JUDGE_Z - naturalA.z) / (naturalB.z - naturalA.z || 1),
            0,
            1,
          );
          _vCrossPoint.set(
            naturalA.x + (naturalB.x - naturalA.x) * segPair.x(t),
            naturalA.y + (naturalB.y - naturalA.y) * segPair.y(t),
            JUDGE_Z,
          );
          crossPoint = _vCrossPoint;
        }

        let isHoldingCrossSection = false;
        if (!isEditorModeRef.current && !autoPlayRef.current && crossPoint && rt) {
          const candidates =
            rt.boundPointerIds.size > 0 ? rt.boundPointerIds : pointersRef.current.keys();
          for (const pid of candidates) {
            const bp = pointersRef.current.get(pid);
            if (
              bp?.down &&
              Math.abs(bp.x - crossPoint.x) < SLIDE_HIT_HALF &&
              Math.abs(bp.y - crossPoint.y) < SLIDE_HIT_HALF
            ) {
              isHoldingCrossSection = true;
              break;
            }
          }
        }

        const forceClip = isEditorModeRef.current || autoPlayRef.current;
        const targetClipped = forceClip || isHoldingCrossSection;
        const elapsedSec = Math.min(0.05, Math.max(0, (pipeFrameNow - pipe.lastUpdateMs) / 1000));
        pipe.lastUpdateMs = pipeFrameNow;

        if (targetClipped) {
          pipe.clipAmount = 1;
        } else {
          pipe.clipAmount *= Math.exp(-elapsedSec / 0.22);
          if (pipe.clipAmount < 0.002) pipe.clipAmount = 0;
        }

        const ax = allNodes[i].x,
          ay = allNodes[i].y,
          az = _slideZs[i];
        const bx = allNodes[i + 1].x,
          by = allNodes[i + 1].y,
          bz = _slideZs[i + 1];
        const tA = allNodes[i].timeSec,
          tB = allNodes[i + 1].timeSec;
        const segDur = Math.max(1e-4, tB - tA);
        const tau = THREE.MathUtils.clamp((curTime - tA) / segDur, 0, 1);
        const ex = bx - ax,
          ey = by - ay;
        const eX = segPair.x(tau),
          eY = segPair.y(tau);
        const nli2 = note.layerIdx;
        const lpts = runtime.hasSpeedChanges
          ? (runtime.layerDist[nli2] && runtime.layerDist[nli2].points) || speedPoints
          : null;
        let midSpeed = false;
        if (lpts && lpts.length > 0) {
          let lo = 0;
          let hi = lpts.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (lpts[mid].timeSec <= tA) lo = mid + 1;
            else hi = mid;
          }
          if (lo < lpts.length && lpts[lo].timeSec < tB) midSpeed = true;
        }
        const scrollDistA = midSpeed ? layerDistAt(runtime, nli2, tA) : 0;
        const zAt = midSpeed
          ? (tauN: number) =>
              (scrollDistA - layerDistAt(runtime, nli2, tA + tauN * segDur)) * unitPerSecond
          : undefined;
        const localZ = (tauN: number) => (zAt ? zAt(tauN) : (bz - az) * tauN);

        const tLo = Math.max(0, tau - 0.005);
        const tHi = Math.min(1, tau + 0.005);
        const eXLo = segPair.x(tLo),
          eXHi = segPair.x(tHi);
        const eYLo = segPair.y(tLo),
          eYHi = segPair.y(tHi);
        const zNow = az + localZ(tau);
        const zLo = az + localZ(tLo);
        const zHi = az + localZ(tHi);
        _vConsP.set(ax + ex * eX, ay + ey * eY, zNow);
        pipe.judgePlane.normal
          .set((ex * (eXHi - eXLo)) / 0.01, (ey * (eYHi - eYLo)) / 0.01, (zHi - zLo) / 0.01)
          .normalize();
        pipe.judgePlane.constant = -pipe.judgePlane.normal.dot(_vConsP);
        pipe.farPlane.constant = -spawnLimit;

        if (tau >= 0.999) {
          pipe.mesh.visible = false;
          continue;
        }
        if (forceClip && naturalA.z > JUDGE_Z && naturalB.z > JUDGE_Z) {
          pipe.mesh.visible = false;
          continue;
        }
        if (!forceClip && naturalA.z > 8 && naturalB.z > 8) {
          pipe.mesh.visible = false;
          continue;
        }

        const angleStart = allNodes[i].angle ?? 0;
        const angleEnd = allNodes[i + 1].angle ?? 0;
        const easing = allNodes[i + 1].easing ?? 'linear';
        const endX = bx - ax,
          endY = by - ay,
          endZ = bz - az;
        const sig = _geoSig;
        sig.length = 0;
        sig.push(q4(angleStart), q4(angleEnd), q3(endX), q3(endY), q3(endZ), SLIDE_PIPE_HALF * vScale);
        if (midSpeed) {
          for (let s = 1; s <= 4; s++) {
            sig.push(
              q3((scrollDistA - layerDistAt(runtime, nli2, tA + (s / 5) * segDur)) * unitPerSecond),
            );
          }
        }
        let geoChanged =
          pipe.gEasing !== easing || pipe.gSig === null || pipe.gSig.length !== sig.length;
        if (!geoChanged) {
          const g = pipe.gSig!;
          for (let si = 0; si < sig.length; si++) {
            if (g[si] !== sig[si]) {
              geoChanged = true;
              break;
            }
          }
        }
        if (geoChanged) {
          if (pipe.geo) pipe.geo.dispose();
          pipe.geo = buildSlideTubeGeometry({
            end: _vTubeEnd.set(endX, endY, endZ),
            angleStart,
            angleEnd,
            easing,
            half: SLIDE_PIPE_HALF * vScale,
            zAt,
          });
          pipe.mesh.geometry = pipe.geo;
          pipe.gSig = sig.slice();
          pipe.gEasing = easing;
        }
        pipe.mesh.position.set(ax, ay, az);
        pipe.mesh.scale.set(1, 1, 1);
        pipe.mesh.quaternion.identity();
        pipe.mesh.visible = true;
        _visSlidePipes.push(pipe);
        pipe.mid.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
        let sax = ax,
          say = ay,
          saz = az;
        let sbx = bx,
          sby = by,
          sbz = bz;
        const dz = sbz - saz;
        if (Math.abs(dz) > 1e-4) {
          if (saz > JUDGE_Z && pipe.clipAmount > 0.5 && sbz <= JUDGE_Z) {
            const tClip = THREE.MathUtils.clamp((JUDGE_Z - saz) / dz, 0, 1);
            sax += (sbx - sax) * tClip;
            say += (sby - say) * tClip;
            saz = JUDGE_Z;
          }
          if (sbz < spawnLimit && saz >= spawnLimit) {
            const tFar = THREE.MathUtils.clamp((spawnLimit - saz) / (sbz - saz), 0, 1);
            sbx = sax + (sbx - sax) * tFar;
            sby = say + (sby - say) * tFar;
            sbz = spawnLimit;
          }
        }
        pipe.start.set(sax, say, saz);
        pipe.end.set(sbx, sby, sbz);

        const nodeRt = rt?.nodes[i + 1];
        const isRed = !!nodeRt && nodeRt.missLocked && !nextJudged;
        pipe.mat.color.copy(cachedColor(isRed ? SLIDE_RED : noteEffectiveColor));
        const pipeOpacity = isHoldingCrossSection
          ? isRed
            ? 0.6
            : 0.52
          : isRed
            ? 0.38
            : 0.25;
        pipe.mat.opacity = pipeOpacity;
      }

      continue;
    }

    const nli = note.layerIdx;
    const noteScrollDist = note.scrollDist;
    const nz = JUDGE_Z - (noteScrollDist - layerCurDist[nli]) * unitPerSecond;
    const judged = judgedNotesRef.current.has(note.id);
    const vis =
      (isEditorModeRef.current
        ? nz >= spawnLimit && nz <= 6
        : nz >= spawnLimit && nz <= 6 && !judged) &&
      (playing || isPausedRef.current || isEditorModeRef.current);
    let entry = noteMeshesRef.current.get(note.id);
    const noteOff = offOf(note);
    if (vis) {
      if (!entry) {
        const created = acquireNoteEntry
          ? acquireNoteEntry(note.type, noteEffectiveColor)
          : {
              group: note.type === 'tap' ? mkTap(noteEffectiveColor) : mkTouch(noteEffectiveColor),
              projectionGroup: mkProj(note.type, noteEffectiveColor),
            };
        const { group: ng, projectionGroup: pg } = created;
        landingOffOfInto(note, _landingOff);
        applyLayerTransform(note.x, note.y, _landingOff, _posTmp);
        pg.position.set(_posTmp.x, _posTmp.y, JUDGE_Z + 0.01);
        groupsRef.current?.gameplay.add(ng);
        groupsRef.current?.gameplay.add(pg);
        entry = created;
        noteMeshesRef.current.set(note.id, entry);
      }
      applyLayerTransform(note.x, note.y, noteOff, _posTmp);
      entry.group.position.set(_posTmp.x, _posTmp.y, nz);
      entry.group.scale.set(vScale, vScale, 1);
      entry.group.rotation.z = -((note.angle ?? 0) + noteOff.angle * _DEG_TO_RAD);
      entry.group.visible = true;
      _visNoteMeshes.push(entry);

      const fadeInAlpha = isEditorModeRef.current
        ? 1
        : THREE.MathUtils.clamp((nz - spawnLimit) / fadeZone, 0, 1);
      const noteColor = cachedColor(noteEffectiveColor);
      const outerColor = cachedColor(defaultSkinOuterColorRef.current);
      entry.group.children.forEach((child) => {
        if (child.userData.isBorder === 'inner') {
          if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
            const m = child.material;
            if (m instanceof THREE.MeshBasicMaterial || m instanceof THREE.LineBasicMaterial) {
              m.color.copy(noteColor);
              m.opacity = defaultSkinInnerEnabledRef.current ? fadeInAlpha : 0;
            }
          }
        } else if (child.userData.isBorder === 'outer') {
          if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
            const m = child.material;
            if (m instanceof THREE.MeshBasicMaterial || m instanceof THREE.LineBasicMaterial) {
              m.color.copy(outerColor);
              m.opacity = defaultSkinOuterEnabledRef.current
                ? defaultSkinOuterAlphaRef.current * fadeInAlpha
                : 0;
            }
          }
        } else if (
          child instanceof THREE.Mesh &&
          child.material instanceof THREE.MeshBasicMaterial
        ) {
          child.material.color.copy(noteColor);
          child.material.opacity =
            child.material.map && !child.userData.defaultFill
              ? fadeInAlpha
              : (note.type === 'tap' ? 0.18 : 0.22) * fadeInAlpha;
        }
      });

      const timeToHitMs = (note.timeSec - curTime) * 1000;
      const leadMs = projectionLeadRef.current;
      const projEnabled = effectTogglesRef.current.projection !== false;
      const po =
        !projEnabled || leadMs <= 0 || timeToHitMs < 0
          ? 0
          : THREE.MathUtils.clamp(1 - timeToHitMs / leadMs, 0, 0.95);
      if (po <= 0) {
        entry.projectionGroup.visible = false;
      } else {
        entry.projectionGroup.visible = true;
        landingOffOfInto(note, _landingOff);
        applyLayerTransform(note.x, note.y, _landingOff, _posTmp);
        entry.projectionGroup.position.set(
          _posTmp.x,
          _posTmp.y,
          JUDGE_Z + 0.01,
        );
        entry.projectionGroup.scale.set(vScale, vScale, 1);
        entry.projectionGroup.rotation.z = -((note.angle ?? 0) + _landingOff.angle * _DEG_TO_RAD);
        const children = entry.projectionGroup.children;
        const col = cachedColor(noteEffectiveColor);
        for (let ci = 0; ci < children.length; ci++) {
          const material = (children[ci] as THREE.Mesh).material as THREE.MeshBasicMaterial | null;
          if (!material) continue;
          material.color.copy(col);
          material.opacity = po;
        }
      }
    } else if (entry) {
      entry.group.visible = false;
      entry.projectionGroup.visible = false;
    }
  }

  // 帧率无关判定通道：与渲染窗口（pastThreshold / negativeWindowed）解耦，
  // 通过单调递增的 judgeCursor 保证卡顿后恢复时绝不漏判任何音符。
  if (playing && !isEditorModeRef.current) {
    const judgeTime = applyJudgeOffset(curTime);
    const futureCutoff = judgeTime + HIT_WINDOW_MS / 1000 + 0.05;
    let cursor = judgeCursorRef.current;
    if (cursor < 0 || cursor > notes.length || judgedNotesRef.current.size === 0) cursor = 0;

    while (cursor < notes.length) {
      const cn = notes[cursor];
      if (cn.fake) {
        cursor++;
        continue;
      }
      if (cn.type === 'slide') {
        const nodeCount = getAllNodesEff(cn).length;
        const rt = slideStateRef.current.get(cn.id);
        let allDone = !!rt && rt.nodes.length === nodeCount;
        if (allDone && rt) {
          for (let k = 0; k < rt.nodes.length; k++) {
            if (!rt.nodes[k].judged) {
              allDone = false;
              break;
            }
          }
        }
        if (!allDone) break;
        cursor++;
      } else {
        if (!judgedNotesRef.current.has(cn.id)) break;
        cursor++;
      }
    }
    judgeCursorRef.current = cursor;

    for (let i = cursor; i < notes.length; i++) {
      const n = notes[i];
      if (n.timeSec > futureCutoff) break;
      if (n.fake) continue;
      if (n.type === 'slide') {
        processSlide(n, judgeTime);
        continue;
      }
      if (judgedNotesRef.current.has(n.id)) continue;
      if (autoPlayRef.current && n.type === 'tap') {
        const dt = (judgeTime - n.timeSec) * 1000;
        if (dt >= 0) commitJudgement(n, 'S-Perfect', dt);
        continue;
      }
      if (n.type === 'touch') {
        let track = touchTrackRef.current.get(n.id);
        if (!track) {
          track = createTouchJudgeState();
          touchTrackRef.current.set(n.id, track);
        }
        const dec = processTouchCore(
          n,
          judgeTime,
          autoPlayRef.current,
          track,
          touchEnv,
          tapJudgeDeps,
        );
        if (dec) commitJudgement(n, dec.judgement, dec.dtMs);
      } else {
        const dt = (judgeTime - n.timeSec) * 1000;
        if (dt > HIT_WINDOW_MS) commitJudgement(n, 'Miss', dt);
      }
    }

    if (pointerTimeline) {
      prunePointerTimeline(pointerTimeline, judgeTime - 0.5);
    }
  }

  if (negativeWindowed) {
    noteMeshesRef.current.forEach((_, id) => {
      const n = noteIndex.get(id);
      if (n && !negativeCandSet.has(n)) retireNoteMeshes(n);
    });
    slideMeshesRef.current.forEach((_, id) => {
      const n = noteIndex.get(id);
      if (n && !negativeCandSet.has(n)) retireNoteMeshes(n);
    });
  }
}
