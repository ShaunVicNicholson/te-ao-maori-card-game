import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from './catalog';
import {
  cloneMatchState,
  countFriendlyFactionUnits,
  getHeroState,
  getLaneTerrain,
  getLaneUnit,
  getOppositeSide,
  isCounterFaction,
} from './combatMath';
import {
  applyWeroChoice,
  createMatch,
  deploySingleCard,
  resolveTurn,
  stepDrawAndTick,
  stepRestackLeft,
} from './engine';
import {
  MAX_LANES,
  type AutoPlayAction,
  type CardCatalog,
  MatchConfig,
  MatchEndReason,
  MatchState,
  MatchWinner,
  Side,
  WeroAction,
} from './types';

function getHand(state: MatchState, side: Side) {
  return side === 'PLAYER' ? state.playerHand : state.enemyHand;
}

/**
 * Heuristic Wero choice for Player 2:
 * - Prefers Measured Response on the highest-value opening card with wait >= 2 (Wait 4/6 cards
 *   that genuinely gain -1 tempo since Wait-2 cards already start at 1 and tick ready on Turn 2).
 * - Falls back to Fierce Challenge (+25 Mana & Lane 1 terrain) if all opening cards are wait <= 1.
 */
export function chooseWeroResponse(
  state: MatchState,
  side: Side,
  catalog: CardCatalog = DEFAULT_CATALOG
): WeroAction {
  const hand = getHand(state, side);
  let bestIdx = -1;
  let bestScore = -1;

  for (let i = 0; i < hand.length; i++) {
    const entry = hand[i];
    if (entry.currentWait >= 2) {
      const def = getCardDefinition(entry.cardId, catalog);
      const score = def.baseAtk + def.baseHp / 4 + def.rarity * 50 - entry.currentWait * 10;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }

  if (bestIdx !== -1) {
    return { type: 'MEASURED_RESPONSE', handIndex: bestIdx };
  }
  return { type: 'FIERCE_CHALLENGE' };
}

/**
 * Heuristic deployment ordering for ready (0-Wait) cards in Hand.
 */
export function chooseDeployOrder(
  state: MatchState,
  side: Side,
  catalog: CardCatalog = DEFAULT_CATALOG
): number[] {
  const hand = getHand(state, side);
  const oppSide = getOppositeSide(side);
  const heroDef = getHeroDefinition(getHeroState(state, side).definitionId, catalog);
  const ready: Array<{ handIndex: number; cardId: string; score: number }> = [];

  const existingVacant = state.lanes.findIndex((l) =>
    side === 'PLAYER' ? l.playerSide === null : l.enemySide === null
  );
  const nextLane =
    existingVacant !== -1 ? existingVacant : state.lanes.length < MAX_LANES ? state.lanes.length : 0;
  const currentFactionCount = countFriendlyFactionUnits(state, side, heroDef.faction, catalog);

  for (let i = 0; i < hand.length; i++) {
    const entry = hand[i];
    if (entry.currentWait > 0) continue;

    const def = getCardDefinition(entry.cardId, catalog);
    let score = def.baseAtk * 0.5 + def.baseHp * 0.25 + def.rarity * 40;

    const oppUnit = getLaneUnit(state, oppSide, nextLane);
    const oppTerrain = getLaneTerrain(state, oppSide, nextLane);

    if (oppTerrain !== 'NEUTRAL' && isCounterFaction(def.traits[0], oppTerrain)) {
      score += 220;
    }
    if (def.skills.some((s) => s.effectType === 'MAKUTU_SEAL') && oppUnit) {
      score += 180;
    }
    if (def.skills.some((s) => s.trigger === 'ON_DEPLOY' && s.effectType === 'BARRIER' && s.target === 'ALL_ALLIES')) {
      score += 160;
    }
    if (def.skills.some((s) => s.trigger === 'ON_DEPLOY' && s.effectType === 'HASTEN')) {
      score += 110;
    }
    if (def.traits.includes(heroDef.faction) && (currentFactionCount === 1 || currentFactionCount === 2)) {
      score += 90;
    }

    ready.push({ handIndex: i, cardId: entry.cardId, score });
  }

  ready.sort((a, b) => b.score - a.score || a.handIndex - b.handIndex);
  return ready.map((r) => r.handIndex);
}

/**
 * Pure deterministic Auto-Play planner for activeSide's DEPLOY phase.
 * Reuses `chooseDeployOrder` on a cloned simulation snapshot so returned `handIndex`
 * values stay valid when dispatched sequentially and input `state` is never mutated.
 */
export function computeAutoPlayActions(
  state: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG
): AutoPlayAction[] {
  if (state.winner || state.activePhase !== 'DEPLOY') {
    return [];
  }

  const actions: AutoPlayAction[] = [];
  let sim = cloneMatchState(state);
  const side = sim.activeSide;

  for (let i = 0; i < MAX_LANES; i++) {
    const unitCount = sim.lanes.filter((lane) =>
      side === 'PLAYER' ? lane.playerSide !== null : lane.enemySide !== null
    ).length;
    if (unitCount >= MAX_LANES) break;

    const order = chooseDeployOrder(sim, side, catalog);
    if (order.length === 0) break;

    const handIndex = order[0];
    actions.push({ type: 'DEPLOY_CARD', handIndex });
    sim = deploySingleCard(sim, side, handIndex, catalog).state;
  }

  actions.push({ type: 'END_DEPLOY' });
  return actions;
}

export interface SimulatedMatchResult {
  state: MatchState;
  winner: MatchWinner;
  endReason: MatchEndReason;
  rounds: number;
  turns: number;
}

/**
 * Runs a complete Stage 1 alternating-turn match end-to-end using deterministic heuristic AI.
 */
export function simulateMatch(
  config: MatchConfig,
  catalog: CardCatalog = DEFAULT_CATALOG
): SimulatedMatchResult {
  let state = createMatch(config, catalog);

  if (state.activePhase === 'WERO') {
    const secondPlayer: Side = (state.firstPlayer ?? 'PLAYER') === 'PLAYER' ? 'ENEMY' : 'PLAYER';
    const weroChoice = chooseWeroResponse(state, secondPlayer, catalog);
    state = applyWeroChoice(state, weroChoice, catalog);
  }

  while (!state.winner && state.turnNumber <= 60) {
    const side = state.activeSide;
    const previewState = stepDrawAndTick(stepRestackLeft(state, catalog), catalog);
    const indices = chooseDeployOrder(previewState, side, catalog);
    const turnInput =
      side === 'PLAYER'
        ? { playerDeployIndices: indices }
        : { enemyDeployIndices: indices };
    state = resolveTurn(state, turnInput, catalog);
  }

  return {
    state,
    winner: state.winner ?? 'DRAW',
    endReason: state.endReason ?? 'SUDDEN_DEATH_TIMEOUT',
    rounds: state.roundNumber,
    turns: state.turnNumber,
  };
}
