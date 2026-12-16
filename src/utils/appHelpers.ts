import type { ConfirmAction } from '../components/ConfirmDialog';
import type { ChartData } from '../types/game';
import type { ChartOrigin, EditorLaunchInfo, SongItem } from '../types/beatmap';
export { hexToRgb, withAlpha, adjustBrightness } from '../shared/colors';

/** 进度条 rAF 的 DOM 刷新间隔（ms）：编辑器保持 ~60Hz，游玩态降频到 ~15Hz 以减少无谓 DOM Commit。 */
export const PROGRESS_REFRESH_MS = 16;
export const GAMEPLAY_PROGRESS_REFRESH_MS = 66;
export const AUTOSAVE_INTERVAL_MS = 5 * 60 * 1000;

export const FALLBACK_BG = { accentColor: '#06b6d4', gradientStart: '#0a1124', gradientEnd: '#050816' };

export interface EditorDialogState {
  title: string;
  message: string;
  actions: ConfirmAction[];
}

export interface EditorResumeSnapshot {
  origin: ChartOrigin;
  chart: ChartData;
  baselineJson: string;
  lastDraftJson: string;
  dirty: boolean;
  audioRef: string | null;
  customAudioFile: File | null;
  hasCustomAudio: boolean;
  bg?: { image?: string; video?: string };
  story?: string;
  media: Partial<SongItem>;
  target: EditorLaunchInfo | null;
}

/** 同一谱面来源才允许复用内存快照，避免把 A 谱面的修改带到 B 谱面。 */
export function editorOriginKey(origin: ChartOrigin): string {
  return [
    origin.source,
    origin.albumId ?? '',
    origin.songId ?? '',
    origin.chartFile ?? '',
    origin.diffName ?? '',
    origin.selectedDiffIndex,
  ].join('|');
}

const IMPORT_AUDIO_EXT = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm'];

export function isAudioImportFile(file: File): boolean {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  return file.type.startsWith('audio/') || IMPORT_AUDIO_EXT.includes(ext);
}

/** 自由编辑器入口会写一个 unbound local origin；只有真正绑定到曲目/文件才算“有来源”。 */
export function hasBoundChartOrigin(origin: ChartOrigin | null): boolean {
  return !!origin && (!(
    origin.selectedDiffIndex < 0
    && !origin.songId
    && !origin.chartFile
    && !origin.saveTarget
    && origin.source === 'local'
  ));
}

export async function looksLikeZip(file: File): Promise<boolean> {
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') return true;
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && [3, 5, 7].includes(head[2]);
}

const _lastProgressPermille = new WeakMap<HTMLElement, number>();

/** 进度条改用 `transform: scaleX()` 驱动，避免写入 width 触发每帧布局重算；
 *  同时按万分位量化去重，未发生变化时跳过 DOM style 写入以减少无谓样式重算。
 *  `immediate` 用于 Seek / 重试归零：临时关闭 CSS 补间，避免进度条倒滑。 */
export function setProgressScale(
  el: HTMLElement | null,
  ratio: number,
  immediate = false,
): void {
  if (!el) return;
  const safe = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  const quantized = Math.round(safe * 10000);
  if (_lastProgressPermille.get(el) === quantized) return;
  _lastProgressPermille.set(el, quantized);
  const transform = `scaleX(${quantized / 10000})`;
  if (!immediate) {
    el.style.transform = transform;
    return;
  }
  const previousTransition = el.style.transition;
  el.style.transition = 'none';
  el.style.transform = transform;
  /* 强制样式计算落地，再恢复 CSS 补间。 */
  void el.offsetWidth;
  el.style.transition = previousTransition;
}
