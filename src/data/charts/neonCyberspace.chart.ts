import type { ChartData, EasingType, EventData, NoteData, NoteType, SlideNodeData } from '../../types/game';

/** Round coordinates cleanly to 2 decimal places inside full playable bounds [-2.4, 2.4] x [-1.5, 1.5]. */
function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clampX(x: number): number {
  return r2(Math.max(-2.4, Math.min(2.4, x)));
}

function clampY(y: number): number {
  return r2(Math.max(-1.45, Math.min(1.45, y)));
}

/**
 * Procedural chart builder for Neon Cyberspace (Hard Lv.8, 118 BPM, 64 bars = 256 beats).
 *
 * Design principles:
 *  - Strictly two-finger playable (max 2 active fingers at any beat).
 *  - Tap vs. Touch discipline: strong/prominent beats & dense rhythms use crisp `tap`;
 *    `touch` is reserved exclusively for quiet atmospheric sections (Intro bells,
 *    Hologram Rain, Outro chimes) and cohesive >= 3-note sweep cascades.
 *  - Smooth intra-phrase hand continuity: consecutive same-hand notes within a musical
 *    phrase step <= 0.85 units along clear trajectories; big repositions happen only
 *    at phrase/section boundaries or via guided slides.
 *  - Zero 3D center occlusion: dead-center (|x|<=0.35 && |y|<=0.35) kept <= 4 total
 *    with >= 1.5 beat clearance behind; normal inner hits sit off-axis (>= 0.55).
 */
function buildNeonCyberspaceNotes(): NoteData[] {
  const notes: NoteData[] = [];
  let seq = 1;

  const pushNote = (
    beat: number,
    x: number,
    y: number,
    type: NoteType,
    extra?: Partial<Omit<NoteData, 'id' | 'beat' | 'x' | 'y' | 'type'>>,
  ) => {
    notes.push({
      id: `nc-${seq++}`,
      beat: r2(beat),
      x: clampX(x),
      y: clampY(y),
      type,
      ...extra,
    });
  };

  const pushDouble = (
    beat: number,
    lx: number,
    ly: number,
    rx: number,
    ry: number,
    lType: 'tap' | 'touch' = 'tap',
    rType: 'tap' | 'touch' = 'tap',
    color?: string,
  ) => {
    pushNote(beat, lx, ly, lType, color ? { color } : undefined);
    pushNote(beat, rx, ry, rType, color ? { color } : undefined);
  };

  const pushSlide = (
    beat: number,
    x: number,
    y: number,
    nodes: SlideNodeData[],
    easing: EasingType = 'sine-io',
    color?: string,
  ) => {
    pushNote(beat, x, y, 'slide', {
      easing,
      ...(color ? { color } : {}),
      nodes: nodes.map((n) => ({
        ...n,
        beat: r2(n.beat),
        x: clampX(n.x),
        y: clampY(n.y),
      })),
    });
  };

  // ============================================================================
  // 01. Boot Sequence (Bars 1-8, beats 0-32)
  // Quiet GlassBell touches (aligned to bell_intro_8m: 3, 6, 8, 11, 14) -> arp cascades -> launch slide
  // ============================================================================
  pushNote(3, 1.95, 1.15, 'touch', { color: '#67e8f9' });
  pushNote(6, 1.8, -1.1, 'touch', { color: '#67e8f9' });
  pushNote(8, -1.85, -1.1, 'touch', { color: '#67e8f9' });
  pushNote(11, -1.05, 1.25, 'touch', { color: '#67e8f9' });
  pushNote(14, 1.1, -1.2, 'touch', { color: '#67e8f9' });

  // Bar 5-6 (16-23): Two cohesive 4-note CyberArp touch sweep cascades
  pushNote(16, -2.0, -0.9, 'touch', { color: '#67e8f9' });
  pushNote(17, -1.35, -0.45, 'touch', { color: '#67e8f9' });
  pushNote(18, 1.35, -0.45, 'touch', { color: '#67e8f9' });
  pushNote(19, 2.0, -0.9, 'touch', { color: '#67e8f9' });

  pushNote(20, 2.0, 0.9, 'touch', { color: '#67e8f9' });
  pushNote(21, 1.35, 0.45, 'touch', { color: '#67e8f9' });
  pushNote(22, -1.35, 0.45, 'touch', { color: '#67e8f9' });
  pushNote(23, -2.0, 0.9, 'touch', { color: '#67e8f9' });

  // Bar 7 (24-27): Crisp tap pickup stepping smoothly inward
  pushNote(24, -1.85, -0.7, 'tap');
  pushNote(25, 1.85, -0.7, 'tap');
  pushNote(26, -1.25, -0.35, 'tap');
  pushNote(27, 1.25, -0.35, 'tap');

  // Bar 8 (28-31): Guided diagonal sweep slide across stage
  pushSlide(
    28,
    -2.1,
    -1.2,
    [
      { beat: 29.5, x: -0.65, y: 0.45, easing: 'xiyo' },
      { beat: 31, x: 2.1, y: 1.2, easing: 'xoyi' },
    ],
    'sine-io',
    '#a855f7',
  );

  // ============================================================================
  // 02. Neon Grid (Bars 9-16, beats 32-64)
  // Clean driving taps + compact intra-phrase hand paths + 1 cohesive touch cascade
  // ============================================================================
  // Bars 9-10 (32-40): Diagonal opposing chord -> smooth inward L/R tap steps -> wing slide
  // L: (-2.1, 1.1) -> (-1.6, 0.65) -> (-1.1, 0.25) -> (-0.65, -0.25) -> slide (-0.95,-0.75)->(-1.55,-1.2)
  // R: (2.1, -1.1) -> (1.65, -0.65) -> (1.2, -0.2) -> (0.75, 0.25) -> (1.15, 0.75)
  pushDouble(32, -2.1, 1.1, 2.1, -1.1, 'tap', 'tap');
  pushNote(33, -1.6, 0.65, 'tap');
  pushNote(33.5, 1.65, -0.65, 'tap');
  pushNote(34, -1.1, 0.25, 'tap');
  pushNote(35, 1.2, -0.2, 'tap');
  pushNote(35.5, -0.65, -0.25, 'tap');
  pushNote(36, 0.75, 0.25, 'tap');
  pushNote(36.75, 1.15, 0.75, 'tap');
  pushNote(37.5, -0.95, -0.75, 'tap');
  pushSlide(
    38,
    -1.45,
    -1.15,
    [{ beat: 39.5, x: -2.15, y: -0.65, easing: 'xiyo' }],
    'xiyo',
  );

  // Bars 11-12 (40-48): Cardinal horizontal extremes -> smooth inward/outward steps -> right wing slide
  pushDouble(40, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap');
  pushNote(41, 1.9, 0.55, 'tap');
  pushNote(41.5, -1.9, -0.55, 'tap');
  pushNote(42, -1.35, -0.95, 'tap');
  pushNote(42.5, 1.35, 0.95, 'tap');
  pushNote(43, -0.85, -1.15, 'tap');
  pushNote(43.5, 0.85, 1.15, 'tap');
  pushDouble(44, -1.35, -0.75, 1.35, 0.75, 'tap', 'tap');
  pushNote(45, -1.75, -0.25, 'tap');
  pushNote(45.5, 1.75, 0.25, 'tap');
  pushSlide(
    46,
    2.05,
    0.8,
    [{ beat: 47.5, x: 1.85, y: 1.25, easing: 'xoyi' }],
    'xoyi',
  );

  // Bars 13-14 (48-56): Wide upper chord -> compact tap steps -> cohesive 4-note lower touch cascade -> taps
  pushDouble(48, -2.15, 1.15, 2.15, 1.15, 'tap', 'tap');
  pushNote(48.75, 1.65, 0.75, 'tap');
  pushNote(49.5, -1.65, 0.75, 'tap');
  pushNote(50, -1.15, 0.35, 'tap');
  pushNote(50.5, 1.15, 0.35, 'tap');
  pushNote(51, -0.75, -0.15, 'tap');
  pushNote(51.5, 0.75, -0.15, 'tap');
  // Cohesive 4-note touch cascade along lower skyline (no tap mixing!)
  pushNote(52, -1.65, -1.05, 'touch', { color: '#67e8f9' });
  pushNote(52.5, -0.95, -1.25, 'touch', { color: '#67e8f9' });
  pushNote(53, 0.95, -1.25, 'touch', { color: '#67e8f9' });
  pushNote(53.5, 1.65, -1.05, 'touch', { color: '#67e8f9' });
  // Compact tap finish
  pushNote(54, -1.85, -0.55, 'tap');
  pushNote(54.5, 1.85, -0.55, 'tap');
  pushNote(55, -1.45, 0.15, 'tap');
  pushNote(55.5, 1.45, 0.15, 'tap');

  // Bars 15-16 (56-64): snare_fill_build — ALL crisp taps converging smoothly inward per hand
  // L: (-2.1, 1.1) -> (-1.75, 0.65) -> (-1.45, 0.2) -> (-1.15, -0.25) -> (-0.85, -0.6) -> (-0.6, -0.9) -> (-1.2, -1.15)
  // R: (2.1, 1.1) -> (1.75, 0.65) -> (1.45, 0.2) -> (1.15, -0.25) -> (0.85, -0.6) -> (0.6, -0.9) -> (1.2, -1.15) -> (0.0, 1.4)
  pushDouble(56, -2.1, 1.1, 2.1, 1.1, 'tap', 'tap');
  pushNote(57, -1.75, 0.65, 'tap', { color: '#f472b6' });
  pushNote(58, 1.75, 0.65, 'tap', { color: '#f472b6' });
  pushNote(59, -1.45, 0.2, 'tap', { color: '#f472b6' });
  pushNote(59.5, 1.45, 0.2, 'tap', { color: '#f472b6' });
  pushNote(60, -1.15, -0.25, 'tap');
  pushNote(60.5, 1.15, -0.25, 'tap');
  pushNote(61, -0.85, -0.6, 'tap');
  pushNote(61.5, 0.85, -0.6, 'tap');
  pushNote(62, -1.25, -0.25, 'tap', { color: '#fbbf24' });
  pushNote(62.25, 1.25, -0.25, 'tap', { color: '#fbbf24' });
  pushNote(62.5, -0.85, 0.25, 'tap', { color: '#fbbf24' });
  pushNote(62.75, 0.85, 0.25, 'tap', { color: '#fbbf24' });
  pushNote(63, -0.75, 0.85, 'tap', { color: '#fbbf24' });
  pushDouble(63.5, -1.2, 1.0, 1.2, 1.0, 'tap', 'tap', '#fbbf24'); // phrase-closer double

  // ============================================================================
  // 03. Cyberspace Mainframe (Bars 17-32, beats 64-128)
  // Crisp taps + expressive curved slides (no stray single touches in tap runs!)
  // ============================================================================
  // Bars 17-18 (64-72): L descends left rail smoothly from 63.5, R traces upper-to-lower arc
  pushDouble(64, -1.95, 0.95, 1.95, 0.95, 'tap', 'tap');
  pushNote(65, -1.85, 0.45, 'tap');
  pushNote(65.5, 1.75, 0.45, 'tap');
  pushSlide(
    66,
    1.55,
    -0.05,
    [{ beat: 67.5, x: 2.1, y: -0.65, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(67, -1.55, -0.05, 'tap', { color: '#e879f9' });
  pushNote(68, -1.35, -0.5, 'tap');
  pushNote(68.5, 1.65, -0.95, 'tap');
  pushNote(69, -1.1, -0.95, 'tap');
  pushNote(69.5, 1.15, -1.15, 'tap');
  pushNote(70, -0.75, -1.25, 'tap');
  pushNote(70.5, 0.75, -0.75, 'tap');
  pushNote(71, -1.15, -0.85, 'tap', { color: '#e879f9' });
  pushNote(71.5, 1.45, -0.85, 'tap');

  // Bars 19-20 (72-80): Vertical wing slides + guided horizontal arch
  pushDouble(72, -2.05, 1.15, 2.05, -1.15, 'tap', 'tap');
  pushSlide(
    72.5,
    -2.15,
    0.55,
    [{ beat: 73.75, x: -1.85, y: -0.35, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(73, 1.85, -0.55, 'tap', { color: '#e879f9' });
  pushNote(74.25, 1.55, 0.05, 'tap');
  pushNote(74.75, -1.6, -0.75, 'tap');
  pushNote(75.25, 1.25, 0.65, 'tap');
  pushSlide(
    76,
    -1.95,
    -1.15,
    [
      { beat: 77.25, x: -1.25, y: -0.35, easing: 'xiyo' },
      { beat: 78.5, x: -1.75, y: 0.45, easing: 'xoyi' },
    ],
    'sine-io',
  );
  pushNote(77, 1.85, 1.1, 'tap', { color: '#e879f9' });
  pushNote(79, -1.45, 0.85, 'tap');
  pushNote(79.5, 1.45, 0.85, 'tap');

  // Bars 21-22 (80-88): Cardinal horizontal split -> smooth vertical sweep
  pushDouble(80, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap');
  pushNote(81, -1.95, 0.55, 'tap', { color: '#e879f9' });
  pushNote(81.5, 1.95, -0.55, 'tap');
  pushSlide(
    82,
    1.85,
    -1.05,
    [{ beat: 83.5, x: 1.25, y: -1.25, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(83, -1.65, 1.05, 'tap', { color: '#e879f9' });
  pushNote(84, -1.15, 0.75, 'tap');
  pushNote(84.5, 0.95, -0.75, 'tap');
  pushNote(85, -0.75, 0.35, 'tap');
  pushNote(85.5, 0.75, -0.25, 'tap');
  pushSlide(
    86,
    -1.2,
    0.75,
    [{ beat: 87.5, x: -2.05, y: 1.15, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(87, 1.35, 0.3, 'tap', { color: '#e879f9' });

  // Bars 23-24 (88-96): Smooth transition from 87.5 -> compact diagonal steps -> center strike -> turnaround
  pushDouble(88, -1.95, 0.55, 1.95, -0.55, 'tap', 'tap');
  pushNote(89, 1.55, -0.25, 'tap', { color: '#e879f9' });
  pushNote(89.5, -1.55, 0.25, 'tap');
  pushNote(90, 1.15, 0.15, 'tap');
  pushNote(90.5, -1.15, -0.15, 'tap');
  pushNote(91, 0.65, 0.05, 'tap', { color: '#e879f9' });
  pushNote(91.5, -0.65, -0.05, 'tap');
  pushNote(92, 0.0, 0.0, 'tap', { color: '#fbbf24' }); // walked-into solitary center strike #1 (clear air!)
  pushNote(93.5, -1.25, 0.85, 'tap', { color: '#e879f9' });
  pushNote(94, 1.25, -0.85, 'tap');
  // Turnaround 16th fill stepping cleanly outward
  pushNote(94.75, -1.65, 0.65, 'tap', { color: '#fbbf24' });
  pushNote(95, 1.65, -0.65, 'tap', { color: '#fbbf24' });
  pushNote(95.5, -2.05, 0.3, 'tap', { color: '#fbbf24' });
  pushNote(95.75, 2.05, -0.3, 'tap', { color: '#fbbf24' });

  // Bars 25-26 (96-104): lead_theme_a2 + cohesive 4-note glassBell touch cascade at 102-103.5
  pushDouble(96, -2.1, 1.15, 2.1, 1.15, 'tap', 'tap');
  pushNote(97, -1.75, 0.65, 'tap', { color: '#e879f9' });
  pushNote(97.5, 1.75, 0.65, 'tap');
  pushSlide(
    98,
    1.55,
    0.15,
    [{ beat: 99.25, x: 2.1, y: -0.45, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(99, -1.45, 0.15, 'tap', { color: '#e879f9' });
  pushNote(99.5, -1.1, -0.35, 'tap');
  pushSlide(
    100,
    -1.45,
    0.45,
    [{ beat: 101.5, x: -1.75, y: 0.95, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(101, 1.65, 0.45, 'tap', { color: '#e879f9' });
  // Cohesive 4-note GlassBell touch cascade sweeping smoothly across upper-mid skyline
  pushNote(102, 1.55, 0.95, 'touch', { color: '#67e8f9' });
  pushNote(102.5, 0.85, 1.2, 'touch', { color: '#67e8f9' });
  pushNote(103, -0.85, 1.2, 'touch', { color: '#67e8f9' });
  pushNote(103.5, -1.55, 0.95, 'touch', { color: '#67e8f9' });

  // Bars 27-28 (104-112): Clean compact tap + slide phrasing
  pushDouble(104, -2.0, -1.2, 2.0, -1.2, 'tap', 'tap');
  pushNote(105, 1.65, -0.75, 'tap', { color: '#e879f9' });
  pushNote(105.5, -1.65, -0.75, 'tap');
  pushSlide(
    106,
    -1.4,
    -0.25,
    [{ beat: 107.5, x: -0.85, y: 0.45, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(107, 1.35, -0.25, 'tap', { color: '#e879f9' });
  pushNote(108, 1.05, 0.35, 'tap');
  pushNote(108.5, -0.65, 0.85, 'tap');
  pushNote(109, 0.75, 0.85, 'tap');
  pushNote(109.5, -1.05, 1.2, 'tap');
  pushSlide(
    110,
    1.25,
    1.15,
    [{ beat: 111.5, x: 2.0, y: 0.75, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(111, -1.55, 0.95, 'tap', { color: '#e879f9' });

  // Bars 29-30 (112-120): D6 peak! Wide split + smooth wing arcs
  pushDouble(112, -2.25, 0.65, 2.25, -0.65, 'tap', 'tap');
  pushNote(113, -1.85, 0.15, 'tap', { color: '#e879f9' });
  pushNote(113.5, 1.85, -0.15, 'tap');
  pushSlide(
    114,
    1.65,
    0.45,
    [{ beat: 115.5, x: 2.15, y: 1.15, easing: 'xoyi' }],
    'xoyi',
    '#67e8f9',
  );
  pushNote(115, -1.55, -0.35, 'tap', { color: '#e879f9' });
  pushNote(116, -1.35, -0.85, 'tap');
  pushNote(116.5, 1.75, 0.85, 'tap');
  pushNote(117, -0.95, -1.15, 'tap');
  pushNote(117.5, 1.25, 0.45, 'tap');
  pushSlide(
    118,
    -1.3,
    -0.8,
    [{ beat: 119.5, x: -2.05, y: -0.2, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(119, 0.95, -0.15, 'tap', { color: '#e879f9' });

  // Bars 31-32 (120-128): Turnaround into Breakdown
  pushDouble(120, -2.0, 1.2, 2.0, 1.2, 'tap', 'tap');
  pushNote(121, -1.65, 0.7, 'tap');
  pushNote(121.5, 1.65, 0.7, 'tap');
  pushNote(122, -1.25, 0.25, 'tap');
  pushNote(122.5, 1.25, 0.25, 'tap');
  pushNote(123, -0.85, -0.25, 'tap');
  pushNote(123.5, 0.85, -0.25, 'tap');
  pushDouble(124, -1.35, -0.85, 1.35, -0.85, 'tap', 'tap');
  pushNote(125, -1.75, -0.45, 'tap', { color: '#fbbf24' });
  pushNote(126, 1.75, -0.45, 'tap');
  pushNote(126.75, -2.05, 0.15, 'tap', { color: '#fbbf24' });
  pushNote(127, 2.05, 0.15, 'tap', { color: '#fbbf24' });
  pushNote(127.5, -1.65, 0.75, 'tap', { color: '#fbbf24' });
  pushNote(127.75, 1.65, 0.75, 'tap', { color: '#fbbf24' });

  // ============================================================================
  // 04. Hologram Rain Breakdown (Bars 33-40, beats 128-160)
  // Quiet ambient section: pure touch raindrops + flowing slides -> crisp tap build
  // ============================================================================
  pushNote(128, -2.0, 1.25, 'touch', { color: '#67e8f9' });
  pushNote(129, 2.0, 1.15, 'touch', { color: '#67e8f9' });
  pushSlide(
    130,
    -1.85,
    0.85,
    [
      { beat: 131.25, x: -1.15, y: 0.0, easing: 'sine-io' },
      { beat: 132.5, x: -1.95, y: -1.15, easing: 'xoyi' },
    ],
    'sine-io',
    '#67e8f9',
  );
  pushNote(130.5, 1.75, 0.55, 'touch', { color: '#a5f3fc' });
  pushNote(132, 1.45, -0.15, 'touch', { color: '#a5f3fc' });
  pushNote(133.5, 1.2, -0.85, 'touch', { color: '#67e8f9' });
  pushSlide(
    134,
    -1.65,
    -0.95,
    [{ beat: 135.5, x: -0.95, y: 0.35, easing: 'xiyo' }],
    'xiyo',
    '#67e8f9',
  );

  pushNote(136, 1.85, 1.25, 'touch', { color: '#67e8f9' });
  pushNote(137, -1.65, 1.1, 'touch', { color: '#67e8f9' });
  pushSlide(
    138,
    1.85,
    0.85,
    [
      { beat: 139.25, x: 1.15, y: -0.05, easing: 'sine-io' },
      { beat: 140.5, x: 1.95, y: -1.15, easing: 'xiyo' },
    ],
    'sine-io',
    '#67e8f9',
  );
  pushNote(138.5, -1.45, 0.45, 'touch', { color: '#a5f3fc' });
  pushNote(140, -1.25, -0.25, 'touch', { color: '#a5f3fc' });
  pushSlide(
    142,
    -1.55,
    -0.85,
    [{ beat: 143.5, x: -0.65, y: -1.15, easing: 'xoyi' }],
    'xoyi',
    '#67e8f9',
  );

  // Bars 37-38 (144-152): bass swell build-in
  pushNote(144, 1.95, 1.1, 'touch', { color: '#67e8f9' });
  pushNote(145.5, -1.95, 0.95, 'touch', { color: '#67e8f9' });
  pushSlide(
    146,
    -1.75,
    0.35,
    [{ beat: 147.5, x: -1.15, y: -0.55, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(147, 1.75, 0.45, 'touch', { color: '#a5f3fc' });
  pushSlide(
    148,
    1.55,
    -0.25,
    [
      { beat: 149.5, x: 0.75, y: -0.95, easing: 'sine-io' },
      { beat: 151, x: 1.85, y: -0.55, easing: 'xiyo' },
    ],
    'sine-io',
  );
  pushNote(149, -1.35, -0.95, 'touch', { color: '#a5f3fc' });

  // Bars 39-40 (152-160): snare_fill_build -> ALL crisp taps stepping smoothly outward-in
  pushNote(152, -1.85, -1.05, 'tap');
  pushNote(153, 1.85, -1.05, 'tap', { color: '#f472b6' });
  pushNote(154, -1.55, -0.55, 'tap');
  pushNote(155, 1.55, -0.55, 'tap', { color: '#f472b6' });
  pushNote(156, -1.25, -0.05, 'tap');
  pushNote(156.5, 1.25, -0.05, 'tap');
  pushNote(157, -0.95, 0.45, 'tap');
  pushNote(157.5, 0.95, 0.45, 'tap');
  pushNote(158, -1.15, 0.15, 'tap', { color: '#fbbf24' });
  pushNote(158.25, 1.15, 0.15, 'tap', { color: '#fbbf24' });
  pushNote(158.5, -0.95, -0.45, 'tap', { color: '#fbbf24' });
  pushNote(158.75, 0.95, -0.45, 'tap', { color: '#fbbf24' });
  pushNote(159, -0.85, -0.95, 'tap', { color: '#fbbf24' });
  pushDouble(159.5, -1.35, -1.15, 1.35, -1.15, 'tap', 'tap', '#fbbf24'); // phrase-closer double

  // ============================================================================
  // 05. Overdrive Horizon (Bars 41-56, beats 160-224)
  // Peak Lv.8 energy: crisp tap streams + sweeping slides + 2 cohesive touch cascades
  // ============================================================================
  // Bars 41-42 (160-168)
  pushDouble(160, -1.95, -0.95, 1.95, -0.95, 'tap', 'tap', '#f472b6');
  pushNote(161, -1.85, -0.45, 'tap');
  pushNote(161.5, 1.85, -0.45, 'tap');
  pushSlide(
    162,
    1.65,
    0.05,
    [{ beat: 163.5, x: 2.05, y: 0.75, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(163, -1.55, 0.1, 'tap', { color: '#fbbf24' });
  // Compact inward tap stream
  pushNote(164, -1.35, 0.55, 'tap');
  pushNote(164.5, 1.75, 1.05, 'tap');
  pushNote(165, -1.05, 1.05, 'tap');
  pushNote(165.5, 1.25, 1.15, 'tap');
  pushDouble(166, -1.65, 1.15, 1.65, 1.15, 'tap', 'tap');
  pushNote(167, -1.95, 0.65, 'tap');
  pushNote(167.5, 1.95, 0.65, 'tap');

  // Bars 43-44 (168-176)
  pushDouble(168, -2.15, -1.15, 2.15, 1.15, 'tap', 'tap', '#f472b6');
  pushNote(169, 1.85, 0.65, 'tap');
  pushNote(169.5, -1.85, -0.65, 'tap');
  pushSlide(
    170,
    -1.65,
    -0.1,
    [{ beat: 171.5, x: -2.05, y: 0.65, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(171, 1.55, 0.1, 'tap', { color: '#fbbf24' });
  pushNote(172, 1.25, -0.45, 'tap');
  pushNote(172.5, -1.75, 0.95, 'tap');
  pushNote(173, 0.95, -0.95, 'tap');
  pushNote(173.5, -1.25, 1.15, 'tap');
  pushSlide(
    174,
    1.35,
    -1.15,
    [{ beat: 175.5, x: 2.1, y: -0.65, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(175, -1.65, 0.75, 'tap');

  // Bars 45-46 (176-184): Cardinal horizontal chord -> cohesive 4-note upper touch cascade!
  pushDouble(176, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap');
  pushNote(177, -1.95, 0.55, 'tap');
  pushNote(177.5, 1.95, -0.55, 'tap');
  pushSlide(
    178,
    1.75,
    -1.05,
    [{ beat: 179.5, x: 1.15, y: -1.2, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(179, -1.65, 1.0, 'tap', { color: '#fbbf24' });
  // Cohesive 4-note touch cascade sweeping across lower-to-mid arc
  pushNote(180, -1.55, -1.05, 'touch', { color: '#67e8f9' });
  pushNote(180.5, -0.85, -1.25, 'touch', { color: '#67e8f9' });
  pushNote(181, 0.85, -1.25, 'touch', { color: '#67e8f9' });
  pushNote(181.5, 1.55, -1.05, 'touch', { color: '#67e8f9' });
  pushDouble(182, -1.95, -0.55, 1.95, -0.55, 'tap', 'tap');
  pushNote(183, -1.65, 0.15, 'tap');
  pushNote(183.5, 1.65, 0.15, 'tap');

  // Bars 47-48 (184-192): Walk smoothly into solitary center strike #2 at beat 190!
  pushDouble(184, -2.15, 1.15, 2.15, -1.15, 'tap', 'tap');
  pushNote(185, 1.75, -0.65, 'tap');
  pushNote(185.5, -1.75, 0.65, 'tap');
  pushSlide(
    186,
    -1.45,
    0.2,
    [{ beat: 187.5, x: -0.95, y: -0.4, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(187, 1.35, -0.2, 'tap', { color: '#fbbf24' });
  pushNote(188, 0.95, 0.25, 'tap');
  pushNote(188.5, -0.65, -0.15, 'tap');
  pushDouble(189, -1.2, 0.55, 1.2, -0.55, 'tap', 'tap', '#fbbf24');
  pushNote(190, 0.0, 0.0, 'tap', { color: '#fbbf24' }); // solitary center anchor #2 (clear air >= 1.5 beats behind!)
  pushNote(190.75, -1.35, -0.75, 'tap', { color: '#fbbf24' });
  pushNote(191, 1.35, 0.75, 'tap', { color: '#fbbf24' });
  pushNote(191.5, -1.85, -1.05, 'tap', { color: '#fbbf24' });
  pushNote(191.75, 1.85, 1.05, 'tap', { color: '#fbbf24' });

  // Bars 49-50 (192-200): Climax Peak! Smooth L/R climbing streams + 16th corner-to-mid burst
  pushDouble(192, -2.2, -1.05, 2.2, -1.05, 'tap', 'tap', '#fbbf24');
  pushNote(193, -1.85, -0.55, 'tap');
  pushNote(193.5, 1.85, -0.55, 'tap');
  pushSlide(
    194,
    1.65,
    0.05,
    [{ beat: 195.5, x: 2.05, y: 0.75, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(195, -1.55, 0.05, 'tap', { color: '#00f0ff' });
  // Compact 16th burst stepping inward smoothly per hand
  pushNote(196, -1.35, 0.55, 'tap');
  pushNote(196.25, 1.75, 1.05, 'tap');
  pushNote(196.5, -1.05, 1.05, 'tap');
  pushNote(196.75, 1.25, 1.2, 'tap');
  pushNote(197.5, -1.55, 1.15, 'tap');
  pushDouble(198, -2.05, 0.65, 2.05, 0.65, 'tap', 'tap');
  pushNote(199, 1.75, 0.15, 'tap');
  pushNote(199.5, -1.75, 0.15, 'tap');

  // Bars 51-52 (200-208): E6 peak!
  pushDouble(200, -2.15, 1.2, 2.15, 1.2, 'tap', 'tap', '#fbbf24');
  pushNote(201, 1.85, 0.7, 'tap');
  pushNote(201.5, -1.85, 0.7, 'tap');
  pushSlide(
    202,
    -1.65,
    0.15,
    [{ beat: 203.5, x: -2.05, y: -0.55, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(203, 1.55, 0.15, 'tap', { color: '#00f0ff' });
  pushNote(204, 1.35, -0.45, 'tap');
  pushNote(204.5, -1.75, -0.95, 'tap');
  pushNote(205, 1.05, -0.95, 'tap');
  pushNote(205.5, -1.25, -1.2, 'tap');
  pushDouble(206, -1.85, -1.15, 1.85, -1.15, 'tap', 'tap');
  pushNote(207, -1.55, -0.65, 'tap');
  pushNote(207.5, 1.55, -0.65, 'tap');

  // Bars 53-54 (208-216): Cardinal chord -> sweeping slide -> cohesive 4-note touch cascade!
  pushDouble(208, -2.4, 0.0, 2.4, 0.0, 'tap', 'tap', '#fbbf24');
  pushSlide(
    208.5,
    2.05,
    0.55,
    [
      { beat: 209.5, x: 1.65, y: 1.05, easing: 'sine-io' },
      { beat: 210.5, x: 1.05, y: 1.25, easing: 'xoyi' },
    ],
    'sine-io',
  );
  pushNote(209, -2.05, -0.55, 'tap', { color: '#00f0ff' });
  pushNote(211, -1.75, -1.05, 'tap');
  pushNote(211.5, 1.45, 0.85, 'tap');
  // Cohesive 4-note touch cascade across mid-lower plane
  pushNote(212, -1.65, -0.65, 'touch', { color: '#67e8f9' });
  pushNote(212.5, -0.95, -0.9, 'touch', { color: '#67e8f9' });
  pushNote(213, 0.95, -0.9, 'touch', { color: '#67e8f9' });
  pushNote(213.5, 1.65, -0.65, 'touch', { color: '#67e8f9' });
  pushDouble(214, -2.05, -1.15, 2.05, -1.15, 'tap', 'tap');
  pushNote(215, -1.75, -0.6, 'tap');
  pushNote(215.5, 1.75, -0.6, 'tap');

  // Bars 55-56 (216-224): Final Overdrive turnaround — ALL crisp taps + slide
  pushDouble(216, -2.15, 1.1, 2.15, -1.1, 'tap', 'tap');
  pushNote(217, 1.85, -0.6, 'tap');
  pushNote(217.5, -1.85, 0.6, 'tap');
  pushSlide(
    218,
    -1.65,
    0.05,
    [{ beat: 219.5, x: -1.15, y: -0.65, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(219, 1.55, 0.05, 'tap', { color: '#00f0ff' });
  pushDouble(220, -1.45, -1.05, 1.45, 0.65, 'tap', 'tap', '#fbbf24');
  pushNote(221, 0.0, 1.45, 'tap', { color: '#fbbf24' }); // cardinal top extreme
  pushNote(221.5, -1.85, -0.6, 'tap');
  pushNote(222, 1.85, 0.95, 'tap');
  pushNote(222.75, -2.05, -0.1, 'tap', { color: '#fbbf24' });
  pushNote(223, 2.05, 0.45, 'tap', { color: '#fbbf24' });
  pushNote(223.5, -1.75, 0.45, 'tap', { color: '#fbbf24' });
  pushNote(223.75, 1.75, -0.1, 'tap', { color: '#fbbf24' });

  // ============================================================================
  // 06. Signal Decay Outro (Bars 57-64, beats 224-256)
  // Smooth tap + slide de-escalation -> quiet GlassBell touch chimes -> final slide
  // ============================================================================
  pushDouble(224, -2.05, 1.05, 2.05, 1.05, 'tap', 'tap');
  pushSlide(
    226,
    1.85,
    0.55,
    [{ beat: 227.5, x: 1.15, y: -0.35, easing: 'sine-io' }],
    'sine-io',
  );
  pushSlide(
    228,
    -1.85,
    0.55,
    [{ beat: 230.5, x: -1.15, y: -0.65, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(231, 1.45, -0.75, 'tap');
  pushSlide(
    232,
    -1.65,
    -0.95,
    [
      { beat: 234, x: 0.0, y: 0.55, easing: 'sine-io' },
      { beat: 236, x: 1.65, y: -0.95, easing: 'sine-out' },
    ],
    'sine-io',
    '#38bdf8',
  );

  // Bars 61-64: Quiet GlassBell outro touches (240-246) -> final horizon slide (248-252)
  pushNote(240, -1.95, 1.1, 'touch', { color: '#67e8f9' });
  pushNote(242, 1.95, 1.1, 'touch', { color: '#67e8f9' });
  pushNote(244, 1.95, -1.05, 'touch', { color: '#67e8f9' });
  pushNote(246, -1.95, -1.05, 'touch', { color: '#67e8f9' });
  pushSlide(
    248,
    -2.0,
    -0.15,
    [
      { beat: 250, x: 0.0, y: 0.65, easing: 'sine-io' },
      { beat: 252, x: 2.0, y: -0.15, easing: 'sine-out' },
    ],
    'sine-io',
    '#00f0ff',
  );

  return notes;
}

const NEON_CYBERSPACE_EVENTS: EventData[] = [
  {
    id: 'nc-evt-1',
    type: 'event',
    eventType: 'text_display',
    beat: 1,
    text: '01 · Boot Sequence',
    textDuration: 2.5,
    fontSize: 28,
    color: '#67e8f9',
    y: -0.78,
  },
  {
    id: 'nc-evt-2',
    type: 'event',
    eventType: 'bg_change',
    beat: 32,
    gradientStart: '#06142e',
    gradientEnd: '#1f083a',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-3',
    type: 'event',
    eventType: 'text_display',
    beat: 32,
    text: '02 · Neon Grid',
    textDuration: 2.0,
    fontSize: 28,
    color: '#00f0ff',
    y: -0.78,
  },
  {
    id: 'nc-evt-4',
    type: 'event',
    eventType: 'bg_change',
    beat: 64,
    gradientStart: '#0c0928',
    gradientEnd: '#2e084b',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-5',
    type: 'event',
    eventType: 'note_color_change',
    beat: 64,
    noteColor: '#22d3ee',
    duration: 1.2,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-6',
    type: 'event',
    eventType: 'text_display',
    beat: 64,
    text: '03 · Cyberspace Mainframe',
    textDuration: 2.2,
    fontSize: 28,
    color: '#e879f9',
    y: -0.78,
  },
  {
    id: 'nc-evt-7',
    type: 'event',
    eventType: 'bg_change',
    beat: 128,
    gradientStart: '#031022',
    gradientEnd: '#0b2548',
    duration: 1.8,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-8',
    type: 'event',
    eventType: 'note_color_change',
    beat: 128,
    noteColor: '#67e8f9',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-9',
    type: 'event',
    eventType: 'speed_change',
    beat: 128,
    speed: 0.88,
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-10',
    type: 'event',
    eventType: 'text_display',
    beat: 128,
    text: '04 · Hologram Rain',
    textDuration: 2.2,
    fontSize: 28,
    color: '#67e8f9',
    y: -0.78,
  },
  {
    id: 'nc-evt-11',
    type: 'event',
    eventType: 'speed_change',
    beat: 154,
    speed: 1.0,
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-12',
    type: 'event',
    eventType: 'bg_change',
    beat: 160,
    gradientStart: '#1b052e',
    gradientEnd: '#3f0848',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-13',
    type: 'event',
    eventType: 'note_color_change',
    beat: 160,
    noteColor: '#f472b6',
    duration: 1.0,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-14',
    type: 'event',
    eventType: 'text_display',
    beat: 160,
    text: '05 · Overdrive Horizon',
    textDuration: 2.2,
    fontSize: 30,
    color: '#fbbf24',
    y: -0.78,
  },
  {
    id: 'nc-evt-15',
    type: 'event',
    eventType: 'note_color_change',
    beat: 192,
    noteColor: '#00f0ff',
    duration: 1.2,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-16',
    type: 'event',
    eventType: 'bg_change',
    beat: 224,
    gradientStart: '#050c1e',
    gradientEnd: '#140a24',
    duration: 2.0,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-17',
    type: 'event',
    eventType: 'note_color_change',
    beat: 224,
    noteColor: '#38bdf8',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nc-evt-18',
    type: 'event',
    eventType: 'text_display',
    beat: 224,
    text: '06 · Signal Decay',
    textDuration: 2.5,
    fontSize: 28,
    color: '#38bdf8',
    y: -0.78,
  },
];

export const NEON_CYBERSPACE_CHART: ChartData = {
  metadata: {
    title: 'Neon Cyberspace',
    artist: 'NeonSynth // Procedural',
    difficulty: 'Hard Lv.8',
    bpm: 118,
    offset: 0,
    bgScheme: {
      gradientStart: '#050c1e',
      gradientEnd: '#1b072c',
      accentColor: '#00f0ff',
    },
    noteColor: '#00f0ff',
    effectToggles: {
      bloom: true,
      particles: true,
      projection: true,
      gridLines: true,
    },
  },
  notes: buildNeonCyberspaceNotes(),
  events: NEON_CYBERSPACE_EVENTS,
};
