import React, { useEffect, useRef, useState } from 'react';
import type { EasingType } from '../../types/game';
import { EASING_TYPES } from '../../utils/easing';
import { SNAP_FREE_VALUE } from '../../utils/editorCoords';
import { buildLayerTree, layerOffsetAt } from '../../utils/layers';
import { useI18n } from '../../i18n';
import { usePlayhead } from '../../stores/playheadStore';
import { GlassDropdown } from '../GlassDropdown';

export function NumField({
  value,
  onCommit,
  step,
  min,
  max,
  placeholder,
  className,
}: {
  value: number | undefined | null;
  onCommit: (v: number | null) => void;
  step?: number | string;
  min?: number;
  max?: number;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const ref = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) {
      setText(value == null ? '' : String(value));
    }
  }, [value]);

  const isNumericDraft = (s: string): boolean => s === '' || /^-?\d*\.?\d*$/.test(s);
  const parseDraft = (s: string): number | null => {
    if (!isNumericDraft(s) || s === '' || s === '-' || s === '.' || s === '-.') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
  const inputMode: 'decimal' | 'numeric' =
    step === 'any' ||
    (typeof step === 'number' && step < 1) ||
    (typeof step === 'string' && step.indexOf('.') >= 0)
      ? 'decimal'
      : 'numeric';

  return (
    <input
      ref={ref}
      type="text"
      inputMode={inputMode}
      autoComplete="off"
      spellCheck={false}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        const raw = e.target.value.replace(',', '.');
        if (!isNumericDraft(raw)) return;
        setText(raw);
        const n = parseDraft(raw);
        if (raw === '') onCommit(null);
        else if (n !== null) onCommit(n);
      }}
      onBlur={() => {
        let v = parseDraft(text);
        if (v !== null) {
          if (min != null) v = Math.max(min, v);
          if (max != null) v = Math.min(max, v);
        }
        onCommit(v);
        setText(v === null ? '' : String(v));
        window.setTimeout(() => {
          if (ref.current && document.activeElement !== ref.current) {
            const latest = valueRef.current;
            setText(latest == null ? '' : String(latest));
          }
        }, 0);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}

/**
 * 节流颜色选择器：原生 <input type="color"> 在系统调色盘拖动时会按帧率连续触发 onChange，
 * 若直接写 chart 会引发每帧重算密度图与整棵编辑器树。此处本地即时回显，对外按 throttleMs
 * 节流提交，并在失焦/卸载时 flush 最终值，双击清空时同步取消待发定时器。
 */
export function ColorField({
  value,
  onChange,
  onDoubleClick,
  onBlur,
  throttleMs = 90,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string;
  onChange: (hex: string) => void;
  throttleMs?: number;
}) {
  const [local, setLocal] = useState(value);
  const lastEmitRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (pendingRef.current === null) setLocal(value);
  }, [value]);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = pendingRef.current;
    if (next !== null) {
      pendingRef.current = null;
      lastEmitRef.current = performance.now();
      onChangeRef.current(next);
    }
  };

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  return (
    <input
      {...rest}
      type="color"
      value={local}
      onChange={(e) => {
        const next = e.target.value;
        setLocal(next);
        pendingRef.current = next;
        const now = performance.now();
        const elapsed = now - lastEmitRef.current;
        if (elapsed >= throttleMs) {
          flush();
        } else if (timerRef.current === null) {
          timerRef.current = window.setTimeout(flush, throttleMs - elapsed);
        }
      }}
      onBlur={(e) => {
        flush();
        onBlur?.(e);
      }}
      onDoubleClick={(e) => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        pendingRef.current = null;
        onDoubleClick?.(e);
      }}
    />
  );
}

export const SNAP_CHOICES: Array<{ label: string; val: number }> = [
  { label: '1/1', val: 1 },
  { label: '1/2', val: 0.5 },
  { label: '1/3', val: 0.333333333333 },
  { label: '1/4', val: 0.25 },
  { label: '1/6', val: 0.166666666667 },
  { label: '1/8', val: 0.125 },
  { label: '1/12', val: 0.083333333333 },
  { label: '1/16', val: 0.0625 },
  { label: 'Free', val: SNAP_FREE_VALUE },
];

export const EasingSelect: React.FC<{
  value: EasingType | 'default';
  onChange: (v: EasingType | 'default') => void;
}> = ({ value, onChange }) => {
  const { t } = useI18n();
  const options: Array<{ value: EasingType | 'default'; label: string }> = [
    { value: 'default', label: t('editor.default') },
    ...EASING_TYPES.map((et) => ({ value: et, label: et })),
  ];
  return (
    <GlassDropdown<EasingType | 'default'>
      value={value}
      options={options}
      onChange={onChange}
      className="col-span-4"
      accent="cyan"
    />
  );
};

export function AngleEasingRow({
  angle,
  easing,
  onAngle,
  onEasing,
  labelAngle,
  labelEasing,
}: {
  angle: number | null;
  easing: EasingType | 'default';
  onAngle: (v: number | null) => void;
  onEasing: (v: EasingType | 'default') => void;
  labelAngle: string;
  labelEasing: string;
}) {
  return (
    <div className="col-span-12 grid grid-cols-12 gap-1.5 items-center px-2 pb-1.5 text-[10px] font-mono">
      <span className="col-span-2 text-white/60">{labelAngle}</span>
      <NumField
        value={angle ?? 0}
        onCommit={onAngle}
        step={5}
        placeholder="—"
        className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-amber-300 w-full placeholder:text-white/25"
      />
      <span className="col-span-2 text-white/60">{labelEasing}</span>
      <EasingSelect value={easing} onChange={onEasing} />
      <span className="col-span-1" />
    </div>
  );
}

export const LiveBeat: React.FC<{ decimals?: number }> = ({ decimals = 2 }) => {
  const { beat } = usePlayhead();
  return <>{beat.toFixed(decimals)}</>;
};

export const LiveBeatInput: React.FC<{
  decimals?: number;
  onCommitBeat: (beat: number) => void;
  title?: string;
}> = ({ decimals = 2, onCommitBeat, title }) => {
  const { beat } = usePlayhead();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const startEdit = () => {
    setDraft(beat.toFixed(decimals));
    setEditing(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  };

  const commit = () => {
    const raw = draft.replace(',', '.').trim();
    const parsed = Number(raw);
    setEditing(false);
    if (raw !== '' && Number.isFinite(parsed)) {
      const clamped = Math.max(0, parsed);
      if (Math.abs(clamped - beat) > 1e-4) {
        onCommitBeat(clamped);
      }
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={draft}
        onChange={(e) => {
          const raw = e.target.value.replace(',', '.');
          if (raw === '' || /^\d*\.?\d*$/.test(raw)) setDraft(raw);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className="w-full bg-white/[0.08] border border-cyan-400/60 rounded-lg px-2 py-0.5 text-2xl font-black font-orbitron text-cyan-200 outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={startEdit}
      title={title}
      className="w-full text-left text-3xl font-black font-orbitron gradient-text bg-gradient-to-r from-cyan-300 to-amber-300 cursor-text rounded hover:bg-white/[0.04] transition-colors"
    >
      {beat.toFixed(decimals)}
    </button>
  );
};

export const LiveTime: React.FC<{ decimals?: number }> = ({ decimals = 3 }) => {
  const { timeSec } = usePlayhead();
  return <>{timeSec.toFixed(decimals)}s</>;
};

export const LiveBeatGate: React.FC<{ children: (beat: number) => React.ReactNode }> = ({
  children,
}) => {
  const { beat } = usePlayhead();
  return <>{children(beat)}</>;
};

export const LayerWatermark: React.FC<{
  name: string;
  tree: ReturnType<typeof buildLayerTree>;
  layerIdx: number;
  speedPoints: Array<{ timeSec: number; speed: number }>;
}> = ({ name, tree, layerIdx, speedPoints }) => {
  const { timeSec } = usePlayhead();
  const off = layerOffsetAt(tree, layerIdx, timeSec);
  let speed = 1;
  for (const p of speedPoints) {
    if (p.timeSec <= timeSec) speed = p.speed;
    else break;
  }
  return (
    <div className="text-right">
      <div
        className="whitespace-nowrap overflow-hidden text-ellipsis max-w-[70vw] font-black leading-[1.25] tracking-tight text-white/[0.08]"
        style={{ fontSize: 'clamp(2.2rem, 6vw, 4.5rem)' }}
      >
        {name}
      </div>
      <div className="mt-0.5 font-mono font-bold leading-tight text-white/[0.13] text-[clamp(0.8rem,1.7vw,1.3rem)]">
        ({off.x.toFixed(1)}, {off.y.toFixed(1)}) {off.angle.toFixed(1)}° {speed.toFixed(1)}x
      </div>
    </div>
  );
};
