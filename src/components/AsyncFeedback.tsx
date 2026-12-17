import React from 'react';
import { useI18n } from '../i18n';
import { copyTextToClipboard } from '../utils/environmentInfo';
import { formatRuntimeLogs } from '../utils/runtimeLog';

/** 懒加载等待卡片：小而居中，pointer-events-none 不挡住底层操作。 */
export const LoadingCard: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
      <div className="glass-panel-strong flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white/85">
        <span
          className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-cyan-300/25 border-t-cyan-300"
          aria-hidden="true"
        />
        {t('async.loading')}
      </div>
    </div>
  );
};

interface ErrorBoundaryProps {
  message: string;
  retryLabel: string;
  copyLabel: string;
  copiedLabel: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  copied?: boolean;
}

class ErrorBoundaryBase extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, copied: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Async UI error:', error, info.componentStack);
  }

  private handleRetry = (): void => {
    window.location.reload();
  };

  private handleCopy = async (): Promise<void> => {
    const ok = await copyTextToClipboard(formatRuntimeLogs());
    if (ok) this.setState({ copied: true });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0a0d12]/90 pointer-events-auto">
        <div className="glass-panel-strong flex flex-col items-center gap-3 rounded-2xl px-6 py-5 text-center">
          <span className="text-sm font-bold text-white/90">{this.props.message}</span>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="cursor-pointer rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/25"
            >
              {this.props.retryLabel}
            </button>
            <button
              type="button"
              onClick={() => void this.handleCopy()}
              className="cursor-pointer rounded-lg border border-white/15 bg-white/[0.06] px-4 py-1.5 text-xs font-bold text-white/70 transition hover:text-white/90"
            >
              {this.state.copied ? this.props.copiedLabel : this.props.copyLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/** 顶层错误兜底：渲染抛错时显示卡片而不是整屏黑。 */
export const AppErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useI18n();
  return (
    <ErrorBoundaryBase
      message={t('async.error')}
      retryLabel={t('async.retry')}
      copyLabel={t('about.log.copy')}
      copiedLabel={t('about.log.copied')}
    >
      {children}
    </ErrorBoundaryBase>
  );
};
