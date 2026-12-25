import {
  KILL_BORDER_THRESHOLDS,
  type CombatHistoryEntry,
  type CombatRecord,
  type EngineEvent,
  type KillBorderTier,
  type MatchState,
  type SessionRecordDelta,
} from './types';

export const RECENT_HISTORY_CAP = 20;

export const KILL_BORDER_ORDER: readonly Exclude<KillBorderTier, 'NONE'>[] = [
  'KILLS_100',
  'KILLS_1000',
  'KILLS_10000',
  'KILLS_100000',
];

export interface KillBorderMeta {
  tier: Exclude<KillBorderTier, 'NONE'>;
  threshold: number;
  name: string;
  reoName: string;
  description: string;
}

export const KILL_BORDER_META: Record<Exclude<KillBorderTier, 'NONE'>, KillBorderMeta> = {
  KILLS_100: {
    tier: 'KILLS_100',
    threshold: 100,
    name: 'Kōkōwai Bronze',
    reoName: 'Toa Whai Mate',
    description: 'Carved Kōkōwai red ochre & ember bronze border (cosmetic only).',
  },
  KILLS_1000: {
    tier: 'KILLS_1000',
    threshold: 1000,
    name: 'Pounamu & Pāua',
    reoName: 'Pounamu Kaitiaki',
    description: 'Luminous Pounamu jade & iridescent Pāua shell border (cosmetic only).',
  },
  KILLS_10000: {
    tier: 'KILLS_10000',
    threshold: 10000,
    name: 'Obsidian & Molten Gold',
    reoName: 'Rangatira Ahi',
    description: 'Animated carved obsidian & molten gold kōwhaiwhai border (cosmetic only).',
  },
  KILLS_100000: {
    tier: 'KILLS_100000',
    threshold: 100000,
    name: 'Celestial Aurora',
    reoName: 'Atua Tā Moko',
    description: 'Ultra-prestige celestial aurora & neon-engraved Atua Tā Moko border (cosmetic only).',
  },
};

export function createEmptyCombatRecord(): CombatRecord {
  return {
    battlesPlayed: 0,
    wins: 0,
    losses: 0,
    kills: 0,
    deaths: 0,
    totalDamageDealt: 0,
    totalHealingDone: 0,
    highestSingleHit: 0,
    recentHistory: [],
  };
}

export function createEmptySessionDelta(): SessionRecordDelta {
  return {
    kills: 0,
    deaths: 0,
    damageDealt: 0,
    healingDone: 0,
    highestHit: 0,
    recentHistory: [],
  };
}

export function getUnlockedKillBorders(totalKills: number): KillBorderTier[] {
  const unlocked: KillBorderTier[] = [];
  for (const tier of KILL_BORDER_ORDER) {
    if (totalKills >= KILL_BORDER_THRESHOLDS[tier]) {
      unlocked.push(tier);
    }
  }
  return unlocked;
}

export function getHighestKillBorder(totalKills: number): KillBorderTier {
  let highest: KillBorderTier = 'NONE';
  for (const tier of KILL_BORDER_ORDER) {
    if (totalKills >= KILL_BORDER_THRESHOLDS[tier]) {
      highest = tier;
    }
  }
  return highest;
}

export function mergeCombatRecordWithDelta(
  base: CombatRecord,
  delta?: SessionRecordDelta
): CombatRecord {
  if (!delta) return base;
  return {
    battlesPlayed: base.battlesPlayed,
    wins: base.wins,
    losses: base.losses,
    kills: base.kills + delta.kills,
    deaths: base.deaths + delta.deaths,
    totalDamageDealt: base.totalDamageDealt + delta.damageDealt,
    totalHealingDone: base.totalHealingDone + delta.healingDone,
    highestSingleHit: Math.max(base.highestSingleHit, delta.highestHit),
    recentHistory: [...delta.recentHistory, ...base.recentHistory].slice(0, RECENT_HISTORY_CAP),
  };
}

export function getHeroStrikeHits(
  heroLevel: number,
  hitsByLevel: { lv1: number; lv5: number; lv10: number }
): number {
  if (heroLevel >= 10) return hitsByLevel.lv10;
  if (heroLevel >= 5) return hitsByLevel.lv5;
  return hitsByLevel.lv1;
}

export function getHeroStrikeDamage(
  heroLevel: number,
  baseDamage: number,
  damageByLevel?: { lv1: number; lv5: number; lv10: number }
): number {
  if (damageByLevel) {
    if (heroLevel >= 10) return damageByLevel.lv10;
    if (heroLevel >= 5) return damageByLevel.lv5;
    return damageByLevel.lv1;
  }
  if (heroLevel >= 10) return Math.round((baseDamage * 950) / 450);
  if (heroLevel >= 5) return Math.round((baseDamage * 650) / 450);
  return baseDamage;
}

function deterministicEntryTimestamp(state: MatchState): string {
  return `R${state.roundNumber}-T${state.turnNumber}`;
}

export function ensureSessionDelta(state: MatchState, entityId: string): SessionRecordDelta {
  if (!state.sessionRecordDeltas) {
    state.sessionRecordDeltas = {};
  }
  let entry = state.sessionRecordDeltas[entityId];
  if (!entry) {
    entry = createEmptySessionDelta();
    state.sessionRecordDeltas[entityId] = entry;
  }
  return entry;
}

export function recordDamageDelta(state: MatchState, entityId: string, damage: number): void {
  if (damage <= 0) return;
  const delta = ensureSessionDelta(state, entityId);
  delta.damageDealt += damage;
  if (damage > delta.highestHit) {
    delta.highestHit = damage;
  }
}

export function recordHealingDelta(state: MatchState, entityId: string, amount: number): void {
  if (amount <= 0) return;
  const delta = ensureSessionDelta(state, entityId);
  delta.healingDone += amount;
}

export function recordKillAndDeathDelta(
  state: MatchState,
  victim: { id: string; name: string },
  killer: { entityType: 'CARD' | 'HERO' | 'EFFECT'; id: string; name: string; causeLabel?: string } | undefined,
  damage: number,
  emitEvent?: (ev: EngineEvent) => void
): void {
  const timestamp = deterministicEntryTimestamp(state);
  const victimDelta = ensureSessionDelta(state, victim.id);
  victimDelta.deaths += 1;

  const deathEntry: CombatHistoryEntry = {
    type: 'DEATH',
    otherCardId: killer?.id ?? 'direct_combat',
    otherCardName: killer?.causeLabel ?? killer?.name ?? 'Direct Combat',
    damage,
    roundNumber: state.roundNumber,
    timestamp,
  };
  victimDelta.recentHistory.unshift(deathEntry);
  if (victimDelta.recentHistory.length > RECENT_HISTORY_CAP) {
    victimDelta.recentHistory.length = RECENT_HISTORY_CAP;
  }

  if (!killer || killer.entityType === 'EFFECT') return;

  const killerDelta = ensureSessionDelta(state, killer.id);
  const prevTotalKills = (state.careerKillBaseline?.[killer.id] ?? 0) + killerDelta.kills;
  killerDelta.kills += 1;
  const nextTotalKills = prevTotalKills + 1;

  const killEntry: CombatHistoryEntry = {
    type: 'KILL',
    otherCardId: victim.id,
    otherCardName: victim.name,
    damage,
    roundNumber: state.roundNumber,
    timestamp,
  };
  killerDelta.recentHistory.unshift(killEntry);
  if (killerDelta.recentHistory.length > RECENT_HISTORY_CAP) {
    killerDelta.recentHistory.length = RECENT_HISTORY_CAP;
  }

  if (emitEvent) {
    for (const tier of KILL_BORDER_ORDER) {
      const threshold = KILL_BORDER_THRESHOLDS[tier];
      if (prevTotalKills < threshold && nextTotalKills >= threshold) {
        emitEvent({
          type: 'KILL_MILESTONE_UNLOCKED',
          payload: {
            entityType: killer.entityType,
            instanceId: killer.id,
            borderTier: tier,
            totalKills: nextTotalKills,
          },
        });
      }
    }
  }
}

export function cloneSessionRecordDeltas(
  deltas?: Record<string, SessionRecordDelta>
): Record<string, SessionRecordDelta> | undefined {
  if (!deltas) return undefined;
  const copy: Record<string, SessionRecordDelta> = {};
  for (const [key, val] of Object.entries(deltas)) {
    copy[key] = {
      kills: val.kills,
      deaths: val.deaths,
      damageDealt: val.damageDealt,
      healingDone: val.healingDone,
      highestHit: val.highestHit,
      recentHistory: val.recentHistory.map((h) => ({ ...h })),
    };
  }
  return copy;
}
