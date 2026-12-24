import { cloneMatchState } from './combatMath';
import type { MatchState, RedactedHandSlot, SanitizedMatchState, Side } from './types';

/**
 * Pure symmetric fog-of-war selector.
 * Returns a deep-cloned view tailored for `viewerSide`:
 * - Viewer's own Hand remains intact face-up.
 * - Opponent's Hand is strictly redacted to opaque `{ hidden: true, slotIndex }` slots
 *   with ZERO `cardId`, art, stats, or Wait Timers exposed.
 * - Opponent's remaining Deck entries are replaced with `'HIDDEN'` (preserving `.length`
 *   so 3D deck stack height renders accurately without leaking draw order).
 * - Opponent `CARD_DRAWN` entries in `eventLog` have `cardId` stripped.
 * Never mutates the authoritative input `state`.
 */
export function getSanitizedMatchStateForPlayer(
  state: MatchState,
  viewerSide: Side
): SanitizedMatchState {
  const cloned = cloneMatchState(state);
  const opponentSide: Side = viewerSide === 'PLAYER' ? 'ENEMY' : 'PLAYER';
  const opponentHandCount =
    viewerSide === 'PLAYER' ? cloned.enemyHand.length : cloned.playerHand.length;

  const redactedOpponentHand: RedactedHandSlot[] = Array.from(
    { length: opponentHandCount },
    (_, slotIndex) => ({
      hidden: true,
      slotIndex,
    })
  );

  if (viewerSide === 'PLAYER') {
    cloned.enemyHand = [];
    cloned.enemyHandCount = opponentHandCount;
    cloned.enemyDeck = cloned.enemyDeck.map(() => 'HIDDEN');
  } else {
    cloned.playerHand = [];
    cloned.enemyHandCount = cloned.enemyHand.length;
    cloned.playerDeck = cloned.playerDeck.map(() => 'HIDDEN');
  }

  if (cloned.eventLog) {
    cloned.eventLog = cloned.eventLog.map((ev) => {
      if (ev.type === 'CARD_DRAWN' && ev.payload.side === opponentSide) {
        const { cardId: _redacted, ...rest } = ev.payload;
        return { type: 'CARD_DRAWN', payload: rest };
      }
      return ev;
    });
  }

  return {
    ...cloned,
    viewerSide,
    opponentHandCount,
    redactedOpponentHand,
  };
}
