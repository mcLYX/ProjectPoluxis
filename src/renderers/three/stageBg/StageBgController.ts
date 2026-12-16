import * as THREE from 'three';
import type { ChartData } from '../../../types/game';
import type { SceneGroups } from '../sceneGroups';
import { CAMERA_AXIS_Y } from '../canvasHelpers';
import { DEFAULT_STAGE_BG_DEBUG, stageBgDebugStore } from './debugStore';
import { createSkyBackdropMaterial } from './materials';
import {
  createPalette,
  createStageFogUniforms,
  createStageLightUniforms,
  deriveAdaptivePaletteFromBackground,
  applyThemeBackgroundGradient,
} from './palette';
import { createNeonWorld } from './neonWorld';
import { createNebulaWorld } from './nebulaWorld';
import { createCinderWorld } from './cinderWorld';
import type {
  StageBgController,
  StageBgMode,
  StageFrameContext,
  StageWorldInstance,
} from './types';

export interface CreateStageBgControllerOpts {
  groups: SceneGroups;
  chart: ChartData;
  mode: StageBgMode;
  allowBloom: boolean;
  allowDynamicLighting?: boolean;
}

const _targetStart = new THREE.Color();
const _targetEnd = new THREE.Color();



/**
 * Unified Three.js 3D Obsidian + Atmospheric Mist stage background controller.
 * - Mounts an Early-Z friendly 2-triangle atmospheric sky backdrop (drawn AFTER opaque silhouettes)
 * - Keeps camera & stageRoot axis 100% locked (zero roll/pitch/shake)
 * - Syncs real-time tuning uniforms from stageBgDebugStore with zero GC
 * - Disposes all GPU resources cleanly on switch/unmount
 */
export function createStageBgController(
  opts: CreateStageBgControllerOpts,
): StageBgController | null {
  const { groups, chart, mode } = opts;
  if (mode.kind === 'none' || mode.kind === 'particle-flow') {
    stageBgDebugStore.setActive(false);
    return null;
  }

  const stageRoot = new THREE.Group();
  stageRoot.name = 'stage-bg-root';
  stageRoot.position.set(0, CAMERA_AXIS_Y, 0);
  stageRoot.rotation.set(0, 0, 0);
  groups.bg.add(stageRoot);

  const fog = createStageFogUniforms();
  const lights = createStageLightUniforms();
  let accentColor = chart.metadata.bgScheme?.accentColor;
  const adaptivePalette = deriveAdaptivePaletteFromBackground(
    chart.metadata.bgScheme?.gradientStart,
    chart.metadata.bgScheme?.gradientEnd,
    accentColor,
    createPalette(),
  );

  const useNoteLights = Boolean(opts.allowDynamicLighting);

  // 2-triangle clip-space atmospheric haze backdrop (renderOrder -40, after opaque silhouettes at -50)
  const skyGeo = new THREE.PlaneGeometry(2, 2);
  const skyMat = createSkyBackdropMaterial(fog, lights, useNoteLights);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -40;
  stageRoot.add(skyMesh);

  let world: StageWorldInstance;
  if (mode.kind === 'story') {
    if (mode.trackId === 'neon-cyberspace') {
      world = createNeonWorld(stageRoot, fog, lights, 'story', useNoteLights);
    } else if (mode.trackId === 'nebula-drift') {
      world = createNebulaWorld(stageRoot, fog, lights, 'story', useNoteLights);
    } else {
      world = createCinderWorld(stageRoot, fog, lights, 'story', useNoteLights);
    }
  } else {
    switch (mode.themeId) {
      case 'neon-avenue':
      case 'cyber-mainframe':
      case 'overdrive-horizon':
        world = createNeonWorld(stageRoot, fog, lights, mode.themeId, useNoteLights);
        break;
      case 'nebula-canyon':
      case 'solar-sail':
      case 'zero-g-void':
        world = createNebulaWorld(stageRoot, fog, lights, mode.themeId, useNoteLights);
        break;
      case 'ember-rift':
      case 'crucible-fracture':
      case 'prism-sanctuary':
        world = createCinderWorld(stageRoot, fog, lights, mode.themeId, useNoteLights);
        break;
    }
  }

  // Enforce optimal GPU draw order: opaque obsidian silhouettes (-50) -> sky backdrop (-40) -> translucent accents (-30)
  stageRoot.traverse((obj) => {
    if (obj === skyMesh) return;
    if (obj instanceof THREE.Mesh) {
      const mat = obj.material;
      if (mat instanceof THREE.Material && !mat.transparent) {
        obj.renderOrder = -50;
      } else {
        obj.renderOrder = -30;
      }
    }
  });

  stageBgDebugStore.setActive(true);

  const initBgStart = chart.metadata.bgScheme?.gradientStart ?? '#050c1e';
  const initBgEnd = chart.metadata.bgScheme?.gradientEnd ?? '#0c182c';

  const frameCtx: StageFrameContext = {
    curTime: 0,
    beat: 0,
    measure: 1,
    beatPhase: 0,
    dt: 0,
    chartSpeed: 1,
    flowSpeed: 1,
    flowDist: 0,
    playing: false,
    adaptivePalette,
    hasChartBg: Boolean(chart.metadata.bgScheme),
    chartBgStart: new THREE.Color(initBgStart),
    chartBgEnd: new THREE.Color(initBgEnd),
    fog,
    lights,
    scrollTime: 0,
    breath: {
      roll: 0,
      pitch: 0,
      yaw: 0,
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      scale: 1,
    },
  };

  let lastBgStartHex = initBgStart;
  let lastBgEndHex = initBgEnd;
  let bgColorSettled = true;
  let lastEvalTime = Number.NaN;
  let lastEvalBeat = Number.NaN;
  let lastEvalFlowDist = Number.NaN;
  let lastEvalDbgVersion = -1;
  let schemeDirty = true;

  function setDynamicNoteLights(
    positions: readonly THREE.Vector4[],
    colors: readonly THREE.Vector4[],
    count: number,
    shapes?: readonly THREE.Vector4[],
    ends?: readonly THREE.Vector4[],
  ): void {
    const n = Math.min(8, Math.max(0, count));
    lights.uNoteLightCount.value = n;
    for (let i = 0; i < n; i++) {
      lights.uNoteLightPos.value[i].copy(positions[i]);
      lights.uNoteLightCol.value[i].copy(colors[i]);
      if (shapes && shapes[i]) {
        lights.uNoteLightShape.value[i].copy(shapes[i]);
      } else {
        lights.uNoteLightShape.value[i].set(3.84, 1, 0, -1);
      }
      if (ends && ends[i]) {
        lights.uNoteLightEnd.value[i].copy(ends[i]);
      } else {
        lights.uNoteLightEnd.value[i].set(0, 0, 0, 0);
      }
    }
  }

  function update(args: {
    curTime: number;
    beat: number;
    dt: number;
    chartSpeed: number;
    flowSpeed: number;
    flowDist: number;
    playing: boolean;
    chartBgColors?: { gradientStart: string; gradientEnd: string } | null;
  }): void {
    const dt = Math.min(0.1, Math.max(0, args.dt));
    const bgSrc = args.chartBgColors;
    const dbgVer = stageBgDebugStore.version;

    const bgSrcChanged = Boolean(
      bgSrc && (bgSrc.gradientStart !== lastBgStartHex || bgSrc.gradientEnd !== lastBgEndHex),
    );
    const sameFrameInputs =
      !schemeDirty &&
      !bgSrcChanged &&
      bgColorSettled &&
      args.curTime === lastEvalTime &&
      args.beat === lastEvalBeat &&
      args.flowDist === lastEvalFlowDist &&
      dbgVer === lastEvalDbgVersion;
    if (sameFrameInputs) return;

    lastEvalTime = args.curTime;
    lastEvalBeat = args.beat;
    lastEvalFlowDist = args.flowDist;
    lastEvalDbgVersion = dbgVer;
    schemeDirty = false;

    frameCtx.curTime = args.curTime;
    frameCtx.beat = args.beat;
    frameCtx.measure = args.beat * 0.25 + 1;
    frameCtx.beatPhase = ((args.beat % 1) + 1) % 1;
    frameCtx.dt = dt;
    frameCtx.chartSpeed = args.chartSpeed;
    frameCtx.flowSpeed = args.flowSpeed;
    frameCtx.flowDist = args.flowDist;
    frameCtx.scrollTime = args.flowDist;
    frameCtx.playing = args.playing;

    if (bgSrc) {
      frameCtx.hasChartBg = true;
      if (bgSrc.gradientStart !== lastBgStartHex) {
        lastBgStartHex = bgSrc.gradientStart;
        _targetStart.set(bgSrc.gradientStart);
        bgColorSettled = false;
      }
      if (bgSrc.gradientEnd !== lastBgEndHex) {
        lastBgEndHex = bgSrc.gradientEnd;
        _targetEnd.set(bgSrc.gradientEnd);
        bgColorSettled = false;
      }
      if (!bgColorSettled) {
        const colorDamp = dt > 0 ? 1 - Math.exp(-3.8 * dt) : 1;
        frameCtx.chartBgStart.lerp(_targetStart, colorDamp);
        frameCtx.chartBgEnd.lerp(_targetEnd, colorDamp);
        const diff =
          Math.abs(frameCtx.chartBgStart.r - _targetStart.r) +
          Math.abs(frameCtx.chartBgStart.g - _targetStart.g) +
          Math.abs(frameCtx.chartBgStart.b - _targetStart.b) +
          Math.abs(frameCtx.chartBgEnd.r - _targetEnd.r) +
          Math.abs(frameCtx.chartBgEnd.g - _targetEnd.g) +
          Math.abs(frameCtx.chartBgEnd.b - _targetEnd.b);
        if (diff < 1e-4) {
          frameCtx.chartBgStart.copy(_targetStart);
          frameCtx.chartBgEnd.copy(_targetEnd);
          bgColorSettled = true;
        }
        // Follow bg_change events too: the loop themes read this palette every
        // frame, while the built-in story worlds use their authored palettes.
        deriveAdaptivePaletteFromBackground(
          frameCtx.chartBgStart,
          frameCtx.chartBgEnd,
          accentColor,
          frameCtx.adaptivePalette,
        );
      }
    }

    world.update(frameCtx);

    // Loop themes inherit the chart's own radial-gradient field. Particle-flow
    // renders that exact gradient as its DOM background, so using the same
    // center/edge colours here makes the *background* luminance match by
    // construction. Only the atmosphere changes; object lights and notes are
    // deliberately left untouched so light-background/dark-note charts survive.
    if (mode.kind === 'theme') {
      applyThemeBackgroundGradient(
        fog,
        frameCtx.chartBgStart,
        frameCtx.chartBgEnd,
      );
    }

    // Apply real-time debug tuning overrides after world computes base values.
    // Themes already carry the authored gradient at full strength; normalize
    // the debug multiplier so its default (.6) means "show that gradient as-is".
    const dbg = stageBgDebugStore.params;
    fog.uFogDensity.value *= dbg.fogDensityMul;
    fog.uFogBrightness.value = mode.kind === 'theme'
      ? dbg.fogBrightness / DEFAULT_STAGE_BG_DEBUG.fogBrightness
      : dbg.fogBrightness;
    fog.uSkyHazeBoost.value = dbg.skyHazeBoost;
    fog.uObsidianAlbedo.value = dbg.obsidianAlbedo;
    fog.uFacetContrast.value = dbg.facetContrast;
    fog.uEdgeRim.value = dbg.edgeRim;
    fog.uRimPower.value = dbg.rimPower;
    fog.uAccentOpacityMul.value = dbg.accentOpacity;
  }

  // Prime frame 0 immediately so the first rendered frame has populated instance matrices
  update({
    curTime: 0,
    beat: 0,
    dt: 0,
    chartSpeed: 1,
    flowSpeed: 1,
    flowDist: 0,
    playing: false,
  });

  function setChartScheme(scheme: {
    gradientStart?: string;
    gradientEnd?: string;
    accentColor?: string;
  }): void {
    accentColor = scheme.accentColor ?? accentColor;
    const gs = scheme.gradientStart ?? '#050c1e';
    const ge = scheme.gradientEnd ?? '#0c182c';
    lastBgStartHex = gs;
    lastBgEndHex = ge;
    _targetStart.set(gs);
    _targetEnd.set(ge);
    frameCtx.chartBgStart.copy(_targetStart);
    frameCtx.chartBgEnd.copy(_targetEnd);
    frameCtx.hasChartBg = true;
    bgColorSettled = true;
    schemeDirty = true;
    deriveAdaptivePaletteFromBackground(
      frameCtx.chartBgStart,
      frameCtx.chartBgEnd,
      accentColor,
      frameCtx.adaptivePalette,
    );
  }

  function dispose(): void {
    stageBgDebugStore.setActive(false);
    world.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    stageRoot.removeFromParent();
  }

  return {
    mode,
    update,
    setDynamicNoteLights: opts.allowDynamicLighting ? setDynamicNoteLights : undefined,
    setChartScheme,
    dispose,
  };
}
