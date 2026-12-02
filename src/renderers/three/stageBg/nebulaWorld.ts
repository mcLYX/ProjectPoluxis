import * as THREE from 'three';
import {
  createEventHorizonArcGeo,
  createLowPolyAsteroidGeo,
  createOctahedronFlat,
  createPolygonRingGeo,
  createRingedPlanetParts,
  createSolarSailWingGeo,
  createThinDiamondGeo,
  seededRand,
} from './geo';
import { createAccentMatteMaterial, createObsidianMaterial } from './materials';
import {
  applyAtmosphereStops,
  copyPalette,
  createPalette,
  lerpPalette,
  setPaletteHex,
} from './palette';
import type {
  StageFogUniforms,
  StageFrameContext,
  StageLightUniforms,
  StageWorldInstance,
} from './types';

export type NebulaWorldVariant = 'story' | 'nebula-canyon' | 'solar-sail' | 'zero-g-void';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function posMod(v: number, m: number): number {
  return ((v % m) + m) % m;
}

// Obsidian cosmic silhouettes + atmospheric deep-space nebula mist (tight dual rim on edges only)
const PAL_HORIZON = setPaletteHex(createPalette(), {
  primary: '#46a8c7',
  secondary: '#8f4c7a',
  highlight: '#9ad6e8',
  surface: '#070c17',
  dark: '#03050c',
  fog: '#0c162b',
});

const PAL_SOLAR_WIND = setPaletteHex(createPalette(), {
  primary: '#4fc2de',
  secondary: '#b88258',
  highlight: '#a8dce8',
  surface: '#080e1c',
  dark: '#040710',
  fog: '#0f1c33',
});

const PAL_NEBULA_CORE = setPaletteHex(createPalette(), {
  primary: '#4ac8e6',
  secondary: '#d96692',
  highlight: '#b0e2f0',
  surface: '#0a0e1c',
  dark: '#04060f',
  fog: '#1b1633',
});

const PAL_ZERO_G = setPaletteHex(createPalette(), {
  primary: '#487fa3',
  secondary: '#523e75',
  highlight: '#89b4cf',
  surface: '#050710',
  dark: '#020308',
  fog: '#070b18',
});

const PAL_EVENT_HORIZON = setPaletteHex(createPalette(), {
  primary: '#5cc2de',
  secondary: '#d47f9d',
  highlight: '#ebc0ad',
  surface: '#0a0c18',
  dark: '#04050c',
  fog: '#1d152e',
});

const TOP_HORIZON = new THREE.Color('#162a47');
const TOP_SOLAR_WIND = new THREE.Color('#1a3852');
const TOP_NEBULA_CORE = new THREE.Color('#32214f');
const TOP_ZERO_G = new THREE.Color('#0c1429');
const TOP_EVENT_HORIZON = new THREE.Color('#38234c');

interface AsteroidSlot {
  variant: 0 | 1 | 2;
  idxInVariant: number;
  angle: number;
  radius: number;
  zBase: number;
  scale: number;
  rotSpeedX: number;
  rotSpeedY: number;
  rotOffset: number;
  speedMul: number;
}

interface SolarGrain {
  angle: number;
  radius: number;
  zBase: number;
  driftX: number;
  driftY: number;
  len: number;
  warm: boolean;
}

const CORRIDOR_LEN = 200;
const NEAR_Z = 10;
const ASTEROIDS_PER_VARIANT = 18; // 54 asteroids — crisp silhouette ring, low GPU cost
const TOTAL_ASTEROIDS = ASTEROIDS_PER_VARIANT * 3;
const GRAIN_COUNT = 72;
const HORIZON_SEGS = 18;

const _dummy = new THREE.Object3D();
const _pal = createPalette();
const _fogTop = new THREE.Color();
const _tmpColor = new THREE.Color();

export function createNebulaWorld(
  parent: THREE.Group,
  fog: StageFogUniforms,
  lights: StageLightUniforms,
  variant: NebulaWorldVariant,
): StageWorldInstance {
  const root = new THREE.Group();
  root.name = `nebula-obsidian-${variant}`;
  parent.add(root);

  const rand = seededRand(96056);

  // ---- Opaque Early-Z Obsidian Cosmic Materials (sharp rim catch, zero clay flood) ----
  const asteroidMat = createObsidianMaterial(fog, lights, {
    color: '#080c17',
    rimScale: 1.55,
    facetScale: 0.85,
  });

  const planetMat = createObsidianMaterial(fog, lights, {
    color: '#070b15',
    rimScale: 1.7,
    facetScale: 0.9,
  });

  const planetRingMat = createObsidianMaterial(fog, lights, {
    color: '#0c1120',
    rimScale: 1.4,
    facetScale: 0.85,
    side: THREE.DoubleSide,
  });

  const sailMat = createObsidianMaterial(fog, lights, {
    color: '#060912',
    rimScale: 0.9,
    facetScale: 0.7,
  });

  const horizonRingMat = createObsidianMaterial(fog, lights, {
    color: '#080a14',
    rimScale: 1.85,
    facetScale: 0.95,
    emissive: '#3e2e4a',
    emissiveIntensity: 0.04,
  });

  const horizonEdgeMat = createAccentMatteMaterial(fog, {
    color: '#d48ca3',
    opacity: 0.0,
    intensity: 0.85,
  });

  const grainMat = createAccentMatteMaterial(fog, {
    color: '#ffffff',
    opacity: 0.28,
    intensity: 0.85,
  });

  const sparkMats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    sparkMats.push(
      createAccentMatteMaterial(fog, {
        color: i % 2 === 0 ? '#7ecbe0' : '#d490a8',
        opacity: 0.0,
        intensity: 0.88,
      }),
    );
  }

  const echoMats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    echoMats.push(
      createAccentMatteMaterial(fog, {
        color: '#6caac4',
        opacity: 0.0,
        intensity: 0.82,
      }),
    );
  }

  // ---- Geometries ----
  const asteroidGeos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] = [
    createLowPolyAsteroidGeo(101),
    createLowPolyAsteroidGeo(202),
    createLowPolyAsteroidGeo(303),
  ];
  const planetParts = createRingedPlanetParts();
  const sailGeo = createSolarSailWingGeo();
  const arcBlockGeo = createEventHorizonArcGeo();
  const outerThinRingGeo = createPolygonRingGeo(36, 26.7, 27.15);
  const diamondGeo = createThinDiamondGeo();
  const sparkGeo = createOctahedronFlat(0.42);
  const echoRingGeo = createPolygonRingGeo(8, 0.965, 1.0);

  // ---- 1. Bottom-Corner Matte Solar Sails ----
  const sailGroup = new THREE.Group();
  root.add(sailGroup);

  const leftSail = new THREE.Mesh(sailGeo, sailMat);
  leftSail.position.set(-10.8, -6.15, -8.8);
  leftSail.rotation.set(0.18, 0.24, -0.06);
  sailGroup.add(leftSail);

  const rightSail = new THREE.Mesh(sailGeo, sailMat);
  rightSail.scale.x = -1;
  rightSail.position.set(10.8, -6.15, -8.8);
  rightSail.rotation.set(0.18, -0.24, 0.06);
  sailGroup.add(rightSail);

  // ---- 2. Wide Hollow-Core Asteroid Ring (radius >= 23 so center stays clean purely by geometry + mist) ----
  const asteroidGroup = new THREE.Group();
  root.add(asteroidGroup);

  const asteroidInsts: [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh] = [
    new THREE.InstancedMesh(asteroidGeos[0], asteroidMat, ASTEROIDS_PER_VARIANT),
    new THREE.InstancedMesh(asteroidGeos[1], asteroidMat, ASTEROIDS_PER_VARIANT),
    new THREE.InstancedMesh(asteroidGeos[2], asteroidMat, ASTEROIDS_PER_VARIANT),
  ];
  for (const inst of asteroidInsts) {
    inst.frustumCulled = false;
    asteroidGroup.add(inst);
  }

  const asteroids: AsteroidSlot[] = [];
  const vCounts = [0, 0, 0];
  for (let i = 0; i < TOTAL_ASTEROIDS; i++) {
    const vIdx = (i % 3) as 0 | 1 | 2;
    const idxInVariant = vCounts[vIdx]++;
    const angle = (i / TOTAL_ASTEROIDS) * Math.PI * 2 + (rand() - 0.5) * 0.32;
    // Wide outer cylinder so asteroids never cross the center reading zone
    const radius = 23.0 + rand() * 24.0;
    const shade = 0.82 + rand() * 0.34;
    asteroidInsts[vIdx].setColorAt(idxInVariant, _tmpColor.setRGB(shade, shade * 1.02, shade * 1.08));

    asteroids.push({
      variant: vIdx,
      idxInVariant,
      angle,
      radius,
      zBase: (i / TOTAL_ASTEROIDS) * CORRIDOR_LEN + rand() * 3.0,
      scale: 0.95 + rand() * 2.45,
      rotSpeedX: (rand() - 0.5) * 0.22,
      rotSpeedY: (rand() - 0.5) * 0.24,
      rotOffset: rand() * Math.PI * 2,
      speedMul: 0.45 + rand() * 0.45,
    });
  }
  for (const inst of asteroidInsts) {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  // ---- 3. Upper-Right Peripheral Ringed Low-Poly Planet ----
  const planetGroup = new THREE.Group();
  planetGroup.position.set(48, 27, -108);
  root.add(planetGroup);

  const planetBody = new THREE.Mesh(planetParts.body, planetMat);
  planetBody.scale.setScalar(9.2);
  planetGroup.add(planetBody);

  const planetRing = new THREE.Mesh(planetParts.ring, planetRingMat);
  planetRing.scale.setScalar(9.2);
  planetRing.rotation.set(0.36, 0.15, -0.32);
  planetGroup.add(planetRing);

  // ---- 4. Oblique Peripheral Solar Wind Diamond Grains ----
  const grainInst = new THREE.InstancedMesh(diamondGeo, grainMat, GRAIN_COUNT);
  grainInst.frustumCulled = false;
  root.add(grainInst);

  const grains: SolarGrain[] = [];
  for (let i = 0; i < GRAIN_COUNT; i++) {
    const side = i % 2 === 0 ? 0 : Math.PI;
    const angle = side + (rand() - 0.5) * 1.28;
    const radius = 19.0 + rand() * 22.0;
    const warm = rand() > 0.62;
    grains.push({
      angle,
      radius,
      zBase: (i / GRAIN_COUNT) * CORRIDOR_LEN,
      driftX: (rand() - 0.5) * 0.8,
      driftY: 0.4 + rand() * 0.6,
      len: 1.0 + rand() * 1.4,
      warm,
    });
    grainInst.setColorAt(i, _tmpColor.set(warm ? '#cfa878' : '#73c2d6'));
  }
  if (grainInst.instanceColor) grainInst.instanceColor.needsUpdate = true;

  // ---- 5. Peripheral Glass-Bell Star Sparks ----
  const sparkMeshes: THREE.Mesh[] = [];
  const sparkCoords: Array<[number, number, number]> = [
    [-16.2, 6.4, -22],
    [16.8, 5.2, -23],
    [-19.5, -2.5, -26],
    [18.8, -4.1, -25],
    [-15.4, 1.2, -20],
    [16.0, 2.0, -21],
  ];
  for (let i = 0; i < sparkCoords.length; i++) {
    const [sx, sy, sz] = sparkCoords[i];
    const m = new THREE.Mesh(sparkGeo, sparkMats[i]);
    m.position.set(sx, sy, sz);
    m.visible = false;
    root.add(m);
    sparkMeshes.push(m);
  }

  // ---- 6. Zero-G Void Silent Echo Polygon Rings ----
  const echoMeshes: THREE.Mesh[] = [];
  const echoCoords: Array<[number, number, number]> = [
    [-17.2, 6.5, -24],
    [18.0, -5.8, -26],
    [-16.4, -6.2, -25],
    [17.5, 6.8, -23],
  ];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(echoRingGeo, echoMats[i]);
    m.position.set(echoCoords[i][0], echoCoords[i][1], echoCoords[i][2]);
    m.visible = false;
    root.add(m);
    echoMeshes.push(m);
  }

  // ---- 7. Colossal Outer Event Horizon Ring ----
  const horizonGroup = new THREE.Group();
  horizonGroup.position.set(0, 0, -40);
  horizonGroup.rotation.set(0.16, -0.1, 0);
  root.add(horizonGroup);

  const horizonSpinner = new THREE.Group();
  horizonGroup.add(horizonSpinner);

  const HORIZON_RADIUS = 25.5;
  for (let i = 0; i < HORIZON_SEGS; i++) {
    const a = (i / HORIZON_SEGS) * Math.PI * 2;
    const seg = new THREE.Mesh(arcBlockGeo, horizonRingMat);
    seg.position.set(Math.cos(a) * HORIZON_RADIUS, Math.sin(a) * HORIZON_RADIUS, 0);
    seg.rotation.z = a + Math.PI * 0.5;
    const s = 0.92 + (i % 3) * 0.08;
    seg.scale.set(1.0, s, s);
    horizonSpinner.add(seg);
  }

  const horizonEdgeHalo = new THREE.Mesh(outerThinRingGeo, horizonEdgeMat);
  horizonSpinner.add(horizonEdgeHalo);

  function update(ctx: StageFrameContext): void {
    const m = ctx.measure;
    const t = ctx.curTime;
    const beatPulse = Math.exp(-ctx.beatPhase * 4.5);

    let sailVis = 0;
    let asteroidVis = 0;
    let asteroidRadiusMul = 1.0;
    let planetVis = 0;
    let grainVis = 0;
    let dualRimBoost = 0.5;
    let sparkVis = 0;
    let echoVis = 0;
    let horizonVis = 0;
    let horizonZ = -40;
    let travelScale = 0.56;
    let baseFogDensity = 0.0118;

    if (variant === 'story') {
      if (m < 9) {
        const k = smoothstep(6.5, 9.2, m);
        lerpPalette(PAL_HORIZON, PAL_SOLAR_WIND, k, _pal);
        _fogTop.copy(TOP_HORIZON).lerp(TOP_SOLAR_WIND, k);
      } else if (m < 21) {
        const k = smoothstep(18.5, 21.5, m);
        lerpPalette(PAL_SOLAR_WIND, PAL_NEBULA_CORE, k, _pal);
        _fogTop.copy(TOP_SOLAR_WIND).lerp(TOP_NEBULA_CORE, k);
      } else if (m < 37) {
        copyPalette(PAL_NEBULA_CORE, _pal);
        _fogTop.copy(TOP_NEBULA_CORE);
        if (m > 35.5) {
          const z = smoothstep(35.5, 37.4, m);
          lerpPalette(_pal, PAL_ZERO_G, z, _pal);
          _fogTop.lerp(TOP_ZERO_G, z);
        }
      } else if (m < 45) {
        copyPalette(PAL_ZERO_G, _pal);
        _fogTop.copy(TOP_ZERO_G);
        if (m > 43.2) {
          const e = smoothstep(43.2, 45.4, m);
          lerpPalette(_pal, PAL_EVENT_HORIZON, e, _pal);
          _fogTop.lerp(TOP_EVENT_HORIZON, e);
        }
      } else {
        copyPalette(PAL_EVENT_HORIZON, _pal);
        _fogTop.copy(TOP_EVENT_HORIZON);
        if (m > 52.5) {
          const h = smoothstep(52.5, 56.0, m);
          lerpPalette(_pal, PAL_HORIZON, h, _pal);
          _fogTop.lerp(TOP_HORIZON, h);
        }
      }

      const voidFactor = smoothstep(36.4, 37.8, m) * (1 - smoothstep(44.2, 45.6, m));
      baseFogDensity = 0.0118 + voidFactor * 0.0085;

      sailVis = (1 - voidFactor * 0.72) * (1 - smoothstep(53.0, 56.0, m));

      const astEnter = smoothstep(4.8, 9.0, m);
      const astExit = 1 - smoothstep(36.0, 38.0, m);
      asteroidVis = astEnter * astExit;
      const e6Lift = smoothstep(28.5, 31.0, m) * 0.16;
      const zeroGScatter = smoothstep(35.8, 38.2, m) * 1.25;
      asteroidRadiusMul = 1.0 + e6Lift + zeroGScatter;

      planetVis = smoothstep(18.8, 22.0, m) * (1 - smoothstep(35.8, 37.8, m));

      const windA = smoothstep(8.8, 11.0, m) * (1 - smoothstep(36.2, 37.6, m));
      const windB = smoothstep(44.8, 46.5, m) * (1 - smoothstep(52.8, 55.5, m)) * 0.72;
      grainVis = Math.max(windA, windB);

      const nebulaCorePeak = smoothstep(19.0, 22.0, m) * (1 - smoothstep(36.0, 37.6, m));
      const eventPeak = smoothstep(44.6, 46.0, m) * (1 - smoothstep(52.5, 55.8, m));
      dualRimBoost = 0.36 + nebulaCorePeak * 0.65 + eventPeak * 0.48 - voidFactor * 0.25;

      sparkVis = (1 - smoothstep(15.5, 19.0, m)) * smoothstep(0.8, 2.0, m);
      echoVis = smoothstep(37.2, 38.4, m) * (1 - smoothstep(43.6, 44.8, m));

      const preReveal = smoothstep(42.8, 44.6, m) * 0.24;
      const fullReveal = smoothstep(44.85, 45.4, m);
      const finaleRecede = 1 - smoothstep(52.8, 56.0, m);
      horizonVis = Math.max(preReveal, fullReveal) * finaleRecede;
      horizonZ = -40 - smoothstep(52.5, 56.5, m) * 58;

      travelScale = (0.55 - voidFactor * 0.4) * (1 - smoothstep(53.0, 56.2, m) * 0.75);
    } else if (variant === 'nebula-canyon') {
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.24);
      baseFogDensity = 0.0115;
      asteroidVis = 1.0;
      planetVis = 1.0;
      grainVis = 0.65;
      dualRimBoost = 0.85;
      travelScale = 0.55;
    } else if (variant === 'solar-sail') {
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.22);
      baseFogDensity = 0.0122;
      sailVis = 1.0;
      grainVis = 1.0;
      asteroidVis = 0.58;
      asteroidRadiusMul = 1.15;
      sparkVis = 0.75;
      dualRimBoost = 0.68;
      travelScale = 0.52;
    } else {
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(_pal.fog).lerp(_pal.secondary, 0.22);
      baseFogDensity = 0.0112;
      horizonVis = 1.0;
      grainVis = 0.48;
      echoVis = 0.55;
      dualRimBoost = 0.78;
      travelScale = 0.28;
    }

    // 3-stop atmospheric nebula mist
    applyAtmosphereStops(fog, _fogTop, _pal.fog, _pal.dark, baseFogDensity);

    // Tight Dual Rim Light (Left Rose-Pink + Right Ice-Cyan on silhouette edges only!)
    lights.uLightADir.value.set(-0.90, 0.26, 0.34).normalize();
    lights.uLightBDir.value.set(0.90, 0.24, 0.36).normalize();
    const rimGain = 0.55 + dualRimBoost * 0.55;
    lights.uLightAColor.value.copy(_pal.secondary).multiplyScalar(0.72 * rimGain);
    lights.uLightBColor.value.copy(_pal.primary).multiplyScalar(0.72 * rimGain);
    lights.uHemiSky.value.copy(_fogTop);
    lights.uHemiGround.value.copy(_pal.dark);
    lights.uRimStrength.value = 0.68 * rimGain + beatPulse * 0.06;

    asteroidMat.uniforms.uBaseColor.value.copy(_pal.surface);
    planetMat.uniforms.uBaseColor.value.copy(_pal.surface);
    planetRingMat.uniforms.uBaseColor.value.copy(_pal.surface).lerp(_pal.primary, 0.12);
    sailMat.uniforms.uBaseColor.value.copy(_pal.dark);
    horizonRingMat.uniforms.uBaseColor.value.copy(_pal.surface);
    horizonRingMat.uniforms.uEmissive.value.copy(_pal.secondary).lerp(_pal.primary, 0.45);
    horizonRingMat.uniforms.uEmissiveIntensity.value = 0.05 * horizonVis;

    const travel = ctx.flowDist * 22.0 * travelScale;

    // ---- 1. Bottom-Corner Matte Solar Sails ----
    sailGroup.visible = sailVis > 0.01;
    if (sailGroup.visible) {
      sailMat.uniforms.uMistWash.value = 1 - sailVis;
      const sway = Math.sin(t * 0.55) * 0.055 + Math.sin(t * 0.23) * 0.025;
      const breathY = Math.sin(t * 0.42) * 0.18 + beatPulse * 0.04;
      leftSail.position.set(-10.8, -6.15 + breathY - (1 - sailVis) * 2.2, -8.8);
      leftSail.rotation.set(0.18 + sway * 0.5, 0.24, -0.06 + sway);
      rightSail.position.set(10.8, -6.15 + breathY - (1 - sailVis) * 2.2, -8.8);
      rightSail.rotation.set(0.18 + sway * 0.5, -0.24, 0.06 - sway);
    }

    // ---- 2. Wide Hollow-Core Asteroid Field ----
    asteroidGroup.visible = asteroidVis > 0.01;
    if (asteroidGroup.visible) {
      asteroidMat.uniforms.uMistWash.value = 1 - asteroidVis;
      for (let i = 0; i < TOTAL_ASTEROIDS; i++) {
        const ast = asteroids[i];
        const z = NEAR_Z - posMod(ast.zBase - travel * ast.speedMul, CORRIDOR_LEN);
        const r = ast.radius * asteroidRadiusMul;
        const a = ast.angle + t * 0.012;
        _dummy.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.78, z);
        _dummy.rotation.set(
          ast.rotOffset + t * ast.rotSpeedX,
          ast.rotOffset * 1.3 + t * ast.rotSpeedY,
          ast.rotOffset * 0.7,
        );
        _dummy.scale.setScalar(ast.scale);
        _dummy.updateMatrix();
        asteroidInsts[ast.variant].setMatrixAt(ast.idxInVariant, _dummy.matrix);
      }
      for (const inst of asteroidInsts) inst.instanceMatrix.needsUpdate = true;
    }

    // ---- 3. Upper-Right Peripheral Ringed Planet ----
    planetGroup.visible = planetVis > 0.01;
    if (planetGroup.visible) {
      planetMat.uniforms.uMistWash.value = 1 - planetVis;
      planetRingMat.uniforms.uMistWash.value = 1 - planetVis * 0.85;
      planetBody.rotation.y = t * 0.045;
      planetRing.rotation.y = t * 0.025;
      planetGroup.position.set(
        48 + (1 - planetVis) * 14,
        27 + (1 - planetVis) * 8,
        -108 - (1 - planetVis) * 26,
      );
    }

    // ---- 4. Oblique Peripheral Solar Wind Grains ----
    grainInst.visible = grainVis > 0.01;
    if (grainInst.visible) {
      grainMat.uniforms.uOpacity.value = 0.28 * grainVis;
      for (let i = 0; i < GRAIN_COUNT; i++) {
        const g = grains[i];
        const z = NEAR_Z - 4 - posMod(g.zBase - travel * 1.15, CORRIDOR_LEN);
        const a = g.angle + Math.sin(t * 0.18 + i) * 0.08;
        const x = Math.cos(a) * g.radius + Math.sin(t * 0.35 + i * 0.7) * g.driftX;
        const y = Math.sin(a) * g.radius * 0.76 + Math.cos(t * 0.28 + i) * g.driftY;
        _dummy.position.set(x, y, z);
        _dummy.rotation.set(0, 0, -0.45);
        _dummy.scale.set(0.24, g.len, 1);
        _dummy.updateMatrix();
        grainInst.setMatrixAt(i, _dummy.matrix);
        grainInst.setColorAt(i, g.warm ? _pal.highlight : _pal.primary);
      }
      grainInst.instanceMatrix.needsUpdate = true;
      if (grainInst.instanceColor) grainInst.instanceColor.needsUpdate = true;
    }

    // ---- 5. Peripheral Glass-Bell Star Sparks ----
    for (let i = 0; i < sparkMeshes.length; i++) {
      const sm = sparkMeshes[i];
      if (sparkVis <= 0.01) {
        sm.visible = false;
        continue;
      }
      const cycle = posMod(ctx.beat * 0.5 - i * 0.67, 3.0);
      const env = cycle < 1.0 ? Math.sin(cycle * Math.PI) : 0;
      sm.visible = env > 0.02;
      if (!sm.visible) continue;
      sm.rotation.set(t * 0.4 + i, t * 0.6, 0);
      sm.scale.setScalar(0.55 + env * 0.85);
      sparkMats[i].uniforms.uColor.value.copy(i % 2 === 0 ? _pal.primary : _pal.secondary);
      sparkMats[i].uniforms.uOpacity.value = env * 0.32 * sparkVis;
    }

    // ---- 6. Zero-G Void Silent Echo Polygon Rings ----
    for (let i = 0; i < echoMeshes.length; i++) {
      const em = echoMeshes[i];
      if (echoVis <= 0.01) {
        em.visible = false;
        continue;
      }
      const p = posMod(ctx.beat * 0.125 + i * 0.25, 1.0);
      em.visible = true;
      const sc = 1.2 + (1 - Math.pow(1 - p, 2.0)) * 5.8;
      em.scale.setScalar(sc);
      em.rotation.z = p * 0.22;
      echoMats[i].uniforms.uColor.value.copy(_pal.highlight);
      echoMats[i].uniforms.uOpacity.value = Math.sin(p * Math.PI) * 0.22 * echoVis;
    }

    // ---- 7. Colossal Outer Event Horizon Ring ----
    horizonGroup.visible = horizonVis > 0.01;
    if (horizonGroup.visible) {
      horizonGroup.position.z = horizonZ;
      horizonSpinner.rotation.z = t * 0.042;
      horizonRingMat.uniforms.uMistWash.value = 1 - horizonVis;
      horizonEdgeMat.uniforms.uColor.value
        .copy(_pal.secondary)
        .lerp(_pal.primary, 0.5 + 0.5 * Math.sin(t * 0.3));
      horizonEdgeMat.uniforms.uOpacity.value = 0.28 * horizonVis;
    }
  }

  function dispose(): void {
    root.removeFromParent();
    for (const g of asteroidGeos) g.dispose();
    planetParts.body.dispose();
    planetParts.ring.dispose();
    sailGeo.dispose();
    arcBlockGeo.dispose();
    outerThinRingGeo.dispose();
    diamondGeo.dispose();
    sparkGeo.dispose();
    echoRingGeo.dispose();

    asteroidMat.dispose();
    planetMat.dispose();
    planetRingMat.dispose();
    sailMat.dispose();
    horizonRingMat.dispose();
    horizonEdgeMat.dispose();
    grainMat.dispose();
    for (const sm of sparkMats) sm.dispose();
    for (const em of echoMats) em.dispose();
  }

  return { update, dispose };
}
