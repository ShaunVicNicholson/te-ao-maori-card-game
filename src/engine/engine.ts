import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from './catalog';
import {
  FACTION_TRIGGER_MANA,
  addOrRefreshStatus,
  applyBarrier,
  applyDamageToUnit,
  applyHealWithOverheal,
  applyHeroDamageWithMana,
  applyHeroMana,
  cloneMatchState,
  countFriendlyFactionUnits,
  findLowestHpEnemy,
  findLowestHpRatioAlly,
  getActiveSkills,
  getFactionDamageMultiplier,
  getGraveyardSealSourceId,
  getHeroState,
  getLaneStatuses,
  getLaneTerrain,
  getLaneUnit,
  getOppositeSide,
  getStatus,
  getStoneskinValue,
  hasStatus,
  isCounterFaction,
  isWhiroTerrainThreat,
  pushEvent,
  reconcilePassiveAuras,
  removeStatuses,
  setLaneTerrain,
  setLaneUnit,
  unitHasDisposal,
} from './combatMath';
import {
  getHeroStrikeDamage,
  getHeroStrikeHits,
  recordDamageDelta,
  recordHealingDelta,
  recordKillAndDeathDelta,
} from './records';
import { nextFloat, nextInt, shuffleDeterministic } from './rng';
import {
  MAX_LANES,
  type ActiveStatusType,
  CardCatalog,
  CardSkill,
  EngineEvent,
  EngineEventRecorder,
  LaneState,
  LaneUnit,
  MatchConfig,
  MatchEndReason,
  MatchState,
  MatchWinner,
  Side,
  TurnActionInput,
  WeroAction,
} from './types';

const CLEANSE_PRIORITY: readonly ActiveStatusType[] = [
  'MAKUTU_BACKLASH',
  'MAKUTU_SEAL',
  'BLIGHT',
  'PARALYZE',
  'FREEZE',
];

const ROUND_END_TIMED_STATUSES: readonly ActiveStatusType[] = [
  'MAKUTU_SEAL',
  'MAKUTU_BACKLASH',
  'PARALYZE',
];

function emit(state: MatchState, event: EngineEvent, onEvent?: EngineEventRecorder): void {
  pushEvent(state, event);
  if (onEvent) {
    onEvent(event, cloneMatchState(state));
  }
}

function getDeck(state: MatchState, side: Side): string[] {
  return side === 'PLAYER' ? state.playerDeck : state.enemyDeck;
}

function getHand(state: MatchState, side: Side): Array<{ cardId: string; currentWait: number }> {
  return side === 'PLAYER' ? state.playerHand : state.enemyHand;
}

function getGraveyard(state: MatchState, side: Side): string[] {
  return side === 'PLAYER' ? state.playerGraveyard : state.enemyGraveyard;
}

function getExiled(state: MatchState, side: Side): string[] {
  return side === 'PLAYER' ? state.playerExiled : state.enemyExiled;
}

function getGraveyardSealedTurns(state: MatchState, side: Side): number {
  return side === 'PLAYER' ? state.playerGraveyardSealedTurns : state.enemyGraveyardSealedTurns;
}

function setGraveyardSealedTurns(state: MatchState, side: Side, turns: number): void {
  const clamped = Math.max(0, turns);
  if (side === 'PLAYER') {
    state.playerGraveyardSealedTurns = clamped;
  } else {
    state.enemyGraveyardSealedTurns = clamped;
  }
}

function syncHandCount(state: MatchState): void {
  state.enemyHandCount = state.enemyHand.length;
}

/**
 * Ensures `state.lanes` contains sequential LaneState objects up through `laneIndex`
 * (capped at MAX_LANES - 1). Emits LANE_CREATED for each newly manifested lane.
 */
export function ensureLaneExists(
  state: MatchState,
  laneIndex: number,
  side: Side,
  onEvent?: EngineEventRecorder
): boolean {
  if (laneIndex < 0 || laneIndex >= MAX_LANES) return false;
  while (state.lanes.length <= laneIndex) {
    const newIndex = state.lanes.length as LaneState['laneIndex'];
    state.lanes.push({
      laneIndex: newIndex,
      playerSide: null,
      enemySide: null,
      playerTerrain: 'NEUTRAL',
      enemyTerrain: 'NEUTRAL',
      playerLaneStatuses: [],
      enemyLaneStatuses: [],
    });
    emit(
      state,
      {
        type: 'LANE_CREATED',
        payload: { laneIndex: newIndex, side },
      },
      onEvent
    );
  }
  return true;
}

/**
 * Returns the next sequential open lane index (0 to MAX_LANES - 1) for `side`,
 * or state.lanes.length if all existing lanes are occupied on `side` and < MAX_LANES.
 */
export function findNextOpenLaneIndex(state: MatchState, side: Side): number {
  const existingIdx = state.lanes.findIndex((lane) =>
    side === 'PLAYER' ? lane.playerSide === null : lane.enemySide === null
  );
  if (existingIdx !== -1) return existingIdx;
  if (state.lanes.length < MAX_LANES) return state.lanes.length;
  return -1;
}

/**
 * Trims trailing empty lanes where both sides are unoccupied and no active lane status
 * or persistent terrain requires keeping them open. Emits LANES_COLLAPSED if trimmed.
 */
export function collapseTrailingEmptyLanes(
  state: MatchState,
  onEvent?: EngineEventRecorder
): number {
  const before = state.lanes.length;
  while (state.lanes.length > 0) {
    const last = state.lanes[state.lanes.length - 1];
    const hasUnit = last.playerSide !== null || last.enemySide !== null;
    const hasLaneStatus = last.playerLaneStatuses.length > 0 || last.enemyLaneStatuses.length > 0;
    const keepForPersistentTerrain =
      state.terrainPersistence === 'persistent' &&
      (last.playerTerrain !== 'NEUTRAL' || last.enemyTerrain !== 'NEUTRAL');
    if (hasUnit || hasLaneStatus || keepForPersistentTerrain) {
      break;
    }
    state.lanes.pop();
  }
  if (state.lanes.length !== before) {
    emit(
      state,
      {
        type: 'LANES_COLLAPSED',
        payload: { newLaneCount: state.lanes.length },
      },
      onEvent
    );
  }
  return state.lanes.length;
}

function drawOpeningHand(
  deck: string[],
  count: number,
  catalog: CardCatalog
): Array<{ cardId: string; currentWait: number }> {
  const hand: Array<{ cardId: string; currentWait: number }> = [];
  for (let i = 0; i < count && deck.length > 0; i++) {
    const cardId = deck.shift()!;
    const cardDef = getCardDefinition(cardId, catalog);
    hand.push({ cardId, currentWait: cardDef.waitTime });
  }
  return hand;
}

function nextUnitInstanceId(state: MatchState, side: Side): string {
  const seq = state.nextInstanceSeq ?? 1;
  state.nextInstanceSeq = seq + 1;
  return `${side.toLowerCase()}_u_${seq}`;
}

function finalizeMatch(
  state: MatchState,
  winner: MatchWinner,
  reason: MatchEndReason,
  onEvent?: EngineEventRecorder
): void {
  state.winner = winner;
  state.endReason = reason;
  emit(
    state,
    {
      type: 'MATCH_ENDED',
      payload: { winner, reason },
    },
    onEvent
  );
}

function countTotalUnits(state: MatchState, side: Side): number {
  let onBoard = 0;
  for (let i = 0; i < state.lanes.length; i++) {
    if (getLaneUnit(state, side, i)) onBoard += 1;
  }
  return onBoard + getHand(state, side).length + getDeck(state, side).length;
}

function countBoardUnits(state: MatchState, side: Side): number {
  let onBoard = 0;
  for (let i = 0; i < state.lanes.length; i++) {
    if (getLaneUnit(state, side, i)) onBoard += 1;
  }
  return onBoard;
}

function getDrainMultiplier(state: MatchState, side: Side, catalog: CardCatalog): number {
  const heroDef = getHeroDefinition(getHeroState(state, side).definitionId, catalog);
  return heroDef.talents.includes('talent_drain_boost_01') ? 1.15 : 1.0;
}

interface KillerAttribution {
  entityType: 'CARD' | 'HERO';
  id: string;
  name: string;
}

function handleUnitDeath(
  state: MatchState,
  side: Side,
  laneIndex: number,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder,
  killerUnit?: LaneUnit,
  killerAttribution?: KillerAttribution,
  lethalDamage = 0
): void {
  const unit = getLaneUnit(state, side, laneIndex);
  if (!unit) return;

  const cardDef = getCardDefinition(unit.cardId, catalog);
  const isDisposed = Boolean(killerUnit && unitHasDisposal(killerUnit, catalog));

  const resolvedKiller: KillerAttribution | undefined =
    killerAttribution ??
    (killerUnit
      ? {
          entityType: 'CARD',
          id: killerUnit.cardId,
          name: getCardDefinition(killerUnit.cardId, catalog).name,
        }
      : undefined);

  // Record career combat deltas & emit KILL_MILESTONE_UNLOCKED on threshold crossings
  recordKillAndDeathDelta(
    state,
    { id: unit.cardId, name: cardDef.name },
    resolvedKiller,
    lethalDamage,
    (milestoneEv) => emit(state, milestoneEv, onEvent)
  );

  // Remove dead unit from lane
  setLaneUnit(state, side, laneIndex, null);
  emit(
    state,
    {
      type: 'UNIT_DIED',
      payload: { instanceId: unit.instanceId, laneIndex, side },
    },
    onEvent
  );

  // 5-Star DISPOSAL bypasses the Graveyard permanently and routes directly to Exiled
  if (isDisposed && killerUnit) {
    getExiled(state, side).push(unit.cardId);
    emit(
      state,
      {
        type: 'UNIT_EXILED',
        payload: { cardId: unit.cardId, side, sourceInstanceId: killerUnit.instanceId },
      },
      onEvent
    );
    if (state.terrainPersistence === 'card-linked') {
      const prevTerrain = getLaneTerrain(state, side, laneIndex);
      if (prevTerrain !== 'NEUTRAL') {
        setLaneTerrain(state, side, laneIndex, 'NEUTRAL');
        emit(
          state,
          {
            type: 'TERRAIN_CHANGED',
            payload: { laneIndex, side, terrain: 'NEUTRAL' },
          },
          onEvent
        );
      }
    }
    reconcilePassiveAuras(state, catalog);
    return;
  }

  getGraveyard(state, side).push(unit.cardId);

  const reviveSkill = getActiveSkills(unit, cardDef).find(
    (s) => s.trigger === 'ON_DEATH' && s.effectType === 'REVIVE' && s.target === 'SELF'
  );
  let canRevive = !unit.hasRevived && Boolean(reviveSkill);

  // Support inheritable Rebirth chance (25% + 5% * rank, capped at 75%)
  if (canRevive && reviveSkill && reviveSkill.id.toLowerCase().includes('rebirth')) {
    const chance = Math.min(0.75, 0.25 + 0.05 * (reviveSkill.rank ?? 1));
    const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
    state.rngCursor = roll.nextCursor;
    if (roll.value >= chance) {
      canRevive = false;
    }
  }

  if (state.terrainPersistence === 'card-linked') {
    const prevTerrain = getLaneTerrain(state, side, laneIndex);
    if (prevTerrain !== 'NEUTRAL') {
      setLaneTerrain(state, side, laneIndex, 'NEUTRAL');
      emit(
        state,
        {
          type: 'TERRAIN_CHANGED',
          payload: { laneIndex, side, terrain: 'NEUTRAL' },
        },
        onEvent
      );
    }
  }

  reconcilePassiveAuras(state, catalog);

  if (canRevive && reviveSkill) {
    // Check 5-Star Graveyard Seal before allowing ON_DEATH resurrection
    const sealSource = getGraveyardSealSourceId(state, side, catalog);
    if (sealSource) {
      emit(
        state,
        {
          type: 'GRAVEYARD_SEALED',
          payload: {
            targetSide: side,
            duration: Math.max(1, getGraveyardSealedTurns(state, side)),
            sourceInstanceId: sealSource,
          },
        },
        onEvent
      );
      emit(
        state,
        {
          type: 'RESURRECTION_BLOCKED',
          payload: { side, cardId: unit.cardId, reason: 'GRAVEYARD_SEALED' },
        },
        onEvent
      );
      return;
    }

    // Pop back from Graveyard and revive once at 50% HP with hasRevived = true
    const gy = getGraveyard(state, side);
    const gyIdx = gy.lastIndexOf(unit.cardId);
    if (gyIdx !== -1) {
      gy.splice(gyIdx, 1);
    }

    const revivedUnit: LaneUnit = {
      instanceId: unit.instanceId,
      cardId: unit.cardId,
      currentAtk: cardDef.baseAtk,
      currentHp: Math.round(cardDef.baseHp * 0.5),
      maxHp: cardDef.baseHp,
      hasRevived: true,
      activeStatuses: [],
      level: unit.level ?? state.defaultUnitLevel ?? 10,
      auraAtkBonus: 0,
      auraHpBonus: 0,
    };

    setLaneUnit(state, side, laneIndex, revivedUnit);

    if (state.terrainPersistence === 'card-linked') {
      const faction = cardDef.traits[0];
      if (getLaneTerrain(state, side, laneIndex) !== faction) {
        setLaneTerrain(state, side, laneIndex, faction);
        emit(
          state,
          {
            type: 'TERRAIN_CHANGED',
            payload: { laneIndex, side, terrain: faction },
          },
          onEvent
        );
      }
    }

    const heroState = getHeroState(state, side);
    const heroDef = getHeroDefinition(heroState.definitionId, catalog);
    if (heroDef.faction === 'WHIRO') {
      applyHeroMana(heroState, FACTION_TRIGGER_MANA);
    }

    emit(
      state,
      {
        type: 'SKILL_TRIGGERED',
        payload: {
          sourceInstanceId: revivedUnit.instanceId,
          skillId: reviveSkill.id,
          effectType: 'REVIVE',
          targetInstanceIds: [revivedUnit.instanceId],
        },
      },
      onEvent
    );
    emit(
      state,
      {
        type: 'UNIT_RESURRECTED',
        payload: {
          cardId: revivedUnit.cardId,
          instanceId: revivedUnit.instanceId,
          side,
          destination: 'BATTLEFIELD',
          laneIndex,
        },
      },
      onEvent
    );
    emit(
      state,
      {
        type: 'UNIT_DEPLOYED',
        payload: { laneIndex, side, unit: { ...revivedUnit, activeStatuses: [] } },
      },
      onEvent
    );

    reconcilePassiveAuras(state, catalog);
  }
}

export interface ResurrectOptions {
  destination: 'BATTLEFIELD' | 'HAND';
  selection?: 'RANDOM' | 'HIGHEST_ATK' | 'LAST';
  hpRatio?: number;
  waitReduction?: number;
  sourceInstanceId?: string;
  markHasRevived?: boolean;
}

/**
 * Resurrects a fallen creature from `side`'s Graveyard back to Hand or the first open lane.
 * Blocked automatically when `side`'s Graveyard is locked by a 5-Star GRAVEYARD_SEAL aura or timer.
 */
export function resurrectFromGraveyard(
  state: MatchState,
  side: Side,
  options: ResurrectOptions,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): { cardId: string; instanceId: string; destination: 'HAND' | 'BATTLEFIELD'; laneIndex?: number } | null {
  const sealSource = getGraveyardSealSourceId(state, side, catalog);
  if (sealSource) {
    emit(
      state,
      {
        type: 'GRAVEYARD_SEALED',
        payload: {
          targetSide: side,
          duration: Math.max(1, getGraveyardSealedTurns(state, side)),
          sourceInstanceId: sealSource,
        },
      },
      onEvent
    );
    emit(
      state,
      {
        type: 'RESURRECTION_BLOCKED',
        payload: { side, reason: 'GRAVEYARD_SEALED' },
      },
      onEvent
    );
    return null;
  }

  const gy = getGraveyard(state, side);
  if (gy.length === 0) return null;

  const selection = options.selection ?? 'RANDOM';
  let chosenIdx = gy.length - 1;
  if (selection === 'HIGHEST_ATK') {
    let bestAtk = -1;
    for (let i = 0; i < gy.length; i++) {
      const def = getCardDefinition(gy[i], catalog);
      if (def.baseAtk > bestAtk) {
        bestAtk = def.baseAtk;
        chosenIdx = i;
      }
    }
  } else if (selection === 'RANDOM' && gy.length > 1) {
    const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, gy.length);
    state.rngCursor = roll.nextCursor;
    chosenIdx = roll.value;
  }

  const [cardId] = gy.splice(chosenIdx, 1);
  const cardDef = getCardDefinition(cardId, catalog);
  const hand = getHand(state, side);
  const vacantLane = findNextOpenLaneIndex(state, side);

  // Resolve final destination with safe fallback
  let dest: 'HAND' | 'BATTLEFIELD' = options.destination;
  if (dest === 'BATTLEFIELD' && vacantLane === -1) {
    if (hand.length < 5) dest = 'HAND';
    else {
      gy.splice(chosenIdx, 0, cardId);
      return null;
    }
  } else if (dest === 'HAND' && hand.length >= 5) {
    if (vacantLane !== -1) dest = 'BATTLEFIELD';
    else {
      gy.splice(chosenIdx, 0, cardId);
      return null;
    }
  }

  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);
  if (heroDef.faction === 'WHIRO') {
    applyHeroMana(heroState, FACTION_TRIGGER_MANA);
  }

  if (dest === 'HAND') {
    const waitReduction = options.waitReduction ?? 0;
    hand.push({
      cardId,
      currentWait: Math.max(0, cardDef.waitTime - waitReduction),
    });
    syncHandCount(state);
    const instanceId = `${side.toLowerCase()}_hand_${state.nextInstanceSeq ?? 1}`;
    emit(
      state,
      {
        type: 'UNIT_RESURRECTED',
        payload: { cardId, instanceId, side, destination: 'HAND' },
      },
      onEvent
    );
    return { cardId, instanceId, destination: 'HAND' };
  }

  // BATTLEFIELD resurrection (dynamically manifests lane if needed)
  ensureLaneExists(state, vacantLane, side, onEvent);
  const instanceId = nextUnitInstanceId(state, side);
  const hpRatio = options.hpRatio ?? 0.5;
  const unit: LaneUnit = {
    instanceId,
    cardId,
    currentAtk: cardDef.baseAtk,
    currentHp: Math.max(1, Math.round(cardDef.baseHp * hpRatio)),
    maxHp: cardDef.baseHp,
    hasRevived: options.markHasRevived ?? true,
    activeStatuses: [],
    level: state.defaultUnitLevel ?? 10,
    auraAtkBonus: 0,
    auraHpBonus: 0,
  };
  setLaneUnit(state, side, vacantLane, unit);

  const faction = cardDef.traits[0];
  if (getLaneTerrain(state, side, vacantLane) !== faction) {
    setLaneTerrain(state, side, vacantLane, faction);
    emit(
      state,
      {
        type: 'TERRAIN_CHANGED',
        payload: { laneIndex: vacantLane, side, terrain: faction },
      },
      onEvent
    );
  }

  emit(
    state,
    {
      type: 'UNIT_RESURRECTED',
      payload: { cardId, instanceId, side, destination: 'BATTLEFIELD', laneIndex: vacantLane },
    },
    onEvent
  );
  emit(
    state,
    {
      type: 'UNIT_DEPLOYED',
      payload: { laneIndex: vacantLane, side, unit: { ...unit, activeStatuses: [] } },
    },
    onEvent
  );
  reconcilePassiveAuras(state, catalog);
  return { cardId, instanceId, destination: 'BATTLEFIELD', laneIndex: vacantLane };
}

function exileHighestAtkFromEnemyGraveyard(
  state: MatchState,
  attackerSide: Side,
  count: number,
  sourceInstanceId: string,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): string[] {
  const oppSide = getOppositeSide(attackerSide);
  const oppGy = getGraveyard(state, oppSide);
  const oppExiled = getExiled(state, oppSide);
  const exiledIds: string[] = [];

  for (let n = 0; n < count && oppGy.length > 0; n++) {
    let bestIdx = 0;
    let bestAtk = -1;
    for (let i = 0; i < oppGy.length; i++) {
      const def = getCardDefinition(oppGy[i], catalog);
      if (def.baseAtk > bestAtk) {
        bestAtk = def.baseAtk;
        bestIdx = i;
      }
    }
    const [cardId] = oppGy.splice(bestIdx, 1);
    oppExiled.push(cardId);
    exiledIds.push(cardId);
    emit(
      state,
      {
        type: 'UNIT_EXILED',
        payload: { cardId, side: oppSide, sourceInstanceId },
      },
      onEvent
    );
  }

  return exiledIds;
}

function executeCleanse(
  state: MatchState,
  side: Side,
  laneIndex: number,
  sourceUnit: LaneUnit,
  skill: CardSkill,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);
  const targetIndices =
    skill.target === 'SELF'
      ? [laneIndex]
      : skill.target === 'ALL_ALLIES'
      ? state.lanes.map((l) => l.laneIndex)
      : [laneIndex - 1, laneIndex, laneIndex + 1].filter((i) => i >= 0 && i < state.lanes.length);

  const cleansedTargetIds: string[] = [];
  let cleansedAnything = false;

  for (const idx of targetIndices) {
    const ally = getLaneUnit(state, side, idx);
    if (ally && ally.currentHp > 0) {
      const removed = removeStatuses(ally, CLEANSE_PRIORITY, skill.value);
      if (removed.length > 0) {
        cleansedAnything = true;
        cleansedTargetIds.push(ally.instanceId);
        emit(
          state,
          {
            type: 'STATUS_CLEANSED',
            payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed },
          },
          onEvent
        );
      }
    }

    // Also cleanse MAKUTU_LOCKED_LANE on own/adjacent friendly lanes
    const laneStatuses = getLaneStatuses(state, side, idx);
    if (laneStatuses.length > 0) {
      laneStatuses.splice(0, skill.value);
      cleansedAnything = true;
    }
  }

  if (cleansedAnything) {
    if (heroDef.faction === 'TANE_MAHUTA') {
      applyHeroMana(heroState, FACTION_TRIGGER_MANA);
    }
    emit(
      state,
      {
        type: 'SKILL_TRIGGERED',
        payload: {
          sourceInstanceId: sourceUnit.instanceId,
          skillId: skill.id,
          effectType: 'CLEANSE',
          targetInstanceIds: cleansedTargetIds,
        },
      },
      onEvent
    );
    reconcilePassiveAuras(state, catalog);
  }
}

function applyDrainToEnemy(
  state: MatchState,
  attackerSide: Side,
  targetLaneIndex: number,
  rawDrainAmount: number,
  healTarget: { mode: 'UNIT'; laneIndex: number; unit: LaneUnit } | { mode: 'HERO' },
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder,
  killerUnit?: LaneUnit
): { drained: number; targetInstanceId: string | null } {
  const oppSide = getOppositeSide(attackerSide);
  const defender = getLaneUnit(state, oppSide, targetLaneIndex);
  if (!defender || defender.currentHp <= 0) {
    return { drained: 0, targetInstanceId: null };
  }

  const boostedAmount = Math.round(rawDrainAmount * getDrainMultiplier(state, attackerSide, catalog));
  // Drain bypasses Barriers and Stoneskin
  const result = applyDamageToUnit(defender, boostedAmount, {
    isPhysical: false,
    bypassBarrier: true,
    stoneskinValue: 0,
  });

  if (result.hpDamage > 0) {
    if (healTarget.mode === 'UNIT') {
      applyHealWithOverheal(
        state,
        attackerSide,
        healTarget.laneIndex,
        healTarget.unit,
        result.hpDamage,
        catalog
      );
    } else {
      const hero = getHeroState(state, attackerSide);
      hero.currentHp = Math.min(hero.maxHp, hero.currentHp + result.hpDamage);
    }
  }

    const targetId = defender.instanceId;
    if (result.hpDamage > 0) {
      if (healTarget.mode === 'UNIT') {
        recordDamageDelta(state, healTarget.unit.cardId, result.hpDamage);
        recordHealingDelta(state, healTarget.unit.cardId, result.hpDamage);
      } else {
        const hId = getHeroState(state, attackerSide).definitionId;
        recordDamageDelta(state, hId, result.hpDamage);
        recordHealingDelta(state, hId, result.hpDamage);
      }
    }
    if (defender.currentHp <= 0) {
      const killerAttr: KillerAttribution =
        healTarget.mode === 'UNIT'
          ? {
              entityType: 'CARD',
              id: healTarget.unit.cardId,
              name: getCardDefinition(healTarget.unit.cardId, catalog).name,
            }
          : {
              entityType: 'HERO',
              id: getHeroState(state, attackerSide).definitionId,
              name: getHeroDefinition(getHeroState(state, attackerSide).definitionId, catalog).name,
            };
      handleUnitDeath(state, oppSide, targetLaneIndex, catalog, onEvent, killerUnit, killerAttr, result.hpDamage);
    }

    return { drained: result.hpDamage, targetInstanceId: targetId };
}

/**
 * Initializes a Stage 1 MatchState in the WERO opening phase with 3-card opening hands.
 * Strict alternating turn order starts at turnNumber = 1, roundNumber = 1, activeSide = firstPlayer.
 */
export function createMatch(
  config: MatchConfig,
  catalog: CardCatalog = DEFAULT_CATALOG
): MatchState {
  const rngSeed = config.rngSeed;
  const shouldShuffle = config.shuffleDecks !== false;
  let rngCursor = 0;

  let playerDeck = config.playerDeck.slice();
  let enemyDeck = config.enemyDeck.slice();

  if (shouldShuffle) {
    const pShuffle = shuffleDeterministic(playerDeck, rngSeed, rngCursor);
    playerDeck = pShuffle.items;
    rngCursor = pShuffle.nextCursor;

    const eShuffle = shuffleDeterministic(enemyDeck, rngSeed, rngCursor);
    enemyDeck = eShuffle.items;
    rngCursor = eShuffle.nextCursor;
  }

  const playerHeroDef = getHeroDefinition(config.playerHeroId ?? 'hero_tane_01', catalog);
  const enemyHeroDef = getHeroDefinition(config.enemyHeroId ?? 'hero_whiro_01', catalog);

  const playerHand = drawOpeningHand(playerDeck, 3, catalog);
  const enemyHand = drawOpeningHand(enemyDeck, 3, catalog);
  const firstPlayer: Side = config.firstPlayer ?? 'PLAYER';

  return {
    matchId: config.matchId ?? `match_${rngSeed}`,
    turnNumber: 1,
    roundNumber: 1,
    activeSide: firstPlayer,
    activePhase: 'WERO',
    terrainPersistence: config.terrainPersistence ?? 'persistent',
    rngSeed,
    actionLog: [],
    eventLog: [],
    sessionRecordDeltas: {},
    careerKillBaseline: config.careerKillBaseline ? { ...config.careerKillBaseline } : {},
    playerHero: {
      definitionId: playerHeroDef.id,
      currentHp: playerHeroDef.baseHp,
      maxHp: playerHeroDef.baseHp,
      currentMana: playerHeroDef.startingMana,
      level: Math.max(1, Math.min(10, config.playerHeroLevel ?? 1)),
    },
    enemyHero: {
      definitionId: enemyHeroDef.id,
      currentHp: enemyHeroDef.baseHp,
      maxHp: enemyHeroDef.baseHp,
      currentMana: enemyHeroDef.startingMana,
      level: Math.max(1, Math.min(10, config.enemyHeroLevel ?? 1)),
    },
    lanes: [],
    playerDeck,
    enemyDeck,
    playerHand,
    enemyHand,
    enemyHandCount: enemyHand.length,
    playerGraveyard: [],
    enemyGraveyard: [],
    playerExiled: [],
    enemyExiled: [],
    playerGraveyardSealedTurns: 0,
    enemyGraveyardSealedTurns: 0,
    firstPlayer,
    rngCursor,
    nextInstanceSeq: 1,
    defaultUnitLevel: config.defaultUnitLevel ?? 10,
  };
}

/**
 * Resolves the Pre-Match Wero Opening Phase for Player 2 (the non-first player).
 */
export function applyWeroChoice(
  inputState: MatchState,
  choice: WeroAction,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  if (state.activePhase !== 'WERO') {
    throw new Error(`Cannot apply Wero choice during phase "${state.activePhase}".`);
  }

  const firstPlayer: Side = state.firstPlayer ?? 'PLAYER';
  const secondPlayer: Side = getOppositeSide(firstPlayer);
  const hand = getHand(state, secondPlayer);
  const hero = getHeroState(state, secondPlayer);
  const heroDef = getHeroDefinition(hero.definitionId, catalog);

  if (choice.type === 'MEASURED_RESPONSE') {
    const card = hand[choice.handIndex];
    if (!card) {
      throw new Error(`Invalid Wero Measured Response handIndex: ${choice.handIndex}`);
    }
    card.currentWait = Math.max(0, card.currentWait - 1);
  } else {
    applyHeroMana(hero, 25);
    ensureLaneExists(state, 0, secondPlayer, onEvent);
    setLaneTerrain(state, secondPlayer, 0, heroDef.faction);
    emit(
      state,
      {
        type: 'TERRAIN_CHANGED',
        payload: { laneIndex: 0, side: secondPlayer, terrain: heroDef.faction },
      },
      onEvent
    );
  }

  state.actionLog?.push({
    round: 1,
    actor: secondPlayer,
    actionType: 'WERO',
    payload: { ...choice },
  });
  state.activePhase = 'DRAW_TICK';
  syncHandCount(state);
  return state;
}

/**
 * Step 1 — Active Player Restack Left.
 * ONLY activeSide's surviving units slide left; Defender stays completely untouched.
 */
export function stepRestackLeft(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  const side = state.activeSide;

  const survivors: Array<{ unit: LaneUnit; terrain: LaneState['playerTerrain'] }> = [];
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (unit) {
      survivors.push({ unit, terrain: getLaneTerrain(state, side, i) });
    }
  }

  for (let i = 0; i < state.lanes.length; i++) {
    const nextUnit = survivors[i]?.unit ?? null;
    setLaneUnit(state, side, i, nextUnit);

    if (state.terrainPersistence === 'card-linked') {
      const oldTerrain = getLaneTerrain(state, side, i);
      const nextTerrain = survivors[i]?.terrain ?? 'NEUTRAL';
      if (oldTerrain !== nextTerrain) {
        setLaneTerrain(state, side, i, nextTerrain);
        emit(
          state,
          {
            type: 'TERRAIN_CHANGED',
            payload: { laneIndex: i, side, terrain: nextTerrain },
          },
          onEvent
        );
      }
    }
  }

  collapseTrailingEmptyLanes(state, onEvent);
  reconcilePassiveAuras(state, catalog);
  return state;
}

/**
 * Step 2 — Active Player Draw & Tick Timers.
 * ONLY activeSide draws 1 card (if Hand < 5) and decrements Wait Timers in Hand.
 */
export function stepDrawAndTick(
  inputState: MatchState,
  _catalog: CardCatalog = DEFAULT_CATALOG
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'DRAW_TICK';

  const side = state.activeSide;
  const hand = getHand(state, side);
  const deck = getDeck(state, side);

  if (hand.length < 5 && deck.length > 0) {
    const cardId = deck.shift()!;
    const cardDef = getCardDefinition(cardId, _catalog);
    hand.push({ cardId, currentWait: cardDef.waitTime });
  }

  for (const card of hand) {
    card.currentWait = Math.max(0, card.currentWait - 1);
  }

  syncHandCount(state);
  state.activePhase = 'DEPLOY';
  return state;
}

function resolveDeployForSide(
  state: MatchState,
  side: Side,
  requestedIndices: number[] | undefined,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  const hand = getHand(state, side);
  const oppSide = getOppositeSide(side);
  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);

  let indices: number[];
  if (requestedIndices === undefined) {
    indices = [];
    for (let i = 0; i < hand.length; i++) {
      if (hand[i].currentWait <= 0) {
        indices.push(i);
      }
    }
  } else {
    indices = requestedIndices.slice();
  }

  if (indices.length === 0) return;

  // Validate indices and capture selected cardIds before splicing
  const seen = new Set<number>();
  const cardsToDeploy: Array<{ handIndex: number; cardId: string }> = [];
  for (const idx of indices) {
    if (seen.has(idx)) continue;
    seen.add(idx);
    const entry = hand[idx];
    if (!entry) {
      throw new Error(`Invalid deploy hand index ${idx} for ${side}.`);
    }
    if (entry.currentWait > 0) {
      throw new Error(`Card "${entry.cardId}" at hand index ${idx} is not ready (wait=${entry.currentWait}).`);
    }
    cardsToDeploy.push({ handIndex: idx, cardId: entry.cardId });
  }

  // Deploy in requested order into next open sequential lane (0..MAX_LANES-1), creating lanes dynamically!
  const removedHandIndices = new Set<number>();
  for (const entry of cardsToDeploy) {
    const vacantLane = findNextOpenLaneIndex(state, side);
    if (vacantLane === -1) break; // Board full (10 lanes)
    ensureLaneExists(state, vacantLane, side, onEvent);

    removedHandIndices.add(entry.handIndex);
    const cardDef = getCardDefinition(entry.cardId, catalog);
    const unit: LaneUnit = {
      instanceId: nextUnitInstanceId(state, side),
      cardId: entry.cardId,
      currentAtk: cardDef.baseAtk,
      currentHp: cardDef.baseHp,
      maxHp: cardDef.baseHp,
      hasRevived: false,
      activeStatuses: [],
      level: state.defaultUnitLevel ?? 10,
      auraAtkBonus: 0,
      auraHpBonus: 0,
    };

    // Check Mākutu: Locked Lane penalty on target lane half
    const laneStatuses = getLaneStatuses(state, side, vacantLane);
    if (laneStatuses.length > 0) {
      unit.currentHp = Math.max(1, Math.round(unit.maxHp * 0.8));
      const totalWaitPenalty = laneStatuses.reduce((sum, ls) => sum + ls.waitPenalty, 0);
      if (totalWaitPenalty > 0) {
        let targetHandCard: { cardId: string; currentWait: number } | null = null;
        for (let hi = 0; hi < hand.length; hi++) {
          if (removedHandIndices.has(hi)) continue;
          const candidate = hand[hi];
          if (candidate.currentWait > 0) {
            if (!targetHandCard || candidate.currentWait < targetHandCard.currentWait) {
              targetHandCard = candidate;
            }
          }
        }
        if (targetHandCard) {
          targetHandCard.currentWait += totalWaitPenalty;
        }
      }
      emit(
        state,
        {
          type: 'STATUS_APPLIED',
          payload: { targetInstanceId: unit.instanceId, status: 'MAKUTU_LOCKED_LANE', duration: 1 },
        },
        onEvent
      );
    }

    setLaneUnit(state, side, vacantLane, unit);
    emit(
      state,
      {
        type: 'UNIT_DEPLOYED',
        payload: { laneIndex: vacantLane, side, unit: { ...unit, activeStatuses: [] } },
      },
      onEvent
    );

    // Dynamic Lane Terrain & Instant Lane Terrain Override
    const unitFaction = cardDef.traits[0];
    const oldOwnTerrain = getLaneTerrain(state, side, vacantLane);
    if (oldOwnTerrain !== unitFaction) {
      setLaneTerrain(state, side, vacantLane, unitFaction);
      emit(
        state,
        {
          type: 'TERRAIN_CHANGED',
          payload: { laneIndex: vacantLane, side, terrain: unitFaction },
        },
        onEvent
      );
    }

    const oppTerrain = getLaneTerrain(state, oppSide, vacantLane);
    const oppUnit = getLaneUnit(state, oppSide, vacantLane);
    const oppUnitFaction = oppUnit ? getCardDefinition(oppUnit.cardId, catalog).traits[0] : null;
    const countersTerrain = oppTerrain !== 'NEUTRAL' && isCounterFaction(unitFaction, oppTerrain);
    const countersUnit = oppUnitFaction !== null && isCounterFaction(unitFaction, oppUnitFaction);

    if (countersTerrain) {
      setLaneTerrain(state, oppSide, vacantLane, unitFaction);
      emit(
        state,
        {
          type: 'TERRAIN_OVERRIDDEN',
          payload: {
            laneIndex: vacantLane,
            side: oppSide,
            newTerrain: unitFaction,
            oldTerrain: oppTerrain,
          },
        },
        onEvent
      );
    } else if (countersUnit && oppTerrain !== unitFaction) {
      setLaneTerrain(state, oppSide, vacantLane, unitFaction);
      if (oppTerrain !== 'NEUTRAL') {
        emit(
          state,
          {
            type: 'TERRAIN_OVERRIDDEN',
            payload: {
              laneIndex: vacantLane,
              side: oppSide,
              newTerrain: unitFaction,
              oldTerrain: oppTerrain,
            },
          },
          onEvent
        );
      } else {
        emit(
          state,
          {
            type: 'TERRAIN_CHANGED',
            payload: { laneIndex: vacantLane, side: oppSide, terrain: unitFaction },
          },
          onEvent
        );
      }
    }

    // Emit GRAVEYARD_SEALED when a 5-Star PASSIVE GRAVEYARD_SEAL unit enters (e.g. graveyard_seal_5star)
    const passiveSealSkill = getActiveSkills(unit, cardDef).find(
      (s) => s.trigger === 'PASSIVE' && s.effectType === 'GRAVEYARD_SEAL'
    );
    if (passiveSealSkill) {
      emit(
        state,
        {
          type: 'GRAVEYARD_SEALED',
          payload: {
            targetSide: oppSide,
            duration: 99,
            sourceInstanceId: unit.instanceId,
          },
        },
        onEvent
      );
    }

    // Fire ON_DEPLOY skills (root_barrier_2, root_barrier_8, hasten_roots_1, makutu_silence_1, makutu_locked_lane_1, REVIVE, GRAVEYARD_SEAL, EXILE_GRAVEYARD)
    for (const skill of getActiveSkills(unit, cardDef)) {
      if (skill.trigger !== 'ON_DEPLOY') continue;

      if (skill.effectType === 'BARRIER') {
        const targets: LaneUnit[] = [];
        if (skill.target === 'SELF') {
          targets.push(unit);
        } else if (skill.target === 'ALL_ALLIES') {
          for (let li = 0; li < state.lanes.length; li++) {
            const ally = getLaneUnit(state, side, li);
            if (ally && ally.currentHp > 0) targets.push(ally);
          }
        }
        const appliedIds: string[] = [];
        for (const t of targets) {
          const gained = applyBarrier(t, skill.value, { stack: false });
          if (gained > 0 || hasStatus(t, 'BARRIER')) {
            appliedIds.push(t.instanceId);
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: t.instanceId, status: 'BARRIER', duration: 99 },
              },
              onEvent
            );
          }
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: skill.id,
              effectType: 'BARRIER',
              targetInstanceIds: appliedIds,
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'HASTEN') {
        const waitingSameFaction: number[] = [];
        const waitingAny: number[] = [];
        for (let hi = 0; hi < hand.length; hi++) {
          if (removedHandIndices.has(hi)) continue;
          const hCard = hand[hi];
          if (hCard.currentWait > 0) {
            waitingAny.push(hi);
            const hDef = getCardDefinition(hCard.cardId, catalog);
            if (hDef.traits.includes('TANE_MAHUTA')) {
              waitingSameFaction.push(hi);
            }
          }
        }
        const pool = waitingSameFaction.length > 0 ? waitingSameFaction : waitingAny;
        if (pool.length > 0) {
          const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, pool.length);
          state.rngCursor = roll.nextCursor;
          const chosenHandIdx = pool[roll.value];
          hand[chosenHandIdx].currentWait = Math.max(
            0,
            hand[chosenHandIdx].currentWait - skill.value
          );
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'HASTEN',
                targetInstanceIds: [hand[chosenHandIdx].cardId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'MAKUTU_SEAL') {
        const enemy = getLaneUnit(state, oppSide, vacantLane);
        if (enemy && enemy.currentHp > 0) {
          addOrRefreshStatus(enemy, { type: 'MAKUTU_SEAL', duration: skill.value });
          if (heroDef.faction === 'WHIRO') {
            applyHeroMana(heroState, FACTION_TRIGGER_MANA);
          }
          emit(
            state,
            {
              type: 'STATUS_APPLIED',
              payload: { targetInstanceId: enemy.instanceId, status: 'MAKUTU_SEAL', duration: skill.value },
            },
            onEvent
          );
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'MAKUTU_SEAL',
                targetInstanceIds: [enemy.instanceId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'MAKUTU_LOCKED_LANE') {
        const oppLaneStatuses = getLaneStatuses(state, oppSide, vacantLane);
        oppLaneStatuses.push({
          type: 'MAKUTU_LOCKED_LANE',
          duration: 2,
          waitPenalty: skill.value,
        });
        if (heroDef.faction === 'WHIRO') {
          applyHeroMana(heroState, FACTION_TRIGGER_MANA);
        }
        emit(
          state,
          {
            type: 'STATUS_APPLIED',
            payload: {
              targetInstanceId: `${oppSide.toLowerCase()}_lane_${vacantLane}`,
              status: 'MAKUTU_LOCKED_LANE',
              duration: 2,
            },
          },
          onEvent
        );
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: skill.id,
              effectType: 'MAKUTU_LOCKED_LANE',
              targetInstanceIds: [`${oppSide.toLowerCase()}_lane_${vacantLane}`],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'REVIVE' && skill.target === 'FRIENDLY_GRAVEYARD') {
        const isKaranga = skill.id.toLowerCase().includes('karanga');
        const revivedIds: string[] = [];
        for (let r = 0; r < skill.value; r++) {
          const res = resurrectFromGraveyard(
            state,
            side,
            isKaranga
              ? { destination: 'HAND', selection: 'HIGHEST_ATK', waitReduction: 1, sourceInstanceId: unit.instanceId }
              : { destination: 'BATTLEFIELD', selection: 'RANDOM', hpRatio: 0.5, sourceInstanceId: unit.instanceId },
            catalog,
            onEvent
          );
          if (res) revivedIds.push(res.instanceId);
        }
        if (revivedIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'REVIVE',
                targetInstanceIds: revivedIds,
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'GRAVEYARD_SEAL' && skill.target === 'ENEMY_GRAVEYARD') {
        const duration = Math.max(1, skill.value || 2);
        setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), duration));
        emit(
          state,
          {
            type: 'GRAVEYARD_SEALED',
            payload: { targetSide: oppSide, duration, sourceInstanceId: unit.instanceId },
          },
          onEvent
        );
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: skill.id,
              effectType: 'GRAVEYARD_SEAL',
              targetInstanceIds: [`${oppSide.toLowerCase()}_graveyard`],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'EXILE_GRAVEYARD' && skill.target === 'ENEMY_GRAVEYARD') {
        const exiledIds = exileHighestAtkFromEnemyGraveyard(
          state,
          side,
          skill.value,
          unit.instanceId,
          catalog,
          onEvent
        );
        if (exiledIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'EXILE_GRAVEYARD',
                targetInstanceIds: exiledIds,
              },
            },
            onEvent
          );
        }
      }
    }

    reconcilePassiveAuras(state, catalog);
  }

  // Remove deployed cards from hand cleanly (descending order)
  const sortedRemove = Array.from(removedHandIndices).sort((a, b) => b - a);
  for (const idx of sortedRemove) {
    hand.splice(idx, 1);
  }
  syncHandCount(state);
}

/**
 * Step 3 — Active Player Deploy Ready (0-Wait) Creatures.
 * ONLY activeSide deploys; Defender stays untouched.
 */
export function stepDeployUnits(
  inputState: MatchState,
  actions: TurnActionInput = {},
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'DEPLOY';

  const side = state.activeSide;
  const indices = side === 'PLAYER' ? actions.playerDeployIndices : actions.enemyDeployIndices;
  resolveDeployForSide(state, side, indices, catalog, onEvent);

  reconcilePassiveAuras(state, catalog);
  syncHandCount(state);
  state.activePhase = 'HERO';
  return state;
}

/**
 * Interactive helper: runs Step 1 (Restack Left) + Step 2 (Draw & Tick) for activeSide and pauses at DEPLOY.
 */
export function startInteractiveRound(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): { state: MatchState; newEvents: NonNullable<MatchState['eventLog']> } {
  const prevLen = inputState.eventLog?.length ?? 0;
  let state = stepRestackLeft(inputState, catalog, onEvent);
  state = stepDrawAndTick(state, catalog);
  const newEvents = (state.eventLog ?? []).slice(prevLen);
  return { state, newEvents };
}

/**
 * Interactive helper: deploys a single 0-Wait card for the given side during DEPLOY phase,
 * leaving activePhase at 'DEPLOY' so additional ready cards may be deployed before END_TURN.
 */
export function deploySingleCard(
  inputState: MatchState,
  side: Side,
  handIndex: number,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): { state: MatchState; newEvents: NonNullable<MatchState['eventLog']> } {
  if (inputState.winner) {
    return { state: cloneMatchState(inputState), newEvents: [] };
  }
  if (inputState.activePhase !== 'DEPLOY') {
    throw new Error(`Cannot deploy card during phase "${inputState.activePhase}".`);
  }
  if (inputState.activeSide !== side) {
    throw new Error(`Cannot deploy for ${side} during ${inputState.activeSide}'s turn.`);
  }

  const prevLen = inputState.eventLog?.length ?? 0;
  const state = cloneMatchState(inputState);
  const hand = getHand(state, side);
  const card = hand[handIndex];
  if (!card) {
    throw new Error(`Invalid handIndex ${handIndex} for ${side}.`);
  }
  if (card.currentWait > 0) {
    throw new Error(`Card "${card.cardId}" is not ready yet (Wait ${card.currentWait}).`);
  }

  const hasVacantLane = findNextOpenLaneIndex(inputState, side) !== -1;
  if (!hasVacantLane) {
    throw new Error(`No vacant lane available for ${side}.`);
  }

  resolveDeployForSide(state, side, [handIndex], catalog, onEvent);
  reconcilePassiveAuras(state, catalog);
  syncHandCount(state);
  state.actionLog?.push({
    round: state.roundNumber,
    actor: side,
    actionType: 'DEPLOY_CARD',
    payload: { handIndex, cardId: card.cardId },
  });
  state.activePhase = 'DEPLOY';

  const newEvents = (state.eventLog ?? []).slice(prevLen);
  return { state, newEvents };
}

/**
 * Interactive helper: deploys multiple 0-Wait cards for activeSide.
 */
export function deploySideBatch(
  inputState: MatchState,
  side: Side,
  handIndices: number[],
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): { state: MatchState; newEvents: NonNullable<MatchState['eventLog']> } {
  const prevLen = inputState.eventLog?.length ?? 0;
  const state = cloneMatchState(inputState);
  if (handIndices.length > 0) {
    resolveDeployForSide(state, side, handIndices, catalog, onEvent);
    reconcilePassiveAuras(state, catalog);
    syncHandCount(state);
  }
  state.actionLog?.push({
    round: state.roundNumber,
    actor: side,
    actionType: 'DEPLOY_BATCH',
    payload: { handIndices },
  });
  const newEvents = (state.eventLog ?? []).slice(prevLen);
  return { state, newEvents };
}

/**
 * Step 4 — Active Player Hero Mana, 100-Mana Hero Skill & Whakapapa Threshold Activation (Mandatory).
 * ONLY activeSide gains passive Mana (Turn 3+), fires activeSkill at 100 Mana, and activates its
 * highest unlocked Whakapapa skill (Tier 2 or 3).
 */
export function stepHeroPhase(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'HERO';

  const side = state.activeSide;
  const oppSide = getOppositeSide(side);
  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);

  // Passive +10 turn Mana from Turn 3 onward
  if (state.turnNumber >= 3) {
    applyHeroMana(heroState, 10);
  }

  // 100-Mana Hero Active Skill (Lv 1–10 Shard Scaling + Striking / Hook-Drag)
  const heroLevel = Math.max(1, Math.min(10, heroState.level ?? 1));
  if (heroState.currentMana >= heroDef.activeSkill.manaCost) {
    heroState.currentMana = 0;

    if (heroDef.activeSkill.strikeConfig) {
      const cfg = heroDef.activeSkill.strikeConfig;
      const totalHits = getHeroStrikeHits(heroLevel, cfg.hitsByLevel);
      const strikeDamage = getHeroStrikeDamage(heroLevel, cfg.baseDamage);

      for (let hitIndex = 0; hitIndex < totalHits; hitIndex++) {
        let targetLaneIndex = -1;
        let targetUnit: LaneUnit | null = null;

        for (let i = 0; i < state.lanes.length; i++) {
          const candidate = getLaneUnit(state, oppSide, i);
          if (!candidate || candidate.currentHp <= 0) continue;
          if (!targetUnit) {
            targetUnit = candidate;
            targetLaneIndex = i;
            continue;
          }
          if (cfg.targeting === 'STRONGEST_ENEMY') {
            if (
              candidate.currentAtk > targetUnit.currentAtk ||
              (candidate.currentAtk === targetUnit.currentAtk && candidate.currentHp > targetUnit.currentHp)
            ) {
              targetUnit = candidate;
              targetLaneIndex = i;
            }
          } else if (cfg.targeting === 'LOWEST_HP_ENEMY') {
            if (candidate.currentHp < targetUnit.currentHp) {
              targetUnit = candidate;
              targetLaneIndex = i;
            }
          }
        }

        if (!targetUnit || targetLaneIndex === -1) break;

        let draggedToFront = false;
        if (cfg.dragToFrontLane && targetLaneIndex > 0) {
          const fromIdx = targetLaneIndex;
          const draggedUnit = targetUnit;
          const draggedTerrain = getLaneTerrain(state, oppSide, fromIdx);

          for (let shiftIdx = fromIdx; shiftIdx > 0; shiftIdx--) {
            setLaneUnit(state, oppSide, shiftIdx, getLaneUnit(state, oppSide, shiftIdx - 1));
            if (state.terrainPersistence === 'card-linked') {
              setLaneTerrain(state, oppSide, shiftIdx, getLaneTerrain(state, oppSide, shiftIdx - 1));
            }
          }
          setLaneUnit(state, oppSide, 0, draggedUnit);
          if (state.terrainPersistence === 'card-linked') {
            setLaneTerrain(state, oppSide, 0, draggedTerrain);
          }

          reconcilePassiveAuras(state, catalog);
          targetLaneIndex = 0;
          draggedToFront = true;
          emit(
            state,
            {
              type: 'UNIT_DRAGGED_TO_FRONT',
              payload: {
                instanceId: draggedUnit.instanceId,
                side: oppSide,
                fromLaneIndex: fromIdx,
                toLaneIndex: 0,
              },
            },
            onEvent
          );
        }

        const stoneskin = getStoneskinValue(targetUnit, catalog);
        const dmgRes = applyDamageToUnit(targetUnit, strikeDamage, {
          isPhysical: true,
          bypassBarrier: false,
          stoneskinValue: stoneskin,
        });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);

        if (hitIndex === 0 && heroDef.talents.includes('talent_sun_snare_01') && targetUnit.currentHp > 0) {
          addOrRefreshStatus(targetUnit, { type: 'PARALYZE', duration: 1 });
          emit(
            state,
            {
              type: 'STATUS_APPLIED',
              payload: { targetInstanceId: targetUnit.instanceId, status: 'PARALYZE', duration: 1 },
            },
            onEvent
          );
        }

        emit(
          state,
          {
            type: 'HERO_STRIKE_RESOLVED',
            payload: {
              side,
              skillId: heroDef.activeSkill.id,
              hitIndex: hitIndex + 1,
              totalHits,
              targetInstanceId: targetUnit.instanceId,
              damage: dmgRes.totalEffectiveDamage,
              draggedToFront,
            },
          },
          onEvent
        );

        if (targetUnit.currentHp <= 0) {
          handleUnitDeath(
            state,
            oppSide,
            targetLaneIndex,
            catalog,
            onEvent,
            undefined,
            { entityType: 'HERO', id: heroDef.id, name: heroDef.name },
            dmgRes.totalEffectiveDamage
          );
        }
      }
    } else if (heroDef.activeSkill.id === 'leaf_bloom') {
      const healAmount = heroLevel >= 10 ? 1200 : heroLevel >= 5 ? 750 : 450;
      const barrierAmount = heroLevel >= 10 ? 500 : heroLevel >= 5 ? 250 : 0;
      const maxTerrainLane = heroLevel >= 5 ? 1 : 0;

      for (let i = 0; i < state.lanes.length; i++) {
        const ally = getLaneUnit(state, side, i);
        if (ally && ally.currentHp > 0) {
          const healRes = applyHealWithOverheal(state, side, i, ally, healAmount, catalog);
          recordHealingDelta(state, heroDef.id, healRes.healed + healRes.barrierGained);
          if (barrierAmount > 0) {
            const gained = applyBarrier(ally, barrierAmount, { stack: true });
            if (gained > 0) {
              recordHealingDelta(state, heroDef.id, gained);
              emit(
                state,
                {
                  type: 'STATUS_APPLIED',
                  payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 },
                },
                onEvent
              );
            }
          }
          if (heroLevel >= 10) {
            const removed = removeStatuses(ally, CLEANSE_PRIORITY, 5);
            if (removed.length > 0) {
              emit(
                state,
                {
                  type: 'STATUS_CLEANSED',
                  payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed },
                },
                onEvent
              );
            }
          }
        }
      }
      for (let li = 0; li <= maxTerrainLane; li++) {
        ensureLaneExists(state, li, side, onEvent);
        const prevOwn = getLaneTerrain(state, side, li);
        if (prevOwn !== 'TANE_MAHUTA') {
          setLaneTerrain(state, side, li, 'TANE_MAHUTA');
          emit(
            state,
            {
              type: 'TERRAIN_CHANGED',
              payload: { laneIndex: li, side, terrain: 'TANE_MAHUTA' },
            },
            onEvent
          );
        }
        const prevOpp = getLaneTerrain(state, oppSide, li);
        if (prevOpp === 'WHIRO') {
          setLaneTerrain(state, oppSide, li, 'TANE_MAHUTA');
          emit(
            state,
            {
              type: 'TERRAIN_OVERRIDDEN',
              payload: { laneIndex: li, side: oppSide, newTerrain: 'TANE_MAHUTA', oldTerrain: 'WHIRO' },
            },
            onEvent
          );
        }
      }
    } else if (heroDef.activeSkill.id === 'rarohenga_curse') {
      const maxTerrainLane = heroLevel >= 5 ? 1 : 0;
      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (enemy && enemy.currentHp > 0) {
          addOrRefreshStatus(enemy, { type: 'MAKUTU_SEAL', duration: 2 });
          emit(
            state,
            {
              type: 'STATUS_APPLIED',
              payload: { targetInstanceId: enemy.instanceId, status: 'MAKUTU_SEAL', duration: 2 },
            },
            onEvent
          );
          if (heroLevel >= 5 && heroLevel < 10) {
            addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: 200 });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 99 },
              },
              onEvent
            );
          }
          if (heroLevel >= 10) {
            const dmgRes = applyDamageToUnit(enemy, 450, {
              isPhysical: false,
              bypassBarrier: true,
              stoneskinValue: 0,
            });
            recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
            if (enemy.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                i,
                catalog,
                onEvent,
                undefined,
                { entityType: 'HERO', id: heroDef.id, name: heroDef.name },
                dmgRes.totalEffectiveDamage
              );
            }
          }
        }
      }
      if (heroLevel >= 10) {
        setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), 2));
        emit(
          state,
          {
            type: 'GRAVEYARD_SEALED',
            payload: { targetSide: oppSide, duration: 2, sourceInstanceId: heroDef.id },
          },
          onEvent
        );
      }
      for (let li = 0; li <= maxTerrainLane; li++) {
        ensureLaneExists(state, li, side, onEvent);
        const prevOwn = getLaneTerrain(state, side, li);
        if (prevOwn !== 'WHIRO') {
          setLaneTerrain(state, side, li, 'WHIRO');
          emit(
            state,
            {
              type: 'TERRAIN_CHANGED',
              payload: { laneIndex: li, side, terrain: 'WHIRO' },
            },
            onEvent
          );
        }
      }
      reconcilePassiveAuras(state, catalog);
    }

    emit(
      state,
      {
        type: 'HERO_SKILL_FIRED',
        payload: { side, skillId: heroDef.activeSkill.id, rank: heroLevel },
      },
      onEvent
    );
  }

  // Whakapapa Threshold Check — execute highest active unlocked tier (2, 4, 6, 8, or 10)
  const factionCount = countFriendlyFactionUnits(state, side, heroDef.faction, catalog);
  const unlockedActiveTiers = heroDef.learnedWhakapapaTiers
    .filter((tier) => tier <= factionCount)
    .sort((a, b) => b - a);

  if (unlockedActiveTiers.length > 0) {
    const highestTier = unlockedActiveTiers[0];
    const wpSkill = heroDef.whakapapaSkills.find((s) => s.tier === highestTier);
    if (wpSkill) {
      if (wpSkill.effectType === 'HEAL' && wpSkill.target === 'LOWEST_HP_ALLY') {
        const lowest = findLowestHpRatioAlly(state, side);
        if (lowest) {
          const healRes = applyHealWithOverheal(
            state,
            side,
            lowest.laneIndex,
            lowest.unit,
            wpSkill.value,
            catalog
          );
          if ((healRes.healed > 0 || healRes.barrierGained > 0) && heroDef.faction === 'TANE_MAHUTA') {
            applyHeroMana(heroState, FACTION_TRIGGER_MANA);
          }
        }
      } else if (wpSkill.effectType === 'HEAL' && wpSkill.target === 'ALL_ALLIES') {
        // Tier 10: Te Wao Nui Ascension (Heal 800 + 600 Barrier to all active allies)
        let healedAny = false;
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0) {
            const healRes = applyHealWithOverheal(state, side, i, ally, wpSkill.value, catalog);
            if (healRes.healed > 0 || healRes.barrierGained > 0) healedAny = true;
            if (highestTier >= 10) {
              const gained = applyBarrier(ally, 600, { stack: true });
              if (gained > 0) {
                emit(
                  state,
                  {
                    type: 'STATUS_APPLIED',
                    payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 },
                  },
                  onEvent
                );
              }
            }
          }
        }
        if (healedAny && heroDef.faction === 'TANE_MAHUTA') {
          applyHeroMana(heroState, FACTION_TRIGGER_MANA);
        }
      } else if (wpSkill.effectType === 'BARRIER' && wpSkill.target === 'ALL_ALLIES') {
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0) {
            const gained = applyBarrier(ally, wpSkill.value, { stack: true });
            if (gained > 0) {
              emit(
                state,
                {
                  type: 'STATUS_APPLIED',
                  payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 },
                },
                onEvent
              );
            }
          }
        }
      } else if (wpSkill.effectType === 'CLEANSE' && wpSkill.target === 'ALL_ALLIES') {
        // Tier 6: Whakanoa Dawn (Cleanse all Mākutu & negative debuffs from all allies)
        let cleansedAny = false;
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0) {
            const removed = removeStatuses(ally, CLEANSE_PRIORITY, wpSkill.value);
            if (removed.length > 0) {
              cleansedAny = true;
              emit(
                state,
                {
                  type: 'STATUS_CLEANSED',
                  payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed },
                },
                onEvent
              );
            }
          }
          const laneStatuses = getLaneStatuses(state, side, i);
          if (laneStatuses.length > 0) {
            laneStatuses.splice(0, wpSkill.value);
            cleansedAny = true;
          }
        }
        if (cleansedAny) {
          if (heroDef.faction === 'TANE_MAHUTA') {
            applyHeroMana(heroState, FACTION_TRIGGER_MANA);
          }
          reconcilePassiveAuras(state, catalog);
        }
      } else if (wpSkill.effectType === 'BUFF' && wpSkill.target === 'ALL_ALLIES') {
        // Tier 8: Tōtara Surge (+250 ATK to all active non-silenced allies)
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
            ally.currentAtk += wpSkill.value;
          }
        }
      } else if (wpSkill.effectType === 'BLIGHT' && wpSkill.target === 'ALL_ENEMIES') {
        // Tier 6: Abyssal Blight (Blight 240 to all enemies)
        for (let i = 0; i < state.lanes.length; i++) {
          const enemy = getLaneUnit(state, oppSide, i);
          if (enemy && enemy.currentHp > 0) {
            addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: wpSkill.value });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 99 },
              },
              onEvent
            );
          }
        }
      } else if (wpSkill.effectType === 'DRAIN' && wpSkill.target === 'LOWEST_HP_ENEMY') {
        const lowest = findLowestHpEnemy(state, side);
        if (lowest) {
          applyDrainToEnemy(
            state,
            side,
            lowest.laneIndex,
            wpSkill.value,
            { mode: 'HERO' },
            catalog,
            onEvent
          );
        }
      } else if (wpSkill.effectType === 'DRAIN' && wpSkill.target === 'ALL_ENEMIES') {
        // Tier 10: Rarohenga Eclipse (Drain 500 from all enemies + seal Enemy Graveyard 2 turns)
        for (let i = 0; i < state.lanes.length; i++) {
          const enemy = getLaneUnit(state, oppSide, i);
          if (enemy && enemy.currentHp > 0) {
            applyDrainToEnemy(state, side, i, wpSkill.value, { mode: 'HERO' }, catalog, onEvent);
          }
        }
        if (highestTier >= 10) {
          setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), 2));
          emit(
            state,
            {
              type: 'GRAVEYARD_SEALED',
              payload: { targetSide: oppSide, duration: 2, sourceInstanceId: heroDef.id },
            },
            onEvent
          );
        }
      } else if (wpSkill.effectType === 'MAKUTU_BACKLASH' && wpSkill.target === 'ALL_ENEMIES') {
        let appliedAny = false;
        for (let i = 0; i < state.lanes.length; i++) {
          const enemy = getLaneUnit(state, oppSide, i);
          if (enemy && enemy.currentHp > 0) {
            addOrRefreshStatus(enemy, {
              type: 'MAKUTU_BACKLASH',
              duration: 2,
              value: wpSkill.value,
            });
            appliedAny = true;
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: {
                  targetInstanceId: enemy.instanceId,
                  status: 'MAKUTU_BACKLASH',
                  duration: 2,
                },
              },
              onEvent
            );
          }
        }
        if (appliedAny && heroDef.faction === 'WHIRO') {
          applyHeroMana(heroState, FACTION_TRIGGER_MANA);
        }
      } else if (wpSkill.effectType === 'REVIVE' && wpSkill.target === 'FRIENDLY_GRAVEYARD') {
        for (let r = 0; r < wpSkill.value; r++) {
          resurrectFromGraveyard(
            state,
            side,
            { destination: 'BATTLEFIELD', selection: 'RANDOM', hpRatio: 0.5, sourceInstanceId: heroDef.id },
            catalog,
            onEvent
          );
        }
      }

      emit(
        state,
        {
          type: 'WHAKAPAPA_TRIGGERED',
          payload: { side, tier: highestTier, faction: heroDef.faction },
        },
        onEvent
      );
    }
  }

  state.activePhase = 'COMBAT';
  return state;
}

/**
 * Step 5 — Sequential Left-to-Right Lane Combat (Lanes 0 → 4, activeSide Attacking ONLY).
 * Defender units do NOT make normal attacks; they strictly defend with Barriers/Stoneskin
 * and reactive death/defense triggers (e.g., ON_DEATH Revive).
 */
export function stepLaneCombat(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'COMBAT';

  const side = state.activeSide;
  const oppSide = getOppositeSide(side);
  const friendlyHero = getHeroState(state, side);
  const friendlyHeroDef = getHeroDefinition(friendlyHero.definitionId, catalog);

  // Pre-attack TURN_START skills on activeSide (e.g., Whakanoa Purify cleanses Mākutu BEFORE backlash triggers)
  for (let laneIdx = 0; laneIdx < state.lanes.length; laneIdx++) {
    const unit = getLaneUnit(state, side, laneIdx);
    if (!unit || unit.currentHp <= 0) continue;
    if (hasStatus(unit, 'FREEZE')) continue;
    const def = getCardDefinition(unit.cardId, catalog);
    for (const skill of getActiveSkills(unit, def)) {
      if (skill.trigger === 'TURN_START' && skill.effectType === 'CLEANSE') {
        executeCleanse(state, side, laneIdx, unit, skill, catalog, onEvent);
      }
    }
  }

  // Sequential Lane Loop (Lanes 0 → active lanes.length - 1, activeSide attacking only)
  for (let laneIndex = 0; laneIndex < state.lanes.length; laneIndex++) {
    const attacker = getLaneUnit(state, side, laneIndex);
    if (!attacker || attacker.currentHp <= 0) continue;

    // FREEZE skips skills + physical attack and decrements Freeze duration
    const freezeStatus = getStatus(attacker, 'FREEZE');
    if (freezeStatus) {
      freezeStatus.duration -= 1;
      if (freezeStatus.duration <= 0) {
        attacker.activeStatuses = attacker.activeStatuses.filter((s) => s.type !== 'FREEZE');
      }
      continue;
    }

    const attackerDef = getCardDefinition(attacker.cardId, catalog);
    const attackerFaction = attackerDef.traits[0];
    const onAttackSkills = getActiveSkills(attacker, attackerDef).filter(
      (s) => s.trigger === 'ON_ATTACK'
    );
    const canPhysicalAttack = !hasStatus(attacker, 'PARALYZE');

    // 5a. Active Unit ON_ATTACK Skills
    for (const skill of onAttackSkills) {
      if (attacker.currentHp <= 0) break;

      if (skill.effectType === 'BLIGHT') {
        const defender = getLaneUnit(state, oppSide, laneIndex);
        if (defender && defender.currentHp > 0) {
          addOrRefreshStatus(defender, { type: 'BLIGHT', duration: 99, value: skill.value });
          emit(
            state,
            {
              type: 'STATUS_APPLIED',
              payload: { targetInstanceId: defender.instanceId, status: 'BLIGHT', duration: 99 },
            },
            onEvent
          );
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'BLIGHT',
                targetInstanceIds: [defender.instanceId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'MANA_GAIN') {
        applyHeroMana(friendlyHero, skill.value);
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: attacker.instanceId,
              skillId: skill.id,
              effectType: 'MANA_GAIN',
              targetInstanceIds: [friendlyHeroDef.id],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'MAKUTU_BACKLASH') {
        const targets: LaneUnit[] = [];
        if (skill.target === 'LANE_ENEMY') {
          const def = getLaneUnit(state, oppSide, laneIndex);
          if (def && def.currentHp > 0) targets.push(def);
        } else if (skill.target === 'ALL_ENEMIES') {
          for (let li = 0; li < state.lanes.length; li++) {
            const def = getLaneUnit(state, oppSide, li);
            if (def && def.currentHp > 0) targets.push(def);
          }
        }
        if (targets.length > 0) {
          for (const t of targets) {
            addOrRefreshStatus(t, {
              type: 'MAKUTU_BACKLASH',
              duration: 2,
              value: skill.value,
            });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: {
                  targetInstanceId: t.instanceId,
                  status: 'MAKUTU_BACKLASH',
                  duration: 2,
                },
              },
              onEvent
            );
          }
          if (friendlyHeroDef.faction === 'WHIRO') {
            applyHeroMana(friendlyHero, FACTION_TRIGGER_MANA);
          }
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'MAKUTU_BACKLASH',
                targetInstanceIds: targets.map((t) => t.instanceId),
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'DRAIN') {
        const { targetInstanceId } = applyDrainToEnemy(
          state,
          side,
          laneIndex,
          skill.value,
          { mode: 'UNIT', laneIndex, unit: attacker },
          catalog,
          onEvent,
          attacker
        );
        if (targetInstanceId) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'DRAIN',
                targetInstanceIds: [targetInstanceId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'REVIVE' && skill.target === 'FRIENDLY_GRAVEYARD') {
        const isKaranga = skill.id.toLowerCase().includes('karanga');
        const revivedIds: string[] = [];
        for (let r = 0; r < skill.value; r++) {
          const res = resurrectFromGraveyard(
            state,
            side,
            isKaranga
              ? { destination: 'HAND', selection: 'HIGHEST_ATK', waitReduction: 1, sourceInstanceId: attacker.instanceId }
              : { destination: 'BATTLEFIELD', selection: 'RANDOM', hpRatio: 0.5, sourceInstanceId: attacker.instanceId },
            catalog,
            onEvent
          );
          if (res) revivedIds.push(res.instanceId);
        }
        if (revivedIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'REVIVE',
                targetInstanceIds: revivedIds,
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'GRAVEYARD_SEAL' && skill.target === 'ENEMY_GRAVEYARD') {
        const duration = Math.max(1, skill.value || 2);
        setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), duration));
        emit(
          state,
          {
            type: 'GRAVEYARD_SEALED',
            payload: { targetSide: oppSide, duration, sourceInstanceId: attacker.instanceId },
          },
          onEvent
        );
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: attacker.instanceId,
              skillId: skill.id,
              effectType: 'GRAVEYARD_SEAL',
              targetInstanceIds: [`${oppSide.toLowerCase()}_graveyard`],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'EXILE_GRAVEYARD' && skill.target === 'ENEMY_GRAVEYARD') {
        const exiledIds = exileHighestAtkFromEnemyGraveyard(
          state,
          side,
          skill.value,
          attacker.instanceId,
          catalog,
          onEvent
        );
        if (exiledIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'EXILE_GRAVEYARD',
                targetInstanceIds: exiledIds,
              },
            },
            onEvent
          );
        }
      }
    }

    // 5b. Mākutu Backlash Check on Attacker (before physical strike)
    const willStrike = canPhysicalAttack || onAttackSkills.length > 0;
    if (willStrike && attacker.currentHp > 0) {
      const backlash = getStatus(attacker, 'MAKUTU_BACKLASH');
      if (backlash) {
        const backlashDmg = backlash.value ?? 0;
        const atkLoss = Math.round(backlashDmg / 4);
        applyDamageToUnit(attacker, backlashDmg, {
          isPhysical: false,
          bypassBarrier: true,
          stoneskinValue: 0,
        });
        attacker.currentAtk = Math.max(0, attacker.currentAtk - atkLoss);
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: attacker.instanceId,
              skillId: 'makutu_backlash_trigger',
              effectType: 'MAKUTU_BACKLASH',
              targetInstanceIds: [attacker.instanceId],
            },
          },
          onEvent
        );
        if (attacker.currentHp <= 0) {
          handleUnitDeath(state, side, laneIndex, catalog, onEvent);
          continue;
        }
      }
    }

    // 5c. Physical Strike (unless PARALYZE)
    if (canPhysicalAttack && getLaneUnit(state, side, laneIndex) === attacker && attacker.currentHp > 0) {
      let effectiveAtk = attacker.currentAtk;
      if (isWhiroTerrainThreat(state, side, laneIndex, attackerFaction)) {
        effectiveAtk = Math.round(effectiveAtk * 0.9);
      }

      const defender = getLaneUnit(state, oppSide, laneIndex);
      if (defender && defender.currentHp > 0) {
        const defenderDef = getCardDefinition(defender.cardId, catalog);
        const defenderFaction = defenderDef.traits[0];
        const isCounter = isCounterFaction(attackerFaction, defenderFaction);
        const multiplier = getFactionDamageMultiplier(attackerFaction, defenderFaction);
        const rawDamage = Math.round(effectiveAtk * multiplier);
        const stoneskin = getStoneskinValue(defender, catalog);

        const result = applyDamageToUnit(defender, rawDamage, {
          isPhysical: true,
          bypassBarrier: false,
          stoneskinValue: stoneskin,
        });
        recordDamageDelta(state, attacker.cardId, result.totalEffectiveDamage);

        emit(
          state,
          {
            type: 'ATTACK_RESOLVED',
            payload: {
              laneIndex,
              attackerSide: side,
              damage: result.totalEffectiveDamage,
              isCounterMatchup: isCounter,
              hitHeroDirectly: false,
            },
          },
          onEvent
        );

        // 5d. Death & Reactive Defense (ON_DEATH Revive / 5-Star Disposal Exile)
        if (defender.currentHp <= 0) {
          handleUnitDeath(
            state,
            oppSide,
            laneIndex,
            catalog,
            onEvent,
            attacker,
            { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name },
            result.totalEffectiveDamage
          );
        }
      } else {
        // Direct strike on opposing Hero
        const oppHero = getHeroState(state, oppSide);
        const oppHeroDef = getHeroDefinition(oppHero.definitionId, catalog);
        const isCounter = isCounterFaction(attackerFaction, oppHeroDef.faction);
        const multiplier = getFactionDamageMultiplier(attackerFaction, oppHeroDef.faction);
        const damage = Math.round(effectiveAtk * multiplier);

        const actualDamage = applyHeroDamageWithMana(oppHero, damage);
        recordDamageDelta(state, attacker.cardId, actualDamage);
        emit(
          state,
          {
            type: 'ATTACK_RESOLVED',
            payload: {
              laneIndex,
              attackerSide: side,
              damage: actualDamage,
              isCounterMatchup: isCounter,
              hitHeroDirectly: true,
            },
          },
          onEvent
        );
      }
    }
  }

  state.activePhase = 'VICTORY_CHECK';
  return state;
}

/**
 * Step 6 — Active Player Round-End Effects, Victory Check & Turn Handoff.
 * Runs activeSide's ROUND_END skills, Blight DoT ticks, Terrain ticks, and status countdowns,
 * checks Victory/Sudden Death, then flips activeSide and increments turnNumber.
 */
export function stepVictoryCheck(
  inputState: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'VICTORY_CHECK';

  if (state.winner) {
    return state;
  }

  const side = state.activeSide;
  const oppSide = getOppositeSide(side);
  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);

  // 1. Active Player ROUND_END unit skills (ngahere_mend_4, whakanoa_aura, blight_4)
  for (let laneIdx = 0; laneIdx < state.lanes.length; laneIdx++) {
    const unit = getLaneUnit(state, side, laneIdx);
    if (!unit || unit.currentHp <= 0) continue;
    if (hasStatus(unit, 'FREEZE')) continue;

    const def = getCardDefinition(unit.cardId, catalog);
    for (const skill of getActiveSkills(unit, def)) {
      if (skill.trigger !== 'ROUND_END') continue;

      if (skill.effectType === 'HEAL' && skill.target === 'LOWEST_HP_ALLY') {
        const lowest = findLowestHpRatioAlly(state, side);
        if (lowest) {
          const healRes = applyHealWithOverheal(
            state,
            side,
            lowest.laneIndex,
            lowest.unit,
            skill.value,
            catalog
          );
          if (healRes.healed > 0 || healRes.barrierGained > 0) {
            recordHealingDelta(state, unit.cardId, healRes.healed + healRes.barrierGained);
            if (heroDef.faction === 'TANE_MAHUTA') {
              applyHeroMana(heroState, FACTION_TRIGGER_MANA);
            }
            emit(
              state,
              {
                type: 'SKILL_TRIGGERED',
                payload: {
                  sourceInstanceId: unit.instanceId,
                  skillId: skill.id,
                  effectType: 'HEAL',
                  targetInstanceIds: [lowest.unit.instanceId],
                },
              },
              onEvent
            );
          }
        }
      } else if (skill.effectType === 'CLEANSE') {
        executeCleanse(state, side, laneIdx, unit, skill, catalog, onEvent);
      } else if (skill.effectType === 'BLIGHT' && skill.target === 'LANE_ENEMY') {
        const enemy = getLaneUnit(state, oppSide, laneIdx);
        if (enemy && enemy.currentHp > 0) {
          addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: skill.value });
          emit(
            state,
            {
              type: 'STATUS_APPLIED',
              payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 99 },
            },
            onEvent
          );
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'BLIGHT',
                targetInstanceIds: [enemy.instanceId],
              },
            },
            onEvent
          );
        }
      }
    }
  }

  // 2. Blight DoT ticks on activeSide's units
  for (let laneIdx = 0; laneIdx < state.lanes.length; laneIdx++) {
    const unit = getLaneUnit(state, side, laneIdx);
    if (!unit || unit.currentHp <= 0) continue;
    const blight = getStatus(unit, 'BLIGHT');
    if (!blight || !blight.value) continue;

    applyDamageToUnit(unit, blight.value, {
      isPhysical: false,
      bypassBarrier: false,
      stoneskinValue: 0,
    });
    if (unit.currentHp <= 0) {
      handleUnitDeath(state, side, laneIdx, catalog, onEvent);
    }
  }

  // 3. Lane Terrain round-end ticks on activeSide's units
  for (let laneIdx = 0; laneIdx < state.lanes.length; laneIdx++) {
    const unit = getLaneUnit(state, side, laneIdx);
    if (!unit || unit.currentHp <= 0) continue;
    const def = getCardDefinition(unit.cardId, catalog);
    const faction = def.traits[0];
    const ownTerrain = getLaneTerrain(state, side, laneIdx);

    if (ownTerrain === 'TANE_MAHUTA' && !hasStatus(unit, 'MAKUTU_SEAL')) {
      const regen = Math.round(unit.maxHp * 0.05);
      applyHealWithOverheal(state, side, laneIdx, unit, regen, catalog);

      const rootBarrierSkill = getActiveSkills(unit, def).find(
        (s) => s.effectType === 'BARRIER' && s.name === 'Root Barrier'
      );
      if (rootBarrierSkill) {
        applyBarrier(unit, rootBarrierSkill.value, { stack: false });
      }
    } else if (isWhiroTerrainThreat(state, side, laneIdx, faction)) {
      const chipDmg = Math.round(unit.maxHp * 0.05);
      applyDamageToUnit(unit, chipDmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      if (unit.currentHp <= 0) {
        handleUnitDeath(state, side, laneIdx, catalog, onEvent);
      }
    }
  }

  // 4. Decrement timed unit & lane statuses on activeSide (and Graveyard seal timer)
  const curSeal = getGraveyardSealedTurns(state, side);
  if (curSeal > 0) {
    setGraveyardSealedTurns(state, side, curSeal - 1);
  }
  for (let laneIdx = 0; laneIdx < state.lanes.length; laneIdx++) {
    const unit = getLaneUnit(state, side, laneIdx);
    if (unit) {
      unit.activeStatuses = unit.activeStatuses.filter((status) => {
        if (!ROUND_END_TIMED_STATUSES.includes(status.type)) return true;
        status.duration -= 1;
        return status.duration > 0;
      });
    }

    const laneStatuses = getLaneStatuses(state, side, laneIdx);
    for (let i = laneStatuses.length - 1; i >= 0; i--) {
      laneStatuses[i].duration -= 1;
      if (laneStatuses[i].duration <= 0) {
        laneStatuses.splice(i, 1);
      }
    }
  }

  reconcilePassiveAuras(state, catalog);

  // 5. Sudden Death escalating fatigue damage at end of each full round from Round 20 onward
  const isEndOfRound = state.turnNumber % 2 === 0;
  if (state.roundNumber >= 20 && isEndOfRound) {
    const fatigueRatio = 0.05 * (state.roundNumber - 19);
    const pDmg = Math.round(state.playerHero.maxHp * fatigueRatio);
    const eDmg = Math.round(state.enemyHero.maxHp * fatigueRatio);
    state.playerHero.currentHp = Math.max(0, state.playerHero.currentHp - pDmg);
    state.enemyHero.currentHp = Math.max(0, state.enemyHero.currentHp - eDmg);
  }

  // 6. Victory Checks
  const playerDead = state.playerHero.currentHp <= 0;
  const enemyDead = state.enemyHero.currentHp <= 0;
  if (playerDead || enemyDead) {
    if (playerDead && enemyDead) {
      const pUnits = countBoardUnits(state, 'PLAYER');
      const eUnits = countBoardUnits(state, 'ENEMY');
      const winner: MatchWinner = pUnits > eUnits ? 'PLAYER' : eUnits > pUnits ? 'ENEMY' : 'DRAW';
      finalizeMatch(state, winner, 'HERO_DEATH', onEvent);
    } else {
      finalizeMatch(state, enemyDead ? 'PLAYER' : 'ENEMY', 'HERO_DEATH', onEvent);
    }
    return state;
  }

  const playerEmpty = countTotalUnits(state, 'PLAYER') === 0;
  const enemyEmpty = countTotalUnits(state, 'ENEMY') === 0;
  if (playerEmpty || enemyEmpty) {
    if (playerEmpty && enemyEmpty) {
      finalizeMatch(state, 'DRAW', 'BOARD_WIPE', onEvent);
    } else {
      finalizeMatch(state, enemyEmpty ? 'PLAYER' : 'ENEMY', 'BOARD_WIPE', onEvent);
    }
    return state;
  }

  if (state.roundNumber >= 30 && isEndOfRound) {
    const pPct = state.playerHero.currentHp / state.playerHero.maxHp;
    const ePct = state.enemyHero.currentHp / state.enemyHero.maxHp;
    if (Math.abs(pPct - ePct) > 1e-9) {
      finalizeMatch(state, pPct > ePct ? 'PLAYER' : 'ENEMY', 'SUDDEN_DEATH_TIMEOUT', onEvent);
    } else {
      const pUnits = countBoardUnits(state, 'PLAYER');
      const eUnits = countBoardUnits(state, 'ENEMY');
      const winner: MatchWinner = pUnits > eUnits ? 'PLAYER' : eUnits > pUnits ? 'ENEMY' : 'DRAW';
      finalizeMatch(state, winner, 'SUDDEN_DEATH_TIMEOUT', onEvent);
    }
    return state;
  }

  // 7. Turn Handoff to opposing player
  state.activeSide = oppSide;
  state.turnNumber += 1;
  state.roundNumber = Math.ceil(state.turnNumber / 2);
  state.activePhase = 'DRAW_TICK';
  return state;
}

/**
 * Executes the strict 6-step Auto-Battler Turn Loop for ONE single player turn (`state.activeSide`).
 */
export function resolveTurn(
  inputState: MatchState,
  actions: TurnActionInput = {},
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  if (inputState.winner) {
    return cloneMatchState(inputState);
  }
  if (inputState.activePhase === 'WERO') {
    throw new Error('Cannot resolve a turn while in WERO phase. Call applyWeroChoice first.');
  }

  let state = cloneMatchState(inputState);
  const actor = state.activeSide;
  const deployIndices = actor === 'PLAYER' ? actions.playerDeployIndices : actions.enemyDeployIndices;

  state.actionLog?.push({
    round: state.roundNumber,
    actor,
    actionType: 'TURN_DEPLOY',
    payload: { deployIndices },
  });

  state = stepRestackLeft(state, catalog, onEvent);
  state = stepDrawAndTick(state, catalog);
  state = stepDeployUnits(state, actions, catalog, onEvent);
  state = stepHeroPhase(state, catalog, onEvent);
  state = stepLaneCombat(state, catalog, onEvent);
  state = stepVictoryCheck(state, catalog, onEvent);

  return state;
}

/**
 * Deterministically reconstructs and replays a match from its MatchConfig and recorded actionLog.
 */
export function replayMatch(
  config: MatchConfig,
  actionLog: NonNullable<MatchState['actionLog']>,
  catalog: CardCatalog = DEFAULT_CATALOG
): MatchState {
  let state = createMatch(config, catalog);

  for (const entry of actionLog) {
    if (state.winner) break;

    if (entry.actionType === 'WERO') {
      const payload = entry.payload as unknown as WeroAction;
      state = applyWeroChoice(state, payload, catalog);
      continue;
    }

    if (entry.actionType === 'TURN_DEPLOY') {
      const deployIndices = entry.payload?.deployIndices as number[] | undefined;
      const turnInput: TurnActionInput =
        entry.actor === 'PLAYER'
          ? { playerDeployIndices: deployIndices }
          : { enemyDeployIndices: deployIndices };
      state = resolveTurn(state, turnInput, catalog);
    }
  }

  return state;
}
