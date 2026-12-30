import { describe, expect, it } from 'vitest';
import { snapToGrid } from '../editorGrid';

describe('snapToGrid', () => {
  it('snaps to the nearest grid point and includes both edges', () => {
    expect(snapToGrid(-2.4, 2.4, 16)).toBe(-2.4);
    expect(snapToGrid(0, 2.4, 16)).toBe(0);
    expect(snapToGrid(2.4, 2.4, 16)).toBe(2.4);
    const step = 4.8 / 16;
    expect(snapToGrid(step * 3.4, 2.4, 16)).toBeCloseTo(step * 3, 6);
  });

  it('clamps out-of-range coordinates to the edges', () => {
    expect(snapToGrid(9, 1.5, 10)).toBe(1.5);
    expect(snapToGrid(-9, 1.5, 10)).toBe(-1.5);
  });

  it('treats non-positive / invalid divisions as a single cell', () => {
    expect(snapToGrid(0.4, 1.5, 0)).toBe(1.5);
    expect(snapToGrid(-0.4, 1.5, 0)).toBe(-1.5);
  });
});
