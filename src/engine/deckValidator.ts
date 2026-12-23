import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from './catalog';
import type { CardCatalog, KillBorderTier, MokoTier, OwnedCardInstance } from './types';

export const MOKO_TIER_MAURI_BONUS: Record<MokoTier, number> = {
  NONE: 0,
  BASIC: 40,
  TOA: 90,
  RANGATIRA: 160,
  MYTHIC: 260,
};

export interface ActiveDeckMauriPowerInput {
  heroId: string;
  heroStarLevel?: number;
  heroLevel?: number; // 1..10 shard progression level (defaults to 1)
  heroGearPower?: number;
  equippedKillBorder?: KillBorderTier; // Always contributes 0 (cosmetic-safe)
  cardIds?: readonly string[];
  cardInstances?: readonly OwnedCardInstance[];
  defaultCardLevel?: number;
}

/**
 * Deterministic Mauri Power Rating (THE BRAIN Section 6):
 * HeroPower = (heroStarLevel * 200) + (heroLevel * 120) + heroGearPower
 * CardPower = (rarity * 100) + (level * 15) + mokoTierBonus + (hasActive4thSkill ? 120 : 0)
 * Visual-only Prestige cosmetics and Kill Milestone Borders ALWAYS contribute 0.
 */
export function calculateActiveDeckMauriPower(
  input: ActiveDeckMauriPowerInput,
  catalog: CardCatalog = DEFAULT_CATALOG
): number {
  const heroDef = getHeroDefinition(input.heroId, catalog);
  const heroStarLevel = input.heroStarLevel ?? heroDef.starLevel;
  const heroLevel = Math.max(1, Math.min(10, input.heroLevel ?? 1));
  const heroGearPower = input.heroGearPower ?? 0;

  // Cosmetic-safe guarantee: equippedKillBorder adds strictly 0
  const heroPower = heroStarLevel * 200 + heroLevel * 120 + heroGearPower;
  let cardsPower = 0;

  if (input.cardInstances && input.cardInstances.length > 0) {
    for (const inst of input.cardInstances) {
      const def = getCardDefinition(inst.cardId, catalog);
      const mokoBonus = MOKO_TIER_MAURI_BONUS[inst.mokoTier] ?? 0;
      const hasActive4thSkill = inst.inheritedSkill?.isActive === true && inst.level >= 15;
      cardsPower += def.rarity * 100 + inst.level * 15 + mokoBonus + (hasActive4thSkill ? 120 : 0);
    }
  } else if (input.cardIds) {
    const level = input.defaultCardLevel ?? 10;
    for (const cardId of input.cardIds) {
      const def = getCardDefinition(cardId, catalog);
      const mokoBonus = MOKO_TIER_MAURI_BONUS[def.mokoTier] ?? 0;
      cardsPower += def.rarity * 100 + level * 15 + mokoBonus;
    }
  }

  return heroPower + cardsPower;
}

export interface DeckValidationResult {
  valid: boolean;
  totalCost: number;
  errors: string[];
}

/**
 * Enforces Section 6 deck validation rules from THE BRAIN:
 * - 1 to 10 creature cards
 * - Max 2 Mythics (5★)
 * - Max 3 Epics (4★)
 * - Max 1 Multi-Trait card (traits.length > 1)
 * - Max 2 copies of identical 1–4★ cards; max 1 copy of identical 5★ cards
 * - Optional total deckCost <= maxDeckCost
 */
export function validateDeck(
  cardIds: readonly string[],
  catalog: CardCatalog = DEFAULT_CATALOG,
  maxDeckCost?: number
): DeckValidationResult {
  const errors: string[] = [];
  let totalCost = 0;
  let mythicCount = 0;
  let epicCount = 0;
  let multiTraitCount = 0;
  const copyCounts: Record<string, number> = {};

  if (cardIds.length < 1 || cardIds.length > 10) {
    errors.push(`Deck must contain between 1 and 10 cards (got ${cardIds.length}).`);
  }

  for (const cardId of cardIds) {
    let def;
    try {
      def = getCardDefinition(cardId, catalog);
    } catch {
      errors.push(`Unknown card id: "${cardId}".`);
      continue;
    }

    totalCost += def.deckCost;
    copyCounts[cardId] = (copyCounts[cardId] ?? 0) + 1;

    if (def.rarity === 5) {
      mythicCount += 1;
      if (copyCounts[cardId] > 1) {
        errors.push(`Mythic (5-Star) card "${cardId}" exceeds max 1 copy limit.`);
      }
    } else if (copyCounts[cardId] > 2) {
      errors.push(`Card "${cardId}" exceeds max 2 copy limit.`);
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
  if (maxDeckCost !== undefined && totalCost > maxDeckCost) {
    errors.push(`Deck cost ${totalCost} exceeds limit of ${maxDeckCost}.`);
  }

  return {
    valid: errors.length === 0,
    totalCost,
    errors,
  };
}
