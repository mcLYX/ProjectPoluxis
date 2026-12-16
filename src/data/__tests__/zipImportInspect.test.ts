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

  it('ZIP 内同时存在真音频与 .lms1 时优先选择真音频，仅 .lms1 时回退 .lms1，并识别 .lc1 谱面 (Route B)', async () => {
    const lc1Chart = [
      '#LC1',
      'P|#050c1e,#1b072c,#00f0ff|0|1|2',
      'C|LC1 Track|Artist|Hard Lv.7|15000|0|-|-|-|15|0|1|2',
      'N|100|0|0|t|2|-|-|-|-|0',
    ].join('\n');
    const lms1Score = '#LMS1\nM|1.0|Synth|-|-|15000|4/4|-|1|Synth|synth\nS|s|-|-|1|1|-\nP|p|1|-\nn|0|C4|4n|100|0|-\nT|t|Lead|neonLead|-\nA|1|p|-|-|-|-\n';

    const bothZip = zipFile({
      'pack/chart.lc1': lc1Chart,
      'pack/score.lms1': lms1Score,
      'pack/base.mp3': new Uint8Array([1, 2, 3]),
    });
    const bothRes = await inspectZip(bothZip);
    expect(bothRes.candidates).toHaveLength(1);
    expect(bothRes.candidates[0].chartPath).toBe('pack/chart.lc1');
    expect(bothRes.candidates[0].meta?.title).toBe('LC1 Track');
    expect(bothRes.candidates[0].audioName).toBe('base.mp3');

    const lmsOnlyZip = zipFile({
      'pack/chart.lc1': lc1Chart,
      'pack/score.lms1': lms1Score,
    });
    const lmsOnlyRes = await inspectZip(lmsOnlyZip);
    expect(lmsOnlyRes.candidates).toHaveLength(1);
    expect(lmsOnlyRes.candidates[0].audioName).toBe('score.lms1');
  });
});
