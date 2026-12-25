import { describe, expect, it } from 'vitest';
import cardsJson from '../../data/cards.json';
import {
  DEFAULT_CATALOG,
  getBoardFramingMetrics,
  getCardDefinition,
  getHeroDefinition,
  getMaramatakaStateForRound,
  stepHeroPhase,
  validateDeck,
  type AtuaFaction,
  type LaneState,
  type LaneUnit,
  type MatchState,
} from '../index';

function makeUnit(cardId: string, instanceId: string, overrides: Partial<LaneUnit> = {}): LaneUnit {
  const def = getCardDefinition(cardId, DEFAULT_CATALOG);
  return {
    instanceId,
    cardId,
    currentAtk: def.baseAtk,
    currentHp: def.baseHp,
    maxHp: def.baseHp,
    activeStatuses: [],
    level: 10,
    auraAtkBonus: 0,
    auraHpBonus: 0,
    ...overrides,
  };
}

function makeLane(laneIndex: number): LaneState {
  return {
    laneIndex: laneIndex as LaneState['laneIndex'],
    playerSide: null,
    enemySide: null,
    playerTerrain: 'NEUTRAL',
    enemyTerrain: 'NEUTRAL',
    playerLaneStatuses: [],
    enemyLaneStatuses: [],
  };
}

function makeHeroMatch(heroId: string, heroLevel: number, overrides: Partial<MatchState> = {}): MatchState {
  const hDef = getHeroDefinition(heroId, DEFAULT_CATALOG);
  return {
    matchId: `h25-${heroId}-${heroLevel}`,
    turnNumber: 1,
    roundNumber: 1,
    activeSide: 'PLAYER',
    activePhase: 'HERO',
    terrainPersistence: 'persistent',
    rngSeed: 'hero25-seed',
    actionLog: [],
    eventLog: [],
    maramatakaState: getMaramatakaStateForRound(1),
    playerHero: { definitionId: heroId, currentHp: hDef.baseHp, maxHp: hDef.baseHp, currentMana: 100, level: heroLevel },
    enemyHero: { definitionId: 'hero_whiro_1star', currentHp: 1700, maxHp: 1700, currentMana: 0, level: 1 },
    lanes: [],
    playerDeck: [],
    enemyDeck: [],
    playerHand: [],
    enemyHand: [{ cardId: 'whiro_shadow_imp', currentWait: 2 }],
    enemyHandCount: 1,
    playerGraveyard: [],
    enemyGraveyard: [],
    playerExiled: [],
    enemyExiled: [],
    playerGraveyardSealedTurns: 0,
    enemyGraveyardSealedTurns: 0,
    rngCursor: 0,
    nextInstanceSeq: 1,
    defaultUnitLevel: 10,
    ...overrides,
  };
}

const STARTER_15_IDS = [
  'hero_tane_1star',
  'hero_tane_2star',
  'hero_tane_3star',
  'hero_whiro_1star',
  'hero_whiro_2star',
  'hero_whiro_3star',
  'hero_tangaroa_1star',
  'hero_tangaroa_2star',
  'hero_tangaroa_3star',
  'hero_tawhirimatea_1star',
  'hero_tawhirimatea_2star',
  'hero_tawhirimatea_3star',
  'hero_tumatauenga_1star',
  'hero_tumatauenga_2star',
  'hero_tumatauenga_3star',
] as const;

describe('25-Hero Starter Ladder (1★–5★ across all 5 Atua)', () => {
  it('contains all 25 unique Heroes (5 per Atua across 1★–5★) with valid bilingual metadata and assetIds', () => {
    expect(cardsJson.heroes).toHaveLength(25);
    const ids = new Set(cardsJson.heroes.map((h) => h.id));
    expect(ids.size).toBe(25);

    const factions: AtuaFaction[] = ['TANE_MAHUTA', 'WHIRO', 'TANGAROA', 'TAWHIRIMATEA', 'TUMATAUENGA'];
    for (const fac of factions) {
      const fHeroes = cardsJson.heroes.filter((h) => h.faction === fac);
      expect(fHeroes).toHaveLength(5);
      expect(fHeroes.map((h) => h.starLevel).sort()).toEqual([1, 2, 3, 4, 5]);
    }

    for (const id of STARTER_15_IDS) {
      const h = getHeroDefinition(id, DEFAULT_CATALOG);
      expect(h.bio.length).toBeGreaterThan(20);
      expect(h.reoBio.length).toBeGreaterThan(20);
      expect(h.startingMana).toBe(0);
      expect(h.talentDetails && h.talentDetails.length).toBeGreaterThanOrEqual(1);
      expect(h.assetIds?.portrait.endsWith('.webp')).toBe(true);
      expect(h.assetIds?.sfxTrigger.endsWith('.ogg')).toBe(true);
    }
  });

  it('strictly caps Whakapapa tiers by starLevel (1★:[2,4], 2★:[2,4,6], 3★:[2,4,6,8], 4★–5★:[2,4,6,8,10])', () => {
    const tenTaneLanes: LaneState[] = Array.from({ length: 10 }, (_, i) => ({
      ...makeLane(i),
      playerSide: makeUnit('tane_kauri_scout', `p_${i}`),
    }));

    const cases: Array<{ heroId: string; expectedCap: 4 | 6 | 8 | 10 }> = [
      { heroId: 'hero_tane_1star', expectedCap: 4 },
      { heroId: 'hero_tane_2star', expectedCap: 6 },
      { heroId: 'hero_tane_3star', expectedCap: 8 },
      { heroId: 'hero_tane_01', expectedCap: 10 },
      { heroId: 'hero_tane_02', expectedCap: 10 },
    ];

    for (const c of cases) {
      const state = makeHeroMatch(c.heroId, 1, {
        playerHero: {
          definitionId: c.heroId,
          currentHp: 1700,
          maxHp: 1700,
          currentMana: 0,
          level: 1,
        },
        lanes: tenTaneLanes,
      });
      const metrics = getBoardFramingMetrics(state, DEFAULT_CATALOG);
      expect(metrics.playerWhakapapaCount).toBe(10);
      expect(metrics.playerActiveWhakapapaTier).toBe(c.expectedCap);

      const after = stepHeroPhase(state, DEFAULT_CATALOG);
      const wpEv = after.eventLog?.find((e) => e.type === 'WHAKAPAPA_TRIGGERED');
      expect(wpEv?.type).toBe('WHAKAPAPA_TRIGGERED');
      if (wpEv?.type === 'WHAKAPAPA_TRIGGERED') {
        expect(wpEv.payload.tier).toBe(c.expectedCap);
      }
    }
  });

  it('executes all 15 new Starter Hero active skills cleanly at Lv 1, Lv 5, and Lv 10', () => {
    for (const id of STARTER_15_IDS) {
      const hDef = getHeroDefinition(id, DEFAULT_CATALOG);
      for (const lv of [1, 5, 10] as const) {
        const state = makeHeroMatch(id, lv, {
          playerGraveyard: ['tane_kauri_scout'],
          lanes: [
            {
              ...makeLane(0),
              playerSide: makeUnit('tane_kauri_scout', 'p0', { currentHp: 300, activeStatuses: [{ type: 'BLIGHT', duration: 2, value: 40 }] }),
              enemySide: makeUnit('tane_totara_warden', 'e0', { activeStatuses: [{ type: 'BARRIER', duration: 99, value: 200 }] }),
            },
            {
              ...makeLane(1),
              playerSide: makeUnit('tane_ngahere_runner', 'p1', { currentHp: 200 }),
              enemySide: makeUnit('whiro_fallen_toa', 'e1'),
            },
          ],
        });
        const after = stepHeroPhase(state, DEFAULT_CATALOG);
        // Active skill spent 100 Mana (subsequent Whakapapa tier may grant +12 faction trigger Mana)
        expect(after.playerHero.currentMana).toBeLessThanOrEqual(24);
        expect(
          after.eventLog?.some((e) => e.type === 'HERO_SKILL_FIRED' && e.payload.skillId === hDef.activeSkill.id),
          `Missing HERO_SKILL_FIRED for ${id} Lv ${lv}`
        ).toBe(true);
        expect(after.lanes[0].playerTerrain).toBe(hDef.faction);

        // Verify 3★ Strikers cap at 3 hits at Lv 10
        if (id === 'hero_tawhirimatea_3star' || id === 'hero_tumatauenga_3star') {
          const strikes = (after.eventLog ?? []).filter((e) => e.type === 'HERO_STRIKE_RESOLVED');
          expect(strikes.length).toBeGreaterThanOrEqual(1);
          const expectedMax = lv === 10 ? 3 : lv === 5 ? 2 : 1;
          expect(strikes.length).toBeLessThanOrEqual(expectedMax);
        }
      }
    }
  });

  it('computes strictly increasing mauriPowerRating from 1★ to 5★ (+200 per star) with identical decks', () => {
    const sampleDeck = ['tane_kauri_scout', 'tane_ngahere_runner', 'tane_tohunga_healer'];
    const ratings = [
      'hero_tane_1star',
      'hero_tane_2star',
      'hero_tane_3star',
      'hero_tane_01',
      'hero_tane_02',
    ].map((heroId) => validateDeck(heroId, sampleDeck, { accountLevel: 25, heroLevel: 1 }).mauriPowerRating);

    expect(ratings[1] - ratings[0]).toBe(200);
    expect(ratings[2] - ratings[1]).toBe(200);
    expect(ratings[3] - ratings[2]).toBe(200);
    expect(ratings[4] - ratings[3]).toBe(200);
  });

  it('handles null Hero Slot cleanly (hasHero: false, isBattleReady: false, HeroPower = 0) until 1 Hero + >=1 card are slotted', () => {
    const emptyAll = validateDeck(null, [], { accountLevel: 25 });
    expect(emptyAll.hasHero).toBe(false);
    expect(emptyAll.isBattleReady).toBe(false);
    expect(emptyAll.mauriPowerRating).toBe(0);
    expect(emptyAll.errors.some((e) => /Slot 1 Hero/i.test(e))).toBe(true);

    const cardOnly = validateDeck(null, ['tane_kauri_scout'], { accountLevel: 25, defaultCardLevel: 10 });
    expect(cardOnly.hasHero).toBe(false);
    expect(cardOnly.isBattleReady).toBe(false);
    // HeroPower = 0 -> card-only Mauri Power = 2*100 + 10*15 = 350
    expect(cardOnly.mauriPowerRating).toBe(350);

    const ready = validateDeck('hero_tane_1star', ['tane_kauri_scout'], { accountLevel: 25, heroLevel: 1, defaultCardLevel: 10 });
    expect(ready.hasHero).toBe(true);
    expect(ready.isBattleReady).toBe(true);
    // + HeroPower (1*200 + 1*120 = 320) = 670
    expect(ready.mauriPowerRating).toBe(670);
  });
});
