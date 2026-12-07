import { describe, expect, it } from 'vitest';
import type { ChartData } from '../../types/game';
import type { StoryboardPointer, StoryboardPointerFilter, StoryboardRawPointer } from '../../types/storyboard';
import {
  applyStylePatch,
  buildChartMeta,
  buildNoteTimeline,
  buildPalette,
  buildSnapshot,
  clampSceneScale,
  computeSafeZone,
  copyCanvas,
  isPointerBlocked,
  isStoryboardCanvas,
  makeBeatConverters,
  resetScene,
  resetStyle,
  resolveStoryboardQuality,
  resolveStoryboardTime,
  sliceNotes,
  syncPointers,
} from '../StoryboardHost';
import { PRESET_VALUES } from '../../stores/qualityStore';
import type { QualityState } from '../../stores/qualityStore';

/** 最小谱面夹具（只填故事板关心的字段）。 */
function mkChart(): ChartData {
  return {
    metadata: {
      title: 'world.execute(me);',
      artist: 'Mili',
      difficulty: 'Hard Lv.12',
      bpm: 130,
      offset: -0.16,
      bgScheme: { gradientStart: '#050c1e', gradientEnd: '#1b072c', accentColor: '#00f0ff' },
      noteColor: '#00f0ff',
      effectToggles: { bloom: true, dynamicBackground: true, particles: true, projection: true, gridLines: true },
    },
    notes: [
      { id: 'b', beat: 8, x: 2.4, y: 1.5, type: 'tap' },
      { id: 'a', beat: 1, x: -2.4, y: -1.5, type: 'slide', fake: true },
      { id: 'c', beat: 4, x: 0, y: 0, type: 'touch', noScore: true },
    ],
  } as unknown as ChartData;
}

/** 把 BPM 130 / offset -0.16 换算成秒的期望值助手。 */
const sec = (beat: number) => -0.16 + (beat * 60) / 130;

describe('buildNoteTimeline', () => {
  it('按秒升序排序，并保留 fake / noScore 标记', () => {
    const tl = buildNoteTimeline(mkChart());
    expect(tl.map((n) => n.t)).toEqual([sec(1), sec(4), sec(8)]);
    expect(tl[0].fake).toBe(true);
    expect(tl[1].noScore).toBe(true);
    expect(tl[2].type).toBe('tap');
  });

  it('空谱面返回空数组（不抛异常）', () => {
    expect(buildNoteTimeline(undefined)).toEqual([]);
    expect(buildNoteTimeline({ metadata: { bpm: 120 }, notes: [] } as unknown as ChartData)).toEqual([]);
  });
});

describe('buildChartMeta', () => {
  it('透传 BPM / offset，并按时间线估算时长与密度', () => {
    const m = buildChartMeta(mkChart());
    expect(m.bpm).toBe(130);
    expect(m.offset).toBe(-0.16);
    expect(m.title).toBe('world.execute(me);');
    expect(m.firstNoteSec).toBeCloseTo(sec(1), 5);
    expect(m.durationSec).toBeCloseTo(sec(8) + 6, 5);
    // fake / noScore 不计入可判定总数：3 个音符里只有 1 个参与。
    expect(m.noteCount).toBe(1);
    expect(m.noteDensity).toBeGreaterThan(0);
  });

  it('缺失谱面时退化为安全默认值', () => {
    const m = buildChartMeta(null);
    expect(m.bpm).toBe(120);
    expect(m.noteCount).toBe(0);
    expect(m.durationSec).toBeGreaterThan(0);
  });
});

describe('makeBeatConverters', () => {
  it('秒 ↔ 拍 往返一致（无变速）', () => {
    const c = makeBeatConverters(buildChartMeta(mkChart()));
    expect(c.timeAtBeat(4)).toBeCloseTo(sec(4), 5);
    expect(c.beatAt(sec(4))).toBeCloseTo(4, 5);
  });

  it('支持 bpmlist 变速（与无变速结果不同且单调）', () => {
    const meta = buildChartMeta(mkChart());
    const flat = makeBeatConverters(meta);
    const var1 = makeBeatConverters({ ...meta, bpmlist: [{ beat: 4, bpm: 260 }] });
    // 变速后 beat 8 的时间应早于匀速（后半段 BPM 翻倍）。
    expect(var1.timeAtBeat(8)).toBeLessThan(flat.timeAtBeat(8));
    expect(var1.timeAtBeat(0)).toBeCloseTo(flat.timeAtBeat(0), 6);
  });
});

describe('sliceNotes', () => {
  const tl = buildNoteTimeline(mkChart());

  it('按闭区间取切片', () => {
    expect(sliceNotes(tl, sec(1), sec(4)).map((n) => n.type)).toEqual(['slide', 'touch']);
    expect(sliceNotes(tl, sec(8) + 1, sec(9))).toEqual([]);
  });

  it('空时间线 / 反区间不抛异常', () => {
    expect(sliceNotes([], 0, 10)).toEqual([]);
    expect(sliceNotes(tl, 10, 0)).toEqual([]);
  });
});

describe('computeSafeZone', () => {
  it('有投影函数时用四角包围盒 + 外扩 margin', () => {
    const project = (x: number, y: number) => ({ sx: 400 + x * 100, sy: 300 - y * 100 });
    const z = computeSafeZone(project, 800, 600, 10);
    expect(z.left).toBe(400 - 240 - 10);
    expect(z.right).toBe(400 + 240 + 10);
    expect(z.top).toBe(300 - 150 - 10);
    expect(z.bottom).toBe(300 + 150 + 10);
    expect(z.width).toBe(z.right - z.left);
    expect(z.height).toBe(z.bottom - z.top);
  });

  it('无投影函数时退回整块画布（与 toScreen 的线性近似一致）', () => {
    const z = computeSafeZone(null, 800, 600, 0);
    expect(z).toMatchObject({ left: 0, top: 0, right: 800, bottom: 600 });
  });

  it('margin 不会把盒子推出画布', () => {
    const z = computeSafeZone(null, 800, 600, 999);
    expect(z.left).toBe(0);
    expect(z.right).toBe(800);
  });
});

describe('resolveStoryboardTime', () => {
  it('音频时钟运行时以它为准（即使播放头已变）', () => {
    expect(resolveStoryboardTime(true, 42.5, 7)).toBe(42.5);
  });

  it('未运行时退回宿主播放头（暂停/编辑器拖动进度条仍跟手）', () => {
    expect(resolveStoryboardTime(false, 42.5, 7)).toBe(7);
  });

  it('playhead 缺失时退到 0（不是 NaN）', () => {
    expect(resolveStoryboardTime(false, 42.5, undefined)).toBe(0);
  });
});

describe('resolveStoryboardQuality', () => {
  const base: QualityState = {
    qualityMode: 'custom',
    customAntialias: true,
    customBloom: true,
    customDynamicBackground: true,
    customDynamicLighting: true,
    customHitEffects: true,
    customRenderScale: 1,
    maxFps: 60,
  };

  it('预设档位回填有效值（standard 不开 bloom）', () => {
    const q = resolveStoryboardQuality({ ...base, qualityMode: 'standard' });
    expect(q.bloom).toBe(PRESET_VALUES.standard.customBloom);
    expect(q.tier).toBe(1);
  });

  it('ultra / low 分别给出高 / 低档', () => {
    expect(resolveStoryboardQuality({ ...base, qualityMode: 'ultra' }).tier).toBe(2);
    expect(resolveStoryboardQuality({ ...base, qualityMode: 'low' }).tier).toBe(0);
  });

  it('自定义档位按开关推导 tier', () => {
    expect(resolveStoryboardQuality({ ...base, qualityMode: 'custom' }).tier).toBe(2);
    expect(
      resolveStoryboardQuality({
        ...base,
        qualityMode: 'custom',
        customBloom: false,
        customDynamicBackground: false,
        customDynamicLighting: false,
        customAntialias: false,
      }).tier,
    ).toBe(0);
  });
});

describe('buildPalette / buildSnapshot', () => {
  it('配色来自谱面 bgScheme 与 noteColor', () => {
    const p = buildPalette(mkChart());
    expect(p.accent).toBe('#00f0ff');
    expect(p.bgStart).toBe('#050c1e');
    expect(p.noteColor).toBe('#00f0ff');
  });

  it('快照补齐归一化字段（judged / progress / scoreFull / judgeWindows）', () => {
    const s = buildSnapshot(
      {
        score: 5_000_000,
        combo: 10,
        maxCombo: 20,
        sPerfectCount: 4,
        perfectCount: 3,
        goodCount: 2,
        missCount: 1,
        perfectEarly: 0,
        perfectLate: 0,
        goodEarly: 0,
        goodLate: 0,
        totalNotes: 20,
        accuracy: 92.5,
        rank: 'S',
      },
      12.5,
      true,
      false,
    );
    expect(s.judged).toBe(10);
    expect(s.progress).toBeCloseTo(0.5, 6);
    expect(s.rank).toBe('S');
    expect(s.scoreFull).toBe(10_000_000);
    expect(s.judgeWindows).toEqual({ sPerfect: 40, perfect: 80, good: 160 });
  });
});

// ============================ §3.7 v3：指针拦截 / 快照 ============================

/** 造一个已填好字段的指针快照（过滤器和故事板看到的是同一批对象）。 */
function mkPointer(id: number, x = 0, y = 0): StoryboardPointer {
  return { id, x, y, sx: 0, sy: 0, down: true, active: true, type: 'touch', blocked: false };
}

describe('isPointerBlocked', () => {
  it('无拦截器 → 放行', () => {
    expect(isPointerBlocked(new Set(), mkPointer(1))).toBe(false);
  });

  it('单个拦截器返回 false → 拦截', () => {
    const f: StoryboardPointerFilter = () => false;
    expect(isPointerBlocked(new Set([f]), mkPointer(1))).toBe(true);
  });

  it('返回 undefined 视为放行（只有显式 false 才拦截）', () => {
    const f = (() => undefined) as unknown as StoryboardPointerFilter;
    expect(isPointerBlocked(new Set([f]), mkPointer(1))).toBe(false);
  });

  it('多个拦截器 AND：任一 false 即拦截', () => {
    const allow: StoryboardPointerFilter = () => true;
    const deny: StoryboardPointerFilter = () => false;
    expect(isPointerBlocked(new Set([allow, deny, allow]), mkPointer(1))).toBe(true);
    expect(isPointerBlocked(new Set([allow, allow]), mkPointer(1))).toBe(false);
  });

  it('拦截器抛异常 → 按放行处理并回调（故事板 bug 不该让玩家打不出音）', () => {
    let notified = 0;
    const boom: StoryboardPointerFilter = () => {
      throw new Error('boom');
    };
    const blocked = isPointerBlocked(new Set([boom]), mkPointer(1), () => {
      notified++;
    });
    expect(blocked).toBe(false);
    expect(notified).toBe(1);
  });

  it('异常拦截器不掩盖后续拦截器的拦截', () => {
    const boom: StoryboardPointerFilter = () => {
      throw new Error('boom');
    };
    const deny: StoryboardPointerFilter = () => false;
    expect(isPointerBlocked(new Set([boom, deny]), mkPointer(1))).toBe(true);
  });
});

describe('syncPointers', () => {
  const raw = (): ReadonlyMap<number, StoryboardRawPointer> =>
    new Map<number, StoryboardRawPointer>([
      [1, { x: -2.4, y: 0, down: true, active: true, type: 'touch' }],
      [2, { x: 2.4, y: 1.5, down: false, active: true, type: 'mouse' }],
    ]);

  it('填充坐标 + 投影，并按拦截器打 blocked 标记', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    const project = (x: number) => ({ sx: x + 10, sy: 20 });
    const deny: StoryboardPointerFilter = (p) => p.id !== 1;
    syncPointers(pool, list, raw(), project, new Set([deny]), () => undefined);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 1, x: -2.4, sx: -2.4 + 10, sy: 20, blocked: true, type: 'touch' });
    expect(list[1]).toMatchObject({ id: 2, x: 2.4, sx: 2.4 + 10, blocked: false, type: 'mouse' });
  });

  it('对象池跨帧复用（同一 id 同一对象，故事板可安全持有）', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    syncPointers(pool, list, raw(), null, new Set(), () => undefined);
    const first = list[0];
    const listRef = list;
    syncPointers(pool, listRef, raw(), null, new Set(), () => undefined);
    expect(listRef[0]).toBe(first);
  });

  it('指针消失后从池中剔除（池不无界增长）', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    syncPointers(pool, list, raw(), null, new Set(), () => undefined);
    expect(pool.size).toBe(2);
    syncPointers(
      pool,
      list,
      new Map<number, StoryboardRawPointer>([[1, { x: 0, y: 0, down: true, active: true, type: 'touch' }]]),
      null,
      new Set(),
      () => undefined,
    );
    expect(pool.size).toBe(1);
    expect(list).toHaveLength(1);
  });

  it('无桥（raw 为空）→ 列表与池都清空', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    syncPointers(pool, list, raw(), null, new Set(), () => undefined);
    syncPointers(pool, list, null, null, new Set(), () => undefined);
    expect(list).toHaveLength(0);
    expect(pool.size).toBe(0);
  });
});

describe('applyStylePatch / resetStyle', () => {
  /** 最小 DOM 替身：只保留 style，够纯函数写入。 */
  const mkEl = () => ({ style: { opacity: '', filter: '', transform: '' } }) as unknown as HTMLElement;

  it('只写白名单里的键，未提供的键不动', () => {
    const el = mkEl();
    el.style.opacity = '0.5';
    applyStylePatch(el, { filter: 'url(#f)' });
    expect(el.style.opacity).toBe('0.5');
    expect(el.style.filter).toBe('url(#f)');
  });

  it('opacity 截断到 0~1，非法键忽略', () => {
    const el = mkEl();
    applyStylePatch(el, { opacity: 5, transform: 123 as unknown as string });
    expect(el.style.opacity).toBe('1');
    expect(el.style.transform).toBe('');
  });

  it('resetStyle 复位为原值（重开局/卸载时由宿主调用）', () => {
    const el = mkEl();
    applyStylePatch(el, { opacity: 0.2, filter: 'blur(4px)', transform: 'scale(2)' });
    expect(el.style.filter).toBe('blur(4px)');
    resetStyle(el);
    expect(el.style).toEqual({ opacity: '1', filter: '', transform: '' });
  });

  it('元素缺失时静默（2D / 未挂载）', () => {
    expect(() => applyStylePatch(null, { opacity: 0 })).not.toThrow();
    expect(() => resetStyle(null)).not.toThrow();
  });
});

describe('copyCanvas（api.scene 快照拷贝）', () => {
  /** 记录调用序列的假 2D 上下文。 */
  const makeCtx = () => {
    const calls: Array<{ op: string; args: unknown[] }> = [];
    const ctx = {
      globalCompositeOperation: 'source-over',
      drawImage: (...a: unknown[]) => {
        calls.push({ op: ctx.globalCompositeOperation, args: a });
      },
    };
    return { calls, ctx: ctx as unknown as CanvasRenderingContext2D };
  };

  it("用 'copy' 合成模式（透明区域也覆盖 → 不会逐帧累积历史）", () => {
    const { ctx, calls } = makeCtx();
    const src = {} as CanvasImageSource;
    copyCanvas(ctx, src, 180, 101);
    expect(calls).toHaveLength(1);
    // 默认 source-over 会让透明像素不覆盖目标 → 上一帧残留
    expect(calls[0].op).toBe('copy');
    expect(calls[0].args).toEqual([src, 0, 0, 180, 101]);
  });

  it('结束后复位为 source-over（不留副作用）', () => {
    const { ctx } = makeCtx();
    copyCanvas(ctx, {} as CanvasImageSource, 10, 10);
    expect(ctx.globalCompositeOperation).toBe('source-over');
  });
});

describe('isStoryboardCanvas（api.scene 自反馈防护）', () => {
  /** 最小 DOM 替身：只需要 contains()。 */
  const makeLayer = (children: unknown[]) => {
    const set = new Set(children);
    return { contains: (c: unknown) => set.has(c) } as unknown as HTMLElement;
  };
  const gameCanvas = { id: 'game' } as unknown as HTMLCanvasElement;
  const sbCanvas = { id: 'storyboard' } as unknown as HTMLCanvasElement;

  it('bg / overlay 层里的画布都判定为故事板自己的', () => {
    const bg = makeLayer([sbCanvas]);
    const overlay = makeLayer([sbCanvas]);
    expect(isStoryboardCanvas(sbCanvas, { bg, overlay })).toBe(true);
  });

  it('游戏画布不在层容器里 → 判定为 false（可以被抓）', () => {
    const bg = makeLayer([sbCanvas]);
    const overlay = makeLayer([]);
    expect(isStoryboardCanvas(gameCanvas, { bg, overlay })).toBe(false);
  });

  it('缺 layers（宿主未提供）时不误判', () => {
    expect(isStoryboardCanvas(sbCanvas, undefined)).toBe(false);
    expect(isStoryboardCanvas(null, { bg: null, overlay: null })).toBe(false);
  });
});

describe('syncPointers / 判定拦截时序', () => {
  it('被拦截的指针仍留在快照里（故事板要画反馈），只是 blocked=true', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    const raw = new Map<number, StoryboardRawPointer>([
      [1, { x: 0.5, y: 0.2, down: true, active: true, type: 'touch' }],
    ]);
    const filters = new Set<StoryboardPointerFilter>([() => false]); // 一律拦
    const out = syncPointers(pool, list, raw, null, filters, () => undefined);
    expect(out).toHaveLength(1);
    expect(out[0].blocked).toBe(true);   // 标记了
    expect(out[0].down).toBe(true);      // 但没被剔除（观测侧仍可见）
  });

  it('过滤器抛异常按「放行」处理（故事板 bug 不该让玩家打不出音）', () => {
    const pool = new Map<number, StoryboardPointer>();
    const list: StoryboardPointer[] = [];
    const raw = new Map<number, StoryboardRawPointer>([
      [1, { x: 0, y: 0, down: true, active: true, type: 'touch' }],
    ]);
    let warned = 0;
    const filters = new Set<StoryboardPointerFilter>([
      () => {
        throw new Error('boom');
      },
    ]);
    const out = syncPointers(pool, list, raw, null, filters, () => {
      warned++;
    });
    expect(out[0].blocked).toBe(false);
    expect(warned).toBe(1);
  });
});

describe('clampSceneScale / resetScene', () => {
  it('默认 1/6（≈ prpr 的 SceneColor 分辨率）', () => {
    expect(clampSceneScale(Number.NaN)).toBeCloseTo(1 / 6, 6);
  });

  it('夹到 0.05~1（再小没有足够像素表达块量化）', () => {
    expect(clampSceneScale(0.001)).toBe(0.05);
    expect(clampSceneScale(-1)).toBe(0.05);
    expect(clampSceneScale(4)).toBe(1);
    expect(clampSceneScale(0.25)).toBe(0.25);
  });

  it('resetScene 关掉复制并丢弃画布（否则卸载后仍每帧做 GPU 拷贝）', () => {
    const scene = {
      canvas: null as HTMLCanvasElement | null,
      width: 64,
      height: 32,
      scale: 0.5,
      enabled: true,
    };
    resetScene(scene);
    expect(scene.enabled).toBe(false);
    expect(scene.canvas).toBeNull();
    expect(scene.width).toBe(0);
    expect(scene.height).toBe(0);
  });
});
