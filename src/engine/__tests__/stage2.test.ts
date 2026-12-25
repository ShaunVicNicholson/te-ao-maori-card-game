import { describe, expect, it } from 'vitest';
import cardsJson from '../../data/cards.json';
import {
  DEFAULT_CATALOG,
  FACTION_COUNTERS,
  MAX_LANES,
  STAGE2_CREATURE_SKILL_IDS,
  STAGE2_PRESET_DECKS,
  applyHealWithOverheal,
  applyWeroChoice,
  countFriendlyFactionUnits,
  createMatch,
  ensureLaneExists,
  getCardDefinition,
  getMaramatakaStateForRound,
  getUnitActiveTraits,
  getUnitDodgeChance,
  isSecondaryTraitActive,
  reconcilePassiveAuras,
  resolveTurn,
  stepDeployUnits,
  stepDrawAndTick,
  stepHeroPhase,
  stepLaneCombat,
  stepVictoryCheck,
  validateDeck,
  type AtuaFaction,
  type LaneUnit,
  type MatchState,
  type OwnedCardInstance,
} from '../index';

function makeUnit(cardId: string, instanceId: string, overrides: Partial<LaneUnit> = {}): LaneUnit {
  const def = getCardDefinition(cardId, DEFAULT_CATALOG);
  return {
    instanceId,
    cardId,
    currentAtk: def.baseAtk,
    currentHp: def.baseHp,
    maxHp: def.baseHp,
    hasRevived: false,
    activeStatuses: [],
    level: 10,
    auraAtkBonus: 0,
    auraHpBonus: 0,
    ...overrides,
  };
}

function makeStage2State(overrides: Partial<MatchState> = {}, enableMaramataka = false): MatchState {
  const state = createMatch({
    matchId: 's2_test',
    rngSeed: 'stage2-seed',
    playerHeroId: overrides.playerHero?.definitionId ?? 'hero_tane_01',
    enemyHeroId: overrides.enemyHero?.definitionId ?? 'hero_whiro_01',
    playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
    enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
    shuffleDecks: false,
    firstPlayer: 'PLAYER',
    enableMaramataka,
  });
  state.activePhase = 'DRAW_TICK';
  ensureLaneExists(state, MAX_LANES - 1, 'PLAYER');
  state.eventLog = [];
  return {
    ...state,
    ...overrides,
  };
}

describe('Stage 2 Roster & Schema Completeness', () => {
  it('contains all 25 Heroes (5 per Atua), 88 Creatures (76 Faction + 12 Multi-Trait), bilingual bios, and all Stage 2 skill IDs', () => {
    expect(cardsJson.heroes).toHaveLength(25);
    expect(cardsJson.cards).toHaveLength(88);

    const skillIds = new Set(cardsJson.cards.flatMap((c) => c.skills.map((s) => s.id)));
    for (const id of STAGE2_CREATURE_SKILL_IDS) {
      expect(skillIds.has(id), `Missing Stage 2 skill ID: ${id}`).toBe(true);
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
      expect(hero.bio.length).toBeGreaterThan(20);
      expect(hero.reoBio.length).toBeGreaterThan(20);
      expect(hero.learnedWhakapapaTiers).toEqual(expectedTiers);
      expect(hero.whakapapaSkills).toHaveLength(expectedTiers.length);
      expect(hero.activeSkill.levelMilestones.lv1).toBeTruthy();
      expect(hero.activeSkill.levelMilestones.lv5).toBeTruthy();
      expect(hero.activeSkill.levelMilestones.lv10).toBeTruthy();
      expect(hero.assetIds?.portrait.endsWith('.webp')).toBe(true);
      expect(hero.assetIds?.sfxTrigger.endsWith('.ogg')).toBe(true);
    }

    for (const card of cardsJson.cards) {
      expect(card.bio.length).toBeGreaterThan(15);
      expect(card.reoBio.length).toBeGreaterThan(15);
      expect(card.assetIds.portrait.endsWith('.webp')).toBe(true);
      expect(card.assetIds.sfxTrigger.endsWith('.ogg')).toBe(true);
    }
  });
});

describe('5-Atua Directional Weakness Cycle & Instant Terrain Override', () => {
  const matchups: Array<{
    attacker: AtuaFaction;
    defender: AtuaFaction;
    attackerCard: string;
    defenderCard: string;
  }> = [
    { attacker: 'TAWHIRIMATEA', defender: 'TANE_MAHUTA', attackerCard: 'tawhiri_storm_kahu', defenderCard: 'tane_kauri_scout' },
    { attacker: 'TANE_MAHUTA', defender: 'WHIRO', attackerCard: 'tane_kauri_scout', defenderCard: 'whiro_shadow_imp' },
    { attacker: 'WHIRO', defender: 'TANGAROA', attackerCard: 'whiro_fallen_toa', defenderCard: 'tangaroa_paua_diver' },
    { attacker: 'TANGAROA', defender: 'TUMATAUENGA', attackerCard: 'tangaroa_paua_diver', defenderCard: 'tu_taiaha_skirmisher' },
    { attacker: 'TUMATAUENGA', defender: 'TAWHIRIMATEA', attackerCard: 'tu_taiaha_skirmisher', defenderCard: 'tawhiri_storm_kahu' },
  ];

  for (const m of matchups) {
    it(`${m.attacker} counters ${m.defender}: +20% dealt, -15% taken, and Instant Terrain Override`, () => {
      expect(FACTION_COUNTERS[m.attacker]).toBe(m.defender);

      // 1. Instant Terrain Override on deploy
      let deployState = makeStage2State({
        activeSide: 'PLAYER',
        activePhase: 'DEPLOY',
        playerHand: [{ cardId: m.attackerCard, currentWait: 0 }],
      });
      deployState.lanes[0].enemySide = makeUnit(m.defenderCard, 'e_def');
      deployState.lanes[0].enemyTerrain = m.defender;
      deployState = stepDeployUnits(deployState, { playerDeployIndices: [0] });

      expect(deployState.lanes[0].playerTerrain).toBe(m.attacker);
      expect(deployState.lanes[0].enemyTerrain).toBe(m.attacker);
      expect(
        deployState.eventLog?.some(
          (e) =>
            e.type === 'TERRAIN_OVERRIDDEN' &&
            e.payload.newTerrain === m.attacker &&
            e.payload.oldTerrain === m.defender
        )
      ).toBe(true);

      // 2. +20% damage dealt by countering faction (use high HP vanilla copies without dodge/pierce)
      const atkDef = getCardDefinition(m.attackerCard, DEFAULT_CATALOG);
      let atkState = makeStage2State({ activeSide: 'PLAYER' });
      atkState.lanes[0].playerSide = makeUnit(m.attackerCard, 'p_atk', { currentAtk: 200, currentHp: 2000, maxHp: 2000 });
      atkState.lanes[0].enemySide = makeUnit(m.defenderCard, 'e_def', { currentAtk: 200, currentHp: 2000, maxHp: 2000 });
      // Ensure attacker has no extra ON_ATTACK damage interfering with exact ATK check by reading ATTACK_RESOLVED
      atkState = stepLaneCombat(atkState);
      const atkEvent = atkState.eventLog?.find((e) => e.type === 'ATTACK_RESOLVED');
      expect(atkEvent?.type).toBe('ATTACK_RESOLVED');
      if (atkEvent?.type === 'ATTACK_RESOLVED') {
        expect(atkEvent.payload.isCounterMatchup).toBe(true);
        expect(atkEvent.payload.damage).toBe(Math.round(200 * 1.2));
      }

      // 3. -15% damage taken when countered faction attacks back
      let revState = makeStage2State({ activeSide: 'ENEMY' });
      revState.lanes[0].playerSide = makeUnit(m.attackerCard, 'p_atk', { currentAtk: 200, currentHp: 2000, maxHp: 2000 });
      revState.lanes[0].enemySide = makeUnit(m.defenderCard, 'e_def', { currentAtk: 200, currentHp: 2000, maxHp: 2000 });
      revState = stepLaneCombat(revState);
      const revEvent = revState.eventLog?.find((e) => e.type === 'ATTACK_RESOLVED');
      expect(revEvent?.type).toBe('ATTACK_RESOLVED');
      if (revEvent?.type === 'ATTACK_RESOLVED') {
        expect(revEvent.payload.isCounterMatchup).toBe(false);
        expect(revEvent.payload.damage).toBe(Math.round(200 * 0.85));
      }
      expect(atkDef.traits[0]).toBe(m.attacker);
    });
  }
});

describe('Tangaroa Skills (Dodge, Tide Shift, Freeze, Moana Shield, Taniwha Ambush, Tidal Cycle)', () => {
  it('caps Dodge at 70% and emits DODGE_TRIGGERED on evasion', () => {
    const state = makeStage2State({ activeSide: 'PLAYER', rngSeed: 'dodge-hit-seed' });
    state.lanes[0].enemySide = makeUnit('tangaroa_coastal_taniwha', 'e_tan', {
      tempDodgeBuffs: [{ value: 30, duration: 2 }],
    });
    state.lanes[0].enemyTerrain = 'TANGAROA';
    // Base 50 + Surging Tide 10 + tempDodge 30 = 90 -> clamped at 70% hard cap
    expect(getUnitDodgeChance(state, 'ENEMY', 0, state.lanes[0].enemySide, DEFAULT_CATALOG)).toBe(70);

    // Search deterministic seed that triggers dodge
    let dodged = false;
    for (let i = 0; i < 20; i++) {
      const test = makeStage2State({ activeSide: 'PLAYER', rngSeed: `dodge-try-${i}` });
      test.lanes[0].playerSide = makeUnit('tu_toa_vanguard', 'p_tu');
      test.lanes[0].enemySide = makeUnit('tangaroa_coastal_taniwha', 'e_tan');
      test.lanes[0].enemyTerrain = 'TANGAROA';
      const after = stepLaneCombat(test);
      if (after.eventLog?.some((e) => e.type === 'DODGE_TRIGGERED' && e.payload.unitInstanceId === 'e_tan')) {
        expect(after.lanes[0].enemySide?.currentHp).toBe(1050);
        dodged = true;
        break;
      }
    }
    expect(dodged).toBe(true);
  });

  it('Tide Shift relocates opposing unit and respects Anchor / Punga immunity', () => {
    let shiftState = makeStage2State({ activeSide: 'PLAYER' });
    shiftState.lanes[0].playerSide = makeUnit('tangaroa_tide_caller', 'p_tc');
    shiftState.lanes[0].enemySide = makeUnit('tane_kauri_scout', 'e_move');
    shiftState = stepLaneCombat(shiftState);
    expect(
      shiftState.eventLog?.some((e) => e.type === 'TIDE_SHIFTED' && e.payload.unitInstanceId === 'e_move')
    ).toBe(true);
    expect(shiftState.lanes[0].enemySide).toBeNull();

    // Anchor / Punga immune
    let anchorState = makeStage2State({ activeSide: 'PLAYER' });
    anchorState.lanes[0].playerSide = makeUnit('tangaroa_tide_caller', 'p_tc');
    anchorState.lanes[0].enemySide = makeUnit('tangaroa_kaitiaki_wheke', 'e_wheke');
    anchorState = stepLaneCombat(anchorState);
    expect(anchorState.eventLog?.some((e) => e.type === 'TIDE_SHIFTED')).toBe(false);
    expect(anchorState.lanes[0].enemySide?.instanceId).toBe('e_wheke');
  });

  it('Frost / Freeze deals water damage, freezes non-Unyielding foes, and skips frozen turns', () => {
    let froze = false;
    for (let i = 0; i < 20; i++) {
      let state = makeStage2State({ activeSide: 'PLAYER', rngSeed: `freeze-${i}` });
      state.lanes[0].playerSide = makeUnit('tangaroa_te_parata', 'p_parata');
      state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_warden');
      state = stepLaneCombat(state);
      if (state.lanes[0].enemySide?.activeStatuses.some((s) => s.type === 'FREEZE')) {
        froze = true;
        // Frozen enemy on its own turn skips attack and clears Freeze
        state.activeSide = 'ENEMY';
        const afterEnemyTurn = stepLaneCombat(state);
        expect(afterEnemyTurn.lanes[0].playerSide?.currentHp).toBe(1550);
        expect(afterEnemyTurn.lanes[0].enemySide?.activeStatuses.some((s) => s.type === 'FREEZE')).toBe(false);
        break;
      }
    }
    expect(froze).toBe(true);

    // Unyielding resists Freeze (give enough HP to survive the Frost + physical strike)
    let immune = makeStage2State({ activeSide: 'PLAYER', rngSeed: 'freeze-0' });
    immune.lanes[0].playerSide = makeUnit('tangaroa_te_parata', 'p_parata');
    immune.lanes[0].enemySide = makeUnit('tu_kokowai_berserker', 'e_unyield', {
      currentHp: 2000,
      maxHp: 2000,
    });
    immune = stepLaneCombat(immune);
    expect(immune.lanes[0].enemySide?.activeStatuses.some((s) => s.type === 'FREEZE')).toBe(false);
  });

  it('Moana Shield caps single-hit physical damage to (400 - 25 * rank)', () => {
    let state = makeStage2State({ activeSide: 'ENEMY' });
    // Rank 6 Moana Shield -> cap = 400 - 150 = 250
    state.lanes[0].playerSide = makeUnit('tangaroa_manaia_guardian', 'p_manaia');
    state.lanes[0].enemySide = makeUnit('tane_forest_taniwha', 'e_big', { currentAtk: 900 });
    state = stepLaneCombat(state);
    expect(state.lanes[0].playerSide?.currentHp).toBe(1120 - 250);
  });

  it('Taniwha Ambush deals 2x damage on Surging Tide terrain', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      activePhase: 'DEPLOY',
      playerHand: [{ cardId: 'tangaroa_coastal_taniwha', currentWait: 0 }],
    });
    state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_warden');
    state.lanes[0].playerTerrain = 'TANGAROA';
    state = stepDeployUnits(state, { playerDeployIndices: [0] });
    // Base 390 * 2 (Surging Tide) = 780
    expect(state.lanes[0].enemySide?.currentHp).toBe(1150 - 780);
  });

  it('Tidal Cycle returns Te Parata to bottom of Deck once per match and draws 1 card', () => {
    let state = makeStage2State({
      activeSide: 'ENEMY',
      playerHand: [],
      playerDeck: ['tangaroa_reef_runner'],
    });
    state.lanes[0].playerSide = makeUnit('tangaroa_te_parata', 'p_parata', { currentHp: 10 });
    state.lanes[0].enemySide = makeUnit('whiro_fallen_toa', 'e_killer');
    state = stepLaneCombat(state);

    expect(state.lanes[0].playerSide).toBeNull();
    expect(state.playerGraveyard).not.toContain('tangaroa_te_parata');
    expect(state.playerHand.map((c) => c.cardId)).toContain('tangaroa_reef_runner');
    expect(state.playerDeck).toContain('tangaroa_te_parata');
    expect(state.tidalCycleUsedIds).toContain('tangaroa_te_parata');

    // Second death sends Te Parata to Graveyard normally
    state.lanes[0].playerSide = makeUnit('tangaroa_te_parata', 'p_parata_2', { currentHp: 10 });
    state = stepLaneCombat(state);
    expect(state.playerGraveyard).toContain('tangaroa_te_parata');
  });

  it('Undertow / Delay extends lowest-Wait enemy Hand card', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      enemyHand: [
        { cardId: 'whiro_shadow_imp', currentWait: 1 },
        { cardId: 'whiro_rarohenga_lord', currentWait: 5 },
      ],
    });
    state.lanes[0].playerSide = makeUnit('tangaroa_paua_diver', 'p_diver');
    state = stepLaneCombat(state);
    expect(state.enemyHand[0].currentWait).toBe(2);
    expect(state.enemyHand[1].currentWait).toBe(5);
  });
});

describe('Tāwhirimātea Skills (Chain Lightning, Paralysis, Gale Strip, Sky Strike, Squall Haste, Tempest Backlash, Eye of the Storm)', () => {
  it('Chain Lightning arcs across up to 3 enemy lanes', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tawhiri_uira_striker', 'p_uira');
    state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_0');
    state.lanes[1].enemySide = makeUnit('tane_totara_warden', 'e_1');
    state.lanes[2].enemySide = makeUnit('tane_totara_warden', 'e_2');
    state = stepLaneCombat(state);

    const clEv = state.eventLog?.find(
      (e) => e.type === 'SKILL_TRIGGERED' && e.payload.skillId === 'chain_lightning_4'
    );
    expect(clEv?.type).toBe('SKILL_TRIGGERED');
    if (clEv?.type === 'SKILL_TRIGGERED') {
      expect(clEv.payload.targetInstanceIds).toHaveLength(3);
    }
    expect(state.lanes[1].enemySide?.currentHp).toBe(1150 - 180);
    expect(state.lanes[2].enemySide?.currentHp).toBe(1150 - 180);
  });

  it('Gale Strip removes enemy Barriers and triggers Squall Haste on Raging Squall terrain', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      playerHand: [{ cardId: 'tawhiri_storm_kahu', currentWait: 2 }],
    });
    state.lanes[0].playerSide = makeUnit('tawhiri_squall_weaver', 'p_sw');
    state.lanes[0].playerTerrain = 'TAWHIRIMATEA';
    state.lanes[0].enemySide = makeUnit('tane_kauri_scout', 'e_scout', {
      activeStatuses: [{ type: 'BARRIER', duration: 99, value: 400 }],
    });
    state = stepLaneCombat(state);

    expect(state.lanes[0].enemySide?.activeStatuses.some((s) => s.type === 'BARRIER')).toBe(false);
    expect(state.playerHand[0].currentWait).toBe(1);
  });

  it('Sky Strike bypasses frontline blockers to hit Enemy Hero; Eye of the Storm amplifies +35% & triggers 2x at Whakapapa 4+', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tawhiri_hokioi_herald', 'p_hk'); // sky_strike_7 (350) + eye_of_the_storm
    state.lanes[1].playerSide = makeUnit('tawhiri_gale_scout', 'p_1');
    state.lanes[2].playerSide = makeUnit('tawhiri_storm_kahu', 'p_2');
    state.lanes[3].playerSide = makeUnit('tawhiri_uira_striker', 'p_3');
    state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_blocker');
    state.lanes[0].enemyTerrain = 'TANE_MAHUTA';
    // Place blockers in Lanes 1–3 so only Lane 0's Hōkioi Herald Sky Strike hits the Enemy Hero
    state.lanes[1].enemySide = makeUnit('tane_totara_warden', 'e_b1');
    state.lanes[2].enemySide = makeUnit('tane_totara_warden', 'e_b2');
    state.lanes[3].enemySide = makeUnit('tane_totara_warden', 'e_b3');

    state = stepLaneCombat(state);
    const skyHits =
      state.eventLog?.filter(
        (e) => e.type === 'SKILL_TRIGGERED' && e.payload.skillId === 'sky_strike_7'
      ) ?? [];
    expect(skyHits).toHaveLength(2);
    // Hōkioi Sky Strike (350 * 1.35 * 2 = 946) + Storm Kāhu Sky Strike 2 (100) = 1046 direct Hero damage
    expect(state.enemyHero.currentHp).toBe(3100 - Math.round(350 * 1.35) * 2 - 100);
  });

  it('Tempest Backlash fires when a friendly Hero 100-Mana skill activates', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      playerHero: { definitionId: 'hero_tawhirimatea_01', currentHp: 2900, maxHp: 2900, currentMana: 100, level: 1 },
    });
    state.lanes[0].playerSide = makeUnit('tawhiri_cloud_tohunga', 'p_ct');
    state.lanes[0].enemySide = makeUnit('whiro_rarohenga_lord', 'e_lord', { currentAtk: 610, currentHp: 1480 });
    state = stepHeroPhase(state);

    expect(
      state.eventLog?.some((e) => e.type === 'SKILL_TRIGGERED' && e.payload.skillId === 'tempest_backlash_6')
    ).toBe(true);
    // Cyclone Fury Lv1 (320, establishes Raging Squall on Lane 0) + Tempest Backlash 6 (240 * 1.15 = 276)
    expect(state.lanes[0].enemySide?.currentHp).toBe(1480 - 320 - Math.round(240 * 1.15));
  });
});

describe('Tūmatauenga, Tāne & Whiro Stage 2 Skills', () => {
  it('Pierce bypasses Barrier and deals overflow damage directly to Enemy Hero', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tu_taiaha_skirmisher', 'p_ts'); // 290 ATK, pierce_2 (30%)
    state.lanes[0].enemySide = makeUnit('tane_kauri_scout', 'e_scout', {
      currentHp: 650,
      activeStatuses: [{ type: 'BARRIER', duration: 99, value: 500 }],
    });
    state = stepLaneCombat(state);

    // Barrier untouched, HP dropped by 290, Enemy Hero took 30% overflow = 87
    expect(state.lanes[0].enemySide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(500);
    expect(state.lanes[0].enemySide?.currentHp).toBe(650 - 290);
    expect(state.enemyHero.currentHp).toBe(3100 - Math.round(290 * 0.3));
  });

  it('Bloodlust permanently stacks ATK; Battle Rush boosts first hit only', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tu_kokowai_berserker', 'p_kb'); // 370 ATK + bloodlust_4 (+120)
    state.lanes[1].playerSide = makeUnit('tu_toa_vanguard', 'p_tv'); // 310 ATK + battle_rush_2 (+90)
    state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_w0', { currentHp: 2000, maxHp: 2000 });
    state.lanes[1].enemySide = makeUnit('tane_totara_warden', 'e_w1', { currentHp: 2000, maxHp: 2000 });

    state = stepLaneCombat(state);
    expect(state.lanes[0].playerSide?.currentAtk).toBe(370 + 120);
    expect(state.lanes[1].playerSide?.hasAttacked).toBe(true);
    const firstHit = (state.eventLog ?? []).filter((e) => e.type === 'ATTACK_RESOLVED' && e.payload.laneIndex === 1)[0];
    expect(firstHit.type === 'ATTACK_RESOLVED' && firstHit.payload.damage).toBe(400 - 240); // 160

    state.eventLog = [];
    state = stepLaneCombat(state);
    const secondHit = (state.eventLog ?? []).filter((e) => e.type === 'ATTACK_RESOLVED' && e.payload.laneIndex === 1)[0];
    expect(secondHit.type === 'ATTACK_RESOLVED' && secondHit.payload.damage).toBe(310 - 240); // 70 (no Battle Rush!)
  });

  it('Execute multiplies vs <40% HP; Shatter Barrier breaks Barrier + bonus; Cleave carries overkill to Hero', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tu_patu_executioner', 'p_pe'); // 460 ATK, execute_6 (+120%), shatter_barrier_6 (+210)
    state.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_low', {
      currentHp: 300,
      maxHp: 1150,
      activeStatuses: [{ type: 'BARRIER', duration: 99, value: 500 }],
    });
    state.lanes[1].playerSide = makeUnit('tu_pouwhenua_champion', 'p_pc'); // 420 ATK, cleave_6
    state.lanes[1].enemySide = makeUnit('tane_kauri_scout', 'e_frag', { currentHp: 100 });
    state = stepLaneCombat(state);

    expect(state.lanes[0].enemySide).toBeNull(); // Barrier shattered + executed!
    expect(state.lanes[1].enemySide).toBeNull();
    // Overkill 420 - 100 = 320 carried directly to Enemy Hero
    expect(state.enemyHero.currentHp).toBe(3100 - 320);
  });

  it('War Cry buffs allies for 2 turns then expires cleanly; Hero Slayer boosts empty-lane Hero hits', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      activePhase: 'DEPLOY',
      playerHand: [{ cardId: 'tu_haka_caller', currentWait: 0 }],
    });
    state.lanes[0].playerSide = makeUnit('tu_toa_vanguard', 'p_v');
    state = stepDeployUnits(state, { playerDeployIndices: [0] });
    expect(state.lanes[0].playerSide?.currentAtk).toBe(310 + 100);
    expect(state.lanes[1].playerSide?.currentAtk).toBe(330 + 100);

    // Hero Slayer adds +200 on empty lane strike
    state = stepLaneCombat(state);
    const hsStrike = state.eventLog?.find((e) => e.type === 'ATTACK_RESOLVED' && e.payload.laneIndex === 1);
    expect(hsStrike?.type === 'ATTACK_RESOLVED' && hsStrike.payload.damage).toBe(430 + 200);

    // Expire after 2 Player turn ends
    state = stepVictoryCheck(state);
    state.activeSide = 'PLAYER';
    state = stepVictoryCheck(state);
    expect(state.lanes[0].playerSide?.currentAtk).toBe(310);
  });

  it('Counter retaliates on physical hits; Rangatira Command ignores 50% reduction & grants +15 Mana', () => {
    let state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tu_rangatira_ariki', 'p_ariki'); // 640 ATK, pierce_8, rangatira_command
    state.lanes[0].playerTerrain = 'TUMATAUENGA';
    state.lanes[0].enemySide = makeUnit('tu_pouwhenua_champion', 'e_champ'); // counter_6 (270)
    state = stepLaneCombat(state);

    expect(state.playerHero.currentMana).toBeGreaterThanOrEqual(15);
    expect(state.lanes[0].playerSide?.currentHp).toBe(1420 - 270);
  });

  it('Quick Deploy reduces draw Wait, Hero Blessing heals Hero, and Soul Reaper scales on Graveyard deaths', () => {
    let state = makeStage2State({
      activeSide: 'PLAYER',
      playerDeck: ['tane_kereru_messenger'], // Wait 2 - Quick Deploy 1 = 1
      playerHand: [],
    });
    state = stepDrawAndTick(state);
    // Drawn at Wait 1, then Step 2 ticks Hand timers by -1 -> ready at Wait 0!
    expect(state.playerHand[0].currentWait).toBe(0);

    state.playerHero.currentHp = 2000;
    state.lanes[0].playerSide = makeUnit('tane_kereru_messenger', 'p_km');
    state.lanes[0].enemySide = makeUnit('whiro_rarohenga_reaper', 'e_sr');
    state.lanes[1].enemySide = makeUnit('tane_kauri_scout', 'e_fodder', { currentHp: 10 });
    state.lanes[1].playerSide = makeUnit('tane_forest_taniwha', 'p_killer');

    state = stepLaneCombat(state);
    // Soul Reaper gained +60 ATK and +100 Max HP/HP from e_fodder entering Graveyard
    expect(state.lanes[0].enemySide?.currentAtk).toBe(410 + 60);
    expect(state.lanes[0].enemySide?.maxHp).toBe(1040 + 100);

    // Hero Blessing 6 heals Player Hero +360 at round end
    state = stepVictoryCheck(state);
    expect(state.playerHero.currentHp).toBe(2360);
  });
});

describe('2-Trait 5-Star Conditional Whakapapa Conduit (Te Pouākai)', () => {
  it('keeps secondary TANE_MAHUTA trait and Overheal Canopy dormant until 2+ primary Tāne allies stand on board', () => {
    const state = makeStage2State({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tawhiri_te_pouakai', 'p_pouakai');
    state.lanes[1].playerSide = makeUnit('tane_totara_warden', 'p_t1');

    // Only 1 primary Tāne unit -> Te Pouākai's secondary TANE_MAHUTA trait stays DORMANT!
    expect(isSecondaryTraitActive(state, 'PLAYER', state.lanes[0].playerSide, 'TANE_MAHUTA', DEFAULT_CATALOG)).toBe(false);
    expect(getUnitActiveTraits(state, 'PLAYER', state.lanes[0].playerSide, DEFAULT_CATALOG)).toEqual(['TAWHIRIMATEA']);
    expect(countFriendlyFactionUnits(state, 'PLAYER', 'TANE_MAHUTA', DEFAULT_CATALOG)).toBe(1);

    const dormantHeal = applyHealWithOverheal(state, 'PLAYER', 1, state.lanes[1].playerSide, 300, DEFAULT_CATALOG);
    expect(dormantHeal.barrierGained).toBe(Math.round(300 * 0.25)); // Hero talent only (25%), NOT Overheal Canopy (100%)

    // Add 2nd primary Tāne unit -> Conduit UNLOCKS!
    state.lanes[2].playerSide = makeUnit('tane_kauri_scout', 'p_t2');
    expect(isSecondaryTraitActive(state, 'PLAYER', state.lanes[0].playerSide, 'TANE_MAHUTA', DEFAULT_CATALOG)).toBe(true);
    expect(getUnitActiveTraits(state, 'PLAYER', state.lanes[0].playerSide, DEFAULT_CATALOG)).toEqual(['TAWHIRIMATEA', 'TANE_MAHUTA']);
    // 2 primary Tāne + Te Pouākai = 3 Tāne Whakapapa!
    expect(countFriendlyFactionUnits(state, 'PLAYER', 'TANE_MAHUTA', DEFAULT_CATALOG)).toBe(3);

    // Adjacent ally now receives full 100% Overheal Canopy conversion from Te Pouākai!
    state.lanes[1].playerSide.activeStatuses = [];
    const activeHeal = applyHealWithOverheal(state, 'PLAYER', 1, state.lanes[1].playerSide, 300, DEFAULT_CATALOG);
    expect(activeHeal.barrierGained).toBe(300);

    // Reconcile passive auras cleanly
    reconcilePassiveAuras(state, DEFAULT_CATALOG);
  });
});

describe('Maramataka Lunar Turn Cycle (5 Phases Rotating Every 2 Full Rounds)', () => {
  it('rotates deterministically through HOATA -> TANGAROA_A_MUA -> TAMATEA -> RAKAUNUI -> WHIRO_MOON -> HOATA every 2 rounds', () => {
    expect(getMaramatakaStateForRound(1)).toMatchObject({ currentPhase: 'HOATA', alignedFaction: 'TANE_MAHUTA', roundsRemainingInPhase: 2, phaseIndex: 0 });
    expect(getMaramatakaStateForRound(2)).toMatchObject({ currentPhase: 'HOATA', alignedFaction: 'TANE_MAHUTA', roundsRemainingInPhase: 1, phaseIndex: 0 });
    expect(getMaramatakaStateForRound(3)).toMatchObject({ currentPhase: 'TANGAROA_A_MUA', alignedFaction: 'TANGAROA', roundsRemainingInPhase: 2, phaseIndex: 1 });
    expect(getMaramatakaStateForRound(5)).toMatchObject({ currentPhase: 'TAMATEA', alignedFaction: 'TAWHIRIMATEA', roundsRemainingInPhase: 2, phaseIndex: 2 });
    expect(getMaramatakaStateForRound(7)).toMatchObject({ currentPhase: 'RAKAUNUI', alignedFaction: 'TUMATAUENGA', roundsRemainingInPhase: 2, phaseIndex: 3 });
    expect(getMaramatakaStateForRound(9)).toMatchObject({ currentPhase: 'WHIRO_MOON', alignedFaction: 'WHIRO', roundsRemainingInPhase: 2, phaseIndex: 4 });
    expect(getMaramatakaStateForRound(11)).toMatchObject({ currentPhase: 'HOATA', alignedFaction: 'TANE_MAHUTA', roundsRemainingInPhase: 2, phaseIndex: 0 });

    // Live match stepping verifies MARAMATAKA_SHIFTED emitted at start of Round 3 (end of Turn 4)
    let state = createMatch({
      rngSeed: 'mara-cycle-live',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
      firstPlayer: 'PLAYER',
      enableMaramataka: true,
    });
    state = applyWeroChoice(state, { type: 'FIERCE_CHALLENGE' });
    expect(state.maramatakaState?.currentPhase).toBe('HOATA');

    // Run 4 alternating turns (2 full rounds)
    for (let t = 0; t < 4; t++) {
      state = resolveTurn(state, { playerDeployIndices: [], enemyDeployIndices: [] });
    }
    expect(state.roundNumber).toBe(3);
    expect(state.maramatakaState?.currentPhase).toBe('TANGAROA_A_MUA');
    expect(
      state.eventLog?.some(
        (e) =>
          e.type === 'MARAMATAKA_SHIFTED' &&
          e.payload.phase === 'TANGAROA_A_MUA' &&
          e.payload.alignedFaction === 'TANGAROA' &&
          e.payload.roundNumber === 3
      )
    ).toBe(true);
  });

  it('applies exact phase bonuses for HOATA, TAMATEA, RAKAUNUI, and WHIRO_MOON', () => {
    // HOATA: Tāne +15% Root Barrier
    let hoata = makeStage2State(
      { activeSide: 'PLAYER', activePhase: 'DEPLOY', playerHand: [{ cardId: 'tane_kauri_scout', currentWait: 0 }] },
      true
    );
    hoata = stepDeployUnits(hoata, { playerDeployIndices: [0] });
    expect(hoata.lanes[0].playerSide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(Math.round(150 * 1.15));

    // TAMATEA: Tāwhirimātea +15% skill damage
    let tamatea = makeStage2State(
      { activeSide: 'PLAYER', maramatakaState: getMaramatakaStateForRound(5) },
      true
    );
    tamatea.lanes[0].playerSide = makeUnit('tawhiri_storm_kahu', 'p_kahu'); // Sky Strike 2 (100)
    tamatea = stepLaneCombat(tamatea);
    expect(tamatea.enemyHero.currentHp).toBe(3100 - Math.round(100 * 1.15) - 280);

    // RAKAUNUI: Tūmatauenga +10% ATK + 5 bonus Mana on Hero strike
    let raku = makeStage2State(
      { activeSide: 'PLAYER', maramatakaState: getMaramatakaStateForRound(7) },
      true
    );
    raku.lanes[0].playerSide = makeUnit('tu_taiaha_skirmisher', 'p_tu'); // 290 ATK
    raku = stepLaneCombat(raku);
    // 290 * 1.1 = 319 -> Hero Mana gains floor(319*50/3100)=5 from dmg (enemy) + 5 bonus on player Hero!
    expect(raku.enemyHero.currentHp).toBe(3100 - Math.round(290 * 1.1));
    expect(raku.playerHero.currentMana).toBe(5);

    // WHIRO_MOON: Whiro +15% Blight potency
    let whiroMoon = makeStage2State(
      { activeSide: 'ENEMY', maramatakaState: getMaramatakaStateForRound(9) },
      true
    );
    whiroMoon.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_imp'); // Blight 80
    whiroMoon.lanes[0].playerSide = makeUnit('tane_totara_warden', 'p_t');
    whiroMoon = stepLaneCombat(whiroMoon);
    expect(whiroMoon.lanes[0].playerSide?.activeStatuses.find((s) => s.type === 'BLIGHT')?.value).toBe(Math.round(80 * 1.15));
  });
});

describe('Pure Deck Validator (validateDeck) & 6 Stage 2 Preset Decks', () => {
  it('validates all 6 Stage 2 preset decks (5 mono + 1 Hybrid Te Pouākai)', () => {
    expect(STAGE2_PRESET_DECKS).toHaveLength(6);
    for (const preset of STAGE2_PRESET_DECKS) {
      const res = validateDeck(preset.heroId, preset.cardIds);
      expect(res.isValid, `${preset.id} errors: ${res.errors.join(', ')}`).toBe(true);
      expect(res.totalDeckCost).toBeLessThanOrEqual(res.maxDeckCost);
      expect(res.mauriPowerRating).toBeGreaterThan(0);
      expect(res.waitCurve.wait2 + res.waitCurve.wait4 + res.waitCurve.wait6).toBe(10);
    }
    // Hybrid preset includes both TAWHIRIMATEA and TANE_MAHUTA
    const hybrid = validateDeck(STAGE2_PRESET_DECKS[5].heroId, STAGE2_PRESET_DECKS[5].cardIds);
    expect(hybrid.factionBreakdown.TAWHIRIMATEA).toBeGreaterThanOrEqual(5);
    expect(hybrid.factionBreakdown.TANE_MAHUTA).toBeGreaterThanOrEqual(5);
  });

  it('enforces ONLY slot count and cost cap (Space-Limit-Only freedom for Mythics, Epics, Multi-Trait, and copies)', () => {
    // 0 cards allowed while drafting (isBattleReady: false)
    const emptyDraft = validateDeck('hero_tane_01', []);
    expect(emptyDraft.isValid).toBe(true);
    expect(emptyDraft.isBattleReady).toBe(false);

    // Exceeds unlocked slots at Account Lv 5 (max 5 slots)
    expect(
      validateDeck('hero_tane_01', STAGE2_PRESET_DECKS[0].cardIds.slice(0, 6), { accountLevel: 5 }).isValid
    ).toBe(false);

    // Exceeds Deck Cost cap
    const lowCost = validateDeck('hero_tane_01', STAGE2_PRESET_DECKS[0].cardIds, { maxDeckCost: 40 });
    expect(lowCost.isValid).toBe(false);
    expect(lowCost.errors.some((e) => e.includes('exceeds limit'))).toBe(true);

    // >2 Mythics (5★) allowed when cost & slots fit
    const threeMythics = [
      'tane_forest_taniwha',
      'whiro_rarohenga_lord',
      'tangaroa_te_parata',
      'tane_kauri_scout',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tane_tohunga_healer',
      'tane_patupaiarehe_weaver',
    ];
    expect(validateDeck('hero_tane_01', threeMythics, { maxDeckCost: 120 }).isValid).toBe(true);

    // >3 Epics (4★) allowed when cost & slots fit
    const fourEpics = [
      'tane_totara_warden',
      'tane_totara_warden',
      'tane_kereru_messenger',
      'whiro_rarohenga_reaper',
      'tane_kauri_scout',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tane_tohunga_healer',
    ];
    expect(validateDeck('hero_tane_01', fourEpics, { maxDeckCost: 120 }).isValid).toBe(true);

    // Duplicate 5★ Multi-Trait Mythics allowed when cost & slots fit
    const dupMythic = [
      'tawhiri_te_pouakai',
      'tawhiri_te_pouakai',
      'tawhiri_gale_scout',
      'tawhiri_gale_scout',
      'tawhiri_storm_kahu',
      'tawhiri_storm_kahu',
      'tawhiri_squall_weaver',
      'tawhiri_squall_weaver',
      'tawhiri_uira_striker',
      'tawhiri_uira_striker',
    ];
    const dupRes = validateDeck('hero_tawhirimatea_01', dupMythic, { maxDeckCost: 120 });
    expect(dupRes.isValid, dupRes.errors.join('; ')).toBe(true);

    // 3 copies of 2★ card allowed when cost & slots fit
    const threeCopies = [
      'tane_kauri_scout',
      'tane_kauri_scout',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tane_tohunga_healer',
      'tane_patupaiarehe_weaver',
      'tane_patupaiarehe_weaver',
      'tane_totara_warden',
    ];
    expect(validateDeck('hero_tane_01', threeCopies, { maxDeckCost: 120 }).isValid).toBe(true);

    // Also validates OwnedCardInstance[] input and scales mauriPowerRating
    const instances: OwnedCardInstance[] = STAGE2_PRESET_DECKS[0].cardIds.map((cardId, i) => ({
      instanceId: `inst_${i}`,
      cardId,
      level: 10,
      maxLevel: 10,
      xp: 0,
      isLocked: false,
      mokoTier: 'TOA',
      hasLv10Breakthrough: false,
    }));
    const instRes = validateDeck('hero_tane_01', instances, { heroLevel: 5 });
    expect(instRes.isValid).toBe(true);
    expect(instRes.mauriPowerRating).toBeGreaterThan(
      validateDeck('hero_tane_01', STAGE2_PRESET_DECKS[0].cardIds).mauriPowerRating
    );
  });
});
