import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Sparkles, AlertCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ChartData } from '../../types/game';
import { getMaxBeat, secondsToBeatMultiBpm } from '../../utils/beatTime';
import { playheadStore } from '../../playheadStore';
import type {
  BrainwaveNoteMix,
  BrainwaveOptions,
  BrainwavePattern,
  BrainwaveRegularity,
  BrainwaveResolvedSummary,
  BrainwaveStemMode,
} from '../../audio/brainwaveGenerator';
import { NumField } from './EditorControls';

export interface BrainwaveSectionBodyProps {
  chart: ChartData;
  hasAudio: boolean;
  audioDurationSec: number;
  generating?: boolean;
  onGenerate?: (
    req: Omit<BrainwaveOptions, 'layerId'> & { replaceInRange: boolean },
  ) => Promise<BrainwaveResolvedSummary | null>;
}

const PATTERN_OPTIONS: Array<{ value: Exclude<BrainwavePattern, 'auto'>; labelKey: string }> = [
  { value: 'alternate', labelKey: 'editor.brainwave.patternAlternate' },
  { value: 'jack', labelKey: 'editor.brainwave.patternJack' },
  { value: 'chord', labelKey: 'editor.brainwave.patternChord' },
  { value: 'stairs', labelKey: 'editor.brainwave.patternStairs' },
];

export const BrainwaveSectionBody: React.FC<BrainwaveSectionBodyProps> = ({
  chart,
  hasAudio,
  audioDurationSec,
  generating = false,
  onGenerate,
}) => {
  const { t } = useI18n();

  const lastNoteBeat = useMemo(() => {
    if (chart.notes.length === 0) return 0;
    return Math.round(getMaxBeat(chart) * 100) / 100;
  }, [chart]);

  const musicEndBeat = useMemo(() => {
    if (audioDurationSec <= 0) return Math.max(16, lastNoteBeat + 16);
    const b = secondsToBeatMultiBpm(
      audioDurationSec,
      chart.metadata.bpm,
      chart.metadata.offset || 0,
      chart.metadata.bpmlist,
    );
    return Math.max(0.5, Math.round(b * 100) / 100);
  }, [audioDurationSec, chart.metadata.bpm, chart.metadata.offset, chart.metadata.bpmlist, lastNoteBeat]);

  const [startBeat, setStartBeat] = useState<number>(lastNoteBeat);
  const [endBeat, setEndBeat] = useState<number>(musicEndBeat);
  const [rangeTouched, setRangeTouched] = useState(false);

  // 未手动改动范围时，随音频/末音符自动同步默认区间
  useEffect(() => {
    if (!rangeTouched) {
      setStartBeat(lastNoteBeat >= musicEndBeat ? 0 : lastNoteBeat);
      setEndBeat(musicEndBeat);
    }
  }, [lastNoteBeat, musicEndBeat, rangeTouched]);

  const [autoDiff, setAutoDiff] = useState(true);
  const [manualDiff, setManualDiff] = useState(8);
  const [stemMode, setStemMode] = useState<BrainwaveStemMode>('auto');
  const [regularity, setRegularity] = useState<BrainwaveRegularity>('auto');
  const [noteMix, setNoteMix] = useState<BrainwaveNoteMix>('auto');
  const [patterns, setPatterns] = useState<BrainwavePattern[]>(['auto']);
  const [replaceInRange, setReplaceInRange] = useState(false);
  const [enableColor, setEnableColor] = useState(true);
  const [enableAngle, setEnableAngle] = useState(true);
  const [seed, setSeed] = useState<number>(() => (Date.now() & 0x7fffffff) || 1337);
  const [lastSummary, setLastSummary] = useState<BrainwaveResolvedSummary | null>(null);

  const togglePattern = (p: BrainwavePattern) => {
    if (p === 'auto') {
      setPatterns(['auto']);
      return;
    }
    setPatterns((prev) => {
      const filtered = prev.filter((x) => x !== 'auto');
      const exists = filtered.includes(p);
      const next = exists ? filtered.filter((x) => x !== p) : [...filtered, p];
      return next.length === 0 ? ['auto'] : next;
    });
  };

  const runGenerate = async (overrideSeed?: number) => {
    if (!hasAudio || !onGenerate || generating) return;
    const s = Math.max(0, Math.min(startBeat, endBeat - 0.25));
    const e = Math.max(s + 0.5, endBeat);
    const activeSeed = overrideSeed ?? seed;
    const res = await onGenerate({
      startBeat: s,
      endBeat: e,
      difficulty: autoDiff ? 'auto' : manualDiff,
      stemMode,
      regularity,
      noteMix,
      patterns,
      replaceInRange,
      enableColor,
      enableAngle,
      seed: activeSeed,
    });
    if (res) setLastSummary(res);
  };

  const chipCls = (active: boolean) =>
    `px-2 py-1 rounded text-[10px] font-bold border transition cursor-pointer ${
      active
        ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
        : 'glass-sub border-white/10 text-white/65 hover:text-white hover:bg-white/[0.07]'
    }`;

  return (
    <div className="p-3 space-y-3 border-t border-white/10">
      {!hasAudio && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200 text-[11px] flex items-start gap-2">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{t('editor.brainwave.noAudio')}</span>
        </div>
      )}

      {/* 生成范围 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-white/70">
          <span>{t('editor.brainwave.range')}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setRangeTouched(false);
                setStartBeat(lastNoteBeat >= musicEndBeat ? 0 : lastNoteBeat);
                setEndBeat(musicEndBeat);
              }}
              className="px-1.5 py-0.5 rounded glass-sub border border-white/10 text-[10px] text-cyan-300/90 hover:text-cyan-200 cursor-pointer"
            >
              {t('editor.brainwave.rangeDefault')}
            </button>
            <button
              type="button"
              onClick={() => {
                setRangeTouched(true);
                setStartBeat(Math.max(0, Math.round(playheadStore.getSnapshot().beat * 100) / 100));
              }}
              className="px-1.5 py-0.5 rounded glass-sub border border-white/10 text-[10px] text-white/75 hover:text-white cursor-pointer"
            >
              {t('editor.brainwave.rangeFromCursor')}
            </button>
            <button
              type="button"
              onClick={() => {
                setRangeTouched(true);
                setStartBeat(0);
                setEndBeat(musicEndBeat);
              }}
              className="px-1.5 py-0.5 rounded glass-sub border border-white/10 text-[10px] text-white/75 hover:text-white cursor-pointer"
            >
              {t('editor.brainwave.rangeFull')}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-1.5 glass-sub border border-white/10 rounded px-2 py-1">
            <span className="text-[10px] text-white/50">{t('editor.brainwave.startBeat')}</span>
            <NumField
              value={startBeat}
              min={0}
              max={Math.max(1, endBeat - 0.5)}
              step={0.5}
              className="w-full bg-transparent text-xs font-mono text-cyan-200 text-right focus:outline-none"
              onCommit={(v) => {
                if (v == null) return;
                setRangeTouched(true);
                setStartBeat(Math.max(0, v));
              }}
            />
          </label>
          <label className="flex items-center gap-1.5 glass-sub border border-white/10 rounded px-2 py-1">
            <span className="text-[10px] text-white/50">{t('editor.brainwave.endBeat')}</span>
            <NumField
              value={endBeat}
              min={Math.max(0.5, startBeat + 0.5)}
              max={Math.max(musicEndBeat + 32, 9999)}
              step={0.5}
              className="w-full bg-transparent text-xs font-mono text-cyan-200 text-right focus:outline-none"
              onCommit={(v) => {
                if (v == null) return;
                setRangeTouched(true);
                setEndBeat(Math.max(startBeat + 0.5, v));
              }}
            />
          </label>
        </div>
      </div>

      {/* 难度 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-white/70">{t('editor.brainwave.difficulty')}</span>
          <div className="flex items-center gap-1.5">
            {!autoDiff && <span className="font-mono text-cyan-300 font-bold">Lv.{manualDiff}</span>}
            <button
              type="button"
              onClick={() => setAutoDiff((v) => !v)}
              className={chipCls(autoDiff)}
            >
              {t('editor.brainwave.auto')}
            </button>
          </div>
        </div>
        {!autoDiff && (
          <input
            type="range"
            min={1}
            max={15}
            step={1}
            value={manualDiff}
            onChange={(e) => setManualDiff(Number(e.target.value))}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        )}
      </div>

      {/* 采音分轨 */}
      <div className="space-y-1">
        <div className="text-[11px] text-white/70">{t('editor.brainwave.stemMode')}</div>
        <div className="grid grid-cols-4 gap-1">
          {(['auto', 'combined', 'melody', 'drums'] as const).map((sm) => (
            <button
              key={sm}
              type="button"
              onClick={() => setStemMode(sm)}
              className={chipCls(stemMode === sm)}
            >
              {t(`editor.brainwave.stem_${sm}`)}
            </button>
          ))}
        </div>
      </div>

      {/* 排布规整度 */}
      <div className="space-y-1">
        <div className="text-[11px] text-white/70">{t('editor.brainwave.regularity')}</div>
        <div className="grid grid-cols-3 gap-1">
          {(['auto', 'structured', 'scattered'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegularity(r)}
              className={chipCls(regularity === r)}
            >
              {t(`editor.brainwave.reg_${r}`)}
            </button>
          ))}
        </div>
      </div>

      {/* 音符类型倾向 */}
      <div className="space-y-1">
        <div className="text-[11px] text-white/70">{t('editor.brainwave.noteMix')}</div>
        <div className="grid grid-cols-5 gap-1">
          {(['auto', 'balanced', 'tap', 'touch', 'slide'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setNoteMix(m)}
              className={chipCls(noteMix === m)}
            >
              {t(`editor.brainwave.mix_${m}`)}
            </button>
          ))}
        </div>
      </div>

      {/* 配置倾向 */}
      <div className="space-y-1">
        <div className="text-[11px] text-white/70">{t('editor.brainwave.patterns')}</div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => togglePattern('auto')}
            className={chipCls(patterns.includes('auto'))}
          >
            {t('editor.brainwave.auto')}
          </button>
          {PATTERN_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => togglePattern(opt.value)}
              className={chipCls(!patterns.includes('auto') && patterns.includes(opt.value))}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* 额外选项：覆盖 / 染色 / 角度 */}
      <div className="space-y-1 pt-0.5 text-[11px] text-white/70">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={replaceInRange}
            onChange={(e) => setReplaceInRange(e.target.checked)}
            className="accent-cyan-400"
          />
          <span>{t('editor.brainwave.replaceInRange')}</span>
        </label>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enableColor}
              onChange={(e) => setEnableColor(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>{t('editor.brainwave.enableColor')}</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enableAngle}
              onChange={(e) => setEnableAngle(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>{t('editor.brainwave.enableAngle')}</span>
          </label>
        </div>
      </div>

      {/* 生成 & 换一批 */}
      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="button"
          disabled={!hasAudio || generating}
          onClick={() => void runGenerate()}
          className="flex-1 py-2 px-3 rounded-lg glass-btn-primary text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Sparkles size={13} />
          <span>{generating ? t('editor.brainwave.generating') : t('editor.brainwave.generate')}</span>
        </button>
        <button
          type="button"
          disabled={!hasAudio || generating}
          title={t('editor.brainwave.reroll')}
          onClick={() => {
            const nextSeed = ((seed * 1664525 + 1013904223) >>> 0) || 1;
            setSeed(nextSeed);
            void runGenerate(nextSeed);
          }}
          className="py-2 px-2.5 rounded-lg glass-btn text-xs flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RefreshCw size={13} className={generating ? 'animate-spin' : ''} />
        </button>
      </div>

      {lastSummary && (
        <div className="p-2 rounded-lg glass-sub border border-cyan-400/20 text-[10px] text-cyan-200/90">
          {t(lastSummary.createdLayerRoles.length > 1 ? 'editor.brainwave.summaryDual' : 'editor.brainwave.summary', {
            count: String(lastSummary.playableCount),
            lv: String(lastSummary.difficulty),
            start: String(lastSummary.startBeat),
            end: String(lastSummary.endBeat),
          })}
        </div>
      )}
    </div>
  );
};
