import { describe, expect, it } from 'vitest';
import {
  boundaryDistance,
  invertScrollDistanceFrom,
  pointerToBeat,
  radialFraction,
  type RadialBeatConfig,
} from '../src/utils/radialBeat';

const base: RadialBeatConfig = {
  w: 1000,
  h: 600,
  vpX: 500,
  vpY: 300,
  anchorBeat: 3.13,
  anchorTimeSec: 1.565,
  anchorScrollDist: 1.565,
  cameraZ: 4.4,
  judgeZ: 0,
  renderDistance: 70,
  unitPerSecond: 36,
  bpm: 120,
  offset: 0,
  speedPoints: [],
  snapStep: 0.25,
};

describe('radialBeat', () => {
  it('computes boundary distance along the pointer direction', () => {
    expect(boundaryDistance(1, 0, 500, 300, 1000, 600)).toBe(500);
    expect(boundaryDistance(0, 1, 500, 300, 1000, 600)).toBe(300);
    expect(radialFraction(750, 300, 500, 300, 1000, 600)).toBeCloseTo(0.5);
  });

  it('returns the exact anchor beat at every screen edge', () => {
    expect(pointerToBeat(1000, 300, base)).toBe(3.13);
    expect(pointerToBeat(0, 300, base)).toBe(3.13);
    expect(pointerToBeat(500, 0, base)).toBe(3.13);
    expect(pointerToBeat(500, 600, base)).toBe(3.13);
  });

  it('maps the vanishing point to the farthest visible beat', () => {
    const beat = pointerToBeat(500, 300, { ...base, snapStep: 0.001 });
    const horizonTime = 1.565 + 70 / 36;
    expect(beat).toBeCloseTo((horizonTime * 120) / 60, 2);
  });

  it('changes faster near the vanishing point than near the edge', () => {
    const nearCenter = pointerToBeat(525, 300, { ...base, snapStep: 0 }) - pointerToBeat(550, 300, { ...base, snapStep: 0 });
    const nearEdge = pointerToBeat(975, 300, { ...base, snapStep: 0 }) - pointerToBeat(1000, 300, { ...base, snapStep: 0 });
    expect(nearCenter).toBeGreaterThan(nearEdge * 10);
  });

  it('snaps selected beats and never goes below anchor', () => {
    const beat = pointerToBeat(700, 300, base);
    expect(beat).toBeGreaterThanOrEqual(base.anchorBeat);
    expect(Math.abs(beat / 0.25 - Math.round(beat / 0.25))).toBeLessThan(1e-6);
  });

  it('inverts scroll distance across speed changes', () => {
    const speedPoints = [{ timeSec: 1, speed: 2 }];
    expect(invertScrollDistanceFrom(0, 0, 3, speedPoints)).toBeCloseTo(2);
    expect(invertScrollDistanceFrom(2.5, 4, 5, speedPoints)).toBeCloseTo(3);
  });
});

