/**
 * 谱面运行时预处理层（CPU 优化）。
 *
 * ## 为什么需要它
 *
 * 两条渲染路径（3D `GameCanvas` / 2D `GameCanvas2D`）原本都**每帧对每个可见音符**
 * 调用一次 `getScrollDistance(note.timeSec, speedPoints)`。该函数对 speedPoints 做
 * 线性扫描，于是每帧开销为 **O(可见音符数 × 变速点数)**；而 `note.timeSec` 在一局内
 * 恒定，结果完全可以只算一次。同理，窗口计算每帧还要再全扫两遍 speedPoints 去求
 * `hasNegativeSpeed` / `minSpeed`。
 *
 * 本模块在谱面进入时一次性完成：
 *  - 解析谱面（notes / events / speedPoints），与 `GameCanvas` 现有 `useMemo` 同构；
 *  - 预计算每个音符与 slide 子节点的滚动距离，写回 `scrollDist`（运行期查表）；
 *  - 为 speedPoints 建立前缀和，使「任意时刻 t 的滚动距离」可 O(log N) 求得；
 *  - 预计算 `hasNegativeSpeed` / `minSpeed` / `totalNotes` / `lastNoteTime` /
 *    `maxSlideSpan`，消除每帧重复扫描。
 *
 * ## 判定等价性（硬红线）
 *
 * 优化只能削减「重复计算」，不能改变任何数值语义：
 *  - `scrollDist` / `globalDist` 由前缀表 `prefixDistanceAt(prefix, ·)` 求得，与
 *    `getScrollDistance(·, speedPoints)` **逐位一致**（该等价由 `buildSpeedPrefix`
 *    的不变式保证：`speedPoints` 已按 timeSec 升序、时刻有限）；
 *  - `totalNotes` / `lastNoteTime` / `maxSlideSpan` 的计算与 `GameCanvas.resetPlayState`
 *    逐行同构。
 * 以上均由 `__tests__/chartRuntime.test.ts` 逐位对拍锁定。
 *
 * ## 缓存策略
 *
 * `WeakMap<ChartData, ChartRuntime>`：纯内存、随谱面对象一起被 GC；
 * 同一谱面重复进入（重试）零成本；**不做任何持久化**。谱面对象变化（切歌 / 编辑器
 * 改动生成新对象）自然失效。
 */
import type { ChartData, ResolvedNote, ResolvedSlideNode } from '../types/game';
import {
  buildSpeedPrefix,
  extractSpeedPoints,
  prefixDistanceAt,
  resolveChart,
  resolveEvents,
  type SpeedPoint,
  type SpeedPrefix,
} from './beatTime';
import {
  buildLayerTree,
  layerSpeedMul,
  layerHasOwnSpeed,
  layerSpeedTimeline,
  layerMinRelSpeed,
  noteLayerIdx,
} from './layers';

/**
 * 预处理后的 slide 子节点：`scrollDist` / `globalDist` 由 `buildChartRuntime`
 * 无条件写入，故收紧为必填（`layerIdx` 仍可选 —— 子节点沿用头节点的图层）。
 */
export type PreparedSlideNode = Omit<ResolvedSlideNode, 'scrollDist' | 'globalDist'> & {
  scrollDist: number;
  globalDist: number;
};

/**
 * 预处理后的音符，即 `ChartRuntime.notes` 的元素类型。
 *
 * 解析层产出的 `ResolvedNote` 把三个距离字段声明为可选，而 `buildChartRuntime`
 * 的预计算循环对每个音符都**无条件**写入它们。这里用窄化类型把该不变式固化
 * 下来，下游即可直接读取，无需 `?? 0` / `?? scrollDist` 之类的兜底。
 */
export type PreparedNote = Omit<
  ResolvedNote,
  'scrollDist' | 'globalDist' | 'layerIdx' | 'resolvedNodes'
> & {
  scrollDist: number;
  globalDist: number;
  layerIdx: number;
  /** 仅 slide 头节点携带（子节点已转为 `PreparedSlideNode`）。 */
  resolvedNodes?: PreparedSlideNode[];
};

/**
 * 单个图层的**滚动距离时间轴**。
 *
 * 流速通道是 Π 相乘：`speed_layer(t) = base(t) × Π(链上各层自身 speed(t)) × Π(speedMul)`。
 * 于是 `S_layer(t) = ∫ speed_layer` —— 各层必须**各自积分**，不能共用一条全局曲线。
 *
 * `base(t)` **只有默认根图层**才有（= 顶层 `chart.events` 的 speed_change，默认根私有，
 * 其它图层不继承）；显式图层的基底恒为常数 1（即距离 = t）。
 *
 * 两种形态（数学等价，后者省掉一条时间轴）：
 *  - `points === null`：`S_layer = mul × (globalBase ? S_global(t) : t)`；
 *  - `points !== null`：`getScrollDistance(t, points)`（base 与常数倍率已并入 points）。
 */
export interface LayerDist {
  /** 静态连乘倍率（无自身变速事件时的缩放系数）。 */
  mul: number;
  /** 是否以**顶层 events** 为基底。仅默认根图层（下标 0）为 true。 */
  globalBase: boolean;
  /** 合并后的变速时间轴；null = 纯静态倍率。 */
  points: SpeedPoint[] | null;
  /** 由 `points` 建立的前缀表（仅当 points 非空时存在；升序由构造点保证）。 */
  prefix: SpeedPrefix | null;
}

export interface ChartRuntime {
  /** 解析并预处理后的音符（按 timeSec 升序；距离字段已必填）。 */
  notes: PreparedNote[];
  events: ReturnType<typeof resolveEvents>;
  speedPoints: SpeedPoint[];
  prefix: SpeedPrefix;
  /** 每个图层节点的滚动距离时间轴（下标与图层树 nodes 对齐；下标 0 = 默认根图层）。 */
  layerDist: LayerDist[];
  /** 每帧各图层「当前时刻」的滚动距离（原地更新，热路径零分配）。
   *  由 `updateLayerCurDist` 填充，长度 = layerDist.length。 */
  layerCurDist: Float64Array;
  /** 动态背景跟随的主流速图层下标（通常为 0；若谱面将主音符与变速放在显式图层如 sv-master 则指向该图层）。 */
  primaryFlowLayerIdx: number;
  /** 谱面是否含**非正**速度（负/零；原窗口逻辑据此退化为全谱遍历）。 */
  hasNegativeSpeed: boolean;
  /** 谱面或任意图层是否包含变速点（无变速点时可跳过中段变速检测）。 */
  hasSpeedChanges: boolean;
  /** min(1, 所有变速点速度)。 */
  minSpeed: number;
  /**
   * 可判定音符总数（`fake` / `noScore` 不计），与 `countPlayableNotes` 同口径。
   *
   * ⚠️ 两类音符的计法**不同**，别按字面以为漏统计了：
   *  - `slide`：子节点留在头节点的 `resolvedNodes` 里 → 头 + `resolvedNodes.length`；
   *  - `tap` / `touch`：子节点在解析阶段已**摊平为独立音符**（`id#n`，字段继承头
   *    节点），各自走一次下面的 `totalNotes++`，故不再单独累加。
   */
  totalNotes: number;
  /** 最后一个音符（含 slide 子节点）的时间。 */
  lastNoteTime: number;
  /** 最长 slide 的首尾时间跨度。 */
  maxSlideSpan: number;
  /** 所有图层流速倍率的最小值（≤1）。渲染距离窗按 `1/minLayerSpeed` 扩宽，
   *  否则慢速图层的可见音符会落在窗外。无图层时恒为 1（窗口不变）。 */
  minLayerSpeed: number;
  /**
   * 每个图层各自按 `note.scrollDist` 升序的下标表（仅 `hasNegativeSpeed` 时构建）。
   *
   * 非正流速下单个全局距离序不够用：各图层的 `S_layer(t)` 尺度不同，同一 z 带
   * 对应不同 `scrollDist` 区间。按层建索引后，渲染可逐层二分出可见区间并合并，
   * 无需整谱扫描。下标与 `layerDist` 对齐。
   */
  notesByLayerDist: Int32Array[] | null;
  /**
   * 各 slide 的 `|S(子节点) - S(头)|` 最大值。用于把「距离窗口」外扩，
   * 保证「头在窗外、子节点在窗内」的 slide 仍被访问（与时间窗口用
   * `maxSlideSpan` 外扩同理，只是换到滚动距离空间）。
   */
  maxSlideScrollSpan: number;
}

/**
 * 求时刻 `timeSec` 的累计滚动距离。
 *
 * 与 `getScrollDistance(timeSec, rt.speedPoints)` 等价（前缀表由升序变速点建立）；
 * 走二分 + O(1) 插值，避免每帧对 speedPoints 做线性扫描。
 */
export function scrollDistanceAt(rt: ChartRuntime, timeSec: number): number {
  return prefixDistanceAt(rt.prefix, timeSec);
}

function speedAtPoints(sp: SpeedPoint[], timeSec: number): number {
  if (timeSec >= 0) {
    // 首个 timeSec > t 的下标（严格小于等于才计入，与原扫描的 `else break` 一致）。
    let lo = 0;
    let hi = sp.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sp[mid].timeSec <= timeSec) lo = mid + 1;
      else hi = mid;
    }
    return lo === 0 ? 1 : sp[lo - 1].speed;
  }
  let s = 1;
  for (let i = 0; i < sp.length; i++) {
    if (sp[i].timeSec <= timeSec) s = sp[i].speed;
    else break;
  }
  return s;
}

/**
 * 时刻 `timeSec` 的**瞬时**变速倍率 = 最后一个 `timeSec <= t` 的变速点的 `speed`（无则 1）。
 *
 * 与调用方原先每帧的线性扫描完全等价：
 *   `for (const p of speedPoints) { if (p.timeSec <= t) s = p.speed; else break; }`
 * `t >= 0` 时走二分 O(log N)（变速点常达数百，SV 谱面收益显著）；
 * `t < 0`（谱面 offset 为负）回退线性扫描，保证与旧行为逐位一致。
 */
export function speedAt(rt: ChartRuntime, timeSec: number): number {
  return speedAtPoints(rt.speedPoints, timeSec);
}

/** 时刻 `timeSec` 主流速图层的瞬时谱面变速倍率（同时兼容全局变速与图层变速）。 */
export function primaryFlowSpeedAt(rt: ChartRuntime, timeSec: number): number {
  const ld = rt.layerDist[rt.primaryFlowLayerIdx];
  if (!ld) return speedAt(rt, timeSec);
  if (ld.points) return speedAtPoints(ld.points, timeSec);
  const base = ld.globalBase ? speedAt(rt, timeSec) : 1;
  return ld.mul === 1 ? base : ld.mul * base;
}

/** 时刻 `timeSec` 主流速图层的累计谱面滚动距离 ∫ chartSpeed(t) dt。 */
export function primaryFlowDistanceAt(rt: ChartRuntime, timeSec: number): number {
  return layerDistAt(rt, rt.primaryFlowLayerIdx, timeSec);
}

/** 构建谱面运行时数据（一次性，成本随谱面规模线性增长）。 */
export function buildChartRuntime(chart: ChartData): ChartRuntime {
  // 下方预计算循环对每个音符（及其 slide 子节点）无条件写入
  // scrollDist / globalDist / layerIdx，故此处一次性窄化为 PreparedNote。
  const notes = resolveChart(chart) as unknown as PreparedNote[];
  const events = resolveEvents(chart);
  // 传已解析的 events，避免 extractSpeedPoints 内部再解析一遍全谱事件。
  const speedPoints = extractSpeedPoints(events);
  const prefix = buildSpeedPrefix(speedPoints);

  /* —— 图层滚动距离时间轴 ——
   * 流速是 Π 相乘：speed_layer(t) = base(t) × Π(链上各层自身 speed(t)) × Π(speedMul)。
   * 因此每个图层要有自己的 `S_layer(t) = ∫ speed_layer`；只有「链上各层都没有自身
   * 变速事件」时才能退化为 `mul × base距离`（常数倍率，数学等价且更省）。
   * base **只有默认根图层**有（顶层 events 是它私有的），显式图层基底恒为 1。
   * 判定时刻恒为 t = timeSec（此时 S_layer(t) − S_layer(t) = 0），不受流速影响。 */
  const layerTree = buildLayerTree(chart);
  const layerDist: LayerDist[] = [];
  let minLayerSpeed = 1;
  for (let li = 0; li < layerTree.nodes.length; li++) {
    const mul = layerSpeedMul(layerTree, li);
    const globalBase = li === 0;
    // 默认根图层恒走 base 路径（无自身轴），避免重复计入顶层 events。
    if (li !== 0 && layerHasOwnSpeed(layerTree, li)) {
      const points = layerSpeedTimeline(layerTree, li, speedPoints);
      layerDist.push({ mul, globalBase, points, prefix: buildSpeedPrefix(points) });
    } else {
      layerDist.push({ mul, globalBase, points: null, prefix: null });
    }
    const rel = layerMinRelSpeed(layerTree, li);
    if (rel > 0 && rel < minLayerSpeed) minLayerSpeed = rel;
  }

  /** 图层 li 在时刻 t 的滚动距离。`layerDist` 与图层树一一对应，下标恒有效。 */
  const distAt = (li: number, t: number): number => {
    const ld = layerDist[li];
    if (ld.prefix) return prefixDistanceAt(ld.prefix, t);
    // 默认根图层 base = 全局时间轴距离 `getScrollDistance(t, speedPoints)`。
    // 前缀表 `prefix` 已按同一语义建好（见 shared/beatTime.buildSpeedPrefix），
    // 故直接用 O(log n) 的等价值，避免每个音符一次 O(变速点数) 线性扫描。
    const base = ld.globalBase ? prefixDistanceAt(prefix, t) : t;
    return ld.mul === 1 ? base : ld.mul * base;
  };

  let hasNegativeSpeed = false;
  let minSpeed = 1;
  for (let i = 0; i < speedPoints.length; i++) {
    const s = speedPoints[i].speed;
    // 零流速同样危险：时间继续走但滚动距离冻结，过去窗会把停在可见区的音符裁掉。
    if (s <= 0) hasNegativeSpeed = true;
    if (s < minSpeed) minSpeed = s;
  }
  /* 图层自身的非正流速同样会让时间窗失效（倒流或冻结），必须降级为全谱遍历。 */
  for (let li = 0; li < layerDist.length; li++) {
    const ld = layerDist[li];
    if (ld.mul <= 0) hasNegativeSpeed = true;
    if (ld.points) {
      for (let pi = 0; pi < ld.points.length; pi++) {
        if (ld.points[pi].speed <= 0) { hasNegativeSpeed = true; break; }
      }
    }
  }

  // 预计算滚动距离：音符与 slide 子节点的 timeSec 在一局内恒定，结果直接写回对象，
  // 运行期从「每帧 O(变速点数) 线性扫描」降为「一次属性读取」。
  // scrollDist = **所属图层**时间轴下的距离（已含图层流速积分）；
  // globalDist = 全局时间轴下的距离，只用于负流速时的距离窗排序。
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const li = noteLayerIdx(layerTree, n);
    n.layerIdx = li;
    // globalDist = 全局时间轴距离。用前缀表 O(log n) 求，等价于原
    // `getScrollDistance(n.timeSec, speedPoints)`（对拍见 __tests__/chartRuntime.test.ts）。
    n.globalDist = prefixDistanceAt(prefix, n.timeSec);
    n.scrollDist = distAt(li, n.timeSec);
    const children = n.resolvedNodes;
    if (children) {
      for (let j = 0; j < children.length; j++) {
        // slide 子节点不带 layerId，沿用头节点的图层。
        children[j].globalDist = prefixDistanceAt(prefix, children[j].timeSec);
        children[j].scrollDist = distAt(li, children[j].timeSec);
      }
    }
  }

  // slide 在滚动距离空间的跨度：用于把逐层距离窗向外扩，避免「头在窗外、子节点
  // 在窗内」的 slide 被漏掉。
  let maxSlideScrollSpan = 0;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const children = n.resolvedNodes;
    if (!children) continue;
    const headDist = n.scrollDist;
    for (let j = 0; j < children.length; j++) {
      const d = Math.abs(children[j].scrollDist - headDist);
      if (d > maxSlideScrollSpan) maxSlideScrollSpan = d;
    }
  }

  /* 负速专用：逐层按 scrollDist 排序。图层数通常 1~4，构建成本 O(Σ n_l log n_l)，
   * 只在进入谱面时做一次。正速谱面不需要，避免无谓的加载开销。 */
  let notesByLayerDist: Int32Array[] | null = null;
  if (hasNegativeSpeed) {
    const buckets: number[][] = layerDist.map(() => []);
    for (let i = 0; i < notes.length; i++) buckets[notes[i].layerIdx].push(i);
    notesByLayerDist = buckets.map((idxs) => {
      const order = Int32Array.from(idxs);
      order.sort((a, b) => notes[a].scrollDist - notes[b].scrollDist);
      return order;
    });
  }

  // 与 GameCanvas.resetPlayState 的预计算逐行同构。
  let totalNotes = 0;
  let lastNoteTime = 0;
  let maxSlideSpan = 0;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    // 假音符 / 不计分音符不计入 totalNotes（与 countPlayableNotes 同口径）；
    // lastNoteTime / maxSlideSpan 仍统计，保证歌曲结束时间与 slide 窗口语义不变。
    const counted = !(n.fake || n.noScore);
    if (counted) totalNotes++; // 头节点计一个
    if (n.type === 'slide') {
      const children = n.resolvedNodes;
      if (children) {
        if (counted) totalNotes += children.length;
        let lastChildT = n.timeSec;
        for (let j = 0; j < children.length; j++) {
          const t = children[j].timeSec;
          if (t > lastChildT) lastChildT = t;
          if (t > lastNoteTime) lastNoteTime = t;
        }
        const span = lastChildT - n.timeSec;
        if (span > maxSlideSpan) maxSlideSpan = span;
      }
    }
    if (n.timeSec > lastNoteTime) lastNoteTime = n.timeSec;
  }

  // 统计各图层的可判定音符数，选出主导流速图层供动态背景同步（兼容根图层 SV 与 sv-master 类显式图层 SV）。
  const layerPlayableCounts = new Int32Array(layerDist.length);
  const layerAllCounts = new Int32Array(layerDist.length);
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const li = n.layerIdx;
    layerAllCounts[li]++;
    if (!(n.fake || n.noScore)) layerPlayableCounts[li]++;
  }
  let primaryFlowLayerIdx = 0;
  let bestCount = layerPlayableCounts[0] ?? 0;
  for (let li = 1; li < layerDist.length; li++) {
    if (layerPlayableCounts[li] > bestCount) {
      bestCount = layerPlayableCounts[li];
      primaryFlowLayerIdx = li;
    }
  }
  if (bestCount === 0) {
    let bestAll = layerAllCounts[0] ?? 0;
    for (let li = 1; li < layerDist.length; li++) {
      if (layerAllCounts[li] > bestAll) {
        bestAll = layerAllCounts[li];
        primaryFlowLayerIdx = li;
      }
    }
    if (bestAll === 0 && speedPoints.length === 0) {
      for (let li = 1; li < layerDist.length; li++) {
        if (layerDist[li].points && layerDist[li].points!.length > 0) {
          primaryFlowLayerIdx = li;
          break;
        }
      }
    }
  }

  const hasSpeedChanges =
    speedPoints.length > 0 ||
    layerDist.some((ld) => Boolean(ld.points && ld.points.length > 0));

  return {
    notes,
    events,
    speedPoints,
    prefix,
    layerDist,
    layerCurDist: new Float64Array(layerDist.length),
    primaryFlowLayerIdx,
    hasNegativeSpeed,
    hasSpeedChanges,
    minSpeed,
    totalNotes,
    lastNoteTime,
    maxSlideSpan,
    minLayerSpeed,
    notesByLayerDist,
    maxSlideScrollSpan,
  };
}

/**
 * 把「各图层当前可见的音符下标」追加到 `out`，返回新的写入数量。
 *
 * 逐层在 `notesByLayerDist[li]` 上二分出 `scrollDist` 区间：
 *   z = -(scrollDist − layerCurDist[li]) × unitPerSecond ∈ [spawnLimit, nearZ]
 * 再按 `stamp` 去重合并。图层通常 1~4，因此复杂度是
 * O(图层数 · log n + 可见音符数)，不再需要整谱扫描。
 *
 * `notesByLayerDist` 为空（正速谱面未建索引）或单位尺度非法时返回 -1，
 * 调用方应按“无法安全窗口化”处理。
 */
export function appendVisibleLayerCandidates(
  rt: ChartRuntime,
  layerCurDist: ArrayLike<number>,
  unitPerSecond: number,
  spawnLimit: number,
  nearZ: number,
  out: Int32Array,
  stamp: Int32Array,
  frame: number,
  startCount: number,
): number {
  const tables = rt.notesByLayerDist;
  if (!tables || unitPerSecond <= 0) return -1;
  const span = rt.maxSlideScrollSpan + 0.5;
  const dLo = -nearZ / unitPerSecond - span;
  const dHi = -spawnLimit / unitPerSecond + span;
  let count = startCount;

  for (let li = 0; li < tables.length; li++) {
    const order: Int32Array = tables[li];
    const cur = layerCurDist[li] ?? 0;
    const loDist = cur + dLo;
    const hiDist = cur + dHi;

    let a = 0;
    let b = order.length;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (rt.notes[order[mid]].scrollDist < loDist) a = mid + 1;
      else b = mid;
    }
    const first = a;
    b = order.length;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (rt.notes[order[mid]].scrollDist <= hiDist) a = mid + 1;
      else b = mid;
    }
    for (let k = first; k < a; k++) {
      const idx = order[k];
      if (stamp[idx] === frame) continue;
      stamp[idx] = frame;
      out[count++] = idx;
    }
  }
  return count;
}

/**
 * 每帧更新各图层「当前时刻」的滚动距离（原地写入 `rt.layerCurDist`，零分配）。
 *
 * 图层数很少（通常 1~4），每帧开销 O(图层数 · log n)，可忽略；无图层 / 各层均
 * 无自身变速事件时只有下标 0 参与，结果与旧的单条全局曲线逐位一致。
 */
export function updateLayerCurDist(rt: ChartRuntime, curTime: number): Float64Array {
  const out = rt.layerCurDist;
  const lds = rt.layerDist;
  const globalNow = prefixDistanceAt(rt.prefix, curTime);
  for (let i = 0; i < lds.length; i++) {
    const ld = lds[i];
    if (ld.prefix) out[i] = prefixDistanceAt(ld.prefix, curTime);
    else {
      // 只有默认根图层以顶层 events 为基底；其余图层基底 = 常数 1（距离 = t）。
      const base = ld.globalBase ? globalNow : curTime;
      out[i] = ld.mul === 1 ? base : ld.mul * base;
    }
  }
  return out;
}

/** 图层 li 在时刻 t 的滚动距离（slide 管道采样等「任意时刻」场景用）。 */
export function layerDistAt(rt: ChartRuntime, li: number, timeSec: number): number {
  const ld = rt.layerDist[li];
  if (ld.prefix) return prefixDistanceAt(ld.prefix, timeSec);
  const base = ld.globalBase ? prefixDistanceAt(rt.prefix, timeSec) : timeSec;
  return ld.mul === 1 ? base : ld.mul * base;
}

/**
 * 谱面运行时缓存：以谱面对象为键的 WeakMap。
 *  - 同一谱面重复进入（重试）直接命中，零重算；
 *  - 谱面对象被替换（切歌 / 编辑器改动）即自然失效；
 *  - 纯内存，随谱面对象回收，不做持久化。
 */
const runtimeCache = new WeakMap<ChartData, ChartRuntime>();

/** 获取（必要时构建）谱面运行时数据。 */
export function getChartRuntime(chart: ChartData): ChartRuntime {
  const hit = runtimeCache.get(chart);
  if (hit) return hit;
  const built = buildChartRuntime(chart);
  runtimeCache.set(chart, built);
  return built;
}
