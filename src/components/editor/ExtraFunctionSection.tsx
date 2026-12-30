import React from 'react';
import { useI18n } from '../../i18n';
import { useEditorExtras, editorExtrasStore } from '../../stores/editorExtrasStore';
import { useBeatGuide, beatGuideStore } from '../../stores/beatGuideStore';
import { NumField } from './EditorControls';

/**
 * 编辑器「额外功能」面板：全部为仅编辑器本地设置，不写入谱面。
 * - 打击音：编辑器预览播放时音符经过判定面播放对应打击音。
 * - 节拍线：节拍平面线框的开关 / 透明度 / 粗细（与视图面板里的节拍辅助线共用状态）。
 * - 放置网格：白色网格透明度 / X、Y 方向分割数，并作为放置/拖动的吸附网格。
 */
export const ExtraFunctionSectionBody: React.FC = () => {
  const { t } = useI18n();
  const extras = useEditorExtras();
  const bg = useBeatGuide();
  return (
    <div className="p-3 space-y-3 border-t border-white/10">
      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span className="min-w-0">
          <span className="text-[11px] text-white/85 font-bold block">
            {t('editor.extraFunction.hitSound')}
          </span>
          <span className="text-[10px] text-white/40 block">
            {t('editor.extraFunction.hitSoundHint')}
          </span>
        </span>
        <input
          type="checkbox"
          checked={extras.hitSoundEnabled}
          onChange={(e) => editorExtrasStore.setHitSoundEnabled(e.target.checked)}
          className="accent-cyan-400 w-4 h-4 shrink-0 cursor-pointer"
        />
      </label>

      <div className="border-t border-white/10 pt-3 space-y-2">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="min-w-0">
            <span className="text-[11px] text-white/85 font-bold block">
              {t('editor.extraFunction.beatLines')}
            </span>
            <span className="text-[10px] text-white/40 block">
              {t('editor.extraFunction.beatLinesHint')}
            </span>
          </span>
          <input
            type="checkbox"
            checked={bg.enabled}
            onChange={(e) => beatGuideStore.setEnabled(e.target.checked)}
            className="accent-cyan-400 w-4 h-4 shrink-0 cursor-pointer"
          />
        </label>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">
            {t('editor.extraFunction.beatLineOpacity')} · {Math.round(bg.opacity * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={bg.opacity}
            onChange={(e) => beatGuideStore.setOpacity(parseFloat(e.target.value) || 0)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        </div>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">
            {t('editor.extraFunction.beatLineWidth')}
          </label>
          <NumField
            value={bg.lineWidth}
            min={1}
            max={8}
            step={1}
            onCommit={(v) => beatGuideStore.setLineWidth(v ?? 2)}
            className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 font-mono"
          />
        </div>
      </div>

      <div className="border-t border-white/10 pt-3 space-y-2">
        <p className="text-[10px] text-white/40">{t('editor.extraFunction.gridHint')}</p>
        <div>
          <label className="text-[10px] text-white/50 block mb-0.5">
            {t('editor.extraFunction.gridOpacity')} · {Math.round(extras.gridOpacity * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={extras.gridOpacity}
            onChange={(e) => editorExtrasStore.setGridOpacity(parseFloat(e.target.value) || 0)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-white/50 block mb-1">
              {t('editor.extraFunction.gridXDiv')}
            </label>
            <NumField
              value={extras.gridXDiv}
              min={1}
              max={48}
              step={1}
              onCommit={(v) => editorExtrasStore.setGridXDiv(v ?? 16)}
              className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] text-white/50 block mb-1">
              {t('editor.extraFunction.gridYDiv')}
            </label>
            <NumField
              value={extras.gridYDiv}
              min={1}
              max={32}
              step={1}
              onCommit={(v) => editorExtrasStore.setGridYDiv(v ?? 10)}
              className="w-full glass-input border border-white/12 rounded px-2 py-1 text-cyan-200 font-mono"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
