import { useMemo } from 'react';
import type { AtuaFaction, RedactedHandSlot } from '../engine/types';
import { getCardBackDataUrl } from '../scene';
import type { LanguageMode } from './i18n';

interface EnemyHandRowProps {
  redactedHand: RedactedHandSlot[];
  enemyFaction: AtuaFaction;
  lang: LanguageMode;
}

const FACTION_CLASS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: 'tane',
  TANGAROA: 'tangaroa',
  TAWHIRIMATEA: 'tawhirimatea',
  TUMATAUENGA: 'tumatauenga',
  WHIRO: 'whiro',
};

/**
 * Symmetric PvP Fog-of-War Enemy Hand Row.
 * Renders strictly face-down carved Te Ao Māori card backs tinted with `enemyFaction`'s Atua rim.
 * ZERO enemy card IDs, portraits, names, stats, or Wait Timers are exposed anywhere in DOM.
 */
export function EnemyHandRow({ redactedHand, enemyFaction, lang }: EnemyHandRowProps) {
  const cardBackUrl = useMemo(() => getCardBackDataUrl(enemyFaction), [enemyFaction]);
  const facKey = FACTION_CLASS[enemyFaction];
  const count = redactedHand.length;
  if (count === 0) return null;

  const mid = (count - 1) / 2;

  return (
    <div
      className={`enemy-hand-row faction-${facKey}`}
      data-testid="enemy-hand-row"
      data-enemy-faction={enemyFaction}
      aria-label={
        lang === 'MI'
          ? `Ringa hoariri (${count} kāri huna)`
          : `Opponent hand (${count} hidden cards)`
      }
    >
      {redactedHand.map((slot) => {
        const offset = slot.slotIndex - mid;
        const rotDeg = offset * 4.5;
        const arcY = Math.abs(offset) * 3;
        return (
          <div
            key={slot.slotIndex}
            className={`enemy-hand-card faction-${facKey}`}
            data-testid={`enemy-hand-card-${slot.slotIndex}`}
            aria-label="Opponent hidden card"
            style={{
              transform: `translateY(${arcY}px) rotate(${rotDeg}deg)`,
            }}
          >
            <img src={cardBackUrl} alt="" draggable={false} />
          </div>
        );
      })}
    </div>
  );
}
