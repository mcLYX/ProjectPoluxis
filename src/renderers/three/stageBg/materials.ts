import * as THREE from 'three';
import type { StageFogUniforms, StageLightUniforms } from './types';

/**
 * Shared ultra-lean GLSL atmospheric sky-mist gradient evaluated identically by both
 * the 2-triangle Sky Backdrop and every opaque Obsidian Silhouette fragment.
 * Guarantees 100% seamless infinite horizon dissolution with ZERO alpha-blending overdraw.
 */
const ATMOSPHERE_GLSL = /* glsl */ `
  uniform vec3 uFogTop;
  uniform vec3 uFogHorizon;
  uniform vec3 uFogBottom;
  uniform float uFogBrightness;
  uniform float uSkyHazeBoost;

  vec3 evalStageAtmosphere(vec2 uv) {
    float xDist = abs(uv.x - 0.5) * 2.0;
    float upperPlume = smoothstep(0.06, 0.94, uv.y) * (1.0 - xDist * xDist * 0.56);
    float hy = (uv.y - 0.56) * 2.5;
    float horizonGlow = exp(-hy * hy - xDist * xDist * 1.35);
    vec3 col = mix(uFogBottom, uFogHorizon, clamp(uv.y * 0.9 + 0.08, 0.0, 1.0));
    col = mix(col, uFogTop, clamp((upperPlume * 0.72 + horizonGlow * 0.34) * uSkyHazeBoost, 0.0, 1.0));
    return col * uFogBrightness;
  }
`;

/**
 * Analytic single-scattering fog glow from the 4 nearest Note point lights.
 * Evaluated identically in both the far Sky Backdrop (maxDist = infinity) and
 * Obsidian surfaces (maxDist = distance to surface) for 100% seamless depth occlusion.
 */
const FOG_SCATTER_GLSL = /* glsl */ `
  #ifdef USE_NOTE_LIGHTS
  uniform float uFogDensity;
  uniform int uNoteLightCount;
  uniform vec4 uNoteLightPos[8];
  uniform vec4 uNoteLightCol[8];
  uniform vec4 uNoteLightShape[8];
  uniform vec4 uNoteLightEnd[8];

  // Shortest 2D distance from a local XY offset to the hollow note wireframe.
  // shape = (halfSize, cos(-rot), sin(-rot), +/- (1.0 + fogWeight))
  // sign(shape.w): > 0 = Touch circle, < 0 = Tap/Slide box; abs(shape.w) - 1.0 = fog scatter weight (0 at judge plane)
  float evalWireframeDist2D(vec2 deltaXY, vec4 shape) {
    vec2 p = vec2(
      deltaXY.x * shape.y - deltaXY.y * shape.z,
      deltaXY.x * shape.z + deltaXY.y * shape.y
    );
    float halfSz = max(0.2, shape.x);
    if (shape.w > 0.0) {
      return abs(length(p) - halfSz);
    }
    vec2 d = abs(p) - vec2(halfSz);
    float boxSdf = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
    return abs(boxSdf);
  }

  vec3 evalNoteFogScatter(vec3 rayDir, float maxDist) {
    if (uNoteLightCount <= 0) return vec3(0.0);
    vec3 fogGlow = vec3(0.0);
    float densityScale = clamp(uFogDensity * 74.0, 0.55, 1.35);
    for (int i = 0; i < 8; i++) {
      if (i >= uNoteLightCount) break;
      float radius = uNoteLightPos[i].w;
      float intensity = uNoteLightCol[i].a;
      float fogWeight = clamp(abs(uNoteLightShape[i].w) - 1.0, 0.0, 1.0);
      if (radius > 0.01 && intensity > 0.001 && fogWeight > 0.001) {
        if (uNoteLightEnd[i].w > 0.5) {
          vec3 segV = uNoteLightEnd[i].xyz - uNoteLightPos[i].xyz;
          vec3 w0 = cameraPosition - uNoteLightPos[i].xyz;
          float b = dot(rayDir, segV);
          float c = dot(segV, segV);
          float d = dot(rayDir, w0);
          float e = dot(segV, w0);
          float denom = max(1e-4, c - b * b);
          float sN = clamp((e - b * d) / denom, 0.0, 1.0);
          float tN = max(0.0, b * sN - d);
          if (tN > 0.0) {
            vec3 cRay = cameraPosition + rayDir * tN;
            vec3 cSeg = uNoteLightPos[i].xyz + segV * sN;
            float segDist = length(cRay - cSeg);
            float fogRad = mix(1.4, 4.4, fogWeight) * 0.85;
            if (segDist < fogRad && tN < maxDist + fogRad) {
              float perp = segDist / fogRad;
              float scatter = exp(-perp * perp * 3.8) * (1.0 - perp);
              float pathFrac = smoothstep(tN - fogRad * 1.4, tN + fogRad * 0.6, maxDist);
              float farFade = exp(-max(0.0, tN - 95.0) * 0.003);
              fogGlow += uNoteLightCol[i].rgb * (intensity * scatter * pathFrac * fogWeight * farFade * densityScale * 0.12);
            }
          }
        } else {
          vec3 relLight = uNoteLightPos[i].xyz - cameraPosition;
          float tClosest = dot(relLight, rayDir);
          if (tClosest > 0.0) {
            float tPlane = relLight.z / min(-0.05, rayDir.z);
            vec2 hitXY = (rayDir * tPlane - relLight).xy;
            float wireDist = evalWireframeDist2D(hitXY, uNoteLightShape[i]);
            // Subtle Bloom-like mist halo tight around the glowing wireframe border (0 at judge plane)
            float sizeScale = clamp(uNoteLightShape[i].x / 3.84, 0.55, 1.35);
            float fogRad = mix(1.4, 5.2, fogWeight) * sizeScale;
            if (wireDist < fogRad) {
              float perp = wireDist / fogRad;
              float scatter = exp(-perp * perp * 4.2) * (1.0 - perp);
              float pathFrac = smoothstep(tPlane - fogRad * 1.4, tPlane + fogRad * 0.6, maxDist);
              float farFade = exp(-max(0.0, tClosest - 95.0) * 0.003);
              fogGlow += uNoteLightCol[i].rgb * (intensity * scatter * pathFrac * fogWeight * farFade * densityScale * 0.15);
            }
          }
        }
      }
    }
    return fogGlow;
  }
  #endif
`;

// ============================================================================
// 1. 2-Triangle Clip-Space Atmospheric Sky Backdrop (Early-Z friendly!)
// ============================================================================

const SKY_VERTEX = /* glsl */ `
  varying vec2 vScreenUv;
  #ifdef USE_NOTE_LIGHTS
  varying vec3 vWorldDir;
  #endif
  void main() {
    vScreenUv = position.xy * 0.5 + 0.5;
    #ifdef USE_NOTE_LIGHTS
    vec3 viewDir = vec3(
      position.x / max(0.0001, projectionMatrix[0][0]),
      position.y / max(0.0001, projectionMatrix[1][1]),
      -1.0
    );
    vWorldDir = vec3(
      dot(viewMatrix[0].xyz, viewDir),
      dot(viewMatrix[1].xyz, viewDir),
      dot(viewMatrix[2].xyz, viewDir)
    );
    #endif
    // Place at far clip plane (z = 0.99999) so hardware Early-Z skips every pixel occluded by buildings!
    gl_Position = vec4(position.xy, 0.99999, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_GLSL}
  ${FOG_SCATTER_GLSL}
  varying vec2 vScreenUv;
  #ifdef USE_NOTE_LIGHTS
  varying vec3 vWorldDir;
  #endif
  void main() {
    vec3 col = evalStageAtmosphere(vScreenUv);
    #ifdef USE_NOTE_LIGHTS
    vec3 rayDir = normalize(vWorldDir);
    col += evalNoteFogScatter(rayDir, 10000.0);
    #endif
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Ultra-cheap 2-triangle atmospheric mist backdrop rendered at far clip depth AFTER
 * opaque foreground silhouettes so hardware Early-Z skips occluded pixels completely.
 */
export function createSkyBackdropMaterial(
  fog: StageFogUniforms,
  lights: StageLightUniforms,
  useNoteLights = true,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: useNoteLights ? { USE_NOTE_LIGHTS: 1 } : undefined,
    uniforms: {
      uFogTop: fog.uFogTop,
      uFogHorizon: fog.uFogHorizon,
      uFogBottom: fog.uFogBottom,
      uFogBrightness: fog.uFogBrightness,
      uSkyHazeBoost: fog.uSkyHazeBoost,
      uFogDensity: fog.uFogDensity,
      uNoteLightCount: lights.uNoteLightCount,
      uNoteLightPos: lights.uNoteLightPos,
      uNoteLightCol: lights.uNoteLightCol,
      uNoteLightShape: lights.uNoteLightShape,
      uNoteLightEnd: lights.uNoteLightEnd,
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    depthTest: true,
    depthWrite: false,
    transparent: false,
  });
}

// ============================================================================
// 2. Opaque Obsidian Silhouette + Atmospheric Depth Mist Material (Early-Z!)
// ============================================================================

export interface ObsidianMaterialOpts {
  color: THREE.ColorRepresentation;
  /** Subtle optional self-illumination (restrained). */
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  /** Multiplier on tight edge-rim specular catch (default 1.0). */
  rimScale?: number;
  /** Multiplier on subtle facet separation (default 1.0). */
  facetScale?: number;
  /** Optional subtle lower-height upward glow (e.g. molten furnace underlight on basalt). */
  underGlowColor?: THREE.ColorRepresentation;
  underGlowIntensity?: number;
  underGlowHeight?: number;
  /** Side rendering (default FrontSide). */
  side?: THREE.Side;
  /** Compile note dynamic lighting + fog scatter loops (Ultra only). */
  useNoteLights?: boolean;
}

const OBSIDIAN_VERTEX = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uEmissive;
  uniform float uEmissiveIntensity;
  uniform float uRimScale;
  uniform float uFacetScale;
  uniform vec3 uUnderGlowColor;
  uniform float uUnderGlowIntensity;
  uniform float uUnderGlowHeight;

  uniform vec3 uLightADir;
  uniform vec3 uLightAColor;
  uniform vec3 uLightBDir;
  uniform vec3 uLightBColor;
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform float uRimStrength;

  uniform float uObsidianAlbedo;
  uniform float uFacetContrast;
  uniform float uEdgeRim;
  uniform float uRimPower;

  varying vec3 vLitColor;
  varying float vDepth;
  varying vec4 vClipPos;
  #ifdef USE_NOTE_LIGHTS
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  #endif

  void main() {
    vec4 localPos = vec4(position, 1.0);
    vec3 localNormal = normal;
    vec3 instColor = vec3(1.0);

    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      mat3 instMat3 = mat3(instanceMatrix);
      vec3 scaleSq = vec3(
        max(1e-5, dot(instMat3[0], instMat3[0])),
        max(1e-5, dot(instMat3[1], instMat3[1])),
        max(1e-5, dot(instMat3[2], instMat3[2]))
      );
      localNormal = instMat3 * (localNormal / scaleSq);
    #endif

    #ifdef USE_INSTANCING_COLOR
      instColor = instanceColor;
    #endif

    vec4 worldPos = modelMatrix * localPos;
    mat3 worldMat3 = mat3(modelMatrix);
    vec3 wScaleSq = vec3(
      max(1e-5, dot(worldMat3[0], worldMat3[0])),
      max(1e-5, dot(worldMat3[1], worldMat3[1])),
      max(1e-5, dot(worldMat3[2], worldMat3[2]))
    );
    vec3 N = normalize(worldMat3 * (localNormal / wScaleSq));
    vec3 V = normalize(cameraPosition - worldPos.xyz);

    // Near-black obsidian silhouette body (zero soft pastel clay wash!)
    vec3 base = uBaseColor * instColor * uObsidianAlbedo;
    float hemiT = N.y * 0.5 + 0.5;
    vec3 hemi = mix(uHemiGround, uHemiSky, hemiT) * (0.04 + uObsidianAlbedo * 0.22);

    // Restrained planar facet separation (evaluated once per vertex on flat Low-Poly faces!)
    // uLightADir / uLightBDir are pre-normalized on CPU.
    float rawA = dot(N, uLightADir);
    float rawB = dot(N, uLightBDir);
    float fA = max(0.0, rawA);
    float fB = max(0.0, rawB);
    vec3 facet = (uLightAColor * fA + uLightBColor * fB) * (0.14 * uFacetContrast * uFacetScale);

    // Tight hairline grazing rim catch strictly on silhouette bevels
    float fresnel = pow(1.0 - max(0.0, dot(N, V)), max(1.2, uRimPower));
    float rimMaskA = smoothstep(-0.1, 0.85, rawA);
    float rimMaskB = smoothstep(-0.1, 0.85, rawB);
    vec3 rim = (uLightAColor * rimMaskA + uLightBColor * rimMaskB)
      * fresnel * (uRimStrength * uEdgeRim * uRimScale * 0.55);

    // Optional subtle lower-height upward glow (e.g. molten furnace floor reflection)
    float underFactor = (1.0 - smoothstep(0.0, max(0.01, uUnderGlowHeight), position.y))
      * max(0.0, -N.y * 0.35 + 0.65);
    vec3 underGlow = uUnderGlowColor * underFactor * uUnderGlowIntensity * 0.35;

    vLitColor = base + hemi + facet + rim + underGlow + uEmissive * uEmissiveIntensity;
    #ifdef USE_NOTE_LIGHTS
    vWorldPos = worldPos.xyz;
    vWorldNormal = N;
    #endif

    vec4 mvPos = viewMatrix * worldPos;
    vDepth = max(0.0, -mvPos.z);
    vClipPos = projectionMatrix * mvPos;
    gl_Position = vClipPos;
  }
`;

const OBSIDIAN_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_GLSL}
  ${FOG_SCATTER_GLSL}
  uniform float uMistWash;
  #ifndef USE_NOTE_LIGHTS
  uniform float uFogDensity;
  #endif

  varying vec3 vLitColor;
  varying float vDepth;
  varying vec4 vClipPos;
  #ifdef USE_NOTE_LIGHTS
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  #endif

  void main() {
    vec2 screenUv = (vClipPos.xy / max(0.0001, vClipPos.w)) * 0.5 + 0.5;
    vec3 sky = evalStageAtmosphere(screenUv);

    // Pure physical exponential distance fog (zero artificial center alpha smudge!)
    float fArg = vDepth * uFogDensity;
    float fogFactor = clamp(1.0 - exp(-fArg * fArg), 0.0, 1.0);
    float blend = clamp(max(fogFactor, uMistWash), 0.0, 1.0);

    #ifdef USE_NOTE_LIGHTS
    vec3 localGlow = vec3(0.0);
    if (uNoteLightCount > 0 && blend < 0.985) {
      vec3 nrm = normalize(vWorldNormal);
      for (int i = 0; i < 8; i++) {
        if (i >= uNoteLightCount) break;
        float radius = uNoteLightPos[i].w;
        if (radius > 0.01) {
          if (uNoteLightEnd[i].w > 0.5) {
            vec3 segA = uNoteLightPos[i].xyz;
            vec3 segB = uNoteLightEnd[i].xyz;
            float minZ = min(segA.z, segB.z) - radius;
            float maxZ = max(segA.z, segB.z) + radius;
            if (vWorldPos.z >= minZ && vWorldPos.z <= maxZ) {
              vec3 ab = segB - segA;
              float abLenSq = max(1e-4, dot(ab, ab));
              float segT = clamp(dot(vWorldPos - segA, ab) / abLenSq, 0.0, 1.0);
              vec3 closestPt = segA + ab * segT;
              vec3 toLight = closestPt - vWorldPos;
              float wireDist = length(toLight);
              if (wireDist < radius) {
                float falloff = 1.0 - wireDist / radius;
                float atten = falloff * falloff * sqrt(falloff);
                vec3 lDir = toLight / max(0.001, wireDist);
                float ndl = pow(max(0.0, dot(nrm, lDir)), 1.2);
                localGlow += uNoteLightCol[i].rgb * (uNoteLightCol[i].a * atten * ndl * 0.36);
              }
            }
          } else {
            vec3 toLight = uNoteLightPos[i].xyz - vWorldPos;
            if (abs(toLight.z) < radius) {
              float wire2D = evalWireframeDist2D(-toLight.xy, uNoteLightShape[i]);
              float wireDist = sqrt(wire2D * wire2D + toLight.z * toLight.z);
              if (wireDist < radius) {
                float falloff = 1.0 - wireDist / radius;
                float atten = falloff * falloff * sqrt(falloff);
                vec3 lDir = toLight / max(0.001, length(toLight));
                float ndl = pow(max(0.0, dot(nrm, lDir)), 1.2);
                localGlow += uNoteLightCol[i].rgb * (uNoteLightCol[i].a * atten * ndl * 0.36);
              }
            }
          }
        }
      }
    }

    vec3 camToFrag = vWorldPos - cameraPosition;
    float fragDist = max(0.001, length(camToFrag));
    vec3 rayDir = camToFrag / fragDist;
    vec3 fogGlow = evalNoteFogScatter(rayDir, fragDist);

    vec3 col = mix(vLitColor + localGlow, sky, blend) + fogGlow;
    #else
    vec3 col = mix(vLitColor, sky, blend);
    #endif

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * 100% Opaque Obsidian Silhouette + Atmospheric Depth Mist ShaderMaterial.
 * - ZERO `transparent: true`, ZERO `discard` -> full hardware Early-Z culling (massive Intel UHD speedup!)
 * - Per-vertex flat-shaded obsidian lighting -> ultra-lean ~10-instruction fragment shader
 * - Seamless `uMistWash` (0..1) dissolves groups smoothly into the exact sky-mist behind them for act transitions
 */
export function createObsidianMaterial(
  fog: StageFogUniforms,
  lights: StageLightUniforms,
  opts: ObsidianMaterialOpts,
): THREE.ShaderMaterial {
  const useNoteLights = opts.useNoteLights ?? true;
  return new THREE.ShaderMaterial({
    defines: useNoteLights ? { USE_NOTE_LIGHTS: 1 } : undefined,
    uniforms: {
      uBaseColor: { value: new THREE.Color(opts.color) },
      uEmissive: { value: new THREE.Color(opts.emissive ?? 0x000000) },
      uEmissiveIntensity: { value: opts.emissiveIntensity ?? 0.0 },
      uRimScale: { value: opts.rimScale ?? 1.0 },
      uFacetScale: { value: opts.facetScale ?? 1.0 },
      uUnderGlowColor: { value: new THREE.Color(opts.underGlowColor ?? 0x000000) },
      uUnderGlowIntensity: { value: opts.underGlowIntensity ?? 0.0 },
      uUnderGlowHeight: { value: opts.underGlowHeight ?? 0.35 },
      /** 0 = full obsidian visibility, 1 = completely dissolved into atmospheric sky-mist (replaces alpha fade). */
      uMistWash: { value: 0.0 },

      // Shared lighting rig uniforms
      uLightADir: lights.uLightADir,
      uLightAColor: lights.uLightAColor,
      uLightBDir: lights.uLightBDir,
      uLightBColor: lights.uLightBColor,
      uHemiSky: lights.uHemiSky,
      uHemiGround: lights.uHemiGround,
      uRimStrength: lights.uRimStrength,
      uNoteLightCount: lights.uNoteLightCount,
      uNoteLightPos: lights.uNoteLightPos,
      uNoteLightCol: lights.uNoteLightCol,
      uNoteLightShape: lights.uNoteLightShape,
      uNoteLightEnd: lights.uNoteLightEnd,

      // Shared 3-stop atmosphere & real-time tuning uniforms
      uFogTop: fog.uFogTop,
      uFogHorizon: fog.uFogHorizon,
      uFogBottom: fog.uFogBottom,
      uFogDensity: fog.uFogDensity,
      uFogBrightness: fog.uFogBrightness,
      uSkyHazeBoost: fog.uSkyHazeBoost,
      uObsidianAlbedo: fog.uObsidianAlbedo,
      uFacetContrast: fog.uFacetContrast,
      uEdgeRim: fog.uEdgeRim,
      uRimPower: fog.uRimPower,
    },
    vertexShader: OBSIDIAN_VERTEX,
    fragmentShader: OBSIDIAN_FRAGMENT,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: opts.side ?? THREE.FrontSide,
  });
}

// ============================================================================
// 3. Restrained Minimal Accent Material (Highway shoulder glints, rain, sparks)
// ============================================================================

export interface AccentMatteMaterialOpts {
  color: THREE.ColorRepresentation;
  opacity?: number;
  intensity?: number;
  side?: THREE.Side;
  blending?: THREE.Blending;
}

const ACCENT_VERTEX = /* glsl */ `
  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    vec4 localPos = vec4(position, 1.0);
    vInstColor = vec3(1.0);

    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vInstColor = instanceColor;
    #endif

    vec4 mvPos = viewMatrix * modelMatrix * localPos;
    vDepth = max(0.0, -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ACCENT_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uIntensity;
  uniform float uFogDensity;
  uniform float uAccentOpacityMul;

  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    float fArg = vDepth * uFogDensity * 1.1;
    float mistKeep = exp(-fArg * fArg);
    float nearKeep = smoothstep(2.0, 8.0, vDepth);
    float alpha = uOpacity * uAccentOpacityMul * mistKeep * nearKeep;

    gl_FragColor = vec4(uColor * vInstColor * uIntensity, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const RAIN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    vUv = uv;
    vInstColor = vec3(1.0);
    vec4 localPos = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vInstColor = instanceColor;
    #endif
    vec4 mvPos = viewMatrix * modelMatrix * localPos;
    vDepth = max(0.0, -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uIntensity;
  uniform float uFogDensity;
  uniform float uAccentOpacityMul;

  varying vec2 vUv;
  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    float fArg = vDepth * uFogDensity * 1.1;
    float mistKeep = exp(-fArg * fArg);
    // Fade drops as they approach the near wrap boundary, so forward drift
    // never makes a streak pop out in open air.
    float nearFade = smoothstep(16.0, 28.0, vDepth);
    // Procedural head-to-tail gradient. No texture minification means a short
    // streak keeps the same head brightness instead of averaging into the tail.
    float head = pow(1.0 - vUv.y, 1.7);
    float dx = abs(vUv.x - 0.5) * 2.0;
    float core = exp(-dx * dx * 14.0);
    float halo = exp(-dx * dx * 4.0) * 0.3;
    float streak = (core + halo) * head;
    float alpha = streak * uOpacity * uAccentOpacityMul * mistKeep * nearFade;

    gl_FragColor = vec4(uColor * vInstColor * uIntensity, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface RainMaterialOpts {
  color: THREE.ColorRepresentation;
  opacity?: number;
  intensity?: number;
}

/** Procedural soft rain streak, fogged like the rest of the stage. */
export function createRainMaterial(
  fog: StageFogUniforms,
  opts: RainMaterialOpts,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(opts.color) },
      uOpacity: { value: opts.opacity ?? 0.45 },
      uIntensity: { value: opts.intensity ?? 0.9 },
      uFogDensity: fog.uFogDensity,
      uAccentOpacityMul: fog.uAccentOpacityMul,
    },
    vertexShader: RAIN_VERTEX,
    fragmentShader: RAIN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });
}

/**
 * Ultra-lean translucent accent material for restrained storytelling cues
 * (metallic highway shoulder glints, sparse distant micro-plates, solar wind
 * grains, echo rings, sparks). Pure exponential distance mist attenuation.
 */
export function createAccentMatteMaterial(
  fog: StageFogUniforms,
  opts: AccentMatteMaterialOpts,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(opts.color) },
      uOpacity: { value: opts.opacity ?? 0.3 },
      uIntensity: { value: opts.intensity ?? 0.9 },
      uFogDensity: fog.uFogDensity,
      uAccentOpacityMul: fog.uAccentOpacityMul,
    },
    vertexShader: ACCENT_VERTEX,
    fragmentShader: ACCENT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: opts.side ?? THREE.DoubleSide,
    blending: opts.blending ?? THREE.NormalBlending,
  });
}

// ============================================================================
// 4. Faceted Surface + Barycentric Wire Edge (Cinder canyon / basalt / crystal)
// ============================================================================

export interface FacetSurfaceMaterialOpts {
  /** Screen-space edge thickness multiplier (barycentric fwidth). */
  edgeWidth?: number;
  /** Dark fill opacity; lower = more translucent crystal. */
  fillOpacity?: number;
  /** Edge line opacity. */
  edgeOpacity?: number;
  /** Extra grazing-angle rim light. */
  fresnelStrength?: number;
  /** Dissolve the whole material into atmospheric mist with depth. */
  fadeAlphaInFog?: boolean;
  fillColor?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  side?: THREE.Side;
}

const FACET_SURFACE_VERTEX = /* glsl */ `
  attribute vec3 aBary;
  varying vec3 vBary;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    vBary = aBary;
    vInstColor = vec3(1.0);
    vec4 localPos = vec4(position, 1.0);
    vec3 localNormal = normal;

    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNormal = mat3(instanceMatrix) * localNormal;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vInstColor = instanceColor;
    #endif

    vec4 worldPos = modelMatrix * localPos;
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * localNormal);
    vec4 mvPos = viewMatrix * worldPos;
    vDepth = max(0.0, -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FACET_SURFACE_FRAGMENT = /* glsl */ `
  uniform vec3 uFillDark;
  uniform vec3 uFillLit;
  uniform vec3 uEdgeColor;
  uniform vec3 uRimColor;
  uniform float uEdgeWidth;
  uniform float uGlowBoost;
  uniform float uGlobalOpacity;
  uniform float uFresnelStrength;
  uniform float uFadeAlphaInFog;

  uniform vec3 uFogTop;
  uniform vec3 uFogHorizon;
  uniform vec3 uFogBottom;
  uniform float uFogDensity;
  uniform float uFogBrightness;

  varying vec3 vBary;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying vec3 vInstColor;

  void main() {
    vec3 n = normalize(vNormalW);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4) * uFresnelStrength;

    vec3 width = fwidth(vBary) * max(0.35, uEdgeWidth);
    vec3 aa = smoothstep(vec3(0.0), max(width, vec3(0.0001)), vBary);
    float edge = 1.0 - min(min(aa.x, aa.y), aa.z);

    float ndv = max(dot(n, viewDir), 0.0);
    vec3 fill = mix(uFillDark, uFillLit, 0.45 + ndv * 0.25) * vInstColor;
    vec3 col = fill * uGlobalOpacity
      + uEdgeColor * (edge * (0.45 + uGlowBoost * 0.55) + fresnel)
      + uRimColor * fresnel;

    float fogFactor = clamp(1.0 - exp(-pow(max(vDepth, 0.0) * uFogDensity, 2.0)), 0.0, 1.0);
    vec3 atmosphere = mix(uFogBottom, uFogHorizon, 0.58);
    atmosphere = mix(atmosphere, uFogTop, 0.12) * uFogBrightness;
    col = mix(col, atmosphere, fogFactor);

    float alpha = mix(uGlobalOpacity, 0.0, uFadeAlphaInFog * fogFactor);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Dark faceted surface with razor-clean barycentric wire edges, used by the
 * Cinder canyon, basalt monoliths, charcoal chunks and crystal spires.
 */
export function createFacetSurfaceMaterial(
  fog: StageFogUniforms,
  opts: FacetSurfaceMaterialOpts = {},
): THREE.ShaderMaterial {
  const fillColor = new THREE.Color(opts.fillColor ?? '#0b0709');
  const edgeColor = new THREE.Color(opts.edgeColor ?? '#ff6a3d');
  const fade = opts.fadeAlphaInFog ? 1 : 0;

  return new THREE.ShaderMaterial({
    uniforms: {
      uFillDark: { value: fillColor },
      uFillLit: { value: fillColor.clone().lerp(edgeColor, 0.35) },
      uEdgeColor: { value: edgeColor },
      uRimColor: { value: edgeColor.clone() },
      uEdgeWidth: { value: opts.edgeWidth ?? 1.0 },
      uGlowBoost: { value: 1.0 },
      uGlobalOpacity: { value: opts.fillOpacity ?? 0.82 },
      uFresnelStrength: { value: opts.fresnelStrength ?? 0.2 },
      uFadeAlphaInFog: { value: fade },
      uFogTop: fog.uFogTop,
      uFogHorizon: fog.uFogHorizon,
      uFogBottom: fog.uFogBottom,
      uFogDensity: fog.uFogDensity,
      uFogBrightness: fog.uFogBrightness,
    },
    vertexShader: FACET_SURFACE_VERTEX,
    fragmentShader: FACET_SURFACE_FRAGMENT,
    transparent: true,
    depthWrite: fade === 0,
    depthTest: true,
    side: opts.side ?? THREE.FrontSide,
  });
}
