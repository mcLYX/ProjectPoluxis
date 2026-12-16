import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/* 没有 DOM 测试依赖（本项目不装 @testing-library/react），所以这里只做
 * **源码结构断言**：锁定「皮肤 tab = 多选列表 + 常驻默认皮肤面板」的几处
 * 结构性约定，避免以后被悄悄改回「只选一个皮肤 / 默认面板被条件隐藏」。 */

const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8');

const settingsSrc = read('src/components/SettingsModal.tsx');
const managerSrc = read('src/components/SkinManager.tsx');
const rowSrc = read('src/components/skin/SkinRow.tsx');

/** 取 `renderSkinContent` 之后到下一个 tab 渲染函数之前的片段（皮肤 tab 的渲染体）。 */
function skinTabBody(): string {
  const start = settingsSrc.indexOf('const renderSkinContent');
  const end = settingsSrc.indexOf('const renderAccountContent', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return settingsSrc.slice(start, end);
}

describe('设置 → 皮肤 tab 的结构', () => {
  it('默认皮肤面板常驻显示，不再被「未启用任何皮肤」的条件包住', () => {
    const body = skinTabBody();
    expect(body).toContain('<DefaultSkinSection');
    // 旧实现：只在没有启用皮肤时才显示默认面板（多选后它必须一直是可见的最底层配置）。
    expect(body).not.toMatch(/!\s*enabledSkinIds\.length\s*&&\s*<DefaultSkinSection/);
    expect(body).not.toMatch(/enabledSkinIds\.length\s*===?\s*0\s*&&\s*<DefaultSkinSection/);
    expect(body).not.toMatch(/selectedSkinId/);
  });

  it('皮肤包列表在默认面板之上，并带「最低优先级」说明', () => {
    const body = skinTabBody();
    expect(body.indexOf('<SkinManager')).toBeGreaterThan(-1);
    expect(body.indexOf('<SkinManager')).toBeLessThan(body.indexOf('<DefaultSkinSection'));
    expect(body).toContain('skin.defaultLayerHint');
  });
});

describe('SkinManager 多选 / 排序结构', () => {
  it('已启用列表按 id 顺序渲染（顺序即优先级）', () => {
    expect(managerSrc).toMatch(/enabledIds\.map\(/);
    expect(managerSrc).toMatch(/index=\{index\}/);
  });

  it('提供拖拽把手 + 上移 / 下移两条排序路径', () => {
    expect(rowSrc).toContain('data-action="handle"');
    expect(rowSrc).toContain('onPointerDown');
    expect(rowSrc).toContain('data-action="up"');
    expect(rowSrc).toContain('data-action="down"');
    // 首行不能上移、末行不能下移（边界靠 disabled 表达，不靠隐藏按钮）。
    expect(rowSrc).toContain('disabled={index === 0}');
    expect(rowSrc).toContain('disabled={index === total - 1}');
  });

  it('排序 / 启用 / 停用结果通过读屏播报，且播报区不在列表内', () => {
    expect(managerSrc).toContain('role="status"');
    expect(managerSrc).toContain('aria-live="polite"');
    const listEnd = managerSrc.indexOf('</ul>', managerSrc.indexOf('ref={listRef}'));
    expect(listEnd).toBeGreaterThan(-1);
    expect(managerSrc.indexOf('role="status"')).toBeGreaterThan(listEnd);
  });

  it('旧的「单选当前皮肤」入口已经完全移除', () => {
    expect(managerSrc).not.toMatch(/selectedSkinId/);
    expect(managerSrc).not.toMatch(/onSelectSkin/);
    expect(managerSrc).not.toMatch(/setSelectedSkin/);
  });
});
