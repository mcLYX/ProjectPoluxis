import * as THREE from 'three';
import { JUDGEMENT_COLORS, JUDGEMENT_THRESHOLDS } from '../../utils/scoring';
import {
  BAR_HEIGHT_PX,
  X_INSET,
  buildTimingBandStops,
  hexToRgb,
  markerT,
  type TimingMarker,
} from '../../components/timingBarShared';

const MAX_HITS = 8;
const HIT_LIFE = 0.7;
const TOP_BACKDROP_HEIGHT_PX = 72;

const BACKDROP_FRAG_SRC = `
varying vec2 vUv;
void main() {
  float y = 1.0 - vUv.y;
  float a = y < 0.5 ? mix(0.55, 0.15, y * 2.0) : mix(0.15, 0.0, (y - 0.5) * 2.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

const VERT_SRC = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SRC = `
varying vec2 vUv;
uniform float uTime;
uniform sampler2D uGradient;
uniform vec4 uHits[${MAX_HITS}];
uniform vec3 uHitColors[${MAX_HITS}];

float hash(float n) { return fract(sin(n) * 43758.5453123); }

float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(i), hash(i + 1.0), f);
}

float fbm(float x) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(x);
    x = x * 2.11 + 13.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  float x = vUv.x;
  float y = 1.0 - vUv.y;
  float t = uTime;

  vec3 base = texture2D(uGradient, vec2(x, 0.5)).rgb;

  float n1 = fbm(x * 3.1 + t * 0.11);
  float n2 = fbm(x * 8.7 - t * 0.23 + 5.7);
  float flow = mix(n1, n2, 0.45);
  flow = smoothstep(0.22, 0.88, flow);
  float sweep = 0.5 + 0.5 * sin(x * 7.5 - t * 0.6);
  float energy = 0.62 + 0.68 * flow * (0.65 + 0.35 * sweep);

  float body = exp(-y * 4.2);
  float hot  = exp(-y * 22.0);
  float rim  = exp(-y * 110.0);
  float haze = exp(-y * 1.6);

  vec3 col = base * (body * 0.70 * energy + haze * 0.12);
  col += vec3(0.90, 0.96, 1.0) * hot * (0.16 + 0.40 * flow);
  col += vec3(1.0) * rim * (0.22 + 0.45 * flow);

  float curtainPos = 0.28 + 0.18 * sin(t * 0.42 + x * 6.5);
  float cq = (y - curtainPos) / 0.30;
  col += base * exp(-cq * cq) * flow * 0.09;

  for (int i = 0; i < ${MAX_HITS}; i++) {
    vec4 rp = uHits[i];
    float age = t - rp.y;
    if (rp.y > 0.0 && age >= 0.0 && age <= ${HIT_LIFE}) {
      float drift = (flow - 0.5) * 0.008;
      float dx = (x + drift) - rp.x;
      float qc = dx / 0.022;
      float qs = dx / 0.055;
      float core = exp(-qc * qc);
      float shoulder = exp(-qs * qs) * (0.65 + 0.55 * flow);
      float vEnv = exp(-y * 3.2);
      float fade = 1.0 - age / ${HIT_LIFE};
      fade = fade * fade;
      vec3 rc = uHitColors[i];
      col += mix(rc, vec3(1.0), 0.55) * core * vEnv * fade * 1.05;
      col += (base * 0.9 + rc * 0.6) * shoulder * vEnv * fade * 0.42;
    }
  }

  col *= 1.0 - smoothstep(0.34, 1.0, y);

  float hf = smoothstep(0.0, ${X_INSET}, x) * (1.0 - smoothstep(${1 - X_INSET}, 1.0, x));
  col *= hf;

  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
}
`;

export interface TimingBarOverlay {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  push: (marker: TimingMarker) => void;
  reset: () => void;
  render: (renderer: THREE.WebGLRenderer, viewportCssHeight: number, showBackdrop?: boolean) => void;
  dispose: () => void;
}

/**
 * 将原 `TimingBarWebGL` 直接合入 Three.js 主 WebGL 上下文的全屏顶部叠加层。
 * 消除第二个 WebGL 上下文与独立 rAF 循环，同时保持与原着色器完全一致的极光条带与命中高光效果。
 */
export function createTimingBarOverlay(): TimingBarOverlay {
  let startMs = performance.now();
  let writeSlot = 0;

  const hits = Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, 0));
  const hitColors = Array.from({ length: MAX_HITS }, () => new THREE.Vector3(0, 0, 0));

  const gradCanvas = document.createElement('canvas');
  gradCanvas.width = 512;
  gradCanvas.height = 1;
  const gradCtx = gradCanvas.getContext('2d');
  const gradTex = new THREE.CanvasTexture(gradCanvas);
  gradTex.colorSpace = THREE.NoColorSpace;
  gradTex.minFilter = THREE.LinearFilter;
  gradTex.magFilter = THREE.LinearFilter;
  gradTex.wrapS = THREE.ClampToEdgeWrapping;
  gradTex.wrapT = THREE.ClampToEdgeWrapping;
  gradTex.generateMipmaps = false;

  let lastBandSig = '';
  const syncGradientTexture = () => {
    if (!gradCtx) return;
    const sig = `${JUDGEMENT_THRESHOLDS.S_PERFECT}|${JUDGEMENT_THRESHOLDS.PERFECT}|${JUDGEMENT_THRESHOLDS.GOOD}`;
    if (sig === lastBandSig) return;
    lastBandSig = sig;
    const stops = buildTimingBandStops(
      JUDGEMENT_THRESHOLDS.S_PERFECT,
      JUDGEMENT_THRESHOLDS.PERFECT,
      JUDGEMENT_THRESHOLDS.GOOD,
    );
    const lg = gradCtx.createLinearGradient(0, 0, 512, 0);
    for (let i = 0; i < stops.length; i++) {
      lg.addColorStop(stops[i][0], stops[i][1]);
    }
    gradCtx.clearRect(0, 0, 512, 1);
    gradCtx.fillStyle = lg;
    gradCtx.fillRect(0, 0, 512, 1);
    gradTex.needsUpdate = true;
  };
  syncGradientTexture();

  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGradient: { value: gradTex },
      uHits: { value: hits },
      uHitColors: { value: hitColors },
    },
    vertexShader: VERT_SRC,
    fragmentShader: FRAG_SRC,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

  const backdropMat = new THREE.ShaderMaterial({
    vertexShader: VERT_SRC,
    fragmentShader: BACKDROP_FRAG_SRC,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NormalBlending,
  });
  const backdropMesh = new THREE.Mesh(geo, backdropMat);
  backdropMesh.frustumCulled = false;
  backdropMesh.renderOrder = 0;
  backdropMesh.matrixAutoUpdate = false;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new THREE.Scene();
  scene.add(backdropMesh);
  scene.add(mesh);

  const push = (marker: TimingMarker): void => {
    const nowSec = (performance.now() - startMs) / 1000;
    const rgb = hexToRgb(JUDGEMENT_COLORS[marker.type]?.hex ?? '#ffffff');
    // 优先找已过期槽位复用，没有则覆盖环形指针槽位，零数组分配。
    let slot = -1;
    for (let i = 0; i < MAX_HITS; i++) {
      const birth = hits[i].y;
      if (birth <= 0 || nowSec - birth > HIT_LIFE + 0.05) {
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      slot = writeSlot;
      writeSlot = (writeSlot + 1) % MAX_HITS;
    }
    hits[slot].set(markerT(marker), nowSec, 0, 0);
    hitColors[slot].set(rgb[0], rgb[1], rgb[2]);
  };

  const reset = (): void => {
    startMs = performance.now();
    writeSlot = 0;
    for (let i = 0; i < MAX_HITS; i++) {
      hits[i].set(0, 0, 0, 0);
      hitColors[i].set(0, 0, 0);
    }
  };

  let lastH = -1;
  const render = (
    renderer: THREE.WebGLRenderer,
    viewportCssHeight: number,
    showBackdrop = true,
  ): void => {
    syncGradientTexture();
    const nowSec = (performance.now() - startMs) / 1000;
    mat.uniforms.uTime.value = nowSec;
    const h = Math.max(1, viewportCssHeight);
    backdropMesh.visible = showBackdrop;
    if (h !== lastH) {
      lastH = h;
      const bFrac = Math.min(1, TOP_BACKDROP_HEIGHT_PX / h);
      backdropMesh.scale.set(1, bFrac, 1);
      backdropMesh.position.set(0, 1 - bFrac, 0);
      backdropMesh.updateMatrix();
      const frac = Math.min(1, BAR_HEIGHT_PX / h);
      mesh.scale.set(1, frac, 1);
      mesh.position.set(0, 1 - frac, 0);
      mesh.updateMatrix();
    }

    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = prevAutoClear;
  };

  const dispose = (): void => {
    geo.dispose();
    backdropMat.dispose();
    mat.dispose();
    gradTex.dispose();
  };

  return { scene, camera, push, reset, render, dispose };
}
