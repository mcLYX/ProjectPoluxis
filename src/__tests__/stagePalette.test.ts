import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyThemeBackgroundGradient,
  createPalette,
  createStageFogUniforms,
  deriveAdaptivePaletteFromBackground,
} from '../renderers/three/stageBg/palette';

const hsl = { h: 0, s: 0, l: 0 };

function hueOf(color: THREE.Color): number {
  color.getHSL(hsl);
  return hsl.h;
}

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
}

describe('stage theme palette', () => {
  it('derives the loop theme from the chart background gradient, not the accent', () => {
    const palette = deriveAdaptivePaletteFromBackground(
      '#7a1f5c',
      '#166b8a',
      '#00ffff',
      createPalette(),
    );

    const backgroundHue = hueOf(new THREE.Color('#7a1f5c'));
    const endHue = hueOf(new THREE.Color('#166b8a'));
    const accentHue = hueOf(new THREE.Color('#00ffff'));

    expect(hueDistance(hueOf(palette.primary), backgroundHue)).toBeLessThan(0.02);
    expect(hueDistance(hueOf(palette.secondary), endHue)).toBeLessThan(0.02);
    expect(hueDistance(hueOf(palette.primary), accentHue)).toBeGreaterThan(0.15);
  });

  it('keeps the fog close to the background while lifting it for visibility', () => {
    const palette = deriveAdaptivePaletteFromBackground(
      '#10254a',
      '#4a1038',
      '#ff0000',
      createPalette(),
    );

    const backgroundHue = hueOf(new THREE.Color('#10254a'));
    palette.fog.getHSL(hsl);
    expect(hueDistance(hsl.h, backgroundHue)).toBeLessThan(0.05);
    expect(hsl.l).toBeGreaterThan(0.08);
  });

  it('scales the theme luminance with the background luminance', () => {
    const dark = deriveAdaptivePaletteFromBackground(
      '#050c1e',
      '#1b072c',
      '#00ffff',
      createPalette(),
    );
    const bright = deriveAdaptivePaletteFromBackground(
      '#dce8f5',
      '#ffffff',
      '#00ffff',
      createPalette(),
    );

    dark.primary.getHSL(hsl);
    const darkPrimaryL = hsl.l;
    dark.fog.getHSL(hsl);
    const darkFogL = hsl.l;

    bright.primary.getHSL(hsl);
    const brightPrimaryL = hsl.l;
    bright.fog.getHSL(hsl);
    const brightFogL = hsl.l;

    expect(brightPrimaryL).toBeGreaterThan(darkPrimaryL + 0.1);
    expect(brightFogL).toBeGreaterThan(darkFogL + 0.04);
  });

  it('copies the chart gradient into the theme sky instead of dimming it', () => {
    const fog = createStageFogUniforms();
    const start = new THREE.Color('#d8d6c0');
    const end = new THREE.Color('#f0eee0');
    applyThemeBackgroundGradient(fog, start, end);

    expect(fog.uFogTop.value.getHexString()).toBe(start.getHexString());
    expect(fog.uFogHorizon.value.getHexString()).toBe(end.getHexString());
    fog.uFogBottom.value.getHSL(hsl);
    expect(hsl.l).toBeGreaterThan(0);
  });

  it('keeps an achromatic background neutral instead of tinting it with accent', () => {
    const palette = deriveAdaptivePaletteFromBackground(
      '#000000',
      '#111111',
      '#ff5a00',
      createPalette(),
    );

    palette.primary.getHSL(hsl);
    expect(hsl.s).toBeLessThan(0.02);
    expect(hsl.l).toBeLessThan(0.3);
    palette.secondary.getHSL(hsl);
    expect(hsl.s).toBeLessThan(0.02);
    palette.fog.getHSL(hsl);
    expect(hsl.s).toBeLessThan(0.02);
    expect(hsl.l).toBeLessThan(0.2);
  });
});
