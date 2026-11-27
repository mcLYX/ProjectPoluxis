import * as THREE from 'three';
import type { EasingType } from '../../types/game';
import type { PreparedNote } from '../../utils/chartRuntime';
import { EASING_FNS, easingXY } from '../../utils/easing';

export interface SlideNodeSnapshot {
  x: number;
  y: number;
  timeSec: number;
  angle: number;
  easing: EasingType;
}

/**
 * Per-slide-note cache of the combined "all nodes" array (head + children).
 * Weakly-keyed on the PreparedNote object so old chart entries are GC'd automatically.
 */
const _allNodesCache = new WeakMap<PreparedNote, SlideNodeSnapshot[]>();

export function getAllNodes(note: PreparedNote): SlideNodeSnapshot[] {
  let cached = _allNodesCache.get(note);
  if (!cached) {
    cached = [
      {
        x: note.x,
        y: note.y,
        timeSec: note.timeSec,
        angle: note.angle ?? 0,
        easing: note.easing ?? 'linear',
      },
      ...(note.resolvedNodes ?? []).map((rn) => ({
        x: rn.x,
        y: rn.y,
        timeSec: rn.timeSec,
        angle: rn.angle,
        easing: rn.easing,
      })),
    ];
    _allNodesCache.set(note, cached);
  }
  cached[0].x = note.x;
  cached[0].y = note.y;
  cached[0].angle = note.angle ?? 0;
  if (note.resolvedNodes) {
    for (let i = 0; i < note.resolvedNodes.length; i++) {
      cached[i + 1].x = note.resolvedNodes[i].x;
      cached[i + 1].y = note.resolvedNodes[i].y;
      cached[i + 1].angle = note.resolvedNodes[i].angle;
    }
  }
  return cached;
}

/**
 * Build a slide-pipe tube along a curve from the local origin (node A) to `end`
 * (node B, as a relative offset). Built in LOCAL space (A at the origin).
 */
export function buildSlideTubeGeometry(opts: {
  end: THREE.Vector3;
  angleStart: number;
  angleEnd: number;
  easing: EasingType;
  half: number;
  lengthSegments?: number;
  zAt?: (tau: number) => number;
}): THREE.BufferGeometry {
  const { end, angleStart, angleEnd, easing, half } = opts;
  const lengthSegments = opts.lengthSegments ?? 32;
  const radialSegments = 4; // diamond cross-section
  const pair = easingXY(easing);
  const twist =
    (EASING_FNS as Record<string, (t: number) => number>)[easing] ?? EASING_FNS.linear;
  const zAt = opts.zAt ?? ((tau: number) => end.z * tau);

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= lengthSegments; i++) {
    const tau = i / lengthSegments;
    pts.push(new THREE.Vector3(end.x * pair.x(tau), end.y * pair.y(tau), zAt(tau)));
  }

  const positions: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const N = new THREE.Vector3();
  const Bn = new THREE.Vector3();
  for (let i = 0; i <= lengthSegments; i++) {
    p.copy(pts[i]);
    const tau = i / lengthSegments;
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(lengthSegments, i + 1)];
    tan.subVectors(b, a);
    if (tan.lengthSq() < 1e-12) tan.set(0, 0, 1);
    tan.normalize();
    N.copy(up).cross(tan);
    if (N.lengthSq() < 1e-6) N.set(1, 0, 0);
    N.normalize();
    Bn.copy(tan).cross(N).normalize();
    const ang = angleStart + (angleEnd - angleStart) * twist(tau);
    for (let k = 0; k < radialSegments; k++) {
      const phi = ang + (k * Math.PI * 2) / radialSegments;
      positions.push(
        p.x + half * (Math.cos(phi) * N.x + Math.sin(phi) * Bn.x),
        p.y + half * (Math.cos(phi) * N.y + Math.sin(phi) * Bn.y),
        p.z + half * (Math.cos(phi) * N.z + Math.sin(phi) * Bn.z),
      );
    }
  }
  const indices: number[] = [];
  for (let i = 0; i < lengthSegments; i++) {
    for (let k = 0; k < radialSegments; k++) {
      const a = i * radialSegments + k;
      const b = i * radialSegments + ((k + 1) % radialSegments);
      const c = (i + 1) * radialSegments + ((k + 1) % radialSegments);
      const dd = (i + 1) * radialSegments + k;
      indices.push(a, b, c, a, c, dd);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
