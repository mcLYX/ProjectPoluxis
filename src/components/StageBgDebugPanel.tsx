import React, { useState, useSyncExternalStore } from 'react';
import { SlidersHorizontal, RotateCcw, Copy, Check, X } from 'lucide-react';
import {
  stageBgDebugStore,
  type StageBgDebugParams,
} from '../renderers/three/stageBg/debugStore';

interface SliderDef {
  key: keyof StageBgDebugParams;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderDef[] = [
  { key: 'fogDensityMul', label: '雾浓度倍率', min: 0.2, max: 2.5, step: 0.05 },
  { key: 'fogBrightness', label: '雾气整体亮度', min: 0.3, max: 2.2, step: 0.05 },
  { key: 'skyHazeBoost', label: '上方天幕雾光', min: 0.0, max: 2.0, step: 0.05 },
  { key: 'obsidianAlbedo', label: '本体暗度', min: 0.0, max: 1.0, step: 0.02 },
  { key: 'facetContrast', label: '切面反差', min: 0.0, max: 1.2, step: 0.02 },
  { key: 'edgeRim', label: '边缘轮廓光', min: 0.0, max: 1.5, step: 0.02 },
  { key: 'rimPower', label: '轮廓锐度', min: 1.5, max: 6.5, step: 0.1 },
  { key: 'accentOpacity', label: '点缀光条透明', min: 0.0, max: 2.0, step: 0.05 },
];

export const StageBgDebugPanel: React.FC<{ visible: boolean; inEditor?: boolean }> = ({
  visible,
  inEditor = false,
}) => {
  const snap = useSyncExternalStore(
    stageBgDebugStore.subscribe,
    stageBgDebugStore.getSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!visible || !snap.active) return null;

  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleCopy = () => {
    const json = JSON.stringify(snap.params, null, 2);
    navigator.clipboard?.writeText(json).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        onPointerDown={stop}
        className={`pointer-events-auto fixed left-14 ${inEditor ? 'bottom-20' : 'bottom-4'} z-30 flex items-center gap-1.5 rounded border border-cyan-400/30 bg-[#090f18]/85 px-2.5 py-1.5 text-xs font-medium text-cyan-200/85 hover:border-cyan-300/60 hover:text-white transition-colors`}
        title="实时调试 3D 雾效与黑曜石着色器参数"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>BG 调参</span>
      </button>
    );
  }

  return (
    <div
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onClick={stop}
      className="pointer-events-auto fixed left-4 bottom-16 z-30 w-64 rounded-lg border border-cyan-400/25 bg-[#080d16]/92 p-3 text-xs text-slate-200 shadow-xl"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-cyan-200">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>3D 背景雾效 / 着色器调试</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
          title="收起"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-2">
        {SLIDERS.map((s) => {
          const val = snap.params[s.key];
          return (
            <label key={s.key} className="block">
              <div className="mb-0.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-300">{s.label}</span>
                <span className="font-mono text-cyan-300">{val.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={val}
                onChange={(e) =>
                  stageBgDebugStore.setParam(s.key, parseFloat(e.target.value))
                }
                className="h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </label>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
        <button
          type="button"
          onClick={() => stageBgDebugStore.reset()}
          className="flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="w-3 h-3" />
          <span>重置</span>
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] text-cyan-200 hover:bg-cyan-500/25"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? '已复制 JSON' : '复制参数'}</span>
        </button>
      </div>
    </div>
  );
};
