import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  getCardDefinition,
  getEffectiveCardCost,
  getMaxDeckCost,
  getUnlockedCardSlots,
  getUnlockedDeckTabs,
  validateDeck,
  type DeckCardEntry,
} from '../index';

describe('Account Level (Lv 1–100) Progression & Dynamic Card Deck Cost', () => {
  it('unlocks 2 creature slots at Lv 1 and +1 per level through Lv 9+ (capped at 10)', () => {
    expect(getUnlockedCardSlots(1)).toBe(2);
    expect(getUnlockedCardSlots(2)).toBe(3);
    expect(getUnlockedCardSlots(5)).toBe(6);
    expect(getUnlockedCardSlots(9)).toBe(10);
    expect(getUnlockedCardSlots(10)).toBe(10);
    expect(getUnlockedCardSlots(25)).toBe(10);
    expect(getUnlockedCardSlots(100)).toBe(10);
  });

  it('unlocks 5 custom deck tabs at [1, 10, 15, 20, 25] with Deck 1 unlocked immediately at Lv 1', () => {
    expect(getUnlockedDeckTabs(1)).toBe(1);
    expect(getUnlockedDeckTabs(5)).toBe(1);
    expect(getUnlockedDeckTabs(9)).toBe(1);
    expect(getUnlockedDeckTabs(10)).toBe(2);
    expect(getUnlockedDeckTabs(14)).toBe(2);
    expect(getUnlockedDeckTabs(15)).toBe(3);
    expect(getUnlockedDeckTabs(20)).toBe(4);
    expect(getUnlockedDeckTabs(25)).toBe(5);
    expect(getUnlockedDeckTabs(30)).toBe(5);
    expect(getUnlockedDeckTabs(100)).toBe(5);
  });

  it('computes dynamic max deck cost curve cleanly up to 180 cap at Lv 100', () => {
    expect(getMaxDeckCost(1)).toBe(10);
    expect(getMaxDeckCost(5)).toBe(42);
    expect(getMaxDeckCost(10)).toBe(82);
    expect(getMaxDeckCost(25)).toBe(104);
    expect(getMaxDeckCost(50)).toBe(142);
    expect(getMaxDeckCost(75)).toBe(161);
    expect(getMaxDeckCost(100)).toBe(180);
  });

  it('calculates effective card cost across base rarity, level, Lv 10 breakthrough, and active 4th skill', () => {
    const fiveStar = getCardDefinition('tane_forest_taniwha', DEFAULT_CATALOG);
    const pouakai = getCardDefinition('tawhiri_te_pouakai', DEFAULT_CATALOG);
    const fourStar = getCardDefinition('tane_totara_warden', DEFAULT_CATALOG);
    const threeStar = getCardDefinition('tane_tohunga_healer', DEFAULT_CATALOG);

    expect(getEffectiveCardCost(fiveStar, { level: 1 })).toBe(14);
    expect(getEffectiveCardCost(fiveStar, { level: 4 })).toBe(15);
    expect(getEffectiveCardCost(fiveStar, { level: 10 })).toBe(17);
    expect(
      getEffectiveCardCost(fiveStar, {
        level: 15,
        hasLv10Breakthrough: true,
        hasActive4thSkill: true,
      })
    ).toBe(22);

    expect(
      getEffectiveCardCost(pouakai, {
        level: 15,
        hasLv10Breakthrough: true,
        hasActive4thSkill: true,
      })
    ).toBe(23);

    expect(
      getEffectiveCardCost(fourStar, {
        level: 15,
        hasLv10Breakthrough: true,
        hasActive4thSkill: true,
      })
    ).toBe(18);

    expect(
      getEffectiveCardCost(threeStar, {
        level: 15,
        hasLv10Breakthrough: true,
        hasActive4thSkill: true,
      })
    ).toBe(15);
  });

  it('allows 0-card empty drafts while editing with isBattleReady: false', () => {
    const res = validateDeck('hero_tane_01', [], { accountLevel: 1 });
    expect(res.isValid).toBe(true);
    expect(res.isBattleReady).toBe(false);
    expect(res.cardCount).toBe(0);
    expect(res.unlockedCardSlots).toBe(2);
    expect(res.maxDeckCost).toBe(10);
    expect(res.perCardEffectiveCosts).toEqual([]);
    expect(res.errors).toEqual([]);
  });

  it('prevents ten maxed Lv 15 5★ cards at Lv 100 (180 cap) while allowing a balanced endgame deck', () => {
    const maxedFiveStars: DeckCardEntry[] = [
      'tane_forest_taniwha',
      'whiro_rarohenga_lord',
      'tangaroa_te_parata',
      'tawhiri_te_pouakai',
      'tu_rangatira_ariki',
      'tane_forest_taniwha',
      'whiro_rarohenga_lord',
      'tangaroa_te_parata',
      'tawhiri_te_pouakai',
      'tu_rangatira_ariki',
    ].map((cardId) => ({
      cardId,
      level: 15,
      hasLv10Breakthrough: true,
      hasActive4thSkill: true,
    }));

    const overpowered = validateDeck('hero_tane_01', maxedFiveStars, { accountLevel: 100 });
    expect(overpowered.isValid).toBe(false);
    expect(overpowered.isBattleReady).toBe(false);
    expect(overpowered.totalDeckCost).toBeGreaterThan(220);
    expect(overpowered.maxDeckCost).toBe(180);

    // Balanced Lv 100 endgame build: 2 maxed 5★ (45) + 3 maxed 4★ (54) + 5 maxed 3★ (75) = 174 <= 180
    const balancedEndgame: DeckCardEntry[] = [
      { cardId: 'tawhiri_te_pouakai', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_forest_taniwha', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_totara_warden', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_totara_warden', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_kereru_messenger', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_tohunga_healer', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_tohunga_healer', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_patupaiarehe_weaver', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tane_patupaiarehe_weaver', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
      { cardId: 'tawhiri_squall_weaver', level: 15, hasLv10Breakthrough: true, hasActive4thSkill: true },
    ];

    const ok = validateDeck('hero_tawhirimatea_01', balancedEndgame, { accountLevel: 100 });
    expect(ok.isValid, ok.errors.join('; ')).toBe(true);
    expect(ok.isBattleReady).toBe(true);
    expect(ok.totalDeckCost).toBeLessThanOrEqual(180);
    expect(ok.perCardEffectiveCosts).toHaveLength(10);
  });
});
