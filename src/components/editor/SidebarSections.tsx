import React from 'react';
import {
  AlertTriangle,
  Box,
  BoxSelect,
  CheckCircle,
  Copy,
  Download,
  FlipHorizontal,
  FlipVertical,
  LayoutGrid,
  Move,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { BpmPoint, ChartData, ChartMetadata, EventData, EventType, NoteData } from '../../types/game';
import { beatToSecondsMultiBpm } from '../../utils/beatTime';
import { cssVars, hudAccentVars } from '../../utils/style';
import { TEXT_SAFETY_SCENES } from '../../utils/textSafety';
import { SafeTextArea, SafeTextInput } from '../SafeTextInput';
import type { BatchSelection, EditorTool } from '../VisualChartEditor';
import { LiveBeat, LiveBeatGate, NumField } from './EditorControls';
import { EventRow } from './EventRow';
import { BeatGuideToggle, TimePlaneToggle } from './TimePlaneWidgets';
import type { CheckIssue, OffsetIssue } from './chartIntegrity';

export const ViewSectionBody: React.FC<{
  viewMode: '3d' | '2d';
  onSetViewMode: (m: '3d' | '2d') => void;
  noteSpeed: number;
  onSetNoteSpeed: (s: number) => void;
  vlineCount: number;
  onSetVlineCount: (n: number) => void;
  pxPerBeat: number;
  onSetPxPerBeat: (n: number) => void;
  preview3D?: boolean;
  onTogglePreview3D?: () => void;
  showWaveform?: boolean;
  onToggleShowWaveform?: () => void;
  viewBtnCls: string;
  viewBtnSelectedCls: string;
}> = ({
  viewMode,
  onSetViewMode,
  noteSpeed,
  onSetNoteSpeed,
  vlineCount,
  onSetVlineCount,
  pxPerBeat,
  onSetPxPerBeat,
  preview3D,
  onTogglePreview3D,
  showWaveform,
  onToggleShowWaveform,
  viewBtnCls,
  viewBtnSelectedCls,
}) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          onClick={() => onSetViewMode('3d')}
          className={viewMode === '3d' ? viewBtnSelectedCls : viewBtnCls}
        >
          <Box size={14} /><span>{t('editor.view3d')}</span>
        </button>
        <button
          onClick={() => onSetViewMode('2d')}
          className={viewMode === '2d' ? viewBtnSelectedCls : viewBtnCls}
        >
          <LayoutGrid size={14} /><span>{t('editor.view2d')}</span>
        </button>
      </div>

      {/* 这两个选项只作用于透视视口（3D 或 2D-lite），彼此独立。 */}
      {viewMode === '3d' && (
        <div className="pt-1 space-y-2 border-t border-white/10">
          {/* 音符速度：与设置里的同名项同义（0.5x~4x），但仅作用于编辑器视口，
              不写回设置；退出编辑器 / 进入试玩即按设置值渲染。 */}
          <div
            className="flex items-center justify-between gap-2"
            title={t('editor.noteSpeedHint')}
          >
            <span className="text-[11px] text-white/70">{t('editor.noteSpeed')}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onSetNoteSpeed(Math.max(0.5, Math.round((noteSpeed - 0.1) * 10) / 10))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >−</button>
              <NumField
                value={noteSpeed}
                min={0.5}
                max={4}
                step={0.1}
                className="w-14 glass-input border border-white/12 rounded px-1 py-0.5 text-center text-xs font-mono text-cyan-200"
                onCommit={(v) => {
                  if (v == null) return;
                  onSetNoteSpeed(Math.min(4, Math.max(0.5, Math.round(v * 10) / 10)));
                }}
              />
              <button
                onClick={() => onSetNoteSpeed(Math.min(4, Math.round((noteSpeed + 0.1) * 10) / 10))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >+</button>
            </div>
          </div>
          <BeatGuideToggle />
          <TimePlaneToggle />
        </div>
      )}

      {viewMode === '2d' && (
        <div className="pt-1 space-y-2 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/70">{t('editor.snapCols')}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onSetVlineCount(Math.max(3, vlineCount - 2))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >−</button>
              {/* 直接输入：范围与 ± 按钮一致（3~49），非法输入回落到当前值。 */}
              <NumField
                value={vlineCount}
                min={3}
                max={49}
                step={2}
                className="w-12 glass-input border border-white/12 rounded px-1 py-0.5 text-center text-xs font-mono text-cyan-200"
                onCommit={(v) => {
                  if (v == null) return;
                  onSetVlineCount(Math.min(49, Math.max(3, Math.round(v))));
                }}
              />
              <button
                onClick={() => onSetVlineCount(Math.min(49, vlineCount + 2))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >+</button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/70">{t('editor.timelineZoom')}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onSetPxPerBeat(Math.max(20, pxPerBeat - 8))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >−</button>
              <NumField
                value={pxPerBeat}
                min={20}
                max={300}
                step={1}
                className="w-14 glass-input border border-white/12 rounded px-1 py-0.5 text-center text-xs font-mono text-cyan-200"
                onCommit={(v) => {
                  if (v == null) return;
                  onSetPxPerBeat(Math.min(300, Math.max(20, Math.round(v))));
                }}
              />
              <button
                onClick={() => onSetPxPerBeat(Math.min(300, pxPerBeat + 8))}
                className="w-6 h-6 rounded glass-btn text-sm leading-none flex items-center justify-center cursor-pointer"
              >+</button>
            </div>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-white/70 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={!!preview3D}
              onChange={() => onTogglePreview3D?.()}
              className="accent-cyan-400"
            />
            {t('editor.preview3d')}
          </label>
          {/* 音频波形：勾选后 2D 画布按时间轴叠加半透明波形。仅当已加载
              真实音频文件（非自带合成器）时才有样本数据可画。 */}
          <label className="flex items-center gap-1.5 text-[11px] text-white/70 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={!!showWaveform}
              onChange={() => onToggleShowWaveform?.()}
              className="accent-cyan-400"
            />
            {t('editor.showWaveform')}
          </label>
        </div>
      )}
    </div>
  );
};

export const ToolsSectionBody: React.FC<{
  activeTool: EditorTool;
  isMultiSelect: boolean;
  viewMode: '3d' | '2d';
  toolBtnCls: (tool: EditorTool) => string;
  onSelectToolClick: () => void;
  onSetActiveTool: (tool: EditorTool) => void;
}> = ({ activeTool, isMultiSelect, viewMode, toolBtnCls, onSelectToolClick, onSetActiveTool }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-1.5 border-t border-white/10">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          onClick={onSelectToolClick}
          className={toolBtnCls('select')}
          title={t('editor.select') + ' (R) · ' + t('editor.multiSelect')}
        >
          <Move size={14} /><span>{isMultiSelect ? t('editor.multiSelect') : t('editor.select')}</span>
        </button>
        {viewMode !== '2d' && (
          <button onClick={() => onSetActiveTool('quick-create')} className={toolBtnCls('quick-create')}><Zap size={14} /><span>{t('editor.quickCreate')}</span></button>
        )}
        <button onClick={() => onSetActiveTool('place-tap')} className={toolBtnCls('place-tap')} title={t('editor.placeTap') + ' (Q)'}><span className="w-3.5 h-3.5 border-2 border-cyan-300 block" /><span>{t('editor.placeTap')}</span></button>
        <button onClick={() => onSetActiveTool('place-touch')} className={toolBtnCls('place-touch')} title={t('editor.placeTouch') + ' (W)'}><span className="w-3.5 h-3.5 rounded-full border-2 border-sky-300 block" /><span>{t('editor.placeTouch')}</span></button>
        <button onClick={() => onSetActiveTool('place-slide')} className={toolBtnCls('place-slide')} title={t('editor.placeSlide') + ' (E)'}><span className="w-3.5 h-3.5 border-2 border-cyan-300 block rotate-45" /><span>{t('editor.placeSlide')}</span></button>
      </div>
      {viewMode === '2d' ? (
        <p className="text-[10px] text-white/50">
          {t('editor.explain2d')}
          {activeTool === 'select'
            ? t('editor.explainSelect2d')
            : t('editor.explainPlace2d')}
        </p>
      ) : (
        <p className="text-[10px] text-white/50">
          {activeTool === 'quick-create'
            ? t('editor.explainQuickCreate')
            : activeTool === 'select'
            ? t('editor.explainSelect3d')
            : activeTool === 'place-slide'
            ? t('editor.explainSlide')
            : t('editor.explainPlace3d')}
        </p>
      )}
    </div>
  );
};

export const PlaytestSectionBody: React.FC<{
  onStartPlayTest: (fromCurrentBeat: boolean) => void;
}> = ({ onStartPlayTest }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <p className="text-[10px] text-white/50">
        {t('editor.playTestDesc')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => onStartPlayTest(true)}
          className="py-2 px-2 rounded glass-btn-primary text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
          style={cssVars(hudAccentVars('#f59e0b'))}
        >
          <Play size={12} /> {t('editor.startHere')}
        </button>
        <button
          onClick={() => onStartPlayTest(false)}
          className="py-2 px-2 rounded glass-btn-primary text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <RotateCcw size={12} /> {t('editor.fromStart')}
        </button>
      </div>
    </div>
  );
};

export const LayersSectionBody: React.FC<{
  chart: ChartData;
  editorLayerId: string | null;
  onEditorLayerChange: (layerId: string | null) => void;
  layerTreeRows: Array<{ l: { id: string; name?: string }; depth: number }>;
  layerNoteCount: (id: string) => number;
  handleAddLayer: (asChild: boolean) => void;
  handleRenameLayer: (id: string) => void;
  handleDeleteLayer: (id: string) => void;
}> = ({
  chart,
  editorLayerId,
  onEditorLayerChange,
  layerTreeRows,
  layerNoteCount,
  handleAddLayer,
  handleRenameLayer,
  handleDeleteLayer,
}) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => handleAddLayer(false)} className="py-1.5 px-2 rounded glass-btn border-cyan-400/40 text-cyan-300 hover:text-cyan-200 text-[11px] transition cursor-pointer">
          {t('editor.layer.addRoot')}
        </button>
        <button
          onClick={() => handleAddLayer(true)}
          disabled={!editorLayerId}
          className="py-1.5 px-2 rounded glass-btn border-cyan-400/40 text-cyan-300 hover:text-cyan-200 text-[11px] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {t('editor.layer.addChild')}
        </button>
      </div>
      <button
        onClick={() => onEditorLayerChange(null)}
        className={`w-full text-left rounded px-2 py-1 text-[11px] transition cursor-pointer border ${editorLayerId === null ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' : 'border-transparent text-white/70 hover:bg-white/5'}`}
      >
        {t('editor.layer.overview')} <span className="text-white/40">({chart.notes.length})</span>
      </button>
      <div className="space-y-1">
        {/* 默认根图层：所有不带 layerId 的音符（旧格式形态，不可删除） */}
        <button
          onClick={() => onEditorLayerChange(editorLayerId === '' ? null : '')}
          className={`w-full text-left rounded px-2 py-1 text-[11px] transition cursor-pointer border ${editorLayerId === '' ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' : 'border-transparent text-white/70 hover:bg-white/5'}`}
        >
          {t('editor.layer.defaultRoot')} <span className="text-white/40">({layerNoteCount('')})</span>
        </button>
        {layerTreeRows.map(({ l, depth }) => (
          <div
            key={l.id}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] transition border ${editorLayerId === l.id ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200' : 'border-transparent text-white/70 hover:bg-white/5'}`}
            style={{ marginLeft: depth * 12 }}
          >
            <button
              onClick={() => onEditorLayerChange(editorLayerId === l.id ? null : l.id)}
              className="flex-1 text-left truncate cursor-pointer"
              title={l.id}
            >
              {l.name || l.id} <span className="text-white/40">({layerNoteCount(l.id)})</span>
            </button>
            {/* 音符色/速率已去掉 UI：均由事件（note_color_change / speed_change）驱动，
                图层字段仅作旧谱兼容。 */}
            <button onClick={() => handleRenameLayer(l.id)} className="px-1 text-white/40 hover:text-cyan-300 cursor-pointer" title={t('editor.layer.renamePrompt')}>✎</button>
            <button onClick={() => handleDeleteLayer(l.id)} className="px-1 text-white/40 hover:text-red-300 cursor-pointer" title="✕">✕</button>
          </div>
        ))}
      </div>
      <p className="text-[9px] text-white/40 leading-snug">{t('editor.layer.hint')}</p>
    </div>
  );
};

export const EventsSectionBody: React.FC<{
  eventTargetName: string;
  events: EventData[];
  bpm?: number;
  offset?: number;
  bpmlist?: ChartMetadata['bpmlist'];
  onAddEvent: (type: EventType) => void;
  onSeekBeat: (beat: number) => void;
  onUpdateEvent: (id: string, updates: Partial<EventData>) => void;
  onDeleteEvent: (id: string) => void;
}> = ({ eventTargetName, events, bpm, offset, bpmlist, onAddEvent, onSeekBeat, onUpdateEvent, onDeleteEvent }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <div className="text-[10px] text-white/50">
        {t('editor.addEventAtBeat')} (<LiveBeat />) · {t('editor.evt.target')}
        <span className="text-cyan-300"> {eventTargetName}</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => onAddEvent('speed_change')} className="py-1.5 px-2 rounded glass-btn border-purple-400/40 text-purple-300 hover:text-purple-200 text-[11px] transition cursor-pointer">
          {t('editor.evt.speed')}
        </button>
        <button onClick={() => onAddEvent('text_display')} className="py-1.5 px-2 rounded glass-btn border-amber-400/40 text-amber-300 hover:text-amber-200 text-[11px] transition cursor-pointer">
          {t('editor.evt.text')}
        </button>
        <button onClick={() => onAddEvent('note_color_change')} className="py-1.5 px-2 rounded glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 text-[11px] transition cursor-pointer">
          {t('editor.evt.noteColor')}
        </button>
        <button onClick={() => onAddEvent('bg_change')} className="py-1.5 px-2 rounded glass-btn border-cyan-400/40 text-cyan-300 hover:text-emerald-200 text-[11px] transition cursor-pointer">
          {t('editor.evt.bg')}
        </button>
        <button onClick={() => onAddEvent('offset_change')} className="py-1.5 px-2 rounded glass-btn border-pink-400/40 text-pink-300 hover:text-pink-200 text-[11px] transition cursor-pointer">
          {t('editor.evt.offset')}
        </button>
      </div>

      <div className="pt-2 border-t border-white/10 space-y-1.5 max-h-64 overflow-y-auto">
        <div className="text-[10px] text-white/50">
          {t('editor.eventList')} ({events.length})
        </div>
        {events.length === 0 && (
          <div className="text-[10px] text-white/40 italic py-2 text-center">
            {t('editor.noEvents')}
          </div>
        )}
        {events.map((evt) => (
          <EventRow
            key={evt.id}
            event={evt}
            bpm={bpm}
            offset={offset}
            bpmlist={bpmlist}
            onSeek={() => onSeekBeat(evt.beat)}
            onUpdate={(updates) => onUpdateEvent(evt.id, updates)}
            onDelete={() => onDeleteEvent(evt.id)}
          />
        ))}
      </div>
    </div>
  );
};

export const RulesSectionBody: React.FC<{
  editorDsl: string;
  onEditorDslChange: (dsl: string) => void;
  ruleErrors: Array<{ line: number; message: string }>;
}> = ({ editorDsl, onEditorDslChange, ruleErrors }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <p className="text-[10px] text-white/50">{t('editor.rulesHint')}</p>
      <SafeTextArea
        value={editorDsl}
        scene={TEXT_SAFETY_SCENES.editorDsl}
        label={t('editor.rules')}
        onChange={onEditorDslChange}
        spellCheck={false}
        rows={8}
        wrap="off"
        className="w-full glass-input border border-white/12 rounded px-2 py-1.5 text-[11px] font-mono text-cyan-100 leading-relaxed resize-y whitespace-pre overflow-x-auto"
        placeholder={'beat % 0.5 == 0 : color = "#ff0000"'}
      />
      {ruleErrors.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] text-red-300/90">{t('editor.rulesErrors')}</div>
          {ruleErrors.map((err) => (
            <div key={err.line} className="text-[10px] text-red-300/80 font-mono">
              {t('editor.rulesLineError', { n: err.line, msg: err.message })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const MetadataSectionBody: React.FC<{
  chart: ChartData;
  onUpdateChart: (chart: ChartData) => void;
}> = ({ chart, onUpdateChart }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2 border-t border-white/10">
      <div><label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fTitle')}</label><SafeTextInput type="text" value={chart.metadata.title} scene={TEXT_SAFETY_SCENES.chartTitle} label={t('editor.fTitle')} onChange={(v) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, title: v } })} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200" /></div>
      <div><label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fArtist')}</label><SafeTextInput type="text" value={chart.metadata.artist} scene={TEXT_SAFETY_SCENES.chartArtist} label={t('editor.fArtist')} onChange={(v) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, artist: v } })} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200" /></div>
      <div><label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fDifficulty')}</label><SafeTextInput type="text" value={chart.metadata.difficulty} scene={TEXT_SAFETY_SCENES.chartDifficulty} label={t('editor.fDifficulty')} onChange={(v) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, difficulty: v } })} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200" /></div>
      <div><label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fCover')}</label><SafeTextInput type="text" value={chart.metadata.jacket || ''} scene={TEXT_SAFETY_SCENES.chartTitle} label={t('editor.fCover')} onChange={(v) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, jacket: v || undefined } })} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200" /></div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[10px] text-white/50">{t('editor.fNoteColor')}<input type="color" value={chart.metadata.noteColor || '#00f0ff'} onChange={(e) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, noteColor: e.target.value } })} className="mt-1 w-full h-8 bg-transparent cursor-pointer" /></label>
        <label className="text-[10px] text-white/50">{t('editor.fAccent')}<input type="color" value={chart.metadata.bgScheme.accentColor || '#00f0ff'} onChange={(e) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, bgScheme: { ...chart.metadata.bgScheme, accentColor: e.target.value } } })} className="mt-1 w-full h-8 bg-transparent cursor-pointer" /></label>
        <label className="text-[10px] text-white/50">{t('editor.fBgStart')}<input type="color" value={chart.metadata.bgScheme.gradientStart || '#050c1e'} onChange={(e) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, bgScheme: { ...chart.metadata.bgScheme, gradientStart: e.target.value } } })} className="mt-1 w-full h-8 bg-transparent cursor-pointer" /></label>
        <label className="text-[10px] text-white/50">{t('editor.fBgEnd')}<input type="color" value={chart.metadata.bgScheme.gradientEnd || '#1b072c'} onChange={(e) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, bgScheme: { ...chart.metadata.bgScheme, gradientEnd: e.target.value } } })} className="mt-1 w-full h-8 bg-transparent cursor-pointer" /></label>
      </div>
      {/* 背景媒体（图片/视频）不再属于谱面：由歌曲目录约定文件
         （bg.jpg / bga.mp4）提供，随歌曲走，便于打包分享与离线游玩。 */}
      <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-white/70">
        {(['bloom', 'dynamicBackground', 'projection', 'gridLines'] as const).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={!!chart.metadata.effectToggles[k]} onChange={(e) => onUpdateChart({ ...chart, metadata: { ...chart.metadata, effectToggles: { ...chart.metadata.effectToggles, [k]: e.target.checked } } })} className="accent-cyan-400" />{k === 'dynamicBackground' ? t('settings.custom.dynamicBackground') : k}</label>)}
      </div>
    </div>
  );
};

export const TimingSectionBody: React.FC<{
  chart: ChartData;
  snapSubdivision: number;
  chartMaxBeat: number;
  bpmList: BpmPoint[];
  getBpmAtBeat: (beat: number) => number;
  onUpdateMeta: (key: 'bpm' | 'offset', val: number) => void;
  onAddBpmPoint: () => void;
  onUpdateBpmPoint: (idx: number, patch: { beat?: number; bpm?: number }) => void;
  onDeleteBpmPoint: (idx: number) => void;
  onAutoDetectBpm?: () => void;
  detectingBpm?: boolean;
}> = ({
  chart,
  snapSubdivision,
  chartMaxBeat,
  bpmList,
  getBpmAtBeat,
  onUpdateMeta,
  onAddBpmPoint,
  onUpdateBpmPoint,
  onDeleteBpmPoint,
  onAutoDetectBpm,
  detectingBpm,
}) => {
  const { t } = useI18n();
  return (
    <div className="p-3 border-t border-white/10 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div><label className="text-[10px] text-white/50">{t('editor.bpmBase')}</label><NumField value={chart.metadata.bpm} placeholder="120" min={30} max={999} step={1} onCommit={(v) => onUpdateMeta('bpm', v ?? 0)} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 font-mono" /></div>
        <div><label className="text-[10px] text-white/50">{t('editor.offsetSec')}</label><NumField value={chart.metadata.offset} placeholder="0" step="0.01" onCommit={(v) => onUpdateMeta('offset', v ?? 0)} className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 font-mono" /></div>
      </div>
      {onAutoDetectBpm && (
        <button
          type="button"
          onClick={onAutoDetectBpm}
          disabled={detectingBpm}
          className="w-full text-[11px] px-2.5 py-1.5 rounded bg-cyan-600/35 hover:bg-cyan-600/60 border border-cyan-400/30 text-cyan-100 font-bold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {detectingBpm ? t('editor.bpmDetecting') : t('editor.autoDetectBpm')}
        </button>
      )}
      <div className="border-t border-white/10 pt-2">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] text-cyan-300 font-bold">{t('editor.bpmChanges')}</span>
          <LiveBeatGate>{(beat) => (
            <button
              onClick={onAddBpmPoint}
              disabled={beat <= 0}
              className="text-[10px] px-2 py-0.5 rounded bg-cyan-600/50 hover:bg-cyan-600 text-white font-bold transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {t('editor.addAtCurrentBeat')}
            </button>
          )}</LiveBeatGate>
        </div>
        {bpmList.length === 0 ? (
          <div className="text-[10px] text-white/40 italic">{t('editor.noBpmChange')}</div>
        ) : (
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {bpmList.map((p, idx) => (
              <div key={idx} className="flex items-center gap-1.5 text-[11px]">
                <NumField
                  value={p.beat}
                  placeholder="0.01"
                  step={snapSubdivision} min={0.01}
                  onCommit={(v) => onUpdateBpmPoint(idx, { beat: v ?? 0 })}
                  className="w-16 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-200 font-mono"
                />
                <span className="text-white/40">拍 →</span>
                <NumField
                  value={p.bpm}
                  placeholder="120"
                  min={30} max={999} step={1}
                  onCommit={(v) => onUpdateBpmPoint(idx, { bpm: v ?? 0 })}
                  className="w-16 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-200 font-mono"
                />
                <span className="text-white/40">BPM</span>
                <button
                  onClick={() => onDeleteBpmPoint(idx)}
                  className="ml-auto text-red-400 hover:text-red-300 text-xs cursor-pointer"
                  title={t('editor.delete')}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 text-[10px] text-white/40 font-mono">
          {t('editor.curBeatBpm')}: <LiveBeatGate>{(beat) => getBpmAtBeat(beat).toFixed(0)}</LiveBeatGate>
          {' | '}
          {t('editor.totalDuration')}: {beatToSecondsMultiBpm(chartMaxBeat, chart.metadata.bpm, chart.metadata.offset, bpmList).toFixed(2)}s
        </div>
      </div>
    </div>
  );
};

export const BatchSectionBody: React.FC<{
  batchSelection: BatchSelection;
  validBatchRange: { start: number; end: number } | null;
  notesInBatch: NoteData[];
  confirmBatchDelete: boolean;
  setConfirmBatchDelete: (v: boolean) => void;
  handleSetBatchStart: () => void;
  handleSetBatchEnd: () => void;
  handleBatchClone: () => void;
  handleBatchDelete: () => void;
  handleBatchFlipX: () => void;
  handleBatchFlipY: () => void;
  onSelectNotes: (ids: string[]) => void;
  handleBatchApplyRule: () => void;
}> = ({
  batchSelection,
  validBatchRange,
  notesInBatch,
  confirmBatchDelete,
  setConfirmBatchDelete,
  handleSetBatchStart,
  handleSetBatchEnd,
  handleBatchClone,
  handleBatchDelete,
  handleBatchFlipX,
  handleBatchFlipY,
  onSelectNotes,
  handleBatchApplyRule,
}) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-2.5 border-t border-white/10">
      <div className="flex justify-end">
        {validBatchRange && <span className="text-[10px] text-cyan-400 font-mono">{t('editor.batchNotes', { n: notesInBatch.length })}</span>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={handleSetBatchStart} className="py-1.5 px-2 rounded glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 transition cursor-pointer text-center">
          {t('editor.batchStart')}: {batchSelection.startBeat !== null ? `B${batchSelection.startBeat}` : t('editor.batchUnset')}
        </button>
        <button onClick={handleSetBatchEnd} className="py-1.5 px-2 rounded glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 transition cursor-pointer text-center">
          {t('editor.batchEnd')}: {batchSelection.endBeat !== null ? `B${batchSelection.endBeat}` : t('editor.batchUnset')}
        </button>
      </div>
      {validBatchRange && (
        <div className="space-y-2 pt-1 border-t border-white/10">
          <div className="text-[10px] text-white/70 font-mono">
            {t('editor.batchRange')}: [{validBatchRange.start.toFixed(2)} ~ {validBatchRange.end.toFixed(2)}]
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={handleBatchClone} className="py-1.5 rounded glass-btn border-cyan-400/40 text-cyan-300 hover:text-emerald-200 flex items-center justify-center gap-1 font-bold transition cursor-pointer">
              <Copy size={12} /> {t('editor.clone')}
            </button>
            {!confirmBatchDelete ? (
              <button onClick={() => setConfirmBatchDelete(true)} className="py-1.5 rounded glass-btn border-red-400/40 text-red-300 hover:text-red-200 flex items-center justify-center gap-1 font-bold transition cursor-pointer">
                <Trash2 size={12} /> {t('editor.delete')}
              </button>
            ) : (
              <button onClick={handleBatchDelete} className="py-1.5 rounded bg-red-600 text-white font-bold animate-pulse text-center cursor-pointer">
                {t('editor.confirmQ')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button onClick={handleBatchFlipX} className="py-1.5 rounded glass-btn border-fuchsia-400/40 text-fuchsia-300 hover:text-fuchsia-200 flex items-center justify-center gap-1 font-bold transition cursor-pointer">
              <FlipHorizontal size={12} /> {t('editor.flipX')}
            </button>
            <button onClick={handleBatchFlipY} className="py-1.5 rounded glass-btn border-fuchsia-400/40 text-fuchsia-300 hover:text-fuchsia-200 flex items-center justify-center gap-1 font-bold transition cursor-pointer">
              <FlipVertical size={12} /> {t('editor.flipY')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={() => onSelectNotes(notesInBatch.map((n) => n.id))}
              disabled={notesInBatch.length === 0}
              className={`py-1.5 rounded glass-btn border-emerald-400/40 text-emerald-300 hover:text-emerald-200 flex items-center justify-center gap-1 font-bold transition ${notesInBatch.length === 0 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <BoxSelect size={12} /> {t('editor.selectAll')}
            </button>
            <button
              onClick={handleBatchApplyRule}
              disabled={notesInBatch.length === 0}
              className={`py-1.5 rounded glass-btn border-violet-400/40 text-violet-300 hover:text-violet-200 flex items-center justify-center gap-1 font-bold transition ${notesInBatch.length === 0 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <Wand2 size={12} /> {t('editor.applyRule')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const ImportExportSectionBody: React.FC<{
  fileError: string | null;
  exportingZip: boolean;
  hasExportZip: boolean;
  handleImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDownloadJson: () => void;
  handleExportZip: () => void;
}> = ({ fileError, exportingZip, hasExportZip, handleImportFile, handleDownloadJson, handleExportZip }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-1.5 border-t border-white/10">
      {fileError && <div className="text-red-400 text-[10px]">{fileError}</div>}
      <label className="block w-full text-center py-1.5 rounded glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 cursor-pointer font-bold">
        <Upload size={12} className="inline mr-1" /> {t('editor.importFile')}
        <input
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,.json,.lc1,.lms1,application/json,.zip,application/zip"
          onChange={handleImportFile}
          className="hidden"
        />
      </label>
      <button onClick={handleDownloadJson} className="w-full py-1.5 rounded glass-btn-primary glass-btn-primary-soft font-bold transition cursor-pointer">
        <Download size={12} className="inline mr-1" /> {t('editor.exportJson')}
      </button>
      {hasExportZip && (
        <>
          <button onClick={handleExportZip} disabled={exportingZip} className="w-full py-1.5 rounded glass-btn-primary glass-btn-primary-soft font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-wait">
            <Download size={12} className="inline mr-1" /> {exportingZip ? t('songcard.loading') : t('editor.exportZip')}
          </button>
          <p className="text-[10px] text-white/40 leading-snug">{t('editor.exportZipHint')}</p>
        </>
      )}
    </div>
  );
};

export const ExtraContentSectionBody: React.FC<{
  mediaError: string | null;
  handleMediaUpload: (kind: 'bgImage' | 'bgVideo' | 'storyboard', e: React.ChangeEvent<HTMLInputElement>) => void;
  onDetachMedia?: (kind: 'bgImage' | 'bgVideo' | 'storyboard') => void;
}> = ({ mediaError, handleMediaUpload, onDetachMedia }) => {
  const { t } = useI18n();
  return (
    <div className="p-3 space-y-1.5 border-t border-white/10">
      {mediaError && <div className="text-red-400 text-[10px]">{mediaError}</div>}
      <p className="text-[10px] text-white/40 leading-snug">{t('editor.attachMediaHint')}</p>
      {([
        ['bgImage', t('editor.attachBgImage'), 'image/*'],
        ['bgVideo', t('editor.attachBgVideo'), 'video/mp4,video/*'],
        ['storyboard', t('editor.attachStoryboard'), '.js,text/javascript'],
      ] as const).map(([kind, label, accept]) => (
        <div key={kind} className="flex items-center gap-1">
          <label className="flex-1 min-w-0 text-center py-1.5 rounded glass-btn border-cyan-500/30 text-cyan-300 hover:text-cyan-200 cursor-pointer font-bold">
            <Upload size={12} className="inline mr-1" /> {label}
            <input type="file" accept={accept} onChange={(e) => handleMediaUpload(kind, e)} className="hidden" />
          </label>
          {onDetachMedia && (
            <button
              onClick={() => onDetachMedia(kind)}
              className="shrink-0 px-2 py-1.5 rounded glass-btn border-white/15 text-white/50 hover:text-red-300 transition cursor-pointer"
              title={t('editor.detachMedia')}
            >
              <X size={11} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

export const ChartCheckPanel: React.FC<{
  showCheck: boolean;
  checkRan: boolean;
  checkIssues: CheckIssue[];
  onRunCheck: () => void;
  onJumpToIssue: (issue: CheckIssue) => void;
  onClose: () => void;
}> = ({ showCheck, checkRan, checkIssues, onRunCheck, onJumpToIssue, onClose }) => {
  const { t } = useI18n();
  return (
    <>
      <button
        onClick={onRunCheck}
        className="glass-btn w-full py-2.5 rounded-xl text-amber-200 font-bold flex items-center justify-center gap-2 border border-amber-400/30"
      >
        <AlertTriangle size={15} />
        {t('editor.chartCheck')}
      </button>
      {showCheck && (
        <div className="mt-2 rounded-xl glass-sub border-white/12 p-3 space-y-2">
          {checkRan && (
            <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
              {checkIssues.length === 0 ? (
                <div className="flex items-center gap-2 text-emerald-300 text-xs py-1">
                  <CheckCircle size={14} />
                  {t('editor.chartCheckNoIssue')}
                </div>
              ) : (
                <>
                  <div className="text-[11px] text-amber-200 font-bold">
                    {t('editor.chartCheckIssueCount', { n: checkIssues.length })}
                  </div>
                  {checkIssues.map((issue, idx) => (
                    <button
                      key={idx}
                      onClick={() => onJumpToIssue(issue)}
                      className="w-full text-left rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 p-2 transition cursor-pointer"
                    >
                      <div className="text-[10px] font-bold text-amber-300">{issue.cat}</div>
                      <div className="text-[11px] text-white/80 font-mono">{issue.detail}</div>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
          <button
            onClick={onClose}
            className="w-full py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/70 text-xs transition"
          >
            {t('editor.chartCheckClose')}
          </button>
        </div>
      )}
    </>
  );
};

export const OffsetRecheckPanel: React.FC<{
  offsetIssues: OffsetIssue[];
  onSeekAndSelect: (beat: number, noteId: string) => void;
  onApplyFix: (issue: OffsetIssue, mode: 'keep' | 'clamp') => void;
  onClose: () => void;
}> = ({ offsetIssues, onSeekAndSelect, onApplyFix, onClose }) => {
  const { t } = useI18n();
  return (
    <div className="mt-2 rounded-xl glass-sub border-pink-400/25 p-3 space-y-2">
      <div className="text-[11px] text-pink-200 font-bold">
        {t('editor.offsetRecheckTitle', { n: offsetIssues.length })}
      </div>
      <div className="text-[9px] text-white/40 leading-snug">
        {t('editor.offsetRecheckHint')}
      </div>
      <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
        {offsetIssues.map((it, idx) => (
          <div key={idx} className="rounded-lg bg-white/5 border border-white/10 p-2 space-y-1">
            <button
              onClick={() => onSeekAndSelect(it.beat, it.noteId)}
              className="w-full text-left cursor-pointer"
            >
              <div className="text-[10px] font-bold text-pink-300">
                {it.nodeIdx === 0 ? t('editor.checkTypeNote') : t('editor.nodeN', { n: it.nodeIdx })}
                {' '}{it.noteId}
              </div>
              <div className="text-[11px] text-white/80 font-mono">
                x={it.landing.x.toFixed(2)}, y={it.landing.y.toFixed(2)}
              </div>
            </button>
            <div className="flex gap-1">
              <button
                onClick={() => onApplyFix(it, 'keep')}
                disabled={!it.keepBase}
                className="flex-1 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-cyan-200 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t('editor.offsetFixKeep')}
              </button>
              <button
                onClick={() => onApplyFix(it, 'clamp')}
                className="flex-1 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-cyan-200 transition cursor-pointer"
              >
                {t('editor.offsetFixClamp')}
              </button>
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={onClose}
        className="w-full py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/70 text-xs transition"
      >
        {t('editor.chartCheckClose')}
      </button>
    </div>
  );
};
