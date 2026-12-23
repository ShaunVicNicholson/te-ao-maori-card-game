import { chooseDeployOrder } from './ai';
import { DEFAULT_CATALOG } from './catalog';
import {
  deploySideBatch,
  startInteractiveRound,
  stepDrawAndTick,
  stepHeroPhase,
  stepLaneCombat,
  stepRestackLeft,
  stepVictoryCheck,
} from './engine';
import type {
  CardCatalog,
  EngineEvent,
  EventPlaybackStep,
  MatchState,
  WeroAction,
} from './types';

export type PlayerMatchAction =
  | { type: 'WERO_CHOICE'; choice: WeroAction }
  | { type: 'DEPLOY_CARD'; handIndex: number }
  | { type: 'END_TURN' };

function createRecorder(steps: EventPlaybackStep[]) {
  return (event: EngineEvent, stateAfter: MatchState) => {
    steps.push({
      event,
      stateAfter,
      activeSide: stateAfter.activeSide,
      turnNumber: stateAfter.turnNumber,
    });
  };
}

/**
 * After Wero finishes, if Enemy goes first (firstPlayer === 'ENEMY'), runs Enemy's full
 * alternating Turn 1 sequentially event-by-event, then starts Player's Turn 2 in DEPLOY phase.
 */
export function runOpeningEnemyTurnIfNeeded(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG
): { steps: EventPlaybackStep[]; finalState: MatchState } {
  const steps: EventPlaybackStep[] = [];
  let current = inputState;

  if (current.activeSide === 'ENEMY' && !current.winner) {
    const enemyTurnNum = current.turnNumber;
    const recordEnemy = createRecorder(steps);

    current = stepRestackLeft(current, catalog, recordEnemy);
    current = stepDrawAndTick(current, catalog);

    const enemyIndices = chooseDeployOrder(current, 'ENEMY', catalog);
    const enemyDeploy = deploySideBatch(current, 'ENEMY', enemyIndices, catalog, recordEnemy);
    current = enemyDeploy.state;

    current = stepHeroPhase(current, catalog, recordEnemy);
    current = stepLaneCombat(current, catalog, recordEnemy);
    current = stepVictoryCheck(current, catalog, recordEnemy);

    // If enemy turn produced no events, still show brief Enemy turn handoff step
    if (steps.length === 0) {
      steps.push({
        stateAfter: current,
        activeSide: 'ENEMY',
        turnNumber: enemyTurnNum,
        label: 'ENEMY_TURN_START',
      });
    }
  }

  if (!current.winner && current.activeSide === 'PLAYER') {
    const ready = startInteractiveRound(current, catalog, createRecorder(steps));
    current = ready.state;
    steps.push({
      stateAfter: current,
      activeSide: 'PLAYER',
      turnNumber: current.turnNumber,
      label: 'YOUR_TURN_READY',
    });
  }

  return { steps, finalState: current };
}

/**
 * Executes strict alternating player-by-player combat after the human Player clicks END_TURN:
 * 1. Player completes Steps 4 (Hero 100-Mana / Whakapapa) -> 5 (L-to-R Combat, Player attacking only) -> 6 (Round-End & handoff to Enemy).
 * 2. Enemy takes its full alternating turn (Restack -> Draw & Tick -> AI Deploy -> Hero -> Combat attacking only -> Round-End & handoff to Player).
 * 3. Player starts its next turn (Restack -> Draw & Tick -> pause at DEPLOY).
 *
 * Returns an ordered per-event EventPlaybackStep[] array so /src/ui/ and /src/scene/ visibly step
 * through every single event ONE AT A TIME with zero combat logic outside /src/engine/.
 */
export function runPlayerCombatAndEnemyTurn(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG
): { steps: EventPlaybackStep[]; finalState: MatchState } {
  if (inputState.winner) {
    return { steps: [], finalState: inputState };
  }

  const steps: EventPlaybackStep[] = [];
  let current = inputState;

  // --- PLAYER ATTACK PHASE (Steps 4 -> 5 -> 6) ---
  const recordPlayer = createRecorder(steps);
  current = stepHeroPhase(current, catalog, recordPlayer);
  current = stepLaneCombat(current, catalog, recordPlayer);
  current = stepVictoryCheck(current, catalog, recordPlayer);

  // --- ENEMY ALTERNATING TURN (Steps 1 -> 2 -> 3 -> 4 -> 5 -> 6) ---
  if (!current.winner && current.activeSide === 'ENEMY') {
    const enemyTurnNum = current.turnNumber;
    steps.push({
      stateAfter: current,
      activeSide: 'ENEMY',
      turnNumber: enemyTurnNum,
      label: 'ENEMY_TURN_START',
    });

    const recordEnemy = createRecorder(steps);
    current = stepRestackLeft(current, catalog, recordEnemy);
    current = stepDrawAndTick(current, catalog);

    const enemyIndices = chooseDeployOrder(current, 'ENEMY', catalog);
    const enemyDeploy = deploySideBatch(current, 'ENEMY', enemyIndices, catalog, recordEnemy);
    current = enemyDeploy.state;

    current = stepHeroPhase(current, catalog, recordEnemy);
    current = stepLaneCombat(current, catalog, recordEnemy);
    current = stepVictoryCheck(current, catalog, recordEnemy);
  }

  // --- NEXT PLAYER TURN READY (Steps 1 -> 2 -> pause at DEPLOY) ---
  if (!current.winner && current.activeSide === 'PLAYER') {
    const ready = startInteractiveRound(current, catalog, createRecorder(steps));
    current = ready.state;
    steps.push({
      stateAfter: current,
      activeSide: 'PLAYER',
      turnNumber: current.turnNumber,
      label: 'YOUR_TURN_READY',
    });
  }

  return { steps, finalState: current };
}
