import { describe, expect, it } from 'vitest';
import cardsJson from '../../data/cards.json';
import {
  DEFAULT_CATALOG,
  countFriendlyFactionUnits,
  createMatch,
  deploySingleCard,
  resolveDominantWhakapapaFaction,
  resolveValidHeroId,
  resurrectFromGraveyard,
  stepHeroPhase,
  validateDeck,
  type AtuaFaction,
  type LaneUnit,
  type MatchState,
} from '..';

function makeEmptyLane(idx: number) {
  return {
    laneIndex: idx as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9,
    playerSide: null,
    enemySide: null,
    playerTerrain: 'NEUTRAL' as const,
    enemyTerrain: 'NEUTRAL' as const,
    playerLaneStatuses: [],
    enemyLaneStatuses: [],
  };
}

function makeUnit(cardId: string, instanceId: string, overrides: Partial<LaneUnit> = {}): LaneUnit {
  const def = DEFAULT_CATALOG.cards[cardId];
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

function makeState(overrides: Partial<MatchState> = {}): MatchState {
  const base = createMatch({
    matchId: 'maui_10h_test',
    rngSeed: 'maui-seed',
    playerHeroId: 'hero_tane_01',
    enemyHeroId: 'hero_whiro_01',
    playerDeck: ['tane_kauri_scout', 'tane_ngahere_runner'],
    enemyDeck: ['whiro_shadow_imp', 'whiro_fallen_toa'],
    shuffleDecks: false,
  });
  return {
    ...base,
    activePhase: 'DEPLOY',
    activeSide: 'PLAYER',
    turnNumber: 3,
    roundNumber: 2,
    lanes: [0, 1, 2, 3, 4].map(makeEmptyLane),
    playerHand: [],
    enemyHand: [],
    enemyHandCount: 0,
    eventLog: [],
    ...overrides,
  };
}

describe('10 Heroes (2 per Atua) & Māui 5-Trait Creature Conversion', () => {
  it('removes hero_maui_01 from heroes and provides 25 Heroes (5 per Atua across 1★–5★)', () => {
    expect(cardsJson.heroes).toHaveLength(25);
    expect(cardsJson.heroes.some((h) => h.id === 'hero_maui_01')).toBe(false);
    expect(resolveValidHeroId('hero_maui_01')).toBe('hero_tumatauenga_02');

    const factions: AtuaFaction[] = ['TANE_MAHUTA', 'WHIRO', 'TANGAROA', 'TAWHIRIMATEA', 'TUMATAUENGA'];
    for (const fac of factions) {
      const group = cardsJson.heroes.filter((h) => h.faction === fac);
      expect(group).toHaveLength(5);
      for (const star of [1, 2, 3, 4, 5]) {
        expect(group.filter((h) => h.starLevel === star)).toHaveLength(1);
      }
    }

    for (const hero of cardsJson.heroes) {
      const expectedTiers =
        hero.starLevel === 1
          ? [2, 4]
          : hero.starLevel === 2
          ? [2, 4, 6]
          : hero.starLevel === 3
          ? [2, 4, 6, 8]
          : [2, 4, 6, 8, 10];
      expect(hero.learnedWhakapapaTiers).toEqual(expectedTiers);
      expect(hero.whakapapaSkills).toHaveLength(expectedTiers.length);
      expect(hero.activeSkill.levelMilestones.lv1).toBeTruthy();
      expect(hero.activeSkill.levelMilestones.lv5).toBeTruthy();
      expect(hero.activeSkill.levelMilestones.lv10).toBeTruthy();
    }
  });

  it('defines tipua_maui with all 5 Atua traits, rarity 5, cost 15, wait 6, 600/1520, and non-inheritable skills', () => {
    const maui = DEFAULT_CATALOG.cards.tipua_maui;
    expect(maui).toBeDefined();
    expect(maui.rarity).toBe(5);
    expect(maui.traits).toEqual(['TANE_MAHUTA', 'TANGAROA', 'TAWHIRIMATEA', 'TUMATAUENGA', 'WHIRO']);
    expect(maui.multiTraitCap).toBe(1);
    expect(maui.deckCost).toBe(15);
    expect(maui.waitTime).toBe(6);
    expect(maui.baseAtk).toBe(600);
    expect(maui.baseHp).toBe(1520);
    expect(maui.skills.map((s) => s.id)).toEqual(['tipua_alignment', 'maui_hook_card', 'tipua_rebirth']);
    expect(maui.skills.every((s) => s.inheritable === false)).toBe(true);
  });

  it('allows multiple Multi-Trait cards (Māui + Te Pouākai + duplicate Māui) freely under Space-Limit-Only rules', () => {
    const soloMaui = validateDeck('hero_tane_01', ['tipua_maui', 'tane_kauri_scout'], {
      accountLevel: 25,
      catalog: DEFAULT_CATALOG,
    });
    expect(soloMaui.isValid, soloMaui.errors.join('; ')).toBe(true);

    const dupMaui = validateDeck('hero_tane_01', ['tipua_maui', 'tipua_maui'], {
      accountLevel: 25,
      catalog: DEFAULT_CATALOG,
    });
    expect(dupMaui.isValid, dupMaui.errors.join('; ')).toBe(true);

    const bothMulti = validateDeck('hero_tawhirimatea_01', ['tipua_maui', 'tawhiri_te_pouakai'], {
      accountLevel: 25,
      catalog: DEFAULT_CATALOG,
    });
    expect(bothMulti.isValid, bothMulti.errors.join('; ')).toBe(true);
  });

  it('aligns Māui to dominant Whakapapa (+1 Wildcard) across all 5 forms and reshifts on 100-Mana Hero Skill & Revive', () => {
    // 1. Tangaroa dominant -> Te Matau-a-Māui Hook-Drag + Delay + +1 Wildcard count
    let sTan = makeState({
      playerHero: { definitionId: 'hero_tangaroa_01', currentHp: 3050, maxHp: 3050, currentMana: 0, level: 1 },
      playerHand: [{ cardId: 'tipua_maui', currentWait: 0 }],
    });
    sTan.lanes[0].playerSide = makeUnit('tangaroa_reef_runner', 'p_t1');
    sTan.lanes[1].playerSide = makeUnit('tangaroa_paua_diver', 'p_t2');
    sTan.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_0', { currentAtk: 100 });
    sTan.lanes[3].enemySide = makeUnit('whiro_rarohenga_lord', 'e_strong', { currentAtk: 610 });

    expect(resolveDominantWhakapapaFaction(sTan, 'PLAYER', DEFAULT_CATALOG)).toBe('TANGAROA');
    const deployed = deploySingleCard(sTan, 'PLAYER', 0, DEFAULT_CATALOG);
    const mauiUnit = deployed.state.lanes[2].playerSide!;
    expect(mauiUnit.activeTipuaForm).toBe('TANGAROA');
    expect(deployed.state.lanes[2].playerTerrain).toBe('TANGAROA');
    expect(countFriendlyFactionUnits(deployed.state, 'PLAYER', 'TANGAROA', DEFAULT_CATALOG)).toBe(3); // 2 + 1 Wildcard!
    expect(deployed.state.lanes[0].enemySide?.instanceId).toBe('e_strong'); // Hook-dragged to Lane 0!

    // 2. Reshift on 100-Mana Hero Skill when board shifts to Tūmatauenga dominant
    deployed.state.lanes[0].playerSide = makeUnit('tu_toa_vanguard', 'p_tu1');
    deployed.state.lanes[1].playerSide = makeUnit('tu_taiaha_skirmisher', 'p_tu2');
    deployed.state.playerHero.currentMana = 100;
    const afterHeroSkill = stepHeroPhase(deployed.state, DEFAULT_CATALOG);
    expect(afterHeroSkill.lanes[2].playerSide?.activeTipuaForm).toBe('TUMATAUENGA');
    expect(afterHeroSkill.lanes[2].playerTerrain).toBe('TUMATAUENGA');
    expect(afterHeroSkill.eventLog?.some((e) => e.type === 'SKILL_TRIGGERED' && e.payload.skillId === 'tipua_rebirth')).toBe(true);

    // 3. Reshift when revived from Graveyard onto a Whiro-dominant board
    let sRev = makeState({
      playerHero: { definitionId: 'hero_whiro_01', currentHp: 3100, maxHp: 3100, currentMana: 0, level: 1 },
      playerGraveyard: ['tipua_maui'],
    });
    sRev.lanes[0].playerSide = makeUnit('whiro_shadow_imp', 'p_w1');
    sRev.lanes[1].playerSide = makeUnit('whiro_fallen_toa', 'p_w2');
    sRev.lanes[0].enemySide = makeUnit('tane_kauri_scout', 'e_t1', { currentHp: 1200, maxHp: 1200 });
    const revRes = resurrectFromGraveyard(sRev, 'PLAYER', { destination: 'BATTLEFIELD', selection: 'HIGHEST_ATK', hpRatio: 1 }, DEFAULT_CATALOG);
    expect(revRes?.cardId).toBe('tipua_maui');
    expect(sRev.lanes[revRes!.laneIndex!].playerSide?.activeTipuaForm).toBe('WHIRO');
    expect(sRev.lanes[revRes!.laneIndex!].playerTerrain).toBe('WHIRO');
  });

  it('executes Kupe-o-te-Moana (1x/2x/5x Hook-Drag & Freeze) and other 5-Star Flagship Heroes across Lv 1/5/10', () => {
    const runKupe = (level: number) => {
      const s = makeState({
        playerHero: { definitionId: 'hero_tangaroa_02', currentHp: 3350, maxHp: 3350, currentMana: 100, level },
      });
      s.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_weak', { currentAtk: 90, currentHp: 2000, maxHp: 2000 });
      s.lanes[2].enemySide = makeUnit('whiro_rarohenga_lord', 'e_strong', { currentAtk: 610, currentHp: 6000, maxHp: 6000 });
      return stepHeroPhase(s, DEFAULT_CATALOG);
    };

    const k1 = runKupe(1);
    expect(k1.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(1);
    expect(k1.lanes[0].enemySide?.instanceId).toBe('e_strong');
    expect(k1.lanes[0].enemySide?.activeStatuses.some((st) => st.type === 'FREEZE')).toBe(true);
    expect(k1.sessionRecordDeltas?.hero_tangaroa_02?.damageDealt).toBe(420);

    const k5 = runKupe(5);
    expect(k5.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(2);
    expect(k5.sessionRecordDeltas?.hero_tangaroa_02?.damageDealt).toBe(1200);

    const k10 = runKupe(10);
    expect(k10.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(5);
    expect(k10.sessionRecordDeltas?.hero_tangaroa_02?.damageDealt).toBe(4250);

    // Kauri Ariki (hero_tane_02): strike + Paralyze + team Root Barrier
    const sKauri = makeState({
      playerHero: { definitionId: 'hero_tane_02', currentHp: 3450, maxHp: 3450, currentMana: 100, level: 5 },
    });
    sKauri.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_ally');
    sKauri.lanes[0].enemySide = makeUnit('whiro_rarohenga_lord', 'e_foe', { currentHp: 5000, maxHp: 5000 });
    const kauriAfter = stepHeroPhase(sKauri, DEFAULT_CATALOG);
    expect(kauriAfter.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(2);
    expect(kauriAfter.lanes[0].playerSide?.activeStatuses.some((st) => st.type === 'BARRIER')).toBe(true);

    // Whiro-te-Tipua (hero_whiro_02): dark strikes + Revive + Enemy GY Seal
    const sWhiro2 = makeState({
      playerHero: { definitionId: 'hero_whiro_02', currentHp: 3400, maxHp: 3400, currentMana: 100, level: 5 },
      playerGraveyard: ['whiro_fallen_toa'],
    });
    sWhiro2.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_foe', { currentHp: 5000, maxHp: 5000 });
    const whiroAfter = stepHeroPhase(sWhiro2, DEFAULT_CATALOG);
    expect(whiroAfter.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(2);
    expect(whiroAfter.enemyGraveyardSealedTurns).toBeGreaterThanOrEqual(1);
    expect(whiroAfter.eventLog?.some((e) => e.type === 'UNIT_RESURRECTED')).toBe(true);

    // Te Āwhā Nui (hero_tawhirimatea_02): 5x Uira Barrage + strip buffs at Lv 10
    const sAwha = makeState({
      playerHero: { definitionId: 'hero_tawhirimatea_02', currentHp: 3250, maxHp: 3250, currentMana: 100, level: 10 },
    });
    sAwha.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_foe', {
      currentHp: 8000,
      maxHp: 8000,
      activeStatuses: [{ type: 'BARRIER', duration: 99, value: 400 }],
    });
    const awhaAfter = stepHeroPhase(sAwha, DEFAULT_CATALOG);
    expect(awhaAfter.eventLog?.filter((e) => e.type === 'HERO_STRIKE_RESOLVED')).toHaveLength(5);
    expect(awhaAfter.lanes[0].enemySide?.activeStatuses.some((st) => st.type === 'BARRIER')).toBe(false);
  });
});
