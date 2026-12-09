import * as THREE from 'three';
import {
  createChamferedHexColumnGeo,
  createCrystalSpikeGeo,
  createCrystalWingPillarGeo,
  createOctahedronFlat,
  createPressureBeamGeo,
  createTetrahedronFlat,
  createUnitBoxFlat,
  seededRand,
} from './geoLegacy';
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

export type CinderWorldVariant =
  | 'story'
  | 'ember-rift'
  | 'crucible-fracture'
  | 'prism-sanctuary';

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

// Obsidian basalt monolith silhouettes + luminous atmospheric cavern mist (zero terracotta clay look!)
const PAL_EMBER = setPaletteHex(createPalette(), {
  primary: '#c44d25',
  secondary: '#85221c',
  highlight: '#e38752',
  surface: '#0d0708',
  dark: '#050304',
  fog: '#290d0a',
});

const PAL_PRESSURE = setPaletteHex(createPalette(), {
  primary: '#823394',
  secondary: '#5c183c',
  highlight: '#b064c4',
  surface: '#0b0610',
  dark: '#050308',
  fog: '#240c33',
});

const PAL_FRACTURE = setPaletteHex(createPalette(), {
  primary: '#42a5cf',
  secondary: '#823699',
  highlight: '#94d6f0',
  surface: '#090b17',
  dark: '#04050c',
  fog: '#191738',
});

const PAL_CRYSTAL = setPaletteHex(createPalette(), {
  primary: '#56c4e8',
  secondary: '#8cd6f2',
  highlight: '#d9f5ff',
  surface: '#091a2c',
  dark: '#040b16',
  fog: '#113654',
});

const PAL_AFTERGLOW = setPaletteHex(createPalette(), {
  primary: '#5399c4',
  secondary: '#376894',
  highlight: '#a6d6ed',
  surface: '#081221',
  dark: '#030710',
  fog: '#10223d',
});

// Upper-center luminous mist targets per act
const TOP_EMBER = new THREE.Color('#4d1810');
const TOP_PRESSURE = new THREE.Color('#401554');
const TOP_FRACTURE = new THREE.Color('#272959');
const TOP_CRYSTAL = new THREE.Color('#1f597d');
const TOP_AFTERGLOW = new THREE.Color('#19385e');

interface BasaltSlot {
  side: -1 | 1;
  xBase: number;
  yBase: number;
  zBase: number;
  radius: number;
  height: number;
  rotY: number;
  shadeR: number;
  shadeG: number;
  shadeB: number;
  hasSpike: boolean;
  spikeYFrac: number;
  spikeTilt: number;
  spikeLen: number;
  hasFissure: boolean;
  shatterVelX: number;
  shatterVelY: number;
  shatterSpin: number;
}

interface WingSlot {
  side: -1 | 1;
  tier: number;
  xBase: number;
  yBase: number;
  zBase: number;
  radius: number;
  len: number;
  baseTiltZ: number;
  phase: number;
  shadeR: number;
  shadeG: number;
  shadeB: number;
}

interface SparkSlot {
  side: -1 | 1;
  xBase: number;
  yBase: number;
  zBase: number;
  burstOutX: number;
  burstUpY: number;
  size: number;
  phase: number;
}

const CORRIDOR_LEN = 210;
const NEAR_Z = 14;
const BASALT_COUNT = 52; // 52 stout obsidian columns — monumental canyon, lean GPU cost
const BEAM_PAIRS = 4;
const WING_COUNT = 44;
const SPARK_COUNT = 48;
const DUST_COUNT = 28;

const _dummy = new THREE.Object3D();
const _pal = createPalette();
const _fogTop = new THREE.Color();
const _liveHorizon = new THREE.Color();
const _tmpColor = new THREE.Color();

export function createCinderWorld(
  parent: THREE.Group,
  fog: StageFogUniforms,
  lights: StageLightUniforms,
  variant: CinderWorldVariant,
  useNoteLights = true,
): StageWorldInstance {
  const root = new THREE.Group();
  root.name = `cinder-obsidian-${variant}`;
  parent.add(root);

  const rand = seededRand(184100);

  // ---- Opaque Early-Z Obsidian & Crystal Materials ----
  const basaltMat = createObsidianMaterial(fog, lights, {
    color: '#0c0708',
    rimScale: 1.0,
    facetScale: 0.85,
    underGlowColor: '#8c280e',
    underGlowIntensity: 0.3,
    underGlowHeight: 0.36,
    useNoteLights,
  });

  const beamMat = createObsidianMaterial(fog, lights, {
    color: '#09060c',
    rimScale: 0.9,
    facetScale: 0.75,
    useNoteLights,
  });

  const spikeMat = createObsidianMaterial(fog, lights, {
    color: '#0d2236',
    rimScale: 1.85,
    facetScale: 1.15,
    emissive: '#26789c',
    emissiveIntensity: 0.14,
    useNoteLights,
  });

  const crystalWingMat = createObsidianMaterial(fog, lights, {
    color: '#0c2036',
    rimScale: 2.0,
    facetScale: 1.25,
    emissive: '#247399',
    emissiveIntensity: 0.08,
    useNoteLights,
  });

  const fissureMat = createAccentMatteMaterial(fog, {
    color: '#5ec0de',
    opacity: 0.0,
    intensity: 0.9,
  });

  const sparkMat = createAccentMatteMaterial(fog, {
    color: '#d96932',
    opacity: 0.34,
    intensity: 0.92,
  });

  const dustMat = createAccentMatteMaterial(fog, {
    color: '#96d4f0',
    opacity: 0.0,
    intensity: 0.88,
  });

  // ---- Geometries ----
  const hexColGeo = createChamferedHexColumnGeo();
  const beamGeo = createPressureBeamGeo();
  const spikeGeo = createCrystalSpikeGeo();
  const wingGeo = createCrystalWingPillarGeo();
  const unitBoxGeo = createUnitBoxFlat();
  const tetraGeo = createTetrahedronFlat(0.28);
  const dustGeo = createOctahedronFlat(0.22);

  // ---- 1. Obsidian Hexagonal Basalt Columns + Fracture Spikes + Fissure Slits ----
  const basaltGroup = new THREE.Group();
  root.add(basaltGroup);

  const basaltInst = new THREE.InstancedMesh(hexColGeo, basaltMat, BASALT_COUNT);
  basaltInst.frustumCulled = false;
  basaltGroup.add(basaltInst);

  const basaltSlots: BasaltSlot[] = [];
  let spikeCount = 0;
  let fissureCount = 0;

  for (let i = 0; i < BASALT_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const outer = i % 4 >= 2;
    const xBase = side * (outer ? 31.5 + rand() * 13.0 : 21.8 + rand() * 5.6);
    const zBase = (i / BASALT_COUNT) * CORRIDOR_LEN + rand() * 2.4;
    const radius = outer ? 3.5 + rand() * 2.2 : 2.7 + rand() * 1.6;
    const height = outer ? 44 + rand() * 22 : 36 + rand() * 18;
    const shade = 0.8 + rand() * 0.35;
    basaltInst.setColorAt(i, _tmpColor.setRGB(shade, shade * 0.96, shade * 0.98));

    const hasSpike = !outer;
    if (hasSpike) spikeCount++;
    const hasFissure = !outer;
    if (hasFissure) fissureCount++;

    basaltSlots.push({
      side,
      xBase,
      yBase: -22.0 - rand() * 4.0,
      zBase,
      radius,
      height,
      rotY: rand() * Math.PI,
      shadeR: shade,
      shadeG: shade * 0.96,
      shadeB: shade * 0.98,
      hasSpike,
      spikeYFrac: 0.42 + rand() * 0.34,
      spikeTilt: 0.48 + rand() * 0.45,
      spikeLen: 4.5 + rand() * 5.5,
      hasFissure,
      shatterVelX: 48 + rand() * 34,
      shatterVelY: (rand() - 0.35) * 26,
      shatterSpin: (rand() - 0.5) * 3.8,
    });
  }
  basaltSlots.sort((a, b) => a.zBase - b.zBase);
  if (basaltInst.instanceColor) basaltInst.instanceColor.needsUpdate = true;

  const spikeInst = new THREE.InstancedMesh(spikeGeo, spikeMat, Math.max(1, spikeCount));
  spikeInst.frustumCulled = false;
  basaltGroup.add(spikeInst);

  const fissureInst = new THREE.InstancedMesh(unitBoxGeo, fissureMat, Math.max(1, fissureCount));
  fissureInst.frustumCulled = false;
  basaltGroup.add(fissureInst);

  // ---- 2. High-Pressure Top/Bottom Stone Beams (Instanced) ----
  const beamGroup = new THREE.Group();
  root.add(beamGroup);

  const beamInst = new THREE.InstancedMesh(beamGeo, beamMat, BEAM_PAIRS * 2);
  beamInst.frustumCulled = false;
  beamGroup.add(beamInst);

  const beams: Array<{ signY: -1 | 1; zBase: number }> = [];
  for (let i = 0; i < BEAM_PAIRS; i++) {
    const zBase = -22 - i * 16;
    beams.push({ signY: 1, zBase });
    beams.push({ signY: -1, zBase });
  }

  // ---- 3. Symmetrical Outer Crystal Wings ----
  const wingGroup = new THREE.Group();
  root.add(wingGroup);

  const wingInst = new THREE.InstancedMesh(wingGeo, crystalWingMat, WING_COUNT);
  wingInst.frustumCulled = false;
  wingGroup.add(wingInst);

  const wingSlots: WingSlot[] = [];
  for (let i = 0; i < WING_COUNT; i++) {
    const pairIdx = Math.floor(i / 2);
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const tier = pairIdx % 3;
    const xBase = side * (20.8 + tier * 5.4 + (pairIdx % 2) * 2.6);
    const yBase = tier === 1 ? 8.6 : tier === 2 ? -8.6 : 0.0;
    const zBase = (pairIdx / (WING_COUNT / 2)) * CORRIDOR_LEN;
    const baseTiltZ = side * (tier === 1 ? -0.44 : tier === 2 ? 0.44 : -0.18);
    const shade = 0.86 + (tier === 1 ? 0.14 : 0.04);
    wingInst.setColorAt(i, _tmpColor.setRGB(shade * 0.92, shade * 1.0, shade * 1.08));

    wingSlots.push({
      side,
      tier,
      xBase,
      yBase,
      zBase,
      radius: 1.65 + (pairIdx % 3) * 0.35,
      len: 11.0 + (pairIdx % 4) * 2.8,
      baseTiltZ,
      phase: pairIdx * 0.52,
      shadeR: shade * 0.92,
      shadeG: shade * 1.0,
      shadeB: shade * 1.08,
    });
  }
  if (wingInst.instanceColor) wingInst.instanceColor.needsUpdate = true;

  // ---- 4. Outer Forging Sparks ----
  const sparkInst = new THREE.InstancedMesh(tetraGeo, sparkMat, SPARK_COUNT);
  sparkInst.frustumCulled = false;
  root.add(sparkInst);

  const sparkSlots: SparkSlot[] = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    sparkSlots.push({
      side,
      xBase: side * (16.5 + rand() * 8.5),
      yBase: (rand() - 0.5) * 16,
      zBase: -12 - rand() * 64,
      burstOutX: side * (3.5 + rand() * 6.5),
      burstUpY: (rand() - 0.25) * 7.0,
      size: 0.7 + rand() * 1.1,
      phase: rand(),
    });
  }

  // ---- 5. Act V Sparse Peripheral Memory Crystal Dust ----
  const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, DUST_COUNT);
  dustInst.frustumCulled = false;
  root.add(dustInst);

  const dustCoords: Array<{ x: number; y: number; z: number; phase: number; scale: number }> = [];
  for (let i = 0; i < DUST_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const z = -14 - rand() * 34;
    const d = 5 - z;
    dustCoords.push({
      x: side * (d * 0.56 + rand() * d * 0.32),
      y: (rand() - 0.5) * d * 0.84,
      z,
      phase: rand() * Math.PI * 2,
      scale: 0.65 + rand() * 0.9,
    });
  }

  function update(ctx: StageFrameContext): void {
    const m = ctx.measure;
    const b = ctx.beat;
    const t = ctx.curTime;
    const beatPulse = Math.exp(-ctx.beatPhase * 5.0);

    const pulse78 = Math.exp(-posMod(b, 3.5) * 2.4);
    const breath54 = Math.sin((b / 5.0) * Math.PI * 2) * 0.5 + 0.5;

    let basaltVis = 0;
    let basaltCompressX = 0;
    let basaltTremorX = 0;
    let basaltShatter = 0;
    let beamVis = 0;
    let beamInsetY = 0;
    let spikeGrowth = 0;
    let fissureVis = 0;
    let sparkVis = 0;
    let wingVis = 0;
    let wingSpread = 0;
    let wingClimax = 0;
    let wingDisperse = 0;
    let dustVis = 0;
    let underGlowStrength = 0.26;
    let standoffBias = 0;
    let baseFogDensity = 0.0138;

    if (variant === 'story') {
      if (m < 17) {
        const k = smoothstep(15.5, 17.2, m);
        lerpPalette(PAL_EMBER, PAL_PRESSURE, k, _pal);
        _fogTop.copy(TOP_EMBER).lerp(TOP_PRESSURE, k);
      } else if (m < 39) {
        copyPalette(PAL_PRESSURE, _pal);
        _fogTop.copy(TOP_PRESSURE);
        if (m > 37.5) {
          const f = smoothstep(37.5, 39.2, m);
          lerpPalette(_pal, PAL_FRACTURE, f, _pal);
          _fogTop.lerp(TOP_FRACTURE, f);
        }
      } else if (m < 55) {
        copyPalette(PAL_FRACTURE, _pal);
        _fogTop.copy(TOP_FRACTURE);
        if (m > 53.5) {
          const c = smoothstep(54.2, 55.2, m);
          lerpPalette(_pal, PAL_CRYSTAL, c, _pal);
          _fogTop.lerp(TOP_CRYSTAL, c);
        }
      } else if (m < 87) {
        copyPalette(PAL_CRYSTAL, _pal);
        _fogTop.copy(TOP_CRYSTAL);
        if (m > 85.0) {
          const a = smoothstep(85.0, 88.0, m);
          lerpPalette(_pal, PAL_AFTERGLOW, a, _pal);
          _fogTop.lerp(TOP_AFTERGLOW, a);
        }
      } else {
        copyPalette(PAL_AFTERGLOW, _pal);
        _fogTop.copy(TOP_AFTERGLOW);
      }

      // Sync mid-horizon mist with live #LC1 `bg` track while keeping deep obsidian silhouette contrast
      _liveHorizon.copy(_pal.fog);
      if (ctx.hasChartBg) {
        _tmpColor.copy(ctx.chartBgStart).lerp(ctx.chartBgEnd, 0.42);
        _liveHorizon.lerp(_tmpColor, 0.45);
        _fogTop.lerp(ctx.chartBgEnd, 0.25);
      }
      const act4Open = smoothstep(54.8, 56.5, m);
      baseFogDensity = 0.0142 - act4Open * 0.0026 + smoothstep(90, 99, m) * 0.003;

      if (m < 57.5) {
        basaltVis = 1.0;
        if (m >= 55.0) {
          basaltShatter = clamp01((m - 55.0) / 1.4);
          basaltVis = 1.0 - smoothstep(0.55, 1.0, basaltShatter);
        }
      }

      const act1W = 1 - smoothstep(16.2, 17.5, m);
      const tear166 = Math.exp(-Math.abs(b - 166) * 2.2);
      const tear182 = Math.exp(-Math.abs(b - 182) * 2.2);
      const tearShake = (tear166 + tear182) * Math.sin(t * 58) * 1.15;
      basaltTremorX = act1W * pulse78 * 0.72 + tearShake;

      const act2Press = smoothstep(16.8, 19.0, m) * (1 - smoothstep(38.5, 40.5, m));
      basaltCompressX = act2Press * (3.6 + breath54 * 0.95);
      beamVis = smoothstep(16.8, 18.6, m) * (1 - smoothstep(54.9, 55.9, m));
      beamInsetY = act2Press * (2.6 + breath54 * 0.85) + smoothstep(39.0, 42.0, m) * -1.4;

      const frac15050 = Math.exp(-Math.abs(b - 150.5) * 1.4);
      const frac214 = smoothstep(212, 215.5, b) * (1 - smoothstep(216.0, 216.5, b));
      fissureVis = Math.max(frac15050 * 0.85, frac214);

      const spikeBase = smoothstep(38.8, 53.5, m) * (1 - smoothstep(55.0, 56.0, m));
      spikeGrowth = Math.max(0, spikeBase * (1 - (tear166 + tear182) * 0.45));

      standoffBias = smoothstep(46.5, 48.0, m) * (1 - smoothstep(54.2, 55.2, m));
      sparkVis =
        (1 - smoothstep(54.6, 55.4, m)) * (0.35 + pulse78 * 0.65 + (tear166 + tear182) * 0.5);
      underGlowStrength = act1W * 0.34 + act2Press * 0.22 + (1 - act1W - act2Press) * 0.14;

      wingVis = smoothstep(54.95, 56.2, m) * (1 - smoothstep(93.5, 98.0, m));
      wingSpread = smoothstep(54.95, 57.5, m);
      wingClimax = smoothstep(70.5, 72.5, m) * (1 - smoothstep(86.5, 89.5, m));
      wingDisperse = smoothstep(86.5, 96.5, m);
      dustVis = smoothstep(91.0, 95.0, m) * (1 - smoothstep(99.2, 100.5, m));
    } else if (variant === 'ember-rift') {
      copyPalette(ctx.adaptivePalette, _pal);
      _liveHorizon.copy(_pal.fog);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.25);
      baseFogDensity = 0.0138;
      basaltVis = 1.0;
      basaltTremorX = pulse78 * 0.48;
      sparkVis = 0.72;
      underGlowStrength = 0.28;
    } else if (variant === 'crucible-fracture') {
      copyPalette(ctx.adaptivePalette, _pal);
      _liveHorizon.copy(_pal.fog);
      _fogTop.copy(_pal.fog).lerp(_pal.secondary, 0.24);
      baseFogDensity = 0.0142;
      basaltVis = 1.0;
      basaltCompressX = 2.8 + breath54 * 0.7;
      beamVis = 1.0;
      beamInsetY = 1.8 + breath54 * 0.6;
      spikeGrowth = 0.82;
      fissureVis = 0.35 + beatPulse * 0.25;
      sparkVis = 0.5;
      standoffBias = 0.65;
      underGlowStrength = 0.18;
    } else {
      copyPalette(ctx.adaptivePalette, _pal);
      _liveHorizon.copy(_pal.fog);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.26);
      baseFogDensity = 0.0118;
      wingVis = 1.0;
      wingSpread = 1.0;
      wingClimax = 0.65;
      dustVis = 0.68;
    }

    // 3-stop atmospheric cavern mist (pure physical distance fog — zero center smudge!)
    applyAtmosphereStops(fog, _fogTop, _liveHorizon, _pal.dark, baseFogDensity);

    // Restrained obsidian / crystal directional rim lighting
    const lightOrbit = wingClimax > 0.05 ? Math.sin(t * 1.45) * 0.42 * wingClimax : 0;
    lights.uLightADir.value.set(-0.78, 0.42 + lightOrbit * 0.35, 0.46).normalize();
    lights.uLightBDir.value.set(0.78, 0.42 - lightOrbit * 0.35, 0.46).normalize();

    if (standoffBias > 0.01) {
      lights.uLightAColor.value.copy(_pal.secondary).multiplyScalar(0.65);
      lights.uLightBColor.value.copy(_pal.primary).multiplyScalar(0.75);
    } else if (wingVis > 0.5) {
      lights.uLightAColor.value.copy(_pal.highlight).multiplyScalar(0.62 + wingClimax * 0.16);
      lights.uLightBColor.value.copy(_pal.primary).multiplyScalar(0.66 + wingClimax * 0.16);
    } else {
      lights.uLightAColor.value.copy(_pal.primary).multiplyScalar(0.55);
      lights.uLightBColor.value.copy(_pal.secondary).multiplyScalar(0.42);
    }
    lights.uHemiSky.value.copy(_fogTop);
    lights.uHemiGround.value.copy(_pal.dark);
    lights.uRimStrength.value = 0.55 + wingClimax * 0.28 + beatPulse * 0.07;

    basaltMat.uniforms.uBaseColor.value.copy(_pal.surface);
    basaltMat.uniforms.uUnderGlowColor.value.copy(_pal.primary);
    basaltMat.uniforms.uUnderGlowIntensity.value = underGlowStrength;
    beamMat.uniforms.uBaseColor.value.copy(_pal.dark);
    spikeMat.uniforms.uBaseColor.value.copy(_pal.surface).lerp(_pal.primary, 0.22);
    spikeMat.uniforms.uEmissive.value.copy(_pal.primary);
    spikeMat.uniforms.uEmissiveIntensity.value = 0.18 * spikeGrowth;
    crystalWingMat.uniforms.uBaseColor.value.copy(_pal.surface).lerp(_pal.primary, 0.16);
    crystalWingMat.uniforms.uEmissive.value.copy(_pal.primary);
    crystalWingMat.uniforms.uEmissiveIntensity.value = 0.08 + wingClimax * 0.1;
    fissureMat.uniforms.uColor.value.copy(_pal.highlight);
    fissureMat.uniforms.uOpacity.value = 0.42 * fissureVis;
    sparkMat.uniforms.uColor.value.copy(_pal.highlight).lerp(_pal.primary, 0.5);
    sparkMat.uniforms.uOpacity.value = 0.36 * sparkVis;
    dustMat.uniforms.uColor.value.copy(_pal.highlight);

    const outroSlow = variant === 'story' ? 1 - smoothstep(87.0, 96.5, m) * 0.72 : 1.0;
    const travel = ctx.flowDist * 26.0 * outroSlow;

    // ---- 1. Obsidian Hexagonal Basalt Columns, Spikes & Fissure Slits ----
    basaltGroup.visible = basaltVis > 0.01;
    if (basaltGroup.visible) {
      basaltMat.uniforms.uMistWash.value = 1 - basaltVis;
      spikeMat.uniforms.uMistWash.value = 1 - spikeGrowth * basaltVis;
      spikeInst.visible = spikeGrowth > 0.01;
      fissureInst.visible = fissureVis > 0.01;

      const shatterEase = 1 - Math.pow(1 - basaltShatter, 2.3);
      const uBasalt = posMod(travel, CORRIDOR_LEN);
      let basaltSplit = 0;
      while (basaltSplit < BASALT_COUNT && basaltSlots[basaltSplit].zBase < uBasalt) basaltSplit++;
      const basaltSplitChanged = basaltSplit !== lastBasaltSplit;
      lastBasaltSplit = basaltSplit;

      let sIdx = 0;
      let fIdx = 0;

      for (let k = 0; k < BASALT_COUNT; k++) {
        const bs = basaltSlots[(basaltSplit + k) % BASALT_COUNT];
        const z = NEAR_Z - posMod(bs.zBase - travel, CORRIDOR_LEN);
        const x =
          bs.xBase -
          bs.side * (basaltCompressX + basaltTremorX) +
          bs.side * shatterEase * bs.shatterVelX;
        const y = bs.yBase + shatterEase * bs.shatterVelY;

        _dummy.position.set(x, y, z);
        _dummy.rotation.set(
          shatterEase * bs.shatterSpin * 0.5,
          bs.rotY + shatterEase * bs.shatterSpin,
          -bs.side * shatterEase * 0.85,
        );
        _dummy.scale.set(bs.radius, bs.height, bs.radius);
        _dummy.updateMatrix();
        basaltInst.setMatrixAt(k, _dummy.matrix);
        if (basaltSplitChanged) {
          basaltInst.setColorAt(k, _tmpColor.setRGB(bs.shadeR, bs.shadeG, bs.shadeB));
        }

        if (bs.hasSpike) {
          if (spikeInst.visible) {
            const len = bs.spikeLen * spikeGrowth;
            _dummy.position.set(
              x - bs.side * (bs.radius * 0.75),
              y + bs.height * bs.spikeYFrac,
              z,
            );
            _dummy.rotation.set(0, bs.rotY, bs.side * bs.spikeTilt);
            _dummy.scale.set(bs.radius * 0.55 * spikeGrowth, len, bs.radius * 0.55 * spikeGrowth);
            _dummy.updateMatrix();
            spikeInst.setMatrixAt(sIdx, _dummy.matrix);
          }
          sIdx++;
        }

        if (bs.hasFissure) {
          if (fissureInst.visible) {
            _dummy.position.set(x - bs.side * (bs.radius * 0.92), y + bs.height * 0.54, z);
            _dummy.rotation.set(0, 0, bs.side * 0.05);
            _dummy.scale.set(0.16, bs.height * 0.42, 0.22);
            _dummy.updateMatrix();
            fissureInst.setMatrixAt(fIdx, _dummy.matrix);
          }
          fIdx++;
        }
      }

      basaltInst.instanceMatrix.needsUpdate = true;
      if (basaltSplitChanged && basaltInst.instanceColor) basaltInst.instanceColor.needsUpdate = true;
      if (spikeInst.visible) spikeInst.instanceMatrix.needsUpdate = true;
      if (fissureInst.visible) fissureInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 2. High-Pressure Top/Bottom Stone Beams ----
    beamGroup.visible = beamVis > 0.01;
    if (beamGroup.visible) {
      beamMat.uniforms.uMistWash.value = 1 - beamVis;
      const shatterEase = 1 - Math.pow(1 - basaltShatter, 2.2);
      for (let i = 0; i < beams.length; i++) {
        const bm = beams[i];
        const yRest = 15.2;
        const yPos = bm.signY * (yRest - beamInsetY + (1 - beamVis) * 8.0 + shatterEase * 32.0);
        _dummy.position.set(0, yPos, bm.zBase);
        _dummy.rotation.set(0, 0, bm.signY < 0 ? Math.PI : 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        beamInst.setMatrixAt(i, _dummy.matrix);
      }
      beamInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 3. Symmetrical Outer Crystal Wings ----
    wingGroup.visible = wingVis > 0.01;
    if (wingGroup.visible) {
      crystalWingMat.uniforms.uMistWash.value = 1 - wingVis;
      const wingBreath = Math.sin(b * 0.785) * wingClimax;
      const uWing = posMod(travel * 1.05, CORRIDOR_LEN);
      let wingSplit = 0;
      while (wingSplit < WING_COUNT && wingSlots[wingSplit].zBase < uWing) wingSplit++;
      const wingSplitChanged = wingSplit !== lastWingSplit;
      lastWingSplit = wingSplit;

      for (let k = 0; k < WING_COUNT; k++) {
        const ws = wingSlots[(wingSplit + k) % WING_COUNT];
        const z = NEAR_Z - posMod(ws.zBase - travel * 1.05, CORRIDOR_LEN);
        const spreadOffset = (1 - wingSpread) * 26.0 + wingDisperse * 32.0;
        const flutterX = ws.side * (Math.sin(t * 2.2 + ws.phase) * 0.85 * wingClimax);
        const x = ws.xBase + ws.side * spreadOffset + flutterX;
        const y = ws.yBase + Math.cos(t * 1.7 + ws.phase) * 0.7 * wingClimax;

        _dummy.position.set(x, y, z);
        _dummy.rotation.set(
          0.12 + wingClimax * 0.08 * Math.sin(ws.phase + t),
          ws.side * (0.28 + wingClimax * 0.14),
          ws.baseTiltZ - ws.side * wingBreath * 0.18,
        );
        const s = 0.65 + wingSpread * 0.35;
        _dummy.scale.set(ws.radius * s, ws.len * s, ws.radius * s);
        _dummy.updateMatrix();
        wingInst.setMatrixAt(k, _dummy.matrix);
        if (wingSplitChanged) {
          wingInst.setColorAt(k, _tmpColor.setRGB(ws.shadeR, ws.shadeG, ws.shadeB));
        }
      }
      wingInst.instanceMatrix.needsUpdate = true;
      if (wingSplitChanged && wingInst.instanceColor) wingInst.instanceColor.needsUpdate = true;
    }

    // ---- 4. Outer Forging Sparks ----
    sparkInst.visible = sparkVis > 0.01;
    if (sparkInst.visible) {
      for (let i = 0; i < SPARK_COUNT; i++) {
        const sp = sparkSlots[i];
        const cycle = posMod(t * 1.15 + sp.phase, 1.0);
        const x = sp.xBase + sp.burstOutX * cycle;
        const y = sp.yBase + sp.burstUpY * cycle;
        _dummy.position.set(x, y, sp.zBase);
        _dummy.rotation.set(t * 2.5 + i, t * 1.9, i);
        const sc = sp.size * Math.sin(cycle * Math.PI);
        _dummy.scale.setScalar(Math.max(0.001, sc));
        _dummy.updateMatrix();
        sparkInst.setMatrixAt(i, _dummy.matrix);
      }
      sparkInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 5. Act V Sparse Peripheral Memory Crystal Dust ----
    dustInst.visible = dustVis > 0.01;
    if (dustInst.visible) {
      const chimeTwinkle = 0.45 + 0.55 * pulse78;
      dustMat.uniforms.uOpacity.value = 0.26 * dustVis * chimeTwinkle;
      for (let i = 0; i < DUST_COUNT; i++) {
        const d = dustCoords[i];
        const yFloat = d.y + Math.sin(t * 0.55 + d.phase) * 1.1;
        _dummy.position.set(d.x, yFloat, d.z);
        _dummy.rotation.set(t * 0.4 + d.phase, t * 0.55, 0);
        const sc = d.scale * (0.65 + 0.35 * Math.sin(t * 1.8 + d.phase));
        _dummy.scale.setScalar(sc);
        _dummy.updateMatrix();
        dustInst.setMatrixAt(i, _dummy.matrix);
      }
      dustInst.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose(): void {
    root.removeFromParent();
    hexColGeo.dispose();
    beamGeo.dispose();
    spikeGeo.dispose();
    wingGeo.dispose();
    unitBoxGeo.dispose();
    tetraGeo.dispose();
    dustGeo.dispose();

    basaltMat.dispose();
    beamMat.dispose();
    spikeMat.dispose();
    crystalWingMat.dispose();
    fissureMat.dispose();
    sparkMat.dispose();
    dustMat.dispose();
  }

  let lastBasaltSplit = -1;
  let lastWingSplit = -1;

  return { update, dispose };
}
