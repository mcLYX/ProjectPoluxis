import React, { useEffect, useState } from 'react';
import type { GameStats } from '../types/game';
import { calcBadgeFromStats } from '../utils/scoreStore';
import { TUTORIAL_DEFINITION } from './tutorialDefinition';
import { TypewriterText } from './TypewriterText';
import { useI18n } from '../i18n';

interface TutorialOutroProps {
  stats: GameStats;
  onDone: () => void;
}

/**
 * Inline tutorial ending. This intentionally has no dialog/backdrop: the normal
 * SongSelect result card is revealed only after the text has been read.
 */
export const TutorialOutro: React.FC<TutorialOutroProps> = ({ stats, onDone }) => {
  const [textDone, setTextDone] = useState(false);
  const { t } = useI18n();
  const sentenced = stats.sPerfectCount + stats.perfectCount + stats.goodCount + stats.missCount;
  const complete = stats.totalNotes > 0 && sentenced >= stats.totalNotes;
  const passed = complete && stats.score >= 6_000_000;
  const badge = calcBadgeFromStats(stats);
  const ending =
    !passed
      ? TUTORIAL_DEFINITION.endings.failed
      : badge === 'AP+'
        ? TUTORIAL_DEFINITION.endings.apPlus
        : stats.rank === 'EX+'
          ? TUTORIAL_DEFINITION.endings.exPlus
          : TUTORIAL_DEFINITION.endings.normal;

  useEffect(() => {
    if (!textDone) return;
    const timer = window.setTimeout(onDone, TUTORIAL_DEFINITION.outro.delayMs);
    return () => window.clearTimeout(timer);
  }, [textDone, onDone]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[65] flex items-center justify-center px-6">
      <div className="max-w-2xl text-center font-rajdhani">
        <TypewriterText
          text={t(ending)}
          speed={TUTORIAL_DEFINITION.outro.typeSpeed}
          holdMs={TUTORIAL_DEFINITION.outro.holdMs}
          onDone={() => setTextDone(true)}
          className="block text-[clamp(1rem,2.3vw,1.4rem)] font-bold leading-relaxed text-white/95 [text-shadow:0_2px_12px_rgba(0,0,0,0.95)]"
        />
        <div className="mt-5 flex justify-center gap-6 font-mono text-[10px] text-white/45">
          <span>SCORE {stats.score.toLocaleString()}</span>
          <span>RANK {stats.rank}</span>
          <span>ACC {stats.accuracy.toFixed(2)}%</span>
        </div>
      </div>
    </div>
  );
};
