import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { inspectZip } from '../zipImport';

function zipFile(entries: Record<string, string | Uint8Array>): File {
  const data = zipSync(Object.fromEntries(
    Object.entries(entries).map(([name, value]) => [
      name,
      typeof value === 'string' ? strToU8(value) : value,
    ]),
  ));
  return new File([data as unknown as BlobPart], 'pack.zip', { type: 'application/zip' });
}

const chart = (title: string, difficulty: string) => JSON.stringify({
  metadata: { title, artist: 'a', bpm: 120, difficulty },
  notes: [{ id: 'n1', beat: 1, x: 0, y: 0, type: 'tap' }],
});

describe('inspectZip', () => {
  it('按 info.json 列出全部谱面候选并关联音频', async () => {
    const file = zipFile({
      'song/info.json': JSON.stringify({
        title: 'Song',
        audio: 'base.mp3',
        difficulties: [
          { name: 'Hard Lv.6', chartFile: '0.json', level: 6 },
          { name: 'Insane', chartFile: '1.json' },
        ],
      }),
      'song/0.json': chart('Song', 'Hard Lv.6'),
      'song/1.json': chart('Song', 'Insane'),
      'song/base.mp3': new Uint8Array([1, 2, 3]),
    });

    const result = await inspectZip(file);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates.map((c) => c.chartPath)).toEqual(['song/0.json', 'song/1.json']);
    expect(result.candidates[0].label).toContain('Hard');
    expect(result.candidates[0].audioName).toBe('base.mp3');
    expect(new TextDecoder().decode(result.candidates[0].chartData)).toContain('Song');
  });

  it('无 info.json 时回退扫描 N.json', async () => {
    const file = zipFile({
      '0.json': chart('Loose', 'Normal'),
      '1.json': chart('Loose', 'Hard'),
    });
    const result = await inspectZip(file);
    expect(result.candidates.map((c) => c.chartPath)).toEqual(['0.json', '1.json']);
    expect(result.candidates[0].audioPath).toBeUndefined();
  });
});
