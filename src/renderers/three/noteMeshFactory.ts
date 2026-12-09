import type React from 'react';
import * as THREE from 'three';
import type { NoteType, SkinTextureSet } from '../../types/game';
import type { PreparedNote } from '../../utils/chartRuntime';
import type { SceneGroups } from './sceneGroups';
import { expandRing, type RingPt } from '../../systems/geometry';
import {
  BLOOM_LAYER,
  JUDGE_Z,
  SLIDE_RING_OUTER,
  SLIDE_SIZE,
  TAP_RING_OUTER,
  TAP_SIZE,
  TOUCH_RING_OUTER,
  TOUCH_SIZE,
} from '../../gameplayConstants';
import {
  _tapOutlineGeo,
  _tapSkinGeo,
  _touchOutlineGeo,
  _touchSkinGeo,
  _slideOutlineGeo,
  _slideSkinGeo,
  _unitGeo,
  isSharedGeo,
  makeRingMesh,
  makeSoftFillMesh,
  makeSoftFillTexture,
} from './softShapeTextures';
import { FILL_Z, makeOutlineLine, type SlideMeshSet } from './canvasHelpers';

export function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
      if (!isSharedGeo(o.geometry)) o.geometry?.dispose();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
      else m?.dispose();
    }
  });
}

export function retireNoteMeshes(
  note: PreparedNote,
  noteMeshes: Map<string, { group: THREE.Group; projectionGroup: THREE.Group }>,
  slideMeshes: Map<string, SlideMeshSet>,
): void {
  if (note.type === 'slide') {
    const sm = slideMeshes.get(note.id);
    if (!sm) return;
    for (const nd of sm.nodes) {
      nd.group.removeFromParent();
      if (nd.proj) nd.proj.removeFromParent();
      disposeGroup(nd.group);
      if (nd.proj) disposeGroup(nd.proj);
    }
    for (const p of sm.pipes) {
      p.mesh.removeFromParent();
      if (!isSharedGeo(p.geo)) p.geo.dispose();
      p.mat.dispose();
    }
    slideMeshes.delete(note.id);
  } else {
    const entry = noteMeshes.get(note.id);
    if (!entry) return;
    entry.group.removeFromParent();
    entry.projectionGroup.removeFromParent();
    disposeGroup(entry.group);
    disposeGroup(entry.projectionGroup);
    noteMeshes.delete(note.id);
  }
}

/** Shared uniforms driving per-fragment far-end fade-out on Slide pipes. */
export const slidePipeFadeUniforms = {
  uPipeSpawnLimit: { value: -70 },
  uPipeFadeZone: { value: 12 },
};

export interface NoteMeshFactoryDeps {
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  groupsRef: React.MutableRefObject<SceneGroups | null>;
  slideMeshesRef: React.MutableRefObject<Map<string, SlideMeshSet>>;
  skinTexturesRef: React.MutableRefObject<SkinTextureSet | null | undefined>;
  defaultSkinOuterWidthRef: React.MutableRefObject<number>;
  defaultSkinOuterColorRef: React.MutableRefObject<string>;
  defaultSkinJudgeWidthRef: React.MutableRefObject<number>;
  isEditorModeRef: React.MutableRefObject<boolean>;
  autoPlayRef: React.MutableRefObject<boolean>;
}

export function createNoteMeshFactory(deps: NoteMeshFactoryDeps) {
  const {
    sceneRef,
    groupsRef,
    slideMeshesRef,
    skinTexturesRef,
    defaultSkinOuterWidthRef,
    defaultSkinOuterColorRef,
    defaultSkinJudgeWidthRef,
    isEditorModeRef,
    autoPlayRef,
  } = deps;

  const addDefaultBorders = (g: THREE.Group, type: 'tap' | 'touch') => {
    const innerGeo = type === 'tap' ? _tapOutlineGeo : _touchOutlineGeo;
    const outer = type === 'tap' ? TAP_RING_OUTER : TOUCH_RING_OUTER;
    g.add(makeOutlineLine(innerGeo, '#ffffff', 1, 'inner'));
    let maxR = 0;
    for (const [x, y] of outer) maxR = Math.max(maxR, Math.hypot(x, y));
    const w = Math.max(0.001, defaultSkinOuterWidthRef.current);
    const outerPts = outer.map(
      ([x, y]) => [x * ((maxR + w) / maxR), y * ((maxR + w) / maxR)] as RingPt,
    );
    g.add(makeRingMesh(outerPts, w, defaultSkinOuterColorRef.current, 1, 'outer'));
  };

  const mkTap = (c: string) => {
    const g = new THREE.Group();
    g.userData.noteShape = 'tap';
    const tapTex = skinTexturesRef.current?.tap;
    if (tapTex) {
      const fill = new THREE.Mesh(
        _tapSkinGeo,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(c),
          map: tapTex,
          transparent: true,
          opacity: 1,
          alphaTest: 0.02,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      fill.layers.enable(BLOOM_LAYER);
      g.add(fill);
      return g;
    }
    addDefaultBorders(g, 'tap');
    g.add(
      makeSoftFillMesh(
        TAP_RING_OUTER.map(([x, y]) => [x * 0.94, y * 0.94] as RingPt),
        c,
        0.18,
      ),
    );
    return g;
  };

  const mkTouch = (c: string) => {
    const g = new THREE.Group();
    g.userData.noteShape = 'touch';
    const touchTex = skinTexturesRef.current?.touch;
    if (touchTex) {
      const fill = new THREE.Mesh(
        _touchSkinGeo,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(c),
          map: touchTex,
          transparent: true,
          opacity: 1,
          alphaTest: 0.02,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      fill.layers.enable(BLOOM_LAYER);
      g.add(fill);
      return g;
    }
    addDefaultBorders(g, 'touch');
    g.add(
      makeSoftFillMesh(
        TOUCH_RING_OUTER.map(([x, y]) => [x * 0.92, y * 0.92] as RingPt),
        c,
        0.22,
      ),
    );
    return g;
  };

  const pickProj = (nt: NoteType): THREE.Texture | undefined => {
    const s = skinTexturesRef.current;
    if (!s) return undefined;
    if (nt === 'tap') return s.projTap ?? s.projection;
    if (nt === 'touch') return s.projTouch ?? s.projection;
    return s.projSlide ?? s.projection;
  };

  const projSize = (nt: NoteType) =>
    nt === 'tap' ? TAP_SIZE : nt === 'touch' ? TOUCH_SIZE : SLIDE_SIZE;

  const mkProj = (type: NoteType, c: string) => {
    const g = new THREE.Group();
    const projTex = pickProj(type);
    if (projTex) {
      const geo = type === 'tap' ? _tapSkinGeo : type === 'touch' ? _touchSkinGeo : _slideSkinGeo;
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(c),
          transparent: true,
          opacity: 0.5,
          map: projTex,
          alphaTest: 0.02,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mesh.layers.enable(BLOOM_LAYER);
      g.add(mesh);
      return g;
    }
    const outer =
      type === 'tap'
        ? TAP_RING_OUTER
        : type === 'touch'
          ? TOUCH_RING_OUTER
          : SLIDE_RING_OUTER;
    g.add(makeRingMesh(outer, defaultSkinJudgeWidthRef.current, c, 0, 'judge'));
    return g;
  };

  const ensureSlideMeshes = (note: PreparedNote, colorHex: string): SlideMeshSet | null => {
    const scene = sceneRef.current;
    if (!scene) return null;
    const count = 1 + (note.resolvedNodes?.length ?? 0);
    let sm = slideMeshesRef.current.get(note.id);
    if (sm && sm.nodes.length === count) return sm;
    if (sm) {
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
    const nodes: SlideMeshSet['nodes'] = [];
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const isHead = i === 0;
      const slideTex = skinTexturesRef.current?.slide;
      let innerWire: THREE.LineBasicMaterial | undefined;
      let outerWire: THREE.MeshBasicMaterial | undefined;

      if (!slideTex) {
        const innerRing = makeOutlineLine(_slideOutlineGeo, colorHex, 0, 'inner');
        group.add(innerRing);
        innerWire = innerRing.material as THREE.LineBasicMaterial;
        const w = Math.max(0.001, defaultSkinOuterWidthRef.current);
        const outerPts = expandRing(SLIDE_RING_OUTER, w);
        const outerRing = makeRingMesh(
          outerPts,
          w,
          defaultSkinOuterColorRef.current,
          0,
          'outer',
        );
        group.add(outerRing);
        outerWire = outerRing.material as THREE.MeshBasicMaterial;
      }

      const fill = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: slideTex ? 1 : isHead ? 0.2 : 0.26,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      let plane: THREE.Mesh;
      if (slideTex) {
        fill.map = slideTex;
        fill.alphaTest = 0.02;
        plane = new THREE.Mesh(_tapSkinGeo, fill);
        plane.position.z = FILL_Z;
      } else {
        const rec = makeSoftFillTexture(
          SLIDE_RING_OUTER.map(([x, y]) => [x * 0.94, y * 0.94] as RingPt),
        );
        fill.map = rec.texture;
        fill.userData.defaultFill = true;
        plane = new THREE.Mesh(_unitGeo, fill);
        plane.scale.set(rec.size, rec.size, 1);
        plane.position.z = FILL_Z;
      }
      plane.layers.enable(BLOOM_LAYER);
      group.add(plane);
      group.visible = false;
      groupsRef.current?.gameplay.add(group);

      let proj: THREE.Group | undefined;
      let projMat: THREE.LineBasicMaterial | undefined;
      if (isHead) {
        proj = mkProj('slide', colorHex);
        projMat = (proj.children[0] as THREE.Line).material as THREE.LineBasicMaterial;
        proj.visible = false;
        groupsRef.current?.gameplay.add(proj);
      }
      nodes.push({ group, key: `${note.id}#${i}`, innerWire, outerWire, fill, proj, projMat });
    }
    const pipes: SlideMeshSet['pipes'] = [];
    for (let i = 0; i < count - 1; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uPipeSpawnLimit = slidePipeFadeUniforms.uPipeSpawnLimit;
        shader.uniforms.uPipeFadeZone = slidePipeFadeUniforms.uPipeFadeZone;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vPipeWorldZ;')
          .replace(
            '#include <project_vertex>',
            '#include <project_vertex>\nvPipeWorldZ = (modelMatrix * vec4(transformed, 1.0)).z;',
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform float uPipeSpawnLimit;\nuniform float uPipeFadeZone;\nvarying float vPipeWorldZ;',
          )
          .replace(
            '#include <dithering_fragment>',
            `#include <dithering_fragment>
            if (uPipeFadeZone > 0.001) {
              gl_FragColor.a *= clamp((vPipeWorldZ - uPipeSpawnLimit) / uPipeFadeZone, 0.0, 1.0);
            }`,
          );
      };
      mat.customProgramCacheKey = () => 'slide-pipe-far-fade';
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.layers.enable(BLOOM_LAYER);
      mesh.visible = false;
      const judgePlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), JUDGE_Z);
      const farPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), Number.NEGATIVE_INFINITY);
      mat.clippingPlanes = [judgePlane, farPlane];
      groupsRef.current?.gameplay.add(mesh);
      pipes.push({
        mesh,
        mat,
        geo,
        clipAmount: isEditorModeRef.current || autoPlayRef.current ? 1 : 0,
        lastUpdateMs: performance.now(),
        judgePlane,
        farPlane,
        gSig: null,
        gEasing: null,
        mid: new THREE.Vector3(),
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
      });
    }
    sm = { nodes, pipes };
    slideMeshesRef.current.set(note.id, sm);
    return sm;
  };

  return {
    addDefaultBorders,
    mkTap,
    mkTouch,
    pickProj,
    projSize,
    mkProj,
    ensureSlideMeshes,
  };
}
