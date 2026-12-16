import { describe, expect, it } from 'vitest';
import {
  RIGHT_BUTTON,
  isRightClickDeselectTool,
  shouldDeselectOnRightClick,
} from '../editorPointer';

describe('isRightClickDeselectTool', () => {
  it('单选与三个放置工具都参与', () => {
    for (const t of ['select', 'place-tap', 'place-touch', 'place-slide']) {
      expect(isRightClickDeselectTool(t)).toBe(true);
    }
  });

  it('quick-create 不参与（拖动手势，误清选中会打断输入）', () => {
    expect(isRightClickDeselectTool('quick-create')).toBe(false);
  });

  it('空值安全', () => {
    expect(isRightClickDeselectTool(undefined)).toBe(false);
    expect(isRightClickDeselectTool(null)).toBe(false);
    expect(isRightClickDeselectTool('')).toBe(false);
  });
});

describe('shouldDeselectOnRightClick', () => {
  it('编辑器 + 右键 + 参与工具 → 取消选中', () => {
    expect(shouldDeselectOnRightClick(RIGHT_BUTTON, true, 'select')).toBe(true);
    expect(shouldDeselectOnRightClick(RIGHT_BUTTON, true, 'place-tap')).toBe(true);
  });

  it('左键 / 中键不触发（触摸事件的 button 恒为 0）', () => {
    expect(shouldDeselectOnRightClick(0, true, 'select')).toBe(false);
    expect(shouldDeselectOnRightClick(1, true, 'select')).toBe(false);
  });

  it('非编辑器模式不触发（游玩时右键应保留系统菜单）', () => {
    expect(shouldDeselectOnRightClick(RIGHT_BUTTON, false, 'select')).toBe(false);
  });

  it('quick-create 下右键不触发', () => {
    expect(shouldDeselectOnRightClick(RIGHT_BUTTON, true, 'quick-create')).toBe(false);
  });
});
