import { cloneMatchState } from './combatMath';
import type { MatchState, RedactedHandSlot, SanitizedMatchState, Side } from './types';

/**
 * Pure open-hand tactical visibility selector.
 * Returns a deep-cloned view tailored for `viewerSide`:
 * - BOTH `playerHand` and `enemyHand` remain intact face-up (`{ cardId, currentWait }`)
 *   for open-hand tactical visibility (anticipating deploys, Delays, and Forced Discards).
 * - Un-drawn draw piles (`playerDeck` and `enemyDeck`) are BOTH redacted to `'HIDDEN'`
 *   entries (preserving `.length` so stack height and deck counts render accurately
 *   without leaking un-drawn card order).
 * - `CARD_DRAWN` events retain `cardId` for both sides so draw-and-flip animations
 *   reveal the card face as it lands in the 5-slot Hand Dock.
 * Never mutates the authoritative input `state`.
 */
export function getSanitizedMatchStateForPlayer(
  state: MatchState,
  viewerSide: Side
): SanitizedMatchState {
  const cloned = cloneMatchState(state);
  const opponentHandCount =
    viewerSide === 'PLAYER' ? cloned.enemyHand.length : cloned.playerHand.length;

  const redactedOpponentHand: RedactedHandSlot[] = Array.from(
    { length: opponentHandCount },
    (_, slotIndex) => ({
      hidden: true,
      slotIndex,
    })
  );

  // Open-hand visibility: keep BOTH hands intact face-up; keep BOTH un-drawn decks hidden
  cloned.enemyHandCount = cloned.enemyHand.length;
  cloned.playerDeck = cloned.playerDeck.map(() => 'HIDDEN');
  cloned.enemyDeck = cloned.enemyDeck.map(() => 'HIDDEN');

  return {
    ...cloned,
    viewerSide,
    opponentHandCount,
    redactedOpponentHand,
  };
}
