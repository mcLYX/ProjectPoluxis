import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Monitor,
  Scale,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import { usePlatform } from '../platform/PlatformContext';
import { useQuality } from '../stores/qualityStore';
import { APP_VERSION, DEP_VERSIONS } from '../utils/version';
import {
  collectEnvironmentInfo,
  copyTextToClipboard,
  formatEnvironmentReport,
  type EnvironmentInfo,
} from '../utils/environmentInfo';
import { clearRuntimeLogs, formatRuntimeLogs } from '../utils/runtimeLog';

const NO_EXTERNAL_LINKS = import.meta.env.VITE_NO_EXTERNAL_LINKS === 'true';

/** 禁用站外链接的构建不带任何外跳地址。 */
const GITHUB_URL = NO_EXTERNAL_LINKS ? '' : 'https://github.com/mcLYX/ProjectPoluxis';

interface LicenseItem {
  name: string;
  version?: string;
  license: string;
  roleKey: TranslationKey;
  url: string;
  /** 本地许可证文件：不跳转，在行内展开全文（APK 的 WebView 打开同域 txt 后没有返回键）。 */
  docUrl?: string;
}

/** 本地许可证文本只读一次，避免重复展开时反复 fetch。 */
const licenseDocCache = new Map<string, Promise<string>>();
const loadLicenseDoc = (url: string): Promise<string> => {
  let pending = licenseDocCache.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .catch((err) => {
        licenseDocCache.delete(url);
        throw err;
      });
    licenseDocCache.set(url, pending);
  }
  return pending;
};

const RUNTIME_COMPONENTS: LicenseItem[] = [
  {
    name: 'React & React DOM',
    version: DEP_VERSIONS.react,
    license: 'MIT',
    roleKey: 'about.lic.role.react',
    url: NO_EXTERNAL_LINKS ? '' : 'https://react.dev/',
  },
  {
    name: 'Three.js',
    version: DEP_VERSIONS.three,
    license: 'MIT',
    roleKey: 'about.lic.role.three',
    url: NO_EXTERNAL_LINKS ? '' : 'https://threejs.org/',
  },
  {
    name: 'Lucide Icons',
    version: DEP_VERSIONS.lucideReact,
    license: 'ISC',
    roleKey: 'about.lic.role.lucide',
    url: NO_EXTERNAL_LINKS ? '' : 'https://lucide.dev/',
  },
  {
    name: 'fflate',
    version: DEP_VERSIONS.fflate,
    license: 'MIT',
    roleKey: 'about.lic.role.fflate',
    url: NO_EXTERNAL_LINKS ? '' : 'https://github.com/101arrowz/fflate',
  },
  {
    name: 'Capacitor',
    version: DEP_VERSIONS.capacitor,
    license: 'MIT',
    roleKey: 'about.lic.role.capacitor',
    url: NO_EXTERNAL_LINKS ? '' : 'https://capacitorjs.com/',
  },
  {
    name: 'Orbitron / Rajdhani / Inter',
    license: 'SIL OFL 1.1',
    roleKey: 'about.lic.role.fonts',
    url: '',
    docUrl: './fonts/OFL.txt',
  },
];

const BUILD_TOOLS: LicenseItem[] = [
  {
    name: 'Tailwind CSS',
    version: DEP_VERSIONS.tailwindcss,
    license: 'MIT',
    roleKey: 'about.lic.role.tailwind',
    url: NO_EXTERNAL_LINKS ? '' : 'https://tailwindcss.com/',
  },
  {
    name: 'Vite',
    version: DEP_VERSIONS.vite,
    license: 'MIT',
    roleKey: 'about.lic.role.vite',
    url: NO_EXTERNAL_LINKS ? '' : 'https://vite.dev/',
  },
  {
    name: 'vite-plugin-pwa & Workbox',
    version: DEP_VERSIONS.vitePluginPwa,
    license: 'MIT',
    roleKey: 'about.lic.role.pwa',
    url: NO_EXTERNAL_LINKS ? '' : 'https://vite-pwa-org.netlify.app/',
  },
  {
    name: 'TypeScript',
    version: DEP_VERSIONS.typescript,
    license: 'Apache-2.0',
    roleKey: 'about.lic.role.typescript',
    url: NO_EXTERNAL_LINKS ? '' : 'https://www.typescriptlang.org/',
  },
  {
    name: 'esbuild',
    version: DEP_VERSIONS.esbuild,
    license: 'MIT',
    roleKey: 'about.lic.role.esbuild',
    url: NO_EXTERNAL_LINKS ? '' : 'https://esbuild.github.io/',
  },
];

/** 内联 GitHub 图标（lucide-react 未内置）。 */
const GithubIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z" />
  </svg>
);

const LicenseRow: React.FC<{
  item: LicenseItem;
  roleText: string;
  closeLabel: string;
  missingLabel: string;
}> = ({ item, roleText, closeLabel, missingLabel }) => {
  const [docOpen, setDocOpen] = useState(false);
  const [docText, setDocText] = useState<string | null>(null);
  const [docFailed, setDocFailed] = useState(false);

  useEffect(() => {
    if (!docOpen || !item.docUrl || docText !== null || docFailed) return;
    let alive = true;
    loadLicenseDoc(item.docUrl).then(
      (text) => { if (alive) setDocText(text); },
      () => { if (alive) setDocFailed(true); },
    );
    return () => { alive = false; };
  }, [docOpen, item.docUrl, docText, docFailed]);

  const className =
    'group flex items-center justify-between gap-3 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 transition hover:border-cyan-400/35 hover:bg-white/[0.06]';
  const content = (
    <>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-bold text-white/90 group-hover:text-cyan-200 transition">
            {item.name}
          </span>
          {item.version && (
            <span className="shrink-0 font-mono text-[10px] text-white/40">v{item.version}</span>
          )}
          {item.url && (
            <ExternalLink
              size={11}
              className="shrink-0 text-white/30 opacity-0 transition group-hover:opacity-100"
              aria-hidden="true"
            />
          )}
        </div>
        <div className="truncate text-[11px] text-white/50">{roleText}</div>
      </div>
      <span className="flex shrink-0 items-center gap-1.5 rounded-md border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-200/90">
        {item.license}
        {item.docUrl && (
          <ChevronDown
            size={11}
            className={`transition ${docOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        )}
      </span>
    </>
  );

  if (item.docUrl) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setDocOpen((v) => !v)}
          aria-expanded={docOpen}
          className={`${className} w-full text-left cursor-pointer`}
        >
          {content}
        </button>
        {docOpen && (
          <div className="mt-1.5 rounded-lg border border-white/8 bg-black/30 p-2.5">
            <div className="mb-1.5 flex justify-end">
              <button
                type="button"
                onClick={() => setDocOpen(false)}
                aria-label={closeLabel}
                title={closeLabel}
                className="rounded p-0.5 text-white/45 transition hover:text-white/85 cursor-pointer"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-white/60">
              {docFailed ? missingLabel : docText ?? '…'}
            </pre>
          </div>
        )}
      </div>
    );
  }
  if (!item.url) return <div className={className}>{content}</div>;
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className={className}>
      {content}
    </a>
  );
};

const EnvField: React.FC<{ label: string; value: string; fullWidth?: boolean }> = ({
  label,
  value,
  fullWidth = false,
}) => (
  <div
    className={`rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 ${
      fullWidth ? 'sm:col-span-2' : ''
    }`}
  >
    <div className="text-[10px] uppercase tracking-wider text-white/45">{label}</div>
    <div className="mt-0.5 break-words font-mono text-xs text-cyan-100/90">{value}</div>
  </div>
);

/** 关于页内容，用于「设置 - 关于」。 */
export const DocContent: React.FC<{ onReplayOnboarding?: () => void }> = ({ onReplayOnboarding }) => {
  const { t, lang } = useI18n();
  const { platformName } = usePlatform();
  const quality = useQuality();

  const [envInfo, setEnvInfo] = useState<EnvironmentInfo>(() =>
    collectEnvironmentInfo({ quality, platformName, lang }),
  );
  const [copied, setCopied] = useState(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [licOpen, setLicOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logText, setLogText] = useState(() => formatRuntimeLogs());
  const [logCopied, setLogCopied] = useState(false);
  const [showUa, setShowUa] = useState(false);

  const refreshEnv = useCallback(() => {
    setEnvInfo(collectEnvironmentInfo({ quality, platformName, lang }));
  }, [quality, platformName, lang]);

  useEffect(() => {
    refreshEnv();
    window.addEventListener('resize', refreshEnv);
    return () => window.removeEventListener('resize', refreshEnv);
  }, [refreshEnv]);

  const handleCopyEnv = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    const latest = collectEnvironmentInfo({ quality, platformName, lang });
    setEnvInfo(latest);
    const ok = await copyTextToClipboard(formatEnvironmentReport(latest));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleCopyReport = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    const latest = collectEnvironmentInfo({ quality, platformName, lang });
    const ok = await copyTextToClipboard(
      `${formatEnvironmentReport(latest)}\n\n--- logs ---\n${formatRuntimeLogs()}`,
    );
    if (ok) {
      setLogCopied(true);
      window.setTimeout(() => setLogCopied(false), 1800);
    }
  };

  const handleClearLogs = (e: React.MouseEvent): void => {
    e.stopPropagation();
    clearRuntimeLogs();
    setLogText(formatRuntimeLogs());
  };

  const audioStateLabel = (() => {
    switch (envInfo.audioState) {
      case 'running':
        return t('about.env.audioRunning');
      case 'suspended':
        return t('about.env.audioSuspended');
      case 'closed':
        return t('about.env.audioClosed');
      case 'uninitialized':
        return t('about.env.audioUninitialized');
      default:
        return t('about.env.audioUnsupported');
    }
  })();

  const audioSummary = (() => {
    const parts: string[] = [audioStateLabel];
    if (envInfo.audioSampleRate) parts.push(`${envInfo.audioSampleRate} Hz`);
    if (envInfo.audioBaseLatencyMs !== null) {
      parts.push(`~${envInfo.audioBaseLatencyMs}ms`);
    }
    if (envInfo.audioOutputLatencyMs !== null && envInfo.audioOutputLatencyMs > 0) {
      parts.push(`out ${envInfo.audioOutputLatencyMs}ms`);
    }
    return parts.join(' · ');
  })();

  const inputSummary = (() => {
    if (envInfo.maxTouchPoints > 0) {
      return envInfo.coarsePointer
        ? t('about.env.inputTouch', { count: envInfo.maxTouchPoints })
        : t('about.env.inputHybrid', { count: envInfo.maxTouchPoints });
    }
    return t('about.env.inputPointer');
  })();

  const hardwareSummary = (() => {
    const parts: string[] = [];
    if (envInfo.cpuCores !== null) parts.push(`${envInfo.cpuCores}T`);
    if (envInfo.deviceMemoryGb !== null) parts.push(`~${envInfo.deviceMemoryGb} GB`);
    const storage: string[] = [];
    if (envInfo.hasLocalStorage) storage.push('LS');
    if (envInfo.hasIndexedDB) storage.push('IDB');
    if (envInfo.hasServiceWorker) storage.push('SW');
    if (storage.length > 0) parts.push(storage.join('/'));
    return parts.length > 0 ? parts.join(' · ') : '—';
  })();

  const rendererSummary = [
    envInfo.rendererBackend,
    `${t(`settings.quality.${envInfo.qualityMode}`)}${envInfo.qualityLockedLite ? ` (${t('about.env.locked')})` : ''}`,
    `${Math.round(envInfo.renderScale * 100)}%`,
    envInfo.maxFps === 0 ? '∞ fps' : `${envInfo.maxFps} fps`,
  ].join(' · ');

  const graphicsSummary = envInfo.gpuRenderer
    ? `${envInfo.webglApi} · ${envInfo.gpuRenderer}`
    : envInfo.webglApi;

  const actionBtnClass =
    'glass-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white/85 transition hover:text-white active:scale-95 cursor-pointer';

  return (
    <div className="space-y-3 text-sm">
      {/* 1. 顶部品牌简介与快捷入口 */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black font-orbitron tracking-wider gradient-text bg-gradient-to-r from-cyan-300 via-sky-200 to-amber-300">
              Poluxis
            </span>
            <span className="text-[10px] font-bold font-orbitron uppercase tracking-[0.3em] text-white/40">
              Project
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-white/75">
              v{APP_VERSION}
            </span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-white/70">{t('about.summary')}</p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onReplayOnboarding && (
            <button type="button" onClick={onReplayOnboarding} className={actionBtnClass}>
              <Sparkles size={14} aria-hidden="true" />
              {t('doc.replayOnboarding')}
            </button>
          )}
          {!NO_EXTERNAL_LINKS && (
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={actionBtnClass}
            >
              <GithubIcon size={14} />
              GitHub
            </a>
          )}
        </div>

      {/* 2. 运行环境（整块默认折叠） */}
      <section className="rounded-xl border border-white/10 bg-white/[0.04] overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <button
            type="button"
            onClick={() => setEnvOpen((v) => !v)}
            aria-expanded={envOpen}
            className="flex flex-1 min-w-0 items-center gap-2 text-left text-sm font-bold text-cyan-300 transition hover:text-cyan-200 cursor-pointer"
          >
            {envOpen ? (
              <ChevronDown size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            ) : (
              <ChevronRight size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            )}
            <Monitor size={15} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{t('about.env.title')}</span>
          </button>
          <button
            type="button"
            onClick={(e) => void handleCopyEnv(e)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-bold text-white/75 transition hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-200 cursor-pointer"
          >
            {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} />}
            <span>{copied ? t('about.env.copied') : t('about.env.copy')}</span>
          </button>
        </div>

        {envOpen && (
          <div className="border-t border-white/8 px-4 pb-4 pt-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <EnvField
                label={t('about.env.app')}
                value={`v${envInfo.appVersion} · ${envInfo.runtimeMode}`}
              />
              <EnvField
                label={t('about.env.system')}
                value={`${envInfo.os} · ${envInfo.browser}`}
              />
              <EnvField
                label={t('about.env.display')}
                value={`${envInfo.viewport} · ${envInfo.screen} (${envInfo.dpr}x)`}
              />
              <EnvField label={t('about.env.input')} value={inputSummary} />
              <EnvField label={t('about.env.renderer')} value={rendererSummary} fullWidth />
              <EnvField label={t('about.env.graphics')} value={graphicsSummary} fullWidth />
              <EnvField label={t('about.env.audio')} value={audioSummary} />
              <EnvField label={t('about.env.hardware')} value={hardwareSummary} />
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowUa((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-white/45 transition hover:text-white/75 cursor-pointer"
              >
                {showUa ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>User-Agent</span>
              </button>
              {showUa && (
                <p className="mt-1.5 break-all rounded-lg border border-white/8 bg-black/25 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-white/55 select-all">
                  {envInfo.userAgent || '—'}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. 开源与许可（整块默认折叠，内部以副标题区分运行时组件与构建工具） */}
      <section className="rounded-xl border border-white/10 bg-white/[0.04] overflow-hidden">
        <button
          type="button"
          onClick={() => setLicOpen((v) => !v)}
          aria-expanded={licOpen}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-white/[0.02] cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-cyan-300">
            {licOpen ? (
              <ChevronDown size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            ) : (
              <ChevronRight size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            )}
            <Scale size={15} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{t('about.lic.title')}</span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-white/40">
            {RUNTIME_COMPONENTS.length + BUILD_TOOLS.length}
          </span>
        </button>

        {licOpen && (
          <div className="border-t border-white/8 px-4 pb-4 pt-3 space-y-4">
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold tracking-wide text-white/50">
                {t('about.lic.runtime')}
              </h4>
              {RUNTIME_COMPONENTS.map((item) => (
                <LicenseRow
                  key={item.name}
                  item={item}
                  roleText={t(item.roleKey)}
                  closeLabel={t('action.close')}
                  missingLabel={t('about.lic.docMissing')}
                />
              ))}
            </div>

            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold tracking-wide text-white/50">
                {t('about.lic.buildTools')}
              </h4>
              {BUILD_TOOLS.map((item) => (
                <LicenseRow
                  key={item.name}
                  item={item}
                  roleText={t(item.roleKey)}
                  closeLabel={t('action.close')}
                  missingLabel={t('about.lic.docMissing')}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. 最近日志（可复制反馈） */}
      <section className="rounded-xl border border-white/10 bg-white/[0.04] overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setLogOpen((v) => !v);
            setLogText(formatRuntimeLogs());
          }}
          aria-expanded={logOpen}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-white/[0.02] cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-cyan-300">
            {logOpen ? (
              <ChevronDown size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            ) : (
              <ChevronRight size={15} className="shrink-0 text-white/50" aria-hidden="true" />
            )}
            <Copy size={15} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{t('about.log.title')}</span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-white/40">
            {logText ? logText.split('\n').length : 0}
          </span>
        </button>

        {logOpen && (
          <div className="border-t border-white/8 px-4 pb-4 pt-3 space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={(e) => void handleCopyReport(e)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-bold text-cyan-200 transition hover:bg-cyan-500/20 cursor-pointer"
              >
                {logCopied ? <Check size={12} /> : <Copy size={12} />}
                {logCopied ? t('about.log.copied') : t('about.log.copy')}
              </button>
              <button
                type="button"
                onClick={handleClearLogs}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-bold text-white/65 transition hover:text-white/90 cursor-pointer"
              >
                <X size={12} />
                {t('about.log.clear')}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/8 bg-black/30 p-2.5 font-mono text-[10px] leading-relaxed text-white/60 select-all">
              {logText || t('about.log.empty')}
            </pre>
          </div>
        )}
      </section>

      {/* 5. 页面底部：项目本身版权与许可证 */}
      <footer className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] text-white/45">
        <span>Project:Poluxis © 2026 mcLYX</span>
        {!NO_EXTERNAL_LINKS && (
          <a
            href={`${GITHUB_URL}/blob/main/LICENSE`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-cyan-300/80 hover:text-cyan-200 transition"
          >
            <span>MIT License</span>
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        )}
      </footer>
    </div>
  );
};
