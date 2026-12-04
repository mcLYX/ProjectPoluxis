/**
 * Built-in Event Showcase chart — shared by the full app and the Lite ES5 build.
 *
 * The three NeonSynth tracks live in src/data/builtin/<track>/chart.lc1 and
 * are decoded for both full app and Lite (available without Web Audio).
 * Plain data only: keep the shape identical to ChartData in src/types/game.ts.
 */

export var DEMO_CHARTS = {
  'event-showcase': {
    metadata: {
      title: 'Event Showcase',
      artist: 'SYSTEM TEST // DEMO',
      difficulty: 'Test Lv.0',
      bpm: 120,
      offset: 0.0,
      bpmlist: [
        { beat: 16, bpm: 160 },
        { beat: 32, bpm: 120 },
      ],
      bgScheme: {
        gradientStart: '#050c1e',
        gradientEnd: '#1b072c',
        accentColor: '#00f0ff',
      },
      noteColor: '#00f0ff',
      effectToggles: { bloom: true, dynamicBackground: true, particles: true, projection: true, gridLines: true },
    },
    events: [
      { id: 'evt-1', type: 'event', eventType: 'text_display', beat: 1, text: '欢迎来到 Event Showcase!', textDuration: 3, fontSize: 42, color: '#00f0ff', y: -0.5 },
      { id: 'evt-2', type: 'event', eventType: 'speed_change', beat: 4, speed: 0.6 },
      { id: 'evt-3', type: 'event', eventType: 'text_display', beat: 4, text: '速度 ×0.6 — 慢速段', textDuration: 2.5, fontSize: 32, color: '#fbbf24', x: -0.5, y: -0.2 },
      { id: 'evt-4', type: 'event', eventType: 'note_color_change', beat: 8, noteColor: '#ff2df7' },
      { id: 'evt-5', type: 'event', eventType: 'text_display', beat: 8, text: '音符色变为紫色', textDuration: 2, fontSize: 28, color: '#ff2df7', x: 0.5, y: 0.2 },
      { id: 'evt-6', type: 'event', eventType: 'speed_change', beat: 12, speed: 1.4 },
      { id: 'evt-7', type: 'event', eventType: 'text_display', beat: 12, text: '速度 ×1.4 — 快速段 + BPM 变化', textDuration: 3, fontSize: 36, color: '#34d399' },
      { id: 'evt-8', type: 'event', eventType: 'note_color_change', beat: 16, noteColor: '#ffb703' },
      { id: 'evt-9', type: 'event', eventType: 'text_display', beat: 16, text: 'BPM 120 → 160 (金色)', textDuration: 3, fontSize: 38, color: '#ffb703', y: -0.4 },
      { id: 'evt-10', type: 'event', eventType: 'bg_change', beat: 20, gradientStart: '#1a0a2e', gradientEnd: '#2d0a3e' },
      { id: 'evt-11', type: 'event', eventType: 'text_display', beat: 20, text: '背景渐变变化', textDuration: 2, fontSize: 26, color: '#a78bfa', x: -0.6, y: 0.4 },
      { id: 'evt-12', type: 'event', eventType: 'speed_change', beat: 24, speed: 2.0 },
      { id: 'evt-13', type: 'event', eventType: 'text_display', beat: 24, text: '速度 ×2.0 — 极速段!', textDuration: 2.5, fontSize: 44, color: '#ef4444', y: -0.6 },
      { id: 'evt-14', type: 'event', eventType: 'note_color_change', beat: 28, noteColor: '#10b981' },
      { id: 'evt-15', type: 'event', eventType: 'text_display', beat: 28, text: 'BPM 160 → 120 (绿色)', textDuration: 3, fontSize: 32, color: '#10b981', x: 0.5, y: 0 },
      { id: 'evt-16', type: 'event', eventType: 'speed_change', beat: 32, speed: 1.0 },
      { id: 'evt-17', type: 'event', eventType: 'text_display', beat: 36, text: '测试结束 — 感谢游玩!', textDuration: 4, fontSize: 48, color: '#00f0ff', y: -0.5 },
      { id: 'evt-18', type: 'event', eventType: 'note_color_change', beat: 36, noteColor: '#00f0ff' },
    ],
    notes: [
      // Section 1: beats 2-15 (BPM 120, normal speed → slow → purple)
      { id: 'es-1',  beat: 2,    x:  0.0, y:  0.0, type: 'tap' },
      { id: 'es-2',  beat: 4,    x: -1.2, y: -0.5, type: 'tap' },
      { id: 'es-3',  beat: 6,    x:  1.2, y: -0.5, type: 'tap' },
      { id: 'es-4',  beat: 8,    x:  0.0, y:  0.6, type: 'touch' },
      { id: 'es-5',  beat: 10,   x: -0.8, y: -0.3, type: 'tap' },
      { id: 'es-6',  beat: 11,   x:  0.8, y: -0.3, type: 'tap' },
      { id: 'es-7',  beat: 12,   x:  0.0, y:  0.8, type: 'touch' },
      { id: 'es-8',  beat: 13,   x: -1.0, y:  0.2, type: 'tap' },
      { id: 'es-9',  beat: 14,   x:  1.0, y:  0.2, type: 'tap' },
      { id: 'es-10', beat: 15,   x:  0.0, y: -0.6, type: 'touch' },
      // Section 2: beats 16-27 (BPM 160, fast, gold notes)
      { id: 'es-11', beat: 17,   x: -1.2, y: -0.6, type: 'tap' },
      { id: 'es-12', beat: 18,   x:  0.0, y:  0.0, type: 'tap' },
      { id: 'es-13', beat: 19,   x:  1.2, y: -0.6, type: 'tap' },
      { id: 'es-14', beat: 20,   x:  0.0, y:  0.7, type: 'touch' },
      { id: 'es-15', beat: 21,   x: -0.9, y:  0.3, type: 'tap' },
      { id: 'es-16', beat: 22,   x:  0.9, y:  0.3, type: 'tap' },
      { id: 'es-17', beat: 23,   x: -1.1, y: -0.3, type: 'tap' },
      { id: 'es-18', beat: 24,   x:  1.1, y: -0.3, type: 'tap' },
      { id: 'es-19', beat: 25,   x:  0.0, y:  0.5, type: 'touch' },
      { id: 'es-20', beat: 26,   x: -0.7, y: -0.5, type: 'tap' },
      { id: 'es-21', beat: 27,   x:  0.7, y: -0.5, type: 'tap' },
      // Section 3: beats 28-39 (BPM 120, green notes, back to normal)
      { id: 'es-22', beat: 29,   x: -1.3, y:  0.4, type: 'tap' },
      { id: 'es-23', beat: 30,   x:  1.3, y:  0.4, type: 'tap' },
      { id: 'es-24', beat: 31,   x:  0.0, y: -0.5, type: 'touch' },
      { id: 'es-25', beat: 32,   x: -0.9, y: -0.6, type: 'tap' },
      { id: 'es-26', beat: 33,   x:  0.9, y: -0.6, type: 'tap' },
      { id: 'es-27', beat: 34,   x:  0.0, y:  0.7, type: 'touch' },
      { id: 'es-28', beat: 35,   x: -1.1, y:  0.2, type: 'tap' },
      { id: 'es-29', beat: 36,   x:  1.1, y:  0.2, type: 'tap' },
      { id: 'es-30', beat: 37,   x:  0.0, y: -0.3, type: 'touch' },
      { id: 'es-31', beat: 38,   x: -0.8, y:  0.5, type: 'tap' },
      { id: 'es-32', beat: 39,   x:  0.8, y:  0.5, type: 'tap' },
      // Final slide
      {
        id: 'es-s1', beat: 40, x: -1.2, y: -0.5, type: 'slide',
        nodes: [
          { beat: 41, x: 0.0, y: 0.6 },
          { beat: 42, x: 1.2, y: -0.5 },
        ],
      },
    ],
  },
};
