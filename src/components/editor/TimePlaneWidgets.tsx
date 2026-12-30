import { useI18n } from '../../i18n';
import { timePlaneStore, useTimePlane } from '../../stores/timePlaneStore';
import { beatGuideStore, useBeatGuide } from '../../stores/beatGuideStore';

export function BeatGuideToggle() {
  const { t } = useI18n();
  const bg = useBeatGuide();
  return (
    <div>
      <label
        className="flex items-center gap-1.5 text-[11px] text-white/70 cursor-pointer pt-1"
        title={t('editor.beatGuideHint')}
      >
        <input
          type="checkbox"
          checked={bg.enabled}
          onChange={() => beatGuideStore.setEnabled(!bg.enabled)}
          className="accent-cyan-400"
        />
        {t('editor.beatGuide')}
      </label>
    </div>
  );
}

export function TimePlaneToggle() {
  const { t } = useI18n();
  const tp = useTimePlane();
  return (
    <div>
      <label
        className="flex items-center gap-1.5 text-[11px] text-white/70 cursor-pointer pt-1"
        title={t('editor.timePlaneHint')}
      >
        <input
          type="checkbox"
          checked={tp.enabled}
          onChange={() => timePlaneStore.setEnabled(!tp.enabled)}
          className="accent-cyan-400"
        />
        {t('editor.timePlaneMode')}
      </label>
    </div>
  );
}

export function TimePlaneResetToggle() {
  const { t } = useI18n();
  const tp = useTimePlane();
  return (
    <div>
      <label
        className="flex items-center gap-1.5 text-[11px] text-white/70 cursor-pointer pt-1"
        title={t('editor.timePlaneResetHint')}
      >
        <input
          type="checkbox"
          checked={tp.resetAfterPlace}
          onChange={() => timePlaneStore.setResetAfterPlace(!tp.resetAfterPlace)}
          className="accent-cyan-400"
        />
        {t('editor.timePlaneResetAfterPlace')}
      </label>
    </div>
  );
}

export function TimePlaneOverlay() {
  const { t } = useI18n();
  const tp = useTimePlane();
  if (!tp.enabled) return null;

  const beat = tp.previewBeat;
  const delta = beat !== null ? beat - tp.refBeat : 0;
  return (
    <>
      {beat !== null && tp.labelX !== null && tp.labelY !== null && (
        <div
          className="absolute z-40 pointer-events-none select-none h-6 flex items-center"
          style={{ left: tp.labelX, top: tp.labelY, transform: 'translate(-100%, -100%)' }}
        >
          <span className="glass-panel rounded-md px-1.5 py-0.5 text-[11px] font-mono text-cyan-200 whitespace-nowrap">
            {t('editor.beat')} {beat.toFixed(2)}
            {Math.abs(delta) >= 0.005 && (
              <span className="text-white/55">
                {' '}
                ({delta > 0 ? '+' : ''}
                {delta.toFixed(2)})
              </span>
            )}
          </span>
        </div>
      )}
      {tp.beat !== null && tp.handleX !== null && tp.handleY !== null && (
        <button
          type="button"
          onClick={() => timePlaneStore.setBeat(null)}
          title={t('editor.timePlaneClear')}
          className="glass-btn absolute z-40 w-6 h-6 rounded-full text-white/85 text-sm leading-none flex items-center justify-center cursor-pointer pointer-events-auto"
          style={{ left: tp.handleX, top: tp.handleY, transform: 'translate(-100%, -100%)' }}
        >
          ×
        </button>
      )}
    </>
  );
}
