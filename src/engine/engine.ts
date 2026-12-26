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
  getAtuaBaneBonusMultiplier,
  getBattleRushBonus,
  getBloodlustBonus,
  getCleaveRank,
  getCounterValue,
  getExecuteRank,
  getFactionDamageMultiplier,
  getGraveyardSealSourceId,
  getHeroSlayerRank,
  getHeroState,
  getLaneStatuses,
  getLaneTerrain,
  getLaneUnit,
  getMoanaShieldCap,
  getOppositeSide,
  getPierceRank,
  getQuickDeployReduction,
  getShatterBarrierRank,
  getStatus,
  getStoneskinValue,
  getSweepRatio,
  getUnitActiveTraits,
  getUnitDodgeChance,
  hasEternalAnchor,
  hasStatus,
  isCounterFaction,
  isWhiroTerrainThreat,
  pushEvent,
  reconcilePassiveAuras,
  removeStatuses,
  resolveDominantWhakapapaFaction,
  setLaneTerrain,
  setLaneUnit,
  stripPositiveBuffs,
  unitHasAnchor,
  unitHasDisposal,
  unitHasEyeOfTheStorm,
  unitHasRangatiraCommand,
  unitHasSoulReaper,
  unitHasSpellImmunity,
  unitHasTidalCycle,
  unitHasUnyielding,
} from './combatMath';
import {
  advanceMaramatakaIfNeeded,
  getHourlyMaramatakaState,
  getMaramatakaHealBarrierMultiplier,
  getMaramatakaTangaroaSkillMultiplier,
  getMaramatakaTawhiriSkillMultiplier,
  getMaramatakaTuAtkMultiplier,
  getMaramatakaTuHeroStrikeManaBonus,
  getMaramatakaWhiroPotencyMultiplier,
  shiftMaramatakaPhase,
} from './maramataka';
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
  type AtuaFaction,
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
  catalog: CardCatalog,
  defaultUnitLevel = 10
): Array<{ cardId: string; currentWait: number }> {
  const hand: Array<{ cardId: string; currentWait: number }> = [];
  for (let i = 0; i < count && deck.length > 0; i++) {
    const cardId = deck.shift()!;
    const cardDef = getCardDefinition(cardId, catalog);
    const reduction = getQuickDeployReduction(cardDef, defaultUnitLevel);
    // Active Turn-1 opening tempo: Wait 2 -> 1 (ticks to 0 on Turn 1), Wait 4 -> 3, Wait 6 -> 5
    hand.push({ cardId, currentWait: Math.max(1, cardDef.waitTime - 1 - reduction) });
  }
  return hand;
}

/**
 * Sets `side`'s terrain in `laneIndex` to `faction`, and applies Instant Lane Terrain Override
 * if the opposing terrain or occupying opposing unit is countered by `faction`.
 */
function applyLaneTerrainWithOverride(
  state: MatchState,
  side: Side,
  laneIndex: number,
  faction: LaneState['playerTerrain'],
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  const oldOwn = getLaneTerrain(state, side, laneIndex);
  if (oldOwn !== faction) {
    setLaneTerrain(state, side, laneIndex, faction);
    emit(
      state,
      { type: 'TERRAIN_CHANGED', payload: { laneIndex, side, terrain: faction } },
      onEvent
    );
  }
  if (faction === 'NEUTRAL') return;

  const oppSide = getOppositeSide(side);
  const oppTerrain = getLaneTerrain(state, oppSide, laneIndex);
  const oppUnit = getLaneUnit(state, oppSide, laneIndex);
  const oppUnitFaction = oppUnit ? getCardDefinition(oppUnit.cardId, catalog).traits[0] : null;
  const countersTerrain = oppTerrain !== 'NEUTRAL' && isCounterFaction(faction, oppTerrain);
  const countersUnit = oppUnitFaction !== null && isCounterFaction(faction, oppUnitFaction);

  // PapatÅ«Änuku's Eternal Anchor permanently guards all friendly lane terrains against enemy overrides
  if ((countersTerrain || countersUnit) && hasEternalAnchor(state, oppSide, catalog)) {
    return;
  }

  if (countersTerrain) {
    setLaneTerrain(state, oppSide, laneIndex, faction);
    emit(
      state,
      {
        type: 'TERRAIN_OVERRIDDEN',
        payload: { laneIndex, side: oppSide, newTerrain: faction, oldTerrain: oppTerrain },
      },
      onEvent
    );
  } else if (countersUnit && oppTerrain !== faction) {
    setLaneTerrain(state, oppSide, laneIndex, faction);
    if (oppTerrain !== 'NEUTRAL') {
      emit(
        state,
        {
          type: 'TERRAIN_OVERRIDDEN',
          payload: { laneIndex, side: oppSide, newTerrain: faction, oldTerrain: oppTerrain },
        },
        onEvent
      );
    } else {
      emit(
        state,
        { type: 'TERRAIN_CHANGED', payload: { laneIndex, side: oppSide, terrain: faction } },
        onEvent
      );
    }
  }
}

/**
 * Triggers Squall Haste if `unit` owns `squall_haste_*` and stands on Raging Squall terrain.
 */
function triggerSquallHasteIfApplicable(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unit: LaneUnit,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  if (getLaneTerrain(state, side, laneIndex) !== 'TAWHIRIMATEA') return;
  const def = getCardDefinition(unit.cardId, catalog);
  const hasteSkills = getActiveSkills(unit, def).filter((s) => s.id.startsWith('squall_haste'));
  if (hasteSkills.length === 0) return;

  const hand = getHand(state, side);
  const totalReduction = hasteSkills.reduce((sum, s) => sum + s.value, 0);
  const affected: string[] = [];
  for (const hCard of hand) {
    const hDef = getCardDefinition(hCard.cardId, catalog);
    if (hDef.traits.includes('TAWHIRIMATEA') && hCard.currentWait > 0) {
      hCard.currentWait = Math.max(0, hCard.currentWait - totalReduction);
      affected.push(hCard.cardId);
    }
  }
  if (affected.length > 0) {
    emit(
      state,
      {
        type: 'SKILL_TRIGGERED',
        payload: {
          sourceInstanceId: unit.instanceId,
          skillId: hasteSkills[0].id,
          effectType: 'HASTEN',
          targetInstanceIds: affected,
        },
      },
      onEvent
    );
  }
}

/**
 * Pushes the lowest-Wait non-anchored card in `targetSide`'s Hand back by `delayAmount`.
 */
function applyUndertowDelay(
  state: MatchState,
  targetSide: Side,
  delayAmount: number,
  catalog: CardCatalog
): string | null {
  const hand = getHand(state, targetSide);
  let chosenIdx = -1;
  let lowestWait = Infinity;
  for (let i = 0; i < hand.length; i++) {
    const def = getCardDefinition(hand[i].cardId, catalog);
    const hasAnchor = def.skills.some((s) => s.id.startsWith('anchor'));
    if (hasAnchor) continue;
    if (hand[i].currentWait < lowestWait) {
      lowestWait = hand[i].currentWait;
      chosenIdx = i;
    }
  }
  if (chosenIdx === -1) return null;
  hand[chosenIdx].currentWait += delayAmount;
  return hand[chosenIdx].cardId;
}

/**
 * Tide Shifts the unit at `(targetSide, fromLaneIndex)` to a different lane index.
 * Respects Anchor / Punga immunity and creates an open lane (up to MAX_LANES) if needed.
 */
function applyTideShift(
  state: MatchState,
  targetSide: Side,
  fromLaneIndex: number,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): { shifted: boolean; toLaneIndex: number; targetInstanceId?: string } {
  const target = getLaneUnit(state, targetSide, fromLaneIndex);
  if (!target || target.currentHp <= 0) {
    return { shifted: false, toLaneIndex: fromLaneIndex };
  }
  if (unitHasAnchor(target, catalog)) {
    return { shifted: false, toLaneIndex: fromLaneIndex, targetInstanceId: target.instanceId };
  }

  let toLaneIndex = -1;
  for (let i = state.lanes.length - 1; i >= 0; i--) {
    if (i !== fromLaneIndex && getLaneUnit(state, targetSide, i) === null) {
      toLaneIndex = i;
      break;
    }
  }
  if (toLaneIndex === -1 && state.lanes.length < MAX_LANES) {
    toLaneIndex = state.lanes.length;
    ensureLaneExists(state, toLaneIndex, targetSide, onEvent);
  }
  if (toLaneIndex === -1) {
    // Board completely full -> swap with rightmost different lane
    toLaneIndex = fromLaneIndex === state.lanes.length - 1 ? 0 : state.lanes.length - 1;
    if (toLaneIndex === fromLaneIndex) {
      return { shifted: false, toLaneIndex: fromLaneIndex, targetInstanceId: target.instanceId };
    }
  }

  const displaced = getLaneUnit(state, targetSide, toLaneIndex);
  setLaneUnit(state, targetSide, toLaneIndex, target);
  setLaneUnit(state, targetSide, fromLaneIndex, displaced);

  if (state.terrainPersistence === 'card-linked') {
    const tFrom = getLaneTerrain(state, targetSide, fromLaneIndex);
    const tTo = getLaneTerrain(state, targetSide, toLaneIndex);
    setLaneTerrain(state, targetSide, toLaneIndex, tFrom);
    setLaneTerrain(state, targetSide, fromLaneIndex, tTo);
  }

  reconcilePassiveAuras(state, catalog);
  emit(
    state,
    {
      type: 'TIDE_SHIFTED',
      payload: {
        unitInstanceId: target.instanceId,
        side: targetSide,
        fromLaneIndex,
        toLaneIndex,
      },
    },
    onEvent
  );

  const casterSide = getOppositeSide(targetSide);
  const casterHero = getHeroState(state, casterSide);
  if (getHeroDefinition(casterHero.definitionId, catalog).faction === 'TANGAROA') {
    applyHeroMana(casterHero, FACTION_TRIGGER_MANA);
  }

  return { shifted: true, toLaneIndex, targetInstanceId: target.instanceId };
}

/**
 * Fires Soul Reaper (+60 ATK, +100 Max HP & HP) on every living non-silenced Soul Reaper unit
 * across both sides whenever a creature enters either Graveyard.
 */
function triggerSoulReapers(
  state: MatchState,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  const sides: Side[] = ['PLAYER', 'ENEMY'];
  for (const s of sides) {
    for (let i = 0; i < state.lanes.length; i++) {
      const reaper = getLaneUnit(state, s, i);
      if (!reaper || reaper.currentHp <= 0) continue;
      if (!unitHasSoulReaper(reaper, catalog)) continue;
      if (hasStatus(reaper, 'MAKUTU_SEAL')) continue;
      reaper.currentAtk += 60;
      reaper.maxHp += 100;
      reaper.currentHp += 100;
      emit(
        state,
        {
          type: 'SKILL_TRIGGERED',
          payload: {
            sourceInstanceId: reaper.instanceId,
            skillId: 'soul_reaper',
            effectType: 'BUFF',
            targetInstanceIds: [reaper.instanceId],
          },
        },
        onEvent
      );
    }
  }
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
  entityType: 'CARD' | 'HERO' | 'EFFECT';
  id: string;
  name: string;
  causeLabel?: string;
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

  // Grant +12 Hero Mana to TÅ«matauenga killer hero on unit kill
  if (resolvedKiller?.entityType === 'CARD' && killerUnit) {
    const oppHero = getHeroState(state, getOppositeSide(side));
    if (getHeroDefinition(oppHero.definitionId, catalog).faction === 'TUMATAUENGA') {
      applyHeroMana(oppHero, FACTION_TRIGGER_MANA);
    }
  }

  // Tidal Cycle (once per match): on death returns to bottom of Deck instead of Graveyard and draws 1 card
  if (!isDisposed && unitHasTidalCycle(unit, catalog)) {
    if (!state.tidalCycleUsedIds) state.tidalCycleUsedIds = [];
    if (!state.tidalCycleUsedIds.includes(unit.cardId) && !unit.hasUsedTidalCycle) {
      state.tidalCycleUsedIds.push(unit.cardId);
      const deck = getDeck(state, side);
      deck.push(unit.cardId);
      const hand = getHand(state, side);
      if (hand.length < 5 && deck.length > 0) {
        const drawnId = deck.shift()!;
        const drawnDef = getCardDefinition(drawnId, catalog);
        const qd = getQuickDeployReduction(drawnDef, state.defaultUnitLevel ?? 10);
        hand.push({ cardId: drawnId, currentWait: Math.max(0, drawnDef.waitTime - qd) });
        syncHandCount(state);
        emit(
          state,
          {
            type: 'CARD_DRAWN',
            payload: {
              side,
              remainingDeckCount: deck.length,
              handIndex: hand.length - 1,
              cardId: drawnId,
            },
          },
          onEvent
        );
      }
      if (state.terrainPersistence === 'card-linked') {
        const prevTerrain = getLaneTerrain(state, side, laneIndex);
        if (prevTerrain !== 'NEUTRAL') {
          setLaneTerrain(state, side, laneIndex, 'NEUTRAL');
          emit(
            state,
            { type: 'TERRAIN_CHANGED', payload: { laneIndex, side, terrain: 'NEUTRAL' } },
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
            skillId: 'tidal_cycle',
            effectType: 'REVIVE',
            targetInstanceIds: [unit.cardId],
          },
        },
        onEvent
      );
      reconcilePassiveAuras(state, catalog);
      return;
    }
  }

  getGraveyard(state, side).push(unit.cardId);
  triggerSoulReapers(state, catalog, onEvent);

  const reviveSkill = getActiveSkills(unit, cardDef).find(
    (s) =>
      s.trigger === 'ON_DEATH' &&
      s.effectType === 'REVIVE' &&
      s.target === 'SELF' &&
      s.id !== 'tidal_cycle'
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
  if (cardDef.traits.length < 5 && getLaneTerrain(state, side, vacantLane) !== faction) {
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
  if (getActiveSkills(unit, cardDef).some((s) => s.id === 'tipua_alignment' || s.id === 'tipua_rebirth')) {
    alignTipuaForm(state, side, vacantLane, unit, catalog, onEvent, 'tipua_rebirth');
  }
  return { cardId, instanceId, destination: 'BATTLEFIELD', laneIndex: vacantLane };
}

export interface SendToDeckOptions {
  fromZone: 'BATTLEFIELD' | 'HAND' | 'GRAVEYARD';
  fromIndex: number;
  position: 'TOP' | 'BOTTOM';
  sourceInstanceId?: string;
}

/**
 * Pure deterministic handler for SEND_TO_DECK_TOP / SEND_TO_DECK_BOTTOM.
 * Removes a targeted unit/card (bypassing ON_DEATH & Graveyard), resets temporary
 * buffs/statuses, respects active IMMUNITY on battlefield units, inserts at deck index 0
 * ('TOP') or appends to end ('BOTTOM'), and emits CARD_SENT_TO_DECK.
 */
export function sendCardToDeck(
  state: MatchState,
  targetSide: Side,
  options: SendToDeckOptions,
  catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): { cardId: string; position: 'TOP' | 'BOTTOM'; remainingDeckCount: number } | null {
  const deck = getDeck(state, targetSide);
  let cardId: string | null = null;

  if (options.fromZone === 'BATTLEFIELD') {
    const unit = getLaneUnit(state, targetSide, options.fromIndex);
    if (!unit) return null;
    if (unitHasSpellImmunity(unit, catalog) || (unit.tempUnyieldingDuration ?? 0) > 0) {
      return null;
    }
    cardId = unit.cardId;
    setLaneUnit(state, targetSide, options.fromIndex, null);
    if (state.terrainPersistence === 'card-linked') {
      const prevTerrain = getLaneTerrain(state, targetSide, options.fromIndex);
      if (prevTerrain !== 'NEUTRAL') {
        setLaneTerrain(state, targetSide, options.fromIndex, 'NEUTRAL');
        emit(
          state,
          {
            type: 'TERRAIN_CHANGED',
            payload: { laneIndex: options.fromIndex, side: targetSide, terrain: 'NEUTRAL' },
          },
          onEvent
        );
      }
    }
    reconcilePassiveAuras(state, catalog);
  } else if (options.fromZone === 'HAND') {
    const hand = getHand(state, targetSide);
    if (options.fromIndex < 0 || options.fromIndex >= hand.length) return null;
    const [removed] = hand.splice(options.fromIndex, 1);
    cardId = removed.cardId;
    syncHandCount(state);
  } else {
    const gy = getGraveyard(state, targetSide);
    if (options.fromIndex < 0 || options.fromIndex >= gy.length) return null;
    const [removed] = gy.splice(options.fromIndex, 1);
    cardId = removed;
  }

  if (!cardId) return null;
  if (options.position === 'TOP') {
    deck.unshift(cardId);
  } else {
    deck.push(cardId);
  }

  emit(
    state,
    {
      type: 'CARD_SENT_TO_DECK',
      payload: {
        side: targetSide,
        cardId,
        fromZone: options.fromZone,
        fromIndex: options.fromIndex,
        position: options.position,
        remainingDeckCount: deck.length,
        sourceInstanceId: options.sourceInstanceId,
      },
    },
    onEvent
  );

  return { cardId, position: options.position, remainingDeckCount: deck.length };
}

export interface DiscardOptions {
  selection?: 'RANDOM' | 'HIGHEST_WAIT' | 'LOWEST_WAIT';
  sourceInstanceId?: string;
}

/**
 * Pure deterministic handler for DISCARD_CARD.
 * Removes `count` card(s) from target side's Hand directly into their Graveyard,
 * reveals the discarded cardId, bypasses battlefield ON_DEATH triggers, and emits CARD_DISCARDED.
 */
export function discardCardsFromHand(
  state: MatchState,
  targetSide: Side,
  count: number,
  options: DiscardOptions = {},
  _catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): string[] {
  const hand = getHand(state, targetSide);
  const gy = getGraveyard(state, targetSide);
  const selection = options.selection ?? 'RANDOM';
  const discarded: string[] = [];

  const totalToDiscard = Math.max(0, Math.min(count, hand.length));
  for (let i = 0; i < totalToDiscard; i++) {
    if (hand.length === 0) break;
    let chosenIdx = 0;
    if (hand.length > 1) {
      if (selection === 'HIGHEST_WAIT') {
        let bestWait = -1;
        for (let h = 0; h < hand.length; h++) {
          if (hand[h].currentWait > bestWait) {
            bestWait = hand[h].currentWait;
            chosenIdx = h;
          }
        }
      } else if (selection === 'LOWEST_WAIT') {
        let bestWait = Number.POSITIVE_INFINITY;
        for (let h = 0; h < hand.length; h++) {
          if (hand[h].currentWait < bestWait) {
            bestWait = hand[h].currentWait;
            chosenIdx = h;
          }
        }
      } else {
        const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, hand.length);
        state.rngCursor = roll.nextCursor;
        chosenIdx = roll.value;
      }
    }

    const [removed] = hand.splice(chosenIdx, 1);
    gy.push(removed.cardId);
    syncHandCount(state);
    discarded.push(removed.cardId);

    emit(
      state,
      {
        type: 'CARD_DISCARDED',
        payload: {
          side: targetSide,
          cardId: removed.cardId,
          handIndex: chosenIdx,
          remainingHandCount: hand.length,
          graveyardCount: gy.length,
          sourceInstanceId: options.sourceInstanceId,
        },
      },
      onEvent
    );
  }

  return discarded;
}

function findStrongestEnemyLane(
  state: MatchState,
  oppSide: Side
): { laneIndex: number; unit: LaneUnit } | null {
  let bestLane = -1;
  let bestUnit: LaneUnit | null = null;
  for (let i = 0; i < state.lanes.length; i++) {
    const candidate = getLaneUnit(state, oppSide, i);
    if (!candidate || candidate.currentHp <= 0) continue;
    if (
      !bestUnit ||
      candidate.currentAtk > bestUnit.currentAtk ||
      (candidate.currentAtk === bestUnit.currentAtk && candidate.currentHp > bestUnit.currentHp)
    ) {
      bestUnit = candidate;
      bestLane = i;
    }
  }
  return bestUnit && bestLane !== -1 ? { laneIndex: bestLane, unit: bestUnit } : null;
}

function dragEnemyUnitToFrontLane(
  state: MatchState,
  oppSide: Side,
  fromIdx: number,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): { laneIndex: number; draggedToFront: boolean } {
  if (fromIdx <= 0) return { laneIndex: fromIdx, draggedToFront: false };
  const draggedUnit = getLaneUnit(state, oppSide, fromIdx);
  if (!draggedUnit) return { laneIndex: fromIdx, draggedToFront: false };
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
  return { laneIndex: 0, draggedToFront: true };
}

/**
 * Aligns a 5-Trait Tipua unit (MÄui) to the player's highest active Atua Whakapapa,
 * locks its elemental form & lane terrain, and executes that form's entry/reshift effect.
 */
function alignTipuaForm(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unit: LaneUnit,
  catalog: CardCatalog,
  onEvent: EngineEventRecorder | undefined,
  triggerSkillId: 'tipua_alignment' | 'tipua_rebirth'
): AtuaFaction {
  const oppSide = getOppositeSide(side);
  const dominant = resolveDominantWhakapapaFaction(state, side, catalog, unit.instanceId);
  unit.activeTipuaForm = dominant;
  applyLaneTerrainWithOverride(state, side, laneIndex, dominant, catalog, onEvent);

  const unitDef = getCardDefinition(unit.cardId, catalog);
  const targetIds: string[] = [unit.instanceId];

  if (dominant === 'TANE_MAHUTA') {
    // KererÅ« guise: Whakanoa cleanse on self & adjacent allies + 350 Root Barrier on self
    for (const idx of [laneIndex - 1, laneIndex, laneIndex + 1]) {
      if (idx < 0 || idx >= state.lanes.length) continue;
      const ally = getLaneUnit(state, side, idx);
      if (!ally || ally.currentHp <= 0) continue;
      const removed = removeStatuses(ally, CLEANSE_PRIORITY, 2);
      if (removed.length > 0) {
        emit(
          state,
          { type: 'STATUS_CLEANSED', payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed } },
          onEvent
        );
        targetIds.push(ally.instanceId);
      }
    }
    const mult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
    const barrierVal = Math.round(350 * mult);
    const gained = applyBarrier(unit, barrierVal, { stack: false });
    if (gained > 0 || hasStatus(unit, 'BARRIER')) {
      recordHealingDelta(state, unit.cardId, gained);
      emit(
        state,
        { type: 'STATUS_APPLIED', payload: { targetInstanceId: unit.instanceId, status: 'BARRIER', duration: 99 } },
        onEvent
      );
    }
  } else if (dominant === 'TANGAROA') {
    // Te Matau-a-MÄui: Hook-Drag strongest enemy to Lane 0 + Undertow Delay
    const strongest = findStrongestEnemyLane(state, oppSide);
    if (strongest) {
      dragEnemyUnitToFrontLane(state, oppSide, strongest.laneIndex, catalog, onEvent);
      targetIds.push(strongest.unit.instanceId);
    }
    applyUndertowDelay(state, oppSide, 1, catalog);
  } else if (dominant === 'TAWHIRIMATEA') {
    // KÄhu flight: 220 aerial lightning AoE + Paralyze strongest non-Unyielding enemy
    const mult = getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA');
    const dmg = Math.round(220 * mult);
    for (let li = 0; li < state.lanes.length; li++) {
      const e = getLaneUnit(state, oppSide, li);
      if (!e || e.currentHp <= 0) continue;
      const res = applyDamageToUnit(e, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
      recordDamageDelta(state, unit.cardId, res.totalEffectiveDamage);
      targetIds.push(e.instanceId);
      if (e.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          li,
          catalog,
          onEvent,
          unit,
          { entityType: 'CARD', id: unit.cardId, name: unitDef.name },
          res.totalEffectiveDamage
        );
      }
    }
    const strongest = findStrongestEnemyLane(state, oppSide);
    if (strongest && !unitHasUnyielding(strongest.unit, catalog)) {
      addOrRefreshStatus(strongest.unit, { type: 'PARALYZE', duration: 1 });
      emit(
        state,
        { type: 'STATUS_APPLIED', payload: { targetInstanceId: strongest.unit.instanceId, status: 'PARALYZE', duration: 1 } },
        onEvent
      );
    }
  } else if (dominant === 'TUMATAUENGA') {
    // Sun-Snarer: Unyielding + +180 ATK + bind opposing lane enemy (Paralyze)
    unit.tempUnyieldingDuration = Math.max(unit.tempUnyieldingDuration ?? 0, 2);
    if (!hasStatus(unit, 'MAKUTU_SEAL')) {
      unit.currentAtk += 180;
    }
    const oppUnit = getLaneUnit(state, oppSide, laneIndex);
    if (oppUnit && oppUnit.currentHp > 0 && !unitHasUnyielding(oppUnit, catalog)) {
      addOrRefreshStatus(oppUnit, { type: 'PARALYZE', duration: 1 });
      targetIds.push(oppUnit.instanceId);
      emit(
        state,
        { type: 'STATUS_APPLIED', payload: { targetInstanceId: oppUnit.instanceId, status: 'PARALYZE', duration: 1 } },
        onEvent
      );
    }
  } else if (dominant === 'WHIRO') {
    // Shadow of Rarohenga: Backlash 260 on opposing/strongest enemy + Drain 240 HP to MÄui
    const oppUnit = getLaneUnit(state, oppSide, laneIndex) ?? findStrongestEnemyLane(state, oppSide)?.unit ?? null;
    if (oppUnit && oppUnit.currentHp > 0) {
      const mult = getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO');
      const backlashVal = Math.round(260 * mult);
      addOrRefreshStatus(oppUnit, { type: 'MAKUTU_BACKLASH', duration: 2, value: backlashVal });
      targetIds.push(oppUnit.instanceId);
      emit(
        state,
        { type: 'STATUS_APPLIED', payload: { targetInstanceId: oppUnit.instanceId, status: 'MAKUTU_BACKLASH', duration: 2 } },
        onEvent
      );
    }
    applyDrainToEnemy(
      state,
      side,
      laneIndex,
      Math.round(240 * getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO')),
      { mode: 'UNIT', laneIndex, unit },
      catalog,
      onEvent,
      unit
    );
  }

  emit(
    state,
    {
      type: 'SKILL_TRIGGERED',
      payload: {
        sourceInstanceId: unit.instanceId,
        skillId: triggerSkillId,
        effectType: 'BUFF',
        targetInstanceIds: targetIds,
      },
    },
    onEvent
  );
  return dominant;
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
  killerUnit?: LaneUnit,
  sourceSkillName?: string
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
              causeLabel: sourceSkillName
                ? `${getHeroDefinition(getHeroState(state, attackerSide).definitionId, catalog).name} (${sourceSkillName})`
                : undefined,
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

  const defaultUnitLevel = config.defaultUnitLevel ?? 10;
  const openingEvents: EngineEvent[] = [];

  const playerHand = drawOpeningHand(playerDeck, 3, catalog, defaultUnitLevel);
  playerHand.forEach((card, handIndex) => {
    openingEvents.push({
      type: 'CARD_DRAWN',
      payload: {
        side: 'PLAYER',
        remainingDeckCount: playerDeck.length + (playerHand.length - 1 - handIndex),
        handIndex,
        cardId: card.cardId,
      },
    });
  });

  const enemyHand = drawOpeningHand(enemyDeck, 3, catalog, defaultUnitLevel);
  enemyHand.forEach((card, handIndex) => {
    openingEvents.push({
      type: 'CARD_DRAWN',
      payload: {
        side: 'ENEMY',
        remainingDeckCount: enemyDeck.length + (enemyHand.length - 1 - handIndex),
        handIndex,
        cardId: card.cardId,
      },
    });
  });

  const turnOrderMode =
    config.turnOrderMode ??
    (config.firstPlayer === 'PLAYER'
      ? 'PLAYER_FIRST'
      : config.firstPlayer === 'ENEMY'
      ? 'ENEMY_FIRST'
      : 'RANDOM');

  let firstPlayer: Side;
  if (turnOrderMode === 'PLAYER_FIRST') {
    firstPlayer = 'PLAYER';
  } else if (turnOrderMode === 'ENEMY_FIRST') {
    firstPlayer = 'ENEMY';
  } else {
    const roll = nextInt(rngSeed, rngCursor, 2);
    rngCursor = roll.nextCursor;
    firstPlayer = roll.value === 0 ? 'PLAYER' : 'ENEMY';
  }

  return {
    matchId: config.matchId ?? `match_${rngSeed}`,
    turnNumber: 1,
    roundNumber: 1,
    activeSide: firstPlayer,
    activePhase: 'WERO',
    terrainPersistence: config.terrainPersistence ?? 'persistent',
    rngSeed,
    actionLog: [],
    eventLog: openingEvents,
    sessionRecordDeltas: {},
    careerKillBaseline: config.careerKillBaseline ? { ...config.careerKillBaseline } : {},
    maramatakaState:
      config.enableMaramataka === false
        ? undefined
        : getHourlyMaramatakaState(config.maramatakaTimestampMs ?? Date.now()),
    tidalCycleUsedIds: [],
    playerHero: {
      definitionId: playerHeroDef.id,
      currentHp: config.playerHeroHpOverride ?? playerHeroDef.baseHp,
      maxHp: config.playerHeroHpOverride ?? playerHeroDef.baseHp,
      currentMana: playerHeroDef.startingMana,
      level: Math.max(1, Math.min(10, config.playerHeroLevel ?? 1)),
    },
    enemyHero: {
      definitionId: enemyHeroDef.id,
      currentHp: config.enemyHeroHpOverride ?? enemyHeroDef.baseHp,
      maxHp: config.enemyHeroHpOverride ?? enemyHeroDef.baseHp,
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
    turnOrderMode,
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

  let affectedCardIndex: number | undefined;
  if (choice.type === 'MEASURED_RESPONSE') {
    const card = hand[choice.handIndex];
    if (!card) {
      throw new Error(`Invalid Wero Measured Response handIndex: ${choice.handIndex}`);
    }
    // Floor at 1 prior to Turn 2's tick so Player 2 gains fair catch-up without stealing Turn 1
    card.currentWait = Math.max(1, card.currentWait - 1);
    affectedCardIndex = choice.handIndex;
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

  emit(
    state,
    {
      type: 'WERO_RESOLVED',
      payload: {
        firstPlayer,
        responderSide: secondPlayer,
        choice: choice.type,
        affectedCardIndex,
      },
    },
    onEvent
  );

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
 * Step 1 â€” Active Player Restack Left.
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
 * Step 2 â€” Active Player Draw & Tick Timers.
 * ONLY activeSide draws 1 card (if Hand < 5) and decrements Wait Timers in Hand.
 */
export function stepDrawAndTick(
  inputState: MatchState,
  _catalog: CardCatalog = DEFAULT_CATALOG,
  onEvent?: EngineEventRecorder
): MatchState {
  const state = cloneMatchState(inputState);
  state.activePhase = 'DRAW_TICK';

  const side = state.activeSide;
  const hand = getHand(state, side);
  const deck = getDeck(state, side);

  if (hand.length < 5 && deck.length > 0) {
    const cardId = deck.shift()!;
    const cardDef = getCardDefinition(cardId, _catalog);
    const reduction = getQuickDeployReduction(cardDef, state.defaultUnitLevel ?? 10);
    hand.push({ cardId, currentWait: Math.max(0, cardDef.waitTime - reduction) });
    syncHandCount(state);
    emit(
      state,
      {
        type: 'CARD_DRAWN',
        payload: {
          side,
          remainingDeckCount: deck.length,
          handIndex: hand.length - 1,
          cardId,
        },
      },
      onEvent
    );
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

    // Check MÄkutu: Locked Lane penalty on target lane half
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

    // Dynamic Lane Terrain & Instant Lane Terrain Override across all 5 Atua matchups.
    // 5-Trait Tipua cards (MÄui) defer terrain assignment to `tipua_alignment` so they lock
    // directly into the player's dominant Whakapapa terrain.
    const unitFaction = cardDef.traits[0];
    if (cardDef.traits.length < 5) {
      applyLaneTerrainWithOverride(state, side, vacantLane, unitFaction, catalog, onEvent);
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
        const barrierMult = getMaramatakaHealBarrierMultiplier(state, unitFaction);
        const barrierVal = Math.round(skill.value * barrierMult);
        for (const t of targets) {
          const gained = applyBarrier(t, barrierVal, { stack: false });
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
        if (skill.target === 'ALL_ALLIES') {
          const hastenedIds: string[] = [];
          for (let hi = 0; hi < hand.length; hi++) {
            if (removedHandIndices.has(hi)) continue;
            const hCard = hand[hi];
            if (hCard.currentWait > 0) {
              hCard.currentWait = Math.max(0, hCard.currentWait - skill.value);
              hastenedIds.push(hCard.cardId);
            }
          }
          if (hastenedIds.length > 0) {
            emit(
              state,
              {
                type: 'SKILL_TRIGGERED',
                payload: {
                  sourceInstanceId: unit.instanceId,
                  skillId: skill.id,
                  effectType: 'HASTEN',
                  targetInstanceIds: hastenedIds,
                },
              },
              onEvent
            );
          }
        } else {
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
        }
      } else if (skill.id === 'maramataka_shift') {
        if (!state.maramatakaState) {
          state.maramatakaState = getHourlyMaramatakaState(Date.now(), state.maramatakaPhaseShift ?? 0);
        }
        shiftMaramatakaPhase(state, skill.value || 1, (ev) => emit(state, ev, onEvent));
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: 'maramataka_shift',
              effectType: 'BUFF',
              targetInstanceIds: [unit.instanceId],
            },
          },
          onEvent
        );
      } else if (skill.id === 'solar_flare') {
        const hitIds: string[] = [];
        const solarDmg = Math.round(
          (skill.value || 360) * getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA')
        );
        for (let li = 0; li < state.lanes.length; li++) {
          const enemy = getLaneUnit(state, oppSide, li);
          if (enemy && enemy.currentHp > 0 && !unitHasSpellImmunity(enemy, catalog)) {
            const res = applyDamageToUnit(enemy, solarDmg, {
              isPhysical: false,
              bypassBarrier: false,
              stoneskinValue: 0,
            });
            recordDamageDelta(state, unit.cardId, res.totalEffectiveDamage);
            hitIds.push(enemy.instanceId);
            if (enemy.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                li,
                catalog,
                onEvent,
                unit,
                { entityType: 'CARD', id: unit.cardId, name: cardDef.name },
                res.totalEffectiveDamage
              );
            }
          }
        }
        // Purge MÄkutu & Blight from all friendly units
        for (let li = 0; li < state.lanes.length; li++) {
          const ally = getLaneUnit(state, side, li);
          if (!ally || ally.currentHp <= 0) continue;
          const removed = removeStatuses(ally, ['MAKUTU_SEAL', 'MAKUTU_BACKLASH', 'BLIGHT'], 3);
          if (removed.length > 0) {
            emit(
              state,
              { type: 'STATUS_CLEANSED', payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed } },
              onEvent
            );
          }
        }
        // Override opposing WHIRO Rarohenga Mist terrain (unless guarded by Eternal Anchor)
        if (!hasEternalAnchor(state, oppSide, catalog)) {
          for (let li = 0; li < state.lanes.length; li++) {
            const oppT = getLaneTerrain(state, oppSide, li);
            if (oppT === 'WHIRO') {
              setLaneTerrain(state, oppSide, li, 'TAWHIRIMATEA');
              emit(
                state,
                {
                  type: 'TERRAIN_OVERRIDDEN',
                  payload: { laneIndex: li, side: oppSide, newTerrain: 'TAWHIRIMATEA', oldTerrain: 'WHIRO' },
                },
                onEvent
              );
            }
          }
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: 'solar_flare',
              effectType: 'TERRAIN_OVERRIDE',
              targetInstanceIds: hitIds,
            },
          },
          onEvent
        );
      } else if (skill.id === 'tectonic_override') {
        const overriddenIds: string[] = [];
        if (!hasEternalAnchor(state, oppSide, catalog)) {
          for (let li = 0; li < state.lanes.length; li++) {
            const oppT = getLaneTerrain(state, oppSide, li);
            if (oppT !== 'TUMATAUENGA') {
              setLaneTerrain(state, oppSide, li, 'TUMATAUENGA');
              if (oppT !== 'NEUTRAL') {
                emit(
                  state,
                  {
                    type: 'TERRAIN_OVERRIDDEN',
                    payload: { laneIndex: li, side: oppSide, newTerrain: 'TUMATAUENGA', oldTerrain: oppT },
                  },
                  onEvent
                );
              } else {
                emit(
                  state,
                  { type: 'TERRAIN_CHANGED', payload: { laneIndex: li, side: oppSide, terrain: 'TUMATAUENGA' } },
                  onEvent
                );
              }
              overriddenIds.push(`lane_${li}`);
            }
          }
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: 'tectonic_override',
              effectType: 'TERRAIN_OVERRIDE',
              targetInstanceIds: overriddenIds,
            },
          },
          onEvent
        );
      } else if (skill.id === 'sky_down_blessing') {
        const dominant = resolveDominantWhakapapaFaction(state, side, catalog, unit.instanceId);
        unit.activeTipuaForm = dominant;
        const buffedIds: string[] = [];
        for (let li = 0; li < state.lanes.length; li++) {
          const ally = getLaneUnit(state, side, li);
          if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
            if (!ally.tempAtkBuffs) ally.tempAtkBuffs = [];
            ally.tempAtkBuffs.push({ value: 140, duration: 2 });
            ally.currentAtk += 140;
            applyBarrier(ally, 160, { stack: false });
            buffedIds.push(ally.instanceId);
          }
          if (getLaneTerrain(state, side, li) === 'NEUTRAL') {
            setLaneTerrain(state, side, li, dominant);
            emit(
              state,
              { type: 'TERRAIN_CHANGED', payload: { laneIndex: li, side, terrain: dominant } },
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
              skillId: 'sky_down_blessing',
              effectType: 'BUFF',
              targetInstanceIds: buffedIds,
            },
          },
          onEvent
        );
      } else if (skill.id === 'eternal_anchor') {
        const dominant = resolveDominantWhakapapaFaction(state, side, catalog, unit.instanceId);
        unit.activeTipuaForm = dominant;
        if (getLaneTerrain(state, side, vacantLane) === 'NEUTRAL') {
          setLaneTerrain(state, side, vacantLane, dominant);
          emit(
            state,
            { type: 'TERRAIN_CHANGED', payload: { laneIndex: vacantLane, side, terrain: dominant } },
            onEvent
          );
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: 'eternal_anchor',
              effectType: 'BUFF',
              targetInstanceIds: [unit.instanceId],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'MAKUTU_SEAL') {
        const rank = skill.rank ?? 1;
        const targets: LaneUnit[] = [];
        const enemy = getLaneUnit(state, oppSide, vacantLane);
        if (enemy && enemy.currentHp > 0 && !unitHasSpellImmunity(enemy, catalog)) targets.push(enemy);
        if (rank > 1) {
          const pool: LaneUnit[] = [];
          for (let li = 0; li < state.lanes.length; li++) {
            if (li === vacantLane) continue;
            const cand = getLaneUnit(state, oppSide, li);
            if (cand && cand.currentHp > 0 && !unitHasSpellImmunity(cand, catalog)) pool.push(cand);
          }
          for (let extra = 0; extra < rank - 1 && pool.length > 0; extra++) {
            const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, pool.length);
            state.rngCursor = roll.nextCursor;
            targets.push(pool.splice(roll.value, 1)[0]);
          }
        }
        if (targets.length > 0) {
          for (const t of targets) {
            addOrRefreshStatus(t, { type: 'MAKUTU_SEAL', duration: skill.value });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: t.instanceId, status: 'MAKUTU_SEAL', duration: skill.value },
              },
              onEvent
            );
          }
          if (heroDef.faction === 'WHIRO') {
            applyHeroMana(heroState, FACTION_TRIGGER_MANA);
          }
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'MAKUTU_SEAL',
                targetInstanceIds: targets.map((t) => t.instanceId),
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'DAMAGE' && skill.id.startsWith('taniwha_ambush')) {
        const enemy = getLaneUnit(state, oppSide, vacantLane);
        if (enemy && enemy.currentHp > 0) {
          const onSurgingTide =
            getLaneTerrain(state, side, vacantLane) === 'TANGAROA' ||
            getLaneTerrain(state, oppSide, vacantLane) === 'TANGAROA';
          const tideMult = onSurgingTide ? 2 : 1;
          const maraMult = getMaramatakaTangaroaSkillMultiplier(state, unitFaction);
          const ambushDmg = Math.round(skill.value * tideMult * maraMult);
          const dmgRes = applyDamageToUnit(enemy, ambushDmg, {
            isPhysical: false,
            bypassBarrier: false,
            stoneskinValue: 0,
          });
          recordDamageDelta(state, unit.cardId, dmgRes.totalEffectiveDamage);
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'DAMAGE',
                targetInstanceIds: [enemy.instanceId],
              },
            },
            onEvent
          );
          if (enemy.currentHp <= 0) {
            handleUnitDeath(
              state,
              oppSide,
              vacantLane,
              catalog,
              onEvent,
              unit,
              { entityType: 'CARD', id: unit.cardId, name: cardDef.name },
              dmgRes.totalEffectiveDamage
            );
          }
        }
      } else if (skill.effectType === 'BUFF' && skill.id.startsWith('war_cry') && skill.target === 'ALL_ALLIES') {
        const buffedIds: string[] = [];
        for (let li = 0; li < state.lanes.length; li++) {
          const ally = getLaneUnit(state, side, li);
          if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
            if (!ally.tempAtkBuffs) ally.tempAtkBuffs = [];
            ally.tempAtkBuffs.push({ value: skill.value, duration: 2 });
            ally.currentAtk += skill.value;
            buffedIds.push(ally.instanceId);
          }
        }
        if (buffedIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'BUFF',
                targetInstanceIds: buffedIds,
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
      } else if (skill.id === 'tipua_alignment') {
        alignTipuaForm(state, side, vacantLane, unit, catalog, onEvent, 'tipua_alignment');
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
      } else if (skill.effectType === 'SEND_TO_DECK_TOP' || skill.effectType === 'SEND_TO_DECK_BOTTOM') {
        const pos = skill.effectType === 'SEND_TO_DECK_TOP' ? 'TOP' : 'BOTTOM';
        const targetSide = skill.target === 'FRIENDLY_HERO' || skill.target === 'SELF' ? side : oppSide;
        const fromZone = skill.target === 'RANDOM_HAND_ALLY' ? 'HAND' : 'BATTLEFIELD';
        let sentId: string | null = null;
        if (fromZone === 'HAND') {
          const handList = getHand(state, targetSide);
          if (handList.length > 0) {
            const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, handList.length);
            state.rngCursor = roll.nextCursor;
            const res = sendCardToDeck(
              state,
              targetSide,
              { fromZone: 'HAND', fromIndex: roll.value, position: pos, sourceInstanceId: unit.instanceId },
              catalog,
              onEvent
            );
            sentId = res?.cardId ?? null;
          }
        } else {
          const targetIdx =
            skill.target === 'SELF'
              ? vacantLane
              : getLaneUnit(state, targetSide, vacantLane)
              ? vacantLane
              : state.lanes.findIndex((l) => (targetSide === 'PLAYER' ? l.playerSide : l.enemySide) !== null);
          if (targetIdx >= 0) {
            const res = sendCardToDeck(
              state,
              targetSide,
              { fromZone: 'BATTLEFIELD', fromIndex: targetIdx, position: pos, sourceInstanceId: unit.instanceId },
              catalog,
              onEvent
            );
            sentId = res?.cardId ?? null;
          }
        }
        if (sentId) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: skill.effectType,
                targetInstanceIds: [sentId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'DISCARD_CARD') {
        const targetSide = skill.target === 'FRIENDLY_HERO' || skill.target === 'RANDOM_HAND_ALLY' ? side : oppSide;
        const discarded = discardCardsFromHand(
          state,
          targetSide,
          Math.max(1, skill.value || 1),
          { selection: 'RANDOM', sourceInstanceId: unit.instanceId },
          catalog,
          onEvent
        );
        if (discarded.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: unit.instanceId,
                skillId: skill.id,
                effectType: 'DISCARD_CARD',
                targetInstanceIds: discarded,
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
 * Step 3 â€” Active Player Deploy Ready (0-Wait) Creatures.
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
  state = stepDrawAndTick(state, catalog, onEvent);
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
 * Step 4 â€” Active Player Hero Mana, 100-Mana Hero Skill & Whakapapa Threshold Activation (Mandatory).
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

  // 100-Mana Hero Active Skill (Lv 1â€“10 Shard Scaling + Striking / Hook-Drag)
  const heroLevel = Math.max(1, Math.min(10, heroState.level ?? 1));
  if (heroState.currentMana >= heroDef.activeSkill.manaCost) {
    heroState.currentMana = 0;

    if (heroDef.activeSkill.strikeConfig) {
      const cfg = heroDef.activeSkill.strikeConfig;
      const skillId = heroDef.activeSkill.id;
      const totalHits = getHeroStrikeHits(heroLevel, cfg.hitsByLevel);
      const rawStrikeDamage = getHeroStrikeDamage(heroLevel, cfg.baseDamage, cfg.damageByLevel);
      const isPierceTaiaha = skillId === 'te_wero_o_tu';
      const isWarCryStrike = skillId === 'war_cry_strike';
      const isDarkStrike = skillId === 'grasp_of_rarohenga';
      const isOceanHook = skillId === 'matau_o_tangaroa';
      const isStormBarrage = skillId === 'uira_barrage';
      const isThunderArc = skillId === 'thunder_arc';
      const isTaneRoots = skillId === 'roots_of_tane';
      const strikeDamage = isDarkStrike
        ? Math.round(rawStrikeDamage * getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO'))
        : isOceanHook
        ? Math.round(rawStrikeDamage * getMaramatakaTangaroaSkillMultiplier(state, 'TANGAROA'))
        : isStormBarrage || isThunderArc
        ? Math.round(rawStrikeDamage * getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA'))
        : rawStrikeDamage;

      for (let hitIndex = 0; hitIndex < totalHits; hitIndex++) {
        let targetLaneIndex = -1;
        let targetUnit: LaneUnit | null = null;

        if (cfg.targeting === 'STRONGEST_ENEMY') {
          const found = findStrongestEnemyLane(state, oppSide);
          if (found) {
            targetLaneIndex = found.laneIndex;
            targetUnit = found.unit;
          }
        } else {
          for (let i = 0; i < state.lanes.length; i++) {
            const candidate = getLaneUnit(state, oppSide, i);
            if (!candidate || candidate.currentHp <= 0) continue;
            if (!targetUnit || (cfg.targeting === 'LOWEST_HP_ENEMY' && candidate.currentHp < targetUnit.currentHp)) {
              targetUnit = candidate;
              targetLaneIndex = i;
            }
          }
        }

        if (!targetUnit || targetLaneIndex === -1) break;

        let draggedToFront = false;
        if (cfg.dragToFrontLane && targetLaneIndex > 0) {
          const dragged = dragEnemyUnitToFrontLane(state, oppSide, targetLaneIndex, catalog, onEvent);
          targetLaneIndex = dragged.laneIndex;
          draggedToFront = dragged.draggedToFront;
        }

        const stoneskin =
          isPierceTaiaha || isWarCryStrike || isDarkStrike || isStormBarrage || isThunderArc
            ? 0
            : getStoneskinValue(targetUnit, catalog);
        const dmgRes = applyDamageToUnit(targetUnit, strikeDamage, {
          isPhysical: isPierceTaiaha || isWarCryStrike,
          bypassBarrier: isPierceTaiaha || isWarCryStrike,
          stoneskinValue: stoneskin,
        });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);

        if (targetUnit.currentHp > 0 && !unitHasUnyielding(targetUnit, catalog)) {
          if (isThunderArc) {
            const paraChance = heroLevel >= 10 ? 0.5 : heroLevel >= 5 ? 0.4 : 0.3;
            const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
            state.rngCursor = roll.nextCursor;
            if (roll.value < paraChance) {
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
          } else if (
            isTaneRoots ||
            (isStormBarrage && heroLevel >= 5) ||
            (isPierceTaiaha && (heroLevel >= 10 || (hitIndex === 0 && heroDef.talents.includes('talent_sun_snare_01'))))
          ) {
            addOrRefreshStatus(targetUnit, { type: 'PARALYZE', duration: 1 });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: targetUnit.instanceId, status: 'PARALYZE', duration: 1 },
              },
              onEvent
            );
          } else if (isOceanHook) {
            addOrRefreshStatus(targetUnit, { type: 'FREEZE', duration: 1 });
            emit(
              state,
              {
                type: 'STATUS_APPLIED',
                payload: { targetInstanceId: targetUnit.instanceId, status: 'FREEZE', duration: 1 },
              },
              onEvent
            );
          }
        }

        emit(
          state,
          {
            type: 'HERO_STRIKE_RESOLVED',
            payload: {
              side,
              skillId,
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
            { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
            dmgRes.totalEffectiveDamage
          );
        }
      }

      // Flagship 5-Star Hero secondary effects + terrain anchor
      if (isTaneRoots) {
        const hoataMult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
        const barrierAmount = Math.round((heroLevel >= 10 ? 900 : heroLevel >= 5 ? 550 : 350) * hoataMult);
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0) {
            const gained = applyBarrier(ally, barrierAmount, { stack: true });
            if (gained > 0) {
              recordHealingDelta(state, heroDef.id, gained);
              emit(
                state,
                { type: 'STATUS_APPLIED', payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 } },
                onEvent
              );
            }
          }
        }
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'TANE_MAHUTA', catalog, onEvent);
      } else if (isDarkStrike) {
        const reviveCount = heroLevel >= 10 ? 2 : 1;
        for (let r = 0; r < reviveCount; r++) {
          resurrectFromGraveyard(
            state,
            side,
            { destination: 'BATTLEFIELD', selection: 'HIGHEST_ATK', hpRatio: 0.65, sourceInstanceId: heroDef.id },
            catalog,
            onEvent
          );
        }
        if (heroLevel >= 5) {
          const sealTurns = heroLevel >= 10 ? 2 : 1;
          setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), sealTurns));
          emit(
            state,
            { type: 'GRAVEYARD_SEALED', payload: { targetSide: oppSide, duration: sealTurns, sourceInstanceId: heroDef.id } },
            onEvent
          );
        }
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'WHIRO', catalog, onEvent);
      } else if (isOceanHook) {
        const maxTerrainLane = heroLevel >= 5 ? 1 : 0;
        for (let li = 0; li <= maxTerrainLane; li++) {
          ensureLaneExists(state, li, side, onEvent);
          applyLaneTerrainWithOverride(state, side, li, 'TANGAROA', catalog, onEvent);
        }
      } else if (isStormBarrage) {
        if (heroLevel < 5) {
          const sparkDmg = Math.round(180 * getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA'));
          for (let i = 0; i < state.lanes.length; i++) {
            const e = getLaneUnit(state, oppSide, i);
            if (!e || e.currentHp <= 0) continue;
            const sparkRes = applyDamageToUnit(e, sparkDmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
            recordDamageDelta(state, heroDef.id, sparkRes.totalEffectiveDamage);
            if (e.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                i,
                catalog,
                onEvent,
                undefined,
                { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
                sparkRes.totalEffectiveDamage
              );
            }
          }
        }
        if (heroLevel >= 10) {
          for (let i = 0; i < state.lanes.length; i++) {
            const e = getLaneUnit(state, oppSide, i);
            if (!e || e.currentHp <= 0) continue;
            const stripped = stripPositiveBuffs(e, 10);
            if (stripped.length > 0) {
              emit(
                state,
                { type: 'STATUS_CLEANSED', payload: { targetInstanceId: e.instanceId, cleansedStatuses: stripped } },
                onEvent
              );
            }
          }
        }
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'TAWHIRIMATEA', catalog, onEvent);
      } else if (isPierceTaiaha) {
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'TUMATAUENGA', catalog, onEvent);
      } else if (isThunderArc) {
        if (heroLevel >= 10) {
          for (let i = 0; i < state.lanes.length; i++) {
            const e = getLaneUnit(state, oppSide, i);
            if (!e || e.currentHp <= 0) continue;
            if (hasStatus(e, 'BARRIER')) {
              const stripped = stripPositiveBuffs(e, 1);
              if (stripped.length > 0) {
                emit(
                  state,
                  { type: 'STATUS_CLEANSED', payload: { targetInstanceId: e.instanceId, cleansedStatuses: stripped } },
                  onEvent
                );
              }
              break;
            }
          }
        }
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'TAWHIRIMATEA', catalog, onEvent);
      } else if (isWarCryStrike) {
        const atkBonus = heroLevel >= 10 ? 240 : heroLevel >= 5 ? 160 : 100;
        for (let i = 0; i < state.lanes.length; i++) {
          const ally = getLaneUnit(state, side, i);
          if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
            ally.currentAtk += atkBonus;
          }
        }
        ensureLaneExists(state, 0, side, onEvent);
        applyLaneTerrainWithOverride(state, side, 0, 'TUMATAUENGA', catalog, onEvent);
      }
    } else if (heroDef.activeSkill.id === 'leaf_bloom') {
      const hoataMult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
      const healAmount = Math.round((heroLevel >= 10 ? 1200 : heroLevel >= 5 ? 750 : 450) * hoataMult);
      const barrierAmount = Math.round((heroLevel >= 10 ? 500 : heroLevel >= 5 ? 250 : 0) * hoataMult);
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
        applyLaneTerrainWithOverride(state, side, li, 'TANE_MAHUTA', catalog, onEvent);
      }
    } else if (heroDef.activeSkill.id === 'tidal_surge') {
      const maraMult = getMaramatakaTangaroaSkillMultiplier(state, 'TANGAROA');
      const dmg = Math.round((heroLevel >= 10 ? 850 : heroLevel >= 5 ? 500 : 300) * maraMult);
      const maxTerrainLane = heroLevel >= 5 ? 1 : 0;
      const targetIndices: number[] = [];
      for (let i = 0; i < state.lanes.length; i++) {
        const e = getLaneUnit(state, oppSide, i);
        if (e && e.currentHp > 0) targetIndices.push(i);
      }
      const strikeIndices = heroLevel >= 10 ? targetIndices : targetIndices.slice(0, 1);
      for (const idx of strikeIndices) {
        const enemy = getLaneUnit(state, oppSide, idx);
        if (!enemy || enemy.currentHp <= 0) continue;
        const dmgRes = applyDamageToUnit(enemy, dmg, {
          isPhysical: false,
          bypassBarrier: false,
          stoneskinValue: 0,
        });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(
            state,
            oppSide,
            idx,
            catalog,
            onEvent,
            undefined,
            { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
            dmgRes.totalEffectiveDamage
          );
        }
      }
      if (heroLevel < 5 && targetIndices.length > 0) {
        applyTideShift(state, oppSide, targetIndices[0], catalog, onEvent);
      } else {
        const freezeCount = heroLevel >= 10 ? 2 : 1;
        let frozen = 0;
        for (let i = 0; i < state.lanes.length && frozen < freezeCount; i++) {
          const enemy = getLaneUnit(state, oppSide, i);
          if (enemy && enemy.currentHp > 0 && !unitHasUnyielding(enemy, catalog)) {
            addOrRefreshStatus(enemy, { type: 'FREEZE', duration: 1 });
            emit(
              state,
              { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'FREEZE', duration: 1 } },
              onEvent
            );
            frozen += 1;
          }
        }
      }
      for (let li = 0; li <= maxTerrainLane; li++) {
        ensureLaneExists(state, li, side, onEvent);
        applyLaneTerrainWithOverride(state, side, li, 'TANGAROA', catalog, onEvent);
      }
    } else if (heroDef.activeSkill.id === 'cyclone_fury') {
      const maraMult = getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA');
      const dmg = Math.round((heroLevel >= 10 ? 850 : heroLevel >= 5 ? 520 : 320) * maraMult);
      const maxTerrainLane = heroLevel >= 5 ? 1 : 0;

      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        if (heroLevel >= 10) {
          const stripped = stripPositiveBuffs(enemy, 10);
          if (stripped.length > 0) {
            emit(
              state,
              { type: 'STATUS_CLEANSED', payload: { targetInstanceId: enemy.instanceId, cleansedStatuses: stripped } },
              onEvent
            );
          }
        } else if (i === 0) {
          const stripped = stripPositiveBuffs(enemy, 1);
          if (stripped.length > 0) {
            emit(
              state,
              { type: 'STATUS_CLEANSED', payload: { targetInstanceId: enemy.instanceId, cleansedStatuses: stripped } },
              onEvent
            );
          }
        }
        const dmgRes = applyDamageToUnit(enemy, dmg, {
          isPhysical: false,
          bypassBarrier: false,
          stoneskinValue: 0,
        });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
        if (enemy.currentHp > 0) {
          if (heroLevel >= 10 && !unitHasUnyielding(enemy, catalog)) {
            addOrRefreshStatus(enemy, { type: 'PARALYZE', duration: 1 });
            emit(
              state,
              { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'PARALYZE', duration: 1 } },
              onEvent
            );
          } else if (heroLevel >= 5 && !unitHasUnyielding(enemy, catalog)) {
            const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
            state.rngCursor = roll.nextCursor;
            if (roll.value < 0.35) {
              addOrRefreshStatus(enemy, { type: 'PARALYZE', duration: 1 });
              emit(
                state,
                { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'PARALYZE', duration: 1 } },
                onEvent
              );
            }
          }
        } else {
          handleUnitDeath(
            state,
            oppSide,
            i,
            catalog,
            onEvent,
            undefined,
            { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
            dmgRes.totalEffectiveDamage
          );
        }
      }
      for (let li = 0; li <= maxTerrainLane; li++) {
        ensureLaneExists(state, li, side, onEvent);
        applyLaneTerrainWithOverride(state, side, li, 'TAWHIRIMATEA', catalog, onEvent);
      }
    } else if (heroDef.activeSkill.id === 'fury_of_tu') {
      const dmg = heroLevel >= 10 ? 900 : heroLevel >= 5 ? 550 : 350;
      const atkBuff = heroLevel >= 10 ? 400 : heroLevel >= 5 ? 220 : 120;
      const maxTerrainLane = heroLevel >= 5 ? 1 : 0;

      const targets: number[] = [];
      for (let i = 0; i < state.lanes.length; i++) {
        const e = getLaneUnit(state, oppSide, i);
        if (e && e.currentHp > 0) targets.push(i);
      }
      const strikeIndices = heroLevel >= 10 ? targets : targets.slice(0, 1);
      for (const idx of strikeIndices) {
        const enemy = getLaneUnit(state, oppSide, idx);
        if (!enemy || enemy.currentHp <= 0) continue;
        const dmgRes = applyDamageToUnit(enemy, dmg, {
          isPhysical: true,
          bypassBarrier: true,
          stoneskinValue: 0,
        });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(
            state,
            oppSide,
            idx,
            catalog,
            onEvent,
            undefined,
            { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
            dmgRes.totalEffectiveDamage
          );
        }
      }
      for (let i = 0; i < state.lanes.length; i++) {
        const ally = getLaneUnit(state, side, i);
        if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
          ally.currentAtk += atkBuff;
        }
      }
      for (let li = 0; li <= maxTerrainLane; li++) {
        ensureLaneExists(state, li, side, onEvent);
        applyLaneTerrainWithOverride(state, side, li, 'TUMATAUENGA', catalog, onEvent);
      }
    } else if (heroDef.activeSkill.id === 'rarohenga_curse') {
      const whiroMult = getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO');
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
            addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: Math.round(200 * whiroMult) });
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
            const dmgRes = applyDamageToUnit(enemy, Math.round(450 * whiroMult), {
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
                { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` },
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
        applyLaneTerrainWithOverride(state, side, li, 'WHIRO', catalog, onEvent);
      }
      reconcilePassiveAuras(state, catalog);
    } else if (heroDef.activeSkill.id === 'dew_of_tane') {
      const hoataMult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
      const healAmt = Math.round((heroLevel >= 10 ? 420 : heroLevel >= 5 ? 260 : 150) * hoataMult);
      const maxTargets = heroLevel >= 5 ? 2 : 1;
      const barrierAmt = heroLevel >= 10 ? Math.round(100 * hoataMult) : 0;
      const allies = state.lanes
        .map((l) => ({ laneIndex: l.laneIndex, unit: side === 'PLAYER' ? l.playerSide : l.enemySide }))
        .filter((x): x is { laneIndex: LaneState['laneIndex']; unit: LaneUnit } => Boolean(x.unit && x.unit.currentHp > 0))
        .sort((a, b) => a.unit.currentHp / a.unit.maxHp - b.unit.currentHp / b.unit.maxHp)
        .slice(0, maxTargets);
      for (const a of allies) {
        const res = applyHealWithOverheal(state, side, a.laneIndex, a.unit, healAmt, catalog);
        recordHealingDelta(state, heroDef.id, res.healed + res.barrierGained);
        if (barrierAmt > 0) {
          const gained = applyBarrier(a.unit, barrierAmt, { stack: true });
          if (gained > 0) {
            recordHealingDelta(state, heroDef.id, gained);
            emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: a.unit.instanceId, status: 'BARRIER', duration: 99 } }, onEvent);
          }
        }
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANE_MAHUTA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'manuka_balm') {
      const hoataMult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
      const healAmt = Math.round((heroLevel >= 10 ? 560 : heroLevel >= 5 ? 360 : 210) * hoataMult);
      const maxTargets = heroLevel >= 10 ? 10 : heroLevel >= 5 ? 3 : 2;
      const allies = state.lanes
        .map((l) => ({ laneIndex: l.laneIndex, unit: side === 'PLAYER' ? l.playerSide : l.enemySide }))
        .filter((x): x is { laneIndex: LaneState['laneIndex']; unit: LaneUnit } => Boolean(x.unit && x.unit.currentHp > 0))
        .sort((a, b) => a.unit.currentHp / a.unit.maxHp - b.unit.currentHp / b.unit.maxHp)
        .slice(0, maxTargets);
      for (const a of allies) {
        const removed = removeStatuses(a.unit, CLEANSE_PRIORITY, 1);
        if (removed.length > 0) {
          emit(state, { type: 'STATUS_CLEANSED', payload: { targetInstanceId: a.unit.instanceId, cleansedStatuses: removed } }, onEvent);
        }
        const res = applyHealWithOverheal(state, side, a.laneIndex, a.unit, healAmt, catalog);
        recordHealingDelta(state, heroDef.id, res.healed + res.barrierGained);
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANE_MAHUTA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'bloom_barrier') {
      const hoataMult = getMaramatakaHealBarrierMultiplier(state, 'TANE_MAHUTA');
      const barrierAmt = Math.round((heroLevel >= 10 ? 600 : heroLevel >= 5 ? 380 : 220) * hoataMult);
      const healAmt = Math.round((heroLevel >= 10 ? 450 : heroLevel >= 5 ? 280 : 160) * hoataMult);
      for (let i = 0; i < state.lanes.length; i++) {
        const ally = getLaneUnit(state, side, i);
        if (!ally || ally.currentHp <= 0) continue;
        const gained = applyBarrier(ally, barrierAmt, { stack: true });
        if (gained > 0) {
          recordHealingDelta(state, heroDef.id, gained);
          emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 } }, onEvent);
        }
      }
      const lowest = findLowestHpRatioAlly(state, side);
      if (lowest) {
        const res = applyHealWithOverheal(state, side, lowest.laneIndex, lowest.unit, healAmt, catalog);
        recordHealingDelta(state, heroDef.id, res.healed + res.barrierGained);
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANE_MAHUTA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'whisper_of_blight') {
      const whiroMult = getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO');
      const blightVal = Math.round((heroLevel >= 10 ? 360 : heroLevel >= 5 ? 220 : 120) * whiroMult);
      const maxTargets = heroLevel >= 5 ? 2 : 1;
      let hit = 0;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 2, value: blightVal });
        emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 2 } }, onEvent);
        if (heroLevel >= 10) {
          enemy.currentAtk = Math.max(0, enemy.currentAtk - 80);
        }
        hit += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'WHIRO', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'dusk_drain') {
      const whiroMult = getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO');
      const drainAmt = Math.round((heroLevel >= 10 ? 520 : heroLevel >= 5 ? 330 : 190) * whiroMult);
      const maxTargets = heroLevel >= 5 ? 2 : 1;
      let hit = 0;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const dmgRes = applyDamageToUnit(enemy, drainAmt, { isPhysical: false, bypassBarrier: true, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
        const healedHero = Math.min(heroState.maxHp - heroState.currentHp, dmgRes.totalEffectiveDamage);
        heroState.currentHp += Math.max(0, healedHero);
        if (healedHero > 0) recordHealingDelta(state, heroDef.id, healedHero);
        if (heroLevel >= 10 && enemy.currentHp > 0) {
          addOrRefreshStatus(enemy, { type: 'MAKUTU_SEAL', duration: 1 });
          emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'MAKUTU_SEAL', duration: 1 } }, onEvent);
        }
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, dmgRes.totalEffectiveDamage);
        }
        hit += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'WHIRO', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'hex_of_te_po') {
      const whiroMult = getMaramatakaWhiroPotencyMultiplier(state, 'WHIRO');
      const backlashVal = Math.round((heroLevel >= 10 ? 550 : heroLevel >= 5 ? 360 : 220) * whiroMult);
      const maxTargets = heroLevel >= 10 ? 10 : heroLevel >= 5 ? 3 : 2;
      let hit = 0;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        addOrRefreshStatus(enemy, { type: 'MAKUTU_BACKLASH', duration: 2, value: backlashVal });
        emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'MAKUTU_BACKLASH', duration: 2 } }, onEvent);
        if (heroLevel >= 5 && heroLevel < 10) {
          addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 2, value: Math.round(150 * whiroMult) });
          emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 2 } }, onEvent);
        }
        hit += 1;
      }
      if (heroLevel >= 10) {
        resurrectFromGraveyard(
          state,
          side,
          { destination: 'BATTLEFIELD', selection: 'HIGHEST_ATK', hpRatio: 0.6, sourceInstanceId: heroDef.id },
          catalog,
          onEvent
        );
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'WHIRO', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'coastal_splash') {
      const maraMult = getMaramatakaTangaroaSkillMultiplier(state, 'TANGAROA');
      const dmg = Math.round((heroLevel >= 10 ? 400 : heroLevel >= 5 ? 250 : 140) * maraMult);
      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        }
        break;
      }
      if (heroLevel >= 5) {
        const dodgeVal = heroLevel >= 10 ? 25 : 15;
        const maxAllies = heroLevel >= 10 ? 2 : 1;
        let buffed = 0;
        for (let i = 0; i < state.lanes.length && buffed < maxAllies; i++) {
          const ally = getLaneUnit(state, side, i);
          if (!ally || ally.currentHp <= 0) continue;
          if (!ally.tempDodgeBuffs) ally.tempDodgeBuffs = [];
          ally.tempDodgeBuffs.push({ value: dodgeVal, duration: 2 });
          buffed += 1;
        }
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANGAROA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'rip_current') {
      const maraMult = getMaramatakaTangaroaSkillMultiplier(state, 'TANGAROA');
      const dmg = Math.round((heroLevel >= 10 ? 520 : heroLevel >= 5 ? 320 : 190) * maraMult);
      const maxTargets = heroLevel >= 10 ? 2 : 1;
      let hit = 0;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        }
        hit += 1;
      }
      const oppHand = getHand(state, oppSide);
      const delayCount = heroLevel >= 10 ? 2 : 1;
      for (let d = 0; d < delayCount && oppHand.length > 0; d++) {
        let targetIdx = -1;
        for (let hi = 0; hi < oppHand.length; hi++) {
          if (targetIdx === -1 || oppHand[hi].currentWait < oppHand[targetIdx].currentWait) targetIdx = hi;
        }
        if (targetIdx >= 0) oppHand[targetIdx].currentWait += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANGAROA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'undertow_strike') {
      const maraMult = getMaramatakaTangaroaSkillMultiplier(state, 'TANGAROA');
      const dmg = Math.round((heroLevel >= 10 ? 680 : heroLevel >= 5 ? 420 : 260) * maraMult);
      const maxTargets = heroLevel >= 10 ? 2 : 1;
      let firstEnemyLane = -1;
      let hit = 0;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        if (firstEnemyLane === -1) firstEnemyLane = i;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        } else if (heroLevel >= 10 && hit === 0 && !unitHasUnyielding(enemy, catalog)) {
          addOrRefreshStatus(enemy, { type: 'FREEZE', duration: 1 });
          emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'FREEZE', duration: 1 } }, onEvent);
        } else if (heroLevel >= 5 && heroLevel < 10 && hit === 0 && !unitHasUnyielding(enemy, catalog)) {
          const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
          state.rngCursor = roll.nextCursor;
          if (roll.value < 0.4) {
            addOrRefreshStatus(enemy, { type: 'FREEZE', duration: 1 });
            emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'FREEZE', duration: 1 } }, onEvent);
          }
        }
        hit += 1;
      }
      if (firstEnemyLane >= 0 && heroLevel < 10) {
        applyTideShift(state, oppSide, firstEnemyLane, catalog, onEvent);
      }
      const shieldAllies = heroLevel >= 10 ? 2 : 1;
      let shielded = 0;
      for (let i = 0; i < state.lanes.length && shielded < shieldAllies; i++) {
        const ally = getLaneUnit(state, side, i);
        if (!ally || ally.currentHp <= 0) continue;
        ally.tempMoanaShieldCap = { cap: 260, duration: 2 };
        shielded += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TANGAROA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'static_gust') {
      const maraMult = getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA');
      const dmg = Math.round((heroLevel >= 10 ? 420 : heroLevel >= 5 ? 260 : 150) * maraMult);
      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        } else if (heroLevel >= 5 && !unitHasUnyielding(enemy, catalog)) {
          const paraChance = heroLevel >= 10 ? 0.4 : 0.25;
          const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
          state.rngCursor = roll.nextCursor;
          if (roll.value < paraChance) {
            addOrRefreshStatus(enemy, { type: 'PARALYZE', duration: 1 });
            emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'PARALYZE', duration: 1 } }, onEvent);
          }
        }
        break;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TAWHIRIMATEA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'gale_spark') {
      const maraMult = getMaramatakaTawhiriSkillMultiplier(state, 'TAWHIRIMATEA');
      const dmg = Math.round((heroLevel >= 10 ? 520 : heroLevel >= 5 ? 310 : 180) * maraMult);
      const maxTargets = heroLevel >= 10 ? 3 : 2;
      let hit = 0;
      let strippedAny = false;
      for (let i = 0; i < state.lanes.length && hit < maxTargets; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        if (heroLevel >= 10 || !strippedAny) {
          if (hasStatus(enemy, 'BARRIER')) {
            const stripped = stripPositiveBuffs(enemy, 1);
            if (stripped.length > 0) {
              strippedAny = true;
              emit(state, { type: 'STATUS_CLEANSED', payload: { targetInstanceId: enemy.instanceId, cleansedStatuses: stripped } }, onEvent);
            }
          }
        }
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: false, bypassBarrier: false, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        }
        hit += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TAWHIRIMATEA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'first_charge') {
      const dmg = heroLevel >= 10 ? 450 : heroLevel >= 5 ? 280 : 160;
      const atkBonus = heroLevel >= 10 ? 150 : heroLevel >= 5 ? 90 : 50;
      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: true, bypassBarrier: false, stoneskinValue: getStoneskinValue(enemy, catalog) });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        }
        break;
      }
      const maxAllies = heroLevel >= 10 ? 2 : 1;
      let buffed = 0;
      for (let i = 0; i < state.lanes.length && buffed < maxAllies; i++) {
        const ally = getLaneUnit(state, side, i);
        if (!ally || ally.currentHp <= 0 || hasStatus(ally, 'MAKUTU_SEAL')) continue;
        ally.currentAtk += atkBonus;
        buffed += 1;
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TUMATAUENGA', catalog, onEvent);
    } else if (heroDef.activeSkill.id === 'taiaha_thrust') {
      const dmg = heroLevel >= 10 ? 580 : heroLevel >= 5 ? 370 : 220;
      const atkBonus = heroLevel >= 10 ? 180 : heroLevel >= 5 ? 110 : 0;
      for (let i = 0; i < state.lanes.length; i++) {
        const enemy = getLaneUnit(state, oppSide, i);
        if (!enemy || enemy.currentHp <= 0) continue;
        const res = applyDamageToUnit(enemy, dmg, { isPhysical: true, bypassBarrier: true, stoneskinValue: 0 });
        recordDamageDelta(state, heroDef.id, res.totalEffectiveDamage);
        if (enemy.currentHp <= 0) {
          handleUnitDeath(state, oppSide, i, catalog, onEvent, undefined, { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${heroDef.activeSkill.name})` }, res.totalEffectiveDamage);
        }
        break;
      }
      if (atkBonus > 0) {
        const maxAllies = heroLevel >= 10 ? 10 : 2;
        let buffed = 0;
        for (let i = 0; i < state.lanes.length && buffed < maxAllies; i++) {
          const ally = getLaneUnit(state, side, i);
          if (!ally || ally.currentHp <= 0 || hasStatus(ally, 'MAKUTU_SEAL')) continue;
          ally.currentAtk += atkBonus;
          buffed += 1;
        }
      }
      ensureLaneExists(state, 0, side, onEvent);
      applyLaneTerrainWithOverride(state, side, 0, 'TUMATAUENGA', catalog, onEvent);
    }

    emit(
      state,
      {
        type: 'HERO_SKILL_FIRED',
        payload: { side, skillId: heroDef.activeSkill.id, rank: heroLevel },
      },
      onEvent
    );

    // Fire Tempest Backlash on all living friendly units owning `tempest_backlash_*`
    for (let li = 0; li < state.lanes.length; li++) {
      const tbUnit = getLaneUnit(state, side, li);
      if (!tbUnit || tbUnit.currentHp <= 0) continue;
      const tbDef = getCardDefinition(tbUnit.cardId, catalog);
      const tbSkills = getActiveSkills(tbUnit, tbDef).filter((s) => s.id.startsWith('tempest_backlash'));
      if (tbSkills.length === 0) continue;

      let bestIdx = -1;
      let bestAtk = -1;
      for (let ei = 0; ei < state.lanes.length; ei++) {
        const cand = getLaneUnit(state, oppSide, ei);
        if (cand && cand.currentHp > 0 && cand.currentAtk > bestAtk) {
          bestAtk = cand.currentAtk;
          bestIdx = ei;
        }
      }
      if (bestIdx === -1) continue;
      const target = getLaneUnit(state, oppSide, bestIdx)!;
      const maraMult = getMaramatakaTawhiriSkillMultiplier(state, tbDef.traits[0]);
      const squallMult = getLaneTerrain(state, side, li) === 'TAWHIRIMATEA' ? 1.15 : 1.0;
      const tbDmg = Math.round(tbSkills.reduce((s, sk) => s + sk.value, 0) * maraMult * squallMult);
      const dmgRes = applyDamageToUnit(target, tbDmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, tbUnit.cardId, dmgRes.totalEffectiveDamage);
      emit(
        state,
        {
          type: 'SKILL_TRIGGERED',
          payload: {
            sourceInstanceId: tbUnit.instanceId,
            skillId: tbSkills[0].id,
            effectType: 'DAMAGE',
            targetInstanceIds: [target.instanceId],
          },
        },
        onEvent
      );
      if (target.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          bestIdx,
          catalog,
          onEvent,
          tbUnit,
          { entityType: 'CARD', id: tbUnit.cardId, name: tbDef.name },
          dmgRes.totalEffectiveDamage
        );
      }
      triggerSquallHasteIfApplicable(state, side, li, tbUnit, catalog, onEvent);
    }

    // Auto-reshift any 5-Trait Tipua units (MÄui) when the player's 100-Mana Hero Skill fires
    for (let li = 0; li < state.lanes.length; li++) {
      const tipuaUnit = getLaneUnit(state, side, li);
      if (!tipuaUnit || tipuaUnit.currentHp <= 0) continue;
      const tipuaDef = getCardDefinition(tipuaUnit.cardId, catalog);
      if (getActiveSkills(tipuaUnit, tipuaDef).some((s) => s.id === 'tipua_rebirth')) {
        alignTipuaForm(state, side, li, tipuaUnit, catalog, onEvent, 'tipua_rebirth');
      }
    }

    // Lv 10 Hero milestone automatically triggers highest active Whakapapa skill on cast
    // (for 4â˜…/5â˜… Rangatira Heroes and 3â˜… KÅwhai Kaitiaki's Bloom Barrier)
    if (heroLevel >= 10 && (heroDef.starLevel >= 4 || heroDef.activeSkill.id === 'bloom_barrier')) {
      executeHighestWhakapapaSkill(state, side, catalog, onEvent);
    }
  }

  // Whakapapa Threshold Check â€” execute highest active unlocked tier (2, 4, 6, 8, or 10)
  executeHighestWhakapapaSkill(state, side, catalog, onEvent);

  state.activePhase = 'COMBAT';
  return state;
}

function executeHighestWhakapapaSkill(
  state: MatchState,
  side: Side,
  catalog: CardCatalog,
  onEvent?: EngineEventRecorder
): void {
  const oppSide = getOppositeSide(side);
  const heroState = getHeroState(state, side);
  const heroDef = getHeroDefinition(heroState.definitionId, catalog);
  const factionCount = countFriendlyFactionUnits(state, side, heroDef.faction, catalog);
  const unlockedActiveTiers = heroDef.learnedWhakapapaTiers
    .filter((tier) => tier <= factionCount)
    .sort((a, b) => b - a);

  if (unlockedActiveTiers.length === 0) return;
  const highestTier = unlockedActiveTiers[0];
  const wpSkill = heroDef.whakapapaSkills.find((s) => s.tier === highestTier);
  if (!wpSkill) return;

  const hoataMult = getMaramatakaHealBarrierMultiplier(state, heroDef.faction);
  const tangaroaMult = getMaramatakaTangaroaSkillMultiplier(state, heroDef.faction);
  const tawhiriMult = getMaramatakaTawhiriSkillMultiplier(state, heroDef.faction);
  const whiroMult = getMaramatakaWhiroPotencyMultiplier(state, heroDef.faction);

  if (wpSkill.effectType === 'HEAL' && wpSkill.target === 'LOWEST_HP_ALLY') {
    const lowest = findLowestHpRatioAlly(state, side);
    if (lowest) {
      const healRes = applyHealWithOverheal(
        state,
        side,
        lowest.laneIndex,
        lowest.unit,
        Math.round(wpSkill.value * hoataMult),
        catalog
      );
      if ((healRes.healed > 0 || healRes.barrierGained > 0) && heroDef.faction === 'TANE_MAHUTA') {
        applyHeroMana(heroState, FACTION_TRIGGER_MANA);
      }
    }
  } else if (wpSkill.effectType === 'HEAL' && wpSkill.target === 'ALL_ALLIES') {
    let healedAny = false;
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0) {
        const healRes = applyHealWithOverheal(
          state,
          side,
          i,
          ally,
          Math.round(wpSkill.value * hoataMult),
          catalog
        );
        if (healRes.healed > 0 || healRes.barrierGained > 0) healedAny = true;
        if (wpSkill.secondaryEffect?.effectType === 'BARRIER') {
          const bVal = Math.round(wpSkill.secondaryEffect.value * hoataMult);
          const gained = applyBarrier(ally, bVal, { stack: true });
          if (gained > 0) {
            emit(
              state,
              { type: 'STATUS_APPLIED', payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 } },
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
    const bVal = Math.round(wpSkill.value * hoataMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0) {
        const gained = applyBarrier(ally, bVal, { stack: true });
        if (gained > 0) {
          emit(
            state,
            { type: 'STATUS_APPLIED', payload: { targetInstanceId: ally.instanceId, status: 'BARRIER', duration: 99 } },
            onEvent
          );
        }
      }
    }
  } else if (wpSkill.effectType === 'CLEANSE' && wpSkill.target === 'ALL_ALLIES') {
    let cleansedAny = false;
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0) {
        const removed = removeStatuses(ally, CLEANSE_PRIORITY, wpSkill.value);
        if (removed.length > 0) {
          cleansedAny = true;
          emit(
            state,
            { type: 'STATUS_CLEANSED', payload: { targetInstanceId: ally.instanceId, cleansedStatuses: removed } },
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
  } else if (wpSkill.effectType === 'CLEANSE' && wpSkill.target === 'ALL_ENEMIES') {
    // Gale Sweep: strip positive buffs/barriers from all enemy creatures
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) {
        const stripped = stripPositiveBuffs(enemy, wpSkill.value);
        if (stripped.length > 0) {
          emit(
            state,
            { type: 'STATUS_CLEANSED', payload: { targetInstanceId: enemy.instanceId, cleansedStatuses: stripped } },
            onEvent
          );
        }
      }
    }
  } else if (wpSkill.effectType === 'BUFF' && wpSkill.target === 'SELF') {
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
        ally.currentAtk += wpSkill.value;
        break;
      }
    }
  } else if (wpSkill.effectType === 'BUFF' && wpSkill.target === 'ALL_ALLIES') {
    const isTimed = wpSkill.name === 'Haka Roar';
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0 && !hasStatus(ally, 'MAKUTU_SEAL')) {
        if (isTimed) {
          if (!ally.tempAtkBuffs) ally.tempAtkBuffs = [];
          ally.tempAtkBuffs.push({ value: wpSkill.value, duration: 2 });
        }
        ally.currentAtk += wpSkill.value;
        if (wpSkill.secondaryEffect?.effectType === 'IMMUNITY') {
          ally.tempUnyieldingDuration = Math.max(
            ally.tempUnyieldingDuration ?? 0,
            wpSkill.secondaryEffect.value
          );
        }
      }
    }
  } else if (wpSkill.effectType === 'DODGE' && wpSkill.target === 'ALL_ALLIES') {
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0) {
        if (!ally.tempDodgeBuffs) ally.tempDodgeBuffs = [];
        ally.tempDodgeBuffs.push({ value: wpSkill.value, duration: 1 });
      }
    }
  } else if (wpSkill.effectType === 'DELAY' && wpSkill.target === 'ENEMY_HERO') {
    applyUndertowDelay(state, oppSide, wpSkill.value, catalog);
  } else if (wpSkill.effectType === 'HASTEN' && wpSkill.target === 'RANDOM_HAND_ALLY') {
    const hand = getHand(state, side);
    for (const hCard of hand) {
      const hDef = getCardDefinition(hCard.cardId, catalog);
      if (hDef.traits.includes(heroDef.faction) && hCard.currentWait > 0) {
        hCard.currentWait = Math.max(0, hCard.currentWait - wpSkill.value);
      }
    }
  } else if (wpSkill.effectType === 'STONESKIN' && wpSkill.target === 'ALL_ALLIES') {
    for (let i = 0; i < state.lanes.length; i++) {
      const ally = getLaneUnit(state, side, i);
      if (ally && ally.currentHp > 0) {
        ally.tempMoanaShieldCap = { cap: wpSkill.value, duration: 2 };
      }
    }
  } else if (wpSkill.effectType === 'TIDE_SHIFT') {
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) {
        const res = applyTideShift(state, oppSide, i, catalog, onEvent);
        if (wpSkill.value > 10) {
          const targetIdx = res.shifted ? res.toLaneIndex : i;
          const targetUnit = getLaneUnit(state, oppSide, targetIdx);
          if (targetUnit && targetUnit.currentHp > 0) {
            const dmg = Math.round(wpSkill.value * tangaroaMult);
            const dmgRes = applyDamageToUnit(targetUnit, dmg, {
              isPhysical: false,
              bypassBarrier: false,
              stoneskinValue: 0,
            });
            recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
            if (targetUnit.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                targetIdx,
                catalog,
                onEvent,
                undefined,
                { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
                dmgRes.totalEffectiveDamage
              );
            }
          }
        }
        break;
      }
    }
  } else if (wpSkill.effectType === 'FREEZE' && wpSkill.target === 'ALL_ENEMIES') {
    const dmg = Math.round(wpSkill.value * tangaroaMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (!enemy || enemy.currentHp <= 0) continue;
      const dmgRes = applyDamageToUnit(enemy, dmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
      if (enemy.currentHp > 0 && !unitHasUnyielding(enemy, catalog)) {
        addOrRefreshStatus(enemy, { type: 'FREEZE', duration: 1 });
        emit(
          state,
          { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'FREEZE', duration: 1 } },
          onEvent
        );
      } else if (enemy.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          i,
          catalog,
          onEvent,
          undefined,
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
  } else if (wpSkill.effectType === 'PARALYZE' && wpSkill.target === 'ALL_ENEMIES') {
    const dmg = Math.round(wpSkill.value * tawhiriMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (!enemy || enemy.currentHp <= 0) continue;
      const dmgRes = applyDamageToUnit(enemy, dmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
      if (enemy.currentHp > 0 && !unitHasUnyielding(enemy, catalog)) {
        addOrRefreshStatus(enemy, { type: 'PARALYZE', duration: 1 });
        emit(
          state,
          { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'PARALYZE', duration: 1 } },
          onEvent
        );
      } else if (enemy.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          i,
          catalog,
          onEvent,
          undefined,
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
  } else if (wpSkill.effectType === 'SWEEP' && wpSkill.target === 'ALL_ENEMIES') {
    const dmg = Math.round(wpSkill.value * tawhiriMult);
    const occupied: number[] = [];
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) occupied.push(i);
    }
    const chosen: number[] = [];
    const pool = occupied.slice();
    while (chosen.length < 3 && pool.length > 0) {
      const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, pool.length);
      state.rngCursor = roll.nextCursor;
      chosen.push(pool.splice(roll.value, 1)[0]);
    }
    for (const idx of chosen) {
      const enemy = getLaneUnit(state, oppSide, idx);
      if (!enemy || enemy.currentHp <= 0) continue;
      const dmgRes = applyDamageToUnit(enemy, dmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
      if (enemy.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          idx,
          catalog,
          onEvent,
          undefined,
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
  } else if (wpSkill.effectType === 'DAMAGE' && wpSkill.target === 'LOWEST_HP_ENEMY') {
    const lowest = findLowestHpEnemy(state, side);
    if (lowest) {
      const dmg = Math.round(wpSkill.value * tawhiriMult);
      const dmgRes = applyDamageToUnit(lowest.unit, dmg, {
        isPhysical: false,
        bypassBarrier: false,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
      if (lowest.unit.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          lowest.laneIndex,
          catalog,
          onEvent,
          undefined,
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
  } else if (wpSkill.effectType === 'DAMAGE' && wpSkill.target === 'ALL_ENEMIES') {
    const dmg = Math.round(wpSkill.value * tawhiriMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (!enemy || enemy.currentHp <= 0) continue;
      const dmgRes = applyDamageToUnit(enemy, dmg, {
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
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
  } else if (wpSkill.effectType === 'PIERCE' && wpSkill.target === 'ALL_ENEMIES') {
    const occupied: Array<{ laneIndex: number; unit: LaneUnit }> = [];
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) occupied.push({ laneIndex: i, unit: enemy });
    }
    const targetList =
      wpSkill.name === 'Wero-PÅ« Assault'
        ? occupied.sort((a, b) => b.unit.currentAtk - a.unit.currentAtk).slice(0, 2)
        : occupied;
    for (const t of targetList) {
      const dmgRes = applyDamageToUnit(t.unit, wpSkill.value, {
        isPhysical: true,
        bypassBarrier: true,
        stoneskinValue: 0,
      });
      recordDamageDelta(state, heroDef.id, dmgRes.totalEffectiveDamage);
      if (t.unit.currentHp <= 0) {
        handleUnitDeath(
          state,
          oppSide,
          t.laneIndex,
          catalog,
          onEvent,
          undefined,
          { entityType: 'HERO', id: heroDef.id, name: heroDef.name, causeLabel: `${heroDef.name} (${wpSkill.name})` },
          dmgRes.totalEffectiveDamage
        );
      }
    }
    if (wpSkill.secondaryEffect?.effectType === 'DAMAGE' && wpSkill.secondaryEffect.target === 'ENEMY_HERO') {
      const actual = applyHeroDamageWithMana(getHeroState(state, oppSide), wpSkill.secondaryEffect.value);
      recordDamageDelta(state, heroDef.id, actual);
    }
  } else if (wpSkill.effectType === 'BLIGHT' && wpSkill.target === 'ALL_ENEMIES') {
    const blightVal = Math.round(wpSkill.value * whiroMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) {
        addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: blightVal });
        emit(
          state,
          { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'BLIGHT', duration: 99 } },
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
        Math.round(wpSkill.value * whiroMult),
        { mode: 'HERO' },
        catalog,
        onEvent,
        undefined,
        wpSkill.name
      );
    }
  } else if (wpSkill.effectType === 'DRAIN' && wpSkill.target === 'ALL_ENEMIES') {
    const drainVal = Math.round(wpSkill.value * whiroMult);
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) {
        applyDrainToEnemy(state, side, i, drainVal, { mode: 'HERO' }, catalog, onEvent, undefined, wpSkill.name);
      }
    }
    if (wpSkill.secondaryEffect?.effectType === 'GRAVEYARD_SEAL' || highestTier >= 10) {
      const dur = wpSkill.secondaryEffect?.value ?? 2;
      setGraveyardSealedTurns(state, oppSide, Math.max(getGraveyardSealedTurns(state, oppSide), dur));
      emit(
        state,
        { type: 'GRAVEYARD_SEALED', payload: { targetSide: oppSide, duration: dur, sourceInstanceId: heroDef.id } },
        onEvent
      );
    }
  } else if (wpSkill.effectType === 'MAKUTU_BACKLASH' && wpSkill.target === 'ALL_ENEMIES') {
    const backlashVal = Math.round(wpSkill.value * whiroMult);
    let appliedAny = false;
    for (let i = 0; i < state.lanes.length; i++) {
      const enemy = getLaneUnit(state, oppSide, i);
      if (enemy && enemy.currentHp > 0) {
        addOrRefreshStatus(enemy, { type: 'MAKUTU_BACKLASH', duration: 2, value: backlashVal });
        appliedAny = true;
        emit(
          state,
          { type: 'STATUS_APPLIED', payload: { targetInstanceId: enemy.instanceId, status: 'MAKUTU_BACKLASH', duration: 2 } },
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
    { type: 'WHAKAPAPA_TRIGGERED', payload: { side, tier: highestTier, faction: heroDef.faction } },
    onEvent
  );
}

/**
 * Step 5 â€” Sequential Left-to-Right Lane Combat (Lanes 0 â†’ 4, activeSide Attacking ONLY).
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

  // Pre-attack TURN_START skills on activeSide (e.g., Whakanoa Purify cleanses MÄkutu BEFORE backlash triggers)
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

  // Sequential Lane Loop (Lanes 0 â†’ active lanes.length - 1, activeSide attacking only)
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
    const attackerActiveTraits = getUnitActiveTraits(state, side, attacker, catalog);
    const onAttackSkills = getActiveSkills(attacker, attackerDef)
      .filter((s) => s.trigger === 'ON_ATTACK')
      // Always execute Gale Strip before active damage skills so Barriers are removed first
      .sort((a, b) => {
        const aStrip = a.id.startsWith('gale_strip') ? 0 : 1;
        const bStrip = b.id.startsWith('gale_strip') ? 0 : 1;
        return aStrip - bStrip;
      });
    const canPhysicalAttack = !hasStatus(attacker, 'PARALYZE');

    const eyeOfStormActive =
      unitHasEyeOfTheStorm(attacker, catalog) &&
      countFriendlyFactionUnits(state, side, 'TAWHIRIMATEA', catalog) >= 4;
    const eyeDmgMult = eyeOfStormActive ? 1.35 : 1.0;
    const onSquallTerrain = getLaneTerrain(state, side, laneIndex) === 'TAWHIRIMATEA';
    const squallDmgMult = onSquallTerrain ? 1.15 : 1.0;
    const tawhiriMaraMult = getMaramatakaTawhiriSkillMultiplier(state, attackerFaction);
    const tangaroaMaraMult = getMaramatakaTangaroaSkillMultiplier(state, attackerFaction);
    const whiroMaraMult = getMaramatakaWhiroPotencyMultiplier(state, attackerFaction);

    // 5a. Active Unit ON_ATTACK Skills
    for (const skill of onAttackSkills) {
      if (attacker.currentHp <= 0) break;

      const isEyeDoubled =
        eyeOfStormActive &&
        (skill.effectType === 'DAMAGE' ||
          skill.effectType === 'SWEEP' ||
          skill.effectType === 'PARALYZE' ||
          skill.effectType === 'FREEZE' ||
          skill.effectType === 'DRAIN');
      const repeatCount = isEyeDoubled ? 2 : 1;

      if (skill.id === 'maui_hook_card') {
        const form = attacker.activeTipuaForm ?? resolveDominantWhakapapaFaction(state, side, catalog, attacker.instanceId);
        const targetIds: string[] = [];
        if (form === 'TANGAROA') {
          const strongest = findStrongestEnemyLane(state, oppSide);
          if (strongest) {
            const dragged = dragEnemyUnitToFrontLane(state, oppSide, strongest.laneIndex, catalog, onEvent);
            const hooked = getLaneUnit(state, oppSide, dragged.laneIndex);
            if (hooked && hooked.currentHp > 0) {
              const dmgRes = applyDamageToUnit(hooked, skill.value, { isPhysical: true, bypassBarrier: false, stoneskinValue: 0 });
              recordDamageDelta(state, attacker.cardId, dmgRes.totalEffectiveDamage);
              targetIds.push(hooked.instanceId);
              if (hooked.currentHp <= 0) {
                handleUnitDeath(state, oppSide, dragged.laneIndex, catalog, onEvent, attacker, { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name }, dmgRes.totalEffectiveDamage);
              }
            }
          }
          applyUndertowDelay(state, oppSide, 1, catalog);
        } else if (form === 'TUMATAUENGA') {
          const defender = getLaneUnit(state, oppSide, laneIndex);
          if (defender && defender.currentHp > 0) {
            const dmgRes = applyDamageToUnit(defender, skill.value, { isPhysical: true, bypassBarrier: true, stoneskinValue: 0 });
            recordDamageDelta(state, attacker.cardId, dmgRes.totalEffectiveDamage);
            targetIds.push(defender.instanceId);
            if (defender.currentHp > 0 && !unitHasUnyielding(defender, catalog)) {
              addOrRefreshStatus(defender, { type: 'PARALYZE', duration: 1 });
              emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: defender.instanceId, status: 'PARALYZE', duration: 1 } }, onEvent);
            } else if (defender.currentHp <= 0) {
              handleUnitDeath(state, oppSide, laneIndex, catalog, onEvent, attacker, { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name }, dmgRes.totalEffectiveDamage);
            }
          }
        } else if (form === 'TAWHIRIMATEA') {
          const oppHero = getHeroState(state, oppSide);
          const dmg = Math.round(skill.value * tawhiriMaraMult);
          const actual = applyHeroDamageWithMana(oppHero, dmg);
          recordDamageDelta(state, attacker.cardId, actual);
          targetIds.push(oppHero.definitionId);
          const defender = getLaneUnit(state, oppSide, laneIndex);
          if (defender && defender.currentHp > 0 && !unitHasUnyielding(defender, catalog)) {
            addOrRefreshStatus(defender, { type: 'PARALYZE', duration: 1 });
            emit(state, { type: 'STATUS_APPLIED', payload: { targetInstanceId: defender.instanceId, status: 'PARALYZE', duration: 1 } }, onEvent);
          }
        } else if (form === 'TANE_MAHUTA') {
          const removed = removeStatuses(attacker, CLEANSE_PRIORITY, 2);
          if (removed.length > 0) {
            emit(state, { type: 'STATUS_CLEANSED', payload: { targetInstanceId: attacker.instanceId, cleansedStatuses: removed } }, onEvent);
          }
          const gained = applyBarrier(attacker, 280, { stack: true });
          if (gained > 0) recordHealingDelta(state, attacker.cardId, gained);
          const lowest = findLowestHpRatioAlly(state, side);
          if (lowest) {
            const healRes = applyHealWithOverheal(state, side, lowest.laneIndex, lowest.unit, 260, catalog);
            recordHealingDelta(state, attacker.cardId, healRes.healed + healRes.barrierGained);
            targetIds.push(lowest.unit.instanceId);
          }
        } else {
          const { targetInstanceId } = applyDrainToEnemy(
            state,
            side,
            laneIndex,
            Math.round(skill.value * whiroMaraMult),
            { mode: 'UNIT', laneIndex, unit: attacker },
            catalog,
            onEvent,
            attacker
          );
          if (targetInstanceId) {
            targetIds.push(targetInstanceId);
            const oppUnit = getLaneUnit(state, oppSide, laneIndex);
            if (oppUnit && oppUnit.currentHp > 0) {
              stripPositiveBuffs(oppUnit, 1);
              addOrRefreshStatus(oppUnit, { type: 'MAKUTU_BACKLASH', duration: 2, value: 220 });
            }
          }
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: { sourceInstanceId: attacker.instanceId, skillId: skill.id, effectType: skill.effectType, targetInstanceIds: targetIds },
          },
          onEvent
        );
      } else if (skill.effectType === 'CLEANSE' && skill.id.startsWith('gale_strip')) {
        const defender = getLaneUnit(state, oppSide, laneIndex);
        if (defender && defender.currentHp > 0) {
          const stripped = stripPositiveBuffs(defender, skill.value);
          if (stripped.length > 0) {
            emit(
              state,
              { type: 'STATUS_CLEANSED', payload: { targetInstanceId: defender.instanceId, cleansedStatuses: stripped } },
              onEvent
            );
            emit(
              state,
              {
                type: 'SKILL_TRIGGERED',
                payload: {
                  sourceInstanceId: attacker.instanceId,
                  skillId: skill.id,
                  effectType: 'CLEANSE',
                  targetInstanceIds: [defender.instanceId],
                },
              },
              onEvent
            );
            triggerSquallHasteIfApplicable(state, side, laneIndex, attacker, catalog, onEvent);
          }
        }
      } else if (skill.effectType === 'TIDE_SHIFT') {
        const rank = skill.rank ?? skill.value ?? 1;
        const shiftedIds: string[] = [];
        for (let offset = 0; offset < rank; offset++) {
          const targetLane = laneIndex + offset;
          if (targetLane >= state.lanes.length) break;
          const res = applyTideShift(state, oppSide, targetLane, catalog, onEvent);
          if (res.shifted && res.targetInstanceId) shiftedIds.push(res.targetInstanceId);
        }
        if (shiftedIds.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'TIDE_SHIFT',
                targetInstanceIds: shiftedIds,
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'DELAY') {
        const delayedCardId = applyUndertowDelay(state, oppSide, skill.value, catalog);
        if (delayedCardId) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'DELAY',
                targetInstanceIds: [delayedCardId],
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'FREEZE') {
        for (let rep = 0; rep < repeatCount; rep++) {
          const defender = getLaneUnit(state, oppSide, laneIndex);
          if (!defender || defender.currentHp <= 0) break;
          const dmg = Math.round(skill.value * tangaroaMaraMult * eyeDmgMult);
          const dmgRes = applyDamageToUnit(defender, dmg, {
            isPhysical: false,
            bypassBarrier: false,
            stoneskinValue: 0,
          });
          recordDamageDelta(state, attacker.cardId, dmgRes.totalEffectiveDamage);
          if (defender.currentHp > 0 && !unitHasUnyielding(defender, catalog)) {
            const rank = skill.rank ?? 1;
            const freezeChance = Math.min(1, ((25 + 5 * rank) / 100) * tangaroaMaraMult);
            const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
            state.rngCursor = roll.nextCursor;
            if (roll.value < freezeChance) {
              addOrRefreshStatus(defender, { type: 'FREEZE', duration: 1 });
              emit(
                state,
                { type: 'STATUS_APPLIED', payload: { targetInstanceId: defender.instanceId, status: 'FREEZE', duration: 1 } },
                onEvent
              );
            }
          }
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'FREEZE',
                targetInstanceIds: [defender.instanceId],
              },
            },
            onEvent
          );
          if (defender.currentHp <= 0) {
            handleUnitDeath(
              state,
              oppSide,
              laneIndex,
              catalog,
              onEvent,
              attacker,
              { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name },
              dmgRes.totalEffectiveDamage
            );
          }
        }
      } else if (skill.effectType === 'PARALYZE') {
        for (let rep = 0; rep < repeatCount; rep++) {
          const defender = getLaneUnit(state, oppSide, laneIndex);
          if (!defender || defender.currentHp <= 0) break;
          const dmg = Math.round(skill.value * squallDmgMult * tawhiriMaraMult * eyeDmgMult);
          const dmgRes = applyDamageToUnit(defender, dmg, {
            isPhysical: false,
            bypassBarrier: false,
            stoneskinValue: 0,
          });
          recordDamageDelta(state, attacker.cardId, dmgRes.totalEffectiveDamage);
          if (defender.currentHp > 0 && !unitHasUnyielding(defender, catalog)) {
            const rank = skill.rank ?? 1;
            const paraChance = Math.min(1, (30 + 5 * rank) / 100);
            const roll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
            state.rngCursor = roll.nextCursor;
            if (roll.value < paraChance) {
              addOrRefreshStatus(defender, { type: 'PARALYZE', duration: 1 });
              emit(
                state,
                { type: 'STATUS_APPLIED', payload: { targetInstanceId: defender.instanceId, status: 'PARALYZE', duration: 1 } },
                onEvent
              );
            }
          }
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'PARALYZE',
                targetInstanceIds: [defender.instanceId],
              },
            },
            onEvent
          );
          triggerSquallHasteIfApplicable(state, side, laneIndex, attacker, catalog, onEvent);
          if (defender.currentHp <= 0) {
            handleUnitDeath(
              state,
              oppSide,
              laneIndex,
              catalog,
              onEvent,
              attacker,
              { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name },
              dmgRes.totalEffectiveDamage
            );
          }
        }
      } else if (skill.effectType === 'SWEEP' && skill.id.startsWith('chain_lightning')) {
        for (let rep = 0; rep < repeatCount; rep++) {
          const hitIndices: number[] = [];
          const directDef = getLaneUnit(state, oppSide, laneIndex);
          if (directDef && directDef.currentHp > 0) hitIndices.push(laneIndex);
          const otherPool: number[] = [];
          for (let li = 0; li < state.lanes.length; li++) {
            if (li === laneIndex) continue;
            const cand = getLaneUnit(state, oppSide, li);
            if (cand && cand.currentHp > 0) otherPool.push(li);
          }
          while (hitIndices.length < 3 && otherPool.length > 0) {
            const roll = nextInt(state.rngSeed, state.rngCursor ?? 0, otherPool.length);
            state.rngCursor = roll.nextCursor;
            hitIndices.push(otherPool.splice(roll.value, 1)[0]);
          }
          if (hitIndices.length === 0) break;
          const dmg = Math.round(skill.value * squallDmgMult * tawhiriMaraMult * eyeDmgMult);
          const targetIds: string[] = [];
          for (const tIdx of hitIndices) {
            const target = getLaneUnit(state, oppSide, tIdx);
            if (!target || target.currentHp <= 0) continue;
            targetIds.push(target.instanceId);
            const dmgRes = applyDamageToUnit(target, dmg, {
              isPhysical: false,
              bypassBarrier: false,
              stoneskinValue: 0,
            });
            recordDamageDelta(state, attacker.cardId, dmgRes.totalEffectiveDamage);
            if (target.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                tIdx,
                catalog,
                onEvent,
                attacker,
                { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name },
                dmgRes.totalEffectiveDamage
              );
            }
          }
          if (hitIndices.length >= 2 && friendlyHeroDef.faction === 'TAWHIRIMATEA') {
            applyHeroMana(friendlyHero, FACTION_TRIGGER_MANA);
          }
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'SWEEP',
                targetInstanceIds: targetIds,
              },
            },
            onEvent
          );
          triggerSquallHasteIfApplicable(state, side, laneIndex, attacker, catalog, onEvent);
        }
      } else if (skill.effectType === 'DAMAGE' && skill.id.startsWith('sky_strike')) {
        for (let rep = 0; rep < repeatCount; rep++) {
          const oppHero = getHeroState(state, oppSide);
          const oppHeroDef = getHeroDefinition(oppHero.definitionId, catalog);
          const rawDmg = Math.round(skill.value * squallDmgMult * tawhiriMaraMult * eyeDmgMult);
          const actualDmg = applyHeroDamageWithMana(oppHero, rawDmg);
          recordDamageDelta(state, attacker.cardId, actualDmg);
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'DAMAGE',
                targetInstanceIds: [oppHeroDef.id],
              },
            },
            onEvent
          );
          triggerSquallHasteIfApplicable(state, side, laneIndex, attacker, catalog, onEvent);
        }
      } else if (skill.effectType === 'BLIGHT') {
        const defender = getLaneUnit(state, oppSide, laneIndex);
        if (defender && defender.currentHp > 0) {
          addOrRefreshStatus(defender, {
            type: 'BLIGHT',
            duration: 99,
            value: Math.round(skill.value * whiroMaraMult),
          });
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
          const backlashVal = Math.round(skill.value * whiroMaraMult);
          for (const t of targets) {
            addOrRefreshStatus(t, {
              type: 'MAKUTU_BACKLASH',
              duration: 2,
              value: backlashVal,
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
          Math.round(skill.value * whiroMaraMult),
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
      } else if (skill.effectType === 'SEND_TO_DECK_TOP' || skill.effectType === 'SEND_TO_DECK_BOTTOM') {
        const pos = skill.effectType === 'SEND_TO_DECK_TOP' ? 'TOP' : 'BOTTOM';
        const targetSide = skill.target === 'FRIENDLY_HERO' || skill.target === 'SELF' ? side : oppSide;
        const targetIdx =
          skill.target === 'SELF'
            ? laneIndex
            : getLaneUnit(state, targetSide, laneIndex)
            ? laneIndex
            : state.lanes.findIndex((l) => (targetSide === 'PLAYER' ? l.playerSide : l.enemySide) !== null);
        if (targetIdx >= 0) {
          const res = sendCardToDeck(
            state,
            targetSide,
            { fromZone: 'BATTLEFIELD', fromIndex: targetIdx, position: pos, sourceInstanceId: attacker.instanceId },
            catalog,
            onEvent
          );
          if (res) {
            emit(
              state,
              {
                type: 'SKILL_TRIGGERED',
                payload: {
                  sourceInstanceId: attacker.instanceId,
                  skillId: skill.id,
                  effectType: skill.effectType,
                  targetInstanceIds: [res.cardId],
                },
              },
              onEvent
            );
          }
        }
      } else if (skill.effectType === 'DISCARD_CARD') {
        const targetSide = skill.target === 'FRIENDLY_HERO' || skill.target === 'RANDOM_HAND_ALLY' ? side : oppSide;
        const discarded = discardCardsFromHand(
          state,
          targetSide,
          Math.max(1, skill.value || 1),
          { selection: 'RANDOM', sourceInstanceId: attacker.instanceId },
          catalog,
          onEvent
        );
        if (discarded.length > 0) {
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: skill.id,
                effectType: 'DISCARD_CARD',
                targetInstanceIds: discarded,
              },
            },
            onEvent
          );
        }
      }
    }

    // 5b. MÄkutu Backlash Check on Attacker (before physical strike)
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
          handleUnitDeath(
            state,
            side,
            laneIndex,
            catalog,
            onEvent,
            undefined,
            { entityType: 'EFFECT', id: 'status_makutu_backlash', name: 'Mākutu: Backlash' },
            backlashDmg
          );
          continue;
        }
      }
    }

    // 5c. Physical Strike (unless PARALYZE)
    if (canPhysicalAttack && getLaneUnit(state, side, laneIndex) === attacker && attacker.currentHp > 0) {
      const isTumatauenga = attackerActiveTraits.includes('TUMATAUENGA');
      let effectiveAtk = attacker.currentAtk;
      if (isWhiroTerrainThreat(state, side, laneIndex, attackerFaction)) {
        effectiveAtk = Math.round(effectiveAtk * 0.9);
      }
      effectiveAtk = Math.round(effectiveAtk * getMaramatakaTuAtkMultiplier(state, isTumatauenga));

      // Battle Rush (+45 * rank on first physical strike after deployment)
      if (!attacker.hasAttacked) {
        const rushBonus = getBattleRushBonus(attacker, catalog);
        if (rushBonus > 0) {
          effectiveAtk += rushBonus;
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: 'battle_rush',
                effectType: 'BUFF',
                targetInstanceIds: [attacker.instanceId],
              },
            },
            onEvent
          );
        }
      }
      attacker.hasAttacked = true;

      // Rangatira Command (on KÅkÅwai Battleground: ignore 50% damage reduction + +15 Hero Mana)
      let ignoreReductionRatio = 0;
      if (unitHasRangatiraCommand(attacker, catalog) && getLaneTerrain(state, side, laneIndex) === 'TUMATAUENGA') {
        ignoreReductionRatio = 0.5;
        applyHeroMana(friendlyHero, 15);
      }

      const defender = getLaneUnit(state, oppSide, laneIndex);
      if (defender && defender.currentHp > 0) {
        const defenderDef = getCardDefinition(defender.cardId, catalog);
        const defenderFaction = defenderDef.traits[0];

        // 1. Dodge check (capped at 70%)
        const dodgeChance = getUnitDodgeChance(state, oppSide, laneIndex, defender, catalog);
        if (dodgeChance > 0) {
          const dodgeRoll = nextFloat(state.rngSeed, state.rngCursor ?? 0);
          state.rngCursor = dodgeRoll.nextCursor;
          if (dodgeRoll.value < dodgeChance / 100) {
            emit(
              state,
              {
                type: 'DODGE_TRIGGERED',
                payload: { unitInstanceId: defender.instanceId, laneIndex, side: oppSide },
              },
              onEvent
            );
            const oppHero = getHeroState(state, oppSide);
            if (getHeroDefinition(oppHero.definitionId, catalog).faction === 'TANGAROA') {
              applyHeroMana(oppHero, FACTION_TRIGGER_MANA);
            }
            continue;
          }
        }

        const isCounter = isCounterFaction(attackerFaction, defenderFaction);
        const multiplier =
          getFactionDamageMultiplier(attackerFaction, defenderFaction) *
          getAtuaBaneBonusMultiplier(attacker, defenderDef, catalog);
        let rawDamage = Math.round(effectiveAtk * multiplier);

        // 2. Shatter Barrier (strips opposing Barrier and deals +35 * rank bonus physical damage)
        const shatterRank = getShatterBarrierRank(attacker, catalog);
        if (shatterRank > 0 && hasStatus(defender, 'BARRIER')) {
          defender.activeStatuses = defender.activeStatuses.filter((s) => s.type !== 'BARRIER');
          rawDamage += 35 * shatterRank;
          emit(
            state,
            { type: 'STATUS_CLEANSED', payload: { targetInstanceId: defender.instanceId, cleansedStatuses: ['BARRIER'] } },
            onEvent
          );
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: `shatter_barrier_${shatterRank}`,
                effectType: 'DAMAGE',
                targetInstanceIds: [defender.instanceId],
              },
            },
            onEvent
          );
        }

        // 3. Execute (+(60% + 10% * rank) against enemies below 40% HP)
        const executeRank = getExecuteRank(attacker, catalog);
        if (executeRank > 0 && defender.currentHp < defender.maxHp * 0.4) {
          rawDamage = Math.round(rawDamage * (1 + 0.6 + 0.1 * executeRank));
        }

        // 4. Pierce (bypass Barriers + overflow 15% * rank directly to Enemy Hero)
        const pierceRank = getPierceRank(attacker, catalog);
        const bypassBarrier = pierceRank > 0;
        const stoneskin = getStoneskinValue(defender, catalog);
        const moanaShieldCap = getMoanaShieldCap(defender, catalog);
        const defenderHpBefore = defender.currentHp;

        const result = applyDamageToUnit(defender, rawDamage, {
          isPhysical: true,
          bypassBarrier,
          stoneskinValue: stoneskin,
          moanaShieldCap,
          ignoreReductionRatio,
        });
        recordDamageDelta(state, attacker.cardId, result.totalEffectiveDamage);

        if (pierceRank > 0 && rawDamage > 0) {
          const overflow = Math.round(rawDamage * 0.15 * pierceRank);
          if (overflow > 0) {
            const actualOverflow = applyHeroDamageWithMana(getHeroState(state, oppSide), overflow);
            recordDamageDelta(state, attacker.cardId, actualOverflow);
          }
        }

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

        // 5. Bloodlust (permanent +30 * rank ATK on physical damage dealt)
        const bloodlustBonus = getBloodlustBonus(attacker, catalog);
        if (bloodlustBonus > 0 && result.totalEffectiveDamage > 0 && !hasStatus(attacker, 'MAKUTU_SEAL')) {
          attacker.currentAtk += bloodlustBonus;
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: attacker.instanceId,
                skillId: 'bloodlust',
                effectType: 'BUFF',
                targetInstanceIds: [attacker.instanceId],
              },
            },
            onEvent
          );
        }

        // 6. Cleave (overkill damage beyond defender's remaining HP carries straight into Enemy Hero)
        const cleaveRank = getCleaveRank(attacker, catalog);
        if (cleaveRank > 0 && defender.currentHp <= 0 && result.postReductionDamage > defenderHpBefore) {
          const overkill = result.postReductionDamage - defenderHpBefore;
          const actualOverkill = applyHeroDamageWithMana(getHeroState(state, oppSide), overkill);
          recordDamageDelta(state, attacker.cardId, actualOverkill);
        }

        // 6b. Sweep (physical splash damage into adjacent opposing lanes)
        const sweepRatio = getSweepRatio(attacker, catalog);
        if (sweepRatio > 0 && result.postReductionDamage > 0) {
          const splashDmg = Math.round(result.postReductionDamage * sweepRatio);
          const splashTargets: string[] = [];
          for (const adjIdx of [laneIndex - 1, laneIndex + 1]) {
            if (adjIdx < 0 || adjIdx >= state.lanes.length) continue;
            const adjEnemy = getLaneUnit(state, oppSide, adjIdx);
            if (!adjEnemy || adjEnemy.currentHp <= 0) continue;
            const adjDef = getCardDefinition(adjEnemy.cardId, catalog);
            const adjRes = applyDamageToUnit(adjEnemy, splashDmg, {
              isPhysical: true,
              bypassBarrier: false,
              stoneskinValue: getStoneskinValue(adjEnemy, catalog),
              moanaShieldCap: getMoanaShieldCap(adjEnemy, catalog),
            });
            recordDamageDelta(state, attacker.cardId, adjRes.totalEffectiveDamage);
            splashTargets.push(adjEnemy.instanceId);
            if (adjEnemy.currentHp <= 0) {
              handleUnitDeath(
                state,
                oppSide,
                adjIdx,
                catalog,
                onEvent,
                attacker,
                { entityType: 'CARD', id: attacker.cardId, name: attackerDef.name },
                adjRes.totalEffectiveDamage
              );
            } else {
              void adjDef;
            }
          }
          if (splashTargets.length > 0) {
            emit(
              state,
              {
                type: 'SKILL_TRIGGERED',
                payload: {
                  sourceInstanceId: attacker.instanceId,
                  skillId: 'sweep',
                  effectType: 'SWEEP',
                  targetInstanceIds: splashTargets,
                },
              },
              onEvent
            );
          }
        }

        // 7. Counter (defender retaliates immediately for 45 * rank physical damage)
        const counterDmg = getCounterValue(defender, catalog);
        if (counterDmg > 0 && attacker.currentHp > 0) {
          const counterRes = applyDamageToUnit(attacker, counterDmg, {
            isPhysical: true,
            bypassBarrier: false,
            stoneskinValue: getStoneskinValue(attacker, catalog),
            moanaShieldCap: getMoanaShieldCap(attacker, catalog),
          });
          recordDamageDelta(state, defender.cardId, counterRes.totalEffectiveDamage);
          emit(
            state,
            {
              type: 'SKILL_TRIGGERED',
              payload: {
                sourceInstanceId: defender.instanceId,
                skillId: 'counter',
                effectType: 'COUNTER',
                targetInstanceIds: [attacker.instanceId],
              },
            },
            onEvent
          );
          if (attacker.currentHp <= 0) {
            handleUnitDeath(
              state,
              side,
              laneIndex,
              catalog,
              onEvent,
              defender,
              { entityType: 'CARD', id: defender.cardId, name: defenderDef.name },
              counterRes.totalEffectiveDamage
            );
          }
        }

        // 5d. Death & Reactive Defense (ON_DEATH Revive / Tidal Cycle / 5-Star Disposal Exile / Soul Reaper)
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
        const heroSlayerRank = getHeroSlayerRank(attacker, catalog);
        const bonusDirect = heroSlayerRank > 0 ? 50 * heroSlayerRank : 0;
        const damage = Math.round(effectiveAtk * multiplier) + bonusDirect;

        const actualDamage = applyHeroDamageWithMana(oppHero, damage);
        recordDamageDelta(state, attacker.cardId, actualDamage);

        const rakuMana = getMaramatakaTuHeroStrikeManaBonus(state, isTumatauenga);
        if (rakuMana > 0 && actualDamage > 0) {
          applyHeroMana(friendlyHero, rakuMana);
        }

        const bloodlustBonus = getBloodlustBonus(attacker, catalog);
        if (bloodlustBonus > 0 && actualDamage > 0 && !hasStatus(attacker, 'MAKUTU_SEAL')) {
          attacker.currentAtk += bloodlustBonus;
        }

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
 * Step 6 â€” Active Player Round-End Effects, Victory Check & Turn Handoff.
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
          const healVal = Math.round(skill.value * getMaramatakaHealBarrierMultiplier(state, def.traits[0]));
          const healRes = applyHealWithOverheal(
            state,
            side,
            lowest.laneIndex,
            lowest.unit,
            healVal,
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
      } else if (skill.effectType === 'HEAL' && skill.target === 'ALL_ALLIES') {
        const healVal = Math.round(skill.value * getMaramatakaHealBarrierMultiplier(state, def.traits[0]));
        const healedIds: string[] = [];
        for (let li = 0; li < state.lanes.length; li++) {
          const ally = getLaneUnit(state, side, li);
          if (!ally || ally.currentHp <= 0) continue;
          const healRes = applyHealWithOverheal(state, side, li, ally, healVal, catalog);
          if (healRes.healed > 0 || healRes.barrierGained > 0) {
            recordHealingDelta(state, unit.cardId, healRes.healed + healRes.barrierGained);
            healedIds.push(ally.instanceId);
          }
        }
        if (healedIds.length > 0) {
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
                targetInstanceIds: healedIds,
              },
            },
            onEvent
          );
        }
      } else if (skill.effectType === 'HEAL' && skill.target === 'FRIENDLY_HERO') {
        const healVal = Math.round(skill.value * getMaramatakaHealBarrierMultiplier(state, def.traits[0]));
        const before = heroState.currentHp;
        heroState.currentHp = Math.min(heroState.maxHp, heroState.currentHp + healVal);
        const healed = heroState.currentHp - before;
        if (healed > 0) {
          recordHealingDelta(state, unit.cardId, healed);
          if (heroDef.faction === 'TANE_MAHUTA') {
            applyHeroMana(heroState, FACTION_TRIGGER_MANA);
          }
        }
        emit(
          state,
          {
            type: 'SKILL_TRIGGERED',
            payload: {
              sourceInstanceId: unit.instanceId,
              skillId: skill.id,
              effectType: 'HEAL',
              targetInstanceIds: [heroDef.id],
            },
          },
          onEvent
        );
      } else if (skill.effectType === 'CLEANSE') {
        executeCleanse(state, side, laneIdx, unit, skill, catalog, onEvent);
      } else if (skill.effectType === 'BLIGHT' && skill.target === 'LANE_ENEMY') {
        const enemy = getLaneUnit(state, oppSide, laneIdx);
        if (enemy && enemy.currentHp > 0) {
          const blightVal = Math.round(
            skill.value * getMaramatakaWhiroPotencyMultiplier(state, def.traits[0])
          );
          addOrRefreshStatus(enemy, { type: 'BLIGHT', duration: 99, value: blightVal });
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
      handleUnitDeath(
        state,
        side,
        laneIdx,
        catalog,
        onEvent,
        undefined,
        { entityType: 'EFFECT', id: 'status_blight', name: 'Blight' },
        blight.value
      );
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
        handleUnitDeath(
          state,
          side,
          laneIdx,
          catalog,
          onEvent,
          undefined,
          { entityType: 'EFFECT', id: 'terrain_rarohenga_mist', name: 'Rarohenga Mist' },
          chipDmg
        );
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
      if (unit.tempAtkBuffs && unit.tempAtkBuffs.length > 0) {
        const keep: Array<{ value: number; duration: number }> = [];
        for (const b of unit.tempAtkBuffs) {
          b.duration -= 1;
          if (b.duration <= 0) {
            unit.currentAtk = Math.max(0, unit.currentAtk - b.value);
          } else {
            keep.push(b);
          }
        }
        unit.tempAtkBuffs = keep;
      }
      if (unit.tempDodgeBuffs && unit.tempDodgeBuffs.length > 0) {
        unit.tempDodgeBuffs = unit.tempDodgeBuffs.filter((b) => {
          b.duration -= 1;
          return b.duration > 0;
        });
      }
      if (unit.tempMoanaShieldCap) {
        unit.tempMoanaShieldCap.duration -= 1;
        if (unit.tempMoanaShieldCap.duration <= 0) {
          unit.tempMoanaShieldCap = undefined;
        }
      }
      if (unit.tempUnyieldingDuration && unit.tempUnyieldingDuration > 0) {
        unit.tempUnyieldingDuration -= 1;
        if (unit.tempUnyieldingDuration <= 0) {
          unit.tempUnyieldingDuration = undefined;
        }
      }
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
    if (pDmg > 0 && state.playerHero.currentHp <= 0) {
      const pHeroDef = getHeroDefinition(state.playerHero.definitionId, catalog);
      recordKillAndDeathDelta(
        state,
        { id: pHeroDef.id, name: pHeroDef.name },
        { entityType: 'EFFECT', id: 'sudden_death_fatigue', name: 'Sudden Death Fatigue' },
        pDmg
      );
    }
    if (eDmg > 0 && state.enemyHero.currentHp <= 0) {
      const eHeroDef = getHeroDefinition(state.enemyHero.definitionId, catalog);
      recordKillAndDeathDelta(
        state,
        { id: eHeroDef.id, name: eHeroDef.name },
        { entityType: 'EFFECT', id: 'sudden_death_fatigue', name: 'Sudden Death Fatigue' },
        eDmg
      );
    }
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

  // 7. Turn Handoff to opposing player + Maramataka Lunar Cycle transition
  state.activeSide = oppSide;
  state.turnNumber += 1;
  state.roundNumber = Math.ceil(state.turnNumber / 2);
  state.activePhase = 'DRAW_TICK';
  advanceMaramatakaIfNeeded(state, (ev) => emit(state, ev, onEvent));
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
