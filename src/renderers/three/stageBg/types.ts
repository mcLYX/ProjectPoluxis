import type * as THREE from 'three';
import type { BgThemeId } from '../../../stores/themeStore';

export type BuiltinStoryTrackId =
  | 'neon-cyberspace'
  | 'nebula-drift'
  | 'cinder-to-crystal';

export type StageTheme3DId = Exclude<BgThemeId, 'particle-flow'>;

export type StageBgMode =
  | { kind: 'none' }
  | { kind: 'particle-flow' }
  | { kind: 'story'; trackId: BuiltinStoryTrackId }
  | { kind: 'theme'; themeId: StageTheme3DId };

/**
 * Obsidian silhouette + atmospheric mist palette.
 * Depth separation is driven primarily by exponential mist stepping from near-black
 * foreground obsidian silhouettes into luminous upper-horizon atmospheric haze.
 */
export interface StagePalette {
  /** Subtle primary rim & accent hue. */
  primary: THREE.Color;
  /** Secondary rim / atmospheric tint. */
  secondary: THREE.Color;
  /** Specular glint / micro-spark highlight. */
  highlight: THREE.Color;
  /** Subtle dark obsidian surface base. */
  surface: THREE.Color;
  /** Deepest foreground shadow / floor mist. */
  dark: THREE.Color;
  /** Mid-horizon atmospheric mist color. */
  fog: THREE.Color;
}

/**
 * Shared 3-stop atmospheric sky/mist gradient + exponential fog + real-time shader tuning uniforms.
 * Pure physical distance fog (zero artificial center alpha-smudge).
 */
export interface StageFogUniforms {
  /** Luminous upper-center atmospheric haze plume (like deep teal-indigo night mist). */
  uFogTop: { value: THREE.Color };
  /** Mid-horizon atmospheric mist color. */
  uFogHorizon: { value: THREE.Color };
  /** Deep shadowed lower floor / corner mist. */
  uFogBottom: { value: THREE.Color };
  /** Exponential fog density (world-space depth). */
  uFogDensity: { value: number };
  /** Global atmospheric brightness multiplier (debug tunable). */
  uFogBrightness: { value: number };
  /** Upper-center sky haze prominence (debug tunable). */
  uSkyHazeBoost: { value: number };
  /** Obsidian body albedo scale (debug tunable; low = crisp black silhouette). */
  uObsidianAlbedo: { value: number };
  /** Architectural facet separation scale (debug tunable). */
  uFacetContrast: { value: number };
  /** Hairline grazing rim strength (debug tunable). */
  uEdgeRim: { value: number };
  /** Rim tightness exponent (debug tunable). */
  uRimPower: { value: number };
  /** Global multiplier on restrained accent strips / particles (debug tunable). */
  uAccentOpacityMul: { value: number };
  /** Explicit story-fog tint / near-far falloff used by the Cinder world. */
  uStageFogColor: { value: THREE.Color };
  uStageFogNear: { value: number };
  uStageFogFar: { value: number };
  uStageFogStrength: { value: number };
}

/**
 * Shared self-contained directional + hemisphere lighting rig evaluated in the vertex shader.
 * Never adds scene lights so gameplay ultraWalls remain 100% unaffected.
 */
export interface StageLightUniforms {
  uLightADir: { value: THREE.Vector3 };
  uLightAColor: { value: THREE.Color };
  uLightBDir: { value: THREE.Vector3 };
  uLightBColor: { value: THREE.Color };
  uHemiSky: { value: THREE.Color };
  uHemiGround: { value: THREE.Color };
  uRimStrength: { value: number };
  uNoteLightPos: { value: THREE.Vector4[] };
  uNoteLightCol: { value: THREE.Vector4[] };
  uNoteLightShape: { value: THREE.Vector4[] };
  uNoteLightEnd: { value: THREE.Vector4[] };
  uNoteLightCount: { value: number };
}

export interface StageFrameContext {
  /** Chart audio time in seconds (deterministic, pauses/seeks cleanly). */
  curTime: number;
  /** Exact chart beat (multi-BPM aware, 0-based). */
  beat: number;
  /** Continuous 1-based musical measure (`beat / 4 + 1`, matches #LC1 timelines). */
  measure: number;
  /** Fractional beat phase in [0, 1). */
  beatPhase: number;
  /** Frame delta in seconds (clamped). */
  dt: number;
  /** Instantaneous chart scroll speed multiplier (SV). */
  chartSpeed: number;
  /** Effective instantaneous flow speed = playerNoteSpeed * chartSpeed. */
  flowSpeed: number;
  /** Exact integrated flow distance = playerNoteSpeed * ∫ chartSpeed(t) dt. */
  flowDist: number;
  /** Whether gameplay is actively playing. */
  playing: boolean;
  /** Adaptive obsidian + mist palette derived from current chart accentColor (for reusable themes). */
  adaptivePalette: StagePalette;
  /** Live smoothed #LC1 bg event colors (if chart has active bg gradient). */
  hasChartBg: boolean;
  chartBgStart: THREE.Color;
  chartBgEnd: THREE.Color;
  /** Shared atmospheric mist & shader tuning uniforms mutated by active world. */
  fog: StageFogUniforms;
  /** Shared self-contained Low-Poly light uniforms mutated by active world. */
  lights: StageLightUniforms;
  /** Integrated scroll distance (same as flowDist) for story-world travel. */
  scrollTime: number;
  /** Per-frame camera breathing / shake offsets written by worlds. */
  breath: {
    roll: number;
    pitch: number;
    yaw: number;
    offsetX: number;
    offsetY: number;
    offsetZ: number;
    scale: number;
  };
}

export interface StageWorldInstance {
  update: (ctx: StageFrameContext) => void;
  dispose: () => void;
}

export interface StageBgController {
  mode: StageBgMode;
  update: (args: {
    curTime: number;
    beat: number;
    dt: number;
    chartSpeed: number;
    flowSpeed: number;
    flowDist: number;
    playing: boolean;
    chartBgColors?: { gradientStart: string; gradientEnd: string } | null;
  }) => void;
  setDynamicNoteLights?: (
    positions: readonly THREE.Vector4[],
    colors: readonly THREE.Vector4[],
    count: number,
    shapes?: readonly THREE.Vector4[],
    ends?: readonly THREE.Vector4[],
  ) => void;
  setChartScheme?: (scheme: {
    gradientStart?: string;
    gradientEnd?: string;
    accentColor?: string;
  }) => void;
  dispose: () => void;
}

const BUILTIN_STORY_IDS = new Set<string>([
  'neon-cyberspace',
  'nebula-drift',
  'cinder-to-crystal',
]);

export function resolveBuiltinStoryTrackId(
  synthScoreId?: string,
  songId?: string,
): BuiltinStoryTrackId | null {
  if (synthScoreId && BUILTIN_STORY_IDS.has(synthScoreId)) {
    return synthScoreId as BuiltinStoryTrackId;
  }
  if (songId && BUILTIN_STORY_IDS.has(songId)) {
    return songId as BuiltinStoryTrackId;
  }
  return null;
}

/**
 * Resolves which 3D background mode is active:
 * 1. Dynamic Background toggle off (or chart effectToggles.dynamicBg === false) -> 'none'
 * 2. Authored story / image / video exists -> 'none' (附加内容优先，3D 背景完全不创建)
 * 3. One of the 3 built-in tracks AND !disableExtraContent -> full Story BGA
 * 4. Otherwise -> user's selected theme ('particle-flow' or one of the 9 looping 3D themes)
 *
 * `disableExtraContent` is the explicit opt-out: it bypasses authored media,
 * built-in story BGAs, and falls back to the selected looping theme.
 */
export function resolveStageBgMode(opts: {
  allowDynamicBackground: boolean;
  chartDynamicBackgroundToggle?: boolean;
  disableExtraContent: boolean;
  selectedTheme: BgThemeId;
  synthScoreId?: string;
  songId?: string;
  /** 存在自定义音频文件（本地/在线/编辑器上传）时，跳过内置 3D 剧情 BGA 以避免残余 synthScoreId 误绑。 */
  hasCustomAudio?: boolean;
  /** 歌曲自带 story.js / bg.jpg / bga.mp4（禁用附加内容时不生效）。 */
  hasAuthoredBg?: boolean;
}): StageBgMode {
  if (!opts.allowDynamicBackground || opts.chartDynamicBackgroundToggle === false) {
    return { kind: 'none' };
  }
  if (opts.hasAuthoredBg && !opts.disableExtraContent) {
    return { kind: 'none' };
  }
  const storyId = opts.hasCustomAudio ? null : resolveBuiltinStoryTrackId(opts.synthScoreId, opts.songId);
  if (storyId && !opts.disableExtraContent) {
    return { kind: 'story', trackId: storyId };
  }
  if (opts.selectedTheme === 'particle-flow') {
    return { kind: 'particle-flow' };
  }
  return { kind: 'theme', themeId: opts.selectedTheme };
}
