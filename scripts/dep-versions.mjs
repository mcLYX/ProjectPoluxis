// 读取项目关键依赖的真实安装版本，供 Full（Vite define）与 Lite（build-lite.mjs）
// 在构建期注入关于页，避免手写版本号随依赖升级漂移。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function stripRange(spec) {
  if (!spec || typeof spec !== 'string') return '';
  return spec.replace(/^[~^>=<\s]+/, '');
}

function readInstalledVersion(pkgName) {
  try {
    const pkgPath = path.join(root, 'node_modules', ...pkgName.split('/'), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg && typeof pkg.version === 'string') return pkg.version;
  } catch {
    /* 未安装或子路径不可读时回退 package.json 声明范围 */
  }
  const declared =
    (rootPkg.dependencies && rootPkg.dependencies[pkgName]) ||
    (rootPkg.devDependencies && rootPkg.devDependencies[pkgName]) ||
    '';
  return stripRange(declared);
}

export function getDependencyVersions() {
  return {
    react: readInstalledVersion('react'),
    three: readInstalledVersion('three'),
    lucideReact: readInstalledVersion('lucide-react'),
    fflate: readInstalledVersion('fflate'),
    capacitor: readInstalledVersion('@capacitor/core'),
    tailwindcss: readInstalledVersion('tailwindcss'),
    vite: readInstalledVersion('vite'),
    vitePluginPwa: readInstalledVersion('vite-plugin-pwa'),
    typescript: readInstalledVersion('typescript'),
    esbuild: readInstalledVersion('esbuild'),
  };
}
