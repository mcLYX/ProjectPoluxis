import * as THREE from 'three';
import { DEFAULT_STAGE_BG_DEBUG } from './debugStore';
import type { StageFogUniforms, StageLightUniforms, StagePalette } from './types';

const _hsl = { h: 0, s: 0, l: 0 };

export function createPalette(): StagePalette {
  return {
    primary: new THREE.Color('#3ca4c2'),
    secondary: new THREE.Color('#5a6494'),
    highlight: new THREE.Color('#9ad8eb'),
    surface: new THREE.Color('#09131f'),
    dark: new THREE.Color('#04080f'),
    fog: new THREE.Color('#133347'),
  };
}

export function setPaletteHex(
  out: StagePalette,
  p: {
    primary: string;
    secondary: string;
    highlight: string;
    surface: string;
    dark: string;
    fog: string;
  },
): StagePalette {
  out.primary.set(p.primary);
  out.secondary.set(p.secondary);
  out.highlight.set(p.highlight);
  out.surface.set(p.surface);
  out.dark.set(p.dark);
  out.fog.set(p.fog);
  return out;
}

export function copyPalette(src: StagePalette, out: StagePalette): void {
  out.primary.copy(src.primary);
  out.secondary.copy(src.secondary);
  out.highlight.copy(src.highlight);
  out.surface.copy(src.surface);
  out.dark.copy(src.dark);
  out.fog.copy(src.fog);
}

export function lerpPalette(
  a: StagePalette,
  b: StagePalette,
  t: number,
  out: StagePalette,
): void {
  const k = Math.max(0, Math.min(1, t));
  out.primary.copy(a.primary).lerp(b.primary, k);
  out.secondary.copy(a.secondary).lerp(b.secondary, k);
  out.highlight.copy(a.highlight).lerp(b.highlight, k);
  out.surface.copy(a.surface).lerp(b.surface, k);
  out.dark.copy(a.dark).lerp(b.dark, k);
  out.fog.copy(a.fog).lerp(b.fog, k);
}

type ColorInput = string | THREE.Color | undefined;

const _bgStart = new THREE.Color();
const _bgEnd = new THREE.Color();

function readColor(input: ColorInput, out: THREE.Color): boolean {
  if (!input) return false;
  if (typeof input === 'string') out.set(input);
  else out.copy(input);
  return true;
}

/**
 * Derives the looping-theme palette from the chart's own background gradient.
 *
 * The previous version used `accentColor` as the hue source, which made every
 * custom chart inherit the note accent instead of its background atmosphere.
 * Here the gradient start drives primary/surface/fog and the gradient end
 * drives the secondary hue. `accentColor` is only a fallback when a chart has
 * no usable background colors.
 */
export function deriveAdaptivePaletteFromBackground(
  gradStart: ColorInput,
  gradEnd: ColorInput,
  accentHex: string | undefined,
  out: StagePalette,
): StagePalette {
  const fallback = accentHex || '#38bdf8';
  const hasStart = readColor(gradStart, _bgStart);
  const hasEnd = readColor(gradEnd, _bgEnd);

  if (!hasStart) _bgStart.set(fallback);
  if (!hasEnd) _bgEnd.copy(_bgStart);

  _bgStart.getHSL(_hsl);
  const startH = _hsl.h;
  const startRawS = _hsl.s;
  const startS = startRawS < 0.04 ? 0 : Math.max(0.24, Math.min(0.76, startRawS));
  const startL = _hsl.l;

  _bgEnd.getHSL(_hsl);
  let endH = _hsl.h;
  const endRawS = _hsl.s;
  const endS = endRawS < 0.04 ? 0 : Math.max(0.2, Math.min(0.72, endRawS));
  const endL = _hsl.l;
  const isNeutral = startS < 0.04 && endS < 0.04;

  // HSL lightness is enough here: it tracks the perceived amount of light in
  // the two gradient stops without introducing a second color-space model.
  const backgroundTone = Math.max(0, Math.min(1, startL * 0.65 + endL * 0.35));
  const tone = Math.sqrt(backgroundTone);
  const primaryL = Math.min(0.58, 0.3 + tone * 0.26);
  const secondaryL = Math.min(0.44, 0.25 + tone * 0.2);
  const highlightL = Math.min(0.7, 0.46 + tone * 0.23);
  const fogL = Math.min(0.24, 0.14 + tone * 0.1);

  // A coloured one-colour gradient still needs a readable secondary hue.
  // A genuinely grey/black background must stay neutral, not inherit accent.
  if (!isNeutral && Math.abs(endH - startH) < 0.015) endH = (startH + 0.08) % 1;

  if (isNeutral) {
    // Keep a grey/black chart grey/black: no accent hue, and derive the whole
    // monochrome ramp from the background's actual luminance.
    out.primary.setHSL(0, 0, Math.min(0.3, 0.15 + tone * 0.55));
    out.secondary.setHSL(0, 0, Math.min(0.22, 0.09 + tone * 0.45));
    out.highlight.setHSL(0, 0, Math.min(0.4, 0.2 + tone * 0.55));
    out.surface.setHSL(0, 0, Math.min(0.07, 0.035 + tone * 0.2));
    out.dark.setHSL(0, 0, 0.025);
    out.fog.setHSL(0, 0, Math.min(0.16, 0.09 + tone * 0.35));
    out.fog.lerp(_bgStart, 0.5);
    out.fog.lerp(_bgEnd, 0.2);
    return out;
  }

  out.primary.setHSL(startH, startS * 0.78, primaryL);
  out.secondary.setHSL(endH, endS * 0.62, secondaryL);
  out.highlight.setHSL(startH, startS * 0.44, highlightL);

  // Near-black obsidian bodies: background hue, not note accent.
  out.surface.setHSL(startH, Math.min(0.32, startS * 0.4), 0.05 + Math.min(0.07, backgroundTone * 0.1));
  out.dark.setHSL(endH, Math.min(0.3, endS * 0.36), 0.026 + Math.min(0.03, backgroundTone * 0.04));

  // Atmospheric mist keeps the song's background colours, with just enough
  // lift to remain visible behind near-black silhouettes.
  out.fog.setHSL(startH, Math.min(0.46, startS * 0.56), fogL);
  out.fog.lerp(_bgStart, 0.42);
  out.fog.lerp(_bgEnd, 0.24);

  return out;
}

/**
 * Loop themes use the chart's own background field instead of an authored
 * dark atmosphere. Particle-flow renders `radial-gradient(center = end,
 * edge = start)` behind the canvas, so copying the same two colours into the
 * 3D sky makes the background (not the objects) track that actual luminance.
 */
export function applyThemeBackgroundGradient(
  fog: StageFogUniforms,
  chartStart: THREE.Color,
  chartEnd: THREE.Color,
): void {
  fog.uFogTop.value.copy(chartStart);
  fog.uFogHorizon.value.copy(chartEnd);
  fog.uFogBottom.value.copy(chartStart).multiplyScalar(0.55);
}

/**
 * Populates the 3-stop atmospheric sky/mist uniforms cleanly from a mid-horizon mist color
 * and deep lower shadow tone.
 */
export function applyAtmosphereStops(
  fog: StageFogUniforms,
  topHexOrColor: THREE.Color | string,
  horizonColor: THREE.Color,
  bottomColor: THREE.Color,
  density: number,
): void {
  if (typeof topHexOrColor === 'string') {
    fog.uFogTop.value.set(topHexOrColor);
  } else {
    fog.uFogTop.value.copy(topHexOrColor);
  }
  fog.uFogHorizon.value.copy(horizonColor);
  fog.uFogBottom.value.copy(bottomColor);
  fog.uFogDensity.value = density;
}

export function createStageFogUniforms(): StageFogUniforms {
  return {
    uFogTop: { value: new THREE.Color('#20546b') },
    uFogHorizon: { value: new THREE.Color('#0f2a3c') },
    uFogBottom: { value: new THREE.Color('#040a11') },
    uFogDensity: { value: 0.0135 },
    uFogBrightness: { value: DEFAULT_STAGE_BG_DEBUG.fogBrightness },
    uSkyHazeBoost: { value: DEFAULT_STAGE_BG_DEBUG.skyHazeBoost },
    uObsidianAlbedo: { value: DEFAULT_STAGE_BG_DEBUG.obsidianAlbedo },
    uFacetContrast: { value: DEFAULT_STAGE_BG_DEBUG.facetContrast },
    uEdgeRim: { value: DEFAULT_STAGE_BG_DEBUG.edgeRim },
    uRimPower: { value: DEFAULT_STAGE_BG_DEBUG.rimPower },
    uAccentOpacityMul: { value: DEFAULT_STAGE_BG_DEBUG.accentOpacity },
    uStageFogColor: { value: new THREE.Color('#290d0a') },
    uStageFogNear: { value: 42 },
    uStageFogFar: { value: 166 },
    uStageFogStrength: { value: 0.82 },
  };
}

export function createStageLightUniforms(): StageLightUniforms {
  return {
    uLightADir: { value: new THREE.Vector3(-0.68, 0.52, 0.52).normalize() },
    uLightAColor: { value: new THREE.Color('#4eb4d1') },
    uLightBDir: { value: new THREE.Vector3(0.72, 0.34, 0.60).normalize() },
    uLightBColor: { value: new THREE.Color('#3b5a7d') },
    uHemiSky: { value: new THREE.Color('#1c4257') },
    uHemiGround: { value: new THREE.Color('#03070d') },
    uRimStrength: { value: 0.45 },
    uNoteLightPos: {
      value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)),
    },
    uNoteLightCol: {
      value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)),
    },
    uNoteLightShape: {
      value: Array.from({ length: 8 }, () => new THREE.Vector4(3.84, 1, 0, -1)),
    },
    uNoteLightEnd: {
      value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)),
    },
    uNoteLightCount: { value: 0 },
  };
}

/**
 * Blend authored theme accents into the adaptive palette without replacing its
 * background-derived luminance. Used by Cinder presets to tint rims/edges while
 * keeping the chart's own atmospheric field.
 */
export function blendThemeAccents(
  palette: StagePalette,
  primaryHex: string,
  secondaryHex: string,
  amount: number,
): void {
  const k = Math.max(0, Math.min(1, amount));
  const primary = new THREE.Color(primaryHex);
  const secondary = new THREE.Color(secondaryHex);

  palette.primary.lerp(primary, k);
  palette.secondary.lerp(secondary, k);
  palette.highlight.lerp(primary, k * 0.55).lerp(secondary, k * 0.2);
  palette.fog.lerp(primary, k * 0.12);
}

/**
 * Apply the shared exponential depth fog to a standard Three material by
 * patching its compiled shader. `fadeWithFog` is used by additive spark
 * materials, where mixing to black is the correct fade-out.
 */
export function applyStageFog<T extends THREE.Material>(
  material: T,
  fog: StageFogUniforms,
  fadeWithFog = false,
): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFogDensity = fog.uFogDensity;
    shader.uniforms.uFogFade = { value: fadeWithFog ? 1 : 0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vStageFogDepth;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvStageFogDepth = -mvPosition.z;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uFogDensity;\nuniform float uFogFade;\nvarying float vStageFogDepth;',
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float stageFog = clamp(1.0 - exp(-pow(max(vStageFogDepth, 0.0) * uFogDensity, 2.0)), 0.0, 1.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.0), stageFog * uFogFade);`,
      );
  };
  material.customProgramCacheKey = () => `stage-fog-${fadeWithFog ? 1 : 0}`;
  material.needsUpdate = true;
  return material;
}
