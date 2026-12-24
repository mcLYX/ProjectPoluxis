/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 构建风味：'toy' 走平台适配器与对应构建配置；缺省为 'web'。 */
  readonly VITE_PLATFORM?: string;
  /** 构建风味：禁用一切站外链接 / 远程脚本（平台合规用），值为 'true' 时生效。 */
  readonly VITE_NO_EXTERNAL_LINKS?: string;
  /** 构建风味：移除 UGC 入口（编辑器 / 歌曲增删改 / 存储与网络设置 / 皮肤包导入），值为 'true' 时生效。 */
  readonly VITE_NO_UGC?: string;
  /** 构建风味：禁用一切 IndexedDB 读写（读返回空、写 no-op），值为 'true' 时生效。 */
  readonly VITE_NO_IDB?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// virtual:toy-platform 在默认构建指向公共占位桩（adapters/__toy_stub.ts），
// 在平台构建指向私有适配器；二者均实现 GamePlatform 接口。
declare module 'virtual:toy-platform' {
  const platform: import('./platform/adapter').GamePlatform;
  export default platform;
}

// virtual:toy-leaderboard 在默认构建指向公共占位桩（恒不渲染），
// 在平台构建指向私有排行榜实现（奖杯按钮 + 榜单弹窗）。
declare module 'virtual:toy-leaderboard' {
  import type { FC } from 'react';
  import type { LeaderboardLauncherProps } from './platform/leaderboard';
  export const LeaderboardLauncher: FC<LeaderboardLauncherProps>;
  export default LeaderboardLauncher;
}

// 构建期脚本（如 scripts/exclude-public-content.mjs）以纯 JS 编写、无类型声明，
// 仅供 vite.config.ts 等构建配置 import，运行时由 esbuild/node 直接执行。
declare module '*.mjs' {
  export const excludePublicContent: () => import('vite').Plugin;
  export const formatRawTextPlugin: () => import('vite').Plugin;
  export const getDependencyVersions: () => Record<string, string>;
}
