import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/* Lite 没有 DOM 测试依赖；用源码结构断言锁住两条设计约定：
 *   1. ZIP 只读 liteUnzip 一处，不再注入 fflate；
 *   2. 皮肤是单份 currentSkin 的按槽位覆盖，没有优先级层栈。 */

const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8');

const liteSkinSrc = read('src/lite/components/07b-lite-skin.js');
const liteAudioSrc = read('src/lite/components/07-audio.js');
const buildSrc = read('scripts/build-lite.mjs');
const i18nSrc = read('src/lite/components/01-i18n.js');
const templateSrc = read('src/lite/index.template.html');

describe('Lite 皮肤导入结构', () => {
  it('复用 liteUnzip，不再注入 fflate', () => {
    expect(liteSkinSrc).toContain('liteUnzip(');
    expect(liteSkinSrc).not.toContain('fflate');
    expect(buildSrc).not.toMatch(/node_modules['"],?\s*['"]fflate/);
    expect(buildSrc).not.toContain('fflateSrc');
  });

  it('只有一份当前皮肤，导入时按槽位合并', () => {
    expect(liteSkinSrc).toContain('var currentSkin = { maps: {}, sounds: {} }');
    expect(liteSkinSrc).toContain('var nextMaps = {}');
    expect(liteSkinSrc).toContain('var nextSounds = {}');
    expect(liteSkinSrc).toMatch(/currentSkin\.maps\[mk\]\s*=\s*nextMaps\[mk\]/);
    expect(liteSkinSrc).toMatch(/currentSkin\.sounds\[sk\]\s*=\s*nextSounds\[sk\]/);
    // 旧语义：层栈 + 每次导入 unshift 到最高优先级。
    expect(liteSkinSrc).not.toMatch(/layers\.unshift\(/);
    expect(liteSkinSrc).not.toContain('soundBlobs');
    expect(liteSkinSrc).not.toContain('layerCount');
  });

  it('音效只取当前槽位，失败/缺失时保留当前生效 buffer', () => {
    expect(liteAudioSrc).toContain('LiteSkin.soundBlob(');
    expect(liteAudioSrc).not.toContain('LiteSkin.soundBlobs(');
    expect(liteAudioSrc).toContain('keep previous skin sound');
  });

  it('文案说明按槽位覆盖，而不是后导入优先', () => {
    expect(i18nSrc).not.toContain('后导入的优先');
    expect(i18nSrc).not.toContain('newer imports win');
    expect(i18nSrc).toContain('按槽位覆盖当前皮肤');
    expect(templateSrc).toContain('data-i18n="skinLabel"');
    expect(templateSrc).toContain('data-i18n="skinImport"');
  });
});
