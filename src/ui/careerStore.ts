import {
  DEFAULT_CATALOG,
  RECENT_HISTORY_CAP,
  createEmptyCombatRecord,
  getUnlockedKillBorders,
  resolveValidHeroId,
  type CombatRecord,
  type KillBorderTier,
  type MatchState,
  type MokoHistoryEntry,
  type MokoTier,
  type OwnedHeroInstance,
} from '../engine';

const STORAGE_KEY = 'te_ao_maori_career_v1';

export interface EntityCareerEntry {
  level: number;
  maxLevel: number;
  shardsOwned: number;
  mokoTier: MokoTier;
  mokoHistory: MokoHistoryEntry[];
  hasLv10Breakthrough: boolean;
  specialLearntAbility?: {
    skillId: string;
    name: string;
    description: string;
    isActive: boolean;
    origin?: string;
  };
  combatRecord: CombatRecord;
  unlockedKillBorders: KillBorderTier[];
  equippedKillBorder: KillBorderTier;
}

export interface CareerStoreState {
  cards: Record<string, EntityCareerEntry>;
  heroes: Record<string, OwnedHeroInstance>;
}

function makeDefaultHeroEntry(heroId: string): OwnedHeroInstance {
  const def = DEFAULT_CATALOG.heroes[heroId];
  return {
    instanceId: `hero_inst_${heroId}`,
    heroId,
    level: 1,
    maxLevel: 10,
    shardsOwned: 0,
    mokoTier: def?.mokoTier ?? 'NONE',
    mokoHistory: [
      {
        tier: def?.mokoTier ?? 'NONE',
        unlockedAt: 'Stage 1 Starter',
        inkSpent: 0,
        note: `Base ${def?.starLevel ?? 4}★ Hero unlocked (Lv 1 Shard Tier).`,
      },
    ],
    specialLearntAbility: {
      skillId: `${heroId}_learnt_slot`,
      name: 'Dormant Tā Moko Slot',
      description: 'Awakens when this Hero ascends to Level 10 and undergoes a Tā Moko engraving.',
      isActive: false,
    },
    combatRecord: createEmptyCombatRecord(),
    unlockedKillBorders: [],
    equippedKillBorder: 'NONE',
  };
}

function makeDefaultCardEntry(cardId: string): EntityCareerEntry {
  const def = DEFAULT_CATALOG.cards[cardId];
  const isLv10Starter = true;
  return {
    level: isLv10Starter ? 10 : 1,
    maxLevel: (def?.rarity ?? 1) >= 3 ? 15 : 10,
    shardsOwned: 0,
    mokoTier: def?.mokoTier ?? 'NONE',
    mokoHistory: [
      {
        tier: def?.mokoTier ?? 'NONE',
        unlockedAt: 'Stage 1 Sandbox',
        inkSpent: 0,
        note: 'Exhibition card instantiated at Lv 10 with native skills unlocked.',
      },
    ],
    hasLv10Breakthrough: false,
    specialLearntAbility:
      (def?.rarity ?? 1) >= 3
        ? {
            skillId: `${cardId}_4th_slot`,
            name: '4th Skill Slot (Tohunga Inheritance)',
            description: 'Complete Lv 10 Tā Moko Breakthrough and inherit an [Inheritable] skill (activates at Lv 15).',
            isActive: false,
            origin: 'Unbound',
          }
        : undefined,
    combatRecord: createEmptyCombatRecord(),
    unlockedKillBorders: [],
    equippedKillBorder: 'NONE',
  };
}

export function createDefaultCareerState(): CareerStoreState {
  const cards: Record<string, EntityCareerEntry> = {};
  for (const id of Object.keys(DEFAULT_CATALOG.cards)) {
    cards[id] = makeDefaultCardEntry(id);
  }
  const heroes: Record<string, OwnedHeroInstance> = {};
  for (const id of Object.keys(DEFAULT_CATALOG.heroes)) {
    heroes[id] = makeDefaultHeroEntry(id);
  }
  return { cards, heroes };
}

export function loadCareerState(): CareerStoreState {
  const fallback = createDefaultCareerState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CareerStoreState>;
    const mergedHeroes: Record<string, OwnedHeroInstance> = { ...fallback.heroes };
    if (parsed.heroes) {
      for (const [id, entry] of Object.entries(parsed.heroes)) {
        const mappedId = resolveValidHeroId(id);
        if (DEFAULT_CATALOG.heroes[mappedId]) {
          if (id !== mappedId && parsed.heroes[mappedId]) continue;
          mergedHeroes[mappedId] = { ...entry, heroId: mappedId };
        }
      }
    }
    return {
      cards: { ...fallback.cards, ...(parsed.cards ?? {}) },
      heroes: mergedHeroes,
    };
  } catch {
    return fallback;
  }
}

export function saveCareerState(state: CareerStoreState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getCardCareerEntry(career: CareerStoreState, cardId: string): EntityCareerEntry {
  return career.cards[cardId] ?? makeDefaultCardEntry(cardId);
}

export function getHeroCareerEntry(career: CareerStoreState, heroId: string): OwnedHeroInstance {
  return career.heroes[heroId] ?? makeDefaultHeroEntry(heroId);
}

export function buildCareerKillBaseline(career: CareerStoreState): Record<string, number> {
  const baseline: Record<string, number> = {};
  for (const [id, entry] of Object.entries(career.cards)) {
    baseline[id] = entry.combatRecord.kills;
  }
  for (const [id, entry] of Object.entries(career.heroes)) {
    baseline[id] = entry.combatRecord.kills;
  }
  return baseline;
}

export function setEquippedKillBorder(
  career: CareerStoreState,
  entityType: 'CARD' | 'HERO',
  id: string,
  border: KillBorderTier
): CareerStoreState {
  const next: CareerStoreState = {
    cards: { ...career.cards },
    heroes: { ...career.heroes },
  };
  if (entityType === 'CARD') {
    const existing = getCardCareerEntry(career, id);
    next.cards[id] = { ...existing, equippedKillBorder: border };
  } else {
    const existing = getHeroCareerEntry(career, id);
    next.heroes[id] = { ...existing, equippedKillBorder: border };
  }
  saveCareerState(next);
  return next;
}

/**
 * Merges a completed match's `sessionRecordDeltas` and win/loss counts into local career storage
 * (cleanly shaped to swap to Supabase upsert RPC later).
 */
export function commitMatchToCareer(career: CareerStoreState, matchState: MatchState): CareerStoreState {
  const next: CareerStoreState = {
    cards: { ...career.cards },
    heroes: { ...career.heroes },
  };

  const deltas = matchState.sessionRecordDeltas ?? {};
  const playerWon = matchState.winner === 'PLAYER';
  const enemyWon = matchState.winner === 'ENEMY';

  // Ensure both participating Heroes record battle participation + W/L
  const pHeroId = matchState.playerHero.definitionId;
  const eHeroId = matchState.enemyHero.definitionId;

  // Determine exact side card ownership for W/L attribution across all 5 Atua factions
  const playerCardIds = new Set<string>([
    ...matchState.playerDeck,
    ...matchState.playerHand.map((h) => h.cardId),
    ...matchState.playerGraveyard,
    ...matchState.playerExiled,
    ...matchState.lanes.map((l) => l.playerSide?.cardId).filter((v): v is string => Boolean(v)),
  ]);
  const enemyCardIds = new Set<string>([
    ...matchState.enemyDeck,
    ...matchState.enemyHand.map((h) => h.cardId),
    ...matchState.enemyGraveyard,
    ...matchState.enemyExiled,
    ...matchState.lanes.map((l) => l.enemySide?.cardId).filter((v): v is string => Boolean(v)),
  ]);

  for (const [id, delta] of Object.entries(deltas)) {
    if (DEFAULT_CATALOG.heroes[id]) {
      const existing = getHeroCareerEntry(next, id);
      const totalKills = existing.combatRecord.kills + delta.kills;
      const unlocked = getUnlockedKillBorders(totalKills);
      next.heroes[id] = {
        ...existing,
        combatRecord: {
          battlesPlayed: existing.combatRecord.battlesPlayed,
          wins: existing.combatRecord.wins,
          losses: existing.combatRecord.losses,
          kills: totalKills,
          deaths: existing.combatRecord.deaths + delta.deaths,
          totalDamageDealt: existing.combatRecord.totalDamageDealt + delta.damageDealt,
          totalHealingDone: existing.combatRecord.totalHealingDone + delta.healingDone,
          highestSingleHit: Math.max(existing.combatRecord.highestSingleHit, delta.highestHit),
          recentHistory: [...delta.recentHistory, ...existing.combatRecord.recentHistory].slice(
            0,
            RECENT_HISTORY_CAP
          ),
        },
        unlockedKillBorders: unlocked,
      };
    } else if (DEFAULT_CATALOG.cards[id]) {
      const existing = getCardCareerEntry(next, id);
      const totalKills = existing.combatRecord.kills + delta.kills;
      const unlocked = getUnlockedKillBorders(totalKills);
      const onPlayer = playerCardIds.has(id);
      const onEnemy = enemyCardIds.has(id);
      next.cards[id] = {
        ...existing,
        combatRecord: {
          battlesPlayed: existing.combatRecord.battlesPlayed + 1,
          wins: existing.combatRecord.wins + ((playerWon && onPlayer) || (enemyWon && onEnemy) ? 1 : 0),
          losses: existing.combatRecord.losses + ((enemyWon && onPlayer) || (playerWon && onEnemy) ? 1 : 0),
          kills: totalKills,
          deaths: existing.combatRecord.deaths + delta.deaths,
          totalDamageDealt: existing.combatRecord.totalDamageDealt + delta.damageDealt,
          totalHealingDone: existing.combatRecord.totalHealingDone + delta.healingDone,
          highestSingleHit: Math.max(existing.combatRecord.highestSingleHit, delta.highestHit),
          recentHistory: [...delta.recentHistory, ...existing.combatRecord.recentHistory].slice(
            0,
            RECENT_HISTORY_CAP
          ),
        },
        unlockedKillBorders: unlocked,
      };
    }
  }

  // Record battle / W-L on both Heroes
  const pHero = getHeroCareerEntry(next, pHeroId);
  next.heroes[pHeroId] = {
    ...pHero,
    combatRecord: {
      ...pHero.combatRecord,
      battlesPlayed: pHero.combatRecord.battlesPlayed + 1,
      wins: pHero.combatRecord.wins + (playerWon ? 1 : 0),
      losses: pHero.combatRecord.losses + (enemyWon ? 1 : 0),
    },
  };
  const eHero = getHeroCareerEntry(next, eHeroId);
  next.heroes[eHeroId] = {
    ...eHero,
    combatRecord: {
      ...eHero.combatRecord,
      battlesPlayed: eHero.combatRecord.battlesPlayed + 1,
      wins: eHero.combatRecord.wins + (enemyWon ? 1 : 0),
      losses: eHero.combatRecord.losses + (playerWon ? 1 : 0),
    },
  };

  saveCareerState(next);
  return next;
}
