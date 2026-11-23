import { deleteFile, getFile, putFile } from './idb';

/**
 * 编辑器自动暂存：只存谱面 JSON（不含媒体），落在独立的固定 fileId。
 * 不放 library 里，避免被保存/导出/清单预热处理成正式曲目资源。
 */
export interface EditorDraft {
  version: 1;
  chartJson: string;
  savedAt: number;
  title: string;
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
    if (raw?.version !== 1 || typeof raw.chartJson !== 'string' || !raw.chartJson) throw new Error('bad draft');
    return {
      version: 1,
      chartJson: raw.chartJson,
      savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0,
      title: typeof raw.title === 'string' ? raw.title : '',
    };
  } catch {
    // 坏暂存没有恢复价值；留在库里只会在每次进编辑器时反复报错。
    await clearEditorDraft();
    return null;
  }
}

export async function clearEditorDraft(): Promise<void> {
  await deleteFile(DRAFT_FILE_ID);
}
