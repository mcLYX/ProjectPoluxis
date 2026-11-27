import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { ChartMetadata, EasingType, EventData, EventType } from '../../types/game';
import { beatToSecondsMultiBpm, secondsToBeatMultiBpm } from '../../utils/beatTime';
import { EASING_TYPES, SCALAR_EASING_TYPES } from '../../utils/easing';
import { TEXT_SAFETY_SCENES } from '../../utils/textSafety';
import { useI18n } from '../../i18n';
import { GlassDropdown } from '../GlassDropdown';
import { SafeTextInput } from '../SafeTextInput';
import { NumField } from './EditorControls';

export interface EventRowProps {
  event: EventData;
  bpm?: number;
  offset?: number;
  bpmlist?: ChartMetadata['bpmlist'];
  onSeek: () => void;
  onUpdate: (updates: Partial<EventData>) => void;
  onDelete: () => void;
}

export const EventRow: React.FC<EventRowProps> = ({ event, bpm = 140, offset = 0, bpmlist, onSeek, onUpdate, onDelete }) => {
  const [expanded, setExpanded] = useState(false);
  const { t } = useI18n();

  const secToBeats = (sec: number): number => {
    if (!(sec > 0)) return 0;
    const b0 = event.beat ?? 0;
    const t0 = beatToSecondsMultiBpm(b0, bpm, offset, bpmlist);
    const raw = secondsToBeatMultiBpm(t0 + sec, bpm, offset, bpmlist) - b0;
    return Math.round(raw * 1e6) / 1e6 || 0;
  };
  const beatsToSec = (beats: number): number => {
    if (!(beats > 0)) return 0;
    const b0 = event.beat ?? 0;
    const t0 = beatToSecondsMultiBpm(b0, bpm, offset, bpmlist);
    const s = beatToSecondsMultiBpm(b0 + beats, bpm, offset, bpmlist) - t0;
    return s > 0 ? s : 0;
  };

  const typeLabel: Record<EventType, string> = {
    speed_change: t('editor.evt.speed'),
    text_display: t('editor.evt.text'),
    note_color_change: t('editor.evt.noteColor'),
    bg_change: t('editor.evt.bg'),
    offset_change: t('editor.evt.offset'),
  };

  const typeColor: Record<EventType, { border: string; text: string }> = {
    speed_change: { border: 'border-purple-400/40', text: 'text-purple-300 hover:text-purple-200' },
    text_display: { border: 'border-amber-400/40', text: 'text-amber-300 hover:text-amber-200' },
    note_color_change: { border: 'border-cyan-400/40', text: 'text-cyan-300 hover:text-cyan-200' },
    bg_change: { border: 'border-cyan-400/40', text: 'text-cyan-300 hover:text-emerald-200' },
    offset_change: { border: 'border-pink-400/40', text: 'text-pink-300 hover:text-pink-200' },
  };

  const color = typeColor[event.eventType];

  return (
    <div className={`glass-sub rounded border ${color.border} overflow-hidden`}>
      <div className="flex items-center gap-1.5 px-2 py-1">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="text-[10px] text-white/50 hover:text-white w-4 text-center"
        >
          {expanded ? '−' : '+'}
        </button>
        <button
          onClick={onSeek}
          className={`text-[10px] font-mono ${color.text} flex-1 text-left truncate`}
          title={t('editor.jumpToBeat')}
        >
          B{(event.beat ?? 0).toFixed(2)} · {typeLabel[event.eventType]}
        </button>
        <button
          onClick={onDelete}
          className="text-[10px] text-red-400 hover:text-red-300"
          title={t('editor.deleteEvent')}
        >
          <X size={12} />
        </button>
      </div>
      {expanded && (
        <div className="px-2 pb-2 space-y-1.5 border-t border-white/10">
          {event.eventType === 'offset_change' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fieldBeat')}</label>
                <NumField
                  value={event.beat}
                  placeholder="0"
                  step="0.25"
                  onCommit={(v) => onUpdate({ beat: v ?? 0 })}
                  className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldTransDuration')}
                </label>
                <NumField
                  value={event.duration ?? 0}
                  placeholder="0"
                  step="any"
                  min={0}
                  onCommit={(v) => onUpdate({ duration: Math.max(0, v ?? 0) })}
                  className="w-full glass-input border border-white/12 rounded px-2 py-1 text-pink-200 text-xs font-mono"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="text-[10px] text-white/50 block mb-0.5">{t('editor.fieldBeat')}</label>
              <NumField
                value={event.beat}
                placeholder="0"
                step="0.25"
                onCommit={(v) => onUpdate({ beat: v ?? 0 })}
                className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
              />
            </div>
          )}
          {event.eventType === 'speed_change' && (
            <>
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldSpeed')}
                </label>
                <NumField
                  value={event.speed}
                  placeholder="1"
                  step="any"
                  onCommit={(v) => onUpdate({ speed: v ?? undefined })}
                  className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldSpeedTrans')}
                  </label>
                  <NumField
                    value={secToBeats(event.duration ?? 0)}
                    placeholder="0"
                    step="any"
                    min={0}
                    onCommit={(v) => onUpdate({ duration: beatsToSec(Math.max(0, v ?? 0)) })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-purple-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldEasing')}
                  </label>
                  <GlassDropdown<EasingType>
                    value={event.easing ?? 'linear'}
                    options={SCALAR_EASING_TYPES.map((es) => ({ value: es, label: es }))}
                    onChange={(v) => onUpdate({ easing: v })}
                  />
                </div>
              </div>
              <p className="text-[9px] text-white/40 leading-snug">{t('editor.speedTransHint')}</p>
            </>
          )}
          {event.eventType === 'text_display' && (
            <>
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldText')}
                </label>
                <SafeTextInput
                  type="text"
                  value={event.text ?? ''}
                  scene={TEXT_SAFETY_SCENES.eventText}
                  label={t('editor.fieldText')}
                  onChange={(v) => onUpdate({ text: v })}
                  className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldDuration')}
                </label>
                <NumField
                  value={
                    event.textDuration == null
                      ? undefined
                      : secToBeats(event.textDuration)
                  }
                  placeholder="4"
                  step="0.5"
                  min={0}
                  onCommit={(v) =>
                    onUpdate({
                      textDuration: v == null ? undefined : beatsToSec(Math.max(0, v)),
                    })
                  }
                  className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldX')}
                  </label>
                  <NumField
                    value={event.x}
                    placeholder="0"
                    step="any"
                    onCommit={(v) => onUpdate({ x: v ?? undefined })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldY')}
                  </label>
                  <NumField
                    value={event.y}
                    placeholder="-0.33"
                    step="any"
                    onCommit={(v) => onUpdate({ y: v ?? undefined })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldFontSize')}
                  </label>
                  <NumField
                    value={event.fontSize}
                    placeholder="36"
                    step="2"
                    min={8}
                    max={120}
                    onCommit={(v) => onUpdate({ fontSize: v ?? undefined })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldTextColor')}
                  </label>
                  <input
                    type="color"
                    value={event.color || '#ffffff'}
                    onChange={(e) => onUpdate({ color: e.target.value })}
                    className="w-full h-7 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            </>
          )}
          {event.eventType === 'note_color_change' && (
            <div>
              <label className="text-[10px] text-white/50 block mb-0.5">
                {t('editor.fieldNoteColor')}
              </label>
              <input
                type="color"
                value={event.noteColor || '#00f0ff'}
                onChange={(e) => onUpdate({ noteColor: e.target.value })}
                className="w-full h-7 bg-transparent cursor-pointer"
              />
            </div>
          )}
          {event.eventType === 'bg_change' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldBgStart')}
                </label>
                <input
                  type="color"
                  value={event.gradientStart || '#050c1e'}
                  onChange={(e) => onUpdate({ gradientStart: e.target.value })}
                  className="w-full h-7 bg-transparent cursor-pointer"
                />
              </div>
              <div>
                <label className="text-[10px] text-white/50 block mb-0.5">
                  {t('editor.fieldBgEnd')}
                </label>
                <input
                  type="color"
                  value={event.gradientEnd || '#1b072c'}
                  onChange={(e) => onUpdate({ gradientEnd: e.target.value })}
                  className="w-full h-7 bg-transparent cursor-pointer"
                />
              </div>
            </div>
          )}
          {event.eventType === 'offset_change' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldOffsetX')}
                  </label>
                  <NumField
                    value={event.offsetX ?? 0}
                    placeholder="0"
                    step="any"
                    onCommit={(v) => onUpdate({ offsetX: v ?? 0 })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-pink-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldOffsetY')}
                  </label>
                  <NumField
                    value={event.offsetY ?? 0}
                    placeholder="0"
                    step="any"
                    onCommit={(v) => onUpdate({ offsetY: v ?? 0 })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-pink-200 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldOffsetAngle')}
                  </label>
                  <NumField
                    value={event.angle ?? 0}
                    placeholder="0"
                    step="any"
                    onCommit={(v) => onUpdate({ angle: v ?? 0 })}
                    className="w-full glass-input border border-white/12 rounded px-2 py-1 text-pink-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-0.5">
                    {t('editor.fieldEasing')}
                  </label>
                  <GlassDropdown<EasingType>
                    value={event.easing ?? 'linear'}
                    options={EASING_TYPES.map((es) => ({ value: es, label: es }))}
                    onChange={(v) => onUpdate({ easing: v })}
                  />
                </div>
              </div>
              <p className="text-[9px] text-white/40 leading-snug">{t('editor.offsetHint')}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
};
