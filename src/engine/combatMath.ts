import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from './catalog';
import { getMaramatakaTangaroaDodgeBonus } from './maramataka';
import { cloneSessionRecordDeltas } from './records';
import {
  FACTION_COUNTERS,
  MAX_LANES,
  type ActiveStatus,
  type ActiveStatusType,
  type AtuaFaction,
  type BoardFramingMetrics,
  type CardCatalog,
  type CardDefinition,
  type CardSkill,
  type EngineEvent,
  type LaneUnit,
  type MatchState,
  type Side,
} from './types';

export const FACTION_TRIGGER_MANA = 12;
export const OVERHEAL_CAP_RATIO = 0.4;
export const PATUPAIAREHE_TRAIT: AtuaFaction = 'TANE_MAHUTA';

export function getOppositeSide(side: Side): Side {
  return side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
}

export function getHeroState(state: MatchState, side: Side) {
  return side === 'PLAYER' ? state.playerHero : state.enemyHero;
}

export function getLaneUnit(state: MatchState, side: Side, laneIndex: number): LaneUnit | null {
  const lane = state.lanes[laneIndex];
  if (!lane) return null;
  return side === 'PLAYER' ? lane.playerSide : lane.enemySide;
}

export function setLaneUnit(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unit: LaneUnit | null
): void {
  const lane = state.lanes[laneIndex];
  if (!lane) return;
  if (side === 'PLAYER') {
    lane.playerSide = unit;
  } else {
    lane.enemySide = unit;
  }
}

export function getLaneTerrain(state: MatchState, side: Side, laneIndex: number): AtuaFaction | 'NEUTRAL' {
  const lane = state.lanes[laneIndex];
  if (!lane) return 'NEUTRAL';
  return side === 'PLAYER' ? lane.playerTerrain : lane.enemyTerrain;
}

export function setLaneTerrain(
  state: MatchState,
  side: Side,
  laneIndex: number,
  terrain: AtuaFaction | 'NEUTRAL'
): void {
  const lane = state.lanes[laneIndex];
  if (!lane) return;
  if (side === 'PLAYER') {
    lane.playerTerrain = terrain;
  } else {
    lane.enemyTerrain = terrain;
  }
}

export function getLaneStatuses(state: MatchState, side: Side, laneIndex: number) {
  const lane = state.lanes[laneIndex];
  if (!lane) return [];
  return side === 'PLAYER' ? lane.playerLaneStatuses : lane.enemyLaneStatuses;
}

export function getActiveWhakapapaTier(
  factionCount: number,
  learnedTiers?: readonly number[]
): 0 | 2 | 4 | 6 | 8 | 10 {
  if (learnedTiers && learnedTiers.length > 0) {
    const met = learnedTiers.filter((t) => t <= factionCount).sort((a, b) => b - a);
    const highest = met[0];
    if (highest === 10 || highest === 8 || highest === 6 || highest === 4 || highest === 2) {
      return highest;
    }
    return 0;
  }
  if (factionCount >= 10) return 10;
  if (factionCount >= 8) return 8;
  if (factionCount >= 6) return 6;
  if (factionCount >= 4) return 4;
  if (factionCount >= 2) return 2;
  return 0;
}

export function pushEvent(state: MatchState, event: EngineEvent): void {
  if (!state.eventLog) {
    state.eventLog = [];
  }
  state.eventLog.push(event);
}

export function isCounterFaction(attackerFaction: AtuaFaction, defenderFaction: AtuaFaction): boolean {
  return FACTION_COUNTERS[attackerFaction] === defenderFaction;
}

/**
 * +20% damage when attacking a countered faction, -15% when attacking a faction that counters you.
 */
export function getFactionDamageMultiplier(
  attackerFaction: AtuaFaction,
  defenderFaction: AtuaFaction
): number {
  if (isCounterFaction(attackerFaction, defenderFaction)) {
    return 1.2;
  }
  if (isCounterFaction(defenderFaction, attackerFaction)) {
    return 0.85;
  }
  return 1.0;
}

export function getActiveSkills(unit: LaneUnit, cardDef: CardDefinition): CardSkill[] {
  const level = unit.level ?? 10;
  return cardDef.skills.filter((s) => s.unlockLevel <= level);
}

export function getStatus(unit: LaneUnit, type: ActiveStatusType): ActiveStatus | undefined {
  return unit.activeStatuses.find((s) => s.type === type);
}

export function hasStatus(unit: LaneUnit, type: ActiveStatusType): boolean {
  return unit.activeStatuses.some((s) => s.type === type);
}

export function addOrRefreshStatus(
  unit: LaneUnit,
  incoming: ActiveStatus,
  mode: 'refresh_max' | 'stack_value' = 'refresh_max'
): void {
  const existing = unit.activeStatuses.find((s) => s.type === incoming.type);
  if (existing) {
    existing.duration = Math.max(existing.duration, incoming.duration);
    if (incoming.value !== undefined) {
      if (mode === 'stack_value') {
        existing.value = (existing.value ?? 0) + incoming.value;
      } else {
        existing.value = Math.max(existing.value ?? 0, incoming.value);
      }
    }
    return;
  }
  unit.activeStatuses.push({ ...incoming });
}

export function removeStatuses(
  unit: LaneUnit,
  priorityTypes: readonly ActiveStatusType[],
  maxCount = 1
): ActiveStatusType[] {
  const removed: ActiveStatusType[] = [];
  for (const statusType of priorityTypes) {
    if (removed.length >= maxCount) break;
    const idx = unit.activeStatuses.findIndex((s) => s.type === statusType);
    if (idx !== -1) {
      unit.activeStatuses.splice(idx, 1);
      removed.push(statusType);
    }
  }
  return removed;
}

export function applyHeroMana(
  hero: { currentMana: number },
  delta: number
): number {
  const before = hero.currentMana;
  hero.currentMana = Math.max(0, Math.min(100, hero.currentMana + delta));
  return hero.currentMana - before;
}

/**
 * Applies direct damage to a Hero and grants +1 Mana per 2% Max Hero HP lost.
 */
export function applyHeroDamageWithMana(
  hero: { currentHp: number; maxHp: number; currentMana: number },
  damage: number
): number {
  const sanitized = Math.max(0, Math.round(damage));
  const actualDamage = Math.min(hero.currentHp, sanitized);
  hero.currentHp = Math.max(0, hero.currentHp - actualDamage);
  if (actualDamage > 0 && hero.maxHp > 0) {
    const manaGain = Math.floor((actualDamage * 50) / hero.maxHp);
    if (manaGain > 0) {
      applyHeroMana(hero, manaGain);
    }
  }
  return actualDamage;
}

/**
 * Applies a protective Barrier. Blocked entirely while unit is afflicted with MAKUTU_SEAL.
 */
export function applyBarrier(
  unit: LaneUnit,
  amount: number,
  options: { stack?: boolean; cap?: number } = {}
): number {
  if (amount <= 0 || hasStatus(unit, 'MAKUTU_SEAL')) {
    return 0;
  }
  const existing = getStatus(unit, 'BARRIER');
  const currentVal = existing?.value ?? 0;
  let nextVal = options.stack ? currentVal + amount : Math.max(currentVal, amount);
  if (options.cap !== undefined) {
    nextVal = Math.min(nextVal, Math.max(currentVal, options.cap));
  }
  const gained = Math.max(0, nextVal - currentVal);
  if (gained > 0 || !existing) {
    if (existing) {
      existing.value = nextVal;
      existing.duration = Math.max(existing.duration, 99);
    } else if (nextVal > 0) {
      unit.activeStatuses.push({ type: 'BARRIER', duration: 99, value: nextVal });
    }
  }
  return gained;
}

export interface HealResult {
  healed: number;
  excess: number;
  barrierGained: number;
}

function hasOverhealCanopyInRange(
  state: MatchState,
  side: Side,
  laneIndex: number,
  catalog: CardCatalog
): boolean {
  const indices = [laneIndex - 1, laneIndex, laneIndex + 1];
  for (const idx of indices) {
    if (idx < 0 || idx >= state.lanes.length) continue;
    const neighbor = getLaneUnit(state, side, idx);
    if (!neighbor) continue;
    const def = getCardDefinition(neighbor.cardId, catalog);
    const hasSkill = getActiveSkills(neighbor, def).some((s) => s.id === 'overheal_canopy');
    if (!hasSkill) continue;
    // Conditional Whakapapa Conduit: non-primary Tāne hybrids (e.g., Te Pouākai) only activate
    // Overheal Canopy once Tāne-mahuta Whakapapa (2+ primary Tāne allies) is established.
    if (
      def.traits[0] !== 'TANE_MAHUTA' &&
      !isSecondaryTraitActive(state, side, neighbor, 'TANE_MAHUTA', catalog)
    ) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * Heals a unit and converts excess healing into a Barrier if Overheal Canopy
 * (100% conversion) or talent_overheal_barrier_01 (25% conversion) is active.
 * Both heal and barrier are blocked by MAKUTU_SEAL.
 */
export function applyHealWithOverheal(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unit: LaneUnit,
  amount: number,
  catalog: CardCatalog
): HealResult {
  if (amount <= 0 || unit.currentHp <= 0 || hasStatus(unit, 'MAKUTU_SEAL')) {
    return { healed: 0, excess: 0, barrierGained: 0 };
  }
  const sanitized = Math.round(amount);
  const missing = Math.max(0, unit.maxHp - unit.currentHp);
  const healed = Math.min(sanitized, missing);
  const excess = Math.max(0, sanitized - healed);
  unit.currentHp += healed;

  let barrierGained = 0;
  if (excess > 0) {
    const heroDef = getHeroDefinition(getHeroState(state, side).definitionId, catalog);
    const hasCanopy = hasOverhealCanopyInRange(state, side, laneIndex, catalog);
    const hasHeroTalent = heroDef.talents.includes('talent_overheal_barrier_01');
    if (hasCanopy || hasHeroTalent) {
      const convertRatio = hasCanopy ? 1.0 : 0.25;
      const converted = Math.round(excess * convertRatio);
      const cap = Math.round(unit.maxHp * OVERHEAL_CAP_RATIO);
      if (converted > 0) {
        barrierGained = applyBarrier(unit, converted, { stack: true, cap });
      }
    }
  }

  return { healed, excess, barrierGained };
}

export function getStoneskinValue(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let total = 0;
  for (const skill of getActiveSkills(unit, def)) {
    if (
      skill.trigger === 'PASSIVE' &&
      skill.effectType === 'STONESKIN' &&
      !skill.id.startsWith('moana_shield')
    ) {
      total += skill.value;
    }
  }
  return total;
}

/**
 * Returns the lowest active single-hit physical damage cap (Moana Shield: 400 - 25 * rank),
 * checking both native/inherited `moana_shield_*` passives and temporary `tempMoanaShieldCap`.
 */
export function getMoanaShieldCap(unit: LaneUnit, catalog: CardCatalog): number | undefined {
  const def = getCardDefinition(unit.cardId, catalog);
  let bestCap: number | undefined;
  for (const skill of getActiveSkills(unit, def)) {
    if (
      skill.trigger === 'PASSIVE' &&
      skill.effectType === 'STONESKIN' &&
      skill.id.startsWith('moana_shield')
    ) {
      const rank = skill.rank ?? 1;
      const cap = Math.max(50, 400 - 25 * rank);
      bestCap = bestCap === undefined ? cap : Math.min(bestCap, cap);
    }
  }
  if (unit.tempMoanaShieldCap && unit.tempMoanaShieldCap.duration > 0) {
    bestCap =
      bestCap === undefined
        ? unit.tempMoanaShieldCap.cap
        : Math.min(bestCap, unit.tempMoanaShieldCap.cap);
  }
  return bestCap;
}

export interface DamageResult {
  hpDamage: number;
  barrierAbsorbed: number;
  totalEffectiveDamage: number;
  postReductionDamage: number;
}

export function applyDamageToUnit(
  unit: LaneUnit,
  rawDamage: number,
  options: {
    isPhysical: boolean;
    bypassBarrier: boolean;
    stoneskinValue?: number;
    moanaShieldCap?: number;
    ignoreReductionRatio?: number;
  }
): DamageResult {
  const ignoreRatio = Math.max(0, Math.min(1, options.ignoreReductionRatio ?? 0));
  let damage = Math.max(0, Math.round(rawDamage));
  if (options.isPhysical && options.stoneskinValue && options.stoneskinValue > 0) {
    const effectiveStoneskin = Math.round(options.stoneskinValue * (1 - ignoreRatio));
    damage = Math.max(0, damage - effectiveStoneskin);
  }
  if (options.isPhysical && options.moanaShieldCap !== undefined) {
    const effectiveCap = Math.round(options.moanaShieldCap * (1 + ignoreRatio));
    damage = Math.min(damage, effectiveCap);
  }

  const postReductionDamage = damage;
  let barrierAbsorbed = 0;
  if (!options.bypassBarrier && damage > 0) {
    const barrierIdx = unit.activeStatuses.findIndex((s) => s.type === 'BARRIER');
    if (barrierIdx !== -1) {
      const barrier = unit.activeStatuses[barrierIdx];
      const barrierVal = barrier.value ?? 0;
      barrierAbsorbed = Math.min(barrierVal, damage);
      damage -= barrierAbsorbed;
      const remaining = barrierVal - barrierAbsorbed;
      if (remaining <= 0) {
        unit.activeStatuses.splice(barrierIdx, 1);
      } else {
        barrier.value = remaining;
      }
    }
  }

  const hpDamage = Math.min(unit.currentHp, damage);
  unit.currentHp = Math.max(0, unit.currentHp - hpDamage);

  return {
    hpDamage,
    barrierAbsorbed,
    totalEffectiveDamage: hpDamage + barrierAbsorbed,
    postReductionDamage,
  };
}

/**
 * Reconciles passive auras:
 * - Patupaiarehe Aura: +value ATK & Max HP to adjacent TANE_MAHUTA allies.
 * - Toroa Aura (`toroa_aura_*`): +value ATK & Max HP to adjacent TANGAROA allies.
 * - Tā Moko Empowerment (`ta_moko_empowerment`): +160 ATK & +200 Max HP to ALL living friendly
 *   units whose `mokoTier !== 'NONE'`.
 * Respects MAKUTU_SEAL (blocks positive buffs) and prevents double-stacking or leaks.
 */
export function reconcilePassiveAuras(state: MatchState, catalog: CardCatalog): void {
  const sides: Side[] = ['PLAYER', 'ENEMY'];
  const laneCount = state.lanes.length;
  for (const side of sides) {
    const expectedAtk = new Array<number>(laneCount).fill(0);
    const expectedHp = new Array<number>(laneCount).fill(0);

    for (let laneIdx = 0; laneIdx < laneCount; laneIdx++) {
      const source = getLaneUnit(state, side, laneIdx);
      if (!source || source.currentHp <= 0) continue;
      const sourceDef = getCardDefinition(source.cardId, catalog);
      const activeSkills = getActiveSkills(source, sourceDef);

      // 1. Adjacency faction auras (Patupaiarehe -> TANE_MAHUTA; Toroa -> TANGAROA)
      const adjAuraSkills = activeSkills.filter(
        (s) => s.trigger === 'PASSIVE' && s.effectType === 'BUFF' && s.target === 'ADJACENT_ALLIES'
      );
      for (const skill of adjAuraSkills) {
        const reqFaction: AtuaFaction = skill.id.startsWith('toroa_aura')
          ? 'TANGAROA'
          : PATUPAIAREHE_TRAIT;
        for (const targetIdx of [laneIdx - 1, laneIdx + 1]) {
          if (targetIdx < 0 || targetIdx >= laneCount) continue;
          const target = getLaneUnit(state, side, targetIdx);
          if (!target || target.currentHp <= 0) continue;
          if (hasStatus(target, 'MAKUTU_SEAL')) continue;
          if (!getUnitActiveTraits(state, side, target, catalog).includes(reqFaction)) continue;
          expectedAtk[targetIdx] += skill.value;
          expectedHp[targetIdx] += skill.value;
        }
      }

      // 2. Mataora's Tā Moko Empowerment (team-wide passive for mokoTier !== 'NONE')
      const mokoSkill = activeSkills.find((s) => s.id === 'ta_moko_empowerment');
      if (mokoSkill) {
        const atkBonus = mokoSkill.value || 160;
        const hpBonus = 200;
        for (let targetIdx = 0; targetIdx < laneCount; targetIdx++) {
          const target = getLaneUnit(state, side, targetIdx);
          if (!target || target.currentHp <= 0) continue;
          if (hasStatus(target, 'MAKUTU_SEAL')) continue;
          const tDef = getCardDefinition(target.cardId, catalog);
          if (tDef.mokoTier === 'NONE') continue;
          expectedAtk[targetIdx] += atkBonus;
          expectedHp[targetIdx] += hpBonus;
        }
      }
    }

    for (let laneIdx = 0; laneIdx < laneCount; laneIdx++) {
      const unit = getLaneUnit(state, side, laneIdx);
      if (!unit) continue;
      const prevAtk = unit.auraAtkBonus ?? 0;
      const prevHp = unit.auraHpBonus ?? 0;
      const deltaAtk = expectedAtk[laneIdx] - prevAtk;
      const deltaHp = expectedHp[laneIdx] - prevHp;

      if (deltaAtk !== 0) {
        unit.currentAtk = Math.max(0, unit.currentAtk + deltaAtk);
        unit.auraAtkBonus = expectedAtk[laneIdx];
      }
      if (deltaHp !== 0) {
        unit.maxHp = Math.max(1, unit.maxHp + deltaHp);
        if (deltaHp > 0) {
          unit.currentHp = Math.min(unit.maxHp, unit.currentHp + deltaHp);
        } else {
          unit.currentHp = Math.min(unit.maxHp, Math.max(1, unit.currentHp));
        }
        unit.auraHpBonus = expectedHp[laneIdx];
      }
    }
  }
}

export function isWhiroTerrainThreat(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unitFaction: AtuaFaction
): boolean {
  if (unitFaction === 'WHIRO') return false;
  const ownTerrain = getLaneTerrain(state, side, laneIndex);
  const oppTerrain = getLaneTerrain(state, getOppositeSide(side), laneIndex);
  return ownTerrain === 'WHIRO' || (ownTerrain === 'NEUTRAL' && oppTerrain === 'WHIRO');
}

/**
 * Counts living units on `side` whose PRIMARY trait (`traits[0]`) matches `faction`.
 * Used by the Conditional Whakapapa Conduit to prevent self-activating secondary traits.
 */
export function countPrimaryFactionUnits(
  state: MatchState,
  side: Side,
  faction: AtuaFaction,
  catalog: CardCatalog
): number {
  let count = 0;
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (!unit || unit.currentHp <= 0) continue;
    const def = getCardDefinition(unit.cardId, catalog);
    if (def.traits[0] === faction) {
      count += 1;
    }
  }
  return count;
}

/**
 * Conditional Whakapapa Conduit:
 * A unit's primary trait (`traits[0]`) is always active.
 * Secondary traits (e.g., `TANE_MAHUTA` on 2-Trait 5-Star `tawhiri_te_pouakai`) stay dormant
 * until at least 2 primary units of that secondary Atua are active on the same side.
 */
export function isSecondaryTraitActive(
  state: MatchState,
  side: Side,
  unit: LaneUnit,
  trait: AtuaFaction,
  catalog: CardCatalog
): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  if (!def.traits.includes(trait)) return false;
  if (def.traits[0] === trait) return true;
  return countPrimaryFactionUnits(state, side, trait, catalog) >= 2;
}

const DETERMINISTIC_ATUA_ORDER: readonly AtuaFaction[] = [
  'TANE_MAHUTA',
  'TANGAROA',
  'TAWHIRIMATEA',
  'TUMATAUENGA',
  'WHIRO',
];

/**
 * Resolves a side's dominant Atua Whakapapa faction based on living units' primary traits
 * (excluding any 5-trait Tipua wildcard unit so Māui reads the rest of the board cleanly).
 * Breaks ties in favor of the active Hero's faction, then deterministic Atua order.
 */
export function resolveDominantWhakapapaFaction(
  state: MatchState,
  side: Side,
  catalog: CardCatalog,
  excludeInstanceId?: string
): AtuaFaction {
  const counts: Record<AtuaFaction, number> = {
    TANE_MAHUTA: 0,
    TANGAROA: 0,
    TAWHIRIMATEA: 0,
    TUMATAUENGA: 0,
    WHIRO: 0,
  };
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (!unit || unit.currentHp <= 0) continue;
    if (excludeInstanceId && unit.instanceId === excludeInstanceId) continue;
    const def = getCardDefinition(unit.cardId, catalog);
    if (def.traits.length >= 5) continue;
    counts[def.traits[0]] += 1;
  }

  const heroFaction = getHeroDefinition(getHeroState(state, side).definitionId, catalog).faction;
  let bestFaction: AtuaFaction = heroFaction;
  let bestCount = counts[heroFaction];
  for (const fac of DETERMINISTIC_ATUA_ORDER) {
    if (counts[fac] > bestCount) {
      bestCount = counts[fac];
      bestFaction = fac;
    }
  }
  return bestFaction;
}

export function getUnitActiveTraits(
  state: MatchState,
  side: Side,
  unit: LaneUnit,
  catalog: CardCatalog
): AtuaFaction[] {
  const def = getCardDefinition(unit.cardId, catalog);
  if (def.traits.length >= 5) {
    return [unit.activeTipuaForm ?? resolveDominantWhakapapaFaction(state, side, catalog, unit.instanceId)];
  }
  const active: AtuaFaction[] = [def.traits[0]];
  if (def.traits.length === 2) {
    const sec = def.traits[1];
    if (isSecondaryTraitActive(state, side, unit, sec, catalog)) {
      active.push(sec);
    }
    return active;
  }
  // For 3–4 trait Legends, activate up to the top 2 board-supported secondary traits
  const supported = def.traits
    .slice(1)
    .map((sec) => ({ trait: sec, count: countPrimaryFactionUnits(state, side, sec, catalog) }))
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || DETERMINISTIC_ATUA_ORDER.indexOf(a.trait) - DETERMINISTIC_ATUA_ORDER.indexOf(b.trait));
  for (let i = 0; i < Math.min(2, supported.length); i++) {
    active.push(supported[i].trait);
  }
  return active;
}

export function countFriendlyFactionUnits(
  state: MatchState,
  side: Side,
  faction: AtuaFaction,
  catalog: CardCatalog
): number {
  let count = 0;
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (!unit || unit.currentHp <= 0) continue;
    if (getUnitActiveTraits(state, side, unit, catalog).includes(faction)) {
      count += 1;
    }
  }
  return count;
}

export function findLowestHpRatioAlly(
  state: MatchState,
  side: Side
): { laneIndex: number; unit: LaneUnit } | null {
  let best: { laneIndex: number; unit: LaneUnit; ratio: number } | null = null;
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (!unit || unit.currentHp <= 0) continue;
    const ratio = unit.currentHp / unit.maxHp;
    if (!best || ratio < best.ratio) {
      best = { laneIndex: i, unit, ratio };
    }
  }
  return best ? { laneIndex: best.laneIndex, unit: best.unit } : null;
}

export function findLowestHpEnemy(
  state: MatchState,
  side: Side
): { laneIndex: number; unit: LaneUnit } | null {
  const opp = getOppositeSide(side);
  let best: { laneIndex: number; unit: LaneUnit } | null = null;
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, opp, i);
    if (!unit || unit.currentHp <= 0) continue;
    if (!best || unit.currentHp < best.unit.currentHp) {
      best = { laneIndex: i, unit };
    }
  }
  return best;
}

function cloneLaneUnit(unit: LaneUnit | null): LaneUnit | null {
  if (!unit) return null;
  return {
    ...unit,
    activeStatuses: unit.activeStatuses.map((s) => ({ ...s })),
    tempAtkBuffs: unit.tempAtkBuffs ? unit.tempAtkBuffs.map((b) => ({ ...b })) : undefined,
    tempDodgeBuffs: unit.tempDodgeBuffs ? unit.tempDodgeBuffs.map((b) => ({ ...b })) : undefined,
    tempMoanaShieldCap: unit.tempMoanaShieldCap ? { ...unit.tempMoanaShieldCap } : undefined,
  };
}

export function cloneMatchState(state: MatchState): MatchState {
  return {
    ...state,
    actionLog: state.actionLog ? state.actionLog.map((e) => ({ ...e, payload: e.payload ? { ...e.payload } : undefined })) : [],
    eventLog: state.eventLog ? state.eventLog.slice() : [],
    sessionRecordDeltas: cloneSessionRecordDeltas(state.sessionRecordDeltas),
    careerKillBaseline: state.careerKillBaseline ? { ...state.careerKillBaseline } : undefined,
    maramatakaState: state.maramatakaState ? { ...state.maramatakaState } : undefined,
    tidalCycleUsedIds: state.tidalCycleUsedIds ? state.tidalCycleUsedIds.slice() : undefined,
    playerHero: { ...state.playerHero },
    enemyHero: { ...state.enemyHero },
    lanes: state.lanes.map((lane) => ({
      laneIndex: lane.laneIndex,
      playerSide: cloneLaneUnit(lane.playerSide),
      enemySide: cloneLaneUnit(lane.enemySide),
      playerTerrain: lane.playerTerrain,
      enemyTerrain: lane.enemyTerrain,
      playerLaneStatuses: lane.playerLaneStatuses.map((s) => ({ ...s })),
      enemyLaneStatuses: lane.enemyLaneStatuses.map((s) => ({ ...s })),
    })),
    playerDeck: state.playerDeck.slice(),
    enemyDeck: state.enemyDeck.slice(),
    playerHand: state.playerHand.map((h) => ({ ...h })),
    enemyHand: state.enemyHand.map((h) => ({ ...h })),
    playerGraveyard: state.playerGraveyard.slice(),
    enemyGraveyard: state.enemyGraveyard.slice(),
    playerExiled: state.playerExiled.slice(),
    enemyExiled: state.enemyExiled.slice(),
    rahuiState: state.rahuiState ? { ...state.rahuiState } : undefined,
    armedTohu: state.armedTohu ? { ...state.armedTohu } : undefined,
  };
}

/**
 * Returns the opposing unit's instanceId if an active 5-Star PASSIVE GRAVEYARD_SEAL
 * aura is currently locking `side`'s Graveyard, or 'timed_graveyard_seal' if sealed by turns.
 */
export function getGraveyardSealSourceId(
  state: MatchState,
  side: Side,
  catalog: CardCatalog
): string | null {
  const oppSide = getOppositeSide(side);
  for (let i = 0; i < state.lanes.length; i++) {
    const oppUnit = getLaneUnit(state, oppSide, i);
    if (!oppUnit || oppUnit.currentHp <= 0) continue;
    const def = getCardDefinition(oppUnit.cardId, catalog);
    const hasPassiveSeal = getActiveSkills(oppUnit, def).some(
      (s) => s.trigger === 'PASSIVE' && s.effectType === 'GRAVEYARD_SEAL'
    );
    if (hasPassiveSeal) {
      return oppUnit.instanceId;
    }
  }
  const sealedTurns =
    side === 'PLAYER' ? state.playerGraveyardSealedTurns : state.enemyGraveyardSealedTurns;
  if (sealedTurns > 0) {
    return 'timed_graveyard_seal';
  }
  return null;
}

export function isGraveyardSealed(
  state: MatchState,
  side: Side,
  catalog: CardCatalog
): boolean {
  return getGraveyardSealSourceId(state, side, catalog) !== null;
}

export function unitHasDisposal(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.effectType === 'DISPOSAL');
}

export function getUnitDodgeChance(
  state: MatchState,
  side: Side,
  laneIndex: number,
  unit: LaneUnit,
  catalog: CardCatalog
): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let dodge = 0;
  for (const skill of getActiveSkills(unit, def)) {
    if (skill.trigger === 'PASSIVE' && skill.effectType === 'DODGE' && skill.id !== 'ikatere_tide_aura') {
      dodge += skill.value;
    }
  }
  const activeTraits = getUnitActiveTraits(state, side, unit, catalog);
  const isTangaroa = activeTraits.includes('TANGAROA');
  const onSurgingTide = getLaneTerrain(state, side, laneIndex) === 'TANGAROA';
  if (isTangaroa && onSurgingTide) {
    dodge += 10;
    // Ikatere Tide Aura grants bonus Dodge to all Tangaroa allies on Surging Tide
    for (let li = 0; li < state.lanes.length; li++) {
      const ally = getLaneUnit(state, side, li);
      if (!ally || ally.currentHp <= 0) continue;
      const allyDef = getCardDefinition(ally.cardId, catalog);
      const ikatere = getActiveSkills(ally, allyDef).find((s) => s.id === 'ikatere_tide_aura');
      if (ikatere) {
        dodge += ikatere.value;
        break;
      }
    }
  }
  dodge += getMaramatakaTangaroaDodgeBonus(state, isTangaroa);
  if (def.traits.length >= 5 && unit.activeTipuaForm === 'TANE_MAHUTA') {
    dodge += 20;
  }
  if (unit.tempDodgeBuffs) {
    for (const buff of unit.tempDodgeBuffs) {
      if (buff.duration > 0) dodge += buff.value;
    }
  }
  return Math.max(0, Math.min(70, dodge));
}

export function hasEternalAnchor(state: MatchState, side: Side, catalog: CardCatalog): boolean {
  for (let i = 0; i < state.lanes.length; i++) {
    const unit = getLaneUnit(state, side, i);
    if (!unit || unit.currentHp <= 0) continue;
    const def = getCardDefinition(unit.cardId, catalog);
    if (getActiveSkills(unit, def).some((s) => s.id === 'eternal_anchor')) {
      return true;
    }
  }
  return false;
}

export function unitHasSpellImmunity(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id === 'immunity_tapu');
}

export function getSweepRatio(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let bestRatio = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.trigger === 'PASSIVE' && s.effectType === 'SWEEP' && s.id.startsWith('sweep_')) {
      const ratio = s.value > 1 ? s.value / 100 : 0.25 + 0.05 * (s.rank ?? 1);
      bestRatio = Math.max(bestRatio, ratio);
    }
  }
  return bestRatio;
}

export function getAtuaBaneBonusMultiplier(
  attacker: LaneUnit,
  defenderDef: CardDefinition,
  catalog: CardCatalog
): number {
  const def = getCardDefinition(attacker.cardId, catalog);
  const baneSkill = getActiveSkills(attacker, def).find((s) => s.id === 'atua_bane_tangaroa');
  if (baneSkill && defenderDef.traits.includes('TANGAROA')) {
    return 1 + (baneSkill.value || 30) / 100;
  }
  return 1.0;
}

export function unitHasAnchor(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id.startsWith('anchor'));
}

export function unitHasUnyielding(unit: LaneUnit, catalog: CardCatalog): boolean {
  if (unit.tempUnyieldingDuration && unit.tempUnyieldingDuration > 0) return true;
  const def = getCardDefinition(unit.cardId, catalog);
  if (def.traits.length >= 5 && unit.activeTipuaForm === 'TUMATAUENGA') return true;
  return getActiveSkills(unit, def).some((s) => s.id === 'unyielding');
}

export function unitHasEyeOfTheStorm(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id === 'eye_of_the_storm');
}

export function unitHasRangatiraCommand(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id === 'rangatira_command');
}

export function unitHasTidalCycle(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id === 'tidal_cycle');
}

export function unitHasSoulReaper(unit: LaneUnit, catalog: CardCatalog): boolean {
  const def = getCardDefinition(unit.cardId, catalog);
  return getActiveSkills(unit, def).some((s) => s.id === 'soul_reaper');
}

export function getQuickDeployReduction(cardDef: CardDefinition, level = 10): number {
  let total = 0;
  for (const s of cardDef.skills) {
    if (s.unlockLevel <= level && s.id.startsWith('quick_deploy')) {
      total += s.value;
    }
  }
  return total;
}

export function getPierceRank(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let maxRank = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.effectType === 'PIERCE') {
      maxRank = Math.max(maxRank, s.rank ?? Math.max(1, Math.round(s.value / 15)));
    }
  }
  return maxRank;
}

export function getExecuteRank(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let maxRank = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('execute_')) maxRank = Math.max(maxRank, s.rank ?? 1);
  }
  return maxRank;
}

export function getShatterBarrierRank(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let maxRank = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('shatter_barrier_')) maxRank = Math.max(maxRank, s.rank ?? 1);
  }
  return maxRank;
}

export function getHeroSlayerRank(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let maxRank = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('hero_slayer_')) maxRank = Math.max(maxRank, s.rank ?? 1);
  }
  return maxRank;
}

export function getCleaveRank(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let maxRank = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('cleave_')) maxRank = Math.max(maxRank, s.rank ?? 1);
  }
  return maxRank;
}

export function getCounterValue(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let total = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.effectType === 'COUNTER') total += s.value;
  }
  return total;
}

export function getBattleRushBonus(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let total = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('battle_rush_')) total += s.value;
  }
  return total;
}

export function getBloodlustBonus(unit: LaneUnit, catalog: CardCatalog): number {
  const def = getCardDefinition(unit.cardId, catalog);
  let total = 0;
  for (const s of getActiveSkills(unit, def)) {
    if (s.id.startsWith('bloodlust_')) total += s.value;
  }
  return total;
}

/**
 * Strips up to `count` positive buffs/Barriers from `unit` (Gale Strip / Gale Sweep).
 * Returns human-readable names of stripped buffs.
 */
export function stripPositiveBuffs(unit: LaneUnit, count: number): string[] {
  const stripped: string[] = [];
  for (let i = 0; i < count; i++) {
    const barrierIdx = unit.activeStatuses.findIndex((s) => s.type === 'BARRIER');
    if (barrierIdx !== -1) {
      unit.activeStatuses.splice(barrierIdx, 1);
      stripped.push('BARRIER');
      continue;
    }
    if (unit.tempAtkBuffs && unit.tempAtkBuffs.length > 0) {
      const removed = unit.tempAtkBuffs.pop()!;
      unit.currentAtk = Math.max(0, unit.currentAtk - removed.value);
      stripped.push('ATK_BUFF');
      continue;
    }
    if (unit.tempDodgeBuffs && unit.tempDodgeBuffs.length > 0) {
      unit.tempDodgeBuffs.pop();
      stripped.push('DODGE_BUFF');
      continue;
    }
    if (unit.tempMoanaShieldCap) {
      unit.tempMoanaShieldCap = undefined;
      stripped.push('MOANA_SHIELD');
      continue;
    }
    break;
  }
  return stripped;
}

/**
 * Pure, viewport- and DOM-agnostic read-only framing metrics selector.
 * Drives aspect-aware 2.5D camera fitting, Whakapapa tier indicators, and deploy-zone visibility
 * without duplicating combat math in React or Three.js.
 */
export function getBoardFramingMetrics(
  state: MatchState,
  catalog: CardCatalog = DEFAULT_CATALOG
): BoardFramingMetrics {
  let playerUnitCount = 0;
  let enemyUnitCount = 0;
  for (const lane of state.lanes) {
    if (lane.playerSide && lane.playerSide.currentHp > 0) playerUnitCount += 1;
    if (lane.enemySide && lane.enemySide.currentHp > 0) enemyUnitCount += 1;
  }

  const playerHeroDef = getHeroDefinition(state.playerHero.definitionId, catalog);
  const enemyHeroDef = getHeroDefinition(state.enemyHero.definitionId, catalog);
  const playerWhakapapaCount = countFriendlyFactionUnits(state, 'PLAYER', playerHeroDef.faction, catalog);
  const enemyWhakapapaCount = countFriendlyFactionUnits(state, 'ENEMY', enemyHeroDef.faction, catalog);

  const activeUnitCount = state.activeSide === 'PLAYER' ? playerUnitCount : enemyUnitCount;
  const activeHand = state.activeSide === 'PLAYER' ? state.playerHand : state.enemyHand;
  const canDeployAnyCard =
    !state.winner &&
    state.activePhase === 'DEPLOY' &&
    activeUnitCount < MAX_LANES &&
    activeHand.some((h) => h.currentWait === 0);

  return {
    activeLaneCount: state.lanes.length,
    playerUnitCount,
    enemyUnitCount,
    playerWhakapapaCount,
    enemyWhakapapaCount,
    playerActiveWhakapapaTier: getActiveWhakapapaTier(
      playerWhakapapaCount,
      playerHeroDef.learnedWhakapapaTiers
    ),
    enemyActiveWhakapapaTier: getActiveWhakapapaTier(
      enemyWhakapapaCount,
      enemyHeroDef.learnedWhakapapaTiers
    ),
    canDeployAnyCard,
  };
}
