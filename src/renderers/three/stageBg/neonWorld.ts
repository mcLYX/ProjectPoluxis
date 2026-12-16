import * as THREE from 'three';
import {
  createChamferedTowerGeo,
  createFirewallSegmentGeo,
  createGantryArchGeo,
  createHexMatrixRingGeo,
  createHighwayDeckGeo,
  createOrigamiCloudGeo,
  createPolygonRingGeo,
  createUnitBoxFlat,
  seededRand,
} from './geoLegacy';
import {
  createAccentMatteMaterial,
  createObsidianMaterial,
  createRainMaterial,
} from './materials';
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

export type NeonWorldVariant = 'story' | 'neon-avenue' | 'cyber-mainframe' | 'overdrive-horizon';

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

/**
 * Shared layout for both rain depth layers. Drops keep a fixed world X and a
 * normalised Y, so as Z advances toward the camera they widen and elongate in
 * screen space exactly like real rain instead of merely sliding down.
 */
function layoutRainLayer(
  inst: THREE.InstancedMesh,
  drops: RainDrop[],
  width: number,
  rainDir: number,
  rainTravel: number,
  dt: number,
  t: number,
): void {
  for (let i = 0; i < drops.length; i++) {
    const rd = drops[i];
    const z = RAIN_NEAR_Z - posMod(
      RAIN_NEAR_Z - rd.zBase - rainTravel * rd.zSpeed,
      RAIN_Z_LEN,
    );
    // Integrate Y instead of recomputing it from current direction × total
    // time. The latter causes a visible jump when rain reverses direction.
    rd.y = RAIN_GROUND_Y + posMod(
      rd.y - RAIN_GROUND_Y + dt * rd.fallSpeed * rainDir,
      RAIN_HEIGHT,
    );
    const wind = Math.sin(t * 0.35 + rd.zBase * 0.03) * 0.6;
    const yaw = Math.atan2(rd.x + wind, 5 - z);
    const speed = Math.abs(rd.fallSpeed * rainDir);
    const trailLength = Math.min(4.5, speed * 0.14);
    // At zero velocity both dimensions collapse toward a point; normal drops
    // keep their authored width. Keep a tiny minimum so the head still reads
    // as a visible droplet instead of falling below a pixel.
    // Minimum is expressed in screen size, not world units: ~3px wide and
    // ~4px long at any depth. A fixed world length would be a streak up close
    // and a subpixel dot far away.
    const depth = Math.max(1, 5 - z);
    const widthScale = Math.max(width * rd.widthMul * Math.min(1, speed / 14), depth * 0.0025);
    const lengthScale = Math.max(trailLength, depth * 0.004);
    _dummy.position.set(rd.x + wind, rd.y, z);
    // Yaw each streak toward the fixed camera so side drops stay volumetric
    // instead of collapsing into a flat screen-aligned curtain.
    _dummy.rotation.set(0, yaw, rd.tilt + (rainDir > 0 ? Math.PI : 0));
    _dummy.scale.set(widthScale, lengthScale, 1);
    _dummy.updateMatrix();
    inst.setMatrixAt(i, _dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
}

// Obsidian Silhouette + Atmospheric Teal-Indigo Mist palettes (directly matching reference aesthetic)
const PAL_INTRO = setPaletteHex(createPalette(), {
  primary: '#2c7e99',
  secondary: '#244263',
  highlight: '#66b5cf',
  surface: '#060c14',
  dark: '#03060a',
  fog: '#0a1e2c',
});

const PAL_GRID = setPaletteHex(createPalette(), {
  primary: '#3fa9c4',
  secondary: '#7a334e',
  highlight: '#9fdbe8',
  surface: '#070f18',
  dark: '#03070d',
  fog: '#102e40',
});

const PAL_MAINFRAME_COOL = setPaletteHex(createPalette(), {
  primary: '#3ba6c7',
  secondary: '#385d8a',
  highlight: '#86d1e6',
  surface: '#060f1a',
  dark: '#03070d',
  fog: '#0f2d42',
});

const PAL_MAINFRAME_WARM = setPaletteHex(createPalette(), {
  primary: '#a6563b',
  secondary: '#7d305c',
  highlight: '#d48668',
  surface: '#0c0814',
  dark: '#05040a',
  fog: '#211530',
});

const PAL_RAIN = setPaletteHex(createPalette(), {
  primary: '#4e8ca8',
  secondary: '#7d2f45',
  highlight: '#8cc2db',
  surface: '#060b14',
  dark: '#03050a',
  fog: '#0e2033',
});

const PAL_OVERDRIVE = setPaletteHex(createPalette(), {
  primary: '#c45b3d',
  secondary: '#913462',
  highlight: '#e08f6c',
  surface: '#0b0814',
  dark: '#05040a',
  fog: '#281533',
});

const PAL_OUTRO = setPaletteHex(createPalette(), {
  primary: '#3f7ea3',
  secondary: '#454070',
  highlight: '#7fb3cf',
  surface: '#050912',
  dark: '#020409',
  fog: '#0c1c2e',
});

// Upper-center luminous mist plume targets per story chapter
const TOP_INTRO = new THREE.Color('#133347');
const TOP_GRID = new THREE.Color('#1f5269');
const TOP_MAINFRAME_COOL = new THREE.Color('#1d4f6b');
const TOP_MAINFRAME_WARM = new THREE.Color('#3b224f');
const TOP_RAIN = new THREE.Color('#1a3852');
const TOP_OVERDRIVE = new THREE.Color('#472145');
const TOP_OUTRO = new THREE.Color('#132c45');

interface TowerSlot {
  variant: 0 | 1 | 2;
  idxInVariant: number;
  side: -1 | 1;
  x: number;
  zBase: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  shadeR: number;
  shadeG: number;
  shadeB: number;
  hasSign: boolean;
  signHFrac: number;
  signW: number;
  signH: number;
  signWarm: boolean;
  hasRoofLight: boolean;
  roofWarm: boolean;
}

interface TrafficDash {
  side: -1 | 1;
  laneX: number;
  zBase: number;
  speedMul: number;
  len: number;
  warm: boolean;
}

interface RainDrop {
  /** World-space X; perspective handles the widening as it approaches. */
  x: number;
  /** Current world Y, integrated per frame so direction changes stay smooth. */
  y: number;
  zBase: number;
  fallSpeed: number;
  widthMul: number;
  /** Per-drop forward drift against the shared camera travel. */
  zSpeed: number;
  tilt: number;
}

interface CloudSlot {
  x: number;
  y: number;
  zBase: number;
  scale: number;
  driftSpeed: number;
}

const CORRIDOR_LEN = 210;
const NEAR_Z = 14;
const TOWERS_PER_VARIANT = 20; // 60 towers total — sleek skyline, low GPU cost
const TOTAL_TOWERS = TOWERS_PER_VARIANT * 3;
const MATRIX_RING_COUNT = 10;
const TRAFFIC_COUNT = 34;
const RAIN_COUNT = 700;
const RAIN_Z_LEN = 96;
const RAIN_NEAR_Z = -16;
const RAIN_GROUND_Y = -12.5;
const RAIN_TOP_Y = 32;
const RAIN_HEIGHT = RAIN_TOP_Y - RAIN_GROUND_Y;
const CLOUD_COUNT = 8;

const RAIN_COLOR = new THREE.Color('#9bd8ee');

const _dummy = new THREE.Object3D();
const _pal = createPalette();
const _fogTop = new THREE.Color();
const _tmpColor = new THREE.Color();

export function createNeonWorld(
  parent: THREE.Group,
  fog: StageFogUniforms,
  lights: StageLightUniforms,
  variant: NeonWorldVariant,
  useNoteLights = true,
): StageWorldInstance {
  const root = new THREE.Group();
  root.name = `neon-obsidian-${variant}`;
  parent.add(root);

  const rand = seededRand(118064);

  // ---- Opaque Early-Z Obsidian Materials (zero pastel clay, zero discard) ----
  const towerMat = createObsidianMaterial(fog, lights, {
    color: '#070f18',
    rimScale: 1.05,
    facetScale: 0.9,
    underGlowColor: '#122c3d',
    underGlowIntensity: 0.14,
    underGlowHeight: 0.22,
    useNoteLights,
  });

  const highwayMat = createObsidianMaterial(fog, lights, {
    color: '#050a11',
    rimScale: 0.45,
    facetScale: 0.65,
    useNoteLights,
  });

  const gantryMat = createObsidianMaterial(fog, lights, {
    color: '#060c14',
    rimScale: 1.1,
    facetScale: 0.85,
    useNoteLights,
  });

  const matrixMat = createObsidianMaterial(fog, lights, {
    color: '#060d17',
    rimScale: 1.35,
    facetScale: 1.0,
    emissive: '#174f66',
    emissiveIntensity: 0.04,
    useNoteLights,
  });

  const firewallMat = createObsidianMaterial(fog, lights, {
    color: '#0a060f',
    rimScale: 1.25,
    facetScale: 0.9,
    emissive: '#6e2038',
    emissiveIntensity: 0.07,
    useNoteLights,
  });

  const cloudMat = createObsidianMaterial(fog, lights, {
    color: '#110d20',
    rimScale: 0.65,
    facetScale: 0.5,
    useNoteLights,
  });

  // ---- Restrained Minimal Accents ----
  const signMat = createAccentMatteMaterial(fog, {
    color: '#ffffff',
    opacity: 0.24,
    intensity: 0.82,
  });

  const roofDotMat = createAccentMatteMaterial(fog, {
    color: '#ffffff',
    opacity: 0.36,
    intensity: 0.92,
  });

  // Sleek metallic highway shoulder glints (matching reference bottom road highlights)
  const trafficMat = createAccentMatteMaterial(fog, {
    color: '#ffffff',
    opacity: 0.36,
    intensity: 0.95,
  });

  const holoPanelMat = createAccentMatteMaterial(fog, {
    color: '#3c9eb8',
    opacity: 0.0,
    intensity: 0.78,
  });

  // One soft-streak material for the whole volume; per-drop brightness is
  // stored in instanceColor so there is only one draw call.
  const rainMat = createRainMaterial(fog, {
    color: RAIN_COLOR,
    opacity: 0.8,
    intensity: 0.9,
  });
  const rippleMats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    rippleMats.push(
      createAccentMatteMaterial(fog, {
        color: '#6bb8d4',
        opacity: 0.0,
        intensity: 0.85,
      }),
    );
  }

  // ---- Geometries ----
  const towerGeos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] = [
    createChamferedTowerGeo(0),
    createChamferedTowerGeo(1),
    createChamferedTowerGeo(2),
  ];
  const unitBoxGeo = createUnitBoxFlat();
  const highwayGeo = createHighwayDeckGeo(CORRIDOR_LEN + 20);
  const gantryGeo = createGantryArchGeo();
  const matrixRingGeo = createHexMatrixRingGeo(30, 1.7, 2.8);
  const firewallSegGeo = createFirewallSegmentGeo();
  const rainGeo = new THREE.PlaneGeometry(1, 1);
  // Move the pivot to the head; the plane now extends in +local Y as a trail.
  rainGeo.translate(0, 0.5, 0);
  const cloudGeo = createOrigamiCloudGeo();
  const rippleGeo = createPolygonRingGeo(6, 0.96, 1.0);

  // ---- 1. Elevated Highway Group ----
  const highwayGroup = new THREE.Group();
  root.add(highwayGroup);

  const highwayDeck = new THREE.Mesh(highwayGeo, highwayMat);
  highwayDeck.position.set(0, -12.0, -CORRIDOR_LEN * 0.5 + 16);
  highwayGroup.add(highwayDeck);

  const trafficInst = new THREE.InstancedMesh(unitBoxGeo, trafficMat, TRAFFIC_COUNT);
  trafficInst.frustumCulled = false;
  highwayGroup.add(trafficInst);

  const trafficDashes: TrafficDash[] = [];
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const laneOffset = i % 4 < 2 ? 10.6 : 12.6;
    const warm = side === 1 && i % 6 === 1;
    trafficDashes.push({
      side,
      laneX: side * laneOffset,
      zBase: (i / TRAFFIC_COUNT) * CORRIDOR_LEN,
      speedMul: warm ? 0.72 : 1.32,
      len: 4.8 + rand() * 5.8,
      warm,
    });
    trafficInst.setColorAt(i, _tmpColor.set(warm ? '#a34864' : '#a8dced'));
  }
  if (trafficInst.instanceColor) trafficInst.instanceColor.needsUpdate = true;

  const gantryMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(gantryGeo, gantryMat);
    m.visible = false;
    highwayGroup.add(m);
    gantryMeshes.push(m);
  }

  // ---- 2. Intro Peripheral Holo Panels ----
  const holoGroup = new THREE.Group();
  root.add(holoGroup);
  const holoPanels: Array<{ mesh: THREE.Mesh; side: -1 | 1; baseX: number; baseY: number }> = [];
  const holoSpecs: Array<{ side: -1 | 1; x: number; y: number; z: number; sx: number; sy: number }> = [
    { side: -1, x: -20.5, y: 2.4, z: -22, sx: 4.6, sy: 9.2 },
    { side: 1, x: 20.5, y: -1.8, z: -24, sx: 4.4, sy: 8.6 },
    { side: -1, x: -24.0, y: -3.2, z: -30, sx: 5.2, sy: 7.2 },
    { side: 1, x: 24.0, y: 3.5, z: -28, sx: 5.0, sy: 8.0 },
  ];
  for (const sp of holoSpecs) {
    const m = new THREE.Mesh(unitBoxGeo, holoPanelMat);
    m.scale.set(sp.sx, sp.sy, 0.12);
    m.position.set(sp.x, sp.y, sp.z);
    m.rotation.y = sp.side * -0.28;
    holoGroup.add(m);
    holoPanels.push({ mesh: m, side: sp.side, baseX: sp.x, baseY: sp.y });
  }

  // ---- 3. Obsidian City Silhouettes (60 towers across 3 chamfered variants) ----
  const cityGroup = new THREE.Group();
  root.add(cityGroup);

  const towerInsts: [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh] = [
    new THREE.InstancedMesh(towerGeos[0], towerMat, TOWERS_PER_VARIANT),
    new THREE.InstancedMesh(towerGeos[1], towerMat, TOWERS_PER_VARIANT),
    new THREE.InstancedMesh(towerGeos[2], towerMat, TOWERS_PER_VARIANT),
  ];
  for (const inst of towerInsts) {
    inst.frustumCulled = false;
    cityGroup.add(inst);
  }

  const towers: TowerSlot[] = [];
  const variantCounters = [0, 0, 0];
  let signCount = 0;
  let roofCount = 0;

  for (let i = 0; i < TOTAL_TOWERS; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const isOuterRow = i % 4 >= 2;
    const x = side * (isOuterRow ? 33.0 + rand() * 14 : 21.5 + rand() * 6.5);
    const zBase = (i / TOTAL_TOWERS) * CORRIDOR_LEN + rand() * 2.5;
    const w = isOuterRow ? 7.0 + rand() * 4.8 : 5.4 + rand() * 3.4;
    const d = 5.6 + rand() * 3.8;
    const h = isOuterRow ? 30 + rand() * 28 : 22 + rand() * 20;
    const vIdx = (i % 3) as 0 | 1 | 2;
    const idxInVariant = variantCounters[vIdx]++;
    const shade = 0.8 + rand() * 0.35;
    towerInsts[vIdx].setColorAt(idxInVariant, _tmpColor.setRGB(shade, shade * 1.02, shade * 1.06));

    const hasSign = !isOuterRow && i % 6 === 0;
    if (hasSign) signCount++;
    const hasRoofLight = i % 2 === 0;
    if (hasRoofLight) roofCount++;

    towers.push({
      variant: vIdx,
      idxInVariant,
      side,
      x,
      zBase,
      w,
      d,
      h,
      rotY: Math.floor(rand() * 4) * (Math.PI * 0.5),
      shadeR: shade,
      shadeG: shade * 1.02,
      shadeB: shade * 1.06,
      hasSign,
      signHFrac: 0.42 + rand() * 0.3,
      signW: 0.2,
      signH: 2.6 + rand() * 3.4,
      signWarm: rand() > 0.5,
      hasRoofLight,
      roofWarm: rand() > 0.32,
    });
  }
  towers.sort((a, b) => a.zBase - b.zBase);
  for (const inst of towerInsts) {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  const signInst = new THREE.InstancedMesh(unitBoxGeo, signMat, Math.max(1, signCount));
  signInst.frustumCulled = false;
  cityGroup.add(signInst);

  const roofInst = new THREE.InstancedMesh(unitBoxGeo, roofDotMat, Math.max(1, roofCount));
  roofInst.frustumCulled = false;
  cityGroup.add(roofInst);

  // ---- 4. Algorithm Matrix Rings (Instanced) ----
  const matrixGroup = new THREE.Group();
  root.add(matrixGroup);
  const matrixInst = new THREE.InstancedMesh(matrixRingGeo, matrixMat, MATRIX_RING_COUNT);
  matrixInst.frustumCulled = false;
  matrixGroup.add(matrixInst);

  // ---- 5. Firewall Lockdown Frame (Instanced) ----
  const firewallGroup = new THREE.Group();
  firewallGroup.position.set(0, 0, -24);
  root.add(firewallGroup);
  const firewallInst = new THREE.InstancedMesh(firewallSegGeo, firewallMat, 8);
  firewallInst.frustumCulled = false;
  firewallGroup.add(firewallInst);
  const firewallSegs: Array<{ angle: number; spinX: number; spinY: number }> = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    firewallSegs.push({
      angle,
      spinX: (rand() - 0.5) * 4.5,
      spinY: (rand() - 0.5) * 4.5,
    });
  }

  // ---- 6. Holo Rain: one continuous volume, one instanced draw ----
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.frustumCulled = false;
  rainInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(rainInst);

  const rainDrops: RainDrop[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    const zBase = -22 - rand() * 90;
    const d0 = 5 - zBase;
    // Random inside the camera frustum at spawn depth. Z stays continuous, so
    // there are no visible near/mid/far boundaries.
    const xNorm = (rand() * 2 - 1) * 0.95;
    const fallSpeed = 14 + rand() * 8;
    rainDrops.push({
      x: xNorm * d0 * 0.95,
      y: RAIN_GROUND_Y + rand() * RAIN_HEIGHT,
      zBase,
      fallSpeed,
      widthMul: 0.65 + rand() * 0.7,
      zSpeed: 0.3 + rand() * 0.45,
      tilt: xNorm * 0.045 + (rand() - 0.5) * 0.025,
    });
    rainInst.setColorAt(i, _tmpColor.setScalar(0.7 + rand() * 0.4));
  }
  if (rainInst.instanceColor) rainInst.instanceColor.needsUpdate = true;

  // ---- 7. Minimal Origami Clouds (m41 Overdrive upper sky) ----
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_COUNT);
  cloudInst.frustumCulled = false;
  root.add(cloudInst);

  const clouds: CloudSlot[] = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    clouds.push({
      x: side * (18 + rand() * 28),
      y: 16 + rand() * 14,
      zBase: (i / CLOUD_COUNT) * CORRIDOR_LEN,
      scale: 2.2 + rand() * 2.1,
      driftSpeed: 0.35 + rand() * 0.25,
    });
  }

  // ---- 8. Outro Peripheral Chime Ripples (m61-64) ----
  const rippleMeshes: THREE.Mesh[] = [];
  const rippleCoords: Array<[number, number, number]> = [
    [-16.5, 6.2, -24],
    [17.2, -5.4, -25],
    [-14.8, -6.8, -23],
  ];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(rippleGeo, rippleMats[i]);
    m.position.set(rippleCoords[i][0], rippleCoords[i][1], rippleCoords[i][2]);
    m.visible = false;
    root.add(m);
    rippleMeshes.push(m);
  }

  function update(ctx: StageFrameContext): void {
    const m = ctx.measure;
    const t = ctx.curTime;
    const beatPulse = Math.exp(-ctx.beatPhase * 5.5);

    let cityVis = 0;
    let cityY = -12.0;
    let towerHScale = 1.0;
    let citySpreadX = 0;
    let highwayVis = 0;
    let trafficVis = 0;
    let gantryVis = 0;
    let matrixVis = 0;
    let matrixExpand = 1.0;
    let matrixWarmth = 0;
    let rainVis = 0;
    let rainDir = -1;
    let holoVis = 0;
    let firewallPhase = -1;
    let roofLightsVis = 0;
    let cloudVis = 0;
    let rippleEnable = false;
    let travelScale = 1.0;
    let baseFogDensity = 0.0138;

    if (variant === 'story') {
      if (m < 9) {
        const k = smoothstep(5.5, 9.0, m);
        lerpPalette(PAL_INTRO, PAL_GRID, k, _pal);
        _fogTop.copy(TOP_INTRO).lerp(TOP_GRID, k);
      } else if (m < 17) {
        const k = smoothstep(14.5, 17.0, m);
        lerpPalette(PAL_GRID, PAL_MAINFRAME_COOL, k, _pal);
        _fogTop.copy(TOP_GRID).lerp(TOP_MAINFRAME_COOL, k);
      } else if (m < 25) {
        copyPalette(PAL_MAINFRAME_COOL, _pal);
        _fogTop.copy(TOP_MAINFRAME_COOL);
      } else if (m < 33) {
        const k = smoothstep(24.5, 27.5, m);
        lerpPalette(PAL_MAINFRAME_COOL, PAL_MAINFRAME_WARM, k, _pal);
        _fogTop.copy(TOP_MAINFRAME_COOL).lerp(TOP_MAINFRAME_WARM, k);
        if (m > 31) {
          const r = smoothstep(31.0, 33.2, m);
          lerpPalette(_pal, PAL_RAIN, r, _pal);
          _fogTop.lerp(TOP_RAIN, r);
        }
      } else if (m < 41) {
        copyPalette(PAL_RAIN, _pal);
        _fogTop.copy(TOP_RAIN);
      } else if (m < 57) {
        const k = smoothstep(40.8, 41.6, m);
        lerpPalette(PAL_RAIN, PAL_OVERDRIVE, k, _pal);
        _fogTop.copy(TOP_RAIN).lerp(TOP_OVERDRIVE, k);
        if (m > 55) {
          const o = smoothstep(55.0, 57.5, m);
          lerpPalette(_pal, PAL_OUTRO, o, _pal);
          _fogTop.lerp(TOP_OUTRO, o);
        }
      } else {
        copyPalette(PAL_OUTRO, _pal);
        _fogTop.copy(TOP_OUTRO);
      }

      const introDense = 1 - smoothstep(4.5, 9.5, m);
      const outroDense = smoothstep(56.5, 62.5, m);
      baseFogDensity = 0.0138 + introDense * 0.014 + outroDense * 0.010;

      holoVis = 1 - smoothstep(4.2, 6.2, m);
      highwayVis = smoothstep(4.6, 6.5, m) * (1 - smoothstep(16.2, 18.0, m));
      trafficVis = smoothstep(6.8, 9.2, m) * (1 - smoothstep(16.0, 17.6, m));
      gantryVis = smoothstep(14.6, 15.1, m) * (1 - smoothstep(16.9, 17.3, m));

      const gridCity = smoothstep(7.5, 10.2, m) * (1 - smoothstep(16.4, 18.8, m));
      const rainCity = smoothstep(32.5, 34.5, m) * (1 - smoothstep(40.8, 41.2, m));
      const overdriveCity = smoothstep(40.8, 41.4, m) * (1 - smoothstep(58.5, 61.5, m));
      cityVis = Math.max(gridCity, rainCity * 0.55, overdriveCity);

      const sinkOverdrive = smoothstep(40.95, 42.3, m);
      const sinkOutro = smoothstep(56.8, 61.5, m);
      cityY = -12.0 - sinkOverdrive * 18.0 - sinkOutro * 16.0;
      towerHScale = 1.0 - sinkOverdrive * 0.64;
      citySpreadX = rainCity * 7.5 - sinkOverdrive * 9.0;
      roofLightsVis = smoothstep(41.2, 42.6, m) * (1 - smoothstep(57.5, 60.5, m));

      matrixVis = smoothstep(16.5, 18.5, m) * (1 - smoothstep(32.2, 34.2, m));
      matrixExpand = 1.0 + smoothstep(24.6, 26.8, m) * 0.18;
      matrixWarmth = smoothstep(24.8, 26.5, m);

      rainVis = smoothstep(32.6, 33.8, m) * (1 - smoothstep(40.85, 41.2, m));
      // Give the authored inversion a longer, eased runway instead of a
      // sudden flip around m37.
      const rainLift = smoothstep(36.8, 40.0, m);
      rainDir = -1.0 + rainLift * 1.28;

      if (m >= 36.8 && m < 43.2) {
        firewallPhase = m < 41.0 ? clamp01((m - 36.8) / 4.2) : 1.0 + (m - 41.0) * 0.85;
      }

      cloudVis = smoothstep(41.5, 43.5, m) * (1 - smoothstep(56.5, 59.5, m));
      rippleEnable = m >= 60.5;

      const rainSlow = 1 - smoothstep(32.5, 34.0, m) * 0.62 + smoothstep(40.8, 41.5, m) * 0.62;
      const outroBrake = 1 - smoothstep(56.5, 61.5, m);
      travelScale = Math.max(0.0, rainSlow * outroBrake);
    } else if (variant === 'neon-avenue') {
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.24);
      baseFogDensity = 0.0135;
      cityVis = 1;
      highwayVis = 1;
      trafficVis = 1;
      gantryVis = 1;
    } else if (variant === 'cyber-mainframe') {
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(_pal.fog).lerp(_pal.primary, 0.22);
      baseFogDensity = 0.0128;
      matrixVis = 1;
      matrixExpand = 1.06 + Math.sin(t * 0.35) * 0.05;
      matrixWarmth = 0.35 + 0.25 * Math.sin(t * 0.22);
    } else {
      // Overdrive Horizon: the story's m41 sea-of-roofs moment as a loop.
      copyPalette(ctx.adaptivePalette, _pal);
      _fogTop.copy(TOP_OVERDRIVE).lerp(_pal.primary, 0.16);
      baseFogDensity = 0.0118;
      cityVis = 0.68;
      citySpreadX = -8.5;
      cityY = -31;
      towerHScale = 0.34;
      roofLightsVis = 0.8;
      cloudVis = 0.78;
      travelScale = 1.0;
    }

    // 3-stop atmospheric mist (pure physical distance fog — zero artificial center patch!)
    applyAtmosphereStops(fog, _fogTop, _pal.fog, _pal.dark, baseFogDensity);

    // Restrained obsidian architectural lighting (NO frontal pastel clay wash!)
    lights.uLightADir.value.set(-0.62, 0.55, 0.56).normalize();
    lights.uLightBDir.value.set(0.68, 0.42, 0.60).normalize();
    lights.uLightAColor.value.copy(_pal.primary).multiplyScalar(0.55);
    lights.uLightBColor.value.copy(_pal.secondary).multiplyScalar(0.35);
    lights.uHemiSky.value.copy(_fogTop);
    lights.uHemiGround.value.copy(_pal.dark);
    lights.uRimStrength.value = 0.52 + beatPulse * 0.08;

    towerMat.uniforms.uBaseColor.value.copy(_pal.surface);
    towerMat.uniforms.uUnderGlowColor.value.copy(_pal.fog);
    towerMat.uniforms.uUnderGlowIntensity.value =
      0.14 + (variant === 'story' && m >= 41 ? 0.22 : 0.06);
    highwayMat.uniforms.uBaseColor.value.copy(_pal.dark);
    gantryMat.uniforms.uBaseColor.value.copy(_pal.surface);
    matrixMat.uniforms.uBaseColor.value.copy(_pal.surface);
    matrixMat.uniforms.uEmissive.value
      .copy(_pal.primary)
      .lerp(_pal.secondary, matrixWarmth);
    matrixMat.uniforms.uEmissiveIntensity.value = 0.03 + matrixWarmth * 0.06;
    // Clouds follow the active theme palette: story Overdrive still gets its
    // authored ember/rose, while loop themes inherit their own background hue.
    cloudMat.uniforms.uBaseColor.value.copy(_pal.surface).lerp(_pal.secondary, 0.52);
    cloudMat.uniforms.uEmissive.value.copy(_pal.highlight).lerp(_pal.primary, 0.3);
    cloudMat.uniforms.uEmissiveIntensity.value = cloudVis * 0.14;
    cloudMat.uniforms.uMistWash.value = 1 - cloudVis * 0.8;
    rainMat.uniforms.uColor.value.copy(RAIN_COLOR).lerp(_pal.highlight, 0.1);
    rainMat.uniforms.uOpacity.value = 0.8 * rainVis;

    const travel = ctx.flowDist * 28.0 * travelScale;

    // ---- 1. Elevated Highway, Metallic Shoulder Glints & Gantries ----
    highwayGroup.visible = highwayVis > 0.01 || gantryVis > 0.01;
    if (highwayGroup.visible) {
      highwayDeck.visible = highwayVis > 0.01;
      highwayMat.uniforms.uMistWash.value = 1 - highwayVis;
      highwayDeck.position.y = -12.0 - (1 - highwayVis) * 8.0;

      trafficInst.visible = trafficVis > 0.01;
      trafficMat.uniforms.uOpacity.value = 0.38 * trafficVis;
      if (trafficInst.visible) {
        const trafficColDirty =
          lastTrafficSecR !== _pal.secondary.r ||
          lastTrafficSecG !== _pal.secondary.g ||
          lastTrafficSecB !== _pal.secondary.b ||
          lastTrafficHiR !== _pal.highlight.r ||
          lastTrafficHiG !== _pal.highlight.g ||
          lastTrafficHiB !== _pal.highlight.b;
        for (let i = 0; i < TRAFFIC_COUNT; i++) {
          const td = trafficDashes[i];
          const z = NEAR_Z - posMod(td.zBase - travel * td.speedMul, CORRIDOR_LEN);
          _dummy.position.set(td.laneX, -11.32, z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(0.15, 0.05, td.len);
          _dummy.updateMatrix();
          trafficInst.setMatrixAt(i, _dummy.matrix);
          if (trafficColDirty) {
            trafficInst.setColorAt(i, td.warm ? _pal.secondary : _pal.highlight);
          }
        }
        trafficInst.instanceMatrix.needsUpdate = true;
        if (trafficColDirty && trafficInst.instanceColor) {
          trafficInst.instanceColor.needsUpdate = true;
          lastTrafficSecR = _pal.secondary.r;
          lastTrafficSecG = _pal.secondary.g;
          lastTrafficSecB = _pal.secondary.b;
          lastTrafficHiR = _pal.highlight.r;
          lastTrafficHiG = _pal.highlight.g;
          lastTrafficHiB = _pal.highlight.b;
        }
      }

      gantryMat.uniforms.uMistWash.value = 1 - gantryVis;
      for (let i = 0; i < 3; i++) {
        const gm = gantryMeshes[i];
        gm.visible = gantryVis > 0.01;
        if (!gm.visible) continue;
        let z: number;
        if (variant === 'story') {
          const prog = (m - (14.8 + i * 0.58)) / 0.95;
          z = -155 + prog * 176;
          gm.visible = prog >= -0.05 && prog <= 1.15;
        } else {
          z = NEAR_Z - posMod(i * (CORRIDOR_LEN / 3) - travel, CORRIDOR_LEN);
        }
        gm.position.set(0, -1.5, z);
      }
    }

    // ---- 2. Intro Peripheral Holo Panels ----
    holoGroup.visible = holoVis > 0.01;
    if (holoGroup.visible) {
      const halfBar = Math.floor(ctx.beat * 0.5);
      const localPhase = ctx.beat * 0.5 - halfBar;
      const chimeEnv = Math.sin(clamp01(localPhase) * Math.PI);
      const activeSide: -1 | 1 = halfBar % 2 === 0 ? -1 : 1;

      holoPanelMat.uniforms.uColor.value.copy(_pal.primary);
      holoPanelMat.uniforms.uOpacity.value = 0.16 * holoVis * (0.35 + chimeEnv * 0.65);

      for (let i = 0; i < holoPanels.length; i++) {
        const hp = holoPanels[i];
        const sideBoost = hp.side === activeSide ? 1.0 : 0.25;
        hp.mesh.position.x = hp.baseX + hp.side * (1 - sideBoost) * 2.2;
        hp.mesh.position.y = hp.baseY + Math.sin(t * 0.8 + i) * 0.35;
      }
    }

    // ---- 3. Obsidian City Silhouettes & Sparse Accents ----
    cityGroup.visible = cityVis > 0.01;
    if (cityGroup.visible) {
      towerMat.uniforms.uMistWash.value = 1 - cityVis;
      signMat.uniforms.uOpacity.value = 0.26 * cityVis * (1 - roofLightsVis);
      roofDotMat.uniforms.uOpacity.value = 0.42 * roofLightsVis;
      signInst.visible = signMat.uniforms.uOpacity.value > 0.01;
      roofInst.visible = roofLightsVis > 0.01;

      const uTravel = posMod(travel, CORRIDOR_LEN);
      let splitIdx = 0;
      while (splitIdx < TOTAL_TOWERS && towers[splitIdx].zBase < uTravel) splitIdx++;
      const splitChanged = splitIdx !== lastTowerSplit;
      lastTowerSplit = splitIdx;

      const towerWriteIdx = [0, 0, 0];
      let sIdx = 0;
      let rIdx = 0;
      const updateSigns = signInst.visible;
      const updateRoofs = roofInst.visible;
      const accentColDirty =
        lastAccentPriR !== _pal.primary.r ||
        lastAccentPriG !== _pal.primary.g ||
        lastAccentPriB !== _pal.primary.b ||
        lastAccentSecR !== _pal.secondary.r ||
        lastAccentSecG !== _pal.secondary.g ||
        lastAccentSecB !== _pal.secondary.b;

      for (let k = 0; k < TOTAL_TOWERS; k++) {
        const tw = towers[(splitIdx + k) % TOTAL_TOWERS];
        const z = NEAR_Z - posMod(tw.zBase - travel, CORRIDOR_LEN);
        const xPos = tw.x + tw.side * citySpreadX;
        const hEff = tw.h * towerHScale;

        _dummy.position.set(xPos, cityY, z);
        _dummy.rotation.set(0, tw.rotY, 0);
        _dummy.scale.set(tw.w, hEff, tw.d);
        _dummy.updateMatrix();
        const wIdx = towerWriteIdx[tw.variant]++;
        towerInsts[tw.variant].setMatrixAt(wIdx, _dummy.matrix);
        if (splitChanged) {
          towerInsts[tw.variant].setColorAt(wIdx, _tmpColor.setRGB(tw.shadeR, tw.shadeG, tw.shadeB));
        }

        if (updateSigns && tw.hasSign) {
          _dummy.position.set(
            xPos - tw.side * (tw.w * 0.56),
            cityY + hEff * tw.signHFrac,
            z,
          );
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(tw.signW, tw.signH * towerHScale, tw.d * 0.45);
          _dummy.updateMatrix();
          signInst.setMatrixAt(sIdx, _dummy.matrix);
          if (splitChanged || accentColDirty) {
            signInst.setColorAt(sIdx, tw.signWarm ? _pal.secondary : _pal.primary);
          }
          sIdx++;
        }

        if (updateRoofs && tw.hasRoofLight) {
          _dummy.position.set(xPos, cityY + hEff + 0.35, z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(0.68, 0.32, 0.68);
          _dummy.updateMatrix();
          roofInst.setMatrixAt(rIdx, _dummy.matrix);
          if (splitChanged || accentColDirty) {
            roofInst.setColorAt(rIdx, tw.roofWarm ? _pal.primary : _pal.secondary);
          }
          rIdx++;
        }
      }

      for (const inst of towerInsts) {
        inst.instanceMatrix.needsUpdate = true;
        if (splitChanged && inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
      if (updateSigns) {
        signInst.instanceMatrix.needsUpdate = true;
        if ((splitChanged || accentColDirty) && signInst.instanceColor) signInst.instanceColor.needsUpdate = true;
      }
      if (updateRoofs) {
        roofInst.instanceMatrix.needsUpdate = true;
        if ((splitChanged || accentColDirty) && roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
      }
      if (accentColDirty && (updateSigns || updateRoofs)) {
        lastAccentPriR = _pal.primary.r;
        lastAccentPriG = _pal.primary.g;
        lastAccentPriB = _pal.primary.b;
        lastAccentSecR = _pal.secondary.r;
        lastAccentSecG = _pal.secondary.g;
        lastAccentSecB = _pal.secondary.b;
      }
    }

    // ---- 4. Algorithm Matrix Rings ----
    matrixGroup.visible = matrixVis > 0.01;
    if (matrixGroup.visible) {
      matrixMat.uniforms.uMistWash.value = 1 - matrixVis;
      const ringSpacing = CORRIDOR_LEN / MATRIX_RING_COUNT;
      for (let i = 0; i < MATRIX_RING_COUNT; i++) {
        const z = NEAR_Z - 6 - posMod(i * ringSpacing - travel * 0.92, CORRIDOR_LEN);
        const dir = i % 2 === 0 ? 1 : -1;
        const spin = t * (0.07 + matrixWarmth * 0.12) * dir;
        const sc = matrixExpand * (0.94 + (i % 3) * 0.08);
        _dummy.position.set(0, 0, z);
        _dummy.rotation.set(0, 0, (i % 2) * (Math.PI / 6) + spin);
        _dummy.scale.set(sc, sc, 1);
        _dummy.updateMatrix();
        matrixInst.setMatrixAt(i, _dummy.matrix);
      }
      matrixInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 5. Firewall Lockdown Frame ----
    firewallGroup.visible = firewallPhase >= 0 && firewallPhase < 2.2;
    if (firewallGroup.visible) {
      const closing = clamp01(firewallPhase);
      const burst = Math.max(0, firewallPhase - 1.0);
      const burstEase = 1 - Math.pow(1 - clamp01(burst), 2.4);
      const radius = 19.5 - closing * 4.2 + burstEase * 56.0;
      const fadeIn = smoothstep(0, 0.25, closing);
      const fadeOut = 1 - smoothstep(0.55, 1.2, burst);
      firewallMat.uniforms.uMistWash.value = 1 - fadeIn * fadeOut;
      firewallMat.uniforms.uEmissiveIntensity.value =
        0.04 + closing * 0.12 * (0.7 + beatPulse * 0.3);

      for (let i = 0; i < firewallSegs.length; i++) {
        const seg = firewallSegs[i];
        const a = seg.angle + closing * 0.08 * (i % 2 === 0 ? 1 : -1);
        _dummy.position.set(
          Math.cos(a) * radius,
          Math.sin(a) * radius * 0.78,
          burstEase * 12.0,
        );
        _dummy.rotation.set(
          burstEase * seg.spinX,
          burstEase * seg.spinY,
          a + Math.PI * 0.5,
        );
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        firewallInst.setMatrixAt(i, _dummy.matrix);
      }
      firewallInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 6. Holo Rain: one volume, falling / lifting, ground respawn ----
    // Warm up once on the first frame, then skip updates when rain is invisible.
    if (!rainWarmed || rainVis > 0.01) {
      rainInst.visible = true;
      layoutRainLayer(rainInst, rainDrops, 0.14, rainDir, travel, ctx.dt, t);
      rainWarmed = true;
    } else {
      rainInst.visible = false;
    }

    // ---- 7. Minimal Origami Clouds ----
    cloudInst.visible = cloudVis > 0.01;
    if (cloudInst.visible) {
      for (let i = 0; i < CLOUD_COUNT; i++) {
        const cl = clouds[i];
        const z = NEAR_Z - 14 - posMod(cl.zBase - travel * cl.driftSpeed, CORRIDOR_LEN);
        _dummy.position.set(cl.x, cl.y, z);
        _dummy.rotation.set(0, Math.sin(i * 1.7) * 0.3, 0);
        _dummy.scale.setScalar(cl.scale);
        _dummy.updateMatrix();
        cloudInst.setMatrixAt(i, _dummy.matrix);
      }
      cloudInst.instanceMatrix.needsUpdate = true;
    }

    // ---- 8. Outro Peripheral Chime Ripples ----
    for (let i = 0; i < 3; i++) {
      const rm = rippleMeshes[i];
      if (!rippleEnable) {
        rm.visible = false;
        continue;
      }
      const startM = 61.0 + i * 1.0;
      const age = m - startM;
      if (age < 0 || age > 1.8) {
        rm.visible = false;
        continue;
      }
      rm.visible = true;
      const p = age / 1.8;
      const sc = 1.4 + (1 - Math.pow(1 - p, 2.2)) * 7.2;
      rm.scale.setScalar(sc);
      rm.rotation.z = p * 0.35;
      rippleMats[i].uniforms.uColor.value.copy(_pal.primary);
      rippleMats[i].uniforms.uOpacity.value = Math.sin(p * Math.PI) * 0.26;
    }
  }

  function dispose(): void {
    root.removeFromParent();
    for (const g of towerGeos) g.dispose();
    unitBoxGeo.dispose();
    highwayGeo.dispose();
    gantryGeo.dispose();
    matrixRingGeo.dispose();
    firewallSegGeo.dispose();
    rainGeo.dispose();
    cloudGeo.dispose();
    rippleGeo.dispose();

    towerMat.dispose();
    highwayMat.dispose();
    gantryMat.dispose();
    matrixMat.dispose();
    firewallMat.dispose();
    cloudMat.dispose();
    signMat.dispose();
    roofDotMat.dispose();
    trafficMat.dispose();
    holoPanelMat.dispose();
    rainMat.dispose();
    for (const rm of rippleMats) rm.dispose();
  }

  let rainWarmed = false;
  let lastTowerSplit = -1;
  let lastTrafficSecR = -1;
  let lastTrafficSecG = -1;
  let lastTrafficSecB = -1;
  let lastTrafficHiR = -1;
  let lastTrafficHiG = -1;
  let lastTrafficHiB = -1;
  let lastAccentPriR = -1;
  let lastAccentPriG = -1;
  let lastAccentPriB = -1;
  let lastAccentSecR = -1;
  let lastAccentSecG = -1;
  let lastAccentSecB = -1;

  return { update, dispose };
}
