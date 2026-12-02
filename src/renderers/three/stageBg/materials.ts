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
    float horizonGlow = exp(-pow((uv.y - 0.56) * 2.5, 2.0) - xDist * xDist * 1.35);
    vec3 col = mix(uFogBottom, uFogHorizon, clamp(uv.y * 0.9 + 0.08, 0.0, 1.0));
    col = mix(col, uFogTop, clamp((upperPlume * 0.72 + horizonGlow * 0.34) * uSkyHazeBoost, 0.0, 1.0));
    return col * uFogBrightness;
  }
`;

// ============================================================================
// 1. 2-Triangle Clip-Space Atmospheric Sky Backdrop (Early-Z friendly!)
// ============================================================================

const SKY_VERTEX = /* glsl */ `
  varying vec2 vScreenUv;
  void main() {
    vScreenUv = position.xy * 0.5 + 0.5;
    // Place at far clip plane (z = 0.99999) so hardware Early-Z skips every pixel occluded by buildings!
    gl_Position = vec4(position.xy, 0.99999, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_GLSL}
  varying vec2 vScreenUv;
  void main() {
    vec3 col = evalStageAtmosphere(vScreenUv);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Ultra-cheap 2-triangle atmospheric mist backdrop rendered at far clip depth AFTER
 * opaque foreground silhouettes so hardware Early-Z skips occluded pixels completely.
 */
export function createSkyBackdropMaterial(fog: StageFogUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFogTop: fog.uFogTop,
      uFogHorizon: fog.uFogHorizon,
      uFogBottom: fog.uFogBottom,
      uFogBrightness: fog.uFogBrightness,
      uSkyHazeBoost: fog.uSkyHazeBoost,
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
    float rawA = dot(N, normalize(uLightADir));
    float rawB = dot(N, normalize(uLightBDir));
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

    vec4 mvPos = viewMatrix * worldPos;
    vDepth = max(0.0, -mvPos.z);
    vClipPos = projectionMatrix * mvPos;
    gl_Position = vClipPos;
  }
`;

const OBSIDIAN_FRAGMENT = /* glsl */ `
  ${ATMOSPHERE_GLSL}
  uniform float uFogDensity;
  uniform float uMistWash;

  varying vec3 vLitColor;
  varying float vDepth;
  varying vec4 vClipPos;

  void main() {
    vec2 screenUv = (vClipPos.xy / max(0.0001, vClipPos.w)) * 0.5 + 0.5;
    vec3 sky = evalStageAtmosphere(screenUv);

    // Pure physical exponential distance fog (zero artificial center alpha smudge!)
    float fArg = vDepth * uFogDensity;
    float fogFactor = clamp(1.0 - exp(-fArg * fArg), 0.0, 1.0);
    float blend = clamp(max(fogFactor, uMistWash), 0.0, 1.0);

    vec3 col = mix(vLitColor, sky, blend);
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
  return new THREE.ShaderMaterial({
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
    if (alpha < 0.006) discard;

    gl_FragColor = vec4(uColor * vInstColor * uIntensity, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Ultra-lean translucent accent material for restrained storytelling cues
 * (metallic highway shoulder glints, sparse distant micro-plates, rain threads,
 * solar wind grains, echo rings, sparks). Pure exponential distance mist attenuation.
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
