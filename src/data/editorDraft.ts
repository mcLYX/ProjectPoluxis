import type { ChartOrigin, EditorLaunchInfo, SongItem } from '../types/beatmap';
import { deleteFile, getFile, putFile } from './idb';

/**
 * 编辑器自动暂存：谱面 JSON + 该谱面的来源快照（不含媒体实体）。
 * 固定 fileId，不放 library，避免被保存/导出/清单预热处理成正式曲目资源。
 *
 * v1 只有 chartJson，恢复时无法知道原谱面是谁；继续恢复会误写到当前入口谱面，
 * 因此 v2 起把 origin/target 作为必填来源信息，缺来源的旧暂存直接按坏数据处理。
 */
export interface EditorDraft {
  version: 2;
  chartJson: string;
  savedAt: number;
  title: string;
  origin: ChartOrigin;
  target: EditorLaunchInfo | null;
  audioRef: string | null;
  hasCustomAudio: boolean;
  bg?: { image?: string; video?: string };
  story?: string;
  media: Partial<SongItem>;
}

const DRAFT_FILE_ID = 'editor-autosave-v1';

export async function saveEditorDraft(draft: EditorDraft): Promise<void> {
  const blob = new Blob([JSON.stringify(draft)], { type: 'application/json' });
  await putFile(DRAFT_FILE_ID, blob, 'application/json');
}

export async function loadEditorDraft(): Promise<EditorDraft | null> {
  const blob = await getFile(DRAFT_FILE_ID);
  if (!blob) return null;
  try {
    const raw = JSON.parse(await blob.text());
    if (raw?.version !== 2 || typeof raw.chartJson !== 'string' || !raw.chartJson) throw new Error('bad draft');
    if (!raw.origin || typeof raw.origin !== 'object' || typeof raw.origin.source !== 'string') throw new Error('draft without origin');
    return {
      version: 2,
      chartJson: raw.chartJson,
      savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0,
      title: typeof raw.title === 'string' ? raw.title : '',
      origin: raw.origin as ChartOrigin,
      target: raw.target ?? null,
      audioRef: typeof raw.audioRef === 'string' ? raw.audioRef : null,
      hasCustomAudio: raw.hasCustomAudio === true,
      bg: raw.bg ?? undefined,
      story: typeof raw.story === 'string' ? raw.story : undefined,
      media: raw.media ?? {},
    };
  } catch {
    // 坏暂存（含缺少来源信息的 v1）没有安全恢复价值；留着只会反复报错。
    await clearEditorDraft();
    return null;
  }
}

export async function clearEditorDraft(): Promise<void> {
  await deleteFile(DRAFT_FILE_ID);
}
