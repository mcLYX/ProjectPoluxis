/**
 * 应用版本号与关键依赖版本（唯一来源 = package.json 与 node_modules）。
 *
 * 构建时由 Vite `define` 注入：
 *  - 默认构建：原版本号（见对应构建配置）
 *  - 平台构建：追加对应风味后缀（见对应构建配置）
 * 其余代码一律消费本常量，不再散落硬编码（如 DocModal）。
 */
export interface DepVersions {
  react: string;
  three: string;
  lucideReact: string;
  fflate: string;
  capacitor: string;
  tailwindcss: string;
  vite: string;
  vitePluginPwa: string;
  typescript: string;
  esbuild: string;
}

declare const __APP_VERSION__: string;
declare const __DEP_VERSIONS__: DepVersions;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

const EMPTY_DEPS: DepVersions = {
  react: '',
  three: '',
  lucideReact: '',
  fflate: '',
  capacitor: '',
  tailwindcss: '',
  vite: '',
  vitePluginPwa: '',
  typescript: '',
  esbuild: '',
};

export const DEP_VERSIONS: DepVersions =
  typeof __DEP_VERSIONS__ !== 'undefined' ? __DEP_VERSIONS__ : EMPTY_DEPS;
