import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, AlertCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ChartData } from '../../types/game';
import { getMaxBeat, secondsToBeatMultiBpm } from '../../utils/beatTime';
import { playheadStore } from '../../stores/playheadStore';
import type {
  BrainwaveNoteMix,
  BrainwaveOptions,
  BrainwavePattern,
  BrainwaveRegularity,
  BrainwaveResolvedSummary,
  BrainwaveStemMode,
} from '../../audio/brainwaveGenerator';
import { GlassDropdown, type GlassDropdownOption } from '../GlassDropdown';
import { NumField } from './EditorControls';

export interface BrainwaveSectionBodyProps {
  chart: ChartData;
  hasAudio: boolean;
  audioDurationSec: number;
  generating?: boolean;
  progress?: number | null;
  onGenerate?: (
    req: Omit<BrainwaveOptions, 'layerId'> & { replaceInRange: boolean },
  ) => Promise<BrainwaveResolvedSummary | null>;
}

type DiffChoice = 'auto' | `${number}`;
type RangeAnchor = 'lastNote' | 'cursor' | 'full' | null;

export const BrainwaveSectionBody: React.FC<BrainwaveSectionBodyProps> = ({
  chart,
  hasAudio,
  audioDurationSec,
  generating = false,
  progress = null,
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

  const [rangeAnchor, setRangeAnchor] = useState<RangeAnchor>('lastNote');
  const [startBeat, setStartBeat] = useState<number>(() =>
    lastNoteBeat >= musicEndBeat ? 0 : lastNoteBeat,
  );
  const [endBeat, setEndBeat] = useState<number>(musicEndBeat);

  // 锚定到“末音符”或“全曲”时，随音符增删 / 换歌 / BPM 变化自动同步区间；锚定到“从光标”时同步结束拍
  useEffect(() => {
    if (rangeAnchor === 'lastNote') {
      setStartBeat(lastNoteBeat >= musicEndBeat ? 0 : lastNoteBeat);
      setEndBeat(musicEndBeat);
    } else if (rangeAnchor === 'full') {
      setStartBeat(0);
      setEndBeat(musicEndBeat);
    } else if (rangeAnchor === 'cursor') {
      setEndBeat(musicEndBeat);
    }
  }, [rangeAnchor, lastNoteBeat, musicEndBeat]);

  // 仅当锚定到“从光标”时按需订阅播放头，避免未锚定时在预览播放期间高频重渲染
  useEffect(() => {
    if (rangeAnchor !== 'cursor') return;
    const syncCursor = () => {
      const b = Math.max(0, Math.round(playheadStore.getSnapshot().beat * 100) / 100);
      setStartBeat((prev) => (Math.abs(prev - b) > 1e-4 ? b : prev));
    };
    syncCursor();
    return playheadStore.subscribe(syncCursor);
  }, [rangeAnchor]);

  const [diffChoice, setDiffChoice] = useState<DiffChoice>('auto');
  const [stemMode, setStemMode] = useState<BrainwaveStemMode>('auto');
  const [regularity, setRegularity] = useState<BrainwaveRegularity>('auto');
  const [noteMix, setNoteMix] = useState<BrainwaveNoteMix>('auto');
  const [patternChoice, setPatternChoice] = useState<BrainwavePattern>('auto');
  const [seedInput, setSeedInput] = useState<number>(-1);
  const [replaceInRange, setReplaceInRange] = useState(false);
  const [enableColor, setEnableColor] = useState(true);
  const [enableAngle, setEnableAngle] = useState(false);
  const [lastSummary, setLastSummary] = useState<BrainwaveResolvedSummary | null>(null);

  const diffOptions = useMemo<Array<GlassDropdownOption<DiffChoice>>>(
    () => [
      { value: 'auto', label: t('editor.brainwave.auto') },
      ...Array.from({ length: 15 }, (_, idx): GlassDropdownOption<DiffChoice> => {
        const lv = idx + 1;
        return { value: String(lv) as DiffChoice, label: `Lv.${lv}` };
      }),
    ],
    [t],
  );

  const stemOptions = useMemo<Array<GlassDropdownOption<BrainwaveStemMode>>>(
    () => [
      { value: 'auto', label: t('editor.brainwave.stem_auto') },
      { value: 'combined', label: t('editor.brainwave.stem_combined') },
      { value: 'melody', label: t('editor.brainwave.stem_melody') },
      { value: 'drums', label: t('editor.brainwave.stem_drums') },
    ],
    [t],
  );

  const regularityOptions = useMemo<Array<GlassDropdownOption<BrainwaveRegularity>>>(
    () => [
      { value: 'auto', label: t('editor.brainwave.reg_auto') },
      { value: 'structured', label: t('editor.brainwave.reg_structured') },
      { value: 'scattered', label: t('editor.brainwave.reg_scattered') },
    ],
    [t],
  );

  const noteMixOptions = useMemo<Array<GlassDropdownOption<BrainwaveNoteMix>>>(
    () => [
      { value: 'auto', label: t('editor.brainwave.mix_auto') },
      { value: 'balanced', label: t('editor.brainwave.mix_balanced') },
      { value: 'tap', label: t('editor.brainwave.mix_tap') },
      { value: 'touch', label: t('editor.brainwave.mix_touch') },
      { value: 'slide', label: t('editor.brainwave.mix_slide') },
    ],
    [t],
  );

  const patternOptions = useMemo<Array<GlassDropdownOption<BrainwavePattern>>>(
    () => [
      { value: 'auto', label: t('editor.brainwave.auto') },
      { value: 'alternate', label: t('editor.brainwave.patternAlternate') },
      { value: 'jack', label: t('editor.brainwave.patternJack') },
      { value: 'chord', label: t('editor.brainwave.patternChord') },
      { value: 'stairs', label: t('editor.brainwave.patternStairs') },
    ],
    [t],
  );

  const runGenerate = async () => {
    if (!hasAudio || !onGenerate || generating) return;
    const s = Math.max(0, Math.min(startBeat, endBeat - 0.25));
    const e = Math.max(s + 0.5, endBeat);
    const activeSeed =
      seedInput >= 0
        ? Math.floor(seedInput) >>> 0
        : ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff) || 1;
    const difficulty = diffChoice === 'auto' ? 'auto' : Number(diffChoice);
    const res = await onGenerate({
      startBeat: s,
      endBeat: e,
      difficulty,
      stemMode,
      regularity,
      noteMix,
      patterns: [patternChoice],
      replaceInRange,
      enableColor,
      enableAngle,
      seed: activeSeed,
    });
    if (res) setLastSummary(res);
  };

  return (
    <div className="p-3 space-y-2.5 border-t border-white/10">
      <p className="text-[10px] leading-relaxed text-white/45">
        {t('editor.brainwave.tagline')}
      </p>
      {!hasAudio && (
        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200 text-[11px] flex items-start gap-2">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{t('editor.brainwave.noAudio')}</span>
        </div>
      )}

      {/* 生成范围 */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-white/70">
          <span>{t('editor.brainwave.range')}</span>
          <div className="flex items-center gap-1">
            {(
              [
                {
                  anchor: 'lastNote' as const,
                  labelKey: 'editor.brainwave.rangeDefault',
                  onClick: () => {
                    setRangeAnchor('lastNote');
                    setStartBeat(lastNoteBeat >= musicEndBeat ? 0 : lastNoteBeat);
                    setEndBeat(musicEndBeat);
                  },
                },
                {
                  anchor: 'cursor' as const,
                  labelKey: 'editor.brainwave.rangeFromCursor',
                  onClick: () => {
                    setRangeAnchor('cursor');
                    setStartBeat(Math.max(0, Math.round(playheadStore.getSnapshot().beat * 100) / 100));
                    setEndBeat(musicEndBeat);
                  },
                },
                {
                  anchor: 'full' as const,
                  labelKey: 'editor.brainwave.rangeFull',
                  onClick: () => {
                    setRangeAnchor('full');
                    setStartBeat(0);
                    setEndBeat(musicEndBeat);
                  },
                },
              ] as const
            ).map((btn) => {
              const active = rangeAnchor === btn.anchor;
              return (
                <button
                  key={btn.anchor}
                  type="button"
                  aria-pressed={active}
                  onClick={btn.onClick}
                  className={`px-1.5 py-0.5 rounded border text-[10px] transition cursor-pointer ${
                    active
                      ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200 font-bold'
                      : 'glass-sub border-white/10 text-white/65 hover:text-white hover:bg-white/[0.07]'
                  }`}
                >
                  {t(btn.labelKey)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.startBeat')}</label>
            <NumField
              value={startBeat}
              min={0}
              max={Math.max(1, endBeat - 0.5)}
              step={0.5}
              className="w-full glass-input border border-white/12 rounded px-2 py-0.5 text-[11px] font-mono text-cyan-200 focus:outline-none"
              onCommit={(v) => {
                if (v == null) return;
                const next = Math.max(0, v);
                if (Math.abs(next - startBeat) > 1e-6) {
                  setRangeAnchor(null);
                  setStartBeat(next);
                }
              }}
            />
          </div>
          <div>
            <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.endBeat')}</label>
            <NumField
              value={endBeat}
              min={Math.max(0.5, startBeat + 0.5)}
              max={Math.max(musicEndBeat + 32, 9999)}
              step={0.5}
              className="w-full glass-input border border-white/12 rounded px-2 py-0.5 text-[11px] font-mono text-cyan-200 focus:outline-none"
              onCommit={(v) => {
                if (v == null) return;
                const next = Math.max(startBeat + 0.5, v);
                if (Math.abs(next - endBeat) > 1e-6) {
                  setRangeAnchor(null);
                  setEndBeat(next);
                }
              }}
            />
          </div>
        </div>
      </div>

      {/* 下拉选项 + 种子 */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.difficulty')}</label>
          <GlassDropdown<DiffChoice> value={diffChoice} options={diffOptions} onChange={setDiffChoice} accent="cyan" />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.stemMode')}</label>
          <GlassDropdown<BrainwaveStemMode> value={stemMode} options={stemOptions} onChange={setStemMode} accent="cyan" />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.regularity')}</label>
          <GlassDropdown<BrainwaveRegularity> value={regularity} options={regularityOptions} onChange={setRegularity} accent="cyan" />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.noteMix')}</label>
          <GlassDropdown<BrainwaveNoteMix> value={noteMix} options={noteMixOptions} onChange={setNoteMix} accent="cyan" />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.patterns')}</label>
          <GlassDropdown<BrainwavePattern> value={patternChoice} options={patternOptions} onChange={setPatternChoice} accent="cyan" />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.brainwave.seed')}</label>
          <NumField
            value={seedInput}
            min={-1}
            max={2147483647}
            step={1}
            placeholder="-1"
            className="w-full glass-input border border-white/12 rounded px-2 py-0.5 text-[11px] font-mono text-cyan-200 focus:outline-none"
            onCommit={(v) => setSeedInput(v == null || v < 0 ? -1 : Math.floor(v))}
          />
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

      {/* 生成按钮 */}
      <button
        type="button"
        disabled={!hasAudio || generating}
        onClick={() => void runGenerate()}
        className="relative overflow-hidden w-full py-2 px-3 rounded-lg glass-btn-primary text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
      >
        {generating && (
          <span
            className="absolute inset-y-0 left-0 bg-cyan-400/25 transition-all duration-150 pointer-events-none"
            style={{ width: `${Math.max(0, Math.min(100, Math.round(progress ?? 0)))}%` }}
          />
        )}
        <Sparkles size={13} className="relative z-10" />
        <span className="relative z-10">
          {generating
            ? t('editor.brainwave.generating', {
                progress: String(Math.max(0, Math.min(100, Math.round(progress ?? 0)))),
              })
            : t('editor.brainwave.generate')}
        </span>
      </button>

      {lastSummary && (
        <div className="p-2 rounded-lg glass-sub border border-cyan-400/20 text-[10px] text-cyan-200/90">
          {t(lastSummary.createdLayerRoles.length > 1 ? 'editor.brainwave.summaryDual' : 'editor.brainwave.summary', {
            count: String(lastSummary.playableCount),
            lv: String(lastSummary.difficulty),
            start: String(lastSummary.startBeat),
            end: String(lastSummary.endBeat),
            seed: String(lastSummary.seed),
          })}
        </div>
      )}
    </div>
  );
};
