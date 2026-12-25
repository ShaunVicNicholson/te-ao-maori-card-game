import { describe, expect, it } from 'vitest';
import cardsJson from '../../data/cards.json';
import {
  DEFAULT_CATALOG,
  getAtuaBaneBonusMultiplier,
  getCardDefinition,
  getMaramatakaStateForRound,
  getSweepRatio,
  getUnitActiveTraits,
  getUnitDodgeChance,
  hasEternalAnchor,
  reconcilePassiveAuras,
  sanitizeDeckName,
  stepLaneCombat,
  stepDeployUnits,
  validateDeck,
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

function makeEmptyLane(laneIndex: number): LaneState {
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

function makeBaseState(overrides: Partial<MatchState> = {}): MatchState {
  return {
    matchId: 'exp88-test',
    turnNumber: 1,
    roundNumber: 1,
    activeSide: 'PLAYER',
    activePhase: 'DEPLOY',
    terrainPersistence: 'persistent',
    rngSeed: 'exp88-seed',
    actionLog: [],
    eventLog: [],
    maramatakaState: getMaramatakaStateForRound(1),
    maramatakaPhaseShift: 0,
    playerHero: { definitionId: 'hero_tane_01', currentHp: 3000, maxHp: 3000, currentMana: 0, level: 5 },
    enemyHero: { definitionId: 'hero_whiro_01', currentHp: 3000, maxHp: 3000, currentMana: 0, level: 5 },
    lanes: [],
    playerDeck: [],
    enemyDeck: [],
    playerHand: [],
    enemyHand: [],
    enemyHandCount: 0,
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

describe('88-Card Expansion & Space-Limit-Only Deck Freedom', () => {
  it('contains exactly 88 unique Creatures (including 12 Multi-Trait and 6 Habitat Taniwha) and 25 Heroes', () => {
    expect(cardsJson.heroes).toHaveLength(25);
    expect(cardsJson.cards).toHaveLength(88);
    const ids = new Set(cardsJson.cards.map((c) => c.id));
    expect(ids.size).toBe(88);

    const multiCards = cardsJson.cards.filter((c) => c.traits.length > 1);
    expect(multiCards).toHaveLength(12);

    const taniwhaIds = [
      'tane_taniwha_awa',
      'tangaroa_taniwha_moana',
      'tangaroa_kaikaiawaro',
      'tu_horomatangi',
      'tawhiri_ngake_whataitai',
      'whiro_pekehaua',
    ];
    for (const id of taniwhaIds) {
      const c = getCardDefinition(id, DEFAULT_CATALOG);
      expect(c.bio.length).toBeGreaterThan(20);
      expect(c.reoBio.length).toBeGreaterThan(20);
      expect(c.skills.every((s) => Boolean(s.description && s.reoDescription))).toBe(true);
    }
  });

  it('allows stacking 8 Multi-Trait 5★ Legends freely when within Account slots & Deck Cost (Space-Limit-Only)', () => {
    const eightLegends = [
      'tipua_maui',
      'tawhiri_te_pouakai',
      'multi_kupe',
      'multi_hinenuitepo',
      'multi_te_hoata',
      'multi_rata',
      'multi_tawhaki',
      'multi_ranginui',
    ]; // 8 * 15 = 120 cost
    const res = validateDeck('hero_tane_01', eightLegends, { accountLevel: 50 }); // 10 slots, 142 max cost
    expect(res.isValid, res.errors.join('; ')).toBe(true);
    expect(res.isBattleReady).toBe(true);
    expect(res.totalDeckCost).toBe(120);
    expect(res.maxDeckCost).toBe(142);

    // Fails ONLY when over Deck Cost
    const tooExpensive = validateDeck('hero_tane_01', eightLegends, { maxDeckCost: 110 });
    expect(tooExpensive.isValid).toBe(false);
    expect(tooExpensive.errors).toHaveLength(1);
    expect(tooExpensive.errors[0]).toMatch(/exceeds limit/i);

    // Fails ONLY when over unlocked slots
    const tooManySlots = validateDeck('hero_tane_01', eightLegends, { accountLevel: 5, maxDeckCost: 200 });
    expect(tooManySlots.isValid).toBe(false);
    expect(tooManySlots.errors.some((e) => e.includes('unlocked slot'))).toBe(true);
  });

  it('sanitizes custom deck names with Te Reo Māori macrons and 24-char cap', () => {
    expect(sanitizeDeckName('  Ngā Kete e Toru  ', 0)).toBe('Ngā Kete e Toru');
    expect(sanitizeDeckName('   ', 2)).toBe('Deck 3');
    expect(sanitizeDeckName('A'.repeat(40), 1)).toHaveLength(24);
  });

  it('generalizes 3-Trait & 4-Trait Whakapapa conduits (top 2 board-supported secondary traits)', () => {
    const state = makeBaseState({
      lanes: [
        { ...makeEmptyLane(0), playerSide: makeUnit('multi_kupe', 'p_kupe') },
        { ...makeEmptyLane(1), playerSide: makeUnit('tawhiri_gale_scout', 'p_taw1') },
        { ...makeEmptyLane(2), playerSide: makeUnit('tawhiri_storm_kahu', 'p_taw2') },
        { ...makeEmptyLane(3), playerSide: makeUnit('tu_toa_vanguard', 'p_tu1') },
        { ...makeEmptyLane(4), playerSide: makeUnit('tu_taiaha_skirmisher', 'p_tu2') },
      ],
    });
    const active = getUnitActiveTraits(state, 'PLAYER', state.lanes[0].playerSide!, DEFAULT_CATALOG);
    expect(active).toContain('TANGAROA');
    expect(active).toContain('TAWHIRIMATEA');
    expect(active).toContain('TUMATAUENGA');

    const matarikiState = makeBaseState({
      lanes: [
        { ...makeEmptyLane(0), playerSide: makeUnit('multi_nga_matariki', 'p_mat') },
        { ...makeEmptyLane(1), playerSide: makeUnit('tangaroa_reef_runner', 'p_tan1') },
        { ...makeEmptyLane(2), playerSide: makeUnit('tangaroa_paua_diver', 'p_tan2') },
        { ...makeEmptyLane(3), playerSide: makeUnit('tawhiri_gale_scout', 'p_taw1') },
        { ...makeEmptyLane(4), playerSide: makeUnit('tawhiri_storm_kahu', 'p_taw2') },
        { ...makeEmptyLane(5), playerSide: makeUnit('whiro_shadow_imp', 'p_wh1') },
        { ...makeEmptyLane(6), playerSide: makeUnit('whiro_fallen_toa', 'p_wh2') },
      ],
    });
    const mActive = getUnitActiveTraits(matarikiState, 'PLAYER', matarikiState.lanes[0].playerSide!, DEFAULT_CATALOG);
    // Primary + max 2 supported secondary traits = 3 total
    expect(mActive).toHaveLength(3);
    expect(mActive[0]).toBe('TANE_MAHUTA');
  });

  it('Rona me te Marama shifts the Maramataka Lunar Phase and emits MARAMATAKA_SHIFTED', () => {
    const start = makeBaseState({
      playerHand: [{ cardId: 'tawhiri_rona_marama', currentWait: 0 }],
    });
    expect(start.maramatakaState?.currentPhase).toBe('HOATA');
    const after = stepDeployUnits(start, { playerDeployIndices: [0] }, DEFAULT_CATALOG);
    expect(after.maramatakaState?.currentPhase).toBe('TANGAROA_A_MUA');
    expect(after.maramatakaPhaseShift).toBe(1);
    expect(after.eventLog?.some((e) => e.type === 'MARAMATAKA_SHIFTED')).toBe(true);
  });

  it('Tamanuiterā Solar Flare damages enemies, skips Spell-Immune Tuatara, cleanses allies, and overrides Whiro terrain', () => {
    const state = makeBaseState({
      lanes: [
        {
          ...makeEmptyLane(0),
          enemySide: makeUnit('whiro_shadow_imp', 'e_imp'),
          enemyTerrain: 'WHIRO',
        },
        {
          ...makeEmptyLane(1),
          enemySide: makeUnit('tane_tuatara', 'e_tuatara'),
          enemyTerrain: 'TANE_MAHUTA',
        },
      ],
      playerHand: [{ cardId: 'tawhiri_tamanuitera', currentWait: 0 }],
    });
    // Put a cursed ally in lane 1 to verify cleanse
    state.lanes[1].playerSide = makeUnit('tane_kauri_scout', 'p_ally', {
      activeStatuses: [{ type: 'MAKUTU_SEAL', duration: 2 }],
    });
    const impHpBefore = state.lanes[0].enemySide!.currentHp;
    const tuataraHpBefore = state.lanes[1].enemySide!.currentHp;

    const after = stepDeployUnits(state, { playerDeployIndices: [0] }, DEFAULT_CATALOG);
    expect(after.lanes[0].enemySide!.currentHp).toBeLessThan(impHpBefore);
    // Tuatara is protected by Immunity / Ārai Tapu
    expect(after.lanes[1].enemySide!.currentHp).toBe(tuataraHpBefore);
    // Ally cleansed of Mākutu
    expect(after.lanes[1].playerSide!.activeStatuses.some((s) => s.type === 'MAKUTU_SEAL')).toBe(false);
    // Whiro terrain overridden by Solar Flare
    expect(after.lanes[0].enemyTerrain).toBe('TAWHIRIMATEA');
    expect(after.eventLog?.some((e) => e.type === 'SKILL_TRIGGERED' && e.payload.skillId === 'solar_flare')).toBe(true);
  });

  it('Rūaumoko Tectonic Override converts opposing lanes, and Papatūānuku Eternal Anchor blocks it', () => {
    // Without Papatūānuku -> converts enemy terrains to TUMATAUENGA
    const unguarded = makeBaseState({
      lanes: [
        { ...makeEmptyLane(0), enemyTerrain: 'TANE_MAHUTA' },
        { ...makeEmptyLane(1), enemyTerrain: 'TANGAROA' },
      ],
      playerHand: [{ cardId: 'tu_ruaumoko', currentWait: 0 }],
    });
    const afterUnguarded = stepDeployUnits(unguarded, { playerDeployIndices: [0] }, DEFAULT_CATALOG);
    expect(afterUnguarded.lanes[0].enemyTerrain).toBe('TUMATAUENGA');
    expect(afterUnguarded.lanes[1].enemyTerrain).toBe('TUMATAUENGA');

    // With Papatūānuku guarding enemy side -> Eternal Anchor blocks override!
    const guarded = makeBaseState({
      lanes: [
        { ...makeEmptyLane(0), enemySide: makeUnit('multi_papatuanuku', 'e_papa'), enemyTerrain: 'TANE_MAHUTA' },
        { ...makeEmptyLane(1), enemyTerrain: 'TANGAROA' },
      ],
      playerHand: [{ cardId: 'tu_ruaumoko', currentWait: 0 }],
    });
    expect(hasEternalAnchor(guarded, 'ENEMY', DEFAULT_CATALOG)).toBe(true);
    const afterGuarded = stepDeployUnits(guarded, { playerDeployIndices: [0] }, DEFAULT_CATALOG);
    expect(afterGuarded.lanes[0].enemyTerrain).toBe('TANE_MAHUTA');
    expect(afterGuarded.lanes[1].enemyTerrain).toBe('TANGAROA');
  });

  it('Mataora empowers Tā Moko units (+160 ATK / +200 Max HP) and Ranginui triggers Sky-Down Blessing', () => {
    const state = makeBaseState({
      lanes: [
        { ...makeEmptyLane(0), playerSide: makeUnit('multi_mataora', 'p_mata') },
        { ...makeEmptyLane(1), playerSide: makeUnit('tane_te_wananga', 'p_moko') }, // RANGATIRA moko
        { ...makeEmptyLane(2), playerSide: makeUnit('tane_kauri_scout', 'p_none') }, // NONE moko
      ],
    });
    const wanangaBaseAtk = getCardDefinition('tane_te_wananga', DEFAULT_CATALOG).baseAtk;
    const wanangaBaseHp = getCardDefinition('tane_te_wananga', DEFAULT_CATALOG).baseHp;
    const scoutBaseAtk = getCardDefinition('tane_kauri_scout', DEFAULT_CATALOG).baseAtk;

    reconcilePassiveAuras(state, DEFAULT_CATALOG);
    expect(state.lanes[1].playerSide!.currentAtk).toBe(wanangaBaseAtk + 160);
    expect(state.lanes[1].playerSide!.maxHp).toBe(wanangaBaseHp + 200);
    expect(state.lanes[2].playerSide!.currentAtk).toBe(scoutBaseAtk);

    // Ranginui Sky-Down Blessing
    const rState = makeBaseState({
      lanes: [{ ...makeEmptyLane(0), playerSide: makeUnit('tane_kauri_scout', 'p_scout') }],
      playerHand: [{ cardId: 'multi_ranginui', currentWait: 0 }],
    });
    const rAfter = stepDeployUnits(rState, { playerDeployIndices: [0] }, DEFAULT_CATALOG);
    expect(rAfter.lanes[0].playerSide!.currentAtk).toBe(scoutBaseAtk + 140);
    expect(rAfter.lanes[0].playerSide!.activeStatuses.some((s) => s.type === 'BARRIER' && s.value === 160)).toBe(true);
    expect(rAfter.lanes[1].playerSide!.activeTipuaForm).toBe('TANE_MAHUTA');
  });

  it('applies Ikatere Tide Aura, Kupe Atua Bane, and Sweep adjacent lane splash damage', () => {
    const state = makeBaseState({
      lanes: [
        {
          ...makeEmptyLane(0),
          playerSide: makeUnit('tangaroa_maki_orca', 'p_orca'),
          enemySide: makeUnit('tane_kauri_scout', 'e0'),
          playerTerrain: 'TANGAROA',
        },
        {
          ...makeEmptyLane(1),
          playerSide: makeUnit('tangaroa_ikatere', 'p_ika'),
          enemySide: makeUnit('tane_kauri_scout', 'e1'),
          playerTerrain: 'TANGAROA',
        },
      ],
    });
    // Ikatere grants +40% Dodge on Surging Tide (+10% terrain +10% Maramataka? HOATA here so 50%)
    expect(getUnitDodgeChance(state, 'PLAYER', 0, state.lanes[0].playerSide!, DEFAULT_CATALOG)).toBe(50);

    // Kupe Atua Bane vs Tangaroa = 1.3x
    const kupe = makeUnit('multi_kupe', 'p_kupe');
    expect(getAtuaBaneBonusMultiplier(kupe, getCardDefinition('tangaroa_reef_runner', DEFAULT_CATALOG), DEFAULT_CATALOG)).toBe(1.3);
    expect(getAtuaBaneBonusMultiplier(kupe, getCardDefinition('tane_kauri_scout', DEFAULT_CATALOG), DEFAULT_CATALOG)).toBe(1.0);

    // Sweep ratio on Maki Orca = 0.55
    expect(getSweepRatio(state.lanes[0].playerSide!, DEFAULT_CATALOG)).toBeCloseTo(0.55);

    const e1HpBefore = state.lanes[1].enemySide!.currentHp;
    const afterCombat = stepLaneCombat(state, DEFAULT_CATALOG);
    // e1 receives splash from Orca (lane 0) AND direct attack from Ikatere (lane 1)
    expect(afterCombat.lanes[1].enemySide === null || afterCombat.lanes[1].enemySide.currentHp < e1HpBefore).toBe(true);
    expect(afterCombat.eventLog?.some((e) => e.type === 'SKILL_TRIGGERED' && e.payload.effectType === 'SWEEP')).toBe(true);
  });
});
