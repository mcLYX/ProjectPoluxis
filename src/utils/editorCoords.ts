import { NOTE_X_RANGE, NOTE_Y_RANGE, type ChartData } from '../types/game';
import { applyLayerTransform, unapplyLayerTransform } from '../shared/layers';
import { clamp } from './math';

/**
 * 编辑器坐标夹取 —— 判定面范围内**唯一**的权威实现。
 *
 * 此前「坐标 clamp」散在 5 份手写副本里（3D 视口放置 / 2D lite 视口放置与拖拽 /
 * 钢琴卷帘放置·单拖·批量·Y 调整），且分别用 `THREE.MathUtils.clamp`、
 * `Math.max/min`、`utils/math.clamp` 三种写法，存在漂移风险。现全部收敛到这里
 * （连同 `editorRules.sanitizeDslResult` 的 DSL 出口夹取）。
 *
 * 语义：坐标以**显示参考系**为准（= 存储 base + 该音符时刻的图层合成偏移），夹到
 * ±NOTE_X_RANGE / ±NOTE_Y_RANGE。带图层偏移时 base 可合法越界，故一律先换算到
 * 显示坐标再夹、必要时再换回 base。
 *
 * 取整口径见 {@link roundCoord}：全精度，只抹浮点噪声（不再量化到 0.1）。
 */

/**
 * 音符坐标写入前的取整：量化到 **0.001**（3 位小数），不再量化到 0.1。
 *
 * 旧行为 `Math.round(v * 10) / 10` 会把「按吸附列对齐」的落点推离竖线（列宽不是
 * 0.1 的整数倍时最多偏 0.05，肉眼可见地"压线不齐"）；0.001 的误差最多 0.0005
 * 世界单位（约 0.07px），既保住对齐，又避免属性面板的输入框显示一长串小数。
 * 同时它足以抹掉 `0.1 + 0.2` 这类浮点噪声。
 */
export function roundCoord(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** 夹取**显示坐标**到 ±range。 */
export function clampPlane(v: number, range: number): number {
  return clamp(v, -range, range);
}

/** 夹取**显示坐标** X 到 ±NOTE_X_RANGE。 */
export function clampPlaneX(x: number): number {
  return clampPlane(x, NOTE_X_RANGE);
}

/** 夹取**显示坐标** Y 到 ±NOTE_Y_RANGE。 */
export function clampPlaneY(y: number): number {
  return clampPlane(y, NOTE_Y_RANGE);
}

/** 夹取**显示坐标**并换算回存储坐标 base（offset = 该音符时刻图层偏移）。 */
export function clampDisplayToBaseX(displayX: number, offsetX: number): number {
  return clampPlaneX(displayX) - offsetX;
}

/**
 * 2D 俯视编辑器：「吸附列数」→ X 方向列宽（世界单位）。
 * 竖线画在 `-NOTE_X_RANGE + i * step`（i = 0..n-1），即**锚在左边线**。
 */
export function laneStepOf(vlines: number): number {
  return (NOTE_X_RANGE * 2) / Math.max(1, (vlines | 0) - 1);
}

/**
 * 把 X 吸附到 2D 俯视编辑器的竖线上。
 *
 * ⚠️ 必须相对**左边线** `-NOTE_X_RANGE` 取整，不能相对 0：列数为奇数时 (n-1) 是偶数，
 * 左边线恰好落在步长的整数倍上（`-(n-1)/2 * step`），相对 0 取整才碰巧等价；列数为
 * 偶数时左边线在**半格**处（`-k·step - step/2`），相对 0 取整会让落点整体偏半格 ——
 * 也就是「吸附列数为偶数时音符吸到两条竖线中间」的根因。
 */
export function snapLaneX(v: number, vlines: number): number {
  const step = laneStepOf(vlines);
  const min = -NOTE_X_RANGE;
  return min + Math.round((v - min) / step) * step;
}

/** 同 {@link clampDisplayToBaseX}，Y 轴。 */
export function clampDisplayToBaseY(displayY: number, offsetY: number): number {
  return clampPlaneY(displayY) - offsetY;
}

/**
 * 按**屏幕坐标**取反一个坐标分量（用于批量 FlipX/FlipY）。
 *
 * 屏幕 = base + offset，取反后 新屏幕 = −旧屏幕，再反解回 base：
 *   base' = −旧屏幕 − offset = **−base − 2·offset**。
 * 不夹范围（带偏移时 base 可合法越界）。对同一 offset 连续两次取反即还原。
 */
export function flipBaseAlongScreen(base: number, offset: number): number {
  return -base - 2 * offset;
}

/**
 * 放置音符的**拍数精度**（单一真相源）：`App.handlePlaceEditorNote` 把 beat 规整到
 * 3 位小数（0.001 拍），x/y 另按 0.1 规整。编辑器判断「点中已有音符是否属于重复
 * 放置」时必须用同一口径，否则谱面里 0.333… 这类拍与刚要放下的 0.333 会判不相等，
 * 同一拍就会重复落音。
 */
export function normalizePlaceBeat(beat: number): number {
  return Math.round(beat * 1000) / 1000;
}

/* ---------------- 时间平面候选面（3D 编辑器选择阶段） ---------------- */

/** 吸附下拉里「自由」的哨兵值：没有离散节拍网格，也就没有可选平面档位。 */
export const SNAP_FREE_VALUE = 0.01;

/** 是否为「自由」吸附；空值与非正值同样按自由处理（与填充步进的口径一致）。 */
export function isFreeSnap(snap: number | null | undefined): boolean {
  return snap == null || snap <= 0 || Math.abs(snap - SNAP_FREE_VALUE) < 1e-6;
}

/** 一个合法候选平面：拍数、世界 z 深度、相对 z=0 的屏幕尺度。 */
export interface TimePlaneCandidate {
  beat: number;
  z: number;
  scale: number;
}

/**
 * 从当前拍起按吸附步长向外枚举**所有合法**候选平面，直到屏幕尺度低于 `minScale`
 * （太远看不清）或用完 `maxSteps` 档。线框绘制与指针选面共用这一份候选，保证
 * 「画出来的框」恰好就是「能选到的面」。
 */
export function collectTimePlaneCandidates(
  curBeat: number,
  snap: number,
  zOf: (beat: number) => number,
  scaleOf: (z: number) => number,
  minScale: number,
  maxSteps: number,
): TimePlaneCandidate[] {
  const out: TimePlaneCandidate[] = [];
  for (let k = 0; k <= maxSteps; k++) {
    const beat = curBeat + k * snap;
    const z = zOf(beat);
    const scale = scaleOf(z);
    if (scale < minScale) break;
    out.push({ beat, z, scale });
  }
  return out;
}

/** 指针归一化半径 `t0` 落在哪个候选上：取第一个「不比指针更近」的平面；
 *  指针在最外圈之外（t0 ≥ 1）取当前平面，全都比指针近则取最远那个。 */
export function pickTimePlaneTarget(
  candidates: readonly TimePlaneCandidate[],
  t0: number,
): number | null {
  if (candidates.length === 0) return null;
  if (t0 >= 1) return candidates[0].beat;
  for (const c of candidates) {
    if (c.scale <= t0) return c.beat;
  }
  return candidates[candidates.length - 1].beat;
}

/**
 * slide 链里「第一个时间严格晚于 beat」的子节点下标；没有则 -1（应追加到链尾）。
 * 0.001 与 `normalizePlaceBeat` / 放置判据同精度：同拍视为「不晚于」，于是新节点
 * 排在**所有同拍节点之后、第一个更晚节点之前** —— 同拍节点相邻正是直角 slide 的
 * 形状，不能跳过它们。约定 `nodes` 按时间升序（导入与 quick-create 都会自愈排序）。
 */
export function firstSlideNodeLaterThan(
  nodes: ReadonlyArray<{ beat: number }>,
  beat: number,
): number {
  return nodes.findIndex((n) => n.beat > beat + 0.001);
}

/**
 * 在 slide 的 `nodes[at]` 处插入新子节点后，插入点及其后的旧节点整体后移一位。
 * 子节点 id 是**位置派生**的（`head#(index+1)`），因此选中集合里 `head#j`
 * （`j >= at + 1`）必须改写成 `head#(j+1)`，否则会指向被顶走的旧节点。
 */
export function shiftSelectedChildIds(
  ids: readonly string[],
  headId: string,
  at: number,
): string[] {
  const prefix = `${headId}#`;
  return ids.map((id) => {
    if (!id.startsWith(prefix)) return id;
    const j = Number(id.slice(prefix.length));
    return Number.isInteger(j) && j >= at + 1 ? `${prefix}${j + 1}` : id;
  });
}

/**
 * 3D / 2D-lite 编辑器：选中音符**所在拍平面填充**的颜色。
 *
 * 颜色只看拍数的小数部分（整拍 = 0），与图层无关 —— 图层偏移影响的是音符的
 * (x,y) 显示位置与 z 深度，由渲染侧单独处理，不参与配色。
 *
 * 每档取该分母下所有**未被更粗档位占用**的分子：1/8 拍除 1/8、7/8 外还包括
 * 3/8 (0.375)、5/8 (0.625)；2/8、4/8、6/8 已被半拍 / 1/4 拍档先命中。
 * 1/3、1/6 拍在谱面里通常是 0.333 / 0.667 / 0.167 / 0.833 这类截断小数，
 * 不能用精确相等；统一用环形容差（把 [0,1) 视作首尾相接的环），EPS 0.012
 * 既能容纳三位截断（误差 0.0004），又小于相邻档间距的一半，不会混色。
 */
const BEAT_FRAC_EPS = 0.012;
export function beatPlaneColor(beat: number): string {
  if (!Number.isFinite(beat)) return '#ffffff';
  const frac = ((beat % 1) + 1) % 1;
  const near = (v: number): boolean => {
    const d = Math.abs(frac - v);
    return Math.min(d, 1 - d) <= BEAT_FRAC_EPS;
  };
  if (near(0)) return '#ff7f7f';                            // 整拍：水红
  if (near(1 / 2)) return '#00ffff';                        // 半拍：天蓝
  if (near(1 / 3) || near(2 / 3)) return '#ff00ff';         // 1/3 拍：玫红
  if (near(1 / 4) || near(3 / 4)) return '#ffff00';         // 1/4 拍：黄
  if (near(1 / 6) || near(5 / 6)) return '#ff7fff';         // 1/6 拍：粉
  // 1/8 拍：k/8 的奇数分子；偶数分子已在半拍 / 1-4 拍档命中。
  for (let k = 1; k < 8; k += 2) {
    if (near(k / 8)) return '#00ff00';
  }
  return '#ffffff';                                         // 其它：纯白
}

/* ---------------- 多选交互（三个视口共用） ---------------- */

/** 批量拖拽的一个单位（坐标是**存储坐标 base**；beat 保持不变）。 */
export interface MultiDragUnit {
  id: string;
  x: number;
  y: number;
  beat: number;
}

export type MultiHitAction = 'single' | 'toggle-add' | 'grab-multi';

/**
 * 命中已有音符时的决策。多选模式与**工具名、视图模式无关**：切到放置工具或 3D
 * 视图后仍按多选逻辑。quick-create 有独立手势，由各视口提前分流，不进这里。
 * - `grab-multi`：已选中 → 不改集合，建立批量拖拽；「单击取消」留到松手且未移动时。
 * - `toggle-add`：未选中 → toggle 加入集合，本次不拖拽。
 * - `single`：非多选 / 点空白 → 沿用各视口原有的单选或放置分支。
 */
export function resolveMultiHit(hitId: string | null, ids: string[], multiSelect: boolean): MultiHitAction {
  if (!multiSelect || !hitId) return 'single';
  return ids.includes(hitId) ? 'grab-multi' : 'toggle-add';
}

/** 读取选中集合里每个单位的 base 坐标快照（支持 `head#i` 子节点）。
 *  谱面里不存在的 id（悬空选中项）会被忽略。 */
export function collectMultiDragUnits(chart: ChartData, ids: string[]): MultiDragUnit[] {
  if (ids.length === 0) return [];
  const wanted = new Set(ids);
  const out: MultiDragUnit[] = [];
  for (const n of chart.notes) {
    if (wanted.has(n.id)) out.push({ id: n.id, x: n.x, y: n.y, beat: n.beat });
    const nodes = n.nodes ?? [];
    for (let i = 0; i < nodes.length; i++) {
      const cid = `${n.id}#${i + 1}`;
      if (wanted.has(cid)) out.push({ id: cid, x: nodes[i].x, y: nodes[i].y, beat: nodes[i].beat });
    }
  }
  return out;
}

/** 对快照施加**显示坐标空间**的统一增量，逐单位按自身图层偏移反解 base 并钳制。
 *  不提供 `offsetOf` 时按无偏移处理。增量来自被抓住的那个单位，故多选之间的
 *  相对间距保持不变；与俯视 `Editor2DCanvas` 的批量拖动同构。 */
export function shiftMultiDragUnits(
  units: MultiDragUnit[],
  dx: number,
  dy: number,
  offsetOf?: (u: MultiDragUnit) => { x: number; y: number; angle?: number },
): MultiDragUnit[] {
  const scr = { x: 0, y: 0 };
  const base = { x: 0, y: 0 };
  return units.map((u) => {
    const off = offsetOf ? offsetOf(u) : { x: 0, y: 0, angle: 0 };
    applyLayerTransform(u.x, u.y, off, scr);
    unapplyLayerTransform(clampPlaneX(scr.x + dx), clampPlaneY(scr.y + dy), off, base);
    return {
      id: u.id,
      x: roundCoord(base.x),
      y: roundCoord(base.y),
      beat: u.beat,
    };
  });
}
