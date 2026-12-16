import type React from 'react';
import type { ChartData, EasingType, JudgementFeedback, JudgementType, NoteType } from '../../types/game';
import type { SpeedPoint } from '../../utils/beatTime';
import { globalAudio } from '../../audio/AudioManager';
import { isAnswerSoundEnabled } from '../../utils/answerSound';
import { applyJudgeOffset } from '../../stores/judgeOffsetStore';
import { isInputDebugEnabled, logInputDebug } from '../../utils/inputDebug';
import { HIT_WINDOW_MS } from '../../gameplayConstants';
import { calculateNoteScore } from '../../utils/scoring';
import { EASING_FNS } from '../../utils/easing';
import {
  appendVisibleLayerCandidates,
  getChartRuntime,
  type ChartRuntime,
  type PreparedNote,
} from '../../utils/chartRuntime';
import {
  buildLayerTree,
  layerOffsetAt,
  layerOffsetAtInto,
  applyLayerTransform,
  noteLayerIdx,
  type LayerOffset,
  type LayerTree,
} from '../../utils/layers';
import { resolveTriggerEvents, isTriggerEventUnsupported } from '../../shared/triggers';
import { processSlideCore, recordBinding, type SlideJudgeState } from '../../systems/slideJudge';
import {
  createTouchJudgeState,
  judgeTapCore,
  processTouchCore,
  tapJudgeDeps,
  type TapHitEnv,
  type TouchJudgeEnv,
} from '../../systems/tapJudge';
import { lerpHexColor, noteZPos2D } from '../../shared/perspective2d';
import {
  createPointerTimeline,
  clearPointerTimeline,
  eventToChartTime,
  recordPointerSample,
  prunePointerTimeline,
  findPointerHitTimeInWindow,
} from '../../shared/inputTimeline';
import {
  JUDGE_Z,
  WORLD_UNITS_PER_SECOND,
  _slidePtrs,
  pushSlidePtrStr,
  type Burst,
  type PointerState,
  type ResolvedEventEntry,
  type SlideRt,
  type TouchRt,
} from './typesAndPools';
import type { SlideNodeView } from './renderFrame2d';

export interface EngineState2DDeps {
  getProps: () => {
    bgMedia?: { image?: string; video?: string };
    speedMultiplier: number;
    noteRenderDistance: number;
    noteSizeScale: number;
    autoPlay: boolean;
    isEditorMode?: boolean;
    isPlaying: boolean;
    gameTime?: number;
    onJudgement: (fb: JudgementFeedback) => void;
  };
  renderState: { dirty: boolean };
  firstFrameReportedRef: React.MutableRefObject<boolean>;
  clearJudgeMarks: () => void;
  screenToWorld: (sx: number, sy: number) => { x: number; y: number };
  spawnBurst: (
    wx: number,
    wy: number,
    j: JudgementType,
    nt: NoteType,
    angle: number,
  ) => void;
  getHandleEditorDown: () => (sx: number, sy: number, pid: string) => void;
}

export function createEngineState2D(deps: EngineState2DDeps) {
  const {
    getProps,
    renderState,
    firstFrameReportedRef,
    clearJudgeMarks,
    screenToWorld,
    spawnBurst,
    getHandleEditorDown,
  } = deps;

  const game = {
    chart: null as ChartData | null,
    runtime: null as ChartRuntime | null,
    notes: [] as PreparedNote[],
    events: [] as ResolvedEventEntry[],
    speedPoints: [] as SpeedPoint[],
    nextEventIdx: 0,
    currentSpeedMul: 1,
    currentNoteColor: null as string | null,
    currentText: null as string | null,
    currentTextTimeout: 0,
    bgImage: null as string | null,
    bgImgEl: null as HTMLImageElement | null,
    bgVideoEl: null as HTMLVideoElement | null,
    bgFit: 'cover' as 'cover' | 'contain' | 'stretch',
    bgOpacity: 1,
    speed: WORLD_UNITS_PER_SECOND,
    speedMul: 1,
    renderDist: 70,
    sizeScale: 1,
    autoPlay: false,
    curTime: 0,
    judged: {} as Record<string, boolean>,
    judgedCount: 0,
    totalNotes: 0,
    lastNoteTime: 0,
    maxSlideSpan: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    counts: { 'S-Perfect': 0, Perfect: 0, Good: 0, Miss: 0 } as Record<JudgementType, number>,
    bursts: [] as Burst[],
    songEnded: false,
    pointers: {} as Record<string, PointerState>,
    slideStates: {} as Record<string, SlideRt>,
    touchStates: {} as Record<string, TouchRt>,
    judgeCursor: 0,
    lastJudgeTime: 0,
    accent: '#06b6d4',
    bgStart: '#050816',
    bgEnd: '#02040c',
    bgFromStart: '#050816',
    bgFromEnd: '#02040c',
    bgTransT0: 0,
    bgTransDur: 0,
    bgTransEase: 'linear' as EasingType,
    noteColor: '#00f0ff',
    layerTree: null as LayerTree | null,
    layerOffs: [{ x: 0, y: 0, angle: 0 }] as LayerOffset[],
  };
  const pointerTimeline = createPointerTimeline();

  let noteLayerCache = new WeakMap<object, number>();
  const noteById = new Map<string, PreparedNote>();
  const eventById2D = new Map<string, ResolvedEventEntry>();
  const bgImgCache = new Map<string, HTMLImageElement>();

  function layerIdxOf2D(n: object): number {
    let idx = noteLayerCache.get(n);
    if (idx === undefined) {
      idx = game.layerTree ? noteLayerIdx(game.layerTree, n) : 0;
      noteLayerCache.set(n, idx);
    }
    return idx;
  }

  const ZERO_OFF2D: LayerOffset = { x: 0, y: 0, angle: 0 };
  function offOf2D(n: object): LayerOffset {
    const idx = layerIdxOf2D(n);
    return idx >= 0 && idx < game.layerOffs.length ? game.layerOffs[idx] : ZERO_OFF2D;
  }

  function layerOffAtIdx2D(idx: number, t: number): LayerOffset {
    return game.layerTree ? layerOffsetAt(game.layerTree, idx, t) : ZERO_OFF2D;
  }

  function landingOffOf2D(n: { timeSec?: number }): LayerOffset {
    const t = typeof n.timeSec === 'number' ? n.timeSec : 0;
    return layerOffAtIdx2D(layerIdxOf2D(n), t);
  }

  function landingOffOf2DInto(n: { timeSec?: number }, out: LayerOffset): void {
    if (!game.layerTree) {
      out.x = 0;
      out.y = 0;
      out.angle = 0;
      return;
    }
    const t = typeof n.timeSec === 'number' ? n.timeSec : 0;
    layerOffsetAtInto(game.layerTree, layerIdxOf2D(n), t, out);
  }

  function setBgMedia2D(kind: 'image' | 'video' | null, src?: string): void {
    if (!kind || !src) {
      game.bgImage = null;
      game.bgImgEl = null;
      if (game.bgVideoEl) {
        game.bgVideoEl.pause();
        game.bgVideoEl = null;
      }
      return;
    }
    game.bgImage = src;
    if (kind === 'video') {
      let v = game.bgVideoEl;
      if (!v) {
        v = document.createElement('video');
        game.bgVideoEl = v;
      }
      if (v.getAttribute('src') !== src) {
        v.src = src;
        v.muted = true;
        v.loop = true;
        v.autoplay = true;
        v.playsInline = true;
      }
      v.play().catch(() => {});
    } else {
      if (game.bgVideoEl) {
        game.bgVideoEl.pause();
        game.bgVideoEl.removeAttribute('src');
        game.bgVideoEl.load();
        game.bgVideoEl = null;
      }
      let img = bgImgCache.get(src);
      if (img) {
        bgImgCache.delete(src);
        bgImgCache.set(src, img);
      } else {
        if (bgImgCache.size >= 16) {
          const oldest = bgImgCache.keys().next().value;
          if (oldest !== undefined) bgImgCache.delete(oldest);
        }
        img = new Image();
        img.src = src;
        bgImgCache.set(src, img);
      }
      game.bgImgEl = img;
    }
  }

  function applyBgChange(
    start: unknown,
    end: unknown,
    duration: unknown,
    easing: unknown,
    tNow: number,
  ): void {
    const dur = typeof duration === 'number' && duration > 0 ? duration : 0;
    if (dur > 0) {
      game.bgFromStart = game.bgStart;
      game.bgFromEnd = game.bgEnd;
      game.bgTransT0 = tNow;
      game.bgTransDur = dur;
      game.bgTransEase = (typeof easing === 'string' ? easing : 'linear') as EasingType;
    }
    if (typeof start === 'string') game.bgStart = start;
    if (typeof end === 'string') game.bgEnd = end;
  }

  function tickBgTransition(curTime: number): void {
    if (game.bgTransDur <= 0) return;
    const tau = (curTime - game.bgTransT0) / game.bgTransDur;
    if (tau <= 0 || tau >= 1) {
      game.bgTransDur = 0;
      return;
    }
    const e =
      (EASING_FNS as Record<string, (t: number) => number>)[game.bgTransEase] ?? EASING_FNS.linear;
    const k = e(tau);
    game.bgStart = lerpHexColor(game.bgFromStart, game.bgStart, k);
    game.bgEnd = lerpHexColor(game.bgFromEnd, game.bgEnd, k);
  }

  function syncEditorChart(chart: ChartData): void {
    renderState.dirty = true;
    game.chart = chart;
    const rt = getChartRuntime(chart);
    game.runtime = rt;
    game.notes = rt.notes;
    game.layerTree = buildLayerTree(chart);
    game.layerOffs = game.layerTree.nodes.map(() => ({ x: 0, y: 0, angle: 0 }));
    noteLayerCache = new WeakMap();
    noteById.clear();
    for (const nn of rt.notes) noteById.set(nn.id, nn);
    game.events = rt.events as ResolvedEventEntry[];
    game.speedPoints = rt.speedPoints;
    eventById2D.clear();
    for (const ev of rt.events as ResolvedEventEntry[]) if (ev.id) eventById2D.set(ev.id, ev);
    const lyrs = chart.layers;
    if (lyrs) {
      for (const l of lyrs) {
        for (const ev of (l.events ?? []) as ResolvedEventEntry[]) {
          if (ev.id) eventById2D.set(ev.id, ev);
        }
      }
    }
    game.totalNotes = rt.totalNotes;
    game.lastNoteTime = rt.lastNoteTime;
    game.maxSlideSpan = rt.maxSlideSpan;
  }

  function resetGame(chart: ChartData, startSecOverride?: number): void {
    renderState.dirty = true;
    firstFrameReportedRef.current = false;
    clearJudgeMarks();
    const md = chart.metadata as ChartData['metadata'] & {
      noteColor?: string;
      bgScheme?: { gradientStart?: string; gradientEnd?: string; accentColor?: string };
    };
    game.chart = chart;
    const rt = getChartRuntime(chart);
    game.runtime = rt;
    game.notes = rt.notes;
    game.layerTree = buildLayerTree(chart);
    game.layerOffs = game.layerTree.nodes.map(() => ({ x: 0, y: 0, angle: 0 }));
    noteLayerCache = new WeakMap();
    noteById.clear();
    for (const nn of rt.notes) noteById.set(nn.id, nn);
    game.events = rt.events as ResolvedEventEntry[];
    game.speedPoints = rt.speedPoints;
    game.nextEventIdx = 0;
    game.currentSpeedMul = 1;
    game.currentNoteColor = null;
    game.currentText = null;
    game.currentTextTimeout = 0;
    eventById2D.clear();
    for (const ev of rt.events as ResolvedEventEntry[]) if (ev.id) eventById2D.set(ev.id, ev);
    const lyrs = chart.layers;
    if (lyrs) {
      for (const l of lyrs) {
        for (const ev of (l.events ?? []) as ResolvedEventEntry[]) {
          if (ev.id) eventById2D.set(ev.id, ev);
        }
      }
    }
    const _bm = getProps().bgMedia;
    game.bgFit = 'cover';
    game.bgOpacity = 1;
    if (_bm?.video) setBgMedia2D('video', _bm.video);
    else if (_bm?.image) setBgMedia2D('image', _bm.image);
    else setBgMedia2D(null);
    const p = getProps();
    const startSec =
      typeof startSecOverride === 'number' && Number.isFinite(startSecOverride) && startSecOverride >= 0
        ? startSecOverride
        : !p.isEditorMode && typeof p.gameTime === 'number' && Number.isFinite(p.gameTime) && p.gameTime > 0
          ? p.gameTime
          : 0;
    game.totalNotes = rt.totalNotes;
    game.lastNoteTime = rt.lastNoteTime;
    game.maxSlideSpan = rt.maxSlideSpan;
    game.judged = {};
    game.judgedCount = 0;
    game.score = 0;
    game.combo = 0;
    game.maxCombo = 0;
    game.counts = { 'S-Perfect': 0, Perfect: 0, Good: 0, Miss: 0 };
    game.bursts = [];
    game.songEnded = false;
    game.curTime = startSec;
    game.pointers = {};
    game.slideStates = {};
    game.touchStates = {};
    game.judgeCursor = 0;
    game.lastJudgeTime = startSec;
    clearPointerTimeline(pointerTimeline);
    if (startSec > 0) {
      for (const n of rt.notes) {
        if (n.fake) continue;
        if (n.type === 'slide') {
          const count = 1 + (n.resolvedNodes?.length ?? 0);
          let hasPrior = false;
          for (let i = 0; i < count; i++) {
            const t = i === 0 ? n.timeSec : (n.resolvedNodes?.[i - 1]?.timeSec ?? n.timeSec);
            if (t < startSec) {
              hasPrior = true;
              break;
            }
          }
          if (hasPrior) {
            const sr = getSlideRt(n.id, count);
            for (let i = 0; i < count; i++) {
              const t = i === 0 ? n.timeSec : (n.resolvedNodes?.[i - 1]?.timeSec ?? n.timeSec);
              if (t < startSec) {
                game.judged[n.id + '#' + i] = true;
                sr.nodes[i].judged = true;
                game.judgedCount++;
              }
            }
          }
          if (n.timeSec < startSec) game.judged[n.id] = true;
        } else if (n.timeSec < startSec) {
          game.judged[n.id] = true;
          game.judgedCount++;
        }
      }
    }
    game.speedMul = p.speedMultiplier;
    game.renderDist = p.noteRenderDistance;
    game.sizeScale = p.noteSizeScale;
    game.autoPlay = p.autoPlay;
    const bg = md.bgScheme;
    game.bgStart = (bg && bg.gradientStart) || '#050816';
    game.bgEnd = (bg && bg.gradientEnd) || '#02040c';
    game.accent = (bg && bg.accentColor) || '#06b6d4';
    game.noteColor = md.noteColor || '#00f0ff';
    game.bgTransDur = 0;
  }

  function dispatchTrigger2D(note: PreparedNote, j: JudgementType): void {
    if (!note.trigger) return;
    const evts = resolveTriggerEvents(note, j, (id) => eventById2D.get(id));
    const t = game.curTime;
    for (const e of evts) {
      if (isTriggerEventUnsupported(e)) continue;
      if (e.eventType === 'text_display') {
        game.currentText = e.text || '';
        const dur = typeof e.textDuration === 'number' ? e.textDuration : 2;
        game.currentTextTimeout = t + dur;
      } else if (e.eventType === 'note_color_change' && e.noteColor) {
        game.currentNoteColor = e.noteColor;
      } else if (e.eventType === 'bg_change') {
        applyBgChange(e.gradientStart, e.gradientEnd, e.duration, e.easing, t);
      }
    }
  }

  function commitJudge(
    id: string,
    j: JudgementType,
    dt: number,
    wx?: number,
    wy?: number,
    nt?: NoteType,
    angle?: number,
  ): void {
    if (game.judged[id]) return;
    game.judged[id] = true;
    const noScore = noteById.get(id.split('#')[0])?.noScore === true;
    if (!noScore) game.judgedCount++;
    const sc = noScore ? 0 : calculateNoteScore(j, game.totalNotes);
    if (!noScore) {
      game.score += sc;
      if (j === 'Miss') game.combo = 0;
      else {
        game.combo++;
        if (game.combo > game.maxCombo) game.maxCombo = game.combo;
      }
      game.counts[j]++;
    }
    const trigNote = noteById.get(id.split('#')[0]);
    // Callers that only care about scoring may omit `nt`; infer from the note
    // so Touch/Slide hits never get reported as Tap in tutorial telemetry.
    const noteType = nt ?? trigNote?.type ?? 'tap';
    if (typeof wx === 'number' && typeof wy === 'number') {
      spawnBurst(wx, wy, j, noteType, angle ?? 0);
    }
    if (trigNote) dispatchTrigger2D(trigNote, j);
    getProps().onJudgement({
      id,
      type: j,
      x: wx ?? 0,
      y: wy ?? 0,
      deltaT: dt,
      scoreGained: sc,
      createdAt: performance.now(),
      noteType,
      noScore: noScore || undefined,
    });
  }

  function futureBufferSec(spawnLimit: number): number {
    const baseSpeed = game.speed * game.speedMul;
    const ms = game.runtime ? game.runtime.minSpeed : 1;
    const minSpeed = ms >= 0 ? ms : 1;
    return -spawnLimit / (baseSpeed * minSpeed) + 0.3;
  }

  function timeWindow(curTime: number, spawnLimit: number): { first: number; last: number } {
    const pastBuffer = 0.3 + (game.maxSlideSpan || 0);
    const futureBuffer = futureBufferSec(spawnLimit);
    const pastTh = curTime - pastBuffer;
    const futureTh = curTime + futureBuffer;
    let lo = 0;
    let hi = game.notes.length;
    let mid = 0;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (game.notes[mid].timeSec < pastTh) lo = mid + 1;
      else hi = mid;
    }
    const first = lo;
    lo = first;
    hi = game.notes.length;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (game.notes[mid].timeSec <= futureTh) lo = mid + 1;
      else hi = mid;
    }
    return { first, last: lo };
  }

  let negStamp: Int32Array | null = null;
  let negCand: Int32Array | null = null;
  let negFrame = 0;

  function renderWindow(
    curTime: number,
    spawnLimit: number,
  ): { first: number; last: number; order: Int32Array | null } {
    const rt = game.runtime;
    if (!rt || !rt.hasNegativeSpeed) {
      const w = timeWindow(curTime, spawnLimit);
      return { first: w.first, last: w.last, order: null };
    }
    const u = game.speed * game.speedMul;
    if (rt.notesByLayerDist && u > 0) {
      if (!negStamp || negStamp.length !== game.notes.length) {
        negStamp = new Int32Array(game.notes.length);
      }
      if (!negCand || negCand.length < game.notes.length) {
        negCand = new Int32Array(game.notes.length);
      }
      const frame = ++negFrame;
      const n = appendVisibleLayerCandidates(
        rt,
        rt.layerCurDist,
        u,
        spawnLimit,
        6,
        negCand,
        negStamp,
        frame,
        0,
      );
      if (n >= 0) return { first: 0, last: n, order: negCand };
    }
    return { first: 0, last: game.notes.length, order: null };
  }

  function noteZPos(baseSpeed: number, noteDist: number, curDist: number): number {
    return noteZPos2D(JUDGE_Z, baseSpeed, noteDist, curDist);
  }

  const slideNodesCache = new WeakMap<PreparedNote, SlideNodeView[]>();
  function getAllSlideNodes(note: PreparedNote): SlideNodeView[] {
    let nodes = slideNodesCache.get(note);
    if (!nodes) {
      nodes = [
        {
          x: note.x,
          y: note.y,
          timeSec: note.timeSec,
          angle: note.angle ?? 0,
          easing: note.easing ?? 'linear',
          scrollDist: note.scrollDist,
        },
      ];
      if (note.resolvedNodes) {
        for (const rn of note.resolvedNodes) {
          nodes.push({
            x: rn.x,
            y: rn.y,
            timeSec: rn.timeSec,
            angle: rn.angle ?? 0,
            easing: rn.easing ?? 'linear',
            scrollDist: rn.scrollDist,
          });
        }
      }
      slideNodesCache.set(note, nodes);
    }
    const off = offOf2D(note);
    const angRad = off.angle * (Math.PI / 180);
    applyLayerTransform(note.x, note.y, off, nodes[0]);
    nodes[0].angle = (note.angle ?? 0) + angRad;
    if (note.resolvedNodes) {
      for (let i = 0; i < note.resolvedNodes.length; i++) {
        const rn = note.resolvedNodes[i];
        applyLayerTransform(rn.x, rn.y, off, nodes[i + 1]);
        nodes[i + 1].angle = (rn.angle ?? 0) + angRad;
      }
    }
    return nodes;
  }

  function getSlideRt(noteId: string, nodeCount: number): SlideRt {
    let rt = game.slideStates[noteId];
    if (!rt || rt.nodes.length !== nodeCount) {
      rt = { boundPointerIds: {}, nodes: [], headReleasePending: false };
      for (let i = 0; i < nodeCount; i++) {
        rt.nodes.push({
          judged: false,
          missLocked: false,
          everInZone: false,
          lastInsideTime: null,
          lastInsidePointerId: null,
          arrivalChecked: false,
          tailLockedSPerfect: false,
          earlySPLocked: false,
          earlyTouchIds: [],
        });
      }
      game.slideStates[noteId] = rt;
    }
    return rt;
  }

  function processEvents(curTime: number): void {
    const evts = game.events;
    while (game.nextEventIdx < evts.length && evts[game.nextEventIdx].timeSec <= curTime) {
      const evt = evts[game.nextEventIdx];
      if (evt.eventType === 'speed_change' && typeof evt.speed === 'number') {
        game.currentSpeedMul = evt.speed;
      } else if (evt.eventType === 'text_display') {
        game.currentText = evt.text || '';
        const dur = typeof evt.textDuration === 'number' ? evt.textDuration : 2;
        game.currentTextTimeout = curTime + dur;
      } else if (evt.eventType === 'note_color_change' && evt.noteColor) {
        game.currentNoteColor = evt.noteColor;
      } else if (evt.eventType === 'bg_change') {
        applyBgChange(evt.gradientStart, evt.gradientEnd, evt.duration, evt.easing, curTime);
      }
      game.nextEventIdx++;
    }
    if (game.currentText && curTime > game.currentTextTimeout) game.currentText = null;
  }

  function processSlide(note: PreparedNote, curTime: number): void {
    if (note.fake) return;
    const allNodes = getAllSlideNodes(note);
    const rt = getSlideRt(note.id, allNodes.length);

    _slidePtrs.length = 0;
    for (const pid in game.pointers) {
      if (!Object.prototype.hasOwnProperty.call(game.pointers, pid)) continue;
      const p = game.pointers[pid];
      pushSlidePtrStr(pid, p.x, p.y, p.down);
    }

    processSlideCore<string>({
      nodes: allNodes,
      rt: rt as unknown as SlideJudgeState<string>,
      bound: recordBinding(rt.boundPointerIds),
      pointers: _slidePtrs,
      curTime,
      autoPlay: game.autoPlay,
      commit: (idx, j, dtMs) => {
        const nd = allNodes[idx];
        commitJudge(note.id + '#' + idx, j, dtMs, undefined, undefined, 'slide');
        if (j !== 'Miss') {
          if (!isAnswerSoundEnabled()) globalAudio.playHitSound('slide');
          const rawNode = idx === 0 ? note : note.resolvedNodes?.[idx - 1];
          const lo = layerOffAtIdx2D(layerIdxOf2D(note), nd.timeSec);
          const lp = { x: 0, y: 0 };
          applyLayerTransform(rawNode ? rawNode.x : note.x, rawNode ? rawNode.y : note.y, lo, lp);
          const lAng = (rawNode ? (rawNode.angle ?? 0) : (note.angle ?? 0)) + lo.angle * (Math.PI / 180);
          spawnBurst(lp.x, lp.y, j, 'slide', lAng);
        }
      },
    });
  }

  function isAnyPointerInside(x: number, y: number, half: number): boolean {
    for (const pid in game.pointers) {
      if (!Object.prototype.hasOwnProperty.call(game.pointers, pid)) continue;
      const p = game.pointers[pid];
      if (!p.active) continue;
      if (Math.abs(p.x - x) < half && Math.abs(p.y - y) < half) return true;
    }
    return false;
  }

  function effectivePos2D(n: PreparedNote): { x: number; y: number } {
    const o = offOf2D(n);
    if (o.x === 0 && o.y === 0 && o.angle === 0) return n;
    const out = { x: 0, y: 0 };
    applyLayerTransform(n.x, n.y, o, out);
    return out;
  }

  const tapEnv2D: TapHitEnv<PreparedNote> = {
    getEffectivePos: effectivePos2D,
    isJudged: (n) => !!game.judged[n.id],
  };

  const touchEnv2D: TouchJudgeEnv<PreparedNote> = {
    getEffectivePos: effectivePos2D,
    isAnyPointerInside,
    findHitTimeInWindow: (x, y, half, winStart, winEnd) =>
      findPointerHitTimeInWindow(pointerTimeline, x, y, half, winStart, winEnd, false),
  };

  function getLiveChartTime2D(): number {
    return globalAudio.isRunning() ? globalAudio.getCurrentTime() : game.curTime;
  }

  function recordMoveSample(
    sx: number,
    sy: number,
    pid: string,
    down: boolean,
    active: boolean,
    timeStamp?: number,
  ): void {
    const p = getProps();
    if (p.isEditorMode || !p.isPlaying) return;
    const w = screenToWorld(sx, sy);
    const rawT = eventToChartTime(
      timeStamp,
      performance.now(),
      getLiveChartTime2D(),
      globalAudio.getPlaybackRate(),
    );
    recordPointerSample(pointerTimeline, pid, w.x, w.y, down, active, applyJudgeOffset(rawT));
  }

  function processTouchNote(note: PreparedNote, curTime: number): void {
    if (note.fake) return;
    let track = game.touchStates[note.id];
    if (!track) {
      track = createTouchJudgeState();
      game.touchStates[note.id] = track;
    }
    const dec = processTouchCore(note, curTime, game.autoPlay, track, touchEnv2D, tapJudgeDeps);
    if (!dec) return;
    const lo = landingOffOf2D(note);
    const lp = { x: 0, y: 0 };
    applyLayerTransform(note.x, note.y, lo, lp);
    const lAng = (note.angle ?? 0) + lo.angle * (Math.PI / 180);
    if (dec.judgement === 'Miss') {
      commitJudge(
        note.id,
        'Miss',
        dec.dtMs,
        lp.x,
        lp.y,
        'touch',
        lAng,
      );
      return;
    }
    commitJudge(note.id, dec.judgement, dec.dtMs, lp.x, lp.y, 'touch', lAng);
    if (!isAnswerSoundEnabled()) globalAudio.playHitSound('touch');
    spawnBurst(lp.x, lp.y, dec.judgement, 'touch', lAng);
  }

  function processAllNotes(curTime: number): void {
    const judgeTime = applyJudgeOffset(curTime);
    if (judgeTime < game.lastJudgeTime - 0.5) {
      game.judgeCursor = 0;
      clearPointerTimeline(pointerTimeline);
    }
    game.lastJudgeTime = judgeTime;

    const futureCutoff = judgeTime + HIT_WINDOW_MS / 1000 + 0.05;
    let cursor = game.judgeCursor;
    if (cursor < 0 || cursor > game.notes.length) cursor = 0;
    while (cursor < game.notes.length) {
      const cn = game.notes[cursor];
      if (cn.fake) {
        cursor++;
        continue;
      }
      if (cn.type === 'slide') {
        const count = 1 + (cn.resolvedNodes?.length ?? 0);
        const rt = game.slideStates[cn.id];
        let allDone = !!rt && rt.nodes.length === count;
        if (allDone && rt) {
          for (let k = 0; k < rt.nodes.length; k++) {
            if (!rt.nodes[k].judged) {
              allDone = false;
              break;
            }
          }
        }
        if (!allDone) break;
        cursor++;
      } else {
        if (!game.judged[cn.id]) break;
        cursor++;
      }
    }
    game.judgeCursor = cursor;

    for (let i = cursor; i < game.notes.length; i++) {
      const n = game.notes[i];
      if (n.timeSec > futureCutoff) break;
      if (n.fake) continue;
      if (n.type === 'slide') {
        processSlide(n, judgeTime);
      } else if (n.type === 'touch') {
        if (!game.judged[n.id]) processTouchNote(n, judgeTime);
      } else {
        if (!game.autoPlay && !game.judged[n.id] && judgeTime > n.timeSec + HIT_WINDOW_MS / 1000) {
          const lo = landingOffOf2D(n);
          const lp = { x: 0, y: 0 };
          applyLayerTransform(n.x, n.y, lo, lp);
          commitJudge(n.id, 'Miss', 0, lp.x, lp.y, 'tap', (n.angle ?? 0) + lo.angle * (Math.PI / 180));
        } else if (game.autoPlay && !game.judged[n.id] && judgeTime >= n.timeSec) {
          const dt = (judgeTime - n.timeSec) * 1000;
          const lo = landingOffOf2D(n);
          const lp = { x: 0, y: 0 };
          applyLayerTransform(n.x, n.y, lo, lp);
          commitJudge(n.id, 'S-Perfect', dt);
          if (!isAnswerSoundEnabled()) globalAudio.playHitSound('tap');
          spawnBurst(lp.x, lp.y, 'S-Perfect', 'tap', (n.angle ?? 0) + lo.angle * (Math.PI / 180));
        }
      }
    }
    prunePointerTimeline(pointerTimeline, judgeTime - 0.5);
  }

  let tapNotesCache: PreparedNote[] | null = null;
  let tapNotesCacheKey: PreparedNote[] | null = null;
  function getTapNotes(): PreparedNote[] {
    if (tapNotesCache && tapNotesCacheKey === game.notes) return tapNotesCache;
    tapNotesCache = game.notes.filter((n) => n.type === 'tap');
    tapNotesCacheKey = game.notes;
    return tapNotesCache;
  }

  function timeWindowOf(
    notes: PreparedNote[],
    curTime: number,
    spawnLimit: number,
  ): { first: number; last: number } {
    const pastBuffer = 0.3 + (game.maxSlideSpan || 0);
    const futureBuffer = futureBufferSec(spawnLimit);
    const pastTh = curTime - pastBuffer;
    const futureTh = curTime + futureBuffer;
    let lo = 0,
      hi = notes.length,
      mid = 0;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (notes[mid].timeSec < pastTh) lo = mid + 1;
      else hi = mid;
    }
    const first = lo;
    lo = first;
    hi = notes.length;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (notes[mid].timeSec <= futureTh) lo = mid + 1;
      else hi = mid;
    }
    return { first, last: lo };
  }

  function handleTapInput(sx: number, sy: number, pid: string, type: string, eventTimeStamp?: number): void {
    const p = getProps();
    if (p.isEditorMode) {
      getHandleEditorDown()(sx, sy, pid);
      return;
    }
    if (!p.isPlaying || game.autoPlay) return;
    const w = screenToWorld(sx, sy);
    game.pointers[pid] = { x: w.x, y: w.y, down: true, active: true, type };
    const curTime = eventToChartTime(
      eventTimeStamp,
      performance.now(),
      getLiveChartTime2D(),
      globalAudio.getPlaybackRate(),
    );
    const tapNotes = getTapNotes();
    const judgeTime = applyJudgeOffset(curTime);
    recordPointerSample(pointerTimeline, pid, w.x, w.y, true, true, judgeTime);
    const win = timeWindowOf(tapNotes, curTime, -game.renderDist);
    const debugTap = isInputDebugEnabled();
    const nearby = debugTap
      ? tapNotes
          .filter((n) => n.type === 'tap' && !n.fake && Math.abs((judgeTime - n.timeSec) * 1000) <= 400)
          .slice(0, 16)
          .map((n) => {
            const ep = effectivePos2D(n);
            return {
              id: n.id,
              timeSec: n.timeSec,
              dtMs: Math.round((judgeTime - n.timeSec) * 1000),
              x: ep.x,
              y: ep.y,
              dx: Math.round((w.x - ep.x) * 1000) / 1000,
              dy: Math.round((w.y - ep.y) * 1000) / 1000,
              judged: game.judged[n.id],
            };
          })
      : [];
    const dec = judgeTapCore(
      tapNotes.slice(win.first, win.last),
      w.x,
      w.y,
      judgeTime,
      tapEnv2D,
      tapJudgeDeps,
    );
    if (debugTap) {
      const pointers: Record<string, unknown> = {};
      for (const key of Object.keys(game.pointers)) {
        const p = game.pointers[key];
        pointers[key] = { x: p.x, y: p.y, down: p.down, active: p.active, type: p.type };
      }
      logInputDebug('2d-tap-decision', {
        pid,
        type,
        eventTimeStamp,
        rawChartTime: curTime,
        judgeTime,
        worldX: w.x,
        worldY: w.y,
        screenX: sx,
        screenY: sy,
        pointers,
        nearby,
        hit: dec ? { id: dec.note.id, judgement: dec.judgement, dtMs: dec.dtMs } : null,
      });
    }
    if (!dec) return;
    commitJudge(dec.note.id, dec.judgement, dec.dtMs);
    if (!isAnswerSoundEnabled()) globalAudio.playHitSound('tap');
    const lo = landingOffOf2D(dec.note);
    const lp = { x: 0, y: 0 };
    applyLayerTransform(dec.note.x, dec.note.y, lo, lp);
    spawnBurst(lp.x, lp.y, dec.judgement, 'tap', (dec.note.angle ?? 0) + lo.angle * (Math.PI / 180));
  }

  function handleReleaseInput(pid: string): void {
    delete game.pointers[pid];
  }

  const pendingMoves: Record<
    string,
    { sx: number; sy: number; down: boolean; active: boolean; type: string }
  > = {};

  function flushPointerMoves(): void {
    for (const pid in pendingMoves) {
      const pm = pendingMoves[pid];
      const w = screenToWorld(pm.sx, pm.sy);
      const ex = game.pointers[pid];
      if (ex) {
        ex.x = w.x;
        ex.y = w.y;
        ex.down = pm.down;
        ex.active = pm.active;
        ex.type = pm.type;
      } else {
        game.pointers[pid] = { x: w.x, y: w.y, down: pm.down, active: pm.active, type: pm.type };
      }
    }
  }

  return {
    game,
    noteById,
    pendingMoves,
    layerIdxOf2D,
    offOf2D,
    layerOffAtIdx2D,
    landingOffOf2DInto,
    setBgMedia2D,
    syncEditorChart,
    resetGame,
    tickBgTransition,
    renderWindow,
    noteZPos,
    getAllSlideNodes,
    getSlideRt,
    processEvents,
    processAllNotes,
    handleTapInput,
    handleReleaseInput,
    recordMoveSample,
    flushPointerMoves,
  };
}
