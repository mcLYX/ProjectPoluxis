import type { JudgementType } from '../types/game';
import type { PreparedNote } from '../utils/chartRuntime';
import { snapToGrid, GRID_HALF_X, GRID_HALF_Y } from '../utils/editorGrid';
import {
  clampPlaneX, clampPlaneY, normalizePlaceBeat, roundCoord,
  resolveMultiHit, collectMultiDragUnits,
} from '../utils/editorCoords';
import { globalAudio } from '../audio/AudioManager';
import { applyJudgeOffset } from '../stores/judgeOffsetStore';
import { playheadStore } from '../stores/playheadStore';
import { selectionStore } from '../stores/selectionStore';
import { timePlaneStore } from '../stores/timePlaneStore';
import { editorExtrasStore } from '../stores/editorExtrasStore';
// tap 命中检索 + 选中（方案二重叠合并）已下沉 shared/tapJudge，环境面在此注入。
import { judgeTapCore, tapJudgeDeps } from '../systems/tapJudge';
import { eventToChartTime, isStaleInputEventTimeStamp } from '../shared/inputTimeline';
import { isInputDebugEnabled, logInputDebug } from '../utils/inputDebug';
import type { JudgeSystemContext } from './judgeContext';

/** commitJudgement 的函数签名（与 useJudgeSystem 返回值一致）。 */
export type CommitJudgementFn = (note: PreparedNote, j: JudgementType, dtMs: number) => void;

import {
  pickPerspectiveNote,
  resolveEditorViewportTarget,
} from '../systems/editorViewportLogic';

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
  const pickNote = (px: number, py: number, curTime: number, placeBeat: number | null): string | null =>
    pickPerspectiveNote({
      notes: ctx.resolvedRef.current,
      curBeat: ctx.chartTimeToBeat(curTime),
      px,
      py,
      placeBeat,
      getEffectivePos: effectivePos,
      noteDepthAt: ctx.noteDepthAt,
      pointerAtDepth: ctx.pointerAtDepth,
      isDepthInRange: ctx.isDepthInPickRange,
    });

  /**
   * `pointerId` 为可选：透传后由**玩法分支自己**查 `ctx.isPointerBlocked` 收口
   * （故事板判定拦截，§3.7 v3）。收口点选在这里而不是调用处的原因：判定入口只有
   * 这一条，集中在判定层可避免"漏一处就能打出音"；编辑器分支天然不受影响。
   */
  const handlePointerInteraction = (px: number, py: number, pointerId?: number, eventTimeStamp?: number): void => {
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
      const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
      const { shouldClearSelectionOnly, inPlane, targetBeat, placeBeat } =
        resolveEditorViewportTarget({
          tpEnabled: tp.enabled,
          tpBeat: tp.beat,
          tpPlaneZ: tp.planeZ,
          tool: tool ?? 'select',
          playheadBeat,
          pointerAtPlane: (z) => ctx.pointerAtDepth(px, py, z),
        });
      if (shouldClearSelectionOnly) {
        ctx.multiDragUnitsRef.current = null;
        ctx.multiDragGrabIdRef.current = null;
        ctx.isDraggingRef.current = false;
        return;
      }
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
        /* 吸附到与时间平面同尺寸的放置网格，再夹回音符合法坐标范围。 */
        const grid = editorExtrasStore.getSnapshot();
        const clampedX = roundCoord(clampPlaneX(snapToGrid(sx, GRID_HALF_X, grid.gridXDiv)));
        const clampedY = roundCoord(clampPlaneY(snapToGrid(sy, GRID_HALF_Y, grid.gridYDiv)));
        ctx.onPlaceEditorNoteRef.current?.(clampedX, clampedY, inPlane ? targetBeat : undefined);
        // 旧版两阶段放置：每放置一个音符后清除已选时间平面，下一次放置需重新选时间。
        if (tp.enabled && tp.resetAfterPlace) {
          timePlaneStore.setBeat(null);
        }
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
    const rawTime = globalAudio.getCurrentTime();
    const curTime = eventToChartTime(
      eventTimeStamp,
      performance.now(),
      rawTime,
      globalAudio.getPlaybackRate(),
    );
    const judgeTime = applyJudgeOffset(curTime);
    const notes = ctx.resolvedRef.current;
    /* 方案二（overlap-aware tap judgment）已下沉 shared/tapJudge.judgeTapCore：
     * 命中盒 = 自身盒 ∪ 已合并的 extraHitRegions；同刻重叠取最近、跨时刻取最晚；
     * 判定后把自身盒合并进同刻其它可命中 tap。规则面在 tapJudgeDeps，环境面在此注入。 */
    const debugTap = isInputDebugEnabled();
    const nearby = debugTap
      ? notes
          .filter((n) => n.type === 'tap' && !n.fake && Math.abs((judgeTime - n.timeSec) * 1000) <= 400)
          .slice(0, 16)
          .map((n) => {
            const ep = effectivePos(n);
            return {
              id: n.id,
              timeSec: n.timeSec,
              dtMs: Math.round((judgeTime - n.timeSec) * 1000),
              x: ep.x,
              y: ep.y,
              dx: Math.round((px - ep.x) * 1000) / 1000,
              dy: Math.round((py - ep.y) * 1000) / 1000,
              judged: ctx.judgedNotesRef.current.has(n.id),
            };
          })
      : [];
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
    if (debugTap) {
      const pointerStates: Record<string, unknown> = {};
      ctx.pointersRef.current.forEach((p, id) => {
        pointerStates[String(id)] = { x: p.x, y: p.y, down: p.down, active: p.active, type: p.type };
      });
      logInputDebug('tap-decision', {
        pointerId,
        eventTimeStamp,
        staleTimeStamp: isStaleInputEventTimeStamp(eventTimeStamp),
        rawChartTime: rawTime,
        eventChartTime: curTime,
        judgeTime,
        px,
        py,
        blocked: pointerId !== undefined && !!ctx.isPointerBlocked?.(pointerId),
        pointers: pointerStates,
        nearby,
        hit: hit ? { id: hit.note.id, judgement: hit.judgement, dtMs: hit.dtMs } : null,
      });
    }
    if (hit) commitJudgement(hit.note, hit.judgement, hit.dtMs);
  };

  return handlePointerInteraction;
};
