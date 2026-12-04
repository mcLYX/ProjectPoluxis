import * as THREE from 'three';

/** Deterministic PRNG (Mulberry32) so 3D scenes are reproducible and crisp. */
export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

const _initWhite = new THREE.Color(0xffffff);

/**
 * Pre-allocates `instanceColor` buffer on an InstancedMesh before the first draw call
 * so Three.js compiles `USE_INSTANCING_COLOR` once at setup with zero mid-song shader hitches.
 */
export function initInstanceColors(mesh: THREE.InstancedMesh, count: number): void {
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, _initWhite);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * Converts a BufferGeometry to non-indexed faceted form and attaches a `aBary` vec3
 * barycentric attribute so `createWireFacetMaterial` can draw razor-sharp anti-aliased edges.
 */
export function addBarycentricAttribute(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src;
  const count = geo.attributes.position.count;
  const bary = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 3) {
    const b0 = i * 3;
    bary[b0] = 1;
    bary[b0 + 1] = 0;
    bary[b0 + 2] = 0;
    const b1 = (i + 1) * 3;
    bary[b1] = 0;
    bary[b1 + 1] = 1;
    bary[b1 + 2] = 0;
    const b2 = (i + 2) * 3;
    bary[b2] = 0;
    bary[b2 + 1] = 0;
    bary[b2 + 2] = 1;
  }
  geo.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merges multiple BufferGeometries into a single clean non-indexed faceted BufferGeometry
 * (position + normal + uv + aBary).
 */
export function mergeFacetedGeometries(
  geos: THREE.BufferGeometry[],
  withBary = false,
): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let vOffset = 0;

  for (const g of nonIndexed) {
    const pAttr = g.attributes.position;
    const uvAttr = g.attributes.uv;
    const count = pAttr.count;
    for (let i = 0; i < count; i++) {
      const i3 = (vOffset + i) * 3;
      pos[i3] = pAttr.getX(i);
      pos[i3 + 1] = pAttr.getY(i);
      pos[i3 + 2] = pAttr.getZ(i);
      const i2 = (vOffset + i) * 2;
      if (uvAttr) {
        uv[i2] = uvAttr.getX(i);
        uv[i2 + 1] = uvAttr.getY(i);
      }
    }
    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeVertexNormals();
  return withBary ? addBarycentricAttribute(merged) : merged;
}

/**
 * Sleek architectural stepped skyscraper (bottom-grounded at y = 0, height = 1.0)
 * preserving clean quad UVs per box sub-part so `createArchBoxMaterial` renders razor-clean
 * rectangular architectural outlines with ZERO messy diagonal lines.
 */
export function createCyberTowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const main = new THREE.BoxGeometry(0.94, 0.72, 0.94);
  main.translate(0, 0.36, 0);
  parts.push(main);

  const upper = new THREE.BoxGeometry(0.68, 0.22, 0.7);
  upper.translate(0.03, 0.83, 0);
  parts.push(upper);

  const cap = new THREE.BoxGeometry(0.42, 0.06, 0.44);
  cap.translate(0.03, 0.97, 0);
  parts.push(cap);

  // Slim antenna + beacon: a skyline cue, not facade texture.
  const mast = new THREE.BoxGeometry(0.035, 0.16, 0.035);
  mast.translate(0.03, 1.08, 0);
  parts.push(mast);

  const beacon = new THREE.BoxGeometry(0.08, 0.035, 0.08);
  beacon.translate(0.03, 1.18, 0);
  parts.push(beacon);

  const merged = mergeFacetedGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Mainframe server rack: stacked rectangular slabs with a readable silhouette
 * (bottom-grounded, height = 1.0). Uses quad UVs so the arch material can draw
 * window-status bands instead of a spike.
 */
export function createMainframeTowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const base = new THREE.BoxGeometry(0.86, 0.6, 0.68);
  base.translate(0, 0.3, 0);
  parts.push(base);

  const mid = new THREE.BoxGeometry(0.72, 0.26, 0.58);
  mid.translate(0, 0.73, 0);
  parts.push(mid);

  const top = new THREE.BoxGeometry(0.58, 0.18, 0.5);
  top.translate(0, 0.95, 0);
  parts.push(top);

  const merged = mergeFacetedGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Crisp faceted low-poly polyhedron (ember chunk / space asteroid) with barycentric edges.
 */
export function createFacetedPolyhedronGeometry(
  seed: number,
  jaggedness = 0.24,
  detail = 0,
): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1, detail);
  const pos = base.attributes.position;
  const rng = createRng(seed);

  const offsets = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let scale = offsets.get(key);
    if (scale === undefined) {
      scale = 1 + (rng() - 0.5) * 2 * jaggedness;
      offsets.set(key, scale);
    }
    pos.setXYZ(i, x * scale, y * scale * 0.86, z * scale);
  }

  const faceted = addBarycentricAttribute(base);
  base.dispose();
  return faceted;
}

/**
 * Sweeping low-poly wireframe canyon terrain strip (high flanking mountain ridges on left/right,
 * low dark open valley in center, seamlessly tileable along Z!).
 */
export function createCanyonTerrainGeometry(
  width: number,
  length: number,
  segX = 18,
  segZ = 24,
): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(width, length, segX, segZ);
  plane.rotateX(-Math.PI / 2);
  const pos = plane.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const normX = Math.abs(x) / (width * 0.5); // 0 in center, 1 at far left/right
    // Periodic along Z so two chained strips tile seamlessly with zero seam!
    const zPhase = ((z + length * 0.5) / length) * Math.PI * 2;
    const ridgeNoise =
      Math.sin(zPhase * 3 + x * 0.34) * 1.45 +
      Math.cos(zPhase * 5 - x * 0.22) * 0.85 +
      Math.sin(zPhase * 2 + x * 0.62) * 0.55;
    // Keep central play corridor valley low and quiet, sweep mountains up along outer flanks
    const flankLift = Math.pow(Math.max(0, normX - 0.16) / 0.84, 1.75) * 11.5;
    const centerUndulation = (1 - flankLift / 11.5) * (Math.sin(zPhase * 2 + x * 0.25) * 0.45);
    const y = flankLift + ridgeNoise * (0.22 + normX * 0.85) + centerUndulation;
    pos.setY(i, y);
  }

  const faceted = addBarycentricAttribute(plane);
  plane.dispose();
  return faceted;
}

/**
 * Clean faceted hexagonal basalt monolith column (bottom-grounded at y = 0, height = 1.0)
 * with barycentric wire-edge attributes.
 */
export function createBasaltColumnGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(0.5, 0.56, 0.8, 6);
  shaft.translate(0, 0.4, 0);
  parts.push(shaft);

  // Flat mesa rim instead of a tapered spike crown.
  const ledge = new THREE.CylinderGeometry(0.6, 0.52, 0.1, 6);
  ledge.translate(0, 0.85, 0);
  parts.push(ledge);

  const cap = new THREE.CylinderGeometry(0.52, 0.6, 0.06, 6);
  cap.translate(0, 0.93, 0);
  parts.push(cap);

  const merged = mergeFacetedGeometries(parts, true);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Sleek faceted hexagonal diamond crystal spire (bottom-grounded at y = 0, height = 1.0)
 * with sharp pyramidal crown and barycentric wire-edge attributes.
 */
export function createCrystalSpireGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const body = new THREE.CylinderGeometry(0.36, 0.46, 0.72, 6);
  body.translate(0, 0.36, 0);
  parts.push(body);

  const shoulder = new THREE.CylinderGeometry(0.3, 0.36, 0.16, 6);
  shoulder.translate(0, 0.8, 0);
  parts.push(shoulder);

  // Flat crystal cap: an obelisk/cluster, not a spike.
  const cap = new THREE.CylinderGeometry(0.34, 0.3, 0.06, 6);
  cap.translate(0, 0.91, 0);
  parts.push(cap);

  const merged = mergeFacetedGeometries(parts, true);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Faceted octahedron diamond gem (centered at origin, elongated vertically) with barycentric edges.
 */
export function createDiamondGemGeometry(): THREE.BufferGeometry {
  // A squat cut-gem silhouette reads as a crystal landmark, not a spike.
  const base = new THREE.DodecahedronGeometry(1, 0);
  base.scale(1.0, 0.92, 1.0);
  const faceted = addBarycentricAttribute(base);
  base.dispose();
  return faceted;
}

/**
 * Crisp geometric Star-Sail delta glider (matches the sleek arrow silhouette in Nebula Drift cover).
 */
export function createStarSailGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 2.2);
  shape.lineTo(1.55, -1.35);
  shape.lineTo(0, -0.62);
  shape.lineTo(-1.55, -1.35);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  extrude.center();
  extrude.rotateX(-Math.PI / 2);
  const faceted = addBarycentricAttribute(extrude);
  extrude.dispose();
  return faceted;
}

/**
 * Feathery multi-lobe radial nebula mist texture (ZERO polygon edges, ultra-soft cosmic gas).
 */
export function createSoftNebulaTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const puffs = [
    { x: 128, y: 128, r: 120, a: 0.42 },
    { x: 96, y: 118, r: 86, a: 0.28 },
    { x: 162, y: 136, r: 82, a: 0.26 },
    { x: 124, y: 98, r: 72, a: 0.2 },
    { x: 136, y: 158, r: 76, a: 0.18 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(255,255,255,${p.a})`);
    g.addColorStop(0.42, `rgba(255,255,255,${p.a * 0.42})`);
    g.addColorStop(0.76, `rgba(255,255,255,${p.a * 0.1})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp 4-point diamond star-flare texture (matches the crystal & cosmic sparkles in cover art).
 */
export function createStarFlareTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const half = s / 2;

  // Soft core halo
  const core = ctx.createRadialGradient(half, half, 0, half, half, half * 0.45);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, s, s);

  // Horizontal & vertical crisp flare spikes
  const drawSpike = (rx: number, ry: number) => {
    ctx.save();
    ctx.translate(half, half);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSpike(half * 0.96, 3.2);
  drawSpike(3.2, half * 0.96);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial pinpoint glow texture for stars & embers.
 */
export function createSoftGlowTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
