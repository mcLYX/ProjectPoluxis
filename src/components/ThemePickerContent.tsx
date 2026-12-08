import React from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';
import { BG_THEMES, setBgTheme, useBgTheme } from '../stores/themeStore';
import { useQuality } from '../stores/qualityStore';

const THEME_GROUPS: ReadonlyArray<{
  id: (typeof BG_THEMES)[number]['group'];
  labelKey: string;
}> = [
  { id: 'default', labelKey: 'settings.theme.group.default' },
  { id: 'neon-cyberspace', labelKey: 'settings.theme.group.neonCyberspace' },
  { id: 'nebula-drift', labelKey: 'settings.theme.group.nebulaDrift' },
  { id: 'cinder-to-crystal', labelKey: 'settings.theme.group.cinderToCrystal' },
];

export const ThemePickerContent: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useI18n();
  const quality = useQuality();
  const selectedThemeId = useBgTheme();

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-4'}>
      <section className={compact ? 'space-y-2' : 'space-y-3'}>
        {!compact && (
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <Sparkles size={16} /> {t('settings.theme.title')}
          </div>
        )}
        {!quality.customDynamicBackground && (
          <div
            className={`flex items-start gap-2 rounded-lg border border-amber-300/30 bg-amber-300/10 text-amber-200 leading-relaxed ${
              compact ? 'px-2.5 py-1.5 text-[10px]' : 'px-3 py-2 text-[11px]'
            }`}
          >
            <AlertTriangle size={compact ? 12 : 14} className="mt-px shrink-0" />
            <span>{t('settings.theme.dynamicBackgroundOffWarning')}</span>
          </div>
        )}
        {THEME_GROUPS.map((grp) => {
          const items = BG_THEMES.filter((th) => th.group === grp.id);
          if (items.length === 0) return null;
          return (
            <div key={grp.id} className="space-y-1.5">
              <div
                className={`font-semibold uppercase tracking-wider text-white/45 px-0.5 ${
                  compact ? 'text-[10px]' : 'text-[11px]'
                }`}
              >
                {t(grp.labelKey)}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {items.map((theme) => {
                  const isSelected = selectedThemeId === theme.id;
                  const [c1, c2] = theme.swatch;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setBgTheme(theme.id)}
                      className={`flex items-center gap-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
                      } ${
                        isSelected
                          ? 'border-cyan-400 bg-cyan-400/12 shadow-md shadow-cyan-500/20'
                          : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div
                        className={`flex shrink-0 items-center justify-center rounded-lg border border-white/15 ${
                          compact ? 'h-7 w-7' : 'h-8 w-8'
                        }`}
                        style={{
                          background: `linear-gradient(135deg, ${c1}55 0%, ${c2}55 100%)`,
                          boxShadow: isSelected ? `0 0 12px ${c1}55` : undefined,
                        }}
                      >
                        <Sparkles size={compact ? 13 : 15} style={{ color: c1 }} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-slate-100">
                          {t(theme.nameKey)}
                        </div>
                        <div
                          className={`line-clamp-2 leading-snug text-slate-400 ${
                            compact ? 'text-[10px]' : 'text-[11px]'
                          }`}
                          title={t(theme.descKey)}
                        >
                          {t(theme.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className={`text-white/50 leading-relaxed ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
          {t('settings.theme.hint')}
        </p>
      </section>
    </div>
  );
};
