import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from './catalog';
import { calculateActiveDeckMauriPower } from './deckValidator';
import {
  DECK_TAB_UNLOCK_LEVELS,
  MAX_ACCOUNT_LEVEL,
  type AtuaFaction,
  type CardCatalog,
  type CardDefinition,
  type DeckCardEntry,
  type DeckValidationResult,
  type OwnedCardInstance,
  type PlayerAccountProgression,
} from './types';

export interface ValidateDeckOptions {
  accountLevel?: number;
  maxDeckCost?: number;
  heroLevel?: number;
  heroStarLevel?: number;
  heroGearPower?: number;
  defaultCardLevel?: number;
  catalog?: CardCatalog;
}

export interface PresetDeckDefinition {
  id: string;
  name: string;
  reoName: string;
  heroId: string;
  cardIds: readonly string[];
  description: string;
}

export function clampAccountLevel(accountLevel: number): number {
  if (!Number.isFinite(accountLevel)) return 1;
  return Math.max(1, Math.min(MAX_ACCOUNT_LEVEL, Math.floor(accountLevel)));
}

/**
 * Unlocks 1 creature card slot per Account Level from Lv 1 (1 slot) through Lv 10+ (10 slots).
 */
export function getUnlockedCardSlots(accountLevel: number): number {
  return Math.min(10, clampAccountLevel(accountLevel));
}

/**
 * Unlocks 1 custom deck tab every 5 levels up to Lv 25:
 * Lv 1 -> 1, Lv 5 -> 2, Lv 10 -> 3, Lv 15 -> 4, Lv 20 -> 5, Lv 25+ -> 6.
 */
export function getUnlockedDeckTabs(accountLevel: number): number {
  const lv = clampAccountLevel(accountLevel);
  return DECK_TAB_UNLOCK_LEVELS.filter((req) => lv >= req).length;
}

/**
 * Dynamic Max Deck Cost Capacity curve (THE BRAIN Section 6):
 * - Lv 1–10:  10 + (level - 1) * 8          (10 -> 82)
 * - Lv 11–50: Math.floor(82 + (level - 10) * 1.5)   (82 -> 142)
 * - Lv 51–100: Math.min(180, Math.floor(142 + (level - 50) * 0.76)) (capped at 180)
 */
export function getMaxDeckCost(accountLevel: number): number {
  const lv = clampAccountLevel(accountLevel);
  if (lv <= 10) {
    return 10 + (lv - 1) * 8;
  }
  if (lv <= 50) {
    return Math.floor(82 + (lv - 10) * 1.5);
  }
  return Math.min(180, Math.floor(142 + (lv - 50) * 0.76));
}

export function getAccountProgression(
  accountLevel: number,
  accountXp = 0
): PlayerAccountProgression {
  const lv = clampAccountLevel(accountLevel);
  return {
    accountLevel: lv,
    accountXp: Math.max(0, Math.floor(accountXp)),
    unlockedCardSlots: getUnlockedCardSlots(lv),
    maxDeckCost: getMaxDeckCost(lv),
    unlockedDeckTabs: getUnlockedDeckTabs(lv),
  };
}

/**
 * Fair Dynamic Effective Card Cost (Anti-Power-Dump Guardrail):
 * baseRarityCost + Math.floor((level - 1) / 3) + (hasLv10Breakthrough ? 2 : 0) + (hasActive4thSkill ? 2 : 0)
 */
export function getEffectiveCardCost(
  cardDef: CardDefinition,
  meta?: {
    level?: number;
    hasLv10Breakthrough?: boolean;
    hasActive4thSkill?: boolean;
  }
): number {
  const rawLevel = meta?.level ?? 1;
  const lv = Math.max(1, Math.min(15, Number.isFinite(rawLevel) ? Math.floor(rawLevel) : 1));
  const levelBonus = Math.floor((lv - 1) / 3);
  const breakthroughBonus = meta?.hasLv10Breakthrough ? 2 : 0;
  const fourthSkillBonus = meta?.hasActive4thSkill ? 2 : 0;
  return cardDef.deckCost + levelBonus + breakthroughBonus + fourthSkillBonus;
}

function isOwnedCardInstance(
  entry: string | OwnedCardInstance | DeckCardEntry
): entry is OwnedCardInstance {
  return typeof entry !== 'string' && 'instanceId' in entry;
}

/**
 * Pure, deterministic Section 6 Deck Validator:
 * - Allows 0 cards while drafting/editing (`isValid: true`, `isBattleReady: false`).
 * - Enforces `1 <= cardCount <= unlockedCardSlots` to mark `isBattleReady: true`.
 * - Enforces dynamic `totalDeckCost <= maxDeckCost` using `getEffectiveCardCost()`.
 * - Enforces max 2 Mythic (5-Star), max 3 Epic (4-Star), max 1 Multi-Trait,
 *   max 2 copies of 1–4★, and max 1 copy of 5★ / Named Legends.
 */
export function validateDeck(
  heroId: string,
  cards: readonly (string | OwnedCardInstance | DeckCardEntry)[],
  options: ValidateDeckOptions = {}
): DeckValidationResult {
  const catalog = options.catalog ?? DEFAULT_CATALOG;
  const effectiveAccountLevel = clampAccountLevel(options.accountLevel ?? 25);
  const unlockedCardSlots = getUnlockedCardSlots(effectiveAccountLevel);
  const maxDeckCost =
    options.maxDeckCost !== undefined
      ? options.maxDeckCost
      : options.accountLevel !== undefined
      ? getMaxDeckCost(effectiveAccountLevel)
      : 120;

  const errors: string[] = [];
  let totalDeckCost = 0;
  let mythicCount = 0;
  let epicCount = 0;
  let multiTraitCount = 0;
  const copyCounts: Record<string, number> = {};
  const waitCurve = { wait2: 0, wait4: 0, wait6: 0 };
  const factionBreakdown: Partial<Record<AtuaFaction, number>> = {};
  const perCardEffectiveCosts: number[] = [];

  let heroExists = true;
  try {
    getHeroDefinition(heroId, catalog);
  } catch {
    heroExists = false;
    errors.push(`Unknown hero id: "${heroId}".`);
  }

  if (cards.length > unlockedCardSlots) {
    errors.push(
      `Deck contains ${cards.length} cards, exceeding ${unlockedCardSlots} unlocked slot${
        unlockedCardSlots === 1 ? '' : 's'
      } at Account Lv ${effectiveAccountLevel}.`
    );
  }

  const validCardIds: string[] = [];
  const syntheticInstances: OwnedCardInstance[] = [];
  let hasAnyObjectEntries = false;

  for (let idx = 0; idx < cards.length; idx += 1) {
    const entry = cards[idx];
    const cardId = typeof entry === 'string' ? entry : entry.cardId;
    let def: CardDefinition;
    try {
      def = getCardDefinition(cardId, catalog);
    } catch {
      errors.push(`Unknown card id: "${cardId}".`);
      perCardEffectiveCosts.push(0);
      continue;
    }

    const level =
      typeof entry === 'string' ? options.defaultCardLevel ?? 1 : entry.level;
    const hasLv10Breakthrough =
      typeof entry === 'string' ? false : Boolean(entry.hasLv10Breakthrough);
    const hasActive4thSkill = isOwnedCardInstance(entry)
      ? entry.inheritedSkill?.isActive === true && entry.level >= 15
      : typeof entry === 'string'
      ? false
      : Boolean(entry.hasActive4thSkill);

    const effCost = getEffectiveCardCost(def, {
      level,
      hasLv10Breakthrough,
      hasActive4thSkill,
    });
    perCardEffectiveCosts.push(effCost);
    totalDeckCost += effCost;
    validCardIds.push(cardId);

    if (typeof entry !== 'string') {
      hasAnyObjectEntries = true;
      if (isOwnedCardInstance(entry)) {
        syntheticInstances.push(entry);
      } else {
        syntheticInstances.push({
          instanceId: `draft_${idx}_${cardId}`,
          cardId,
          level: Math.max(1, Math.min(15, Math.floor(entry.level))),
          maxLevel: def.rarity >= 3 ? 15 : 10,
          xp: 0,
          isLocked: false,
          mokoTier: def.mokoTier,
          hasLv10Breakthrough,
          inheritedSkill: hasActive4thSkill
            ? { skillId: 'draft_4th', inheritanceProgress: 100, isActive: true }
            : undefined,
        });
      }
    }

    copyCounts[cardId] = (copyCounts[cardId] ?? 0) + 1;

    if (def.waitTime === 2) waitCurve.wait2 += 1;
    else if (def.waitTime === 4) waitCurve.wait4 += 1;
    else if (def.waitTime === 6) waitCurve.wait6 += 1;

    for (const trait of def.traits) {
      factionBreakdown[trait] = (factionBreakdown[trait] ?? 0) + 1;
    }

    if (def.rarity === 5) {
      mythicCount += 1;
      if (copyCounts[cardId] > 1) {
        errors.push(`Mythic (5-Star) card "${def.name}" exceeds max 1 copy limit.`);
      }
    } else if (copyCounts[cardId] > 2) {
      errors.push(`Card "${def.name}" exceeds max 2 copy limit.`);
    }

    if (def.rarity === 4) {
      epicCount += 1;
    }

    if (def.traits.length > 1) {
      multiTraitCount += 1;
    }
  }

  if (mythicCount > 2) {
    errors.push(`Deck contains ${mythicCount} Mythic (5-Star) cards (max 2).`);
  }
  if (epicCount > 3) {
    errors.push(`Deck contains ${epicCount} Epic (4-Star) cards (max 3).`);
  }
  if (multiTraitCount > 1) {
    errors.push(`Deck contains ${multiTraitCount} Multi-Trait cards (max 1).`);
  }
  if (totalDeckCost > maxDeckCost) {
    errors.push(`Deck cost ${totalDeckCost} exceeds limit of ${maxDeckCost}.`);
  }

  const mauriPowerRating = heroExists
    ? calculateActiveDeckMauriPower(
        {
          heroId,
          heroLevel: options.heroLevel,
          heroStarLevel: options.heroStarLevel,
          heroGearPower: options.heroGearPower,
          defaultCardLevel: options.defaultCardLevel ?? 10,
          ...(hasAnyObjectEntries
            ? { cardInstances: syntheticInstances }
            : { cardIds: validCardIds }),
        },
        catalog
      )
    : 0;

  const isValid = errors.length === 0;
  const cardCount = cards.length;
  const isBattleReady = isValid && cardCount >= 1 && validCardIds.length === cardCount;

  return {
    isValid,
    valid: isValid,
    isBattleReady,
    cardCount,
    unlockedCardSlots,
    errors,
    totalDeckCost,
    totalCost: totalDeckCost,
    maxDeckCost,
    perCardEffectiveCosts,
    mauriPowerRating,
    waitCurve,
    factionBreakdown,
  };
}

/**
 * 6 Validated Stage 2 Preset Decks (5 mono-faction starters + 1 Hybrid Te Pouākai).
 * Each respects Section 6 limits (10 cards, <=3 Epics, <=2 Mythics, <=1 Multi-Trait,
 * max 2 copies of 1–4★, max 1 copy of 5★) with balanced Wait 2/4/6 curves.
 */
export const STAGE2_PRESET_DECKS: readonly PresetDeckDefinition[] = [
  {
    id: 'preset_tane',
    name: 'Ngahere Sanctuary',
    reoName: 'Te Wao Nui',
    heroId: 'hero_tane_01',
    description: 'Mono Tāne-mahuta sustain, Root Barriers, Whakanoa cleansing, and Hero Blessing.',
    cardIds: [
      'tane_kauri_scout',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_kereru_messenger',
      'tane_tohunga_healer',
      'tane_tohunga_healer',
      'tane_patupaiarehe_weaver',
      'tane_totara_warden',
      'tane_totara_warden',
      'tane_forest_taniwha',
    ],
  },
  {
    id: 'preset_whiro',
    name: 'Rarohenga Shadows',
    reoName: 'Te Pōuri',
    heroId: 'hero_whiro_01',
    description: 'Mono Whiro attrition with Mākutu seals, Drain, Soul Reaper, and Graveyard control.',
    cardIds: [
      'whiro_shadow_imp',
      'whiro_shadow_imp',
      'whiro_fallen_toa',
      'whiro_fallen_toa',
      'whiro_curse_weaver',
      'whiro_hex_tohunga',
      'whiro_hex_tohunga',
      'whiro_ngarara_stalker',
      'whiro_rarohenga_reaper',
      'whiro_rarohenga_lord',
    ],
  },
  {
    id: 'preset_tangaroa',
    name: 'Moana Tide',
    reoName: 'Ngā Tai o Tangaroa',
    heroId: 'hero_tangaroa_01',
    description: 'Mono Tangaroa tempo control featuring Dodge, Tide Shift, Freeze, and Tidal Cycle.',
    cardIds: [
      'tangaroa_reef_runner',
      'tangaroa_reef_runner',
      'tangaroa_paua_diver',
      'tangaroa_paua_diver',
      'tangaroa_tide_caller',
      'tangaroa_tide_caller',
      'tangaroa_kaitiaki_wheke',
      'tangaroa_manaia_guardian',
      'tangaroa_coastal_taniwha',
      'tangaroa_te_parata',
    ],
  },
  {
    id: 'preset_tawhirimatea',
    name: 'Raging Squall',
    reoName: 'Te Āwhā o Tāwhirimātea',
    heroId: 'hero_tawhirimatea_01',
    description: 'Mono Tāwhirimātea AoE burst with Chain Lightning, Gale Strip, Paralysis, and Eye of the Storm.',
    cardIds: [
      'tawhiri_gale_scout',
      'tawhiri_gale_scout',
      'tawhiri_storm_kahu',
      'tawhiri_storm_kahu',
      'tawhiri_squall_weaver',
      'tawhiri_uira_striker',
      'tawhiri_uira_striker',
      'tawhiri_cloud_tohunga',
      'tawhiri_hokioi_herald',
      'tawhiri_te_pouakai',
    ],
  },
  {
    id: 'preset_tumatauenga',
    name: 'Kōkōwai Vanguard',
    reoName: 'Te Riri o Tū',
    heroId: 'hero_tumatauenga_01',
    description: 'Mono Tūmatauenga aggro rush with Pierce, Bloodlust, War Cry, Execute, and Cleave.',
    cardIds: [
      'tu_toa_vanguard',
      'tu_toa_vanguard',
      'tu_taiaha_skirmisher',
      'tu_taiaha_skirmisher',
      'tu_kokowai_berserker',
      'tu_haka_caller',
      'tu_haka_caller',
      'tu_patu_executioner',
      'tu_pouwhenua_champion',
      'tu_rangatira_ariki',
    ],
  },
  {
    id: 'preset_hybrid_pouakai',
    name: 'Te Pouākai Storm-Forest',
    reoName: 'Te Hononga — Te Pouākai',
    heroId: 'hero_tawhirimatea_01',
    description: 'Hybrid Tāwhirimātea / Tāne-mahuta deck built around the 2-Trait Conditional Conduit Te Pouākai.',
    cardIds: [
      'tawhiri_gale_scout',
      'tawhiri_storm_kahu',
      'tawhiri_uira_striker',
      'tawhiri_cloud_tohunga',
      'tawhiri_te_pouakai',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tane_patupaiarehe_weaver',
      'tane_totara_warden',
    ],
  },
] as const;
