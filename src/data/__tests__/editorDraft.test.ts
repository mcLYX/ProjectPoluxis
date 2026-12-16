import { beforeEach, describe, expect, it, vi } from 'vitest';

const { putFile, getFile, deleteFile } = vi.hoisted(() => ({
  putFile: vi.fn(),
  getFile: vi.fn(),
  deleteFile: vi.fn(),
}));
vi.mock('../idb', () => ({ putFile, getFile, deleteFile }));

import { clearEditorDraft, loadEditorDraft, saveEditorDraft } from '../editorDraft';

const origin = {
  source: 'local' as const,
  albumId: 'A',
  songId: 'song-a',
  chartFile: 'idb://chart-a',
  diffName: 'Hard',
  selectedDiffIndex: 1,
  saveTarget: { albumId: 'A', songId: 'song-a', diffName: 'Hard' },
};

const draftBase = {
  version: 2 as const,
  chartJson: '{"metadata":{}}',
  savedAt: 42,
  title: 'T',
  origin,
  target: null,
  audioRef: 'idb://audio-a',
  hasCustomAudio: false,
  bg: undefined,
  story: undefined,
  media: {},
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('editorDraft', () => {
  it('保存固定 key 的 JSON blob，含来源信息', async () => {
    await saveEditorDraft(draftBase);
    expect(putFile).toHaveBeenCalledTimes(1);
    const [id, blob, mime] = putFile.mock.calls[0];
    expect(id).toBe('editor-autosave-v1');
    expect(mime).toBe('application/json');
    expect(JSON.parse(await (blob as Blob).text())).toMatchObject({
      version: 2,
      savedAt: 42,
      title: 'T',
      origin: { songId: 'song-a', chartFile: 'idb://chart-a' },
    });
  });

  it('读取有效暂存并保留来源', async () => {
    getFile.mockResolvedValue(new Blob([JSON.stringify(draftBase)]));
    await expect(loadEditorDraft()).resolves.toMatchObject({
      version: 2,
      chartJson: '{"metadata":{}}',
      savedAt: 42,
      title: 'T',
      origin: { songId: 'song-a' },
      audioRef: 'idb://audio-a',
    });
  });

  it('坏暂存直接清除，避免每次进编辑器反复报错', async () => {
    getFile.mockResolvedValue(new Blob(['not json']));
    await expect(loadEditorDraft()).resolves.toBeNull();
    expect(deleteFile).toHaveBeenCalledWith('editor-autosave-v1');
  });

  it('缺少来源的旧暂存直接丢弃，避免误写到当前入口谱面', async () => {
    getFile.mockResolvedValue(new Blob([JSON.stringify({
      version: 1, chartJson: '{"metadata":{}}', savedAt: 123, title: 'Draft',
    })]));
    await expect(loadEditorDraft()).resolves.toBeNull();
    expect(deleteFile).toHaveBeenCalledWith('editor-autosave-v1');
  });

  it('清除暂存走固定 key', async () => {
    await clearEditorDraft();
    expect(deleteFile).toHaveBeenCalledWith('editor-autosave-v1');
  });
});
