import { useMemo, useRef, useState } from 'react';
import { DEFAULT_CATALOG, getBoardFramingMetrics, getCardDefinition } from '../engine';
import type { AtuaFaction, CardDefinition, KillBorderTier, MatchState } from '../engine/types';
import { getCardBackDataUrl, getCardPortraitDataUrl } from '../scene';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { MythicCardMedia } from './MythicCardMedia';

export interface DeckPulseState {
  position: 'TOP' | 'BOTTOM';
  ts: number;
}

interface HandDockProps {
  matchState: MatchState;
  playerFaction: AtuaFaction;
  deckLabel: string;
  isGraveyardSealed: boolean;
  sealFlashTimestamp?: number;
  deckPulse?: DeckPulseState | null;
  lang: LanguageMode;
  disabled: boolean;
  cardKillBorders?: Record<string, KillBorderTier>;
  onDeployCard: (handIndex: number) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onOpenGraveyard?: () => void;
  onDraggingChange: (dragging: boolean) => void;
}

interface DragState {
  handIndex: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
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
 * Bottom Player Mirrored 5-Slot Hand Dock:
 *   [ TE PŪRANGA (Deck) ] — [ 5 Fixed Player Hand Slots ] — [ TE PŌ • PILE (Graveyard) ]
 */
export function HandDock({
  matchState,
  playerFaction,
  deckLabel,
  isGraveyardSealed,
  sealFlashTimestamp,
  deckPulse,
  lang,
  disabled,
  cardKillBorders,
  onDeployCard,
  onInspectCard,
  onOpenGraveyard,
  onDraggingChange,
}: HandDockProps) {
  const s = UI_STRINGS[lang];
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tilts, setTilts] = useState<Record<number, { rx: number; ry: number }>>({});
  const pointerIdRef = useRef<number | null>(null);

  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const canDeployPhase = !disabled && matchState.activeSide === 'PLAYER' && metrics.canDeployAnyCard;
  const readyCount = matchState.playerHand.filter((h) => h.currentWait === 0).length;
  const firstReadyIdx = canDeployPhase
    ? matchState.playerHand.findIndex((h) => h.currentWait === 0)
    : -1;

  const facKey = FACTION_CLASS[playerFaction];
  const cardBackUrl = useMemo(() => getCardBackDataUrl(playerFaction), [playerFaction]);

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const h of matchState.playerHand) {
      if (!map[h.cardId]) {
        map[h.cardId] = getCardPortraitDataUrl(getCardDefinition(h.cardId, DEFAULT_CATALOG));
      }
    }
    return map;
  }, [matchState.playerHand]);

  const topGraveyardId =
    matchState.playerGraveyard.length > 0
      ? matchState.playerGraveyard[matchState.playerGraveyard.length - 1]
      : null;
  const topGraveyardPortrait = useMemo(() => {
    if (!topGraveyardId) return null;
    try {
      return getCardPortraitDataUrl(getCardDefinition(topGraveyardId, DEFAULT_CATALOG));
    } catch {
      return null;
    }
  }, [topGraveyardId]);

  const stackDepth = Math.min(4, Math.max(0, Math.ceil(matchState.playerDeck.length / 2)));
  const isSealFlashing = Boolean(
    sealFlashTimestamp && performance.now() - sealFlashTimestamp < 600
  );
  const deckPulseClass =
    deckPulse && performance.now() - deckPulse.ts < 900
      ? deckPulse.position === 'TOP'
        ? 'pulse-deck-top'
        : 'pulse-deck-bottom'
      : '';

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number, isReady: boolean) => {
    if (!canDeployPhase || !isReady) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerIdRef.current = e.pointerId;
    setDrag({
      handIndex,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    });
    onDraggingChange(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilts((prev) => ({
      ...prev,
      [handIndex]: { rx: -ny * 14, ry: nx * 16 },
    }));

    if (drag && drag.handIndex === handIndex && pointerIdRef.current === e.pointerId) {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      setDrag({
        ...drag,
        x: e.clientX,
        y: e.clientY,
        moved: drag.moved || dist > 10,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number) => {
    if (!drag || drag.handIndex !== handIndex) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const draggedUpOntoBoard = e.clientY < window.innerHeight * 0.72;
    const wasTap = !drag.moved;

    setDrag(null);
    pointerIdRef.current = null;
    onDraggingChange(false);

    if (canDeployPhase && (draggedUpOntoBoard || wasTap)) {
      onDeployCard(handIndex);
    }
  };

  const handlePointerCancel = () => {
    setDrag(null);
    pointerIdRef.current = null;
    onDraggingChange(false);
  };

  return (
    <section
      className={`hand-dock mirrored-dock bottom-dock faction-${facKey}`}
      aria-label="Player Hand Dock"
      data-tutorial-target="player-hand-dock"
    >
      <div className="hand-hint">
        {readyCount > 0 && canDeployPhase ? s.dragHint : s.noUnitsReady}
      </div>

      <div className="dock-row-7">
        {/* Left Flanking Deck Pile: TE PŪRANGA */}
        <div
          className={`dock-pile dock-deck-pile faction-${facKey} ${deckPulseClass} ${
            matchState.playerDeck.length === 0 ? 'is-empty' : ''
          }`}
          data-testid="player-deck-pile"
          data-deck-faction={playerFaction}
          aria-label={`${deckLabel}: ${matchState.playerDeck.length} cards remaining`}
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
            {matchState.playerDeck.length > 0 ? (
              <img src={cardBackUrl} alt="" className="dock-pile-img" draggable={false} />
            ) : (
              <div className="dock-pile-empty-glyph">◇</div>
            )}
          </div>
          <span className="dock-pile-nameplate">{deckLabel}</span>
          <span className="dock-pile-count" data-testid="player-deck-count">
            {matchState.playerDeck.length}
          </span>
        </div>

        <span
          className={`dock-zone-divider faction-${facKey}`}
          data-testid="player-dock-divider-left"
          aria-hidden="true"
        />

        {/* Center 5 Fixed Player Hand Slots */}
        <div className="hand-cards dock-slots-5" data-testid="player-hand-slots">
          {Array.from({ length: MAX_HAND_SLOTS }).map((_, idx) => {
            const entry = matchState.playerHand[idx];
            if (!entry) {
              return (
                <div
                  key={`empty_${idx}`}
                  className="dock-slot-frame is-empty"
                  data-testid={`player-hand-slot-empty-${idx}`}
                  aria-hidden="true"
                >
                  <span className="hand-slot-diamond">◇</span>
                </div>
              );
            }

            const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
            const isReady = entry.currentWait === 0;
            const isDragging = drag?.handIndex === idx;
            const tilt = tilts[idx] ?? { rx: 0, ry: 0 };
            const dx = isDragging ? drag.x - drag.startX : 0;
            const dy = isDragging ? drag.y - drag.startY : 0;
            const killBorder = cardKillBorders?.[entry.cardId] ?? 'NONE';
            const isPlayable = isReady && canDeployPhase;
            const baseLift = isPlayable ? -8 : 0;
            const factionKey = def.traits[0].toLowerCase();

            return (
              <div key={`slot_${idx}`} className="dock-slot-frame is-occupied">
                <button
                  type="button"
                  className={`hand-card hand-faction-${factionKey} kill-border-${killBorder} ${
                    def.rarity === 5 ? 'is-mythic5' : ''
                  } ${isPlayable ? 'is-ready' : 'is-waiting'} ${isDragging ? 'is-dragging' : ''}`}
                  style={{
                    transform: isDragging
                      ? `translate(${dx}px, ${dy}px) scale(1.08) rotateY(${tilt.ry}deg)`
                      : `translateY(${baseLift}px) perspective(600px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                  }}
                  onPointerDown={(e) => handlePointerDown(e, idx, isReady)}
                  onPointerMove={(e) => handlePointerMove(e, idx)}
                  onPointerUp={(e) => {
                    if (isReady && canDeployPhase) {
                      handlePointerUp(e, idx);
                    } else {
                      onInspectCard?.(def);
                    }
                  }}
                  onPointerCancel={handlePointerCancel}
                  onPointerLeave={() => setTilts((prev) => ({ ...prev, [idx]: { rx: 0, ry: 0 } }))}
                  aria-label={`${def.name} (${isReady ? s.ready : `${s.wait} ${entry.currentWait}`})`}
                  data-testid={`hand-card-${idx}`}
                  data-tutorial-target={idx === firstReadyIdx ? 'ready-hand-card' : undefined}
                >
                  <MythicCardMedia card={def} portraitSrc={portraits[entry.cardId]} />
                  <div className={`wait-badge ${isReady ? 'ready' : ''}`}>
                    {isReady ? s.ready : `${entry.currentWait}`}
                  </div>
                  <span
                    className="hand-inspect-btn"
                    role="button"
                    tabIndex={-1}
                    aria-label={`Inspect ${def.name}`}
                    data-testid={`hand-inspect-${idx}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => {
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
          data-testid="player-dock-divider-right"
          aria-hidden="true"
        />

        {/* Right Flanking Graveyard Pile: TE PŌ • PILE */}
        <button
          type="button"
          className={`dock-pile dock-gy-pile faction-${facKey} ${isGraveyardSealed ? 'is-sealed' : ''} ${
            isSealFlashing ? 'is-seal-flash' : ''
          }`}
          data-testid="player-graveyard-pile"
          data-gy-faction={playerFaction}
          onPointerUp={() => onOpenGraveyard?.()}
          aria-label={`Open Player Graveyard (${matchState.playerGraveyard.length} fallen)`}
        >
          <span className="dock-pile-role dock-role-gy">GY</span>
          <div className="dock-pile-stack">
            {topGraveyardPortrait ? (
              <img src={topGraveyardPortrait} alt="" className="dock-pile-img is-fallen" draggable={false} />
            ) : (
              <div className="dock-pile-empty-glyph">✦</div>
            )}
            {isGraveyardSealed && <div className="dock-gy-chains" aria-hidden="true">🔒</div>}
          </div>
          <span className="dock-pile-nameplate">TE PŌ • PILE</span>
          <span className="dock-pile-badges">
            <span className="dock-pile-count" data-testid="player-gy-count">
              GY {matchState.playerGraveyard.length}
            </span>
            {matchState.playerExiled.length > 0 && (
              <span className="dock-pile-exiled" data-testid="player-exiled-count">
                EX {matchState.playerExiled.length}
              </span>
            )}
          </span>
        </button>
      </div>
    </section>
  );
}
