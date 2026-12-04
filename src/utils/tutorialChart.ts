import type { ChartData, NoteData } from '../types/game';

export interface TutorialCue {
  id: string;
  startBeat: number;
  endBeat: number;
  badge: string;
  title: string;
  desc: string;
  accent: 'cyan' | 'sky' | 'emerald' | 'amber';
}

export const TUTORIAL_CUES: TutorialCue[] = [
  {
    id: 'stage-tap-center',
    startBeat: 0,
    endBeat: 16,
    badge: '阶段 1 / 5 · TAP',
    title: 'Tap 音符（方形线框）',
    desc: '当发光方框飞到最前方判定面并重合时，点击或敲击它。',
    accent: 'cyan',
  },
  {
    id: 'stage-tap-move',
    startBeat: 16,
    endBeat: 32,
    badge: '阶段 2 / 5 · 空间瞄准',
    title: '跟随空间位置点击',
    desc: '音符会出现在不同方位，移动光标或手指对准后再点击。',
    accent: 'cyan',
  },
  {
    id: 'stage-touch',
    startBeat: 32,
    endBeat: 48,
    badge: '阶段 3 / 5 · TOUCH',
    title: 'Touch 音符（圆形线框）按住/悬停即可！',
    desc: '密集圆形无需逐个点击，按住屏幕或将光标保持在路径上即可连续接住。',
    accent: 'sky',
  },
  {
    id: 'stage-slide',
    startBeat: 48,
    endBeat: 72,
    badge: '阶段 4 / 5 · SLIDE',
    title: 'Slide 音符（菱形链）按住滑动',
    desc: '起点到达判定面时按住不放，顺着半透明管道滑向终点。',
    accent: 'emerald',
  },
  {
    id: 'stage-peak',
    startBeat: 72,
    endBeat: 124,
    badge: '阶段 5 / 5 · 综合演练',
    title: '把三种音符串联起来！',
    desc: 'Tap 点击 · Touch 悬停 · Slide 按住拖动，跟着节拍轻松完成最后一段。',
    accent: 'amber',
  },
];

export function getTutorialCueAtBeat(beat: number): TutorialCue | null {
  for (const cue of TUTORIAL_CUES) {
    if (beat >= cue.startBeat && beat < cue.endBeat) {
      return cue;
    }
  }
  return null;
}

export function createTutorialChart(): ChartData {
  const notes: NoteData[] = [
    // =========================================================
    // Stage 1 (Beats 4..14): 认识判定面与正中 Tap（2拍间隔，幅度极小）
    // =========================================================
    { id: 'tut-tap-1', type: 'tap', beat: 4, x: 0, y: 0 },
    { id: 'tut-tap-2', type: 'tap', beat: 6, x: 0, y: 0 },
    { id: 'tut-tap-3', type: 'tap', beat: 8, x: 0, y: 0 },
    { id: 'tut-tap-4', type: 'tap', beat: 10, x: -0.3, y: 0 },
    { id: 'tut-tap-5', type: 'tap', beat: 12, x: 0.3, y: 0 },
    { id: 'tut-tap-6', type: 'tap', beat: 14, x: 0, y: 0.2 },

    // =========================================================
    // Stage 2 (Beats 18..30): 空间移动 Tap（小范围、2拍间隔）
    // =========================================================
    { id: 'tut-move-1', type: 'tap', beat: 18, x: -0.6, y: 0.25 },
    { id: 'tut-move-2', type: 'tap', beat: 20, x: 0.6, y: 0.25 },
    { id: 'tut-move-3', type: 'tap', beat: 22, x: 0.6, y: -0.25 },
    { id: 'tut-move-4', type: 'tap', beat: 24, x: -0.6, y: -0.25 },
    { id: 'tut-move-5', type: 'tap', beat: 26, x: -0.8, y: 0 },
    { id: 'tut-move-6', type: 'tap', beat: 28, x: 0.8, y: 0 },
    { id: 'tut-move-7', type: 'tap', beat: 30, x: 0, y: 0.3 },

    // =========================================================
    // Stage 3 (Beats 34..45): 密集 Touch 音符（引导按住/悬停跟随，而非单点）
    // =========================================================
    // 原地密集 Touch 流（0.5 拍间隔）
    { id: 'tut-touch-1', type: 'touch', beat: 34, x: 0, y: 0 },
    { id: 'tut-touch-2', type: 'touch', beat: 34.5, x: 0, y: 0 },
    { id: 'tut-touch-3', type: 'touch', beat: 35, x: 0, y: 0 },
    { id: 'tut-touch-4', type: 'touch', beat: 35.5, x: 0, y: 0 },
    { id: 'tut-touch-5', type: 'touch', beat: 36, x: 0, y: 0 },
    { id: 'tut-touch-6', type: 'touch', beat: 36.5, x: 0, y: 0 },
    { id: 'tut-touch-7', type: 'touch', beat: 37, x: 0, y: 0 },
    // 平滑横向移动密集 Touch 流（0.5 拍间隔，小步移动）
    { id: 'tut-touch-8', type: 'touch', beat: 39, x: -0.75, y: 0 },
    { id: 'tut-touch-9', type: 'touch', beat: 39.5, x: -0.62, y: 0.05 },
    { id: 'tut-touch-10', type: 'touch', beat: 40, x: -0.5, y: 0.1 },
    { id: 'tut-touch-11', type: 'touch', beat: 40.5, x: -0.37, y: 0.15 },
    { id: 'tut-touch-12', type: 'touch', beat: 41, x: -0.25, y: 0.18 },
    { id: 'tut-touch-13', type: 'touch', beat: 41.5, x: -0.12, y: 0.2 },
    { id: 'tut-touch-14', type: 'touch', beat: 42, x: 0, y: 0.2 },
    { id: 'tut-touch-15', type: 'touch', beat: 42.5, x: 0.12, y: 0.2 },
    { id: 'tut-touch-16', type: 'touch', beat: 43, x: 0.25, y: 0.18 },
    { id: 'tut-touch-17', type: 'touch', beat: 43.5, x: 0.37, y: 0.15 },
    { id: 'tut-touch-18', type: 'touch', beat: 44, x: 0.5, y: 0.1 },
    { id: 'tut-touch-19', type: 'touch', beat: 44.5, x: 0.62, y: 0.05 },
    { id: 'tut-touch-20', type: 'touch', beat: 45, x: 0.75, y: 0 },

    // =========================================================
    // Stage 4 (Beats 50..68): Slide 音符（慢速宽管道，4~6 拍充裕滑行）
    // =========================================================
    {
      id: 'tut-slide-1',
      type: 'slide',
      beat: 50,
      x: -0.75,
      y: 0,
      easing: 'linear',
      nodes: [
        { beat: 54, x: 0.75, y: 0, easing: 'linear' },
      ],
    },
    {
      id: 'tut-slide-2',
      type: 'slide',
      beat: 58,
      x: 0.75,
      y: -0.25,
      easing: 'sine-io',
      nodes: [
        { beat: 61, x: 0, y: 0.35, easing: 'sine-io' },
        { beat: 64, x: -0.75, y: -0.25, easing: 'sine-io' },
      ],
    },
    { id: 'tut-slide-end-tap', type: 'tap', beat: 68, x: 0, y: 0 },

    // =========================================================
    // Stage 5 (Beats 74..120): 综合实战演练（全部保持 2 拍以上节奏）
    // =========================================================
    // Phrase A
    { id: 'tut-mix-1', type: 'tap', beat: 74, x: -0.6, y: 0.15 },
    { id: 'tut-mix-2', type: 'tap', beat: 76, x: 0.6, y: 0.15 },
    { id: 'tut-mix-3a', type: 'touch', beat: 78, x: 0.55, y: -0.15 },
    { id: 'tut-mix-3b', type: 'touch', beat: 78.5, x: 0.28, y: -0.15 },
    { id: 'tut-mix-3c', type: 'touch', beat: 79, x: 0, y: -0.15 },
    { id: 'tut-mix-3d', type: 'touch', beat: 79.5, x: -0.28, y: -0.15 },
    { id: 'tut-mix-4', type: 'touch', beat: 80, x: -0.55, y: -0.15 },
    {
      id: 'tut-mix-slide-1',
      type: 'slide',
      beat: 82,
      x: -0.75,
      y: 0.1,
      easing: 'sine-io',
      nodes: [
        { beat: 86, x: 0.75, y: 0.1, easing: 'sine-io' },
      ],
    },

    // Phrase B
    { id: 'tut-mix-5', type: 'tap', beat: 90, x: 0.6, y: -0.15 },
    { id: 'tut-mix-6', type: 'tap', beat: 92, x: -0.6, y: -0.15 },
    { id: 'tut-mix-7a', type: 'touch', beat: 94, x: -0.5, y: 0.25 },
    { id: 'tut-mix-7b', type: 'touch', beat: 94.5, x: -0.25, y: 0.25 },
    { id: 'tut-mix-7c', type: 'touch', beat: 95, x: 0, y: 0.25 },
    { id: 'tut-mix-7d', type: 'touch', beat: 95.5, x: 0.25, y: 0.25 },
    { id: 'tut-mix-8', type: 'touch', beat: 96, x: 0.5, y: 0.25 },
    {
      id: 'tut-mix-slide-2',
      type: 'slide',
      beat: 98,
      x: 0.75,
      y: 0.2,
      easing: 'sine-io',
      nodes: [
        { beat: 102, x: -0.75, y: 0.2, easing: 'sine-io' },
      ],
    },

    // Finale
    { id: 'tut-fin-1', type: 'tap', beat: 106, x: -0.55, y: 0 },
    { id: 'tut-fin-2', type: 'tap', beat: 108, x: 0.55, y: 0 },
    { id: 'tut-fin-3a', type: 'touch', beat: 110, x: 0, y: 0.25 },
    { id: 'tut-fin-3b', type: 'touch', beat: 110.5, x: 0, y: 0.12 },
    { id: 'tut-fin-3c', type: 'touch', beat: 111, x: 0, y: 0 },
    { id: 'tut-fin-3d', type: 'touch', beat: 111.5, x: 0, y: -0.1 },
    { id: 'tut-fin-4', type: 'touch', beat: 112, x: 0, y: -0.2 },
    {
      id: 'tut-fin-slide',
      type: 'slide',
      beat: 114,
      x: -0.8,
      y: 0,
      easing: 'sine-io',
      nodes: [
        { beat: 117, x: 0, y: 0.3, easing: 'sine-io' },
        { beat: 120, x: 0.8, y: 0, easing: 'sine-io' },
      ],
    },
  ];

  return {
    metadata: {
      title: 'Poluxis Tutorial',
      artist: 'Poluxis',
      bpm: 120,
      offset: 0,
      difficulty: 'Tutorial',
      synthScoreId: 'tutorial-trance',
      noteColor: '#00f0ff',
      bgScheme: {
        gradientStart: '#04101f',
        gradientEnd: '#101836',
        accentColor: '#00f0ff',
      },
      effectToggles: {
        bloom: true,
        dynamicBackground: true,
        particles: true,
        projection: true,
        gridLines: true,
      },
    },
    notes,
    events: [],
  };
}
