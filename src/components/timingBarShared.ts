import type { JudgementType } from '../types/game';
import { clamp } from '../utils/math';

/** 一次判定的时间误差回传（App 经 ref 命令式 push）。 */
export interface TimingMarker {
  id: string;
  /** ms，负 = 偏早，正 = 偏晚。 */
  dt: number;
  type: JudgementType;
}

/** 命令式接口：避免判定回传触发 App 全树重渲染（见 TimingBar 注释）。 */
export interface TimingBarHandle {
  push(marker: TimingMarker): void;
}

/** 条带左右范围：±240ms。超出即夹到端点（Miss 固定在最右端）。 */
export const RANGE_MS = 240;

/**
 * 条带高度（px）—— 对齐 arena 的 GlowEdge（clamp(56px, 7vh, 104px) 在桌面端约 56px）。
 *
 * 之所以"高"却不压 HUD：亮度集中在顶部 ~15%，往下按 exp(-k·y) 快速衰减成雾，
 * 所以纵向空间基本是免费的。两版同高，差别只在质感（褶皱 vs 静态渐变）。
 * 又因为它是绝对定位浮层，不参与布局，高度也不会把 HUD 顶下去。
 */
export const BAR_HEIGHT_PX = 32;

/** 两端内缩：marker 不落在水平羽化的边缘上（与 GlowEdge 的 X_INSET 一致）。 */
export const X_INSET = 0.03;

/**
 * 判定语义色带断点（0~1）—— **与原实色条完全一致**：红 >160 / 蓝 80~160 /
 * 黄 40~80 / 橙 S-Perfect <40，居中，右侧镜像。色相与区间宽度就是判定等级语义，
 * 任何"极光化"改动都不得修改这两者，只允许改亮度 / 透明度 / 纹理。
 */
export const BAND_STOPS: Array<[number, string]> = [
  [0.0, '#ef4444'], [0.08, '#ef4444'],
  [0.167, '#38bdf8'], [0.26, '#38bdf8'],
  [0.333, '#ffd700'], [0.37, '#ffd700'],
  [0.44, '#ff8c00'], [0.56, '#ff8c00'],
  [0.63, '#ffd700'], [0.667, '#ffd700'],
  [0.74, '#38bdf8'], [0.833, '#38bdf8'],
  [0.92, '#ef4444'], [1.0, '#ef4444'],
];

/** marker 的归一化横向位置（0~1，已含两端内缩）。Miss 固定在最右端。 */
export function markerT(m: TimingMarker): number {
  const t =
    m.type === 'Miss'
      ? 1
      : (clamp(m.dt, -RANGE_MS, RANGE_MS) + RANGE_MS) / (RANGE_MS * 2);
  return X_INSET + t * (1 - 2 * X_INSET);
}

/** 六位十六进制 → 0~1 RGB（WebGL uniform 用）。 */
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const v = parseInt(full, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/**
 * 白 → 判定色的线性插值（amount = 判定色占比）。
 * 用来给单条径向渐变生成连续色标：不依赖 CSS color-mix()，旧 Safari 也能拿到
 * 完全相同的结果，且不会出现"白核 / 色晕"两层叠加时的色阶断层。
 */
export function mixWhite(hex: string, amount: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, amount));
  const ch = (c: number) => Math.round(255 * (c * a + (1 - a)));
  return alpha >= 1
    ? `rgb(${ch(r)}, ${ch(g)}, ${ch(b)})`
    : `rgba(${ch(r)}, ${ch(g)}, ${ch(b)}, ${Math.max(0, Math.min(1, alpha))})`;
}
