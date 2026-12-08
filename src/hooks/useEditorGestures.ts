import type { JudgementType } from '../types/game';
import type { PreparedNote } from '../utils/chartRuntime';
import {
  clampPlaneX, clampPlaneY, normalizePlaceBeat, roundCoord,
  resolveMultiHit, collectMultiDragUnits,
} from '../utils/editorCoords';
import { globalAudio } from '../audio/AudioManager';
import { applyJudgeOffset } from '../utils/judgeOffset';
import { playheadStore } from '../stores/playheadStore';
import { selectionStore } from '../stores/selectionStore';
import { timePlaneStore } from '../stores/timePlaneStore';
// tap 命中检索 + 选中（方案二重叠合并）已下沉 shared/tapJudge，环境面在此注入。
import { judgeTapCore, tapJudgeDeps } from '../systems/tapJudge';
import type { JudgeSystemContext } from './judgeContext';

/** commitJudgement 的函数签名（与 useJudgeSystem 返回值一致）。 */
export type CommitJudgementFn = (note: PreparedNote, j: JudgementType, dtMs: number) => void;

/** 判定面 / 时间平面矩形的半宽半高（世界单位，与 3D 场景 ±3.8/±2.5 一致）。 */
const PLANE_HALF_X = 3.8;
const PLANE_HALF_Y = 2.5;

/**
 * 迁出 GameCanvas 的 `handlePointerInteraction`：编辑器模式下的放置/选择，以及玩法模式下的 tap 命中判定。
 * 实现依赖经 ctx 注入；commitJudgement 由 useJudgeSystem 提供。
 *
 * 编辑器语义（3D）：
 * - 命中与拖拽都在**音符自身深度 z 的平面**上比较坐标（ctx.pointerAtDepth），
 *   而不是一律投影到 z=0 判定面 —— 否则远处音符的画面位置与命中位置会错位。
 * - 音符合成后 (x,y) 已含图层偏移（ctx.getEffectivePos），z 也按所属图层时间轴算
 *   （ctx.noteDepthAt），两者口径一致。
 * - **防重复放置**：放置工具先算「若放置，新音符落在哪一拍」（与 App 的放置函数
 *   同取 playheadStore、同用 3 位小数精度）；若点击位置正好有一个**同拍**音符，
 *   就改为选中/拖动它，否则才落新音符。判据是「待放置拍 vs 被点中音符的拍」，
 *   **不是**「播放时间 vs 音符时间」—— 后者要求音符正好在判定面，实际几乎不成立。
 */
export const useEditorGestures = (ctx: JudgeSystemContext, commitJudgement: CommitJudgementFn) => {
  /* getEffectivePos 在 JudgeSystemContext 上是可选的（2D/Lite 无图层）；这里补旧行为兜底。 */
  const effectivePos = (n: PreparedNote): { x: number; y: number } =>
    ctx.getEffectivePos ? ctx.getEffectivePos(n) : { x: n.x, y: n.y };
  /**
   * 编辑器命中：返回最近的音符/子节点 id，没有则 null。
   * `placeBeat !== null` = 放置工具，只接受与待放置拍相同的候选；
   * `null` = 选择工具，沿用 `[curBeat-0.1, curBeat+0.5]` 时间窗。
   */
  const pickNote = (px: number, py: number, curTime: number, placeBeat: number | null): string | null => {
    const notes = ctx.resolvedRef.current;
    const curBeat = ctx.chartTimeToBeat(curTime);
    let clickedId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const n of notes) {
      // 图层偏移：编辑器选择同样针对「合成后」位置（slide 子节点沿用头节点图层）。
      const ep = effectivePos(n);
      const candidates: Array<{
        id: string; x: number; y: number; beat: number; timeSec: number; r: number;
      }> = n.type === 'slide'
        ? [
            { id: n.id, x: ep.x, y: ep.y, beat: n.beat, timeSec: n.timeSec, r: 0.7 },
            ...(n.resolvedNodes ?? []).map((sn, i) => {
              const sep = effectivePos({ ...n, x: sn.x, y: sn.y });
              return {
                id: `${n.id}#${i + 1}`,
                x: sep.x, y: sep.y, beat: sn.beat, timeSec: sn.timeSec, r: 0.7,
              };
            }),
          ]
        : [{
            id: n.id, x: ep.x, y: ep.y, beat: n.beat, timeSec: n.timeSec,
            r: n.type === 'tap' ? 0.85 : 0.65,
          }];

      for (const c of candidates) {
        const planeZ = ctx.noteDepthAt(n, c.timeSec);
        if (placeBeat !== null) {
          // 两边都按放置函数的 3 位小数口径规整后比较，避免 0.333… / 0.333 判不等。
          if (Math.abs(normalizePlaceBeat(c.beat) - placeBeat) > 1e-9) continue;
        } else if (
          c.beat < curBeat - 0.1 ||
          (ctx.isDepthInPickRange ? !ctx.isDepthInPickRange(planeZ) : c.beat > curBeat + 0.5)
        ) {
          // 选择工具：不误选已过去的音符；最远范围与时间平面选择模式的最远平面保持一致。
          continue;
        }
        // 把「z=0 判定面上的指针」沿相机射线重映射到该音符所在平面，得到
        // 画面上真正与指针对齐的世界坐标，再与音符合成后位置比较。
        const atNotePlane = ctx.pointerAtDepth(px, py, planeZ);
        const d = Math.hypot(atNotePlane.x - c.x, atNotePlane.y - c.y);
        if (d < c.r && d < bestDist) { clickedId = c.id; bestDist = d; }
      }
    }
    return clickedId;
  };

  /**
   * `pointerId` 为可选：透传后由**玩法分支自己**查 `ctx.isPointerBlocked` 收口
   * （故事板判定拦截，§3.7 v3）。收口点选在这里而不是调用处的原因：判定入口只有
   * 这一条，集中在判定层可避免"漏一处就能打出音"；编辑器分支天然不受影响。
   */
  const handlePointerInteraction = (px: number, py: number, pointerId?: number): void => {
    if (ctx.isEditorModeRef.current) {
      const tool = ctx.activeToolRef.current;
      const placing = tool === 'place-tap' || tool === 'place-touch' || tool === 'place-slide';
      // Read time from the audio clock when playing (same source as tick),
      // fall back to gameTimeRef when paused/editor scrubbing. Must NOT rely
      // solely on gameTimeRef because React.memo skips gameTime prop updates
      // during playback → ref stays stale → selection would target wrong beat.
      const curTime = (ctx.isPlayingRef.current && !ctx.isPausedRef.current)
        ? globalAudio.getCurrentTime()
        : ctx.gameTimeRef.current;

      /* 时间平面选择模式（仅 3D 编辑器 + 放置工具）：
       * - 选择阶段（beat === null）：点击/抬起只确定平面，不选中音符、不放置。
       *   平面本身由 GameCanvas 的 tick 按指针位置实时计算并绘制。
       * - 放置阶段（beat !== null）：落点拍 = 所选平面拍（时间轴已滚过则回落到
       *   当前拍），指针 xy 还要重映射到该平面的深度。 */
      const tp = timePlaneStore.getSnapshot();
      /* 时间平面模式（3D 编辑器；快速制谱完全不受影响）：
       * - 选择阶段（beat === null）：点击/抬起只确定平面，不选中、不放置。
       * - 之后指针落在**所选平面的投影矩形内**时按平面拍处理（优先选/放到该平面），
       *   落在框外则沿用当前时间平面。 */
      const tpActive = tp.enabled && tool !== 'quick-create';
      if (tpActive && tp.beat === null) {
        /* 选择阶段只确定平面：顺手清掉可能残留的拖拽 / 批量拖拽状态，
         * 否则已选中的音符会跟着这次点击被拖动。 */
        ctx.multiDragUnitsRef.current = null;
        ctx.multiDragGrabIdRef.current = null;
        ctx.isDraggingRef.current = false;
        return;
      }

      // 待放置拍：与 App.handlePlaceEditorNoteFromViewport / handlePlaceEditorNote
      // 同一精度（0.001 拍）。
      const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
      // 指针是否在所选平面内：把判定面上的指针重映射到该平面深度后比较矩形范围。
      let inPlane = false;
      if (tpActive && tp.beat !== null) {
        /* 平面若已被时间轴滚过（早于当前拍），不再算「框内」：此时它在相机附近
         * 甚至身后，深度重映射不可靠，放置应回落到当前时间平面。 */
        const expired = normalizePlaceBeat(tp.beat) < playheadBeat - 1e-6;
        const at = expired ? { x: NaN, y: NaN } : ctx.pointerAtDepth(px, py, tp.planeZ);
        inPlane = Number.isFinite(at.x) && Number.isFinite(at.y) &&
          Math.abs(at.x) <= PLANE_HALF_X && Math.abs(at.y) <= PLANE_HALF_Y;
      }
      const planeBeat = tp.beat !== null ? normalizePlaceBeat(tp.beat) : null;
      /* 平面内：落点拍 = 平面拍（时间轴已滚过则回落到当前拍）；平面外 = 当前拍。
       * 选择工具在平面内先按**平面拍**命中（优先选到该平面上的音符）。 */
      const targetBeat = inPlane && planeBeat !== null
        ? Math.max(planeBeat, playheadBeat)
        : playheadBeat;
      const placeBeat = placing ? targetBeat : (inPlane ? planeBeat : null);
      // 放置工具 / 选择工具共用一次命中：点到同拍已有音符就是选中（随后 tick 自动
      // 接管拖拽），只有没命中时放置工具才真正落新音符。
      let clickedId = pickNote(px, py, curTime, placeBeat);
      // 选择工具在平面框内没找到平面拍上的音符时，退回常规时间窗命中。
      if (!clickedId && !placing && inPlane) clickedId = pickNote(px, py, curTime, null);
      const selIds = selectionStore.getSnapshot().ids;
      const multiAction = resolveMultiHit(clickedId, selIds, ctx.isMultiSelectRef.current);
      // 每次按下先清掉上一次的「点击已选中」标记。
      ctx.clickSelectedRef.current = false;
      if (multiAction === 'grab-multi' && clickedId) {
        /* 已选中：不动集合（无条件 onSelectEditorNote 会 toggle 掉刚抓住的音符），
         * 建立批量拖拽快照交给 tick。「单击取消」留到松手且确实没移动时补做。 */
        ctx.multiDragUnitsRef.current = collectMultiDragUnits(ctx.chartRef.current, selIds);
        ctx.multiDragGrabIdRef.current = clickedId;
        ctx.isDraggingRef.current = false;
        return;
      }
      ctx.multiDragUnitsRef.current = null;
      ctx.multiDragGrabIdRef.current = null;
      if (multiAction === 'toggle-add' && clickedId) {
        // 未选中 → toggle 加入多选集合；本次不拖拽（与俯视多选单击语义一致）。
        ctx.onSelectEditorNoteRef.current?.(clickedId);
        ctx.isDraggingRef.current = false;
        return;
      }
      if (clickedId) {
        /* 单选（含三个放置工具）：再点一次已选中的音符，松手不拖动即取消选中。
         * 这里只记录标记，取消动作放在 pointerup 的收尾里（拖拽时不能取消）。 */
        ctx.clickSelectedRef.current =
          !ctx.isMultiSelectRef.current &&
          selectionStore.getSnapshot().ids.includes(clickedId);
        ctx.onSelectEditorNoteRef.current?.(clickedId);
        ctx.isDraggingRef.current = false;
        return;
      }
      if (placing) {
        /* 平面内：把 z=0 判定面上的指针重映射到平面深度，落点拍 = 平面拍；平面外：
         * 落在当前时间平面（原坐标 + 播放头拍）。无解时回退原坐标，绝不写 NaN。 */
        let sx = px;
        let sy = py;
        if (inPlane) {
          const at = ctx.pointerAtDepth(px, py, tp.planeZ);
          if (Number.isFinite(at.x) && Number.isFinite(at.y)) { sx = at.x; sy = at.y; }
        }
        /* 夹取后只抹浮点噪声（不再量化到 0.1），与 2D 的放置口径一致。 */
        const clampedX = roundCoord(clampPlaneX(sx));
        const clampedY = roundCoord(clampPlaneY(sy));
        ctx.onPlaceEditorNoteRef.current?.(clampedX, clampedY, inPlane ? targetBeat : undefined);
      } else {
        ctx.onSelectEditorNoteRef.current?.(null);
      }
      return;
    }

    // Normal Gameplay: tap hit — earliest note wins when windows overlap
    if (!ctx.isPlayingRef.current || ctx.isPausedRef.current) return;
    /* 故事板判定拦截（§3.7 v3）：被拦截的指针不产生任何 tap 判定。
       放在这里（而非调用处）是为了让"判定入口"只有这一处收口。 */
    if (pointerId !== undefined && ctx.isPointerBlocked?.(pointerId)) return;
    // Read audio time directly from the audio clock. Must NOT use gameTimeRef
    // here because React.memo skips gameTime prop updates during playback →
    // ref stays at initial value → all notes appear outside the hit window →
    // taps never register. The tick() function uses the same source for motion,
    // so judgement and visuals are perfectly synchronized.
    const curTime = globalAudio.getCurrentTime();
    const judgeTime = applyJudgeOffset(curTime);
    const notes = ctx.resolvedRef.current;
    /* 方案二（overlap-aware tap judgment）已下沉 shared/tapJudge.judgeTapCore：
     * 命中盒 = 自身盒 ∪ 已合并的 extraHitRegions；同刻重叠取最近、跨时刻取最晚；
     * 判定后把自身盒合并进同刻其它可命中 tap。规则面在 tapJudgeDeps，环境面在此注入。 */
    const hit = judgeTapCore(
      notes,
      px,
      py,
      judgeTime,
      {
        getEffectivePos: effectivePos,
        isJudged: (n: PreparedNote) => ctx.judgedNotesRef.current.has(n.id),
      },
      tapJudgeDeps,
    );
    if (hit) commitJudgement(hit.note, hit.judgement, hit.dtMs);
  };

  return handlePointerInteraction;
};
