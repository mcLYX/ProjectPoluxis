import type React from 'react';
import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { ChartData } from '../../types/game';
import type { JudgeProjector, StoryboardPointerBridge } from '../../types/storyboard';
import { BLOOM_LAYER, JUDGE_Z } from '../../gameplayConstants';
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
import type { BgThemeId } from '../../stores/themeStore';
import { createStageBgController } from './stageBg/StageBgController';
import { resolveStageBgMode, type StageBgController } from './stageBg/types';

export interface BloomComposerState {
  bloomCam: THREE.PerspectiveCamera;
  bloomRT: THREE.WebGLRenderTarget;
  bloomPass: UnrealBloomPass;
  overlayScene: THREE.Scene;
  overlayCam: THREE.OrthographicCamera;
  overlayMat: THREE.ShaderMaterial;
}

export interface ShatterSystemItem {
  points: THREE.Points;
  velocities: Float32Array;
  startMs: number;
  duration: number;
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
  particleFieldRef: React.MutableRefObject<THREE.Points | null>;
  particleVelRef: React.MutableRefObject<Float32Array | null>;
  particleSpriteRef: React.MutableRefObject<THREE.CanvasTexture | null>;
  stageBgControllerRef: React.MutableRefObject<StageBgController | null>;
  ultraWallsRef: React.MutableRefObject<THREE.Group | null>;
  ultraLightPoolRef: React.MutableRefObject<THREE.PointLight[]>;
  shatterSystemsRef: React.MutableRefObject<ShatterSystemItem[]>;
  selectionGizmoRef: React.MutableRefObject<THREE.Line | null>;
  beatPlaneFillRef: React.MutableRefObject<THREE.Mesh | null>;
  timePlaneEdgeRef: React.MutableRefObject<THREE.Line | null>;
  timePlaneFillRef: React.MutableRefObject<THREE.Mesh | null>;
  timePlaneCandidatesRef: React.MutableRefObject<THREE.LineSegments | null>;
  multiGizmosRef: React.MutableRefObject<THREE.Line[]>;
  planeHintGizmosRef: React.MutableRefObject<THREE.Line[]>;

  antialiasRef: React.MutableRefObject<boolean>;
  renderScaleRef: React.MutableRefObject<number>;
  allowBloomRef: React.MutableRefObject<boolean>;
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
    particleFieldRef,
    particleVelRef,
    particleSpriteRef,
    stageBgControllerRef,
    ultraWallsRef,
    ultraLightPoolRef,
    shatterSystemsRef,
    selectionGizmoRef,
    beatPlaneFillRef,
    timePlaneEdgeRef,
    timePlaneFillRef,
    timePlaneCandidatesRef,
    multiGizmosRef,
    planeHintGizmosRef,
    antialiasRef,
    renderScaleRef,
    allowBloomRef,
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
    tick,
    resetPlayState,
  } = deps;

  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w <= 0 || h <= 0) return () => {};

  const scene = new THREE.Scene();
  sceneRef.current = scene;
  const groups = createSceneGroups();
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
    alpha: true,
    preserveDrawingBuffer: Boolean(hasStoryboard),
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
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
    dynamicBackground: true,
    projection: true,
    gridLines: true,
  };

  const gridColor = new THREE.Color(chart.metadata.bgScheme.accentColor || '#00f0ff');
  const tunnel = new THREE.Group();
  tunnel.name = 'tunnel-grid';
  const dMat = new THREE.LineBasicMaterial({ color: gridColor, transparent: true, opacity: 0.18 });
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
    tunnel.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(cx * 1.8, cy * 1.8, -90),
          new THREE.Vector3(cx, cy, 0),
        ]),
        dMat,
      ),
    );
  });
  tunnel.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-3.8, -2.5, 0),
        new THREE.Vector3(3.8, -2.5, 0),
        new THREE.Vector3(3.8, 2.5, 0),
        new THREE.Vector3(-3.8, 2.5, 0),
        new THREE.Vector3(-3.8, -2.5, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
    ),
  );
  tunnel.visible = toggles.gridLines !== false;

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

  const candGeo = new THREE.BufferGeometry();
  const candVerts = (TIME_PLANE_MAX_STEPS + 1) * TP_RECT_EDGES.length;
  const candPosAttr = new THREE.BufferAttribute(new Float32Array(candVerts * 3), 3);
  const candColAttr = new THREE.BufferAttribute(new Float32Array(candVerts * 3), 3);
  candPosAttr.setUsage(THREE.DynamicDrawUsage);
  candColAttr.setUsage(THREE.DynamicDrawUsage);
  candGeo.setAttribute('position', candPosAttr);
  candGeo.setAttribute('color', candColAttr);
  candGeo.setDrawRange(0, 0);
  const candidates = new THREE.LineSegments(
    candGeo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  candidates.visible = false;
  candidates.renderOrder = 9;
  candidates.frustumCulled = false;
  groups.editor.add(candidates);
  timePlaneCandidatesRef.current = candidates;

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

  const useBloom = allowBloomRef.current && toggles.bloom !== false;
  if (useBloom) {
    scene.background = null;
    camera.layers.enable(BLOOM_LAYER);
    const bloomCam = camera.clone();
    bloomCam.layers.set(BLOOM_LAYER);
    const bloomRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
    });
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.0, 0.7, 0.0);
    const overlayScene = new THREE.Scene();
    const overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const overlayMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    overlayScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), overlayMat));
    bloomComposerRef.current = {
      bloomCam,
      bloomRT,
      bloomPass,
      overlayScene,
      overlayCam,
      overlayMat,
    };
    composerRef.current = null;
  } else {
    scene.background = null;
    bloomComposerRef.current = null;
    composerRef.current = null;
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
    chartDynamicBackgroundToggle: toggles.dynamicBackground,
    disableExtraContent: disableExtraContentRef.current,
    hasAuthoredBg,
    hasCustomAudio,
    selectedTheme: bgThemeRef.current,
    synthScoreId: chart.metadata.synthScoreId,
    songId: songIdRef.current,
  });

  if (stageBgMode.kind === 'particle-flow') {
    stageBgControllerRef.current = null;
    const renderDist = renderDistRef.current;
    const PCOUNT = Math.min(180, Math.max(40, Math.round(renderDist * 1.6)));
    const pos = new Float32Array(PCOUNT * 3);
    const vel = new Float32Array(PCOUNT * 3);
    for (let i = 0; i < PCOUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 7.0;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 4.5;
      pos[i * 3 + 2] = 5 - Math.random() * (renderDist + 5);
      vel[i * 3] = (Math.random() - 0.5) * 0.012;
      vel[i * 3 + 1] = (Math.random() - 0.5) * 0.012;
      vel[i * 3 + 2] = 0;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color(chart.metadata.bgScheme.accentColor || '#00f0ff'),
      size: PARTICLE_DUST_SIZE,
      map: particleSpriteRef.current,
      transparent: true,
      opacity: 0.5,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const field = new THREE.Points(pGeo, pMat);
    field.layers.enable(BLOOM_LAYER);
    groups.fx.add(field);
    particleFieldRef.current = field;
    particleVelRef.current = vel;
  } else if (stageBgMode.kind === 'story' || stageBgMode.kind === 'theme') {
    particleFieldRef.current = null;
    particleVelRef.current = null;
    stageBgControllerRef.current = createStageBgController({
      groups,
      chart,
      mode: stageBgMode,
      allowBloom: useBloom,
      allowDynamicLighting: allowDynamicLightingRef.current,
    });
  } else {
    particleFieldRef.current = null;
    particleVelRef.current = null;
    stageBgControllerRef.current = null;
  }

  const isClassicTunnelBg =
    stageBgMode.kind === 'particle-flow' || stageBgMode.kind === 'none';

  if (allowDynamicLightingRef.current && isClassicTunnelBg) {
    const walls = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1a2440,
      roughness: 0.85,
      metalness: 0.05,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const tunnelLen = renderDistRef.current + 10;
    const roomGeo = new THREE.BoxGeometry(8, 5.5, tunnelLen);
    const room = new THREE.Mesh(roomGeo, wallMat);
    room.position.set(0, 0, -tunnelLen / 2 + 2);
    walls.add(room);
    groups.gameplay.add(walls);
    ultraWallsRef.current = walls;

    groups.lighting.add(new THREE.AmbientLight(0x3a4870, 0.6));

    const lightPool: THREE.PointLight[] = [];
    for (let i = 0; i < 8; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 1800, 1.6);
      pl.position.set(0, 0, -100);
      groups.lighting.add(pl);
      lightPool.push(pl);
    }
    ultraLightPoolRef.current = lightPool;
  } else {
    ultraWallsRef.current = null;
    ultraLightPoolRef.current = [];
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
    if (composerRef.current) composerRef.current.setSize(ww, hh);
    if (bloomComposerRef.current) {
      const bc = bloomComposerRef.current;
      bc.bloomRT.setSize(ww, hh);
      bc.bloomPass.setSize(ww, hh);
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
      return;
    }
    animIdRef.current = requestAnimationFrame(loop);
    if (!frameGate(performance.now(), qualityStore.getSnapshot().maxFps)) return;
    tick();
  };
  startLoopRef.current = () => {
    if (!viewportActiveRef.current || runningRef.current) return;
    cancelAnimationFrame(animIdRef.current);
    runningRef.current = true;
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
    if (bloomComposerRef.current) {
      const bc = bloomComposerRef.current;
      bc.bloomRT.dispose();
      bc.bloomPass.dispose();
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
