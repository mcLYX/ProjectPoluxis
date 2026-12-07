import React from 'react';
import { createPortal } from 'react-dom';
import { BoxSelect, Compass, Copy, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { editorLayoutStore, useEditorLayout } from '../../stores/editorLayoutStore';
import type {
  ChartData,
  LayerData,
  NoteData,
  SlideNodeData,
  TriggerAction,
} from '../../types/game';
import { EASING_TYPES } from '../../utils/easing';
import { TEXT_SAFETY_SCENES } from '../../utils/textSafety';
import type { BatchOp, SelectedUnit } from '../../utils/batchOps';
import { useI18n } from '../../i18n';
import { GlassDropdown } from '../GlassDropdown';
import { SafeTextInput } from '../SafeTextInput';
import { AngleEasingRow, NumField } from './EditorControls';

export type BatchAction =
  | 'ChangeType'
  | 'MakeChain'
  | 'SplitChain'
  | 'Fill'
  | 'Flip'
  | 'UseRule'
  | 'MoveLayer';

export type BatchParam =
  | 'Tap'
  | 'Touch'
  | 'Slide'
  | 'linear'
  | 'sine-in'
  | 'sine-out'
  | 'sine-io'
  | 'X'
  | 'Y'
  | 'XY'
  | 'None'
  | (string & {});

export type MarqueeMode = 'normal' | 'add' | 'subtract' | 'intersect';

export const DEFAULT_BATCH_PARAM: Record<BatchAction, BatchParam> = {
  ChangeType: 'Tap',
  MakeChain: 'None',
  SplitChain: 'None',
  Fill: 'linear',
  Flip: 'X',
  UseRule: 'None',
  MoveLayer: '',
};

export function resolveBatchOp(action: BatchAction, param: BatchParam): BatchOp {
  if (action === 'ChangeType') {
    return param === 'Touch' ? 'ToTouch' : param === 'Slide' ? 'ToSlide' : 'ToTap';
  }
  if (action === 'Fill') return 'Fill';
  if (action === 'Flip') return param === 'Y' ? 'FlipY' : param === 'XY' ? 'FlipXY' : 'FlipX';
  if (action === 'MakeChain') return 'MkChain';
  if (action === 'SplitChain') return 'SplitChain';
  if (action === 'MoveLayer') return 'MoveToLayer';
  return 'UseRule';
}

export type TriggerEvt = Exclude<TriggerAction, { ref: string }>;

export interface NoteChainPanelProps {
  chart: ChartData;
  selectedNote: NoteData;
  selectedNoteId: string | null;
  panelPos: { x: number; y: number };
  onPanelPointerDown: (e: React.PointerEvent) => void;
  chainPropsOpen: boolean;
  setChainPropsOpen: (v: boolean) => void;
  setChainPanelOpen: (v: boolean) => void;
  layerList: LayerData[];
  coordFrame: 'screen' | 'base';
  setCoordFrame: (v: 'screen' | 'base') => void;
  snapSubdivision: number;
  liveDrag: { id: string; x: number; y: number; beat?: number } | null;
  toFrameX: (b: number, layerId: string | undefined, beat: number, by?: number) => number;
  toFrameY: (b: number, layerId: string | undefined, beat: number, bx?: number) => number;
  toBaseX: (v: number, layerId: string | undefined, beat: number, curScreenY?: number) => number;
  toBaseY: (v: number, layerId: string | undefined, beat: number, curScreenX?: number) => number;
  cycleType: () => void;
  handleModifySelected: (patch: Partial<NoteData>) => void;
  handleDeleteSelected: () => void;
  handleRemoveHeadNode: () => void;
  handleNodeClick: (subId: string, beat: number) => void;
  handlePatchSlideNode: (childIdx: number, patch: Partial<SlideNodeData>) => void;
  handleRemoveSlideNode: (childIdx: number) => void;
  handleAddSlideNode: () => void;
  triggerEventOf: (n: NoteData | undefined, kind: 'hit' | 'miss') => TriggerEvt | undefined;
  setTriggerEvent: (kind: 'hit' | 'miss', evt: TriggerEvt | undefined) => void;
}

export const NoteChainPanel: React.FC<NoteChainPanelProps> = ({
  chart,
  selectedNote,
  selectedNoteId,
  panelPos,
  onPanelPointerDown,
  chainPropsOpen,
  setChainPropsOpen,
  setChainPanelOpen,
  layerList,
  coordFrame,
  setCoordFrame,
  snapSubdivision,
  liveDrag,
  toFrameX,
  toFrameY,
  toBaseX,
  toBaseY,
  cycleType,
  handleModifySelected,
  handleDeleteSelected,
  handleRemoveHeadNode,
  handleNodeClick,
  handlePatchSlideNode,
  handleRemoveSlideNode,
  handleAddSlideNode,
  triggerEventOf,
  setTriggerEvent,
}) => {
  const { t } = useI18n();
  useEditorLayout();
  const zIndex = editorLayoutStore.getZIndex('panel:chain');
  return createPortal(
    <div
      className="glass-panel-strong fixed pointer-events-auto border-cyan-400/40 rounded-2xl p-4 text-white font-rajdhani w-[26rem] max-h-[50vh] overflow-y-auto select-none"
      style={{
        transform: `translate(${panelPos.x}px, ${panelPos.y}px)`,
        left: '24rem',
        top: '1rem',
        zIndex,
      }}
      onPointerDownCapture={() => editorLayoutStore.bringToFront('panel:chain')}
    >
      <div className="flex items-center justify-between mb-3 border-b border-cyan-500/20 pb-2">
        <div className="flex items-center gap-2">
          <div
            onPointerDown={onPanelPointerDown}
            className="w-5 h-5 flex items-center justify-center text-cyan-400/50 hover:text-cyan-400 active:text-cyan-300 cursor-grab active:cursor-grabbing mr-1 select-none shrink-0 animate-pulse"
            style={{ touchAction: 'none' }}
            title={t('editor.dragPanel')}
          >
            <Compass size={14} />
          </div>
          <span
            className={
              selectedNote.type === 'touch'
                ? 'w-3 h-3 border-2 border-cyan-300 rounded-full block'
                : selectedNote.type === 'slide'
                  ? 'w-3 h-3 border-2 border-cyan-300 rotate-45 block'
                  : 'w-3 h-3 border-2 border-cyan-300 block'
            }
          />
          <span className="font-bold text-sm text-cyan-300 font-orbitron">
            {t('editor.noteChain')}
          </span>
          <span className="text-[10px] text-white/50 font-mono">#{selectedNote.id}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={cycleType}
            title={t('editor.cycleType')}
            className="flex items-center gap-1 rounded overflow-hidden border border-cyan-400/40 bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer hover:bg-cyan-500/35 transition"
          >
            <RefreshCw size={11} />
            {selectedNote.type === 'tap'
              ? '■ Tap'
              : selectedNote.type === 'touch'
                ? '● Touch'
                : '◆ Slide'}
          </button>
          <input
            type="color"
            value={selectedNote.color || chart.metadata.noteColor || '#00f0ff'}
            onChange={(e) => handleModifySelected({ color: e.target.value })}
            className="w-6 h-6 bg-transparent cursor-pointer rounded border border-cyan-400/40"
            title={t('editor.setChainColor')}
            onDoubleClick={() => handleModifySelected({ color: undefined })}
          />
          <button
            onClick={handleDeleteSelected}
            className="p-1.5 rounded-lg bg-red-950/60 border border-red-500/40 text-red-300 hover:bg-red-800 hover:text-white transition cursor-pointer"
            title={t('editor.deleteChain')}
          >
            <Trash2 size={14} />
          </button>
          <button
            onClick={() => setChainPanelOpen(false)}
            className="p-1 text-white/50 hover:text-white"
            title={t('editor.backToNoteToolbar')}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="mb-1.5 rounded-lg glass-sub border-white/10">
        <button
          onClick={() => setChainPropsOpen(!chainPropsOpen)}
          className="w-full flex items-center justify-between px-2 py-1.5 text-[10px] text-white/60 hover:text-white/90 transition cursor-pointer"
        >
          <span>{t('editor.chainProps')}</span>
          <span className="text-cyan-300/80">{chainPropsOpen ? '−' : '+'}</span>
        </button>
        {chainPropsOpen && (
          <div className="p-2 pt-0 space-y-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-white/50 w-16 shrink-0">
                {t('editor.authenticity')}
              </span>
              {(['real', 'fake', 'noScore'] as const).map((v) => {
                const cur = selectedNote.fake ? 'fake' : selectedNote.noScore ? 'noScore' : 'real';
                const on = cur === v;
                const label =
                  v === 'real'
                    ? t('editor.note.real')
                    : v === 'fake'
                      ? t('editor.note.fake')
                      : t('editor.note.noScore');
                return (
                  <button
                    key={v}
                    onClick={() =>
                      handleModifySelected(
                        v === 'real'
                          ? { fake: false, noScore: false }
                          : v === 'fake'
                            ? { fake: true, noScore: true }
                            : { fake: false, noScore: true },
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[10px] border transition cursor-pointer ${
                      on
                        ? 'bg-white/20 border-white/50 text-white'
                        : 'bg-transparent border-white/20 text-white/40 hover:text-white/70'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-white/50 w-16 shrink-0">
                {t('editor.layer.moveTo')}
              </span>
              <GlassDropdown<string>
                value={selectedNote.layerId ?? ''}
                options={[
                  { value: '', label: t('editor.layer.defaultRoot') },
                  ...layerList.map((l) => ({ value: l.id, label: l.name || l.id })),
                ]}
                onChange={(v) => handleModifySelected({ layerId: v || undefined })}
                className="flex-1 min-w-0"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-white/50 w-16 shrink-0">
                {t('editor.coordFrame')}
              </span>
              <GlassDropdown<'screen' | 'base'>
                value={coordFrame}
                options={[
                  { value: 'screen', label: t('editor.coordScreen') },
                  { value: 'base', label: t('editor.coordBase') },
                ]}
                onChange={setCoordFrame}
                className="flex-1 min-w-0"
              />
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-white/50">{t('editor.note.trigger')}</div>
              {(['hit', 'miss'] as const).map((kind) => {
                const evt = triggerEventOf(selectedNote, kind);
                const type = evt?.eventType ?? '';
                const setType = (v: string) => {
                  if (!v) return setTriggerEvent(kind, undefined);
                  if (v === 'text_display')
                    return setTriggerEvent(kind, {
                      eventType: 'text_display',
                      text: evt?.text ?? 'Text',
                    });
                  if (v === 'note_color_change')
                    return setTriggerEvent(kind, {
                      eventType: 'note_color_change',
                      noteColor: evt?.noteColor ?? '#ff2df7',
                    });
                  return setTriggerEvent(kind, {
                    eventType: 'bg_change',
                    gradientStart: evt?.gradientStart ?? '#050c1e',
                    gradientEnd: evt?.gradientEnd ?? '#2d0a3e',
                  });
                };
                return (
                  <div key={kind} className="flex items-center gap-1.5">
                    <span className="text-[10px] text-white/50 w-8 shrink-0">
                      {kind === 'hit' ? t('editor.triggerOnHit') : t('editor.triggerOnMiss')}
                    </span>
                    <GlassDropdown<string>
                      value={type}
                      options={[
                        { value: '', label: t('editor.triggerNone') },
                        { value: 'text_display', label: t('editor.evt.text') },
                        { value: 'note_color_change', label: t('editor.evt.noteColor') },
                        { value: 'bg_change', label: t('editor.evt.bg') },
                      ]}
                      onChange={setType}
                    />
                    {type === 'text_display' && (
                      <SafeTextInput
                        type="text"
                        value={evt?.text ?? ''}
                        scene={TEXT_SAFETY_SCENES.triggerText}
                        label={t('editor.fieldText')}
                        onChange={(v) =>
                          setTriggerEvent(kind, { eventType: 'text_display', text: v })
                        }
                        className="flex-1 min-w-0 glass-input border border-white/12 rounded px-1 py-0.5 text-[10px]"
                      />
                    )}
                    {type === 'note_color_change' && (
                      <input
                        type="color"
                        value={evt?.noteColor ?? '#ff2df7'}
                        onChange={(e) =>
                          setTriggerEvent(kind, {
                            eventType: 'note_color_change',
                            noteColor: e.target.value,
                          })
                        }
                        className="w-6 h-5 bg-transparent cursor-pointer rounded border border-white/20"
                      />
                    )}
                    {type === 'bg_change' && (
                      <>
                        <input
                          type="color"
                          value={evt?.gradientStart ?? '#050c1e'}
                          onChange={(e) =>
                            setTriggerEvent(kind, {
                              eventType: 'bg_change',
                              gradientStart: e.target.value,
                              gradientEnd: evt?.gradientEnd ?? '#2d0a3e',
                            })
                          }
                          className="w-6 h-5 bg-transparent cursor-pointer rounded border border-white/20"
                        />
                        <input
                          type="color"
                          value={evt?.gradientEnd ?? '#2d0a3e'}
                          onChange={(e) =>
                            setTriggerEvent(kind, {
                              eventType: 'bg_change',
                              gradientStart: evt?.gradientStart ?? '#050c1e',
                              gradientEnd: e.target.value,
                            })
                          }
                          className="w-6 h-5 bg-transparent cursor-pointer rounded border border-white/20"
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div
        key={`head-${selectedNote.id}`}
        onClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.tagName === 'INPUT' || el.tagName === 'BUTTON') return;
          handleNodeClick(selectedNote.id, selectedNote.beat);
        }}
        className={`grid grid-cols-12 gap-1.5 items-center p-2 rounded-lg mb-1.5 text-xs font-mono ${
          selectedNoteId === selectedNote.id
            ? 'bg-cyan-500/15 border border-cyan-400/50'
            : 'glass-sub border-white/10'
        }`}
      >
        <span className="col-span-2 text-white/70">{t('editor.headNode')}</span>
        <NumField
          value={
            liveDrag && liveDrag.id === selectedNote.id && liveDrag.beat !== undefined
              ? liveDrag.beat
              : selectedNote.beat
          }
          onCommit={(v) => handleModifySelected({ beat: v ?? 0 })}
          step={snapSubdivision}
          placeholder="0"
          className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
        />
        <NumField
          value={toFrameX(
            liveDrag && liveDrag.id === selectedNote.id ? liveDrag.x : selectedNote.x,
            selectedNote.layerId,
            selectedNote.beat,
            liveDrag && liveDrag.id === selectedNote.id ? liveDrag.y : selectedNote.y,
          )}
          onCommit={(v) => {
            const bx = liveDrag && liveDrag.id === selectedNote.id ? liveDrag.x : selectedNote.x;
            const by = liveDrag && liveDrag.id === selectedNote.id ? liveDrag.y : selectedNote.y;
            const sy = toFrameY(by, selectedNote.layerId, selectedNote.beat, bx);
            handleModifySelected(
              coordFrame === 'screen'
                ? {
                    x: toBaseX(v ?? 0, selectedNote.layerId, selectedNote.beat, sy),
                    y: toBaseY(sy, selectedNote.layerId, selectedNote.beat, v ?? 0),
                  }
                : { x: toBaseX(v ?? 0, selectedNote.layerId, selectedNote.beat) },
            );
          }}
          step={0.1}
          {...(coordFrame === 'screen' ? { min: -2.4, max: 2.4 } : {})}
          placeholder="0"
          className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
        />
        <NumField
          value={toFrameY(
            liveDrag && liveDrag.id === selectedNote.id ? liveDrag.y : selectedNote.y,
            selectedNote.layerId,
            selectedNote.beat,
            liveDrag && liveDrag.id === selectedNote.id ? liveDrag.x : selectedNote.x,
          )}
          onCommit={(v) => {
            const bx = liveDrag && liveDrag.id === selectedNote.id ? liveDrag.x : selectedNote.x;
            const by = liveDrag && liveDrag.id === selectedNote.id ? liveDrag.y : selectedNote.y;
            const sx = toFrameX(bx, selectedNote.layerId, selectedNote.beat, by);
            handleModifySelected(
              coordFrame === 'screen'
                ? {
                    x: toBaseX(sx, selectedNote.layerId, selectedNote.beat, v ?? 0),
                    y: toBaseY(v ?? 0, selectedNote.layerId, selectedNote.beat, sx),
                  }
                : { y: toBaseY(v ?? 0, selectedNote.layerId, selectedNote.beat) },
            );
          }}
          step={0.1}
          {...(coordFrame === 'screen' ? { min: -1.5, max: 1.5 } : {})}
          placeholder="0"
          className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
        />
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleRemoveHeadNode();
          }}
          className="col-span-1 flex justify-center text-red-400 hover:text-red-300 cursor-pointer"
          title={t('editor.deleteHeadNode')}
        >
          <Trash2 size={13} />
        </button>
        {selectedNoteId === selectedNote.id && (
          <AngleEasingRow
            labelAngle={t('editor.angle')}
            labelEasing={t('editor.easing')}
            angle={selectedNote.angle ?? null}
            easing={selectedNote.easing ?? 'default'}
            onAngle={(v) => handleModifySelected({ angle: v ?? undefined })}
            onEasing={(v) => handleModifySelected({ easing: v === 'default' ? undefined : v })}
          />
        )}
      </div>

      {(selectedNote.nodes ?? []).map((sn, i) => {
        const cl = liveDrag && liveDrag.id === `${selectedNote.id}#${i + 1}` ? liveDrag : null;
        return (
          <div
            key={`child-${selectedNote.id}-${i}`}
            onClick={(e) => {
              const el = e.target as HTMLElement;
              if (el.tagName === 'INPUT' || el.tagName === 'BUTTON') return;
              handleNodeClick(`${selectedNote.id}#${i + 1}`, sn.beat);
            }}
            className={`grid grid-cols-12 gap-1.5 items-center p-2 rounded-lg mb-1.5 text-xs font-mono ${
              selectedNoteId === `${selectedNote.id}#${i + 1}`
                ? 'bg-cyan-500/15 border border-cyan-400/50'
                : 'glass-sub border-white/10'
            }`}
          >
            <span className="col-span-2 text-white/70">{t('editor.nodeN', { n: i + 1 })}</span>
            <NumField
              value={cl && cl.beat !== undefined ? cl.beat : sn.beat}
              onCommit={(v) => handlePatchSlideNode(i, { beat: v ?? 0 })}
              step={snapSubdivision}
              placeholder="0"
              className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
            />
            <NumField
              value={toFrameX(cl ? cl.x : sn.x, selectedNote.layerId, sn.beat, cl ? cl.y : sn.y)}
              onCommit={(v) => {
                const bx = cl ? cl.x : sn.x;
                const by = cl ? cl.y : sn.y;
                const sy = toFrameY(by, selectedNote.layerId, sn.beat, bx);
                handlePatchSlideNode(
                  i,
                  coordFrame === 'screen'
                    ? {
                        x: toBaseX(v ?? 0, selectedNote.layerId, sn.beat, sy),
                        y: toBaseY(sy, selectedNote.layerId, sn.beat, v ?? 0),
                      }
                    : { x: toBaseX(v ?? 0, selectedNote.layerId, sn.beat) },
                );
              }}
              step={0.1}
              {...(coordFrame === 'screen' ? { min: -2.4, max: 2.4 } : {})}
              placeholder="0"
              className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
            />
            <NumField
              value={toFrameY(cl ? cl.y : sn.y, selectedNote.layerId, sn.beat, cl ? cl.x : sn.x)}
              onCommit={(v) => {
                const bx = cl ? cl.x : sn.x;
                const by = cl ? cl.y : sn.y;
                const sx = toFrameX(bx, selectedNote.layerId, sn.beat, by);
                handlePatchSlideNode(
                  i,
                  coordFrame === 'screen'
                    ? {
                        x: toBaseX(sx, selectedNote.layerId, sn.beat, v ?? 0),
                        y: toBaseY(v ?? 0, selectedNote.layerId, sn.beat, sx),
                      }
                    : { y: toBaseY(v ?? 0, selectedNote.layerId, sn.beat) },
                );
              }}
              step={0.1}
              {...(coordFrame === 'screen' ? { min: -1.5, max: 1.5 } : {})}
              placeholder="0"
              className="col-span-3 glass-input border border-white/12 rounded px-1.5 py-0.5 text-cyan-300 w-full placeholder:text-white/25"
            />
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleRemoveSlideNode(i);
              }}
              className="col-span-1 flex justify-center text-red-400 hover:text-red-300 cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
            {selectedNoteId === `${selectedNote.id}#${i + 1}` && (
              <AngleEasingRow
                labelAngle={t('editor.angle')}
                labelEasing={t('editor.easing')}
                angle={sn.angle ?? null}
                easing={sn.easing ?? 'default'}
                onAngle={(v) => handlePatchSlideNode(i, { angle: v ?? undefined })}
                onEasing={(v) =>
                  handlePatchSlideNode(i, { easing: v === 'default' ? undefined : v })
                }
              />
            )}
          </div>
        );
      })}

      <div className="grid grid-cols-12 gap-1.5 text-[10px] text-white/40 font-mono px-2 mb-2">
        <span className="col-span-2" />
        <span className="col-span-3">Beat</span>
        <span className="col-span-3">
          X·{coordFrame === 'screen' ? t('editor.coordScreen') : t('editor.coordBase')}
        </span>
        <span className="col-span-3">
          Y·{coordFrame === 'screen' ? t('editor.coordScreen') : t('editor.coordBase')}
        </span>
        <span className="col-span-1" />
      </div>

      <button
        onClick={handleAddSlideNode}
        className="w-full py-1.5 rounded-lg border-2 border-dashed border-cyan-500/40 hover:bg-cyan-500/10 text-cyan-300 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1"
      >
        <Plus size={13} /> {t('editor.appendNode')}
      </button>
    </div>,
    document.body,
  );
};

export interface BatchEditPanelProps {
  chart: ChartData;
  viewMode: '3d' | '2d';
  panelPos: { x: number; y: number };
  onPanelPointerDown: (e: React.PointerEvent) => void;
  selectedUnits: SelectedUnit[];
  batchAction: BatchAction;
  setBatchAction: (a: BatchAction) => void;
  batchParam: BatchParam;
  setBatchParam: (p: BatchParam) => void;
  deleteArmed: boolean;
  marqueeMode: MarqueeMode;
  onSelectNotes: (ids: string[] | null) => void;
  onSetMarqueeMode: (mode: MarqueeMode) => void;
  applyBatchOp: (op: BatchOp, targetLayerId?: string, easing?: string) => void;
  handlePanelBatchDelete: () => void;
}

export const BatchEditPanel: React.FC<BatchEditPanelProps> = ({
  chart,
  viewMode,
  panelPos,
  onPanelPointerDown,
  selectedUnits,
  batchAction,
  setBatchAction,
  batchParam,
  setBatchParam,
  deleteArmed,
  marqueeMode,
  onSelectNotes,
  onSetMarqueeMode,
  applyBatchOp,
  handlePanelBatchDelete,
}) => {
  const { t } = useI18n();
  const batchActionOptions: Array<{ value: BatchAction; label: string }> = [
    { value: 'ChangeType', label: t('editor.batchActChangeType') },
    { value: 'MakeChain', label: t('editor.opMkChain') },
    { value: 'SplitChain', label: t('editor.opSplitChain') },
    { value: 'Fill', label: t('editor.batchActFill') },
    { value: 'Flip', label: t('editor.batchActFlip') },
    { value: 'MoveLayer', label: t('editor.batchActMoveLayer') },
    { value: 'UseRule', label: t('editor.opUseRule') },
  ];
  const layerParamOptions: Array<{ value: BatchParam; label: string }> = [
    { value: '', label: t('editor.layer.defaultRoot') },
    ...(chart.layers ?? []).map((l) => ({ value: l.id as BatchParam, label: l.name || l.id })),
  ];
  const batchParamOptions: Record<BatchAction, Array<{ value: BatchParam; label: string }>> = {
    ChangeType: [
      { value: 'Tap', label: 'Tap' },
      { value: 'Touch', label: 'Touch' },
      { value: 'Slide', label: 'Slide' },
    ],
    MakeChain: [],
    SplitChain: [],
    Fill: EASING_TYPES.map((e) => ({ value: e as BatchParam, label: e })),
    Flip: [
      { value: 'X', label: 'X' },
      { value: 'Y', label: 'Y' },
      { value: 'XY', label: t('editor.batchParamXY') },
    ],
    MoveLayer: layerParamOptions,
    UseRule: [],
  };
  const params = batchParamOptions[batchAction];
  const effectiveParam = params.some((p) => p.value === batchParam)
    ? batchParam
    : (params[0]?.value ?? 'None');
  const marqueeOptions: Array<{ value: MarqueeMode; label: string }> = [
    { value: 'normal', label: t('editor.mmNormal') },
    { value: 'add', label: t('editor.mmAdd') },
    { value: 'subtract', label: t('editor.mmSubtract') },
    { value: 'intersect', label: t('editor.mmIntersect') },
  ];

  useEditorLayout();
  const zIndex = editorLayoutStore.getZIndex('panel:batch');
  return createPortal(
    <div
      className="glass-panel-strong fixed pointer-events-auto border-amber-400/40 rounded-2xl p-4 text-white font-rajdhani w-[24rem] select-none"
      style={{
        transform: `translate(${panelPos.x}px, ${panelPos.y}px)`,
        left: '24rem',
        top: '1rem',
        zIndex,
      }}
      onPointerDownCapture={() => editorLayoutStore.bringToFront('panel:batch')}
    >
      <div className="flex items-center justify-between mb-3 border-b border-amber-500/20 pb-2">
        <div className="flex items-center gap-2">
          <div
            onPointerDown={onPanelPointerDown}
            className="w-5 h-5 flex items-center justify-center text-amber-400/50 hover:text-amber-400 active:text-amber-300 cursor-grab active:cursor-grabbing mr-1 select-none shrink-0 animate-pulse"
            style={{ touchAction: 'none' }}
            title={t('editor.dragPanel')}
          >
            <Compass size={14} />
          </div>
          <BoxSelect size={14} className="text-amber-300" />
          <span className="font-bold text-sm text-amber-300 font-orbitron">
            {t('editor.batchEdit')}
          </span>
          <span className="text-[10px] text-white/50 font-mono">
            {t('editor.batchSelected', { n: selectedUnits.length })}
          </span>
        </div>
        <button onClick={() => onSelectNotes(null)} className="p-1 text-white/50 hover:text-white">
          <X size={16} />
        </button>
      </div>

      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1.5 mb-2">
        <span className="text-[10px] text-white/60 font-mono shrink-0">{t('editor.batchOp')}</span>
        <GlassDropdown<BatchAction>
          value={batchAction}
          options={batchActionOptions}
          onChange={(v) => {
            setBatchAction(v);
            setBatchParam(DEFAULT_BATCH_PARAM[v]);
          }}
          className="min-w-0"
          accent="amber"
        />
        <span className="text-[10px] text-white/60 font-mono shrink-0">
          {t('editor.batchParam')}
        </span>
        {params.length > 0 ? (
          <GlassDropdown<BatchParam>
            value={effectiveParam}
            options={params}
            onChange={setBatchParam}
            className="min-w-0"
            accent="amber"
          />
        ) : (
          <span className="min-w-0 text-center text-[11px] text-white/30">—</span>
        )}
        <button
          onClick={() =>
            applyBatchOp(
              resolveBatchOp(batchAction, effectiveParam),
              batchAction === 'MoveLayer' ? String(effectiveParam) : undefined,
              batchAction === 'Fill' ? String(effectiveParam) : undefined,
            )
          }
          disabled={selectedUnits.length < 1}
          className="shrink-0 px-3 py-1 rounded-lg border border-amber-400/40 bg-amber-500/20 text-amber-200 font-bold text-[11px] hover:bg-amber-500/35 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {t('editor.execute')}
        </button>
      </div>

      <div className="flex items-center gap-2 mb-2">
        <button
          onClick={() => applyBatchOp('Clone')}
          disabled={selectedUnits.length < 1}
          className="flex-1 py-1 rounded-lg glass-btn border-emerald-400/40 text-emerald-300 hover:text-emerald-200 flex items-center justify-center gap-1.5 font-bold transition cursor-pointer text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
          title={t('editor.cloneTitle')}
        >
          <Copy size={12} /> {t('editor.clone')}
        </button>
        <button
          onClick={handlePanelBatchDelete}
          disabled={selectedUnits.length < 1}
          className={`flex-1 py-1 rounded-lg glass-btn flex items-center justify-center gap-1.5 font-bold transition text-[11px] disabled:opacity-40 disabled:cursor-not-allowed ${
            deleteArmed
              ? 'border-red-400/70 bg-red-500/30 text-red-100'
              : 'border-red-400/40 text-red-300 hover:text-red-200'
          }`}
          title={t('editor.deleteNote')}
        >
          <Trash2 size={12} /> {deleteArmed ? t('editor.confirmQ') : t('editor.delete')}
        </button>
      </div>

      {viewMode === '2d' && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-white/60 font-mono shrink-0">
            {t('editor.marqueeMode')}
          </span>
          <GlassDropdown
            value={marqueeMode}
            options={marqueeOptions}
            onChange={(m) => onSetMarqueeMode(m)}
            className="flex-1"
            accent="amber"
          />
        </div>
      )}
    </div>,
    document.body,
  );
};
