import React from 'react';
import type { LeaderboardLauncherProps } from '../leaderboard';

/**
 * 公共默认构建的排行榜入口占位：恒不渲染任何内容。
 * 平台风味构建会把 virtual:toy-leaderboard 指向私有实现。
 */
export const LeaderboardLauncher: React.FC<LeaderboardLauncherProps> = () => null;

export default LeaderboardLauncher;