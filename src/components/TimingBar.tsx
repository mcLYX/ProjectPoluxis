import { forwardRef } from 'react';
import { TimingBarWebGL } from './TimingBarWebGL';
import type { TimingBarHandle, TimingMarker } from './timingBarShared';

export type { TimingBarHandle, TimingMarker };

export interface TimingBarProps {
  /** 保留：语义色带本身是固定的判定色，主题色不参与。 */
  accentColor?: string;
}

/**
 * 顶部判定条（3D / WebGL 画质）。
 *
 * 只有这一条实现：Lite 画质根本不用 DOM 判定条（判定光点画在
 * `GameCanvas2D` 的画布上），而能跑 3D 画质的设备本身就具备 WebGL
 * （游戏主画面就是 WebGL），所以不再保留 CSS 回退版。
 *
 * 上层只认命令式接口 `push()`，不接收 markers 数组 —— 判定回传若走 props，
 * 每次命中都会重渲染 App 全树（这是完整版比 Lite 更耗电的主要原因之一）。
 */
export const TimingBar = forwardRef<TimingBarHandle, TimingBarProps>(function TimingBar(
  { accentColor },
  ref
) {
  return <TimingBarWebGL ref={ref} accentColor={accentColor} />;
});
