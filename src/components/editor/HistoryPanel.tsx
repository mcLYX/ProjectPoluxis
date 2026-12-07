import { Undo2, Redo2, Trash2 } from 'lucide-react';
import type { ChartData } from '../../types/game';
import { useI18n } from '../../i18n';
import { chartHistoryStore, useChartHistory } from '../../stores/chartHistoryStore';

export function HistoryPanel({ chart }: { chart: ChartData }) {
  const { t } = useI18n();
  const hist = useChartHistory();
  const canUndo = hist.cursor > 0;
  const canRedo = hist.cursor < hist.steps.length - 1;
  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={!canUndo}
          onClick={() => chartHistoryStore.undo()}
          className="glass-btn flex-1 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Ctrl/Cmd + Z"
        >
          <Undo2 size={12} /> {t('editor.undo')}
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={() => chartHistoryStore.redo()}
          className="glass-btn flex-1 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Ctrl/Cmd + Shift + Z"
        >
          <Redo2 size={12} /> {t('editor.redo')}
        </button>
        <button
          type="button"
          onClick={() => chartHistoryStore.clear(chart)}
          className="glass-btn px-2 py-1.5 rounded-lg text-[11px] text-white/60 hover:text-white transition cursor-pointer"
          title={t('editor.historyClearBtn')}
        >
          <Trash2 size={12} />
        </button>
      </div>
      <div className="text-[10px] text-white/40 flex justify-between">
        <span>
          {hist.cursor + 1} / {hist.steps.length}
        </span>
        <span>{t('editor.historyJump')}</span>
      </div>
      {hist.trimmed > 0 && (
        <div className="text-[10px] text-amber-200/70">
          {t('editor.historyTrimmed', { n: hist.trimmed })}
        </div>
      )}
      {hist.steps.length === 0 ? (
        <div className="text-[11px] text-white/40 py-2">{t('editor.historyEmpty')}</div>
      ) : (
        <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
          {hist.steps.map((step, idx) => {
            const current = idx === hist.cursor;
            const future = idx > hist.cursor;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => chartHistoryStore.jumpTo(idx)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] transition cursor-pointer border ${
                  current
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100 font-bold'
                    : future
                      ? 'bg-white/[0.02] border-white/5 text-white/35'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                }`}
                title={t('editor.historyJump')}
              >
                <span className="font-mono text-[9px] opacity-60 w-5 shrink-0">{idx}</span>
                <span className="flex-1 truncate">{t(step.labelKey)}</span>
                {step.detail && (
                  <span className="font-mono text-[9px] text-amber-200/80">{step.detail}</span>
                )}
                <span className="font-mono text-[9px] opacity-45 shrink-0">
                  {new Date(step.at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
