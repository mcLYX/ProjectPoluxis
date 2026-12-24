/**
 * 排行榜启动按钮（奖杯图标 + 榜单弹窗）的公共接口。
 *
 * 实际实现由构建风味决定：平台风味构建把 `virtual:toy-leaderboard` 指向私有实现，
 * 公共默认构建指向 `adapters/__toy_leaderboard_stub.tsx`（恒不渲染）。
 * 这样公开代码里只出现通用接口，不包含任何平台私有逻辑。
 */
export interface LeaderboardLauncherProps {
  /** 曲目命名空间键（见 scoreStore.getScoreKey）；非内置曲目由实现自行忽略。 */
  songKey: string;
  /** 曲名（弹窗标题展示用）。 */
  songTitle?: string;
  /** 曲目强调色（按钮 / 弹窗配色）。 */
  accent?: string;
  /** 展示位置：展开卡片 / 结算卡片（两处按钮底色不同）。 */
  variant?: 'expanded' | 'result';
}