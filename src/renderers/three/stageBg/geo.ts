import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Converts any BufferGeometry into crisp non-indexed flat-shaded Low-Poly triangles
 * with clean planar face normals and stripped unused attributes so merges always succeed.
 */
function finalizeFlatLowPoly(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  // Strip attributes other than position before computing flat face normals
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position') nonIdx.deleteAttribute(key);
  }
  nonIdx.computeVertexNormals();
  nonIdx.computeBoundingSphere();
  return nonIdx;
}

/**
 * Merges multiple flat-shaded Low-Poly geometries into one unified BufferGeometry
 * and disposes all intermediate parts.
 */
function mergeFlatParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((p) => finalizeFlatLowPoly(p));
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    return finalizeFlatLowPoly(new THREE.BoxGeometry(1, 1, 1));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** Deterministic PRNG for procedural Low-Poly rock/building sculpting. */
export function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ============================================================================
// Shared Minimal Low-Poly Primitives
// ============================================================================

/** Unit flat-shaded cube centered at origin. */
export function createUnitBoxFlat(): THREE.BufferGeometry {
  return finalizeFlatLowPoly(new THREE.BoxGeometry(1, 1, 1));
}

/** Thin elongated diamond flake (used for Holo Rain drops & Solar Wind grains). */
export function createThinDiamondGeo(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // Front double-triangle diamond (vertical Y axis, very slender)
    0, 0.5, 0,
    -0.12, 0, 0,
    0.12, 0, 0,

    -0.12, 0, 0,
    0, -0.5, 0,
    0.12, 0, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Crisp flat-shaded octahedron (used for Star Sparks & micro crystal nodes). */
export function createOctahedronFlat(radius = 1): THREE.BufferGeometry {
  return finalizeFlatLowPoly(new THREE.OctahedronGeometry(radius, 0));
}

/** Crisp flat-shaded tetrahedron (used for Ember Sparks & debris shards). */
export function createTetrahedronFlat(radius = 1): THREE.BufferGeometry {
  return finalizeFlatLowPoly(new THREE.TetrahedronGeometry(radius, 0));
}

/** Flat thin polygonal ring (for subtle peripheral chime echo ripples). */
export function createPolygonRingGeo(
  sides: number,
  innerR: number,
  outerR: number,
): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, sides, 1);
  return finalizeFlatLowPoly(geo);
}

// ============================================================================
// Track 01: Neon Cyberspace Assets
// ============================================================================

/**
 * Architectural Low-Poly skyscraper silhouette built from 2-3 stepped/chamfered
 * volumes (podium + main shaft + beveled/stepped crown), bottom-pivoted at y = 0,
 * total normalized height = 1.0, footprint ≈ 1.0 × 1.0.
 */
export function createChamferedTowerGeo(variant: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  if (variant === 0) {
    // Stepped brutalist monolith with chamfered roof wedge
    const podium = new THREE.BoxGeometry(1.06, 0.24, 1.06);
    podium.translate(0, 0.12, 0);
    parts.push(podium);

    const shaft = new THREE.BoxGeometry(0.88, 0.56, 0.88);
    shaft.translate(0, 0.24 + 0.28, 0);
    parts.push(shaft);

    // Chamfered crown (4-sided frustum rotated 45deg to align with box)
    const crown = new THREE.CylinderGeometry(0.36, 0.62, 0.2, 4, 1);
    crown.rotateY(Math.PI / 4);
    crown.translate(0, 0.8 + 0.1, 0);
    parts.push(crown);
  } else if (variant === 1) {
    // Asymmetric twin-setback tower (modern minimalist silhouette)
    const base = new THREE.BoxGeometry(1.0, 0.42, 0.94);
    base.translate(0, 0.21, 0);
    parts.push(base);

    const mid = new THREE.BoxGeometry(0.76, 0.38, 0.82);
    mid.translate(-0.08, 0.42 + 0.19, 0.03);
    parts.push(mid);

    const spireBlock = new THREE.BoxGeometry(0.46, 0.2, 0.52);
    spireBlock.translate(-0.14, 0.8 + 0.1, 0.06);
    parts.push(spireBlock);
  } else {
    // Sleek octagonal-chamfered corporate tower
    const base = new THREE.CylinderGeometry(0.56, 0.64, 0.28, 8, 1);
    base.rotateY(Math.PI / 8);
    base.translate(0, 0.14, 0);
    parts.push(base);

    const shaft = new THREE.CylinderGeometry(0.46, 0.54, 0.6, 8, 1);
    shaft.rotateY(Math.PI / 8);
    shaft.translate(0, 0.28 + 0.3, 0);
    parts.push(shaft);

    const cap = new THREE.CylinderGeometry(0.28, 0.44, 0.12, 8, 1);
    cap.rotateY(Math.PI / 8);
    cap.translate(0, 0.88 + 0.06, 0);
    parts.push(cap);
  }

  return mergeFlatParts(parts);
}

/**
 * Minimal trapezoidal elevated highway deck + low chamfered outer guardrails.
 * Top road surface sits at y = 0; spans length along Z.
 */
export function createHighwayDeckGeo(length = 200): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Main deck slab (trapezoidal underside via 4-sided frustum or clean chamfered beam)
  const deck = new THREE.BoxGeometry(28, 1.2, length);
  deck.translate(0, -0.6, 0);
  parts.push(deck);

  // Subtle recessed underside spine for elevated viaduct feel
  const spine = new THREE.BoxGeometry(16, 2.2, length);
  spine.translate(0, -2.3, 0);
  parts.push(spine);

  // Left & right low sloped guardrails at outer shoulders (x = ±13.6)
  const leftRail = new THREE.BoxGeometry(0.85, 1.05, length);
  leftRail.rotateZ(-0.14);
  leftRail.translate(-13.6, 0.45, 0);
  parts.push(leftRail);

  const rightRail = new THREE.BoxGeometry(0.85, 1.05, length);
  rightRail.rotateZ(0.14);
  rightRail.translate(13.6, 0.45, 0);
  parts.push(rightRail);

  return mergeFlatParts(parts);
}

/**
 * Sleek beveled overhead highway gantry arch framing the outer perimeter.
 * Clears |x| < 18 and y < 14 so center Hollow Core is completely open.
 */
export function createGantryArchGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Left & right canted piers
  const leftPier = new THREE.BoxGeometry(1.6, 28, 2.4);
  leftPier.rotateZ(-0.08);
  leftPier.translate(-21.5, 1.5, 0);
  parts.push(leftPier);

  const rightPier = new THREE.BoxGeometry(1.6, 28, 2.4);
  rightPier.rotateZ(0.08);
  rightPier.translate(21.5, 1.5, 0);
  parts.push(rightPier);

  // Overhead crossbeam well above the note reading zone
  const beam = new THREE.BoxGeometry(44, 1.9, 2.6);
  beam.translate(0, 15.6, 0);
  parts.push(beam);

  // Angled corner gussets
  const leftGusset = new THREE.BoxGeometry(6.5, 1.3, 2.0);
  leftGusset.rotateZ(0.55);
  leftGusset.translate(-18.2, 13.4, 0);
  parts.push(leftGusset);

  const rightGusset = new THREE.BoxGeometry(6.5, 1.3, 2.0);
  rightGusset.rotateZ(-0.55);
  rightGusset.translate(18.2, 13.4, 0);
  parts.push(rightGusset);

  return mergeFlatParts(parts);
}

/**
 * Giant hollow chamfered hexagonal mainframe ring (6 thick beveled edge bars
 * enclosing an open radius of `radius`, strictly framing outer periphery).
 */
export function createHexMatrixRingGeo(
  radius = 28,
  barWidth = 1.65,
  barDepth = 2.8,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sides = 6;
  const edgeLen = 2 * radius * Math.sin(Math.PI / sides) + barWidth * 0.42;

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 6;
    const apothem = radius * Math.cos(Math.PI / sides);
    const bar = new THREE.BoxGeometry(edgeLen, barWidth, barDepth);
    bar.rotateZ(a + Math.PI / 2);
    bar.translate(Math.cos(a) * apothem, Math.sin(a) * apothem, 0);
    parts.push(bar);

    // Subtle outer corner fin for architectural precision
    const fin = new THREE.BoxGeometry(barWidth * 1.4, barWidth * 1.4, barDepth * 1.35);
    const ca = (i / sides) * Math.PI * 2;
    fin.rotateZ(ca);
    fin.translate(Math.cos(ca) * (radius + 0.6), Math.sin(ca) * (radius + 0.6), 0);
    parts.push(fin);
  }

  return mergeFlatParts(parts);
}

/**
 * Single beveled bar segment of the Firewall Lockdown Frame.
 * 8 segments assemble into an octagonal perimeter frame that contracts in m37-40
 * and shatters radially outward at m41 beat 1.
 */
export function createFirewallSegmentGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.BoxGeometry(10.5, 1.15, 1.8);
  parts.push(main);

  const bevelLip = new THREE.BoxGeometry(8.2, 0.55, 2.35);
  bevelLip.translate(0, 0.42, 0);
  parts.push(bevelLip);

  return mergeFlatParts(parts);
}

/**
 * Ultra-minimal flat-faceted geometric origami cloud/wing silhouette for m41 Overdrive sky.
 */
export function createOrigamiCloudGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.OctahedronGeometry(1, 0);
  main.scale(4.2, 0.45, 1.4);
  parts.push(main);

  const wing = new THREE.OctahedronGeometry(1, 0);
  wing.scale(2.6, 0.32, 1.1);
  wing.translate(2.2, 0.14, -0.35);
  parts.push(wing);

  return mergeFlatParts(parts);
}

// ============================================================================
// Track 02: Nebula Drift Assets
// ============================================================================

/**
 * Minimalist faceted matte solar-sail wingtip (anchored to bottom-left / bottom-right corners).
 * Extends cleanly inward/upward from its corner pivot with folded origami ribs.
 */
export function createSolarSailWingGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(4.2, 0.18);
  shape.lineTo(2.4, 1.35);
  shape.lineTo(0.25, 2.55);
  shape.closePath();

  const mainBlade = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
  });

  // Sleek folded outer keel strut
  const strut = new THREE.BoxGeometry(4.4, 0.14, 0.22);
  strut.rotateZ(0.22);
  strut.translate(1.85, 0.62, 0.08);

  // Secondary inner vane
  const vane = new THREE.BoxGeometry(2.3, 0.09, 0.16);
  vane.rotateZ(0.86);
  vane.translate(0.95, 1.28, 0.1);

  return mergeFlatParts([mainBlade, strut, vane]);
}

/**
 * Faceted Low-Poly asteroid sculpted from an Icosahedron with deterministic radial jitter
 * and hard planar normals so Dual Rim Lighting catches clean crystalline rock faces.
 */
export function createLowPolyAsteroidGeo(seed: number): THREE.BufferGeometry {
  const rand = seededRand(seed);
  const raw = new THREE.IcosahedronGeometry(1, 0);
  const pos = raw.attributes.position as THREE.BufferAttribute;

  // Group coincident vertices so faces stay watertight while perturbing radii
  const bucketMap = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let scale = bucketMap.get(key);
    if (scale === undefined) {
      scale = 0.72 + rand() * 0.48;
      bucketMap.set(key, scale);
    }
    pos.setXYZ(i, x * scale, y * scale * 0.86, z * scale);
  }
  return finalizeFlatLowPoly(raw);
}

/**
 * Faceted Low-Poly ringed planet (sphere + separate flat segmented planetary ring).
 */
export function createRingedPlanetParts(): {
  body: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
} {
  const body = finalizeFlatLowPoly(new THREE.IcosahedronGeometry(1, 1));

  // Beveled flat planetary ring with 18 clean facets
  const ringShape = new THREE.Shape();
  const segs = 20;
  const outerR = 2.15;
  const innerR = 1.48;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) ringShape.moveTo(x, y);
    else ringShape.lineTo(x, y);
  }
  const hole = new THREE.Path();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  ringShape.holes.push(hole);

  const ringRaw = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.08,
    bevelEnabled: false,
  });
  ringRaw.rotateX(Math.PI / 2);
  ringRaw.translate(0, -0.04, 0);
  const ring = finalizeFlatLowPoly(ringRaw);

  return { body, ring };
}

/**
 * Sculpted Low-Poly arc-block segment for the colossal Event Horizon Ring.
 * 18 segments arrange around radius R ≈ 24..26 enclosing the entire outer periphery.
 */
export function createEventHorizonArcGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Primary curved-facet monolith block (length along X, radial thickness along Y, depth along Z)
  const block = new THREE.BoxGeometry(7.2, 1.75, 2.6);
  parts.push(block);

  // Stepped outer ridge for crisp dual-rim silhouette catch
  const outerRidge = new THREE.BoxGeometry(6.0, 0.72, 1.55);
  outerRidge.translate(0, 1.12, 0.25);
  parts.push(outerRidge);

  // Inner chamfer strip
  const innerLip = new THREE.BoxGeometry(6.6, 0.45, 1.2);
  innerLip.translate(0, -1.0, -0.2);
  parts.push(innerLip);

  return mergeFlatParts(parts);
}

// ============================================================================
// Track 03: Cinder to Crystal Assets
// ============================================================================

/**
 * Stout chamfered hexagonal basalt column (honoring carbon's 6-membered ring).
 * Bottom-pivoted at y = 0, normalized height = 1.0, radius ≈ 1.0.
 * Pure dark matte facets — zero lava crack textures.
 */
export function createChamferedHexColumnGeo(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(1.06, 0.0),
    new THREE.Vector2(1.02, 0.12),
    new THREE.Vector2(0.96, 0.88),
    new THREE.Vector2(0.76, 0.98),
    new THREE.Vector2(0.001, 1.0),
  ];
  const raw = new THREE.LatheGeometry(profile, 6);
  return finalizeFlatLowPoly(raw);
}

/**
 * Heavy beveled monumental pressure beam (Act II top/bottom iron-curtain compression).
 */
export function createPressureBeamGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.BoxGeometry(72, 3.6, 4.8);
  parts.push(main);

  // Beveled central keel & side ribs for crisp architectural light catch
  const rib = new THREE.BoxGeometry(66, 1.4, 5.8);
  rib.translate(0, -1.5, 0);
  parts.push(rib);

  const leftClamp = new THREE.BoxGeometry(8, 5.2, 6.2);
  leftClamp.translate(-26, 0, 0);
  parts.push(leftClamp);

  const rightClamp = new THREE.BoxGeometry(8, 5.2, 6.2);
  rightClamp.translate(26, 0, 0);
  parts.push(rightClamp);

  return mergeFlatParts(parts);
}

/**
 * Sharp elongated ice-blue crystal spike emerging from basalt seams in Act III.
 * Bottom-pivoted at y = 0, normalized height = 1.0.
 */
export function createCrystalSpikeGeo(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.28, 0.08),
    new THREE.Vector2(0.22, 0.62),
    new THREE.Vector2(0.001, 1.0),
  ];
  const raw = new THREE.LatheGeometry(profile, 4);
  return finalizeFlatLowPoly(raw);
}

/**
 * Slender, sharp faceted octagonal/rhombic prism spire for Act IV Crystal Wings.
 * Centered vertically around y = 0 (total length = 2.0) so it tilts gracefully
 * as symmetrical wing blades along the left & right outer periphery.
 */
export function createCrystalWingPillarGeo(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, -1.0),
    new THREE.Vector2(0.32, -0.62),
    new THREE.Vector2(0.42, -0.08),
    new THREE.Vector2(0.36, 0.56),
    new THREE.Vector2(0.001, 1.0),
  ];
  const raw = new THREE.LatheGeometry(profile, 6);
  // Subtle asymmetric rhombic squash so prism facets catch specular rim crisply
  raw.scale(1.0, 1.0, 0.68);
  return finalizeFlatLowPoly(raw);
}
