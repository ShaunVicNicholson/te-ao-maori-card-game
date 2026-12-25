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
  heroId: string | null;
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
  let heroPower = 0;
  if (input.heroId) {
    const heroDef = getHeroDefinition(input.heroId, catalog);
    const heroStarLevel = input.heroStarLevel ?? heroDef.starLevel;
    const heroLevel = Math.max(1, Math.min(10, input.heroLevel ?? 1));
    const heroGearPower = input.heroGearPower ?? 0;

    // Cosmetic-safe guarantee: equippedKillBorder adds strictly 0
    heroPower = heroStarLevel * 200 + heroLevel * 120 + heroGearPower;
  }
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
