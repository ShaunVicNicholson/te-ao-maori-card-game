import cardsData from '../data/cards.json';
import type { CardCatalog, CardDefinition, HeroDefinition } from './types';

interface RawCardsJson {
  cards: CardDefinition[];
  heroes: HeroDefinition[];
}

function buildCatalog(raw: RawCardsJson): CardCatalog {
  const cards: Record<string, CardDefinition> = {};
  for (const card of raw.cards) {
    cards[card.id] = card;
  }
  const heroes: Record<string, HeroDefinition> = {};
  for (const hero of raw.heroes) {
    heroes[hero.id] = hero;
  }
  return { cards, heroes };
}

export const DEFAULT_CATALOG: CardCatalog = buildCatalog(cardsData as RawCardsJson);

export function getCardDefinition(
  cardId: string,
  catalog: CardCatalog = DEFAULT_CATALOG
): CardDefinition {
  const def = catalog.cards[cardId];
  if (!def) {
    throw new Error(`Unknown card definition id: "${cardId}"`);
  }
  return def;
}

export function getHeroDefinition(
  heroId: string,
  catalog: CardCatalog = DEFAULT_CATALOG
): HeroDefinition {
  const def = catalog.heroes[heroId];
  if (!def) {
    throw new Error(`Unknown hero definition id: "${heroId}"`);
  }
  return def;
}

/**
 * Maps removed/legacy Hero IDs (e.g. `hero_maui_01` after Māui converted to a 5-Trait Creature)
 * to a valid playable Hero ID so existing persisted `localStorage` decks never crash.
 */
export function resolveValidHeroId(
  heroId: string,
  catalog: CardCatalog = DEFAULT_CATALOG
): string {
  if (catalog.heroes[heroId]) return heroId;
  if (heroId === 'hero_maui_01' && catalog.heroes['hero_tumatauenga_02']) {
    return 'hero_tumatauenga_02';
  }
  return catalog.heroes['hero_tane_01'] ? 'hero_tane_01' : Object.keys(catalog.heroes)[0];
}

/**
 * Balanced Stage 1 10-card starter decks (respecting Section 6 copy limits:
 * max 2 copies of 2–4★ cards, max 1 copy of 5★ cards).
 */
export const STAGE1_TANE_DECK: readonly string[] = [
  'tane_kauri_scout',
  'tane_kauri_scout',
  'tane_ngahere_runner',
  'tane_ngahere_runner',
  'tane_tohunga_healer',
  'tane_tohunga_healer',
  'tane_patupaiarehe_weaver',
  'tane_totara_warden',
  'tane_totara_warden',
  'tane_forest_taniwha',
];

export const STAGE1_WHIRO_DECK: readonly string[] = [
  'whiro_shadow_imp',
  'whiro_shadow_imp',
  'whiro_fallen_toa',
  'whiro_fallen_toa',
  'whiro_curse_weaver',
  'whiro_curse_weaver',
  'whiro_hex_tohunga',
  'whiro_ngarara_stalker',
  'whiro_ngarara_stalker',
  'whiro_rarohenga_lord',
];
