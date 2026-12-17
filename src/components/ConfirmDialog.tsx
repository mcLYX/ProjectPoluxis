import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

export interface ConfirmAction {
  value: string;
  label: string;
  tone?: 'primary' | 'danger' | 'ghost';
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  actions: ConfirmAction[];
  onChoose: (value: string) => void;
}

const toneClass: Record<NonNullable<ConfirmAction['tone']>, string> = {
  primary: 'glass-btn-primary glass-btn-primary-soft border-cyan-400/50 text-cyan-100',
  danger: 'border-red-400/40 text-red-300 hover:text-red-200',
  ghost: 'border-white/15 text-white/70 hover:text-white',
};

export function ConfirmDialog({ title, message, actions, onChoose }: ConfirmDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const cancel = actions.find((a) => a.value === 'cancel');
      if (!cancel) return;
      e.preventDefault();
      onChoose(cancel.value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, onChoose]);

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center"
      style={{
        paddingTop: 'max(1rem, var(--safe-top))',
        paddingBottom: 'max(1rem, var(--safe-bottom))',
        paddingLeft: 'max(1rem, var(--safe-left))',
        paddingRight: 'max(1rem, var(--safe-right))',
      }}
    >
      <div aria-hidden className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        className="glass-panel-modal relative w-full max-w-md rounded-2xl border border-white/15 p-5 text-white font-rajdhani"
      >
        <div className="flex items-center gap-2 text-amber-300 mb-2">
          <AlertTriangle size={18} />
          <h2 className="text-sm font-bold tracking-wide">{title}</h2>
        </div>
        <p className="text-xs text-white/70 leading-relaxed whitespace-pre-wrap">{message}</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          {actions.map((a) => (
            <button
              key={a.value}
              onClick={() => onChoose(a.value)}
              className={`py-2 px-3 rounded glass-btn border text-xs transition cursor-pointer ${toneClass[a.tone ?? 'ghost']}`}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
