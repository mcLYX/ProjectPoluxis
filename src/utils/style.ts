import type { CSSProperties } from 'react';
import { hexToRgb } from '../shared/colors';

/**
 * 将含 CSS 自定义属性（如 `--hud-accent`）的普通对象安全地转为 React.CSSProperties，
 * 集中处理一次性类型断言，避免在 JSX 里每处写 `as any`（P2-7）。
 */
export function cssVars(vars: Record<string, string | undefined>): CSSProperties {
  return vars as CSSProperties;
}

/**
 * HUD accent 的 CSS 变量对：hex 原值 + 逗号分隔 RGB。
 * RGB 变量让 CSS 能用 `rgba(var(--hud-accent-rgb), alpha)` 产出透明色，
 * 不依赖 Safari 16.2+ 的 `color-mix()`，并保留每首曲目的强调色。
 */
export function hudAccentVars(accent: string): Record<string, string> {
  const { r, g, b } = hexToRgb(accent);
  return {
    '--hud-accent': accent,
    '--hud-accent-rgb': `${r}, ${g}, ${b}`,
  };
}
