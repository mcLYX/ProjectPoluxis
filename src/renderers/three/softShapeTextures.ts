import * as THREE from 'three';
import type { RingPt } from '../../systems/geometry';
import {
  TAP_SIZE,
  TOUCH_SIZE,
  SLIDE_SIZE,
  OUTLINE_BLOOM_LAYER,
  TAP_RING_OUTER,
  TOUCH_RING_OUTER,
  SLIDE_RING_OUTER,
} from '../../gameplayConstants';

export const FILL_Z = -0.002;

/**
 * Mark a BufferGeometry as shared across multiple note meshes.
 *
 * These are tagged via `userData.shared = true` so that disposeGroup knows
 * NOT to dispose them when an individual note is removed (disposing a shared
 * geometry would break every other note using it).
 */
export function markShared(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.userData.shared = true;
  return geo;
}

export function isSharedGeo(geo: THREE.BufferGeometry | undefined | null): boolean {
  return !!geo?.userData?.shared;
}

// Generic 1x1 plane: default-skin rings / fills attach a soft-edged CanvasTexture
// and scale the MESH to the texture's world size (keeps a single shared geometry).
export const _unitGeo = markShared(new THREE.PlaneGeometry(1, 1));

// Full-size planes used when a skin texture *fully* replaces a note (no colored
// border). The texture's own alpha defines the note shape; we tint via
// material.color * map, so a plain opaque quad sized to the note bbox is enough.
export const _tapSkinGeo = markShared(new THREE.PlaneGeometry(TAP_SIZE, TAP_SIZE));
export const _touchSkinGeo = markShared(new THREE.PlaneGeometry(TOUCH_SIZE, TOUCH_SIZE));
export const _slideSkinGeo = markShared(new THREE.PlaneGeometry(SLIDE_SIZE, SLIDE_SIZE));

export interface SoftShapeTex {
  texture: THREE.CanvasTexture;
  size: number;
}

const softShapeTexCache = new Map<string, SoftShapeTex>();
const SOFT_SHAPE_TEX_CACHE_MAX = 128;

export function disposeSoftShapeTexCache(): void {
  softShapeTexCache.forEach((rec) => rec.texture.dispose());
  softShapeTexCache.clear();
}

function evictSoftShapeTexCache(): void {
  while (softShapeTexCache.size > SOFT_SHAPE_TEX_CACHE_MAX) {
    const oldestKey = softShapeTexCache.keys().next().value;
    if (oldestKey === undefined) break;
    const rec = softShapeTexCache.get(oldestKey);
    if (!rec) {
      softShapeTexCache.delete(oldestKey);
      continue;
    }
    rec.texture.dispose();
    softShapeTexCache.delete(oldestKey);
  }
}

function softShapeBBox(pts: RingPt[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** 软边环形纹理：以线宽 thickness（世界单位）沿多边形描边，环带落在 [maxR-thickness, maxR]。 */
export function makeSoftRingTexture(outer: RingPt[], thickness: number): SoftShapeTex {
  const key = `r|${JSON.stringify(outer)}|${thickness.toFixed(4)}`;
  const hit = softShapeTexCache.get(key);
  if (hit) return hit;
  const { minX, minY, maxX, maxY } = softShapeBBox(outer);
  const pad = Math.max(thickness * 2.5, 0.02);
  const size = Math.max(maxX - minX, maxY - minY) + pad * 2;
  let maxR = 0;
  for (const [x, y] of outer) {
    const r = Math.hypot(x, y);
    if (r > maxR) maxR = r;
  }
  const k = maxR > 0 ? Math.max(0, maxR - thickness / 2) / maxR : 0;
  const RES = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RES;
  const ctx = canvas.getContext('2d')!;
  const s = RES / size;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, thickness * s);
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;
  ctx.beginPath();
  ctx.moveTo((outer[0][0] * k + size / 2) * s, (size / 2 - outer[0][1] * k) * s);
  for (let i = 1; i < outer.length; i++) {
    ctx.lineTo((outer[i][0] * k + size / 2) * s, (size / 2 - outer[i][1] * k) * s);
  }
  ctx.closePath();
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const record: SoftShapeTex = { texture, size };
  softShapeTexCache.set(key, record);
  evictSoftShapeTexCache();
  return record;
}

/** 软边填充纹理：多边形实心填充（canvas 自带抗锯齿，边缘平滑）。 */
export function makeSoftFillTexture(pts: RingPt[]): SoftShapeTex {
  const key = `f|${JSON.stringify(pts)}`;
  const hit = softShapeTexCache.get(key);
  if (hit) return hit;
  const { minX, minY, maxX, maxY } = softShapeBBox(pts);
  const pad = 0.02;
  const size = Math.max(maxX - minX, maxY - minY) + pad * 2;
  const RES = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RES;
  const ctx = canvas.getContext('2d')!;
  const s = RES / size;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo((pts[0][0] + size / 2) * s, (size / 2 - pts[0][1]) * s);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo((pts[i][0] + size / 2) * s, (size / 2 - pts[i][1]) * s);
  }
  ctx.closePath();
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const record: SoftShapeTex = { texture, size };
  softShapeTexCache.set(key, record);
  evictSoftShapeTexCache();
  return record;
}

/** 默认皮肤描边环网格（软边纹理）；只有 isBorder='outer' 的版本进入描边 Bloom 层。 */
export function makeRingMesh(
  outer: RingPt[],
  thickness: number,
  color: string | THREE.Color,
  opacity: number,
  isBorder?: string,
): THREE.Mesh {
  const rec = makeSoftRingTexture(outer, thickness);
  const mesh = new THREE.Mesh(
    _unitGeo,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      map: rec.texture,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    }),
  );
  mesh.scale.set(rec.size, rec.size, 1);
  if (isBorder) mesh.userData.isBorder = isBorder;
  if (isBorder === 'outer') mesh.layers.enable(OUTLINE_BLOOM_LAYER);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** 默认皮肤填充面（软边纹理），略微后移让描边稳定压在其上。 */
export function makeSoftFillMesh(
  pts: RingPt[],
  color: string | THREE.Color,
  opacity: number,
): THREE.Mesh {
  const rec = makeSoftFillTexture(pts);
  const mesh = new THREE.Mesh(
    _unitGeo,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      map: rec.texture,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    }),
  );
  mesh.scale.set(rec.size, rec.size, 1);
  mesh.position.z = FILL_Z;
  mesh.userData.defaultFill = true;
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function makeOutlineGeo(pts: RingPt[]): THREE.BufferGeometry {
  const v: number[] = [];
  for (const [x, y] of pts) v.push(x, y, 0);
  v.push(pts[0][0], pts[0][1], 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

export const _tapOutlineGeo = markShared(makeOutlineGeo(TAP_RING_OUTER));
export const _touchOutlineGeo = markShared(makeOutlineGeo(TOUCH_RING_OUTER));
export const _slideOutlineGeo = markShared(makeOutlineGeo(SLIDE_RING_OUTER));
