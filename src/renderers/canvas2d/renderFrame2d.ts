import type { ChartData } from '../../types/game';
import { SLIDE_HIT_HALF, TAP_SIZE } from '../../gameplayConstants';
import { easingXY } from '../../utils/easing';
import { layerDistAt, updateLayerCurDist, type ChartRuntime, type PreparedNote } from '../../utils/chartRuntime';
import { layerColorAt, layerOffsetAtInto, applyLayerTransform, type LayerOffset, type LayerTree } from '../../utils/layers';
import { beatPlaneColor, normalizePlaceBeat } from '../../utils/editorCoords';
import { selectionStore } from '../../stores/selectionStore';
import { noteAnchorStore } from '../../stores/noteAnchorStore';
import { playheadStore } from '../../stores/playheadStore';
import { timePlaneStore } from '../../stores/timePlaneStore';
import { beatGuideStore } from '../../stores/beatGuideStore';
import {
  FADE_ZONE,
  SLIDE_RED,
  _p2a,
  _p2b,
  _projArg,
  _samples,
  _toDraw,
  sampleAt,
  toDrawAt,
  type P2,
  type PointerState,
  type SlideRt,
} from './typesAndPools';
import type { ViewMetrics2D } from './drawPrimitives';
import type { TimePlaneFrame2D } from './timePlane2d';

export interface SlideNodeView {
  x: number;
  y: number;
  timeSec: number;
  scrollDist: number;
  angle: number;
  easing: string;
}

export interface RenderFrame2DDeps {
  ctx: CanvasRenderingContext2D;
  view: ViewMetrics2D;
  getGame: () => {
    chart: ChartData | null;
    runtime: ChartRuntime | null;
    curTime: number;
    speed: number;
    speedMul: number;
    renderDist: number;
    sizeScale: number;
    currentNoteColor: string | null;
    noteColor: string;
    notes: PreparedNote[];
    speedPoints: Array<{ timeSec: number }>;
    judged: Record<string, unknown>;
    pointers: Record<string, PointerState>;
    currentText: string | null;
    accent: string;
    songEnded: boolean;
    totalNotes: number;
    judgedCount: number;
    lastNoteTime: number;
    layerTree: LayerTree | null;
    layerOffs: LayerOffset[];
  };
  getProps: () => {
    isEditorMode?: boolean;
    activeEditorTool?: string;
    isMultiSelect?: boolean;
    isPlaying: boolean;
    onSongEnd: () => void;
  };
  editorDepth2D: {
    layerCurDist: ArrayLike<number>;
    baseSpeed: number;
    rt: ChartRuntime | null;
  };
  noteById: Map<string, PreparedNote>;
  getTpPointerWorld: () => { x: number; y: number } | null;

  processEvents: (curTime: number) => void;
  processAllNotes: (curTime: number) => void;
  tickBgTransition: (curTime: number) => void;
  drawBackground: () => void;
  drawTunnel: (spawnLimit: number) => void;
  renderWindow: (curTime: number, spawnLimit: number) => {
    first: number;
    last: number;
    order: Int32Array | null;
  };
  layerIdxOf2D: (n: object) => number;
  offOf2D: (n: object) => LayerOffset;
  getAllSlideNodes: (note: PreparedNote) => SlideNodeView[];
  noteZPos: (baseSpeed: number, noteDist: number, curDist: number) => number;
  projectInto: (out: P2, nx: number, ny: number, nz: number, spawnLimit: number) => boolean;
  getSlideRt: (noteId: string, nodeCount: number) => SlideRt;
  drawPipeCurve: (
    samples: { x: number; y: number; scale: number; alpha: number }[],
    color: string,
    brightness: number,
    vScale: number,
  ) => void;
  drawPipeCap: (p: P2, color: string, alpha: number, scale: number, vScale: number) => void;
  drawProjection: (
    note: { type: 'tap' | 'touch' | 'slide'; timeSec: number; x: number; y: number; angle?: number; layerId?: string },
    color: string,
    vScale: number,
    curTime: number,
  ) => void;
  drawJudgePlane: () => void;
  computeTimePlaneFrame2D: (curTime: number) => TimePlaneFrame2D | null;
  updateBeatGuide2D: (frame: TimePlaneFrame2D | null) => void;
  updateTimePlane2D: (frame: TimePlaneFrame2D | null) => void;
  drawTap: (p: P2, color: string, vScale: number, angle: number, fade: number) => void;
  drawTouch: (p: P2, color: string, vScale: number, fade: number) => void;
  drawSlideNode: (
    p: P2,
    color: string,
    vScale: number,
    isHead: boolean,
    angle: number,
    fade: number,
  ) => void;
  noteDepth2D: (n: PreparedNote, timeSec: number) => number;
  drawBeatPlaneFill2D: (gz: number, color: string) => void;
  drawEditorSelection: (p: P2, kind: 'tap' | 'touch' | 'slide', vScale: number, angle: number) => void;
  drawBursts: () => void;
  drawHudShade: () => void;
  drawJudgeBar: () => void;
}

export function createRenderFrame2D(deps: RenderFrame2DDeps): () => void {
  let cachedSelIds: readonly string[] | null = null;
  let cachedSelSet: Set<string> | null = null;
  const _tpPos = { x: 0, y: 0 };
  const {
    ctx,
    view,
    getGame,
    getProps,
    editorDepth2D,
    noteById,
    processEvents,
    processAllNotes,
    tickBgTransition,
    drawBackground,
    drawTunnel,
    renderWindow,
    layerIdxOf2D,
    offOf2D,
    getAllSlideNodes,
    noteZPos,
    projectInto,
    getSlideRt,
    drawPipeCurve,
    drawPipeCap,
    drawProjection,
    drawJudgePlane,
    computeTimePlaneFrame2D,
    updateBeatGuide2D,
    updateTimePlane2D,
    drawTap,
    drawTouch,
    drawSlideNode,
    noteDepth2D,
    drawBeatPlaneFill2D,
    drawEditorSelection,
    drawBursts,
    drawHudShade,
    drawJudgeBar,
  } = deps;

  return function render(): void {
    const game = getGame();
    const chart = game.chart;
    const rtNow = game.runtime;
    if (!chart || !rtNow) return;
    const curTime = game.curTime;
    const baseSpeed = game.speed * game.speedMul;
    const layerCurDist = updateLayerCurDist(rtNow, curTime);
    editorDepth2D.layerCurDist = layerCurDist;
    editorDepth2D.baseSpeed = baseSpeed;
    editorDepth2D.rt = rtNow;
    const spawnLimit = -game.renderDist;
    const pr2d = getProps();
    const useJudged = !pr2d.isEditorMode;
    const vScale = game.sizeScale;
    const colorHex = game.currentNoteColor || game.noteColor;

    const layerTree = game.layerTree;
    const layerOffs = game.layerOffs;
    if (layerTree && layerOffs.length === layerTree.nodes.length) {
      for (let li = 0; li < layerTree.nodes.length; li++) {
        layerOffsetAtInto(layerTree, li, curTime, layerOffs[li]);
      }
    }

    processEvents(curTime);
    if (!pr2d.isEditorMode) processAllNotes(curTime);
    tickBgTransition(curTime);

    drawBackground();
    const toggles =
      (chart.metadata as ChartData['metadata'] & { effectToggles?: { gridLines?: boolean } })
        .effectToggles || {};
    if (toggles.gridLines !== false) drawTunnel(spawnLimit);

    const win = renderWindow(curTime, spawnLimit);
    const winOrder = win.order;
    const toDraw = _toDraw;
    toDraw.length = 0;

    for (let k = win.first; k < win.last; k++) {
      const note = winOrder === null ? game.notes[k] : game.notes[winOrder[k]];
      const nc =
        note.color ||
        (layerTree ? layerColorAt(layerTree, layerIdxOf2D(note), curTime, colorHex) : colorHex);

      if (note.type === 'slide') {
        const allNodes = getAllSlideNodes(note);
        for (let pi = 0; pi < allNodes.length - 1; pi++) {
          const nodeA = allNodes[pi];
          const nodeB = allNodes[pi + 1];
          const cdSlide = layerCurDist[note.layerIdx];
          const zA = noteZPos(baseSpeed, nodeA.scrollDist, cdSlide);
          const zB = noteZPos(baseSpeed, nodeB.scrollDist, cdSlide);
          const judgedA = useJudged && !!game.judged[note.id + '#' + pi];
          const judgedB = useJudged && !!game.judged[note.id + '#' + (pi + 1)];
          if (judgedA && judgedB) continue;
          if (zA < spawnLimit && zB < spawnLimit) continue;
          if (zA > 0 && zB > 0) continue;

          const ex = nodeB.x - nodeA.x;
          const ey = nodeB.y - nodeA.y;
          const dz = zB - zA;
          const segDur = Math.max(1e-4, nodeB.timeSec - nodeA.timeSec);
          let tau = (curTime - nodeA.timeSec) / segDur;
          if (tau < 0) tau = 0;
          else if (tau > 1) tau = 1;
          if (tau >= 0.999) continue;

          const segPair = easingXY((nodeB.easing || 'linear') as Parameters<typeof easingXY>[0]);
          const easeX = segPair.x;
          const easeY = segPair.y;

          const nli2 = note.layerIdx;
          const lpts = (rtNow.layerDist[nli2] && rtNow.layerDist[nli2].points) || game.speedPoints;
          let midSpeed = false;
          for (const s of lpts) {
            if (s.timeSec > nodeA.timeSec && s.timeSec < nodeB.timeSec) {
              midSpeed = true;
              break;
            }
          }
          const distAtT = (tt: number): number => layerDistAt(rtNow, nli2, tt);
          const scrollDistA = midSpeed ? distAtT(nodeA.timeSec) : 0;
          const zAtTau = (tt: number): number => {
            if (!midSpeed) return zA + tt * dz;
            return zA - (distAtT(nodeA.timeSec + tt * segDur) - scrollDistA) * baseSpeed;
          };

          let tauBandLo: number;
          let tauBandHi: number;
          if (!midSpeed) {
            if (Math.abs(dz) > 1e-6) {
              const tf = (spawnLimit - zA) / dz;
              const tj = (0 - zA) / dz;
              tauBandLo = Math.min(tf, tj);
              tauBandHi = Math.max(tf, tj);
            } else {
              tauBandLo = -Infinity;
              tauBandHi = Infinity;
            }
          } else {
            let blo = Infinity;
            let bhi = -Infinity;
            for (let bq = 0; bq <= 24; bq++) {
              const bzq = zAtTau(bq / 24);
              if (bzq >= spawnLimit && bzq <= 0) {
                if (bq / 24 < blo) blo = bq / 24;
                if (bq / 24 > bhi) bhi = bq / 24;
              }
            }
            if (blo === Infinity) continue;
            /* The 24-step scan only localises the visible band to 1/24 τ.
             * Refine both edges by bisecting the actual z=0 / far-plane
             * crossing; otherwise the pipe tail jumps by ~4% every frame
             * while a speed_change sits inside the segment. */
            const refineEdge = (insideT: number, outsideT: number): number => {
              const zin = zAtTau(insideT);
              const zout = zAtTau(outsideT);
              let target = Number.NaN;
              if ((zin - 0) * (zout - 0) <= 0) target = 0;
              else if ((zin - spawnLimit) * (zout - spawnLimit) <= 0) target = spawnLimit;
              if (!Number.isFinite(target)) return insideT;
              let a = insideT;
              let b = outsideT;
              for (let bi = 0; bi < 24; bi++) {
                const mid = (a + b) * 0.5;
                if ((zAtTau(mid) - target) * (zin - target) <= 0) b = mid;
                else a = mid;
              }
              return (a + b) * 0.5;
            };
            const scanStep = 1 / 24;
            tauBandLo = blo <= 0 ? 0 : refineEdge(blo, Math.max(0, blo - scanStep));
            tauBandHi = bhi >= 1 ? 1 : refineEdge(bhi, Math.min(1, bhi + scanStep));
          }
          const visLo = Math.max(tau, tauBandLo, 0);
          const visHi = Math.min(1, tauBandHi);
          if (visLo >= visHi) continue;

          const isLinearStraight = !midSpeed && (!nodeB.easing || nodeB.easing === 'linear');
          const samples = _samples;
          samples.length = 0;
          if (isLinearStraight) {
            const zFade = spawnLimit + FADE_ZONE;
            const wzLo = zAtTau(visLo);
            const wzHi = zAtTau(visHi);
            let tFade = -1;
            if (
              Math.abs(dz) > 1e-6 &&
              ((wzLo > zFade && wzHi < zFade) || (wzLo < zFade && wzHi > zFade))
            ) {
              const tf = (zFade - zA) / dz;
              if (tf > visLo + 1e-5 && tf < visHi - 1e-5) tFade = tf;
            }
            const tCount = tFade >= 0 ? 3 : 2;
            for (let sk = 0; sk < tCount; sk++) {
              const tt = sk === 0 ? visLo : sk === 1 && tFade >= 0 ? tFade : visHi;
              const wx = nodeA.x + tt * ex;
              const wy = nodeA.y + tt * ey;
              const wz = zAtTau(tt);
              const sp = sampleAt(samples.length);
              if (
                !projectInto(sp, wx, wy, wz, spawnLimit) &&
                !projectInto(sp, wx, wy, Math.max(spawnLimit, wz), spawnLimit)
              )
                continue;
              sp.alpha = Math.max(0.1, Math.min(1, (wz - spawnLimit) / FADE_ZONE));
              samples.push(sp);
            }
          } else {
            const SEGS = 8;
            for (let sk = 0; sk <= SEGS; sk++) {
              const tt = visLo + (visHi - visLo) * (sk / SEGS);
              const wx = nodeA.x + easeX(tt) * ex;
              const wy = nodeA.y + easeY(tt) * ey;
              const wz = zAtTau(tt);
              const sp = sampleAt(samples.length);
              if (
                !projectInto(sp, wx, wy, wz, spawnLimit) &&
                !projectInto(sp, wx, wy, Math.max(spawnLimit, wz), spawnLimit)
              )
                continue;
              sp.alpha = Math.max(0.1, Math.min(1, (wz - spawnLimit) / FADE_ZONE));
              samples.push(sp);
            }
          }
          if (samples.length < 2) continue;

          const slideRt = getSlideRt(note.id, allNodes.length);
          const nextNodeRt = slideRt.nodes[pi + 1];
          const isRed = !!nextNodeRt && nextNodeRt.missLocked && !judgedB;
          let isHolding = false;
          if (!isRed) {
            let hasAnyBound = false;
            const straddles = (zA > 0 && zB < 0) || (zA < 0 && zB > 0);
            let tCross: number | null = null;
            if (straddles) {
              if (!midSpeed) tCross = (0 - zA) / dz;
              else {
                let ca = 0;
                let cb = 1;
                for (let bi = 0; bi < 20; bi++) {
                  const bm = (ca + cb) / 2;
                  if (zAtTau(bm) > 0 === zA > 0) ca = bm;
                  else cb = bm;
                }
                tCross = (ca + cb) / 2;
              }
            }
            for (const hbpid in slideRt.boundPointerIds) {
              if (!Object.prototype.hasOwnProperty.call(slideRt.boundPointerIds, hbpid)) continue;
              hasAnyBound = true;
              const hbp = game.pointers[hbpid];
              if (hbp && hbp.down && tCross !== null) {
                const cx = nodeA.x + easeX(tCross) * ex;
                const cy = nodeA.y + easeY(tCross) * ey;
                if (
                  Math.abs(hbp.x - cx) < SLIDE_HIT_HALF &&
                  Math.abs(hbp.y - cy) < SLIDE_HIT_HALF
                ) {
                  isHolding = true;
                  break;
                }
              }
            }
            if (!hasAnyBound) isHolding = false;
          }
          let brightness = 1.0;
          if (isHolding) brightness = isRed ? 2.7 : 2.3;
          else if (isRed) brightness = 1.7;
          const pipeColor = isRed ? SLIDE_RED : nc;
          drawPipeCurve(samples, pipeColor, brightness, vScale);

          const capZ = 0.4;
          const wz0 = zAtTau(visLo);
          const wzN = zAtTau(visHi);
          const capA0 = Math.max(0, 1 - Math.abs(wz0) / capZ);
          const capAN = Math.max(0, 1 - Math.abs(wzN) / capZ);
          if (
            capA0 > 0.01 &&
            projectInto(_p2a, nodeA.x + easeX(visLo) * ex, nodeA.y + easeY(visLo) * ey, wz0, spawnLimit)
          ) {
            drawPipeCap(_p2a, pipeColor, capA0 * Math.min(1, brightness), _p2a.scale, vScale);
          }
          if (
            capAN > 0.01 &&
            projectInto(_p2b, nodeA.x + easeX(visHi) * ex, nodeA.y + easeY(visHi) * ey, wzN, spawnLimit)
          ) {
            drawPipeCap(_p2b, pipeColor, capAN * Math.min(1, brightness), _p2b.scale, vScale);
          }
        }
        for (let nj = 0; nj < allNodes.length; nj++) {
          if (useJudged && game.judged[note.id + '#' + nj]) continue;
          const nz = noteZPos(baseSpeed, allNodes[nj].scrollDist, layerCurDist[note.layerIdx]);
          const ent = toDrawAt(toDraw.length);
          if (projectInto(ent.p, allNodes[nj].x, allNodes[nj].y, nz, spawnLimit)) {
            ent.kind = 'slide';
            ent.color = nc;
            ent.id = nj === 0 ? note.id : note.id + '#' + nj;
            ent.noteId = note.id;
            ent.nodeIdx = nj;
            ent.isHead = nj === 0;
            ent.angle = allNodes[nj].angle;
            toDraw.push(ent);
          }
          if (nj === 0) {
            _projArg.type = 'slide';
            _projArg.timeSec = note.timeSec;
            _projArg.x = note.x;
            _projArg.y = note.y;
            _projArg.angle = note.angle;
            _projArg.layerId = note.layerId;
            drawProjection(_projArg, nc, vScale, curTime);
          }
        }
      } else {
        if (useJudged && game.judged[note.id]) continue;
        const tz = noteZPos(baseSpeed, note.scrollDist, layerCurDist[note.layerIdx]);
        const off = offOf2D(note);
        const ent = toDrawAt(toDraw.length);
        applyLayerTransform(note.x, note.y, off, _tpPos);
        if (projectInto(ent.p, _tpPos.x, _tpPos.y, tz, spawnLimit)) {
          ent.kind = note.type;
          ent.color = nc;
          ent.id = note.id;
          ent.noteId = note.id;
          ent.nodeIdx = 0;
          ent.isHead = true;
          ent.angle = (note.angle ?? 0) + off.angle * (Math.PI / 180);
          toDraw.push(ent);
          drawProjection(note, nc, vScale, curTime);
        }
      }
    }

    if (toggles.gridLines !== false) drawJudgePlane();
    const needTpFrame =
      pr2d.isEditorMode &&
      (beatGuideStore.getSnapshot().enabled ||
        (timePlaneStore.getSnapshot().enabled && pr2d.activeEditorTool !== 'quick-create'));
    const tpFrame2d = needTpFrame ? computeTimePlaneFrame2D(curTime) : null;
    updateBeatGuide2D(tpFrame2d);
    updateTimePlane2D(tpFrame2d);

    const inEditor = pr2d.isEditorMode;
    for (const item of toDraw) {
      const fade = inEditor ? 1 : item.p.alpha;
      if (item.kind === 'tap') drawTap(item.p, item.color, vScale, item.angle, fade);
      else if (item.kind === 'touch') drawTouch(item.p, item.color, vScale, fade);
      else {
        drawSlideNode(item.p, item.color, vScale, item.isHead, item.angle, fade);
      }
    }

    const selSnap = selectionStore.getSnapshot();
    const selFocus = selSnap.focus;
    let focusAnchorWritten = false;
    if (pr2d.isEditorMode && selFocus) {
      const selHash = selFocus.indexOf('#');
      const selHead = noteById.get(selHash >= 0 ? selFocus.slice(0, selHash) : selFocus);
      if (selHead) {
        const selUnit =
          selHash >= 0
            ? selHead.resolvedNodes?.[parseInt(selFocus.slice(selHash + 1), 10) - 1]
            : selHead;
        const selT =
          selUnit && typeof selUnit.timeSec === 'number' ? selUnit.timeSec : selHead.timeSec;
        const selBeat =
          selUnit && typeof selUnit.beat === 'number' ? selUnit.beat : selHead.beat;
        const selZ = noteDepth2D(selHead, selT);
        const playheadBeat = normalizePlaceBeat(playheadStore.getSnapshot().beat);
        if (selSnap.ids.length === 1 && Math.abs(normalizePlaceBeat(selBeat) - playheadBeat) > 1e-3) {
          drawBeatPlaneFill2D(selZ, beatPlaneColor(selBeat));
        }
      }
      for (const item of toDraw) {
        if (item.id === selFocus) {
          drawEditorSelection(item.p, item.kind, vScale, item.angle);
          const noteW = TAP_SIZE * view.pxPerUnit * item.p.scale * vScale;
          noteAnchorStore.set('perspective', { id: item.id, x: item.p.x, y: item.p.y, noteW });
          focusAnchorWritten = true;
        }
      }
    }
    if (!focusAnchorWritten) noteAnchorStore.set('perspective', null);

    if (pr2d.isEditorMode && pr2d.isMultiSelect) {
      const selIds = selSnap.ids;
      if (selIds && selIds.length > 0) {
        if (cachedSelIds !== selIds || !cachedSelSet) {
          cachedSelIds = selIds;
          cachedSelSet = new Set(selIds);
        }
        const selSet = cachedSelSet;
        for (const item of toDraw) {
          if (item.id === selFocus) continue;
          if (selSet.has(item.id)) drawEditorSelection(item.p, item.kind, vScale, item.angle);
        }
      }
    }

    drawBursts();
    drawHudShade();

    if (game.currentText) {
      ctx.save();
      const fontSize = Math.round(view.h * 0.05);
      ctx.font = `bold ${fontSize}px "Rajdhani", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = game.accent;
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 10;
      ctx.fillText(game.currentText, view.w / 2, view.h * 0.35);
      ctx.restore();
    }

    drawJudgeBar();

    if (!pr2d.isEditorMode && pr2d.isPlaying && !game.songEnded && game.totalNotes > 0) {
      if (game.judgedCount >= game.totalNotes || curTime > game.lastNoteTime + 1.5) {
        game.songEnded = true;
        window.setTimeout(() => pr2d.onSongEnd(), 600);
      }
    }
  };
}
