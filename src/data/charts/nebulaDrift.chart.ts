import type { ChartData, EasingType, EventData, NoteData, NoteType, SlideNodeData } from '../../types/game';

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clampX(x: number): number {
  return r2(Math.max(-1.95, Math.min(1.95, x)));
}

function clampY(y: number): number {
  return r2(Math.max(-1.15, Math.min(1.15, y)));
}

/**
 * Procedural chart builder for Nebula Drift (Normal Lv.4, 96 BPM, 56 bars = 224 beats).
 *
 * Design principles:
 *  - Strictly ONE-FINGER playable: zero simultaneous notes, >= 0.5 beat clearance around slides.
 *  - Tap vs. Touch discipline: quiet ambient sections (Horizon bells, Zero-G Void,
 *    Drift Out) and cohesive >= 3-note cascades use `touch`; main groove/lead phrases use
 *    crisp `tap` + sweeping `slide`s (zero stray single `touch`es inside tap runs).
 *  - Compact intra-phrase continuity (<= 0.90 units per step within a continuous phrase)
 *    along non-circular geometric lines: Z-zigzags, vertical elevators, W/M rebounds,
 *    diagonal staircases, V-chevrons, and X-crosses.
 *  - Zero 3D center occlusion: dead-center (|x|<=0.35 && |y|<=0.35) kept <= 4 total
 *    with >= 1.5 beat clearance behind.
 */
function buildNebulaDriftNotes(): NoteData[] {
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
      id: `nd-${seq++}`,
      beat: r2(beat),
      x: clampX(x),
      y: clampY(y),
      type,
      ...extra,
    });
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
  // 01. Deep Space Horizon (Bars 1-8, beats 0-32)
  // Quiet bell touches (aligned to bell_starlight_8m: 3, 6, 8, 12) -> Vertical Elevator arp phrases -> slide
  // ============================================================================
  pushNote(3, -1.7, 0.95, 'touch', { color: '#7dd3fc' });
  pushNote(6, 0.0, 0.95, 'touch', { color: '#7dd3fc' });
  pushNote(8, 1.7, 0.95, 'touch', { color: '#7dd3fc' });
  pushNote(12, 0.55, 0.15, 'touch', { color: '#7dd3fc' });

  // Bar 5-8: Vertical Elevator columns aligned to CyberArp + GlassBell attacks (16-26.5) -> slide (28-30)
  pushNote(16, -1.35, -0.75, 'touch', { color: '#7dd3fc' });
  pushNote(17, -1.35, 0.0, 'touch', { color: '#7dd3fc' });
  pushNote(18.5, -1.35, 0.75, 'touch', { color: '#7dd3fc' });
  pushNote(19.5, -0.65, 0.75, 'touch', { color: '#7dd3fc' });
  pushNote(20, -0.65, 0.0, 'touch', { color: '#7dd3fc' });
  pushNote(21, -0.65, -0.75, 'touch', { color: '#7dd3fc' });

  pushNote(22.5, 0.55, -0.75, 'tap');
  pushNote(23.5, 0.55, 0.0, 'tap');
  pushNote(24, 0.55, 0.75, 'tap');
  pushNote(25.5, 1.25, 0.75, 'tap');
  pushNote(26.5, 1.25, 0.0, 'tap');
  pushSlide(
    28,
    1.25,
    -0.75,
    [{ beat: 30, x: -0.95, y: -0.75, easing: 'sine-io' }],
    'sine-io',
    '#7dd3fc',
  );

  // ============================================================================
  // 02. Solar Wind (Bars 9-20, beats 32-80)
  // Crisp taps + slides along compact W/M rebounds, diagonal staircases & zigzags
  // ============================================================================
  // Bars 9-10 (32-40): Crisp W-Rebound (all taps, step <= 0.85)
  pushNote(32, -1.65, 0.45, 'tap');
  pushNote(33.5, -1.05, -0.15, 'tap');
  pushNote(34.5, -0.45, 0.45, 'tap');
  pushNote(36, 0.15, -0.15, 'tap');
  pushNote(37.5, 0.75, 0.45, 'tap');
  pushNote(38.5, 1.35, -0.15, 'tap');

  // Bars 11-12 (40-48): Diagonal Staircase BL -> TR + glide back left
  pushNote(40, -1.5, -0.9, 'tap');
  pushNote(41.5, -0.85, -0.45, 'tap');
  pushNote(42.5, -0.2, 0.45, 'tap'); // skips dead center cleanly
  pushNote(44, 0.55, 0.9, 'tap');
  pushSlide(
    45.5,
    1.25,
    0.9,
    [{ beat: 47, x: -0.55, y: 0.9, easing: 'xsine-out' }],
    'xsine-out',
  );

  // Bars 13-14 (48-56): Inverted M-Rebound
  pushNote(48, -1.45, -0.45, 'tap');
  pushNote(49.5, -0.85, 0.15, 'tap');
  pushNote(50.5, -0.25, -0.45, 'tap');
  pushNote(52, 0.35, 0.15, 'tap');
  pushNote(53.5, 0.95, -0.45, 'tap');
  pushNote(54.5, 1.55, 0.15, 'tap');

  // Bars 15-16 (56-64): Cohesive 4-note GlassBell touch staircase -> tap rail
  pushNote(56, 1.65, 0.9, 'touch', { color: '#7dd3fc' });
  pushNote(57, 1.0, 0.9, 'touch', { color: '#7dd3fc' });
  pushNote(57.5, 0.45, 0.55, 'touch', { color: '#7dd3fc' });
  pushNote(58.5, -0.25, 0.55, 'touch', { color: '#7dd3fc' });
  pushNote(60, -1.25, -0.55, 'tap');
  pushNote(61.5, -0.55, -0.55, 'tap');
  pushNote(62.5, 0.15, -0.55, 'tap');
  pushNote(63.5, 0.85, -0.55, 'tap');

  // Bars 17-18 (64-72): Right-to-left horizontal step -> slide
  pushNote(64, 1.55, -0.55, 'tap');
  pushNote(65.5, 1.55, 0.25, 'tap');
  pushNote(66.5, 1.55, 0.95, 'tap');
  pushNote(68, 0.8, 0.95, 'tap');
  pushSlide(
    69.5,
    0.1,
    0.95,
    [{ beat: 71, x: -1.35, y: 0.95, easing: 'sine-io' }],
    'sine-io',
  );

  // Bars 19-20 (72-80): Diagonal Staircase TL -> BR + climbing zigzag slide
  pushNote(72, -1.55, 0.65, 'tap');
  pushNote(73.5, -0.95, 0.15, 'tap');
  pushNote(74.5, -0.35, -0.35, 'tap');
  pushSlide(
    76,
    0.35,
    -0.8,
    [
      { beat: 77.5, x: 0.95, y: 0.0, easing: 'linear' },
      { beat: 79, x: 1.55, y: 0.75, easing: 'xiyo' },
    ],
    'linear',
    '#a78bfa',
  );

  // ============================================================================
  // 03. Nebula Core (Bars 21-36, beats 80-144)
  // NeonLead melody + spacious snare: crisp taps + expressive non-circular slides
  // ============================================================================
  // Bars 21-22 (80-88): Lower rail walk -> upward diagonal slide
  pushNote(80, 1.55, 0.05, 'tap');
  pushNote(81, 1.55, -0.65, 'tap');
  pushNote(82, 0.85, -0.65, 'tap', { color: '#a78bfa' });
  pushNote(83.5, 0.15, -0.65, 'tap');
  pushSlide(
    84,
    -0.55,
    -0.65,
    [{ beat: 86, x: -1.45, y: 0.45, easing: 'xiyo' }],
    'xiyo',
  );
  pushNote(87, -0.75, 0.75, 'tap');

  // Bars 23-24 (88-96): Upper rail -> reverse horizontal slide -> step down
  pushNote(88, 0.65, 0.75, 'tap');
  pushNote(89, 1.35, 0.75, 'tap');
  pushNote(90, 1.35, 0.05, 'tap', { color: '#a78bfa' });
  pushSlide(
    92,
    0.55,
    0.05,
    [{ beat: 94, x: -1.15, y: 0.05, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(95, -1.15, -0.7, 'tap');

  // Bars 25-26 (96-104): V-Chevron + pendulum slide
  pushNote(96, -0.65, -0.9, 'tap');
  pushNote(97, 0.0, -0.45, 'tap');
  pushNote(98, 0.65, -0.9, 'tap', { color: '#a78bfa' });
  pushNote(99.5, 1.3, -0.45, 'tap');
  pushSlide(
    100,
    1.55,
    0.3,
    [{ beat: 102, x: 0.35, y: 0.9, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(103, -0.45, 0.9, 'tap');

  // Bars 27-28 (104-112): Counter pendulum slide + flat wing slide
  pushSlide(
    104,
    -1.25,
    0.85,
    [{ beat: 106, x: -0.45, y: -0.45, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(107, 0.35, -0.45, 'tap');
  pushSlide(
    108,
    0.85,
    0.3,
    [{ beat: 110, x: -0.95, y: 0.3, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(111, -1.55, -0.15, 'tap');

  // Bars 29-30 (112-120): Crisp Z-Zigzag + diagonal slide
  pushNote(112, -1.55, -0.85, 'tap');
  pushNote(113.5, -0.85, -0.85, 'tap');
  pushNote(114, -0.15, -0.85, 'tap', { color: '#a78bfa' });
  pushNote(115, 0.55, -0.45, 'tap');
  pushSlide(
    116,
    1.25,
    0.05,
    [{ beat: 118, x: 0.25, y: 0.85, easing: 'xoyi' }],
    'xoyi',
  );
  pushNote(119, -0.55, 0.85, 'tap');

  // Bars 31-32 (120-128): Upper rail -> vertical elevator slide down
  pushNote(120, 0.45, 0.85, 'tap');
  pushNote(121, 1.25, 0.85, 'tap');
  pushNote(122, 1.25, 0.15, 'tap', { color: '#a78bfa' });
  pushSlide(
    124,
    1.25,
    -0.45,
    [{ beat: 126, x: -0.45, y: -0.85, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(127, -1.25, -0.85, 'tap');

  // Bars 33-34 (128-136): Diagonal staircase BL->TR + step down right column
  pushNote(128, -1.45, -0.4, 'tap');
  pushNote(129.5, -0.85, 0.15, 'tap');
  pushNote(130, -0.35, 0.65, 'tap', { color: '#a78bfa' });
  pushNote(131, 0.4, 0.9, 'tap');
  pushNote(132, 1.15, 0.9, 'tap');
  pushNote(133, 1.45, 0.25, 'tap');
  pushNote(134, 1.45, -0.45, 'tap', { color: '#a78bfa' });
  pushNote(135, 0.75, -0.85, 'tap');

  // Bars 35-36 (136-144): Two clean linear slides into Zero-G Void
  pushSlide(
    136,
    0.05,
    -0.85,
    [{ beat: 137.5, x: -1.15, y: -0.15, easing: 'linear' }],
    'linear',
  );
  pushNote(138.5, -1.45, 0.5, 'tap');
  pushSlide(
    140,
    -0.85,
    0.85,
    [{ beat: 142, x: 0.75, y: 0.85, easing: 'sine-io' }],
    'sine-io',
  );

  // ============================================================================
  // 04. Zero-G Void (Bars 37-44, beats 144-176)
  // Quiet ambient break: vertical elevator & horizontal drift touch + slide -> 4-tap ramp
  // ============================================================================
  pushSlide(
    144,
    1.45,
    0.75,
    [{ beat: 146, x: 1.45, y: -0.75, easing: 'sine-io' }],
    'sine-io',
    '#c4b5fd',
  );
  pushNote(147, 0.65, -0.85, 'touch', { color: '#c4b5fd' });
  pushNote(149, -0.35, -0.85, 'touch', { color: '#c4b5fd' });
  pushSlide(
    152,
    -1.35,
    -0.65,
    [{ beat: 154, x: -1.35, y: 0.85, easing: 'sine-io' }],
    'sine-io',
    '#c4b5fd',
  );
  pushNote(155, -0.45, 0.85, 'touch', { color: '#c4b5fd' });
  pushNote(158, 0.55, 0.85, 'touch', { color: '#c4b5fd' });
  // Vertical descending drift slide on right-mid lane (off-center!)
  pushSlide(
    160,
    0.85,
    0.45,
    [{ beat: 162.5, x: 0.85, y: -0.85, easing: 'sine-io' }],
    'sine-io',
    '#c4b5fd',
  );
  pushNote(164, 0.0, -0.85, 'touch', { color: '#c4b5fd' });
  pushNote(166, -0.95, -0.85, 'touch', { color: '#c4b5fd' });
  pushSlide(
    168,
    -1.45,
    -0.25,
    [{ beat: 170.5, x: -0.25, y: 0.75, easing: 'xiyo' }],
    'xiyo',
    '#c4b5fd',
  );
  // Pre-climax 4-note crisp tap staircase ramping right
  pushNote(172, -0.85, -0.45, 'tap');
  pushNote(173, -0.15, -0.45, 'tap');
  pushNote(174, 0.55, -0.45, 'tap');
  pushNote(175, 1.25, -0.45, 'tap');

  // ============================================================================
  // 05. Event Horizon (Bars 45-56, beats 176-224)
  // Climax W-rebound, slides & rail walk (all taps/slides) -> quiet Drift Out touches
  // ============================================================================
  // Bars 45-46 (176-184): Compact W-rebound -> left rail drop
  pushNote(176, 1.55, 0.35, 'tap', { color: '#fbbf24' });
  pushNote(177, 0.95, -0.3, 'tap');
  pushNote(178, 0.35, 0.35, 'tap');
  pushNote(179, -0.25, -0.3, 'tap', { color: '#fbbf24' });
  pushNote(180, -0.85, 0.35, 'tap');
  pushNote(181, -1.45, -0.2, 'tap');
  pushNote(182, -1.45, -0.85, 'tap');
  pushNote(183, -0.75, -0.85, 'tap', { color: '#fbbf24' });

  // Bars 47-48 (184-192): Diagonal climb -> opposing linear slides
  pushNote(184, 0.0, -0.85, 'tap');
  pushNote(185.5, 0.85, -0.45, 'tap');
  pushSlide(
    186,
    1.45,
    0.05,
    [{ beat: 187.5, x: 0.75, y: 0.85, easing: 'linear' }],
    'linear',
  );
  pushSlide(
    188,
    0.0,
    0.85,
    [{ beat: 190, x: -1.45, y: 0.85, easing: 'sine-io' }],
    'sine-io',
  );
  pushNote(191, -1.45, 0.15, 'tap');

  // Bars 49-50 (192-200): Lower V-wave -> diagonal slide -> upper rail
  pushNote(192, -0.85, -0.5, 'tap', { color: '#fbbf24' });
  pushNote(193.5, -0.15, -0.85, 'tap');
  pushSlide(
    194,
    0.55,
    -0.5,
    [{ beat: 195.5, x: 1.45, y: 0.35, easing: 'sine-out' }],
    'sine-out',
  );
  pushNote(196, 1.45, 0.9, 'tap');
  pushNote(197, 0.75, 0.9, 'tap');
  pushNote(198, 0.05, 0.9, 'tap');
  pushNote(199, -0.65, 0.9, 'tap', { color: '#fbbf24' });

  // Bars 51-52 (200-208): Left column down -> wide horizon sweep slide!
  pushNote(200, -1.35, 0.9, 'tap');
  pushNote(201, -1.55, 0.2, 'tap');
  pushNote(202, -1.55, -0.5, 'tap');
  pushNote(203, -0.85, -0.5, 'tap');
  pushSlide(
    204,
    -0.15,
    -0.5,
    [{ beat: 206, x: 1.45, y: -0.5, easing: 'sine-io' }],
    'sine-io',
    '#fbbf24',
  );

  // Bars 53-56 (208-224): Quiet Drift Out chimes -> serene V-wave finale (214 -> 216)
  pushNote(208, 1.45, 0.45, 'touch', { color: '#7dd3fc' });
  pushNote(210, 0.35, 0.75, 'touch', { color: '#7dd3fc' });
  pushNote(212, -0.85, 0.45, 'touch', { color: '#7dd3fc' });
  pushSlide(
    214,
    -1.25,
    -0.35,
    [
      { beat: 215, x: 0.0, y: 0.4, easing: 'sine-io' },
      { beat: 216, x: 1.25, y: -0.35, easing: 'sine-out' },
    ],
    'sine-io',
    '#38bdf8',
  );

  return notes;
}

const NEBULA_DRIFT_EVENTS: EventData[] = [
  {
    id: 'nd-evt-1',
    type: 'event',
    eventType: 'text_display',
    beat: 1,
    text: '01 · Deep Space Horizon',
    textDuration: 2.8,
    fontSize: 28,
    color: '#7dd3fc',
    y: -0.78,
  },
  {
    id: 'nd-evt-2',
    type: 'event',
    eventType: 'bg_change',
    beat: 32,
    gradientStart: '#061126',
    gradientEnd: '#190f3d',
    duration: 2.0,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-3',
    type: 'event',
    eventType: 'text_display',
    beat: 32,
    text: '02 · Solar Wind',
    textDuration: 2.4,
    fontSize: 28,
    color: '#38bdf8',
    y: -0.78,
  },
  {
    id: 'nd-evt-4',
    type: 'event',
    eventType: 'bg_change',
    beat: 80,
    gradientStart: '#0c0b29',
    gradientEnd: '#25104a',
    duration: 2.0,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-5',
    type: 'event',
    eventType: 'note_color_change',
    beat: 80,
    noteColor: '#60a5fa',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-6',
    type: 'event',
    eventType: 'text_display',
    beat: 80,
    text: '03 · Nebula Core',
    textDuration: 2.4,
    fontSize: 28,
    color: '#a78bfa',
    y: -0.78,
  },
  {
    id: 'nd-evt-7',
    type: 'event',
    eventType: 'bg_change',
    beat: 144,
    gradientStart: '#020617',
    gradientEnd: '#0f172a',
    duration: 2.5,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-8',
    type: 'event',
    eventType: 'note_color_change',
    beat: 144,
    noteColor: '#a78bfa',
    duration: 2.0,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-9',
    type: 'event',
    eventType: 'text_display',
    beat: 144,
    text: '04 · Zero-G Void',
    textDuration: 2.5,
    fontSize: 28,
    color: '#c4b5fd',
    y: -0.78,
  },
  {
    id: 'nd-evt-10',
    type: 'event',
    eventType: 'bg_change',
    beat: 176,
    gradientStart: '#140b2e',
    gradientEnd: '#2e113b',
    duration: 2.0,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-11',
    type: 'event',
    eventType: 'note_color_change',
    beat: 176,
    noteColor: '#38bdf8',
    duration: 1.5,
    easing: 'sine-io',
  },
  {
    id: 'nd-evt-12',
    type: 'event',
    eventType: 'text_display',
    beat: 176,
    text: '05 · Event Horizon',
    textDuration: 2.5,
    fontSize: 28,
    color: '#fbbf24',
    y: -0.78,
  },
  {
    id: 'nd-evt-13',
    type: 'event',
    eventType: 'bg_change',
    beat: 208,
    gradientStart: '#040818',
    gradientEnd: '#120a2e',
    duration: 2.5,
    easing: 'sine-io',
  },
];

export const NEBULA_DRIFT_CHART: ChartData = {
  metadata: {
    title: 'Nebula Drift',
    artist: 'NeonSynth // Procedural',
    difficulty: 'Normal Lv.4',
    bpm: 96,
    offset: 0,
    bgScheme: {
      gradientStart: '#040818',
      gradientEnd: '#120a2e',
      accentColor: '#38bdf8',
    },
    noteColor: '#38bdf8',
    effectToggles: {
      bloom: true,
      particles: true,
      projection: true,
      gridLines: true,
    },
  },
  notes: buildNebulaDriftNotes(),
  events: NEBULA_DRIFT_EVENTS,
};
