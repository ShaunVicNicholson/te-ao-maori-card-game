import { useMemo } from 'react';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine';
import type { AtuaFaction, CardDefinition, KillBorderTier } from '../engine/types';
import { getCardBackDataUrl, getCardPortraitDataUrl } from '../scene';
import type { DeckPulseState } from './HandDock';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { MythicCardMedia } from './MythicCardMedia';

interface EnemyHandRowProps {
  enemyHand: Array<{ cardId: string; currentWait: number }>;
  enemyFaction: AtuaFaction;
  enemyDeckCount: number;
  enemyGraveyard: string[];
  enemyExiled: string[];
  enemyDeckLabel: string;
  isGraveyardSealed: boolean;
  sealFlashTimestamp?: number;
  deckPulse?: DeckPulseState | null;
  cardKillBorders?: Record<string, KillBorderTier>;
  lang: LanguageMode;
  onInspectCard?: (card: CardDefinition) => void;
  onOpenGraveyard?: () => void;
}

const FACTION_CLASS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: 'tane',
  TANGAROA: 'tangaroa',
  TAWHIRIMATEA: 'tawhirimatea',
  TUMATAUENGA: 'tumatauenga',
  WHIRO: 'whiro',
};

const MAX_HAND_SLOTS = 5;

/**
 * Top Enemy Mirrored 5-Slot Hand Dock (Open-Hand Tactical Visibility):
 *   [ PŪRANGA HOARIRI (Face-Down Deck) ] | [ 5 Face-Up Enemy Hand Slots ] | [ RAROHENGA (Graveyard) ]
 * Enemy hand cards are fully face-up and inspectable (click / right-click / ⓘ), never draggable.
 * Un-drawn cards on PŪRANGA HOARIRI remain strictly face-down in enemyHero.faction color.
 */
export function EnemyHandRow({
  enemyHand,
  enemyFaction,
  enemyDeckCount,
  enemyGraveyard,
  enemyExiled,
  enemyDeckLabel,
  isGraveyardSealed,
  sealFlashTimestamp,
  deckPulse,
  cardKillBorders,
  lang,
  onInspectCard,
  onOpenGraveyard,
}: EnemyHandRowProps) {
  const s = UI_STRINGS[lang];
  const cardBackUrl = useMemo(() => getCardBackDataUrl(enemyFaction), [enemyFaction]);
  const facKey = FACTION_CLASS[enemyFaction];

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const h of enemyHand) {
      if (!map[h.cardId]) {
        map[h.cardId] = getCardPortraitDataUrl(getCardDefinition(h.cardId, DEFAULT_CATALOG));
      }
    }
    return map;
  }, [enemyHand]);

  const topFallenId = enemyGraveyard.length > 0 ? enemyGraveyard[enemyGraveyard.length - 1] : null;
  const topFallenPortrait = useMemo(() => {
    if (!topFallenId) return null;
    try {
      return getCardPortraitDataUrl(getCardDefinition(topFallenId, DEFAULT_CATALOG));
    } catch {
      return null;
    }
  }, [topFallenId]);

  const stackDepth = Math.min(4, Math.max(0, Math.ceil(enemyDeckCount / 2)));
  const isSealFlashing = Boolean(
    sealFlashTimestamp && performance.now() - sealFlashTimestamp < 600
  );
  const deckPulseClass =
    deckPulse && performance.now() - deckPulse.ts < 900
      ? deckPulse.position === 'TOP'
        ? 'pulse-deck-top'
        : 'pulse-deck-bottom'
      : '';

  return (
    <section
      className={`enemy-hand-row mirrored-dock top-dock faction-${facKey}`}
      data-testid="enemy-hand-row"
      data-enemy-faction={enemyFaction}
      aria-label={
        lang === 'MI'
          ? `Ringa hoariri (${enemyHand.length} kāri)`
          : `Opponent hand (${enemyHand.length} cards)`
      }
    >
      <div className="dock-row-7">
        {/* Left Flanking Enemy Deck Pile: PŪRANGA HOARIRI (strictly face-down) */}
        <div
          className={`dock-pile dock-deck-pile faction-${facKey} ${deckPulseClass} ${
            enemyDeckCount === 0 ? 'is-empty' : ''
          }`}
          data-testid="enemy-deck-pile"
          data-deck-faction={enemyFaction}
          aria-label={`${enemyDeckLabel}: ${enemyDeckCount} cards remaining`}
        >
          <span className="dock-pile-role dock-role-deck">DECK</span>
          <div className="dock-pile-stack">
            {Array.from({ length: stackDepth }).map((_, i) => (
              <span
                key={i}
                className="dock-stack-layer"
                style={{ transform: `translate(${-i * 1.5}px, ${-i * 2}px)` }}
              />
            ))}
            {enemyDeckCount > 0 ? (
              <img src={cardBackUrl} alt="" className="dock-pile-img" draggable={false} />
            ) : (
              <div className="dock-pile-empty-glyph">◇</div>
            )}
          </div>
          <span className="dock-pile-nameplate">{enemyDeckLabel}</span>
          <span className="dock-pile-count" data-testid="enemy-deck-count">
            {enemyDeckCount}
          </span>
        </div>

        <span
          className={`dock-zone-divider faction-${facKey}`}
          data-testid="enemy-dock-divider-left"
          aria-hidden="true"
        />

        {/* Center 5 Fixed Enemy Hand Slots (face-up, inspectable, non-draggable) */}
        <div className="dock-slots-5" data-testid="enemy-hand-slots">
          {Array.from({ length: MAX_HAND_SLOTS }).map((_, idx) => {
            const entry = enemyHand[idx];
            if (!entry) {
              return (
                <div
                  key={`e_empty_${idx}`}
                  className="dock-slot-frame is-empty"
                  data-testid={`enemy-hand-slot-empty-${idx}`}
                  aria-hidden="true"
                >
                  <span className="hand-slot-diamond">◇</span>
                </div>
              );
            }

            const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
            const isReady = entry.currentWait === 0;
            const killBorder = cardKillBorders?.[entry.cardId] ?? 'NONE';
            const factionKey = def.traits[0].toLowerCase();

            return (
              <div key={`e_slot_${idx}`} className="dock-slot-frame is-occupied">
                <button
                  type="button"
                  draggable={false}
                  className={`hand-card enemy-faceup-card hand-faction-${factionKey} kill-border-${killBorder} ${
                    def.rarity === 5 ? 'is-mythic5' : ''
                  } ${isReady ? 'is-enemy-ready' : 'is-waiting'}`}
                  onClick={() => onInspectCard?.(def)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onInspectCard?.(def);
                  }}
                  aria-label={`${def.name} (${isReady ? s.ready : `${s.wait} ${entry.currentWait}`})`}
                  data-testid={`enemy-hand-card-${idx}`}
                  data-card-id={entry.cardId}
                  data-wait={entry.currentWait}
                >
                  <MythicCardMedia card={def} portraitSrc={portraits[entry.cardId]} />
                  <div
                    className={`wait-badge ${isReady ? 'ready' : ''}`}
                    data-testid={`enemy-hand-wait-${idx}`}
                  >
                    {isReady ? s.ready : `${entry.currentWait}`}
                  </div>
                  <span
                    className="hand-inspect-btn"
                    role="button"
                    tabIndex={-1}
                    aria-label={`Inspect ${def.name}`}
                    data-testid={`enemy-hand-inspect-${idx}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectCard?.(def);
                    }}
                  >
                    ⓘ
                  </span>
                  <div className="hand-card-name">
                    {lang === 'MI' ? def.reoName : def.name}
                  </div>
                  <div className="hand-card-stats">
                    <span className="stat-atk">{def.baseAtk}</span>
                    <span className="stat-hp">{def.baseHp}</span>
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        <span
          className={`dock-zone-divider faction-${facKey}`}
          data-testid="enemy-dock-divider-right"
          aria-hidden="true"
        />

        {/* Right Flanking Enemy Graveyard Pile: RAROHENGA */}
        <button
          type="button"
          className={`dock-pile dock-gy-pile faction-${facKey} ${
            isGraveyardSealed ? 'is-sealed' : ''
          } ${isSealFlashing ? 'is-seal-flash' : ''}`}
          data-testid="enemy-graveyard-pile"
          data-gy-faction={enemyFaction}
          onPointerUp={() => onOpenGraveyard?.()}
          aria-label={`Open Enemy Graveyard (${enemyGraveyard.length} fallen)`}
        >
          <span className="dock-pile-role dock-role-gy">GY</span>
          <div className="dock-pile-stack">
            {topFallenPortrait ? (
              <img src={topFallenPortrait} alt="" className="dock-pile-img is-fallen" draggable={false} />
            ) : (
              <div className="dock-pile-empty-glyph">✦</div>
            )}
            {isGraveyardSealed && <div className="dock-gy-chains" aria-hidden="true">🔒</div>}
          </div>
          <span className="dock-pile-nameplate">RAROHENGA</span>
          <span className="dock-pile-badges">
            <span className="dock-pile-count" data-testid="enemy-gy-count">
              GY {enemyGraveyard.length}
            </span>
            {enemyExiled.length > 0 && (
              <span className="dock-pile-exiled" data-testid="enemy-exiled-count">
                EX {enemyExiled.length}
              </span>
            )}
          </span>
        </button>
      </div>
    </section>
  );
}
