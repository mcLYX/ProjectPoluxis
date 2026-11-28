import type {
  ChartData,
  EasingType,
  EventData,
  LayerData,
  NoteData,
  NoteType,
  SlideNodeData,
} from '../../types/game';

function r4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clampX(x: number): number {
  return r2(Math.max(-2.4, Math.min(2.4, x)));
}

function clampY(y: number): number {
  return r2(Math.max(-1.5, Math.min(1.5, y)));
}


/**
 * Procedural chart builder for "Cinder to Crystal"
 * (Hard Lv.12, 184 BPM, 100 bars = 400 beats, ~130.4s, schemaVersion 'v2').
 *
 * Music-First Lv.12 Choreography Architecture:
 *  - Instrument-to-Space Register Mapping:
 *      * Low / Heavy (KD, pulseBass, subReese, low clang) -> Lower plane (y < 0, down to -1.5)
 *      * High / Bright (OH cymbals, glassBell, crystalChoir, high neonLead) -> Upper plane (y > 0, up to +1.5)
 *      * Mid / Sweeps (SN, acidScream, cyberArp) -> Mid & diagonal sweeping lanes
 *  - Micro-Phrase Motif Transitions (3-5-3 / 3+2+2 / 3+3+2):
 *      * Smooth coherent geometry INSIDE each motif cell (and <= 1.25u on 16th runs);
 *      * Bold cross-plane relocations BETWEEN motif cells to break monotonous L-R loops.
 *  - Rich Two-Finger Variety: diagonal/vertical two-finger splits, same-hand
 *    2-3 note mini-runs (LLR / RRL / LLRR), guided cross-hand (198-212, 256-264),
 *    and strictly 2 brief endurance ("硬抗") spots (74-78, 304-307.5).
 *  - Tap vs Touch discipline (zero stray touches in dense tap runs), sparse
 *    guided dead-center (0, 0) (<= 4 hits, zero occlusion), ±2.4 / ±1.5 reach,
 *    and 'sv-master' lockstep AQ SV glitches.
 */
function buildCinderToCrystalNotes(): NoteData[] {
  const notes: NoteData[] = [];
  let seq = 1;

  const place = (
    _hand: 'L' | 'R',
    beat: number,
    x: number,
    y: number,
    type: NoteType,
    extra?: Partial<Omit<NoteData, 'id' | 'beat' | 'x' | 'y' | 'type'>>,
  ) => {
    notes.push({
      id: `c2c-${seq++}`,
      beat: r2(beat),
      x: clampX(x),
      y: clampY(y),
      type,
      ...extra,
    });
  };

  const placeDouble = (
    beat: number,
    lx: number,
    ly: number,
    rx: number,
    ry: number,
    lType: 'tap' | 'touch' = 'tap',
    rType: 'tap' | 'touch' = 'tap',
    color?: string,
    angleL?: number,
    angleR?: number,
    layerIdL?: string,
    layerIdR?: string,
  ) => {
    place('L', beat, lx, ly, lType, {
      ...(color ? { color } : {}),
      ...(angleL !== undefined ? { angle: angleL } : {}),
      ...(layerIdL ? { layerId: layerIdL } : {}),
    });
    place('R', beat, rx, ry, rType, {
      ...(color ? { color } : {}),
      ...(angleR !== undefined ? { angle: angleR } : {}),
      ...(layerIdR ? { layerId: layerIdR } : {}),
    });
  };

  const placeSlide = (
    hand: 'L' | 'R',
    beat: number,
    x: number,
    y: number,
    nodes: SlideNodeData[],
    easing: EasingType = 'sine-io',
    color?: string,
    layerId?: string,
  ) => {
    notes.push({
      id: `c2c-${seq++}`,
      beat: r2(beat),
      x: clampX(x),
      y: clampY(y),
      type: 'slide',
      easing,
      ...(color ? { color } : {}),
      ...(layerId ? { layerId } : {}),
      nodes: nodes.map((n) => ({
        ...n,
        beat: r2(n.beat),
        x: clampX(n.x),
        y: clampY(n.y),
      })),
    });
    void hand;
  };

  const placeMotif = (
    hits: Array<{ hand: 'L' | 'R'; beat: number; x: number; y: number; color?: string; layerId?: string }>,
    type: NoteType = 'tap',
  ) => {
    for (const h of hits) {
      place(h.hand, h.beat, h.x, h.y, type, {
        ...(h.color ? { color: h.color } : {}),
        ...(h.layerId ? { layerId: h.layerId } : {}),
      });
    }
  };

  // ============================================================================
  // 01. Ember Forging (磨砺) — Bars 1-16 (Beats 0-64)
  // ============================================================================
  // 1A. Beats 0-16: Sparse 7/8 Anvil (low) vs Glitch Sparks (high)
  placeDouble(0, -2.4, -1.15, 2.4, -1.15, 'tap', 'tap', '#ff6b35', -18, 18);
  place('R', 1.5, 1.55, 0.75, 'tap', { color: '#fbbf24' });
  place('L', 2.5, -1.65, -0.95, 'tap', { angle: -12 });
  place('R', 3.0, 2.2, 1.25, 'tap', { color: '#fbbf24' });

  // Cycle 2 (3.5-7.0): Low-left anvil slide + 2-hit right upper spark motif (R-R!)
  placeSlide('L', 3.5, -2.4, -1.35, [{ beat: 4.75, x: -0.9, y: -0.65 }], 'xiyo', '#ff6b35');
  place('R', 5.0, 1.85, 0.95, 'tap', { angle: 12 });
  place('R', 6.0, 1.35, 1.35, 'tap', { angle: 8 });
  place('L', 6.5, -1.9, 1.1, 'tap', { color: '#fbbf24' });

  // Cycle 3 (7.0-10.5): Mirror low-right anvil slide + L-L upper hits
  placeSlide('R', 7.0, 2.4, -1.35, [{ beat: 8.25, x: 0.9, y: -0.65 }], 'xiyo', '#ff6b35');
  place('L', 8.5, -1.85, 0.95, 'tap', { angle: -12 });
  place('L', 9.5, -1.35, 1.35, 'tap', { angle: -8 });
  place('R', 10.0, 1.9, 1.1, 'tap', { color: '#fbbf24' });

  // Cycle 4 (10.5-16.0): Walk into solitary dead-center (0, 0) #1 at 12.0 -> vertical split!
  place('L', 10.5, -1.5, -0.7, 'tap');
  place('L', 11.25, -0.75, -0.35, 'tap');
  place('L', 12.0, 0.0, 0.0, 'tap', { color: '#fbbf24' });
  place('R', 13.5, 1.85, 1.15, 'tap', { color: '#fbbf24' });
  placeDouble(14.0, -0.35, -1.5, 0.35, 1.5, 'tap', 'tap', '#ff6b35');
  place('R', 15.0, 1.35, 1.1, 'tap');
  place('L', 15.5, -1.35, -1.1, 'tap', { color: '#fbbf24' });

  // 1B. Beats 16-44: 8 x 7/8 Driving Groove (3+2+2 motif cells with LLR / RRL & register jumps!)
  placeDouble(16.0, -2.4, -1.35, 2.4, -1.35, 'tap', 'tap', '#ff6b35');
  place('L', 17.0, -1.55, -0.95, 'tap');
  place('R', 17.5, 1.55, -0.95, 'tap', { color: '#fbbf24' });
  place('R', 18.5, 1.95, 1.25, 'tap', { color: '#ff6b35' });
  place('L', 19.0, -1.95, 1.25, 'tap');

  // Cycle 1 (19.5-23): L holds low-to-mid slide (only 2 R hits during hold) -> 22.25 spark
  placeSlide('L', 19.5, -2.4, -0.8, [{ beat: 20.75, x: -1.15, y: 0.35 }], 'sine-out', '#ff6b35');
  place('R', 19.5, 2.4, 0.9, 'tap', { color: '#ff6b35' });
  place('R', 20.5, 1.7, 1.3, 'tap');
  place('L', 21.5, -1.6, -1.25, 'tap', { color: '#fbbf24' });
  place('R', 22.0, 1.85, -1.15, 'tap', { color: '#ff6b35' });
  place('R', 22.25, 2.15, -0.15, 'tap', { color: '#fbbf24' });
  place('L', 22.5, -2.2, 0.85, 'tap');

  // Cycle 2 (23-26.5): 3-note bottom-left climb (L-L-R) -> jump to 4-note upper-right sweep!
  placeDouble(23.0, -2.4, -1.5, 2.4, 1.5, 'tap', 'tap', '#ff6b35');
  placeMotif([
    { hand: 'L', beat: 23.5, x: -1.8, y: -1.15 },
    { hand: 'L', beat: 24.0, x: -1.2, y: -0.85 },
    { hand: 'R', beat: 24.5, x: 1.8, y: 1.15, color: '#fbbf24' },
    { hand: 'R', beat: 25.0, x: 1.15, y: 1.4 },
    { hand: 'L', beat: 25.5, x: -0.95, y: 1.25, color: '#ff6b35' },
    { hand: 'R', beat: 26.0, x: 0.75, y: 1.45 },
  ]);

  // Cycle 3 (26.5-30): Bottom-Right 3-note bass -> Upper-Left 4-note glitch burst (29.25)!
  placeDouble(26.5, -2.2, 1.25, 2.2, -1.25, 'tap', 'tap', '#ff6b35');
  placeMotif([
    { hand: 'R', beat: 27.0, x: 1.65, y: -1.35 },
    { hand: 'R', beat: 27.5, x: 1.0, y: -1.45 },
    { hand: 'L', beat: 28.0, x: -1.65, y: 1.15, color: '#fbbf24' },
    { hand: 'L', beat: 28.5, x: -1.1, y: 1.45 },
    { hand: 'R', beat: 29.0, x: 1.9, y: 0.75, color: '#ff6b35' },
    { hand: 'L', beat: 29.25, x: -2.4, y: 0.0, color: '#fbbf24' },
    { hand: 'R', beat: 29.5, x: 2.4, y: 0.0, color: '#fbbf24' },
  ]);

  // Cycle 4 (30-33.5): L low-to-high slide (only 1 R hit during hold) -> R-R-L-L
  placeSlide('L', 30.0, -2.4, -1.2, [{ beat: 31.0, x: -0.95, y: 1.3 }], 'xoyi', '#ff6b35');
  place('R', 30.0, 2.4, -1.2, 'tap', { color: '#fbbf24' });
  place('R', 30.5, 1.85, -0.75, 'tap');
  placeMotif([
    { hand: 'R', beat: 31.5, x: 1.95, y: 0.85, color: '#fbbf24' },
    { hand: 'R', beat: 32.0, x: 1.35, y: 1.35 },
    { hand: 'L', beat: 32.5, x: -1.55, y: -1.05, color: '#ff6b35' },
    { hand: 'L', beat: 33.0, x: -2.15, y: -1.35 },
  ]);

  // Cycle 5 (33.5-37): Vertical split -> 5-note diagonal cascade + 36.25 spark!
  placeDouble(33.5, -0.35, -1.5, 0.35, 1.5, 'tap', 'tap', '#ff6b35');
  placeMotif([
    { hand: 'R', beat: 34.0, x: 1.1, y: 1.25 },
    { hand: 'R', beat: 34.5, x: 1.85, y: 0.9 },
    { hand: 'L', beat: 35.0, x: -1.85, y: -0.9, color: '#fbbf24' },
    { hand: 'L', beat: 35.5, x: -1.15, y: -1.25 },
    { hand: 'R', beat: 36.0, x: 2.1, y: -0.5, color: '#ff6b35' },
    { hand: 'L', beat: 36.25, x: -2.25, y: 1.2, color: '#fbbf24' },
    { hand: 'R', beat: 36.5, x: 2.25, y: 1.2 },
  ]);

  // Cycle 6 (37-40.5): R low-to-high slide (1 L hit during hold) -> L-L-R-R
  placeSlide('R', 37.0, 2.4, -1.1, [{ beat: 38.0, x: 1.15, y: 1.35 }], 'xoyi', '#ff6b35');
  place('L', 37.0, -2.4, -1.1, 'tap', { color: '#fbbf24' });
  place('L', 37.5, -1.75, -0.65, 'tap');
  placeMotif([
    { hand: 'L', beat: 38.5, x: -1.9, y: 1.1, color: '#fbbf24' },
    { hand: 'L', beat: 39.0, x: -1.25, y: 1.45 },
    { hand: 'R', beat: 39.5, x: 1.75, y: -1.15, color: '#ff6b35' },
    { hand: 'R', beat: 40.0, x: 2.25, y: -1.45 },
  ]);

  // Cycle 7 (40.5-44): Low slam -> 3-note bass -> 4-note rising 16th burst (43.0-43.75)!
  placeDouble(40.5, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#ff6b35');
  placeMotif([
    { hand: 'L', beat: 41.0, x: -1.75, y: -1.15 },
    { hand: 'L', beat: 41.5, x: -1.1, y: -0.85 },
    { hand: 'R', beat: 42.0, x: 1.55, y: -0.95 },
    { hand: 'L', beat: 42.5, x: -2.0, y: 0.45, color: '#fbbf24' },
    { hand: 'R', beat: 42.75, x: 2.0, y: 0.45, color: '#fbbf24' },
    { hand: 'L', beat: 43.0, x: -1.3, y: 0.95, color: '#ff2e4c' },
    { hand: 'R', beat: 43.25, x: 1.3, y: 0.95, color: '#ff2e4c' },
  ]);

  // 1C. Beats 44-64: 4 x 5/4 Forge Escalation -> 1-Beat Dead Silence (63-64)
  for (let c = 0; c < 4; c++) {
    const b = 44 + c * 5;
    const sSign = c % 2 === 0 ? -1 : 1;

    if (c < 3) {
      placeDouble(b, -2.4, -1.4, 2.4, -1.4, 'tap', 'tap', '#ff2e4c', -20, 20);
      if (c % 2 === 0) {
        placeMotif([
          { hand: 'L', beat: b + 0.5, x: -1.85, y: -0.95 },
          { hand: 'L', beat: b + 1.0, x: -1.3, y: -0.45 },
          { hand: 'R', beat: b + 1.5, x: 1.75, y: 0.65, color: '#fbbf24' },
          { hand: 'R', beat: b + 2.0, x: 1.15, y: 1.15, color: '#ff2e4c' },
        ]);
      } else {
        placeMotif([
          { hand: 'R', beat: b + 0.5, x: 1.85, y: -0.95 },
          { hand: 'R', beat: b + 1.0, x: 1.3, y: -0.45 },
          { hand: 'L', beat: b + 1.5, x: -1.75, y: 0.65, color: '#fbbf24' },
          { hand: 'L', beat: b + 2.0, x: -1.15, y: 1.15, color: '#ff2e4c' },
        ]);
      }

      placeSlide(
        sSign === -1 ? 'L' : 'R',
        b + 2.5,
        sSign * 2.25,
        -0.5,
        [{ beat: b + 3.5, x: sSign * 2.4, y: 0.85 }],
        'sine-io',
        '#ff4d2d',
      );
      const otherH = sSign === -1 ? 'R' : 'L';
      place(otherH, b + 3.0, -sSign * 1.95, -0.85, 'tap', { color: '#fbbf24' });

      placeDouble(b + 4.0, -2.15, 1.25, 2.15, 1.25, 'tap', 'tap', '#ff2e4c');
      place(sSign === -1 ? 'L' : 'R', b + 4.25, sSign * 1.4, 1.45, 'tap', { color: '#fbbf24' });
      place(otherH, b + 4.5, -sSign * 1.4, 1.45, 'tap');
    } else {
      placeDouble(b, -2.4, -1.4, 2.4, -1.4, 'tap', 'tap', '#ff2e4c');
      placeMotif([
        { hand: 'L', beat: b + 0.5, x: -1.7, y: -0.9 },
        { hand: 'L', beat: b + 1.0, x: -1.15, y: -0.3 },
        { hand: 'R', beat: b + 1.5, x: 1.75, y: 0.3, color: '#fbbf24' },
        { hand: 'R', beat: b + 2.0, x: 1.15, y: 0.85, color: '#ff2e4c' },
        { hand: 'L', beat: b + 2.5, x: -1.9, y: 0.75 },
        { hand: 'R', beat: b + 3.0, x: 1.85, y: 0.55, color: '#ff2e4c' },
        { hand: 'L', beat: b + 3.25, x: -1.55, y: 1.05, color: '#fbbf24' },
        { hand: 'R', beat: b + 3.5, x: 1.35, y: 1.05, color: '#fbbf24' },
        { hand: 'L', beat: b + 3.75, x: -0.95, y: 1.45, color: '#f43f5e' },
      ]);
    }
  }

  // ============================================================================
  // 02. Crushing Pressure (压迫) — Bars 17-38 (Beats 64-152)
  // Strictly ONE endurance spot here: Beats 74-78 (c === 2)!
  // ============================================================================
  for (let c = 0; c < 8; c++) {
    const b = 64 + c * 5;
    const leftHold = c % 2 === 0;
    const hHand: 'L' | 'R' = leftHold ? 'L' : 'R';
    const tHand: 'L' | 'R' = leftHold ? 'R' : 'L';
    const hSign = leftHold ? -1 : 1;
    const tSign = -hSign;

    if (c === 2) {
      // ENDURANCE ("硬抗") SPOT #1 (Beats 74-78):
      placeSlide(
        'L',
        b,
        -2.3,
        -1.25,
        [
          { beat: b + 1.5, x: -1.45, y: -0.4 },
          { beat: b + 3.5, x: -2.25, y: -1.1 },
        ],
        'sine-io',
        '#9333ea',
        'reese-anchor',
      );
      placeMotif([
        { hand: 'R', beat: b, x: 2.4, y: -1.2, color: '#c084fc' },
        { hand: 'R', beat: b + 0.5, x: 1.95, y: -0.5 },
        { hand: 'R', beat: b + 1.0, x: 1.5, y: 0.2 },
        { hand: 'R', beat: b + 1.5, x: 1.1, y: 0.9, color: '#f43f5e' },
        { hand: 'R', beat: b + 2.0, x: 1.65, y: 1.3, color: '#c084fc' },
        { hand: 'R', beat: b + 2.5, x: 2.2, y: 0.75 },
        { hand: 'R', beat: b + 3.0, x: 2.0, y: 0.0, color: '#a855f7' },
        { hand: 'R', beat: b + 3.5, x: 1.65, y: -0.75 },
      ]);
      placeDouble(b + 4.0, -2.0, 1.15, 2.0, -1.15, 'tap', 'tap', '#f43f5e');
      place('L', b + 4.5, -2.4, 0.0, 'tap', { color: '#f43f5e' });
    } else {
      // Standard 5/4: 2.5-beat 'reese-anchor' low slide with ONLY 2 sparse SN accents during hold!
      placeSlide(
        hHand,
        b,
        hSign * 2.3,
        -1.2,
        [
          { beat: b + 1.25, x: hSign * 1.35, y: -0.55 },
          { beat: b + 2.5, x: hSign * 2.3, y: -0.95 },
        ],
        leftHold ? 'xiyo' : 'xoyi',
        '#9333ea',
        'reese-anchor',
      );
      place(tHand, b, tSign * 2.4, -1.25, 'tap', { color: '#c084fc', angle: tSign * 15 });
      place(tHand, b + 1.5, tSign * 1.4, 0.85, 'tap', { color: '#a855f7' });
      place(tHand, b + 2.0, tSign * 0.9, 1.35, 'tap', { color: '#f43f5e' });

      place(hHand, b + 3.0, hSign * 2.0, -1.25, 'tap', { color: '#a855f7' });
      place(hHand, b + 3.5, hSign * 1.4, -0.8, 'tap');
      place(tHand, b + 4.0, tSign * 1.8, 1.15, 'tap', { color: '#c084fc' });
      if (c === 3 || c === 7) {
        place(tHand, b + 4.25, tSign * 2.25, 1.4, 'tap', { color: '#f43f5e' });
        place(hHand, b + 4.5, hSign * 2.4, 0.0, 'tap', { color: '#f43f5e' });
        place(tHand, b + 4.75, tSign * 2.0, -0.35, 'tap', { color: '#e879f9' });
      } else {
        placeDouble(b + 4.5, -2.2, 1.2, 2.2, -1.2, 'tap', 'tap', '#f43f5e');
      }
    }
  }

  // 2B. Beats 104-136: Polymetric 3+3+2 Acid Scream (8 bars)
  for (let bar = 0; bar < 8; bar++) {
    const b = 104 + bar * 4;
    if (bar === 3) {
      placeDouble(b, -2.4, 1.25, 2.4, -1.25, 'tap', 'tap', '#f0abfc');
      placeSlide(
        'L',
        b + 0.5,
        -2.1,
        -1.05,
        [
          { beat: b + 1.5, x: -0.95, y: -0.35 },
          { beat: b + 2.5, x: -1.9, y: -0.95 },
        ],
        'sine-io',
        '#d946ef',
        'reese-anchor',
      );
      place('R', b + 1.0, 1.85, 0.75, 'tap', { color: '#c084fc' });
      place('R', b + 2.0, 1.25, 1.3, 'tap', { color: '#c084fc' });
      placeMotif([
        { hand: 'R', beat: b + 2.75, x: 1.65, y: 0.75, color: '#f43f5e' },
        { hand: 'L', beat: b + 3.0, x: -1.9, y: -0.65, color: '#f43f5e' },
        { hand: 'R', beat: b + 3.5, x: 2.1, y: 0.15, color: '#f0abfc' },
        { hand: 'L', beat: b + 3.75, x: -1.9, y: -0.45, color: '#f0abfc' },
      ]);
    } else if (bar === 7) {
      placeDouble(b, -0.35, 1.5, 0.35, -1.5, 'tap', 'tap', '#fbbf24');
      placeSlide(
        'R',
        b + 0.5,
        2.1,
        -1.05,
        [
          { beat: b + 1.5, x: 0.95, y: -0.35 },
          { beat: b + 2.5, x: 1.95, y: -0.95 },
        ],
        'sine-io',
        '#d946ef',
        'reese-anchor',
      );
      place('L', b + 1.0, -1.55, 1.0, 'tap');
      place('L', b + 2.0, -2.15, 1.35, 'tap', { color: '#fbbf24' });
      placeMotif([
        { hand: 'L', beat: b + 2.75, x: -1.75, y: 0.65, color: '#f43f5e' },
        { hand: 'R', beat: b + 3.0, x: 1.75, y: -0.35, color: '#f43f5e' },
        { hand: 'L', beat: b + 3.5, x: -2.2, y: 0.1, color: '#f0abfc' },
        { hand: 'R', beat: b + 3.75, x: 2.25, y: -0.5, color: '#f0abfc' },
      ]);
    } else if (bar % 2 === 0) {
      const peakA = '#f0abfc';
      placeDouble(b, -2.4, -1.35, 2.4, -1.35, 'tap', 'tap', '#d946ef');
      placeMotif([
        { hand: 'L', beat: b + 0.75, x: -1.8, y: -0.85, color: '#e879f9' },
        { hand: 'L', beat: b + 1.0, x: -1.25, y: -0.3, color: '#c084fc' },
        { hand: 'R', beat: b + 1.5, x: 1.6, y: 0.35, color: peakA },
        { hand: 'R', beat: b + 2.25, x: 2.1, y: 1.2, color: peakA },
      ]);
      placeDouble(b + 3.0, -2.1, 1.3, 2.1, -1.1, 'tap', 'tap', '#d946ef');
      place('L', b + 3.5, -1.45, 0.95, 'tap', { color: '#e879f9' });
    } else {
      const peakA = bar === 1 ? '#fbbf24' : '#f0abfc';
      placeDouble(b, -2.4, 1.35, 2.4, -1.35, 'tap', 'tap', '#d946ef');
      placeMotif([
        { hand: 'R', beat: b + 0.75, x: 1.75, y: -0.85, color: '#e879f9' },
        { hand: 'R', beat: b + 1.0, x: 1.15, y: -0.25, color: '#c084fc' },
        { hand: 'L', beat: b + 1.5, x: -1.75, y: 0.45, color: peakA },
        { hand: 'L', beat: b + 2.25, x: -2.25, y: 1.3, color: peakA },
      ]);
      placeDouble(b + 3.0, -0.35, 1.5, 0.35, -1.5, 'tap', 'tap', '#d946ef');
      place('R', b + 3.5, 1.25, -1.25, 'tap', { color: '#e879f9' });
    }
  }

  // 2C. Beats 136-152: AQ-Style Glitch Overload -> 1.5-Beat Silence Cliff (150.5-152)
  placeDouble(136, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#f43f5e');
  placeMotif([
    { hand: 'L', beat: 136.5, x: -1.8, y: -1.15 },
    { hand: 'L', beat: 137, x: -1.15, y: -0.8 },
    { hand: 'R', beat: 137.5, x: 1.95, y: 1.15 },
    { hand: 'R', beat: 138, x: 1.35, y: 1.4 },
    { hand: 'L', beat: 138.5, x: -1.55, y: 1.15 },
    { hand: 'L', beat: 139, x: -0.95, y: 1.45, color: '#d946ef' },
    { hand: 'R', beat: 139.5, x: 2.4, y: 0.0, color: '#fbbf24' },
  ]);

  placeDouble(140, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#d946ef');
  placeMotif([
    { hand: 'R', beat: 140.5, x: 1.75, y: -0.75 },
    { hand: 'R', beat: 141, x: 1.15, y: -1.3 },
    { hand: 'L', beat: 141.5, x: -1.85, y: -1.25 },
    { hand: 'L', beat: 142, x: -2.2, y: 1.2 },
    { hand: 'R', beat: 142.5, x: 2.2, y: 1.2 },
    { hand: 'L', beat: 143, x: -1.5, y: 1.4 },
    { hand: 'R', beat: 143.25, x: 1.5, y: 1.4, color: '#f43f5e' },
    { hand: 'L', beat: 143.5, x: -0.95, y: 0.95, color: '#fbbf24' },
  ]);

  place('L', 144, -2.4, -1.2, 'tap', { color: '#f43f5e' });
  placeDouble(144.5, -0.35, -1.5, 0.35, 1.5, 'tap', 'tap', '#a855f7');
  placeMotif([
    { hand: 'R', beat: 145, x: 1.55, y: 1.15 },
    { hand: 'R', beat: 145.5, x: 2.2, y: 0.7 },
    { hand: 'L', beat: 146, x: -2.2, y: -0.7 },
    { hand: 'L', beat: 146.5, x: -1.55, y: -1.15, color: '#f43f5e' },
    { hand: 'R', beat: 147, x: 1.8, y: -1.2 },
    { hand: 'L', beat: 147.5, x: -1.8, y: 1.2 },
  ]);

  place('L', 148.25, -2.4, 1.5, 'tap', { color: '#f43f5e' });
  place('R', 148.5, 2.4, 1.5, 'tap', { color: '#c084fc' });
  place('L', 149, -1.85, 0.85, 'tap', { color: '#f43f5e' });
  place('R', 149.5, 1.85, 0.85, 'tap', { color: '#c084fc' });
  placeDouble(150, -1.25, 0.35, 1.25, 0.35, 'touch', 'touch', '#fbbf24');
  place('R', 150.25, 0.65, 0.15, 'touch', { color: '#fbbf24' });
  place('L', 150.5, 0.0, 0.0, 'touch', { color: '#ffffff' });

  // ============================================================================
  // 03. Fracture & Crucible (裂变) — Bars 39-54 (Beats 152-216)
  // ============================================================================
  const bellPhrases: Array<{ start: number; hand: 'L' | 'R' }> = [
    { start: 152, hand: 'L' },
    { start: 160, hand: 'R' },
    { start: 168, hand: 'L' },
    { start: 176, hand: 'R' },
  ];
  for (const ph of bellPhrases) {
    const hHand = ph.hand;
    const oHand = hHand === 'L' ? 'R' : 'L';
    const s = hHand === 'L' ? -1 : 1;
    const o = -s;
    placeSlide(
      hHand,
      ph.start,
      s * 2.3,
      0.35,
      [
        { beat: ph.start + 1.5, x: s * 0.55, y: 1.25 },
        { beat: ph.start + 3.5, x: s * 2.1, y: 0.75 },
      ],
      hHand === 'L' ? 'xiyo' : 'xoyi',
      '#38bdf8',
      'crystal-wing',
    );
    place(oHand, ph.start, o * 2.2, -1.25, 'touch', { color: '#818cf8' });
    place(oHand, ph.start + 2.5, o * 1.45, -0.75, 'touch', { color: '#a5b4fc' });
    place(oHand, ph.start + 4.0, o * 0.95, 1.15, 'touch', { color: '#818cf8' });

    if (ph.start === 152 || ph.start === 168) {
      place(hHand, ph.start + 5.5, s * 1.45, 0.95, 'touch', { color: '#38bdf8', layerId: 'crystal-wing' });
      place(oHand, ph.start + 7.5, o * 1.85, 0.55, 'touch', { color: '#a5b4fc' });
    } else {
      placeDouble(ph.start + 6.0, -2.4, -1.2, 2.4, 1.2, 'tap', 'tap', '#f43f5e');
      place(hHand, ph.start + 6.5, s * 1.8, -0.65, 'tap', { color: '#fb7185' });
      place(oHand, ph.start + 7.0, o * 1.8, 0.65, 'tap', { color: '#f43f5e' });
      place(hHand, ph.start + 7.5, s * 1.35, 1.25, 'tap', { color: '#fbbf24' });
    }
  }

  // 3B. Beats 184-212: 8 x 7/8 Crucible Duel (Choir slides have ONLY 2 sparse bass hits!)
  for (let c = 0; c < 8; c++) {
    const b = 184 + c * 3.5;
    if (c === 0 || c === 2) {
      placeDouble(b, -2.4, -1.35, 2.4, -1.35, 'tap', 'tap', '#d946ef');
      placeMotif([
        { hand: 'L', beat: b + 0.5, x: -1.8, y: -0.85, color: '#e879f9' },
        { hand: 'L', beat: b + 1.0, x: -1.15, y: -0.35, color: '#e879f9' },
        { hand: 'R', beat: b + 1.5, x: 1.75, y: 0.95, color: '#f0abfc' },
        { hand: 'R', beat: b + 2.0, x: 1.15, y: 1.35, color: '#c084fc' },
      ]);
      placeDouble(b + 2.5, -2.1, 1.15, 2.1, -1.15, 'tap', 'tap', '#d946ef');
      place('L', b + 3.0, -1.45, 1.4, 'tap', { color: '#e879f9' });
    } else if (c === 1 || c === 3) {
      const sSign = c === 1 ? 1 : -1;
      const hHand: 'L' | 'R' = c === 1 ? 'R' : 'L';
      const oHand: 'L' | 'R' = c === 1 ? 'L' : 'R';
      const oSign = -sSign;
      placeSlide(
        hHand,
        b,
        sSign * 2.25,
        0.55,
        [
          { beat: b + 1.5, x: sSign * 0.65, y: 1.25 },
          { beat: b + 2.5, x: sSign * 2.15, y: 0.75 },
        ],
        'sine-io',
        '#38bdf8',
        'crystal-wing',
      );
      place(oHand, b, oSign * 2.4, -1.3, 'tap', { color: '#7dd3fc' });
      place(oHand, b + 1.5, oSign * 1.45, -1.15, 'tap', { color: '#e0f2fe' });
      place(hHand, b + 2.5, sSign * 2.15, -0.75, 'tap', { color: '#38bdf8' });
      place(oHand, b + 3.0, oSign * 1.15, 1.25, 'tap', { color: '#bae6fd' });
    } else if (c === 4) {
      placeSlide(
        'L',
        b,
        -2.25,
        0.1,
        [
          { beat: b + 1.0, x: 0.0, y: 1.45 },
          { beat: b + 2.25, x: 2.1, y: 1.1 },
        ],
        'sine-io',
        '#f0abfc',
      );
      place('R', b, 2.25, -0.5, 'tap', { color: '#d946ef' });
      place('R', b + 1.0, 0.0, -1.45, 'tap', { color: '#e879f9' });
      place('R', b + 2.0, -1.65, -1.1, 'tap', { color: '#c084fc' });
      placeDouble(b + 2.5, 2.1, 1.1, -1.95, -0.85, 'tap', 'tap', '#f0abfc');
      place('R', b + 3.0, -2.2, -0.25, 'tap', { color: '#e879f9' });
    } else if (c === 5) {
      placeSlide(
        'L',
        b,
        2.1,
        1.0,
        [
          { beat: b + 1.5, x: 0.85, y: -0.95 },
          { beat: b + 2.5, x: 2.15, y: 0.65 },
        ],
        'sine-io',
        '#38bdf8',
        'crystal-wing',
      );
      place('R', b, -2.35, -1.1, 'tap', { color: '#7dd3fc' });
      place('R', b + 1.5, -1.45, 0.95, 'tap', { color: '#e0f2fe' });
      place('R', b + 2.5, -2.15, -0.55, 'tap', { color: '#38bdf8' });
      place('L', b + 3.0, 1.65, 1.15, 'tap', { color: '#bae6fd' });
    } else if (c === 6) {
      placeSlide(
        'L',
        b,
        2.1,
        0.75,
        [
          { beat: b + 1.0, x: 0.0, y: 1.45 },
          { beat: b + 2.25, x: -2.4, y: 0.0 },
        ],
        'sine-io',
        '#f0abfc',
      );
      place('R', b, -2.1, -0.95, 'tap', { color: '#d946ef' });
      place('R', b + 1.0, 0.0, -1.5, 'tap', { color: '#e879f9' });
      place('R', b + 2.0, 1.65, -1.15, 'tap', { color: '#c084fc' });
      placeDouble(b + 2.5, -2.4, 0.75, 2.15, -0.9, 'tap', 'tap', '#d946ef');
      place('R', b + 3.0, 2.35, -0.15, 'tap', { color: '#e879f9' });
    } else {
      placeSlide(
        'L',
        b,
        -2.3,
        0.4,
        [
          { beat: b + 1.5, x: -0.6, y: 1.25 },
          { beat: b + 2.5, x: -2.2, y: -0.55 },
        ],
        'sine-io',
        '#38bdf8',
        'crystal-wing',
      );
      place('R', b, 2.4, -1.1, 'tap', { color: '#7dd3fc' });
      place('R', b + 1.5, 1.45, 1.1, 'tap', { color: '#e0f2fe' });
      place('R', b + 2.5, 2.1, -0.85, 'tap', { color: '#38bdf8' });
      place('L', b + 3.0, -1.6, -1.1, 'tap', { color: '#bae6fd' });
    }
  }

  // 3C. Beats 212-216: Shatter Point -> 1-Beat Pure Silence (215-216)
  placeDouble(212, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#fb7185');
  placeMotif([
    { hand: 'L', beat: 213.0, x: -1.8, y: -0.65, color: '#7dd3fc' },
    { hand: 'R', beat: 213.25, x: 1.8, y: -0.65, color: '#bae6fd' },
    { hand: 'L', beat: 213.5, x: -1.1, y: -0.25, color: '#e0f2fe' },
    { hand: 'R', beat: 213.75, x: 1.1, y: -0.25, color: '#ffffff' },
  ]);
  placeDouble(214, -0.65, 0.1, 0.65, 0.1, 'tap', 'tap', '#f43f5e');
  place('L', 214.5, 0.0, 0.0, 'tap', { color: '#ffffff' });

  // ============================================================================
  // 04. Crystal Metamorphosis (蜕变) — Bars 55-86 (Beats 216-344)
  // ============================================================================
  for (let block = 0; block < 4; block++) {
    const p = 216 + block * 8;
    const isPeakBlock = block === 1;

    placeDouble(p, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#38bdf8');
    placeMotif([
      { hand: 'L', beat: p + 0.5, x: -1.75, y: -1.15, layerId: 'crystal-wing' },
      { hand: 'L', beat: p + 1.0, x: -1.1, y: -0.8 },
      { hand: 'R', beat: p + 1.5, x: 1.85, y: -0.95, color: '#bae6fd', layerId: 'crystal-wing' },
      { hand: 'R', beat: p + 2.0, x: 2.1, y: 0.9 },
      { hand: 'L', beat: p + 2.5, x: -1.85, y: 1.1 },
      { hand: 'R', beat: p + 3.0, x: 1.2, y: 1.4, color: '#e0f2fe', layerId: 'crystal-wing' },
      { hand: 'L', beat: p + 3.5, x: -1.2, y: 1.4 },
    ]);

    if (isPeakBlock) {
      placeDouble(p + 4, -2.4, 1.5, 2.4, 1.5, 'tap', 'tap', '#e0f2fe');
      placeSlide(
        'L',
        p + 4.5,
        -2.25,
        0.9,
        [{ beat: p + 6.0, x: -0.65, y: 1.45 }],
        'xiyo',
        '#7dd3fc',
        'crystal-wing',
      );
      place('R', p + 5.0, 1.75, -1.25, 'tap');
      place('R', p + 6.0, 1.35, -0.75, 'tap');
      place('L', p + 6.5, -1.45, 0.45, 'tap');
    } else {
      placeDouble(p + 4, -2.2, 1.35, 2.2, -1.35, 'tap', 'tap', '#38bdf8');
      placeMotif([
        { hand: 'R', beat: p + 4.5, x: 1.6, y: -0.85 },
        { hand: 'R', beat: p + 5.0, x: 1.0, y: -0.35 },
        { hand: 'L', beat: p + 5.5, x: -1.7, y: 1.15, color: '#e0f2fe', layerId: 'crystal-wing' },
        { hand: 'L', beat: p + 6.0, x: -2.25, y: 0.65 },
        { hand: 'R', beat: p + 6.5, x: 2.1, y: 0.85 },
      ]);
    }

    if (block === 3) {
      placeDouble(p + 7.0, -0.35, 1.5, 0.35, -1.5, 'tap', 'tap', '#bae6fd');
      place('R', p + 7.5, 1.25, -1.1, 'tap', { color: '#e0f2fe' });
      place('L', p + 7.75, -1.25, 1.1, 'tap', { color: '#e0f2fe' });
    } else {
      place('L', p + 6.75, -2.0, 1.05, 'touch', { color: '#7dd3fc' });
      place('L', p + 7.0, -1.1, 1.35, 'touch', { color: '#bae6fd' });
      place('R', p + 7.25, 1.1, 1.35, 'touch', { color: '#e0f2fe' });
      place('R', p + 7.5, 2.0, 1.05, 'touch', { color: '#ffffff' });
    }
  }

  // 4B. Beats 248-280: Lydian Flight (2-bar blocks: 248, 256, 264, 272)
  for (let block = 0; block < 4; block++) {
    const p = 248 + block * 8;
    if (block === 0 || block === 2) {
      const sHand: 'L' | 'R' = block === 0 ? 'R' : 'L';
      const oHand: 'L' | 'R' = block === 0 ? 'L' : 'R';
      const sSign = block === 0 ? 1 : -1;
      const oSign = -sSign;
      placeDouble(p, -2.4, 1.5, 2.4, 1.5, 'tap', 'tap', '#e0f2fe');
      placeSlide(
        sHand,
        p + 0.5,
        sSign * 2.2,
        0.75,
        [
          { beat: p + 1.5, x: sSign * 0.75, y: 0.0 },
          { beat: p + 2.5, x: sSign * 2.25, y: -0.75 },
        ],
        'xoyi',
        '#7dd3fc',
        'crystal-wing',
      );
      place(oHand, p + 1.0, oSign * 1.9, -1.2, 'tap');
      place(oHand, p + 2.0, oSign * 1.1, -1.45, 'tap');
      place(sHand, p + 3.0, sSign * 2.4, 0.0, 'tap', { color: '#e0f2fe' });
      place(oHand, p + 3.5, oSign * 2.1, 0.9, 'tap');
    } else if (block === 1) {
      placeDouble(p, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#38bdf8');
      place('L', p + 0.5, -1.8, 0.55, 'tap', { color: '#7dd3fc' });
      place('R', p + 1.0, 1.8, -0.55, 'tap', { color: '#7dd3fc' });
      place('L', p + 1.25, -1.15, 1.05, 'tap', { color: '#bae6fd' });
      place('R', p + 1.35, 1.15, -1.05, 'tap', { color: '#bae6fd' });
      placeDouble(p + 1.5, -0.35, 1.48, 0.35, -1.48, 'tap', 'tap', '#e0f2fe');
      place('L', p + 2.0, 0.35, 1.48, 'tap', { color: '#bae6fd' });
      place('R', p + 2.25, -0.35, -1.48, 'tap', { color: '#bae6fd' });
      place('L', p + 2.5, 1.05, 1.15, 'tap', { color: '#e0f2fe' });
      place('R', p + 2.75, -1.05, -1.15, 'tap', { color: '#e0f2fe' });
      place('L', p + 3.0, 1.75, 0.7, 'tap', { color: '#ffffff' });
      place('R', p + 3.0, -1.75, -0.7, 'tap', { color: '#ffffff' });
      place('L', p + 3.5, 2.2, 0.1, 'tap', { color: '#7dd3fc' });
    } else {
      placeDouble(p, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#38bdf8');
      placeMotif([
        { hand: 'L', beat: p + 0.5, x: -1.8, y: -1.15 },
        { hand: 'L', beat: p + 1.0, x: -1.15, y: -0.8 },
        { hand: 'R', beat: p + 1.5, x: 1.8, y: 1.15, color: '#bae6fd' },
        { hand: 'R', beat: p + 2.0, x: 1.15, y: 1.45 },
        { hand: 'L', beat: p + 2.5, x: -1.45, y: 1.2 },
        { hand: 'R', beat: p + 3.0, x: 2.4, y: 0.0, color: '#e0f2fe' },
        { hand: 'L', beat: p + 3.5, x: -2.4, y: 0.0 },
      ]);
    }

    if (block === 1) {
      place('R', p + 4.0, -2.2, -0.1, 'tap', { color: '#bae6fd' });
      place('L', p + 4.5, 1.75, -0.55, 'tap');
      place('R', p + 5.0, -1.75, 0.55, 'tap');
      place('L', p + 5.25, 1.05, -1.05, 'tap');
      place('R', p + 5.35, -1.05, 1.05, 'tap');
      place('L', p + 5.5, 0.35, -1.48, 'tap', { color: '#e0f2fe' });
      place('R', p + 5.5, -0.35, 1.48, 'tap', { color: '#e0f2fe' });
      place('L', p + 6.0, -0.35, -1.48, 'tap');
      place('R', p + 6.25, 0.35, 1.48, 'tap');
      place('L', p + 6.5, -1.05, -1.1, 'tap');
      place('R', p + 6.75, 1.05, 1.15, 'tap');
      place('L', p + 7.0, -1.65, -0.45, 'tap', { color: '#7dd3fc' });
      place('R', p + 7.25, 1.75, 1.3, 'tap', { color: '#e0f2fe' });
      place('L', p + 7.5, -2.05, 0.35, 'tap', { color: '#bae6fd' });
    } else {
      placeDouble(p + 4, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#38bdf8');
      placeMotif([
        { hand: 'L', beat: p + 4.5, x: -1.8, y: -0.95 },
        { hand: 'R', beat: p + 5.0, x: 1.8, y: -0.95 },
        { hand: 'L', beat: p + 5.5, x: -1.4, y: 1.15, color: '#e0f2fe', layerId: 'crystal-wing' },
        { hand: 'R', beat: p + 6.0, x: 1.4, y: 1.15 },
      ]);

      if (block === 3) {
        place('L', p + 6.5, -1.9, -1.2, 'tap', { color: '#bae6fd' });
        placeDouble(p + 7.0, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#e0f2fe');
        place('L', p + 7.5, -1.85, -0.65, 'tap', { color: '#ffffff' });
        place('R', p + 7.75, 1.85, -0.65, 'tap', { color: '#ffffff' });
      } else {
        place('L', p + 6.75, -1.95, -0.85, 'touch', { color: '#7dd3fc' });
        place('R', p + 7.0, 1.95, -0.85, 'touch', { color: '#bae6fd' });
        place('L', p + 7.25, -2.35, -0.15, 'touch', { color: '#e0f2fe' });
        place('R', p + 7.5, 2.35, -0.15, 'touch', { color: '#ffffff' });
      }
    }
  }

  // 4C. Beats 280-312: Apex Refraction (Endurance Spot #2 at 304-307.5!)
  for (let block = 0; block < 4; block++) {
    const p = 280 + block * 8;
    const isFirstPeak = block === 0;
    const isEndurancePeak = block === 3;

    placeDouble(p, -2.4, -1.45, 2.4, -1.45, 'tap', 'tap', '#7dd3fc');
    placeMotif([
      { hand: 'R', beat: p + 0.5, x: 1.75, y: -1.05 },
      { hand: 'R', beat: p + 1.0, x: 1.15, y: -0.6 },
      { hand: 'L', beat: p + 1.5, x: -1.95, y: 1.05, color: '#e0f2fe', layerId: 'crystal-wing' },
      { hand: 'L', beat: p + 2.0, x: -1.35, y: 1.35, layerId: 'crystal-wing' },
      { hand: 'R', beat: p + 2.5, x: 1.9, y: 1.1 },
      { hand: 'L', beat: p + 3.0, x: -2.2, y: -0.75, color: '#e0f2fe' },
      { hand: 'R', beat: p + 3.5, x: 2.2, y: -0.75 },
    ]);

    if (isFirstPeak) {
      placeDouble(p + 4, -2.4, 1.5, 2.4, 1.5, 'tap', 'tap', '#ffffff');
      placeSlide(
        'L',
        p + 4.5,
        -1.95,
        0.9,
        [{ beat: p + 6.25, x: -0.75, y: -0.65 }],
        'xiyo',
        '#e0f2fe',
        'crystal-wing',
      );
      place('R', p + 5.0, 1.85, -1.2, 'tap');
      place('R', p + 6.0, 1.25, -0.7, 'tap');
      place('R', p + 6.5, 1.85, -0.35, 'tap');
    } else if (isEndurancePeak) {
      // ENDURANCE ("硬抗") SPOT #2 (Beats 304-307.5):
      place('L', p + 4, -2.4, 1.4, 'tap', { color: '#ffffff' });
      placeSlide(
        'R',
        p + 4.0,
        2.0,
        -0.95,
        [
          { beat: p + 5.75, x: 0.65, y: 1.1 },
          { beat: p + 7.5, x: 2.0, y: 0.45 },
        ],
        'xoyi',
        '#e0f2fe',
        'crystal-wing',
      );
      placeMotif([
        { hand: 'L', beat: p + 4.5, x: -1.9, y: 0.65, color: '#bae6fd' },
        { hand: 'L', beat: p + 5.0, x: -1.35, y: -0.1, color: '#7dd3fc' },
        { hand: 'L', beat: p + 5.5, x: -1.0, y: -0.95, color: '#e0f2fe' },
        { hand: 'L', beat: p + 6.0, x: -1.65, y: -1.3, color: '#7dd3fc' },
        { hand: 'L', beat: p + 6.5, x: -2.15, y: -0.55, color: '#bae6fd' },
        { hand: 'L', beat: p + 7.0, x: -1.95, y: 0.35, color: '#e0f2fe' },
        { hand: 'L', beat: p + 7.25, x: -1.35, y: 0.95, color: '#ffffff' },
        { hand: 'L', beat: p + 7.5, x: -0.75, y: 1.35, color: '#ffffff' },
      ]);
      place('R', p + 7.75, 2.1, -0.45, 'tap', { color: '#ffffff' });
    } else {
      placeDouble(p + 4, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#7dd3fc');
      placeMotif([
        { hand: 'R', beat: p + 4.5, x: 1.85, y: -1.05 },
        { hand: 'L', beat: p + 5.0, x: -1.85, y: -1.05 },
        { hand: 'R', beat: p + 5.5, x: 1.55, y: 1.05, color: '#e0f2fe', layerId: 'crystal-wing' },
        { hand: 'L', beat: p + 6.0, x: -1.55, y: 1.05, layerId: 'crystal-wing' },
        { hand: 'R', beat: p + 6.5, x: 1.9, y: 0.4 },
      ]);
    }

    if (!isEndurancePeak) {
      placeMotif([
        { hand: 'L', beat: p + 7.0, x: -2.0, y: 0.45, color: '#bae6fd' },
        { hand: 'R', beat: p + 7.25, x: 2.0, y: -0.25, color: '#bae6fd' },
        { hand: 'L', beat: p + 7.5, x: -1.45, y: -0.35, color: '#e0f2fe' },
        { hand: 'R', beat: p + 7.75, x: 1.45, y: -0.9, color: '#ffffff' },
      ]);
    }
  }

  // 4D. Beats 312-344: 3+3+3+3+4 Fireworks (312-320) + Final Climax (320-344)
  placeDouble(312.0, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#ffffff');
  placeMotif([
    { hand: 'L', beat: 312.75, x: -1.85, y: -0.8, color: '#7dd3fc', layerId: 'crystal-wing' },
    { hand: 'R', beat: 313.5, x: 1.85, y: -0.8, color: '#e0f2fe' },
    { hand: 'L', beat: 314.25, x: -1.4, y: 0.15, color: '#7dd3fc', layerId: 'crystal-wing' },
  ]);
  placeDouble(315.0, -2.1, 1.25, 2.1, 1.25, 'tap', 'tap', '#ffffff');
  placeMotif([
    { hand: 'R', beat: 315.75, x: 1.45, y: 1.4, color: '#7dd3fc', layerId: 'crystal-wing' },
    { hand: 'L', beat: 316.5, x: -1.45, y: 1.4, color: '#e0f2fe' },
    { hand: 'R', beat: 317.25, x: 0.9, y: -0.95, color: '#7dd3fc', layerId: 'crystal-wing' },
  ]);
  placeDouble(318.0, -0.25, 1.5, 0.25, -1.5, 'tap', 'tap', '#ffffff');
  place('L', 318.5, -1.1, 1.2, 'tap', { color: '#bae6fd' });
  place('R', 319.0, 1.1, -1.2, 'tap', { color: '#e0f2fe' });
  place('L', 319.5, -1.85, 0.75, 'tap', { color: '#7dd3fc' });

  // 320-328: 4/4 Drive with LLR/RRL motif jumps
  placeDouble(320.0, -2.4, -1.1, 2.4, -1.1, 'tap', 'tap', '#38bdf8');
  placeMotif([
    { hand: 'L', beat: 320.5, x: -1.8, y: -0.75 },
    { hand: 'L', beat: 321.0, x: -1.15, y: -0.35 },
    { hand: 'R', beat: 321.5, x: 1.8, y: 1.15, color: '#e0f2fe', layerId: 'crystal-wing' },
    { hand: 'R', beat: 322.0, x: 1.15, y: 1.4, layerId: 'crystal-wing' },
    { hand: 'L', beat: 322.5, x: -1.5, y: 1.1 },
    { hand: 'R', beat: 323.0, x: 2.0, y: 0.35, color: '#e0f2fe' },
    { hand: 'L', beat: 323.5, x: -2.0, y: 0.35 },
  ]);

  placeDouble(324.0, -2.4, 1.5, 2.4, 1.5, 'tap', 'tap', '#7dd3fc');
  placeMotif([
    { hand: 'R', beat: 324.5, x: 1.9, y: 0.85 },
    { hand: 'R', beat: 325.0, x: 1.35, y: 0.25 },
    { hand: 'L', beat: 325.5, x: -1.85, y: -1.1, color: '#bae6fd' },
    { hand: 'L', beat: 326.0, x: -1.2, y: -1.4 },
    { hand: 'R', beat: 326.5, x: 1.85, y: -0.9, color: '#ffffff' },
    { hand: 'L', beat: 327.0, x: -1.85, y: 0.85, color: '#e0f2fe' },
    { hand: 'R', beat: 327.5, x: 1.35, y: -0.75, color: '#ffffff' },
    { hand: 'L', beat: 327.75, x: -1.85, y: -0.65, color: '#ffffff' },
  ]);

  // 328-344: Grand Final Crystal Climax
  placeDouble(328.0, -2.4, -1.5, 2.4, 1.5, 'tap', 'tap', '#e0f2fe');
  placeMotif([
    { hand: 'R', beat: 328.5, x: 1.75, y: 1.05 },
    { hand: 'R', beat: 329.0, x: 1.15, y: 0.6 },
    { hand: 'L', beat: 329.5, x: -1.8, y: -1.05, color: '#ffffff' },
    { hand: 'L', beat: 330.0, x: -1.15, y: -1.35 },
    { hand: 'R', beat: 330.5, x: 1.85, y: -1.1 },
    { hand: 'L', beat: 331.0, x: -2.15, y: 0.85 },
    { hand: 'R', beat: 331.5, x: 2.15, y: 0.85 },
  ]);

  placeDouble(332.0, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#7dd3fc');
  placeMotif([
    { hand: 'L', beat: 332.5, x: -1.85, y: -0.8 },
    { hand: 'R', beat: 333.0, x: 1.85, y: -0.8 },
    { hand: 'L', beat: 333.5, x: -1.45, y: 0.95 },
    { hand: 'R', beat: 334.0, x: 1.45, y: 0.95 },
    { hand: 'L', beat: 334.5, x: -0.95, y: 1.35 },
    { hand: 'R', beat: 335.0, x: 1.85, y: 0.85, color: '#e0f2fe' },
    { hand: 'L', beat: 335.25, x: -1.85, y: 0.85, color: '#e0f2fe' },
    { hand: 'R', beat: 335.5, x: 1.45, y: 1.25, color: '#ffffff' },
  ]);

  placeDouble(336.0, -2.4, 1.5, 2.4, 1.5, 'tap', 'tap', '#ffffff');
  placeSlide(
    'L',
    336.5,
    -2.25,
    0.75,
    [{ beat: 338.25, x: -0.85, y: -0.85 }],
    'xiyo',
    '#e0f2fe',
    'crystal-wing',
  );
  place('R', 337.0, 1.85, -1.2, 'tap');
  place('R', 338.0, 1.25, -0.8, 'tap');
  place('R', 338.5, 1.65, 0.15, 'tap');
  place('L', 339.0, -1.75, 0.65, 'tap', { color: '#e0f2fe' });
  place('R', 339.5, 1.95, 0.95, 'tap');

  placeDouble(340.0, -2.4, -1.5, 2.4, -1.5, 'tap', 'tap', '#7dd3fc');
  placeMotif([
    { hand: 'R', beat: 340.5, x: 1.8, y: -1.0 },
    { hand: 'L', beat: 341.0, x: -1.8, y: -1.0 },
    { hand: 'R', beat: 341.5, x: 1.55, y: 0.95, color: '#e0f2fe' },
    { hand: 'L', beat: 342.0, x: -1.55, y: 0.95 },
    { hand: 'R', beat: 342.5, x: 2.1, y: -0.45, color: '#bae6fd' },
    { hand: 'L', beat: 342.75, x: -2.1, y: -0.45, color: '#bae6fd' },
    { hand: 'R', beat: 343.0, x: 1.45, y: 0.25, color: '#e0f2fe' },
    { hand: 'L', beat: 343.25, x: -1.45, y: 0.25, color: '#e0f2fe' },
    { hand: 'R', beat: 343.5, x: 1.85, y: 0.65, color: '#ffffff' },
    { hand: 'L', beat: 343.75, x: -1.65, y: 0.65, color: '#ffffff' },
  ]);

  // ============================================================================
  // 05. Prismatic Afterglow (余晖) — Bars 87-100 (Beats 344-400)
  // ============================================================================
  placeDouble(344, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#bae6fd');
  placeSlide(
    'L',
    344.5,
    -2.1,
    -0.65,
    [{ beat: 347.5, x: -0.65, y: 1.15 }],
    'sine-io',
    '#7dd3fc',
    'crystal-wing',
  );
  place('R', 345.5, 1.85, -0.5, 'touch', { color: '#bae6fd' });
  place('R', 348.0, 1.35, -1.0, 'touch', { color: '#bae6fd' });
  place('L', 350.0, -0.95, 0.65, 'touch', { color: '#e0f2fe' });

  place('L', 352.0, -1.75, -0.65, 'touch', { color: '#bae6fd' });
  placeSlide(
    'R',
    352.0,
    2.1,
    -1.2,
    [{ beat: 355.0, x: 0.65, y: 1.15 }],
    'sine-io',
    '#7dd3fc',
    'crystal-wing',
  );
  place('L', 353.5, -1.3, -0.25, 'touch', { color: '#e0f2fe' });
  place('L', 356.0, -0.85, 0.2, 'touch', { color: '#bae6fd' });
  place('R', 358.0, 0.95, 0.65, 'touch', { color: '#e0f2fe' });

  placeSlide(
    'L',
    360.0,
    -2.0,
    1.15,
    [{ beat: 363.5, x: -0.55, y: -1.0 }],
    'xiyo',
    '#bae6fd',
    'crystal-wing',
  );
  place('R', 361.5, 1.65, -0.8, 'touch', { color: '#e0f2fe' });
  place('R', 364.0, 2.4, 0.0, 'touch', { color: '#bae6fd' });
  placeSlide(
    'R',
    368.0,
    2.0,
    1.15,
    [{ beat: 371.5, x: 0.55, y: -1.0 }],
    'xoyi',
    '#bae6fd',
    'crystal-wing',
  );
  place('L', 369.5, -1.65, -0.8, 'touch', { color: '#e0f2fe' });
  place('L', 372.0, -2.4, 0.0, 'touch', { color: '#bae6fd' });

  place('L', 376.0, -1.45, 0.65, 'touch', { color: '#e0f2fe' });
  place('R', 377.5, 1.45, 0.65, 'touch', { color: '#bae6fd' });
  place('L', 378.5, -0.7, 0.3, 'touch', { color: '#7dd3fc' });
  place('L', 379.5, 0.0, 0.0, 'touch', { color: '#ffffff' });
  place('R', 381.0, 0.85, -0.55, 'touch', { color: '#bae6fd' });
  place('L', 382.0, -0.85, -0.55, 'touch', { color: '#7dd3fc' });
  place('R', 383.0, 0.0, -1.5, 'touch', { color: '#ffffff' });

  placeSlide(
    'L',
    384.0,
    -2.4,
    -1.5,
    [
      { beat: 387.0, x: -1.4, y: 0.15 },
      { beat: 390.0, x: -0.55, y: 1.25 },
    ],
    'xiyo',
    '#e0f2fe',
    'crystal-wing',
  );
  placeSlide(
    'R',
    384.0,
    2.4,
    -1.5,
    [
      { beat: 387.0, x: 1.4, y: 0.15 },
      { beat: 390.0, x: 0.55, y: 1.25 },
    ],
    'xiyo',
    '#e0f2fe',
    'crystal-wing',
  );

  return notes;
}

function pushAqGlitchInterval(
  events: EventData[],
  nextId: () => string,
  steps: number[],
  nominalSpeed: number,
  pulseWidthBeats = 0.03,
  maxStepBeats = 0.25,
): void {
  const dense: number[] = [steps[0]];
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    const span = b - a;
    if (span > maxStepBeats + 1e-6) {
      const parts = Math.ceil(span / maxStepBeats - 1e-6);
      for (let k = 1; k <= parts; k++) {
        dense.push(r4(a + (span * k) / parts));
      }
    } else {
      dense.push(r4(b));
    }
  }

  for (let i = 0; i < dense.length - 1; i++) {
    const b0 = dense[i];
    const b1 = dense[i + 1];
    const span = b1 - b0;
    const pulse = Math.min(pulseWidthBeats, span * 0.25);
    const burstSpeed = r4(nominalSpeed * (span / pulse));
    events.push({
      id: nextId(),
      type: 'event',
      eventType: 'speed_change',
      beat: r4(b0),
      speed: 0,
    });
    events.push({
      id: nextId(),
      type: 'event',
      eventType: 'speed_change',
      beat: r4(b1 - pulse),
      speed: burstSpeed,
    });
  }
}

function buildMasterSpeedEvents(): Array<Omit<EventData, 'id'>> {
  const events: Array<Omit<EventData, 'id'>> = [
    { type: 'event', eventType: 'speed_change', beat: 16, speed: 1.05, duration: 0.5, easing: 'sine-out' },
    { type: 'event', eventType: 'speed_change', beat: 62.25, speed: 0.4 },
    { type: 'event', eventType: 'speed_change', beat: 64, speed: 1.05 },
    { type: 'event', eventType: 'speed_change', beat: 104, speed: 1.12, duration: 0.4, easing: 'sine-out' },
    { type: 'event', eventType: 'speed_change', beat: 140, speed: 0.72, duration: 0.85, easing: 'sine-io' },
  ];

  const aqCollector: EventData[] = [];
  let tmpSeq = 0;
  const tmpId = () => `tmp-${++tmpSeq}`;

  pushAqGlitchInterval(
    aqCollector,
    tmpId,
    [144, 144.5, 145, 145.5, 146, 146.5, 147, 147.5, 148, 148.5, 149, 149.5, 150, 150.5, 152.0],
    0.72,
    0.05,
    0.5,
  );

  aqCollector.push(
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 152, speed: 0.82 },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 164, speed: 0.74, duration: 0.4, easing: 'sine-io' },
  );
  pushAqGlitchInterval(aqCollector, tmpId, [166, 166.5, 167, 167.5], 0.74, 0.05, 0.5);
  aqCollector.push(
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 167.5, speed: 0.82 },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 180, speed: 0.74, duration: 0.4, easing: 'sine-io' },
  );
  pushAqGlitchInterval(aqCollector, tmpId, [182, 182.5, 183, 183.5], 0.74, 0.05, 0.5);
  aqCollector.push(
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 183.5, speed: 0.85 },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 184, speed: 1.08, duration: 0.4, easing: 'sine-out' },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 208.5, speed: 0.75, duration: 0.8, easing: 'sine-io' },
  );
  pushAqGlitchInterval(
    aqCollector,
    tmpId,
    [212, 212.5, 213, 213.5, 214, 214.5, 215, 215.5, 216.0],
    0.75,
    0.05,
    0.5,
  );

  aqCollector.push(
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 216, speed: 0.85 },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 216.5, speed: 1.05, duration: 1.5, easing: 'sine-io' },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 280, speed: 1.2, duration: 0.5, easing: 'sine-out' },
    { id: tmpId(), type: 'event', eventType: 'speed_change', beat: 344, speed: 0.95, duration: 1.0, easing: 'sine-io' },
  );

  for (const e of aqCollector) {
    const { id: _ignored, ...rest } = e;
    events.push(rest);
  }
  return events;
}

const MASTER_SPEED_EVENTS = buildMasterSpeedEvents();

function buildCinderToCrystalEvents(): EventData[] {
  let evtSeq = 1;
  const nextId = () => `c2c-evt-${evtSeq++}`;

  const events: EventData[] = [
    ...MASTER_SPEED_EVENTS.map((e) => ({ id: nextId(), ...e })),
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 0.5,
      text: 'I · EMBER FORGING — 磨砺',
      textDuration: 2.2,
      fontSize: 34,
      color: '#ff6b35',
      y: -0.6,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 16,
      gradientStart: '#1a0505',
      gradientEnd: '#3b0d06',
      duration: 0.6,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 44,
      noteColor: '#ff2e4c',
      duration: 0.4,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 44,
      gradientStart: '#22040a',
      gradientEnd: '#4a0814',
      duration: 0.5,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 63,
      gradientStart: '#0a0214',
      gradientEnd: '#18042b',
      duration: 0.25,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 64,
      gradientStart: '#120424',
      gradientEnd: '#2b0845',
      duration: 0.3,
      easing: 'sine-out',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 64,
      noteColor: '#a855f7',
      duration: 0.2,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 64,
      text: 'II · CRUSHING PRESSURE — 压迫',
      textDuration: 2.0,
      fontSize: 34,
      color: '#c084fc',
      y: -0.6,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 104,
      gradientStart: '#19032b',
      gradientEnd: '#3d0647',
      duration: 0.5,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 104,
      noteColor: '#d946ef',
      duration: 0.3,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 150.5,
      gradientStart: '#050510',
      gradientEnd: '#0c0820',
      duration: 0.3,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 150.5,
      text: '// FRACTURE',
      textDuration: 0.48,
      fontSize: 38,
      color: '#f43f5e',
      y: 0.0,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 152,
      gradientStart: '#090d24',
      gradientEnd: '#1e113a',
      duration: 0.6,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 152,
      noteColor: '#818cf8',
      duration: 0.4,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 152,
      text: 'III · FRACTURE & CRUCIBLE — 裂变',
      textDuration: 2.0,
      fontSize: 32,
      color: '#a5b4fc',
      y: -0.6,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 184,
      gradientStart: '#120a2e',
      gradientEnd: '#0f2942',
      duration: 0.5,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 184,
      noteColor: '#c084fc',
      duration: 0.3,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 215,
      gradientStart: '#020617',
      gradientEnd: '#0f172a',
      duration: 0.25,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 216,
      gradientStart: '#04152e',
      gradientEnd: '#0c3b5e',
      duration: 0.4,
      easing: 'sine-out',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 216,
      noteColor: '#38bdf8',
      duration: 0.25,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 216,
      text: 'IV · CRYSTAL METAMORPHOSIS — 蜕变',
      textDuration: 2.2,
      fontSize: 34,
      color: '#e0f2fe',
      y: -0.6,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 280,
      gradientStart: '#071e3d',
      gradientEnd: '#164e63',
      duration: 0.5,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 280,
      noteColor: '#7dd3fc',
      duration: 0.4,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 344,
      gradientStart: '#091326',
      gradientEnd: '#172554',
      duration: 1.2,
      easing: 'sine-io',
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'note_color_change',
      beat: 344,
      noteColor: '#bae6fd',
      duration: 0.8,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'text_display',
      beat: 344,
      text: 'V · PRISMATIC AFTERGLOW — 余晖',
      textDuration: 2.2,
      fontSize: 32,
      color: '#bae6fd',
      y: -0.6,
    },
    {
      id: nextId(),
      type: 'event',
      eventType: 'bg_change',
      beat: 384,
      gradientStart: '#0b1830',
      gradientEnd: '#1e3a5f',
      duration: 1.5,
      easing: 'sine-io',
    },
  ];

  events.sort((a, b) => a.beat - b.beat);
  return events;
}

function buildCinderToCrystalLayers(): LayerData[] {
  let svmSeq = 1;
  return [
    {
      id: 'sv-master',
      name: 'SV Master Timeline',
      speedMul: 1,
      events: MASTER_SPEED_EVENTS.map((e) => ({ id: `svm-${svmSeq++}`, ...e })),
    },
    {
      id: 'reese-anchor',
      parentId: 'sv-master',
      name: 'Reese Anchor (0.72x)',
      speedMul: 0.72,
      noteColor: '#9333ea',
      events: [
        {
          id: 'reese-off-1',
          type: 'event',
          eventType: 'offset_change',
          beat: 64,
          offsetX: 0,
          offsetY: -0.18,
          duration: 2.5,
          easing: 'sine-io',
        },
        {
          id: 'reese-off-2',
          type: 'event',
          eventType: 'offset_change',
          beat: 69,
          offsetX: 0,
          offsetY: 0.18,
          duration: 2.5,
          easing: 'sine-io',
        },
        {
          id: 'reese-off-3',
          type: 'event',
          eventType: 'offset_change',
          beat: 74,
          offsetX: 0,
          offsetY: -0.18,
          duration: 4.0,
          easing: 'sine-io',
        },
        {
          id: 'reese-off-4',
          type: 'event',
          eventType: 'offset_change',
          beat: 84,
          offsetX: 0,
          offsetY: 0.18,
          duration: 2.5,
          easing: 'sine-io',
        },
        {
          id: 'reese-off-5',
          type: 'event',
          eventType: 'offset_change',
          beat: 94,
          offsetX: 0,
          offsetY: -0.18,
          duration: 4.0,
          easing: 'sine-io',
        },
        {
          id: 'reese-off-6',
          type: 'event',
          eventType: 'offset_change',
          beat: 104,
          offsetX: 0,
          offsetY: 0,
          duration: 1.0,
          easing: 'sine-out',
        },
      ],
    },
    {
      id: 'crystal-wing',
      parentId: 'sv-master',
      name: 'Crystal Wing (1.25x)',
      speedMul: 1.25,
      noteColor: '#38bdf8',
      events: [
        {
          id: 'wing-off-1',
          type: 'event',
          eventType: 'offset_change',
          beat: 152,
          offsetX: 0,
          offsetY: 0.18,
          angle: 0,
          duration: 3.5,
          easing: 'sine-io',
        },
        {
          id: 'wing-off-2',
          type: 'event',
          eventType: 'offset_change',
          beat: 184,
          offsetX: 0,
          offsetY: 0.12,
          angle: 0,
          duration: 2.0,
          easing: 'sine-io',
        },
        {
          id: 'wing-off-3',
          type: 'event',
          eventType: 'offset_change',
          beat: 208.5,
          offsetX: 0,
          offsetY: 0,
          angle: 0,
          duration: 1.5,
          easing: 'sine-out',
        },
        {
          id: 'wing-off-4',
          type: 'event',
          eventType: 'offset_change',
          beat: 280,
          offsetX: 0.16,
          offsetY: 0.14,
          angle: 4,
          duration: 4,
          easing: 'xiyo',
        },
        {
          id: 'wing-off-5',
          type: 'event',
          eventType: 'offset_change',
          beat: 288,
          offsetX: -0.16,
          offsetY: 0.14,
          angle: -4,
          duration: 4,
          easing: 'xoyi',
        },
        {
          id: 'wing-off-6',
          type: 'event',
          eventType: 'offset_change',
          beat: 296,
          offsetX: 0.16,
          offsetY: -0.12,
          angle: 3,
          duration: 4,
          easing: 'sine-io',
        },
        {
          id: 'wing-off-7',
          type: 'event',
          eventType: 'offset_change',
          beat: 304,
          offsetX: 0,
          offsetY: 0,
          angle: 0,
          duration: 2.0,
          easing: 'sine-out',
        },
        {
          id: 'wing-off-8',
          type: 'event',
          eventType: 'offset_change',
          beat: 384,
          offsetX: 0,
          offsetY: 0.16,
          angle: 0,
          duration: 6,
          easing: 'sine-io',
        },
      ],
    },
  ];
}

export const CINDER_TO_CRYSTAL_CHART: ChartData = {
  metadata: {
    title: 'Cinder to Crystal',
    artist: 'WebAudio Procedural Engine',
    difficulty: 'Hard Lv.12',
    bpm: 184,
    offset: 0,
    schemaVersion: 'v2',
    bgScheme: {
      gradientStart: '#140604',
      gradientEnd: '#2d0a04',
      accentColor: '#ff4d2d',
    },
    noteColor: '#ff4d2d',
    effectToggles: {
      bloom: true,
      particles: true,
      projection: true,
      gridLines: true,
    },
  },
  layers: buildCinderToCrystalLayers(),
  events: buildCinderToCrystalEvents(),
  notes: buildCinderToCrystalNotes(),
};

