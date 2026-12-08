import { describe, it, expect } from 'vitest';
import {
  isDepthInPickRange,
  pickPerspectiveNote,
  resolveEditorViewportTarget,
} from '../editorViewportLogic';
import {
  computeTimePlaneFrameBase,
  pickTimePlaneBeatFromPointer,
} from '../timePlaneLogic';
import { getChartRuntime } from '../../utils/chartRuntime';
import type { ChartData } from '../../types/game';

function makeChart(): ChartData {
  return {
    metadata: {
      title: 'Test',
      artist: 'A',
      bpm: 120,
      offset: 0,
      difficulty: 'Normal',
      noteColor: '#00f0ff',
      bgScheme: { accentColor: '#06b6d4', gradientStart: '#050816', gradientEnd: '#02040c' },
      effectToggles: { bloom: true, dynamicBackground: true, projection: true, gridLines: true },
    },
    notes: [
      { id: 'n1', beat: 1, x: 0, y: 0, type: 'tap', nodes: [] },
      { id: 'n2', beat: 4, x: 1, y: 0.5, type: 'touch', nodes: [] },
    ],
    events: [],
  };
}

describe('editorViewportLogic & timePlaneLogic', () => {
  it('isDepthInPickRange 对 3D 与 2D 透视提供一致的深度拾取范围判定', () => {
    const camZ = 5;
    // scale = 5 / (5 - z) >= 1/16 => depth <= 80 => z >= -75
    expect(isDepthInPickRange(0, camZ)).toBe(true);
    expect(isDepthInPickRange(-70, camZ)).toBe(true);
    expect(isDepthInPickRange(-90, camZ)).toBe(false);
    expect(isDepthInPickRange(5.1, camZ)).toBe(false);
  });

  it('pickPerspectiveNote 使用 isDepthInRange 时可选中 curBeat + 0.5 之后的远端音符', () => {
    const rt = getChartRuntime(makeChart());
    const id = pickPerspectiveNote({
      notes: rt.notes,
      curBeat: 0,
      px: 1,
      py: 0.5,
      placeBeat: null,
      getEffectivePos: (n) => ({ x: n.x, y: n.y }),
      noteDepthAt: (n) => -n.beat * 10,
      pointerAtDepth: (px, py) => ({ x: px, y: py }),
      isDepthInRange: (z) => isDepthInPickRange(z, 5),
    });
    expect(id).toBe('n2');
  });

  it('resolveEditorViewportTarget 统一时间平面内/外落点拍逻辑', () => {
    const chooseOnly = resolveEditorViewportTarget({
      tpEnabled: true,
      tpBeat: null,
      tpPlaneZ: -10,
      tool: 'place-tap',
      playheadBeat: 1,
      pointerAtPlane: () => ({ x: 0, y: 0 }),
    });
    expect(chooseOnly.shouldClearSelectionOnly).toBe(true);

    const inside = resolveEditorViewportTarget({
      tpEnabled: true,
      tpBeat: 3,
      tpPlaneZ: -10,
      tool: 'place-tap',
      playheadBeat: 1,
      pointerAtPlane: () => ({ x: 1, y: 1 }),
    });
    expect(inside.shouldClearSelectionOnly).toBe(false);
    expect(inside.inPlane).toBe(true);
    expect(inside.targetBeat).toBe(3);
    expect(inside.placeBeat).toBe(3);

    const outside = resolveEditorViewportTarget({
      tpEnabled: true,
      tpBeat: 3,
      tpPlaneZ: -10,
      tool: 'place-tap',
      playheadBeat: 1,
      pointerAtPlane: () => ({ x: 10, y: 0 }),
    });
    expect(outside.inPlane).toBe(false);
    expect(outside.targetBeat).toBe(1);
    expect(outside.placeBeat).toBe(1);
  });

  it('computeTimePlaneFrameBase 与 pickTimePlaneBeatFromPointer 一致推算候选平面与选中拍', () => {
    const chart = makeChart();
    const rt = getChartRuntime(chart);
    const frame = computeTimePlaneFrameBase({
      cameraZ: 5,
      rt,
      chart,
      snapSubdivision: 0.5,
      curTime: 0,
      layerCurDist: [0],
      unitPerSecond: 36,
    });
    expect(frame).not.toBeNull();
    expect(frame!.curBeat).toBe(0);
    expect(frame!.candidates.length).toBeGreaterThan(0);
    const picked = pickTimePlaneBeatFromPointer(frame!.candidates, frame!.curBeat, 0, 0);
    expect(typeof picked).toBe('number');
  });
});
