import type React from 'react';
import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { ChartData } from '../../types/game';
import type { JudgeProjector, StoryboardPointerBridge } from '../../types/storyboard';
import { JUDGE_Z, OUTLINE_BLOOM_LAYER } from '../../gameplayConstants';
import { createSceneGroups, disposeSceneGroups, type SceneGroups } from './sceneGroups';
import { createFrameGate } from '../../utils/frameLimiter';
import { qualityStore } from '../../stores/qualityStore';
import { createThumbnailCanvas, drawThumbnailSource, getCachedGameplayThumbnail, setCanvasCapturer, setCanvasThumbnailCapturer } from '../../utils/canvasCapture';
import { recycleShatter, disposeEffectPools } from '../../hooks/useNoteEffects';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { liveDragStore } from '../../stores/liveDragStore';
import { _tapOutlineGeo, disposeSoftShapeTexCache } from './softShapeTextures';
import {
  CAMERA_AXIS_Y,
  CAMERA_VFOV,
  PARTICLE_DUST_SIZE,
  SEL_GIZMO_SCALE,
  fitCameraDistance,
} from './canvasHelpers';
import { PLANE_HALF_X, PLANE_HALF_Y, TIME_PLANE_MAX_STEPS, TP_RECT_EDGES } from './timePlane';
import { createPlacementGrid, disposePlacementGrid, type PlacementGridHandle } from './placementGrid';
import type { BgThemeId } from '../../stores/themeStore';
import { createStageBgController } from './stageBg/StageBgController';
import { resolveStageBgMode, type StageBgController } from './stageBg/types';
import { createTimingBarOverlay, type TimingBarOverlay } from './timingBarOverlay';
import type { TimingMarker } from '../../components/timingBarShared';

export interface BloomComposerState {
  bloomCam: THREE.PerspectiveCamera;
  sourceRT: THREE.WebGLRenderTarget;
  blurRT: THREE.WebGLRenderTarget;
  blurScene: THREE.Scene;
  blurCam: THREE.OrthographicCamera;
  blurMat: THREE.ShaderMaterial;
  overlayScene: THREE.Scene;
  overlayCam: THREE.OrthographicCamera;
  overlayMat: THREE.ShaderMaterial;
}

const BLOOM_VERTEX_SHADER = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/* 9-tap Gaussian：两次正交 pass 得到近似 2D blur。只处理描边 RT 的原色，
 * 不做 luminance threshold / white balancing，避免改变音符色相。 */
const BLOOM_BLUR_FRAGMENT = `
uniform sampler2D tDiffuse;
uniform vec2 uDirection;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv) * 0.227027;
  c += texture2D(tDiffuse, vUv + uDirection * 1.3846153846) * 0.3162162162;
  c += texture2D(tDiffuse, vUv - uDirection * 1.3846153846) * 0.3162162162;
  c += texture2D(tDiffuse, vUv + uDirection * 3.2307692308) * 0.0702702703;
  c += texture2D(tDiffuse, vUv - uDirection * 3.2307692308) * 0.0702702703;
  gl_FragColor = c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* Max 混合：只在背景比 glow 暗的地方抬亮，不会把已有着色通道推过 1。
 * 颜色仍来自描边自己的 RGB，因此不会洗成白色。 */
const BLOOM_COMPOSITE_FRAGMENT = `
uniform sampler2D tDiffuse;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec4 glow = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(glow.rgb * uStrength, glow.a * uStrength);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface ShatterSystemItem {
  points: THREE.Points;
  velocities: Float32Array;
  startMs: number;
  duration: number;
}

export const PARTICLE_NEAR_Z = 2.5;
export const PARTICLE_LINEAR_DENSITY = 1.6;
export const PARTICLE_MAX_COUNT = 256;

export function calcParticleActiveCount(renderDist: number): number {
  const len = Math.max(1, PARTICLE_NEAR_Z + renderDist);
  return Math.min(PARTICLE_MAX_COUNT, Math.max(32, Math.round(len * PARTICLE_LINEAR_DENSITY)));
}

export interface UltraPipeLightUniforms {
  uPipeLightCount: { value: number };
  uPipeLightStart: { value: THREE.Vector4[] };
  uPipeLightEnd: { value: THREE.Vector4[] };
  uPipeLightCol: { value: THREE.Vector4[] };
  uPipeZFadeInv: { value: number };
}

export interface ClassicBgState {
  mesh: THREE.Mesh;
  uStartSrgb: THREE.Vector3;
  uEndSrgb: THREE.Vector3;
  uResolution: THREE.Vector2;
  lastStart: string;
  lastEnd: string;
}

const _classicColorTmp = new THREE.Color();
const _classicRgbTmp = { r: 0, g: 0, b: 0 };

export function setClassicBgColors(
  classicBg: ClassicBgState | null,
  gradientStart: string,
  gradientEnd: string,
): void {
  if (!classicBg) return;
  if (classicBg.lastStart !== gradientStart) {
    classicBg.lastStart = gradientStart;
    _classicColorTmp.set(gradientStart).getRGB(_classicRgbTmp, THREE.SRGBColorSpace);
    classicBg.uStartSrgb.set(_classicRgbTmp.r, _classicRgbTmp.g, _classicRgbTmp.b);
  }
  if (classicBg.lastEnd !== gradientEnd) {
    classicBg.lastEnd = gradientEnd;
    _classicColorTmp.set(gradientEnd).getRGB(_classicRgbTmp, THREE.SRGBColorSpace);
    classicBg.uEndSrgb.set(_classicRgbTmp.r, _classicRgbTmp.g, _classicRgbTmp.b);
  }
}

export interface SyncStageBgLayerOpts {
  groups: SceneGroups;
  chart: ChartData;
  stageBgMode: ReturnType<typeof resolveStageBgMode>;
  hasAuthoredBg: boolean;
  viewportWidth: number;
  viewportHeight: number;
  useBloom: boolean;
  allowDynamicLighting: boolean;
  renderDist: number;
  particleSprite: THREE.CanvasTexture | null;
  particleFieldRef: React.MutableRefObject<THREE.Points | null>;
  particleVelRef: React.MutableRefObject<Float32Array | null>;
  classicBgRef: React.MutableRefObject<ClassicBgState | null>;
  stageBgControllerRef: React.MutableRefObject<StageBgController | null>;
  ultraWallsRef: React.MutableRefObject<THREE.Group | null>;
  ultraLightPoolRef: React.MutableRefObject<THREE.PointLight[]>;
}

/**
 * Mounts or hot-swaps the 3D background layer (`particle-flow` / `story` / `theme` / `none`)
 * and classic tunnel lighting without destroying the WebGLRenderer or note meshes.
 */
export function syncStageBgLayer(opts: SyncStageBgLayerOpts): void {
  const {
    groups,
    chart,
    stageBgMode,
    hasAuthoredBg,
    viewportWidth,
    viewportHeight,
    useBloom,
    allowDynamicLighting,
    renderDist,
    particleSprite,
    particleFieldRef,
    particleVelRef,
    classicBgRef,
    stageBgControllerRef,
    ultraWallsRef,
    ultraLightPoolRef,
  } = opts;

  if (classicBgRef.current) {
    classicBgRef.current.mesh.removeFromParent();
    classicBgRef.current.mesh.geometry.dispose();
    (classicBgRef.current.mesh.material as THREE.Material).dispose();
    classicBgRef.current = null;
  }

  if (particleFieldRef.current) {
    particleFieldRef.current.removeFromParent();
    particleFieldRef.current.geometry.dispose();
    (particleFieldRef.current.material as THREE.Material).dispose();
    particleFieldRef.current = null;
    particleVelRef.current = null;
  }
  if (stageBgControllerRef.current) {
    stageBgControllerRef.current.dispose();
    stageBgControllerRef.current = null;
  }
  if (ultraWallsRef.current) {
    ultraWallsRef.current.removeFromParent();
    ultraWallsRef.current.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    ultraWallsRef.current = null;
  }
  if (ultraLightPoolRef.current.length > 0 || groups.lighting.children.length > 0) {
    for (const pl of ultraLightPoolRef.current) pl.removeFromParent();
    ultraLightPoolRef.current = [];
    for (let i = groups.lighting.children.length - 1; i >= 0; i--) {
      groups.lighting.children[i].removeFromParent();
    }
  }

  if (stageBgMode.kind === 'particle-flow') {
    const activeCount = calcParticleActiveCount(renderDist);
    const pos = new Float32Array(PARTICLE_MAX_COUNT * 3);
    const vel = new Float32Array(PARTICLE_MAX_COUNT * 3);
    const span = PARTICLE_NEAR_Z + renderDist;
    for (let i = 0; i < PARTICLE_MAX_COUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 7.0;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 4.5;
      pos[i * 3 + 2] = PARTICLE_NEAR_Z - Math.random() * span;
      vel[i * 3] = (Math.random() - 0.5) * 0.012;
      vel[i * 3 + 1] = (Math.random() - 0.5) * 0.012;
      vel[i * 3 + 2] = 0;
    }
    const pGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    pGeo.setAttribute('position', posAttr);
    pGeo.setDrawRange(0, activeCount);
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color(chart.metadata.bgScheme.accentColor || '#00f0ff'),
      size: PARTICLE_DUST_SIZE,
      map: particleSprite,
      transparent: true,
      opacity: 1.0,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const field = new THREE.Points(pGeo, pMat);
    field.userData.particleRenderDist = renderDist;
    field.userData.particleActiveCount = activeCount;
    field.updateMatrix();
    field.matrixAutoUpdate = false;
    field.matrixWorldAutoUpdate = false;
    groups.fx.add(field);
    particleFieldRef.current = field;
    particleVelRef.current = vel;
  } else if (stageBgMode.kind === 'story' || stageBgMode.kind === 'theme') {
    stageBgControllerRef.current = createStageBgController({
      groups,
      chart,
      mode: stageBgMode,
      allowBloom: useBloom,
      allowDynamicLighting,
    });
  }

  const isClassicTunnelBg =
    stageBgMode.kind === 'particle-flow' || stageBgMode.kind === 'none';

  if (isClassicTunnelBg && !hasAuthoredBg) {
    const uStartSrgb = new THREE.Vector3();
    const uEndSrgb = new THREE.Vector3();
    const uResolution = new THREE.Vector2(Math.max(1, viewportWidth), Math.max(1, viewportHeight));
    const classicGeo = new THREE.PlaneGeometry(2, 2);
    const classicMat = new THREE.ShaderMaterial({
      uniforms: {
        uStartSrgb: { value: uStartSrgb },
        uEndSrgb: { value: uEndSrgb },
        uResolution: { value: uResolution },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.99999, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uStartSrgb;
        uniform vec3 uEndSrgb;
        uniform vec2 uResolution;
        varying vec2 vUv;
        void main() {
          vec2 delta = (vUv - 0.5) * uResolution;
          float rNorm = length(delta) / (0.5 * max(1.0, length(uResolution)));
          float t = clamp((rNorm - 0.216) / 0.684, 0.0, 1.0);
          vec3 srgb = mix(uEndSrgb, uStartSrgb, t);
          srgb = mix(vec3(0.0392, 0.0510, 0.0706), srgb, 0.75);
          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
      depthTest: true,
      depthWrite: false,
      transparent: false,
    });
    const classicMesh = new THREE.Mesh(classicGeo, classicMat);
    classicMesh.frustumCulled = false;
    classicMesh.renderOrder = -50;
    classicMesh.updateMatrix();
    classicMesh.matrixAutoUpdate = false;
    classicMesh.matrixWorldAutoUpdate = false;
    groups.bg.add(classicMesh);
    const state: ClassicBgState = {
      mesh: classicMesh,
      uStartSrgb,
      uEndSrgb,
      uResolution,
      lastStart: '',
      lastEnd: '',
    };
    const gs = chart.metadata.bgScheme?.gradientStart || '#050c1e';
    const ge = chart.metadata.bgScheme?.gradientEnd || '#0c182c';
    setClassicBgColors(state, gs, ge);
    classicBgRef.current = state;
  }

  if (allowDynamicLighting && isClassicTunnelBg) {
    const walls = new THREE.Group();
    const tunnelLen = renderDist + 10;
    const pipeLights: UltraPipeLightUniforms = {
      uPipeLightCount: { value: 0 },
      uPipeLightStart: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uPipeLightEnd: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uPipeLightCol: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uPipeZFadeInv: { value: 1.0 / Math.max(12.0, renderDist * 0.45) },
    };
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1a2440,
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    wallMat.customProgramCacheKey = () => 'ultra-walls-pipe-seg-v1';
    wallMat.onBeforeCompile = (shader) => {
      shader.uniforms.uPipeLightCount = pipeLights.uPipeLightCount;
      shader.uniforms.uPipeLightStart = pipeLights.uPipeLightStart;
      shader.uniforms.uPipeLightEnd = pipeLights.uPipeLightEnd;
      shader.uniforms.uPipeLightCol = pipeLights.uPipeLightCol;
      shader.uniforms.uPipeZFadeInv = pipeLights.uPipeZFadeInv;
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          'varying vec3 vWallWorldPos;\nvoid main() {',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWallWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform int uPipeLightCount;
uniform vec4 uPipeLightStart[8];
uniform vec4 uPipeLightEnd[8];
uniform vec4 uPipeLightCol[8];
uniform float uPipeZFadeInv;
varying vec3 vWallWorldPos;
void main() {`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
for (int i = 0; i < 8; i++) {
  if (i >= uPipeLightCount) break;
  float radius = uPipeLightStart[i].w;
  if (radius > 0.01) {
    vec3 a = uPipeLightStart[i].xyz;
    vec3 ab = uPipeLightEnd[i].xyz - a;
    float abLenSq = max(1e-4, dot(ab, ab));
    float segT = clamp(dot(vWallWorldPos - a, ab) / abLenSq, 0.0, 1.0);
    vec3 lightPt = a + ab * segT;
    vec3 lVecView = (viewMatrix * vec4(lightPt - vWallWorldPos, 0.0)).xyz;
    float lDist = length(lVecView);
    IncidentLight pipeDirectLight;
    pipeDirectLight.direction = lVecView / max(lDist, 0.0001);
    float pipeAtten = getDistanceAttenuation(lDist, radius, 1.6);
    float zNorm = abs(lightPt.z) * uPipeZFadeInv;
    float zAtten = exp(-zNorm * zNorm * 1.8);
    pipeDirectLight.color = uPipeLightCol[i].rgb * (uPipeLightCol[i].a * pipeAtten * zAtten);
    pipeDirectLight.visible = (pipeDirectLight.color != vec3(0.0));
    RE_Direct(pipeDirectLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}`,
        );
    };
    const roomGeo = new THREE.BoxGeometry(8, 5.5, tunnelLen);
    const room = new THREE.Mesh(roomGeo, wallMat);
    room.position.set(0, 0, -tunnelLen / 2 + 2);
    // Always draw tunnel walls before transparent gameplay notes/pipes (renderOrder 0)
    // so notes crossing the room center (-tunnelLen/2 + 2) never flip draw order and pop.
    room.renderOrder = -20;
    walls.userData.pipeLights = pipeLights;
    walls.add(room);
    walls.updateMatrixWorld(true);
    walls.traverse((o) => {
      o.matrixAutoUpdate = false;
    });
    walls.matrixWorldAutoUpdate = false;
    groups.gameplay.add(walls);
    ultraWallsRef.current = walls;

    const ambient = new THREE.AmbientLight(0x3a4870, 0.6);
    ambient.layers.enable(OUTLINE_BLOOM_LAYER);
    groups.lighting.add(ambient);

    const lightPool: THREE.PointLight[] = [];
    for (let i = 0; i < 8; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 1800, 1.6);
      pl.position.set(0, 0, -100);
      pl.layers.enable(OUTLINE_BLOOM_LAYER);
      groups.lighting.add(pl);
      lightPool.push(pl);
    }
    ultraLightPoolRef.current = lightPool;
  }
}

export interface SetupThreeSceneDeps {
  container: HTMLDivElement;
  chart: ChartData;
  projectorRef?: React.MutableRefObject<JudgeProjector | null>;
  storyboardBridge?: StoryboardPointerBridge | null;
  gameCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  /** 当前歌曲自带 story.js / bg.jpg / bga.mp4；存在时 3D 背景让位。 */
  hasAuthoredBg?: boolean;
  /** 仅当存在故事板时才需要开启 preserveDrawingBuffer（供 api.scene 抓帧）。 */
  hasStoryboard?: boolean;
  /** 存在自定义音频文件时跳过内置剧情 3D BGA，防止重命名副本/残留 synthScoreId 误触发。 */
  hasCustomAudio?: boolean;

  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  rendererRef: React.MutableRefObject<THREE.WebGLRenderer | null>;
  groupsRef: React.MutableRefObject<SceneGroups | null>;
  composerRef: React.MutableRefObject<EffectComposer | null>;
  bloomComposerRef: React.MutableRefObject<BloomComposerState | null>;
  timingBarOverlayRef: React.MutableRefObject<TimingBarOverlay | null>;
  onRegisterJudgeSinkRef?: React.MutableRefObject<((push: ((marker: TimingMarker) => void) | null) => void) | undefined>;
  particleFieldRef: React.MutableRefObject<THREE.Points | null>;
  particleVelRef: React.MutableRefObject<Float32Array | null>;
  particleSpriteRef: React.MutableRefObject<THREE.CanvasTexture | null>;
  classicBgRef: React.MutableRefObject<ClassicBgState | null>;
  stageBgControllerRef: React.MutableRefObject<StageBgController | null>;
  ultraWallsRef: React.MutableRefObject<THREE.Group | null>;
  ultraLightPoolRef: React.MutableRefObject<THREE.PointLight[]>;
  shatterSystemsRef: React.MutableRefObject<ShatterSystemItem[]>;
  selectionGizmoRef: React.MutableRefObject<THREE.Line | null>;
  beatPlaneFillRef: React.MutableRefObject<THREE.Mesh | null>;
  timePlaneEdgeRef: React.MutableRefObject<THREE.Line | null>;
  timePlaneFillRef: React.MutableRefObject<THREE.Mesh | null>;
  timePlaneCandidatesRef: React.MutableRefObject<LineSegments2 | null>;
  placementGridRef: React.MutableRefObject<PlacementGridHandle | null>;
  multiGizmosRef: React.MutableRefObject<THREE.Line[]>;
  planeHintGizmosRef: React.MutableRefObject<THREE.Line[]>;

  antialiasRef: React.MutableRefObject<boolean>;
  renderScaleRef: React.MutableRefObject<number>;
  allowDynamicBackgroundRef: React.MutableRefObject<boolean>;
  allowDynamicLightingRef: React.MutableRefObject<boolean>;
  bgThemeRef: React.MutableRefObject<BgThemeId>;
  disableExtraContentRef: React.MutableRefObject<boolean>;
  songIdRef: React.MutableRefObject<string | undefined>;
  renderDistRef: React.MutableRefObject<number>;
  containerRectRef: React.MutableRefObject<DOMRect | null>;
  resizeRendererRef: React.MutableRefObject<() => void>;
  viewportActiveRef: React.MutableRefObject<boolean>;
  runningRef: React.MutableRefObject<boolean>;
  animIdRef: React.MutableRefObject<number>;
  lastTickPerfRef: React.MutableRefObject<number>;
  startLoopRef: React.MutableRefObject<() => void>;
  songEndTimerRef: React.MutableRefObject<number | null>;
  appFrameTickRef?: React.RefObject<(() => void) | null>;
  threeLoopActiveRef?: React.MutableRefObject<boolean>;

  tick: () => void;
  resetPlayState: () => void;
}

export function setupThreeScene(deps: SetupThreeSceneDeps): () => void {
  const {
    container,
    chart,
    projectorRef,
    storyboardBridge,
    gameCanvasRef,
    hasAuthoredBg = false,
    hasStoryboard = false,
    hasCustomAudio = false,
    sceneRef,
    cameraRef,
    rendererRef,
    groupsRef,
    composerRef,
    bloomComposerRef,
    timingBarOverlayRef,
    onRegisterJudgeSinkRef,
    particleFieldRef,
    particleVelRef,
    particleSpriteRef,
    classicBgRef,
    stageBgControllerRef,
    ultraWallsRef,
    ultraLightPoolRef,
    shatterSystemsRef,
    selectionGizmoRef,
    beatPlaneFillRef,
    timePlaneEdgeRef,
    timePlaneFillRef,
    timePlaneCandidatesRef,
    placementGridRef,
    multiGizmosRef,
    planeHintGizmosRef,
    antialiasRef,
    renderScaleRef,
    allowDynamicBackgroundRef,
    allowDynamicLightingRef,
    bgThemeRef,
    disableExtraContentRef,
    songIdRef,
    renderDistRef,
    containerRectRef,
    resizeRendererRef,
    viewportActiveRef,
    runningRef,
    animIdRef,
    lastTickPerfRef,
    startLoopRef,
    songEndTimerRef,
    appFrameTickRef,
    threeLoopActiveRef,
    tick,
    resetPlayState,
  } = deps;

  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w <= 0 || h <= 0) return () => {};
  containerRectRef.current = container.getBoundingClientRect();

  const scene = new THREE.Scene();
  sceneRef.current = scene;
  const groups = createSceneGroups();
  for (const g of [groups.bg, groups.gameplay, groups.fx, groups.lighting, groups.editor]) {
    g.updateMatrix();
    g.matrixAutoUpdate = false;
  }
  groups.editor.visible = false;
  groups.editor.matrixWorldAutoUpdate = false;
  groupsRef.current = groups;
  const camera = new THREE.PerspectiveCamera(CAMERA_VFOV, w / h, 0.1, 1000);
  const dist0 = fitCameraDistance(w / h);
  camera.position.set(0, CAMERA_AXIS_Y, dist0);
  camera.lookAt(0, CAMERA_AXIS_Y, 0);
  cameraRef.current = camera;

  {
    const projV = new THREE.Vector3();
    const projector: JudgeProjector = (x: number, y: number) => {
      const cam = cameraRef.current;
      if (!cam) return { sx: 0, sy: 0 };
      projV.set(x, y, JUDGE_Z).project(cam);
      const el = rendererRef.current?.domElement;
      return {
        sx: (projV.x * 0.5 + 0.5) * (el?.clientWidth ?? 0),
        sy: (1 - (projV.y * 0.5 + 0.5)) * (el?.clientHeight ?? 0),
      };
    };
    if (projectorRef) projectorRef.current = projector;
    if (storyboardBridge) storyboardBridge.project = projector;
  }

  const useAA = antialiasRef.current;
  const renderer = new THREE.WebGLRenderer({
    antialias: useAA,
    alpha: Boolean(hasAuthoredBg),
    preserveDrawingBuffer: Boolean(hasStoryboard),
    powerPreference: 'high-performance',
  });
  renderer.debug.checkShaderErrors = false;
  renderer.setClearColor(hasAuthoredBg ? 0x000000 : 0x050816, hasAuthoredBg ? 0 : 1);
  renderer.localClippingEnabled = true;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25) * renderScaleRef.current);
  renderer.setSize(w, h, false);
  const existingCanvas = container.querySelector('canvas');
  if (existingCanvas) existingCanvas.remove();
  container.appendChild(renderer.domElement);
  rendererRef.current = renderer;
  if (gameCanvasRef) gameCanvasRef.current = renderer.domElement;

  setCanvasCapturer(() => {
    const r = rendererRef.current;
    const s = sceneRef.current;
    const c = cameraRef.current;
    if (!r) return null;
    try {
      if (s && c) r.render(s, c);
      return r.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  });

  setCanvasThumbnailCapturer((width, height) => {
    const cached = getCachedGameplayThumbnail();
    if (cached) return cached;
    const r = rendererRef.current;
    const s = sceneRef.current;
    const c = cameraRef.current;
    if (!r) return null;
    try {
      if (s && c) r.render(s, c);
      const target = createThumbnailCanvas(width, height);
      if (!target) return null;
      drawThumbnailSource(target.ctx, r.domElement, target.canvas.width, target.canvas.height, '#080b12');
      return target.canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  });

  const cv = renderer.domElement;
  cv.style.touchAction = 'none';
  cv.style.userSelect = 'none';
  cv.style.webkitUserSelect = 'none';
  (cv.style as CSSStyleDeclaration & { webkitTouchCallout?: string }).webkitTouchCallout = 'none';
  const onCanvasTouchStart = (e: TouchEvent) => {
    e.preventDefault();
  };
  cv.addEventListener('touchstart', onCanvasTouchStart, { passive: false });

  const toggles = chart.metadata.effectToggles || {
    bloom: true,
    dynamicBg: true,
    projection: true,
    gridLines: true,
  };

  const gridColor = new THREE.Color(chart.metadata.bgScheme.accentColor || '#00f0ff');
  const tunnel = new THREE.Group();
  tunnel.name = 'tunnel-grid';
  const dMat = new THREE.LineBasicMaterial({
    color: gridColor,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  dMat.userData.isTunnelGrid = true;
  [
    [-3.6, -2.4],
    [3.6, -2.4],
    [3.6, 2.4],
    [-3.6, 2.4],
    [-1.8, -1.2],
    [1.8, -1.2],
    [1.8, 1.2],
    [-1.8, 1.2],
  ].forEach(([cx, cy]) => {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(cx * 1.8, cy * 1.8, -90),
        new THREE.Vector3(cx, cy, 0),
      ]),
      dMat,
    );
    line.renderOrder = -10;
    tunnel.add(line);
  });
  const judgeBorder = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-3.8, -2.5, 0),
      new THREE.Vector3(3.8, -2.5, 0),
      new THREE.Vector3(3.8, 2.5, 0),
      new THREE.Vector3(-3.8, 2.5, 0),
      new THREE.Vector3(-3.8, -2.5, 0),
    ]),
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  );
  judgeBorder.renderOrder = -10;
  tunnel.add(judgeBorder);
  tunnel.visible = toggles.gridLines !== false;
  tunnel.updateMatrixWorld(true);
  tunnel.traverse((o) => {
    o.matrixAutoUpdate = false;
  });
  tunnel.matrixWorldAutoUpdate = false;

  const gizmoMat = new THREE.LineBasicMaterial({
    color: 0xffd700,
    linewidth: 3,
    transparent: true,
    opacity: 0,
  });
  const gizmo = new THREE.Line(_tapOutlineGeo, gizmoMat);
  gizmo.scale.set(SEL_GIZMO_SCALE, SEL_GIZMO_SCALE, 1);
  gizmo.visible = false;
  scene.add(groups.editor);
  groups.editor.add(gizmo);
  selectionGizmoRef.current = gizmo;

  const beatPlaneFillMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.05,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
  });
  const beatPlaneFill = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 5.0), beatPlaneFillMat);
  beatPlaneFill.visible = false;
  beatPlaneFill.renderOrder = 9;
  groups.editor.add(beatPlaneFill);
  beatPlaneFillRef.current = beatPlaneFill;

  const timePlaneEdge = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-PLANE_HALF_X, -PLANE_HALF_Y, 0),
      new THREE.Vector3(PLANE_HALF_X, -PLANE_HALF_Y, 0),
      new THREE.Vector3(PLANE_HALF_X, PLANE_HALF_Y, 0),
      new THREE.Vector3(-PLANE_HALF_X, PLANE_HALF_Y, 0),
      new THREE.Vector3(-PLANE_HALF_X, -PLANE_HALF_Y, 0),
    ]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  timePlaneEdge.visible = false;
  timePlaneEdge.renderOrder = 11;
  groups.editor.add(timePlaneEdge);
  timePlaneEdgeRef.current = timePlaneEdge;

  const timePlaneFillMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
  });
  const timePlaneFill = new THREE.Mesh(
    new THREE.PlaneGeometry(PLANE_HALF_X * 2, PLANE_HALF_Y * 2),
    timePlaneFillMat,
  );
  timePlaneFill.visible = false;
  timePlaneFill.renderOrder = 10;
  groups.editor.add(timePlaneFill);
  timePlaneFillRef.current = timePlaneFill;

  const candSegments = (TIME_PLANE_MAX_STEPS + 1) * (TP_RECT_EDGES.length / 2);
  const candGeo = new LineSegmentsGeometry();
  candGeo.setPositions(new Float32Array(candSegments * 6));
  candGeo.setColors(new Float32Array(candSegments * 6));
  candGeo.instanceCount = 0;
  const candMat = new LineMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    linewidth: 2,
    resolution: new THREE.Vector2(w, h),
  });
  const candidates = new LineSegments2(candGeo, candMat);
  candidates.visible = false;
  candidates.renderOrder = 9;
  candidates.frustumCulled = false;
  groups.editor.add(candidates);
  timePlaneCandidatesRef.current = candidates;

  placementGridRef.current = createPlacementGrid(groups.editor);

  const multiMat = new THREE.LineBasicMaterial({
    color: 0xffd700,
    linewidth: 2,
    transparent: true,
    opacity: 0.85,
  });
  const pool: THREE.Line[] = [];
  for (let i = 0; i < 32; i++) {
    const g = new THREE.Line(_tapOutlineGeo, multiMat);
    g.scale.set(SEL_GIZMO_SCALE, SEL_GIZMO_SCALE, 1);
    g.visible = false;
    groups.editor.add(g);
    pool.push(g);
  }
  multiGizmosRef.current = pool;

  const hintMat = new THREE.LineBasicMaterial({
    color: 0xffd700,
    linewidth: 2,
    transparent: true,
    opacity: 0.55,
  });
  const hintPool: THREE.Line[] = [];
  for (let i = 0; i < 64; i++) {
    const g = new THREE.Line(_tapOutlineGeo, hintMat);
    g.scale.set(SEL_GIZMO_SCALE, SEL_GIZMO_SCALE, 1);
    g.visible = false;
    groups.editor.add(g);
    hintPool.push(g);
  }
  planeHintGizmosRef.current = hintPool;

  scene.add(groups.bg);
  scene.add(groups.gameplay);
  scene.add(groups.fx);
  scene.add(groups.lighting);
  groups.gameplay.add(tunnel);

  scene.background = null;
  composerRef.current = null;

  /* Selective outline/pipe Bloom. Render targets are half-resolution; the source
   * pass sees OUTLINE_BLOOM_LAYER only, so fills/projections/bursts never feed
   * the blur. Composite uses Max blending to preserve hue and avoid clipping. */
  {
    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));
    const rtOptions: THREE.RenderTargetOptions = {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    const sourceRT = new THREE.WebGLRenderTarget(bw, bh, rtOptions);
    const blurRT = new THREE.WebGLRenderTarget(bw, bh, rtOptions);

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const blurCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: sourceRT.texture },
        uDirection: { value: new THREE.Vector2(1 / bw, 0) },
      },
      vertexShader: BLOOM_VERTEX_SHADER,
      fragmentShader: BLOOM_BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const blurScene = new THREE.Scene();
    blurScene.add(new THREE.Mesh(quadGeo, blurMat));

    const overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const overlayMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: sourceRT.texture },
        uStrength: { value: 0 },
      },
      vertexShader: BLOOM_VERTEX_SHADER,
      fragmentShader: BLOOM_COMPOSITE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    const overlayScene = new THREE.Scene();
    overlayScene.add(new THREE.Mesh(quadGeo, overlayMat));

    const bloomCam = camera.clone();
    bloomCam.layers.set(OUTLINE_BLOOM_LAYER);
    bloomComposerRef.current = {
      bloomCam,
      sourceRT,
      blurRT,
      blurScene,
      blurCam,
      blurMat,
      overlayScene,
      overlayCam,
      overlayMat,
    };
  }

  const sc = document.createElement('canvas');
  sc.width = 32;
  sc.height = 32;
  const sctx = sc.getContext('2d')!;
  const sgrad = sctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  sgrad.addColorStop(0, 'rgba(255,255,255,1.0)');
  sgrad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  sgrad.addColorStop(1, 'rgba(255,255,255,0.0)');
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 32, 32);
  const spriteTex = new THREE.CanvasTexture(sc);
  spriteTex.colorSpace = THREE.SRGBColorSpace;
  particleSpriteRef.current = spriteTex;

  const stageBgMode = resolveStageBgMode({
    allowDynamicBackground: allowDynamicBackgroundRef.current,
    chartDynamicBackgroundToggle: toggles.dynamicBg,
    disableExtraContent: disableExtraContentRef.current,
    hasAuthoredBg,
    hasCustomAudio,
    selectedTheme: bgThemeRef.current,
    synthScoreId: chart.metadata.synthScoreId,
    songId: songIdRef.current,
  });

  syncStageBgLayer({
    groups,
    chart,
    stageBgMode,
    hasAuthoredBg,
    viewportWidth: w,
    viewportHeight: h,
    useBloom: false,
    allowDynamicLighting: allowDynamicLightingRef.current,
    renderDist: renderDistRef.current,
    particleSprite: particleSpriteRef.current,
    particleFieldRef,
    particleVelRef,
    classicBgRef,
    stageBgControllerRef,
    ultraWallsRef,
    ultraLightPoolRef,
  });

  const timingBarOverlay = createTimingBarOverlay();
  timingBarOverlayRef.current = timingBarOverlay;
  onRegisterJudgeSinkRef?.current?.(timingBarOverlay.push);

  // 预编译主场景、Bloom 与 TimingBar 着色器，避免游玩中途首次遇到新材质时同步阻塞主线程。
  try {
    renderer.compile(scene, camera);
    if (bloomComposerRef.current) {
      const bc = bloomComposerRef.current;
      renderer.compile(bc.blurScene, bc.blurCam);
      renderer.compile(bc.overlayScene, bc.overlayCam);
    }
    renderer.compile(timingBarOverlay.scene, timingBarOverlay.camera);
  } catch {
    /* ignore driver precompile errors; fallback to lazy compile */
  }

  let resizeDisposed = false;
  const applyViewportSize = () => {
    if (resizeDisposed || !rendererRef.current || !cameraRef.current) return;
    const ww = container.clientWidth;
    const hh = container.clientHeight;
    if (ww <= 0 || hh <= 0) return;
    containerRectRef.current = container.getBoundingClientRect();
    const aspect = ww / hh;
    cameraRef.current.aspect = aspect;
    const dd = fitCameraDistance(aspect);
    cameraRef.current.position.set(0, CAMERA_AXIS_Y, dd);
    cameraRef.current.lookAt(0, CAMERA_AXIS_Y, 0);
    cameraRef.current.updateProjectionMatrix();
    rendererRef.current.setPixelRatio(Math.min(window.devicePixelRatio, 1.25) * renderScaleRef.current);
    rendererRef.current.setSize(ww, hh, false);
    if (classicBgRef.current) {
      classicBgRef.current.uResolution.set(ww, hh);
    }
    candMat.resolution.set(ww, hh);
    if (composerRef.current) composerRef.current.setSize(ww, hh);
    if (bloomComposerRef.current) {
      const bc = bloomComposerRef.current;
      const bw = Math.max(1, Math.floor(ww / 2));
      const bh = Math.max(1, Math.floor(hh / 2));
      bc.sourceRT.setSize(bw, bh);
      bc.blurRT.setSize(bw, bh);
      bc.blurMat.uniforms.uDirection.value.set(1 / bw, 0);
      bc.bloomCam.aspect = aspect;
      bc.bloomCam.updateProjectionMatrix();
    }
  };
  resizeRendererRef.current = applyViewportSize;

  const onViewportChanged = () => {
    applyViewportSize();
    requestAnimationFrame(() => {
      if (!resizeDisposed) applyViewportSize();
    });
    window.setTimeout(() => {
      if (!resizeDisposed) applyViewportSize();
    }, 80);
  };
  window.addEventListener('resize', onViewportChanged);
  window.addEventListener('orientationchange', onViewportChanged);
  window.addEventListener('pageshow', onViewportChanged);
  window.addEventListener('focus', onViewportChanged);
  document.addEventListener('visibilitychange', onViewportChanged);

  const frameGate = createFrameGate();
  const loop = () => {
    if (!viewportActiveRef.current || !runningRef.current) {
      runningRef.current = false;
      if (threeLoopActiveRef) threeLoopActiveRef.current = false;
      return;
    }
    animIdRef.current = requestAnimationFrame(loop);
    appFrameTickRef?.current?.();
    if (!frameGate(performance.now(), qualityStore.getSnapshot().maxFps)) return;
    tick();
  };
  startLoopRef.current = () => {
    if (!viewportActiveRef.current || runningRef.current) return;
    cancelAnimationFrame(animIdRef.current);
    runningRef.current = true;
    if (threeLoopActiveRef) threeLoopActiveRef.current = true;
    animIdRef.current = requestAnimationFrame(loop);
  };
  startLoopRef.current();

  lastTickPerfRef.current = performance.now();
  const watchdog = setInterval(() => {
    if (!viewportActiveRef.current) return;
    if (performance.now() - lastTickPerfRef.current > 1000) {
      runningRef.current = false;
      startLoopRef.current();
    }
  }, 400);

  return () => {
    resizeDisposed = true;
    setCanvasCapturer(null);
    setCanvasThumbnailCapturer(null);
    resizeRendererRef.current = () => {};
    cancelAnimationFrame(animIdRef.current);
    clearInterval(watchdog);
    runningRef.current = false;
    if (threeLoopActiveRef) threeLoopActiveRef.current = false;
    window.removeEventListener('resize', onViewportChanged);
    window.removeEventListener('orientationchange', onViewportChanged);
    window.removeEventListener('pageshow', onViewportChanged);
    window.removeEventListener('focus', onViewportChanged);
    document.removeEventListener('visibilitychange', onViewportChanged);
    if (projectorRef) projectorRef.current = null;
    if (gameCanvasRef) gameCanvasRef.current = null;
    resetPlayState();
    if (composerRef.current) {
      composerRef.current.dispose();
      composerRef.current = null;
    }
    if (timingBarOverlayRef.current) {
      onRegisterJudgeSinkRef?.current?.(null);
      timingBarOverlayRef.current.dispose();
      timingBarOverlayRef.current = null;
    }
    if (bloomComposerRef.current) {
      const bc = bloomComposerRef.current;
      bc.sourceRT.dispose();
      bc.blurRT.dispose();
      bc.blurMat.dispose();
      bc.blurScene.children.forEach((c) => {
        if (c instanceof THREE.Mesh) c.geometry.dispose();
      });
      bc.overlayMat.dispose();
      bc.overlayScene.children.forEach((c) => {
        if (c instanceof THREE.Mesh) c.geometry.dispose();
      });
      bloomComposerRef.current = null;
    }
    if (particleFieldRef.current) {
      particleFieldRef.current.removeFromParent();
      particleFieldRef.current.geometry.dispose();
      (particleFieldRef.current.material as THREE.Material).dispose();
      particleFieldRef.current = null;
      particleVelRef.current = null;
    }
    if (classicBgRef.current) {
      classicBgRef.current.mesh.removeFromParent();
      classicBgRef.current.mesh.geometry.dispose();
      (classicBgRef.current.mesh.material as THREE.Material).dispose();
      classicBgRef.current = null;
    }
    if (stageBgControllerRef.current) {
      stageBgControllerRef.current.dispose();
      stageBgControllerRef.current = null;
    }
    shatterSystemsRef.current.forEach((s) => {
      s.points.removeFromParent();
      recycleShatter(s.points);
    });
    shatterSystemsRef.current.length = 0;
    disposeEffectPools();
    ultraLightPoolRef.current.forEach((pl) => {
      pl.removeFromParent();
    });
    ultraLightPoolRef.current = [];
    if (scene.background instanceof THREE.Texture) {
      scene.background.dispose();
    }
    if (particleSpriteRef.current) {
      particleSpriteRef.current.dispose();
      particleSpriteRef.current = null;
    }
    if (songEndTimerRef.current !== null) {
      window.clearTimeout(songEndTimerRef.current);
      songEndTimerRef.current = null;
    }
    renderer.dispose();
    renderer.forceContextLoss();
    scene.clear();
    disposePlacementGrid(placementGridRef.current);
    placementGridRef.current = null;
    disposeSceneGroups(groups);
    if (beatPlaneFillRef.current) {
      beatPlaneFillRef.current.geometry.dispose();
      (beatPlaneFillRef.current.material as THREE.Material).dispose();
      beatPlaneFillRef.current = null;
    }
    if (timePlaneEdgeRef.current) {
      timePlaneEdgeRef.current.geometry.dispose();
      (timePlaneEdgeRef.current.material as THREE.Material).dispose();
      timePlaneEdgeRef.current = null;
    }
    if (timePlaneFillRef.current) {
      timePlaneFillRef.current.geometry.dispose();
      (timePlaneFillRef.current.material as THREE.Material).dispose();
      timePlaneFillRef.current = null;
    }
    if (timePlaneCandidatesRef.current) {
      timePlaneCandidatesRef.current.geometry.dispose();
      (timePlaneCandidatesRef.current.material as THREE.Material).dispose();
      timePlaneCandidatesRef.current = null;
    }
    timePlaneStore.setPreview(null);
    timePlaneStore.setBeat(null);
    disposeSoftShapeTexCache();
    cv.removeEventListener('touchstart', onCanvasTouchStart);
    sceneRef.current = null;
    cameraRef.current = null;
    rendererRef.current = null;
    ultraWallsRef.current = null;
    liveDragStore.clear();
  };
}
