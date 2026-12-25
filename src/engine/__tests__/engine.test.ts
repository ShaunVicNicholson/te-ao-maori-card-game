import { describe, expect, it } from 'vitest';
import cardsJson from '../../data/cards.json';
import {
  DEFAULT_CATALOG,
  FACTION_COUNTERS,
  MAX_LANES,
  STAGE1_CREATURE_SKILL_IDS,
  STAGE1_TANE_DECK,
  STAGE1_WHIRO_DECK,
  applyHealWithOverheal,
  applyWeroChoice,
  calculateActiveDeckMauriPower,
  computeAutoPlayActions,
  createMatch,
  deploySingleCard,
  ensureLaneExists,
  getBoardFramingMetrics,
  getCardDefinition,
  isGraveyardSealed,
  reconcilePassiveAuras,
  replayMatch,
  resolveTurn,
  resurrectFromGraveyard,
  runOpeningEnemyTurnIfNeeded,
  runPlayerCombatAndEnemyTurn,
  simulateMatch,
  stepDeployUnits,
  stepDrawAndTick,
  stepHeroPhase,
  stepLaneCombat,
  stepRestackLeft,
  stepVictoryCheck,
  validateDeck,
  type LaneUnit,
  type MatchState,
} from '../index';

function makeUnit(
  cardId: string,
  instanceId: string,
  overrides: Partial<LaneUnit> = {},
  catalog = DEFAULT_CATALOG
): LaneUnit {
  const def = getCardDefinition(cardId, catalog);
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

function makeBaseState(overrides: Partial<MatchState> = {}, laneCount = MAX_LANES): MatchState {
  const state = createMatch({
    matchId: 'test_match',
    rngSeed: 'unit-test-seed',
    playerDeck: [...STAGE1_TANE_DECK],
    enemyDeck: [...STAGE1_WHIRO_DECK],
    shuffleDecks: false,
    terrainPersistence: 'persistent',
    firstPlayer: 'PLAYER',
    enableMaramataka: false,
  });
  state.activePhase = 'DRAW_TICK';
  if (laneCount > 0) {
    ensureLaneExists(state, laneCount - 1, 'PLAYER');
    state.eventLog = [];
  }
  return {
    ...state,
    ...overrides,
  };
}

describe('Architecture & Schema Integrity', () => {
  it('enforces zero React, DOM, or Three.js imports in /src/engine/', () => {
    const engineModules = import.meta.glob('../*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const entries = Object.entries(engineModules);
    expect(entries.length).toBeGreaterThanOrEqual(7);

    const forbiddenPatterns = [
      /from\s+['"]react['"]/,
      /from\s+['"]react-dom['"]/,
      /from\s+['"]three['"]/,
      /from\s+['"]@react-three/,
      /\bwindow\./,
      /\bdocument\./,
    ];

    for (const [file, content] of entries) {
      for (const pattern of forbiddenPatterns) {
        expect(content, `Forbidden reference ${pattern} found in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('matches 25-Hero & 88-card expanded schema counts and FACTION_COUNTERS', () => {
    expect(cardsJson.heroes).toHaveLength(25);
    expect(cardsJson.heroes.slice(0, 10).map((h) => h.id)).toEqual([
      'hero_tane_01',
      'hero_whiro_01',
      'hero_tane_02',
      'hero_whiro_02',
      'hero_tangaroa_02',
      'hero_tawhirimatea_02',
      'hero_tumatauenga_02',
      'hero_tangaroa_01',
      'hero_tawhirimatea_01',
      'hero_tumatauenga_01',
    ]);
    expect(cardsJson.heroes.some((h) => h.id === 'hero_maui_01')).toBe(false);

    expect(cardsJson.cards).toHaveLength(88);
    expect(cardsJson.cards.filter((c) => c.traits.length > 1)).toHaveLength(12);
    expect(cardsJson.cards.filter((c) => c.traits.length === 1 && c.traits[0] === 'TANE_MAHUTA')).toHaveLength(17);
    expect(cardsJson.cards.filter((c) => c.traits.length === 1 && c.traits[0] === 'WHIRO')).toHaveLength(14);
    expect(cardsJson.cards.filter((c) => c.traits.length === 1 && c.traits[0] === 'TANGAROA')).toHaveLength(17);
    expect(cardsJson.cards.filter((c) => c.traits.length === 1 && c.traits[0] === 'TAWHIRIMATEA')).toHaveLength(13);
    expect(cardsJson.cards.filter((c) => c.traits.length === 1 && c.traits[0] === 'TUMATAUENGA')).toHaveLength(15);
    expect(cardsJson.cards.some((c) => c.id === 'tipua_maui' && c.traits.length === 5)).toBe(true);

    const allSkillIds = new Set(cardsJson.cards.flatMap((c) => c.skills.map((s) => s.id)));
    for (const s1Id of STAGE1_CREATURE_SKILL_IDS) {
      expect(allSkillIds.has(s1Id), `Missing Stage 1 skill ${s1Id}`).toBe(true);
    }
    expect(STAGE1_CREATURE_SKILL_IDS).toHaveLength(19);

    const lord = cardsJson.cards.find((c) => c.id === 'whiro_rarohenga_lord');
    expect(lord?.skills.some((s) => s.id === 'graveyard_seal_5star' && s.effectType === 'GRAVEYARD_SEAL' && s.unlockLevel === 10 && !s.inheritable)).toBe(true);

    const pouakai = cardsJson.cards.find((c) => c.id === 'tawhiri_te_pouakai');
    expect(pouakai?.traits).toEqual(['TAWHIRIMATEA', 'TANE_MAHUTA']);
    expect(pouakai?.multiTraitCap).toBe(1);

    expect(FACTION_COUNTERS).toEqual({
      TAWHIRIMATEA: 'TANE_MAHUTA',
      TANE_MAHUTA: 'WHIRO',
      WHIRO: 'TANGAROA',
      TANGAROA: 'TUMATAUENGA',
      TUMATAUENGA: 'TAWHIRIMATEA',
    });

    expect(validateDeck('hero_tane_01', STAGE1_TANE_DECK, { catalog: DEFAULT_CATALOG }).isValid).toBe(true);
    expect(validateDeck('hero_whiro_01', STAGE1_WHIRO_DECK, { catalog: DEFAULT_CATALOG }).isValid).toBe(true);
  });
});

describe('Strict Alternating Player-by-Player Turns (No Simultaneous Clashing)', () => {
  it('alternates activeSide PLAYER <-> ENEMY, increments turnNumber, and derives roundNumber = ceil(turnNumber/2)', () => {
    let state = createMatch({
      rngSeed: 'alt-turns',
      playerDeck: [...STAGE1_TANE_DECK],
      enemyDeck: [...STAGE1_WHIRO_DECK],
      shuffleDecks: false,
      firstPlayer: 'PLAYER',
    });
    expect(state.turnNumber).toBe(1);
    expect(state.roundNumber).toBe(1);
    expect(state.activeSide).toBe('PLAYER');

    state = applyWeroChoice(state, { type: 'FIERCE_CHALLENGE' });

    // Turn 1: PLAYER
    state = resolveTurn(state, { playerDeployIndices: [] });
    expect(state.turnNumber).toBe(2);
    expect(state.roundNumber).toBe(1);
    expect(state.activeSide).toBe('ENEMY');

    // Turn 2: ENEMY
    state = resolveTurn(state, { enemyDeployIndices: [] });
    expect(state.turnNumber).toBe(3);
    expect(state.roundNumber).toBe(2);
    expect(state.activeSide).toBe('PLAYER');

    // Turn 3: PLAYER
    state = resolveTurn(state, { playerDeployIndices: [] });
    expect(state.turnNumber).toBe(4);
    expect(state.roundNumber).toBe(2);
    expect(state.activeSide).toBe('ENEMY');
  });

  it('prevents Defender from drawing, ticking timers, deploying, or attacking during Attacker turn', () => {
    let state = makeBaseState({
      activeSide: 'PLAYER',
      turnNumber: 1,
      playerHand: [{ cardId: 'tane_kauri_scout', currentWait: 1 }],
      enemyHand: [{ cardId: 'whiro_shadow_imp', currentWait: 2 }],
      playerDeck: ['tane_ngahere_runner'],
      enemyDeck: ['whiro_fallen_toa'],
    });
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_u_1');
    state.lanes[0].enemySide = makeUnit('whiro_fallen_toa', 'e_u_1');

    // Step 2: ONLY PLAYER draws and ticks
    state = stepDrawAndTick(state);
    expect(state.playerHand).toHaveLength(2);
    expect(state.playerHand[0].currentWait).toBe(0);
    expect(state.enemyHand).toHaveLength(1);
    expect(state.enemyHand[0].currentWait).toBe(2); // Defender hand timer untouched!

    // Step 5: ONLY PLAYER attacks; Defender takes damage but does NOT strike back
    state = stepLaneCombat(state);
    const attacks = state.eventLog?.filter((e) => e.type === 'ATTACK_RESOLVED') ?? [];
    expect(attacks).toHaveLength(1);
    expect(attacks[0].payload.attackerSide).toBe('PLAYER');
    expect(attacks[0].payload.isCounterMatchup).toBe(true);
    expect(attacks[0].payload.damage).toBe(Math.round(180 * 1.2)); // 216
    expect(state.lanes[0].playerSide?.currentHp).toBe(650); // Zero damage taken on own turn!
    expect(state.lanes[0].enemySide?.currentHp).toBe(460 - 216);
  });

  it('restacks ONLY activeSide and preserves Defender lane positions', () => {
    const state = makeBaseState({ activeSide: 'PLAYER', terrainPersistence: 'card-linked' });
    state.lanes[0].playerSide = null;
    state.lanes[1].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    state.lanes[1].playerTerrain = 'TANE_MAHUTA';
    // Defender has a gap in Lane 0 that MUST NOT collapse during PLAYER's turn
    state.lanes[0].enemySide = null;
    state.lanes[2].enemySide = makeUnit('whiro_shadow_imp', 'e_1');
    state.lanes[2].enemyTerrain = 'WHIRO';

    const next = stepRestackLeft(state);
    expect(next.lanes[0].playerSide?.instanceId).toBe('p_1');
    expect(next.lanes[0].playerTerrain).toBe('TANE_MAHUTA');
    expect(next.lanes[2].enemySide?.instanceId).toBe('e_1');
    expect(next.lanes[2].enemyTerrain).toBe('WHIRO');
  });

  it('keeps lane terrains anchored in "persistent" mode on Restack Left', () => {
    const state = makeBaseState({ activeSide: 'PLAYER', terrainPersistence: 'persistent' });
    state.lanes[0].playerSide = null;
    state.lanes[0].playerTerrain = 'WHIRO';
    state.lanes[1].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    state.lanes[1].playerTerrain = 'TANE_MAHUTA';

    const next = stepRestackLeft(state);
    expect(next.lanes[0].playerSide?.instanceId).toBe('p_1');
    expect(next.lanes[0].playerTerrain).toBe('WHIRO');
    expect(next.lanes[1].playerTerrain).toBe('TANE_MAHUTA');
  });
});

describe('Wero Opening Phase & Wait-Timer Countdowns', () => {
  it('supports Measured Response and Fierce Challenge', () => {
    let mState = createMatch({
      rngSeed: 'wero-m',
      playerDeck: ['tane_kauri_scout', 'tane_ngahere_runner', 'tane_tohunga_healer', 'tane_totara_warden'],
      enemyDeck: ['whiro_shadow_imp', 'whiro_fallen_toa', 'whiro_curse_weaver', 'whiro_hex_tohunga'],
      shuffleDecks: false,
      firstPlayer: 'ENEMY',
    });
    expect(mState.playerHand).toHaveLength(3);
    expect(mState.enemyHand).toHaveLength(3);
    mState = applyWeroChoice(mState, { type: 'MEASURED_RESPONSE', handIndex: 0 });
    expect(mState.playerHand[0].currentWait).toBe(1);

    let fState = createMatch({
      rngSeed: 'wero-f',
      playerDeck: [...STAGE1_TANE_DECK],
      enemyDeck: [...STAGE1_WHIRO_DECK],
      shuffleDecks: false,
      firstPlayer: 'PLAYER',
    });
    fState = applyWeroChoice(fState, { type: 'FIERCE_CHALLENGE' });
    expect(fState.enemyHero.currentMana).toBe(25);
    expect(fState.lanes[0].enemyTerrain).toBe('WHIRO');
  });

  it('enforces Hand cap of 5 without milling/burning cards', () => {
    let state = makeBaseState({
      activeSide: 'PLAYER',
      playerHand: [
        { cardId: 'tane_kauri_scout', currentWait: 2 },
        { cardId: 'tane_tohunga_healer', currentWait: 4 },
        { cardId: 'tane_forest_taniwha', currentWait: 6 },
        { cardId: 'tane_ngahere_runner', currentWait: 2 },
        { cardId: 'tane_totara_warden', currentWait: 4 },
      ],
      playerDeck: ['tane_patupaiarehe_weaver'],
    });
    state = stepDrawAndTick(state);
    expect(state.playerHand).toHaveLength(5);
    expect(state.playerDeck).toEqual(['tane_patupaiarehe_weaver']);
    expect(state.playerHand.map((c) => c.currentWait)).toEqual([1, 3, 5, 1, 3]);
  });
});

describe('Hero 100-Mana Skills & 5-Tier Whakapapa (2, 4, 6, 8, 10)', () => {
  it('fires leaf_bloom (Te Wao Nui) at 100 Mana and converts Lane 1 to Ngahere Canopy', () => {
    let state = makeBaseState({ activeSide: 'PLAYER', turnNumber: 3 });
    state.playerHero.currentMana = 100;
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1', { currentHp: 100 });
    state.lanes[0].enemyTerrain = 'WHIRO';

    state = stepHeroPhase(state);
    expect(state.playerHero.currentMana).toBe(0);
    expect(state.lanes[0].playerSide!.currentHp).toBe(550);
    expect(state.lanes[0].playerTerrain).toBe('TANE_MAHUTA');
    expect(state.lanes[0].enemyTerrain).toBe('TANE_MAHUTA');
    expect(state.eventLog?.some((e) => e.type === 'HERO_SKILL_FIRED' && e.payload.skillId === 'leaf_bloom')).toBe(true);
  });

  it('fires rarohenga_curse (Te Pōuri) at 100 Mana and silences all enemies', () => {
    let state = makeBaseState({ activeSide: 'ENEMY', turnNumber: 4 });
    state.enemyHero.currentMana = 100;
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    state.lanes[1].playerSide = makeUnit('tane_ngahere_runner', 'p_2');

    state = stepHeroPhase(state);
    expect(state.enemyHero.currentMana).toBe(0);
    expect(state.lanes[0].enemyTerrain).toBe('WHIRO');
    expect(state.lanes[0].playerSide!.activeStatuses.some((s) => s.type === 'MAKUTU_SEAL')).toBe(true);
    expect(state.lanes[1].playerSide!.activeStatuses.some((s) => s.type === 'MAKUTU_SEAL')).toBe(true);
    expect(state.eventLog?.some((e) => e.type === 'HERO_SKILL_FIRED' && e.payload.skillId === 'rarohenga_curse')).toBe(true);
  });

  it('fires ALL 5 Tāne Whakapapa tiers (2, 4, 6, 8, 10) in Step 4', () => {
    // Tier 2: Ngahere Vitality (Heal 180 lowest-HP ally)
    let wp2 = makeBaseState({ activeSide: 'PLAYER' });
    wp2.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1', { currentHp: 200 });
    wp2.lanes[1].playerSide = makeUnit('tane_ngahere_runner', 'p_2');
    wp2 = stepHeroPhase(wp2);
    expect(wp2.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 2)).toBe(true);
    expect(wp2.lanes[0].playerSide!.currentHp).toBe(380);

    // Tier 4: Canopy Shield (220 Barrier all allies)
    let wp4 = makeBaseState({ activeSide: 'PLAYER' });
    for (let i = 0; i < 4; i++) wp4.lanes[i].playerSide = makeUnit('tane_kauri_scout', `p4_${i}`);
    wp4 = stepHeroPhase(wp4);
    expect(wp4.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 4)).toBe(true);
    expect(wp4.lanes[0].playerSide!.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(220);
    expect(wp4.lanes[3].playerSide!.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(220);

    // Tier 6: Whakanoa Dawn (Cleanse all Mākutu & negative debuffs from all allies)
    let wp6 = makeBaseState({ activeSide: 'PLAYER' });
    for (let i = 0; i < 6; i++) {
      wp6.lanes[i].playerSide = makeUnit('tane_kauri_scout', `p6_${i}`, {
        activeStatuses: [{ type: 'MAKUTU_BACKLASH', duration: 2, value: 220 }],
      });
    }
    wp6 = stepHeroPhase(wp6);
    expect(wp6.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 6)).toBe(true);
    expect(wp6.lanes[0].playerSide!.activeStatuses.some((s) => s.type === 'MAKUTU_BACKLASH')).toBe(false);
    expect(wp6.lanes[5].playerSide!.activeStatuses.some((s) => s.type === 'MAKUTU_BACKLASH')).toBe(false);

    // Tier 8: Tōtara Surge (+250 ATK all allies)
    let wp8 = makeBaseState({ activeSide: 'PLAYER' });
    for (let i = 0; i < 8; i++) wp8.lanes[i].playerSide = makeUnit('tane_kauri_scout', `p8_${i}`);
    wp8 = stepHeroPhase(wp8);
    expect(wp8.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 8)).toBe(true);
    expect(wp8.lanes[0].playerSide!.currentAtk).toBe(180 + 250);
    expect(wp8.lanes[7].playerSide!.currentAtk).toBe(180 + 250);

    // Tier 10: Te Wao Nui Ascension (Heal 800 + 600 Barrier all allies)
    let wp10 = makeBaseState({ activeSide: 'PLAYER' });
    for (let i = 0; i < 10; i++) {
      wp10.lanes[i].playerSide = makeUnit('tane_kauri_scout', `p10_${i}`, { currentHp: 100 });
    }
    wp10 = stepHeroPhase(wp10);
    expect(wp10.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 10)).toBe(true);
    expect(wp10.lanes[0].playerSide!.currentHp).toBe(650);
    expect(wp10.lanes[9].playerSide!.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBeGreaterThanOrEqual(600);
  });

  it('fires ALL 5 Whiro Whakapapa tiers (2, 4, 6, 8, 10) in Step 4', () => {
    // Tier 2: Shadow Siphon
    let wp2 = makeBaseState({ activeSide: 'ENEMY' });
    wp2.enemyHero.currentHp = 2800;
    wp2.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    wp2.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_1');
    wp2.lanes[1].enemySide = makeUnit('whiro_fallen_toa', 'e_2');
    wp2 = stepHeroPhase(wp2);
    expect(wp2.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 2)).toBe(true);
    expect(wp2.lanes[0].playerSide!.currentHp).toBe(650 - Math.round(120 * 1.15));
    expect(wp2.enemyHero.currentHp).toBe(2800 + Math.round(120 * 1.15));

    // Tier 4: Rarohenga Hex (Backlash 220 all enemies)
    let wp4 = makeBaseState({ activeSide: 'ENEMY' });
    wp4.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    for (let i = 0; i < 4; i++) wp4.lanes[i].enemySide = makeUnit('whiro_shadow_imp', `e4_${i}`);
    wp4 = stepHeroPhase(wp4);
    expect(wp4.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 4)).toBe(true);
    expect(wp4.lanes[0].playerSide!.activeStatuses.find((s) => s.type === 'MAKUTU_BACKLASH')?.value).toBe(220);

    // Tier 6: Abyssal Blight (Blight 240 all enemies)
    let wp6 = makeBaseState({ activeSide: 'ENEMY' });
    wp6.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    for (let i = 0; i < 6; i++) wp6.lanes[i].enemySide = makeUnit('whiro_shadow_imp', `e6_${i}`);
    wp6 = stepHeroPhase(wp6);
    expect(wp6.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 6)).toBe(true);
    expect(wp6.lanes[0].playerSide!.activeStatuses.find((s) => s.type === 'BLIGHT')?.value).toBe(240);

    // Tier 8: Call of Te Pō (Revive 1 from Friendly Graveyard onto open lane)
    let wp8 = makeBaseState({ activeSide: 'ENEMY', enemyGraveyard: ['whiro_fallen_toa'] });
    for (let i = 0; i < 8; i++) wp8.lanes[i].enemySide = makeUnit('whiro_shadow_imp', `e8_${i}`);
    wp8 = stepHeroPhase(wp8);
    expect(wp8.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 8)).toBe(true);
    expect(wp8.enemyGraveyard).toHaveLength(0);
    expect(wp8.lanes[8].enemySide?.cardId).toBe('whiro_fallen_toa');

    // Tier 10: Rarohenga Eclipse (Drain 500 all enemies + Seal Enemy Graveyard 2 turns)
    let wp10 = makeBaseState({ activeSide: 'ENEMY' });
    wp10.lanes[0].playerSide = makeUnit('tane_totara_warden', 'p_1');
    for (let i = 0; i < 10; i++) wp10.lanes[i].enemySide = makeUnit('whiro_shadow_imp', `e10_${i}`);
    wp10 = stepHeroPhase(wp10);
    expect(wp10.eventLog?.some((e) => e.type === 'WHAKAPAPA_TRIGGERED' && e.payload.tier === 10)).toBe(true);
    expect(wp10.lanes[0].playerSide!.currentHp).toBe(1150 - Math.round(500 * 1.15));
    expect(wp10.playerGraveyardSealedTurns).toBe(2);
  });
});

describe('All 18 Stage 1 Creature Skills (Zero Stubs)', () => {
  it('root_barrier_2, root_barrier_8, hasten_roots_1, and Instant Terrain Override', () => {
    let state = makeBaseState({
      activeSide: 'PLAYER',
      playerHand: [
        { cardId: 'tane_kauri_scout', currentWait: 0 }, // root_barrier_2
        { cardId: 'tane_forest_taniwha', currentWait: 0 }, // root_barrier_8
        { cardId: 'tane_ngahere_runner', currentWait: 0 }, // hasten_roots_1
        { cardId: 'tane_totara_warden', currentWait: 4 },
      ],
    });
    state.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_1');
    state.lanes[0].enemyTerrain = 'WHIRO';

    state = stepDeployUnits(state, { playerDeployIndices: [0, 1, 2] });
    // Instant Terrain Override fired on Lane 0
    expect(state.lanes[0].enemyTerrain).toBe('TANE_MAHUTA');
    expect(state.eventLog?.some((e) => e.type === 'TERRAIN_OVERRIDDEN')).toBe(true);
    // root_barrier_2 (150) overridden/upgraded by root_barrier_8 (600) to ALL_ALLIES
    expect(state.lanes[0].playerSide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(600);
    expect(state.lanes[1].playerSide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(600);
    // hasten_roots_1 reduced remaining card wait 4 -> 3
    expect(state.playerHand[0].currentWait).toBe(3);
  });

  it('whakanoa_purify_1 cleanses Mākutu: Backlash BEFORE combat backlash triggers; ngahere_mend_4 heals at round end', () => {
    let state = makeBaseState({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tane_tohunga_healer', 'p_healer'); // whakanoa_purify_1 + ngahere_mend_4
    state.lanes[1].playerSide = makeUnit('tane_ngahere_runner', 'p_runner', {
      currentHp: 200,
      activeStatuses: [{ type: 'MAKUTU_BACKLASH', duration: 2, value: 240 }],
    });
    state.lanes[1].enemySide = makeUnit('whiro_shadow_imp', 'e_imp');

    state = stepLaneCombat(state);
    expect(state.eventLog?.some((e) => e.type === 'STATUS_CLEANSED' && e.payload.targetInstanceId === 'p_runner')).toBe(true);
    expect(state.lanes[1].playerSide?.currentAtk).toBe(240); // No backlash ATK loss!

    // Step 6 runs activeSide ROUND_END skill ngahere_mend_4 (+200 HP)
    state = stepVictoryCheck(state);
    expect(state.lanes[1].playerSide?.currentHp).toBe(400);
  });

  it('patupaiarehe_aura_4 buffs adjacent Tāne allies (+140 ATK/Max HP) and suppresses under silence', () => {
    const state = makeBaseState();
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_scout');
    state.lanes[1].playerSide = makeUnit('tane_patupaiarehe_weaver', 'p_weaver');
    reconcilePassiveAuras(state, DEFAULT_CATALOG);
    expect(state.lanes[0].playerSide?.currentAtk).toBe(320);
    expect(state.lanes[0].playerSide?.maxHp).toBe(790);

    state.lanes[0].playerSide!.activeStatuses.push({ type: 'MAKUTU_SEAL', duration: 2 });
    reconcilePassiveAuras(state, DEFAULT_CATALOG);
    expect(state.lanes[0].playerSide?.currentAtk).toBe(180);
  });

  it('stoneskin_6 reduces physical damage by 240, whakanoa_aura cleanses at round end, and overheal_canopy converts excess heal', () => {
    // Stoneskin defends during ENEMY's attack turn
    let state = makeBaseState({ activeSide: 'ENEMY' });
    state.lanes[0].playerSide = makeUnit('tane_totara_warden', 'p_warden'); // stoneskin_6 (240)
    state.lanes[0].enemySide = makeUnit('whiro_fallen_toa', 'e_toa'); // 300 * 0.85 = 255
    state = stepLaneCombat(state);
    expect(state.lanes[0].playerSide?.currentHp).toBe(1150 - (255 - 240)); // 1135

    // whakanoa_aura cleanses at PLAYER's Step 6 ROUND_END
    let cleanseState = makeBaseState({ activeSide: 'PLAYER' });
    cleanseState.lanes[0].playerSide = makeUnit('tane_totara_warden', 'p_warden');
    cleanseState.lanes[1].playerSide = makeUnit('tane_kauri_scout', 'p_scout', {
      activeStatuses: [{ type: 'MAKUTU_SEAL', duration: 2 }],
    });
    cleanseState = stepVictoryCheck(cleanseState);
    expect(cleanseState.lanes[1].playerSide?.activeStatuses.some((s) => s.type === 'MAKUTU_SEAL')).toBe(false);

    // overheal_canopy converts 100% excess healing into Barrier capped at 40% Max HP
    const ohState = makeBaseState();
    ohState.lanes[0].playerSide = makeUnit('tane_totara_warden', 'p_warden');
    ohState.lanes[1].playerSide = makeUnit('tane_forest_taniwha', 'p_taniwha');
    const res = applyHealWithOverheal(ohState, 'PLAYER', 0, ohState.lanes[0].playerSide!, 600, DEFAULT_CATALOG);
    expect(res.barrierGained).toBe(Math.round(1150 * 0.4));
  });

  it('blight_2, mana_surge_2, makutu_backlash_4, blight_4, makutu_backlash_8, rarohenga_drain_6', () => {
    let state = makeBaseState({ activeSide: 'ENEMY' });
    state.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_imp'); // blight_2
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p_1');
    state.lanes[1].enemySide = makeUnit('whiro_fallen_toa', 'e_toa'); // mana_surge_2 (+6)
    state.lanes[2].enemySide = makeUnit('whiro_curse_weaver', 'e_cw'); // makutu_backlash_4 + blight_4
    state.lanes[2].playerSide = makeUnit('tane_totara_warden', 'p_2');
    state.lanes[3].enemySide = makeUnit('whiro_ngarara_stalker', 'e_ns', { currentHp: 600 }); // rarohenga_drain_6
    state.lanes[3].playerSide = makeUnit('tane_kauri_scout', 'p_3', {
      activeStatuses: [{ type: 'BARRIER', duration: 99, value: 300 }],
    });
    state.lanes[4].enemySide = makeUnit('whiro_rarohenga_lord', 'e_lord'); // makutu_backlash_8
    state.lanes[4].playerSide = makeUnit('tane_forest_taniwha', 'p_4');

    state = stepLaneCombat(state);
    // blight_2
    expect(state.lanes[0].playerSide?.activeStatuses.find((s) => s.type === 'BLIGHT')?.value).toBe(80);
    // mana_surge_2
    expect(state.enemyHero.currentMana).toBeGreaterThanOrEqual(6);
    // makutu_backlash_8 (480) upgrades all enemies
    expect(state.lanes[4].playerSide?.activeStatuses.find((s) => s.type === 'MAKUTU_BACKLASH')?.value).toBe(480);
    // rarohenga_drain_6 bypassed the 300 Barrier and healed Ngārara Stalker
    expect(state.lanes[3].playerSide!.currentHp).toBeLessThan(650);
    expect(state.lanes[3].enemySide!.currentHp).toBeGreaterThan(600);

    // blight_4 triggers on Enemy's Step 6 ROUND_END
    state = stepVictoryCheck(state);
    expect(state.lanes[2].playerSide?.activeStatuses.find((s) => s.type === 'BLIGHT')?.value).toBe(160);
  });

  it('makutu_silence_1 and makutu_locked_lane_1 apply silence, -20% entry HP, and +1 Wait penalty', () => {
    let state = makeBaseState({
      activeSide: 'ENEMY',
      enemyHand: [{ cardId: 'whiro_hex_tohunga', currentWait: 0 }],
      playerHand: [
        { cardId: 'tane_kauri_scout', currentWait: 0 },
        { cardId: 'tane_forest_taniwha', currentWait: 3 },
      ],
    });
    state.lanes[0].playerSide = makeUnit('tane_ngahere_runner', 'p_runner');

    state = stepDeployUnits(state, { enemyDeployIndices: [0] });
    expect(state.lanes[0].playerSide?.activeStatuses.some((s) => s.type === 'MAKUTU_SEAL')).toBe(true);
    expect(state.lanes[0].playerLaneStatuses).toHaveLength(1);

    // Now switch to PLAYER turn and deploy Kauri Scout into the locked lane
    state.activeSide = 'PLAYER';
    state.activePhase = 'DEPLOY';
    state.lanes[0].playerSide = null;
    state = stepDeployUnits(state, { playerDeployIndices: [0] });
    expect(state.lanes[0].playerSide?.currentHp).toBe(Math.round(650 * 0.8)); // 520
    expect(state.playerHand[0].currentWait).toBe(4); // 3 -> 4 penalty
  });

  it('revive_1 revives Defender once at 50% HP and hasRevived prevents infinite loops', () => {
    let state = makeBaseState({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tane_forest_taniwha', 'p_taniwha');
    state.lanes[0].enemySide = makeUnit('whiro_ngarara_stalker', 'e_stalker', {
      currentHp: 10,
      hasRevived: false,
    });

    // First death on PLAYER's attack: revives cleanly at exact 510 HP (since Defender does NOT attack back!)
    state = stepLaneCombat(state);
    expect(state.lanes[0].enemySide?.hasRevived).toBe(true);
    expect(state.lanes[0].enemySide?.currentHp).toBe(Math.round(1020 * 0.5)); // 510
    expect(state.enemyGraveyard).not.toContain('whiro_ngarara_stalker');

    // Second death: must NOT revive again
    state.lanes[0].enemySide!.currentHp = 10;
    state = stepLaneCombat(state);
    expect(state.lanes[0].enemySide).toBeNull();
    expect(state.enemyGraveyard).toContain('whiro_ngarara_stalker');
  });
});

describe('Sequential Event-Queue Playback, Sudden Death & Deterministic Replay', () => {
  it('emits ordered per-event playback steps for alternating Enemy & Player turns', () => {
    let state = createMatch({
      rngSeed: 'seq-playback-01',
      playerDeck: ['tane_kauri_scout', 'tane_ngahere_runner', 'tane_tohunga_healer', 'tane_totara_warden'],
      enemyDeck: ['whiro_shadow_imp', 'whiro_fallen_toa', 'whiro_curse_weaver', 'whiro_hex_tohunga'],
      shuffleDecks: false,
      firstPlayer: 'ENEMY',
    });

    state = applyWeroChoice(state, { type: 'MEASURED_RESPONSE', handIndex: 0 });
    const opening = runOpeningEnemyTurnIfNeeded(state);
    expect(opening.finalState.activeSide).toBe('PLAYER');
    expect(opening.finalState.activePhase).toBe('DEPLOY');
    expect(opening.finalState.turnNumber).toBe(2);

    const deployed = deploySingleCard(opening.finalState, 'PLAYER', 0);
    const turnResult = runPlayerCombatAndEnemyTurn(deployed.state);
    expect(turnResult.steps.length).toBeGreaterThan(0);
    expect(turnResult.steps.some((s) => s.label === 'ENEMY_TURN_START')).toBe(true);
    expect(turnResult.finalState.activeSide).toBe('PLAYER');
    expect(turnResult.finalState.turnNumber).toBe(4);
  });

  it('applies Sudden Death fatigue at end of Round 20 and hard-resolves at Round 30', () => {
    let state = makeBaseState({ activeSide: 'ENEMY', turnNumber: 40, roundNumber: 20 });
    state = stepVictoryCheck(state);
    expect(state.playerHero.currentHp).toBe(3000 - Math.round(3000 * 0.05));
    expect(state.enemyHero.currentHp).toBe(3100 - Math.round(3100 * 0.05));

    let r30 = makeBaseState({ activeSide: 'ENEMY', turnNumber: 60, roundNumber: 30 });
    r30.playerHero.currentHp = 2400; // 80%
    r30.enemyHero.currentHp = 2170; // 70%
    r30 = stepVictoryCheck(r30);
    expect(r30.winner).toBe('PLAYER');
    expect(r30.endReason).toBe('SUDDEN_DEATH_TIMEOUT');
  });

  it('simulates full alternating matches and replays identically from rngSeed + actionLog', () => {
    for (const terrainPersistence of ['persistent', 'card-linked'] as const) {
      const config = {
        matchId: `replay_${terrainPersistence}`,
        rngSeed: `matariki-alt-${terrainPersistence}`,
        terrainPersistence,
        playerDeck: [...STAGE1_TANE_DECK],
        enemyDeck: [...STAGE1_WHIRO_DECK],
      };

      const run1 = simulateMatch(config);
      const run2 = simulateMatch(config);
      expect(['PLAYER', 'ENEMY', 'DRAW']).toContain(run1.winner);
      expect(run1.state).toEqual(run2.state);

      const replayed = replayMatch(config, run1.state.actionLog ?? []);
      expect(replayed).toEqual(run1.state);
    }
  });
});

describe('Dynamic On-Deploy Lane Creation (0 → 10 Lanes, LANE_CREATED & LANES_COLLAPSED)', () => {
  it('starts with 0 empty lanes, manifests Lane 0 on Fierce Challenge, grows 0→10 on deploy, and collapses trailing lanes', () => {
    const start = createMatch({
      rngSeed: 'dyn-lanes-01',
      playerDeck: [...STAGE1_TANE_DECK],
      enemyDeck: [...STAGE1_WHIRO_DECK],
      shuffleDecks: false,
      firstPlayer: 'PLAYER',
    });
    expect(start.lanes).toHaveLength(0);

    // Wero Fierce Challenge manifests Lane 0 (index 0)
    const afterFierce = applyWeroChoice(start, { type: 'FIERCE_CHALLENGE' });
    expect(afterFierce.lanes).toHaveLength(1);
    expect(afterFierce.lanes[0].enemyTerrain).toBe('WHIRO');
    expect(afterFierce.eventLog?.some((e) => e.type === 'LANE_CREATED' && e.payload.laneIndex === 0)).toBe(true);

    // Full 0 → 10 dynamic deployment
    let state = makeBaseState(
      {
        activeSide: 'PLAYER',
        terrainPersistence: 'card-linked',
        playerHand: STAGE1_TANE_DECK.slice(0, 5).map((cardId) => ({ cardId, currentWait: 0 })),
      },
      0
    );
    expect(state.lanes).toHaveLength(0);

    state = stepDeployUnits(state, { playerDeployIndices: [0, 1, 2, 3, 4] });
    expect(state.lanes).toHaveLength(5);
    state.activePhase = 'DEPLOY';
    state.playerHand = STAGE1_TANE_DECK.slice(5, 10).map((cardId) => ({ cardId, currentWait: 0 }));
    state = stepDeployUnits(state, { playerDeployIndices: [0, 1, 2, 3, 4] });
    expect(state.lanes).toHaveLength(10);
    expect(state.eventLog?.filter((e) => e.type === 'LANE_CREATED')).toHaveLength(10);
    expect(state.lanes[0].playerSide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(600);
    expect(state.lanes[9].playerSide?.activeStatuses.find((s) => s.type === 'BARRIER')?.value).toBe(600);

    // Remove 7 units in Lanes 3..9 and Restack Left -> trailing empty lanes collapse cleanly to 3!
    for (let i = 3; i < 10; i++) {
      state.lanes[i].playerSide = null;
      state.lanes[i].playerTerrain = 'NEUTRAL';
    }
    const collapsed = stepRestackLeft(state);
    expect(collapsed.lanes).toHaveLength(3);
    expect(
      collapsed.eventLog?.some((e) => e.type === 'LANES_COLLAPSED' && e.payload.newLaneCount === 3)
    ).toBe(true);
  });

  it('restacks units left from Lanes 6–9 in both persistent and card-linked modes without moving Defender', () => {
    // Card-linked mode
    const linked = makeBaseState({ activeSide: 'PLAYER', terrainPersistence: 'card-linked' });
    linked.lanes[7].playerSide = makeUnit('tane_kauri_scout', 'p_7');
    linked.lanes[7].playerTerrain = 'TANE_MAHUTA';
    linked.lanes[9].playerSide = makeUnit('tane_totara_warden', 'p_9');
    linked.lanes[9].playerTerrain = 'TANE_MAHUTA';
    linked.lanes[8].enemySide = makeUnit('whiro_shadow_imp', 'e_8');
    linked.lanes[8].enemyTerrain = 'WHIRO';

    const afterLinked = stepRestackLeft(linked);
    expect(afterLinked.lanes[0].playerSide?.instanceId).toBe('p_7');
    expect(afterLinked.lanes[0].playerTerrain).toBe('TANE_MAHUTA');
    expect(afterLinked.lanes[1].playerSide?.instanceId).toBe('p_9');
    expect(afterLinked.lanes[1].playerTerrain).toBe('TANE_MAHUTA');
    expect(afterLinked.lanes[7].playerTerrain).toBe('NEUTRAL');
    // Lane 9 became empty on both sides in card-linked mode -> collapsed cleanly!
    expect(afterLinked.lanes).toHaveLength(9);
    expect(afterLinked.lanes[9]).toBeUndefined();
    // Defender untouched in Lane 8
    expect(afterLinked.lanes[8].enemySide?.instanceId).toBe('e_8');
    expect(afterLinked.lanes[8].enemyTerrain).toBe('WHIRO');

    // Persistent mode
    const persistent = makeBaseState({ activeSide: 'PLAYER', terrainPersistence: 'persistent' });
    persistent.lanes[8].playerSide = makeUnit('tane_kauri_scout', 'p_8');
    persistent.lanes[8].playerTerrain = 'TANE_MAHUTA';
    const afterPersistent = stepRestackLeft(persistent);
    expect(afterPersistent.lanes[0].playerSide?.instanceId).toBe('p_8');
    expect(afterPersistent.lanes[8].playerTerrain).toBe('TANE_MAHUTA');
  });

  it('resolves combat, Patupaiarehe Aura, Whakanoa Purify, and ALL_ENEMIES Backlash across Lanes 6–9', () => {
    let state = makeBaseState({ activeSide: 'PLAYER' });
    state.lanes[7].playerSide = makeUnit('tane_tohunga_healer', 'p_healer_7');
    state.lanes[8].playerSide = makeUnit('tane_kauri_scout', 'p_scout_8', {
      activeStatuses: [{ type: 'MAKUTU_BACKLASH', duration: 2, value: 240 }],
    });
    state.lanes[9].playerSide = makeUnit('tane_patupaiarehe_weaver', 'p_weaver_9');
    state.lanes[8].enemySide = makeUnit('whiro_shadow_imp', 'e_8');
    state.lanes[9].enemySide = makeUnit('whiro_rarohenga_lord', 'e_9');

    reconcilePassiveAuras(state, DEFAULT_CATALOG);
    // Patupaiarehe Aura in Lane 9 buffed adjacent ally in Lane 8 (+140 ATK/Max HP)
    expect(state.lanes[8].playerSide?.currentAtk).toBe(320);
    expect(state.lanes[8].playerSide?.maxHp).toBe(790);

    // Step 5 cleanses Lane 8 Mākutu before attacking AND resolves attacks on Lanes 7, 8, and 9
    state = stepLaneCombat(state);
    expect(state.lanes[8].playerSide?.currentAtk).toBe(320); // Backlash cleansed!
    const attacks = state.eventLog?.filter((e) => e.type === 'ATTACK_RESOLVED') ?? [];
    expect(attacks.map((a) => a.payload.laneIndex)).toEqual([7, 8, 9]);

    // Enemy turn: Lord of Rarohenga in Lane 9 hits ALL_ENEMIES (Lanes 7, 8, 9) with makutu_backlash_8
    state.activeSide = 'ENEMY';
    state = stepLaneCombat(state);
    expect(state.lanes[7].playerSide?.activeStatuses.find((s) => s.type === 'MAKUTU_BACKLASH')?.value).toBe(480);
    expect(state.lanes[8].playerSide?.activeStatuses.find((s) => s.type === 'MAKUTU_BACKLASH')?.value).toBe(480);
    expect(state.lanes[9].playerSide?.activeStatuses.find((s) => s.type === 'MAKUTU_BACKLASH')?.value).toBe(480);
  });
});

describe('Graveyard Resurrection & 5-Star Anti-Resurrection (GRAVEYARD_SEAL / DISPOSAL / EXILE_GRAVEYARD)', () => {
  it('resurrects fallen units from Graveyard to Battlefield (Revive) and to Hand (Karanga Wairua highest-ATK, -1 Wait)', () => {
    const state = makeBaseState({
      activeSide: 'PLAYER',
      playerHand: [],
      playerGraveyard: ['tane_kauri_scout', 'tane_forest_taniwha'],
    });

    // Karanga Wairua pulls highest-ATK fallen ally (Great Forest Taniwha) to Hand with -1 Wait (6 -> 5)
    const handRes = resurrectFromGraveyard(state, 'PLAYER', {
      destination: 'HAND',
      selection: 'HIGHEST_ATK',
      waitReduction: 1,
    });
    expect(handRes?.cardId).toBe('tane_forest_taniwha');
    expect(handRes?.destination).toBe('HAND');
    expect(state.playerHand[0]).toEqual({ cardId: 'tane_forest_taniwha', currentWait: 5 });
    expect(state.playerGraveyard).toEqual(['tane_kauri_scout']);
    expect(
      state.eventLog?.some(
        (e) => e.type === 'UNIT_RESURRECTED' && e.payload.cardId === 'tane_forest_taniwha' && e.payload.destination === 'HAND'
      )
    ).toBe(true);

    // Revive restores remaining fallen unit onto first open Battlefield lane (Lane 0) at 50% HP
    const boardRes = resurrectFromGraveyard(state, 'PLAYER', {
      destination: 'BATTLEFIELD',
      selection: 'RANDOM',
      hpRatio: 0.5,
    });
    expect(boardRes?.cardId).toBe('tane_kauri_scout');
    expect(boardRes?.destination).toBe('BATTLEFIELD');
    expect(boardRes?.laneIndex).toBe(0);
    expect(state.lanes[0].playerSide?.currentHp).toBe(Math.round(650 * 0.5));
    expect(state.playerGraveyard).toHaveLength(0);
  });

  it('blocks all enemy resurrections while 5-Star Rāhui Pō (graveyard_seal_5star) is active on the board or timed', () => {
    const state = makeBaseState({
      activeSide: 'ENEMY',
      playerGraveyard: ['tane_totara_warden'],
      enemyHand: [{ cardId: 'whiro_rarohenga_lord', currentWait: 0 }],
    });

    // Deploy Lv 10 whiro_rarohenga_lord with passive graveyard_seal_5star aura
    const afterDeploy = stepDeployUnits(state, { enemyDeployIndices: [0] });
    expect(isGraveyardSealed(afterDeploy, 'PLAYER', DEFAULT_CATALOG)).toBe(true);
    expect(afterDeploy.eventLog?.some((e) => e.type === 'GRAVEYARD_SEALED' && e.payload.targetSide === 'PLAYER')).toBe(true);

    // Player resurrection attempt MUST fail while Rarohenga Lord stands on the board
    const blocked = resurrectFromGraveyard(afterDeploy, 'PLAYER', {
      destination: 'BATTLEFIELD',
      selection: 'LAST',
    });
    expect(blocked).toBeNull();
    expect(afterDeploy.playerGraveyard).toEqual(['tane_totara_warden']);

    // Once Rarohenga Lord is removed, resurrection succeeds cleanly!
    afterDeploy.lanes[0].enemySide = null;
    expect(isGraveyardSealed(afterDeploy, 'PLAYER', DEFAULT_CATALOG)).toBe(false);
    const unblocked = resurrectFromGraveyard(afterDeploy, 'PLAYER', {
      destination: 'BATTLEFIELD',
      selection: 'LAST',
    });
    expect(unblocked?.cardId).toBe('tane_totara_warden');
    expect(afterDeploy.playerGraveyard).toHaveLength(0);

    // Also test timed playerGraveyardSealedTurns blocking ON_DEATH revive_1
    let timed = makeBaseState({ activeSide: 'PLAYER', enemyGraveyardSealedTurns: 2 });
    timed.lanes[0].playerSide = makeUnit('tane_forest_taniwha', 'p_taniwha');
    timed.lanes[0].enemySide = makeUnit('whiro_ngarara_stalker', 'e_stalker', { currentHp: 10 });
    timed = stepLaneCombat(timed);
    expect(timed.lanes[0].enemySide).toBeNull(); // revive_1 blocked!
    expect(timed.enemyGraveyard).toContain('whiro_ngarara_stalker');
  });

  it('supports 5-Star DISPOSAL routing killed enemies straight to Exiled (bypassing Graveyard & blocking Revive)', () => {
    const disposalCatalog = {
      heroes: DEFAULT_CATALOG.heroes,
      cards: {
        ...DEFAULT_CATALOG.cards,
        test_disposal_5star: {
          ...DEFAULT_CATALOG.cards.tane_forest_taniwha,
          id: 'test_disposal_5star',
          skills: [
            {
              id: 'disposal_5star',
              name: 'Disposal',
              inheritable: false,
              unlockLevel: 10 as const,
              trigger: 'PASSIVE' as const,
              effectType: 'DISPOSAL' as const,
              value: 1,
              target: 'LANE_ENEMY' as const,
            },
          ],
        },
      },
    };

    let state = makeBaseState({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('test_disposal_5star', 'p_disp', {}, disposalCatalog);
    state.lanes[0].enemySide = makeUnit('whiro_ngarara_stalker', 'e_stalker', { currentHp: 10 });

    state = stepLaneCombat(state, disposalCatalog);
    expect(state.lanes[0].enemySide).toBeNull();
    expect(state.enemyGraveyard).not.toContain('whiro_ngarara_stalker');
    expect(state.enemyExiled).toContain('whiro_ngarara_stalker');
    expect(
      state.eventLog?.some(
        (e) => e.type === 'UNIT_EXILED' && e.payload.cardId === 'whiro_ngarara_stalker' && e.payload.side === 'ENEMY'
      )
    ).toBe(true);
  });

  it('supports 5-Star EXILE_GRAVEYARD (Soul Sever) permanently removing highest-ATK card from enemy Graveyard', () => {
    const severCatalog = {
      heroes: DEFAULT_CATALOG.heroes,
      cards: {
        ...DEFAULT_CATALOG.cards,
        test_soul_sever: {
          ...DEFAULT_CATALOG.cards.whiro_rarohenga_lord,
          id: 'test_soul_sever',
          skills: [
            {
              id: 'soul_sever_5star',
              name: 'Soul Sever',
              inheritable: false,
              unlockLevel: 10 as const,
              trigger: 'ON_DEPLOY' as const,
              effectType: 'EXILE_GRAVEYARD' as const,
              value: 1,
              target: 'ENEMY_GRAVEYARD' as const,
            },
          ],
        },
      },
    };

    let state = makeBaseState({
      activeSide: 'ENEMY',
      playerGraveyard: ['tane_kauri_scout', 'tane_forest_taniwha'],
      enemyHand: [{ cardId: 'test_soul_sever', currentWait: 0 }],
    });

    state = stepDeployUnits(state, { enemyDeployIndices: [0] }, severCatalog);
    expect(state.playerGraveyard).toEqual(['tane_kauri_scout']);
    expect(state.playerExiled).toEqual(['tane_forest_taniwha']);
    expect(
      state.eventLog?.some(
        (e) => e.type === 'UNIT_EXILED' && e.payload.cardId === 'tane_forest_taniwha' && e.payload.side === 'PLAYER'
      )
    ).toBe(true);
  });
});

describe('getBoardFramingMetrics pure selector', () => {
  it('returns zero counts and canDeployAnyCard=false on initial empty Wero state', () => {
    const state = createMatch({
      matchId: 'metrics_wero',
      rngSeed: 'metrics-seed-1',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE1_TANE_DECK],
      enemyDeck: [...STAGE1_WHIRO_DECK],
    });
    const m = getBoardFramingMetrics(state);
    expect(m).toEqual({
      activeLaneCount: 0,
      playerUnitCount: 0,
      enemyUnitCount: 0,
      playerWhakapapaCount: 0,
      enemyWhakapapaCount: 0,
      playerActiveWhakapapaTier: 0,
      enemyActiveWhakapapaTier: 0,
      canDeployAnyCard: false,
    });
  });

  it('tracks activeLaneCount, unit counts, Whakapapa tiers, and canDeployAnyCard during DEPLOY', () => {
    const state = makeBaseState({
      activeSide: 'PLAYER',
      activePhase: 'DEPLOY',
      playerHand: [{ cardId: 'tane_kauri_scout', currentWait: 0 }],
    });
    state.lanes[0].playerSide = makeUnit('tane_kauri_scout', 'p0');
    state.lanes[1].playerSide = makeUnit('tane_ngahere_runner', 'p1');
    state.lanes[2].playerSide = makeUnit('tane_tohunga_healer', 'p2');
    state.lanes[3].playerSide = makeUnit('tane_patupaiarehe_weaver', 'p3');
    state.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e0');
    state.lanes[1].enemySide = makeUnit('whiro_fallen_toa', 'e1');

    const ready = getBoardFramingMetrics(state);
    expect(ready.activeLaneCount).toBe(10);
    expect(ready.playerUnitCount).toBe(4);
    expect(ready.enemyUnitCount).toBe(2);
    expect(ready.playerWhakapapaCount).toBe(4);
    expect(ready.enemyWhakapapaCount).toBe(2);
    expect(ready.playerActiveWhakapapaTier).toBe(4);
    expect(ready.enemyActiveWhakapapaTier).toBe(2);
    expect(ready.canDeployAnyCard).toBe(true);

    // Waiting cards only -> false
    state.playerHand = [{ cardId: 'tane_forest_taniwha', currentWait: 3 }];
    expect(getBoardFramingMetrics(state).canDeployAnyCard).toBe(false);

    // Ready card again, but 10 player units deployed -> false
    state.playerHand = [{ cardId: 'tane_kauri_scout', currentWait: 0 }];
    for (let i = 4; i < 10; i++) {
      state.lanes[i].playerSide = makeUnit('tane_kauri_scout', `p${i}`);
    }
    expect(getBoardFramingMetrics(state).canDeployAnyCard).toBe(false);

    // Match ended -> false
    state.lanes[9].playerSide = null;
    state.winner = 'PLAYER';
    expect(getBoardFramingMetrics(state).canDeployAnyCard).toBe(false);
  });
});

describe('computeAutoPlayActions & Hero star-level Mauri Power', () => {
  it('returns [] outside DEPLOY or when match has ended, and returns sequential valid DEPLOY_CARD indices + END_DEPLOY without mutating state', () => {
    const wero = createMatch({
      matchId: 'auto_wero',
      rngSeed: 'auto-seed-1',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE1_TANE_DECK],
      enemyDeck: [...STAGE1_WHIRO_DECK],
    });
    expect(computeAutoPlayActions(wero)).toEqual([]);

    const deployState = makeBaseState({
      activeSide: 'PLAYER',
      activePhase: 'DEPLOY',
      lanes: [],
      playerHand: [
        { cardId: 'tane_kauri_scout', currentWait: 0 },
        { cardId: 'tane_forest_taniwha', currentWait: 3 },
        { cardId: 'tane_ngahere_runner', currentWait: 0 },
      ],
    });
    const beforeSnapshot = JSON.stringify(deployState);

    const actions = computeAutoPlayActions(deployState);
    const replayActions = computeAutoPlayActions(deployState);
    expect(actions).toEqual(replayActions); // Deterministic
    expect(JSON.stringify(deployState)).toBe(beforeSnapshot); // Zero mutation
    expect(actions.length).toBe(3); // 2 ready deploys + END_DEPLOY
    expect(actions[actions.length - 1]).toEqual({ type: 'END_DEPLOY' });

    // Sequentially applying every returned action must succeed cleanly
    let sim = deployState;
    for (const act of actions) {
      if (act.type === 'DEPLOY_CARD') {
        sim = deploySingleCard(sim, 'PLAYER', act.handIndex, DEFAULT_CATALOG).state;
      }
    }
    expect(sim.lanes.length).toBe(2);
    expect(sim.playerHand).toHaveLength(1);
    expect(sim.playerHand[0].cardId).toBe('tane_forest_taniwha');

    // No 0-Wait cards left -> only END_DEPLOY
    expect(computeAutoPlayActions(sim)).toEqual([{ type: 'END_DEPLOY' }]);

    // Ended match -> []
    sim.winner = 'PLAYER';
    expect(computeAutoPlayActions(sim)).toEqual([]);
  });

  it('calculates activeDeckMauriPower including Hero starLevel * 200, card levels, Moko bonus, and active 4th skill', () => {
    expect(DEFAULT_CATALOG.heroes.hero_tane_01.starLevel).toBe(4);
    expect(DEFAULT_CATALOG.heroes.hero_whiro_01.starLevel).toBe(4);
    expect(DEFAULT_CATALOG.heroes.hero_tane_01.talentDetails?.length).toBeGreaterThan(0);
    expect(DEFAULT_CATALOG.heroes.hero_whiro_01.talentDetails?.length).toBeGreaterThan(0);

    // Base hero only: 4★ * 200 + Lv 1 * 120 + gear 0 = 920
    const base4Star = calculateActiveDeckMauriPower({ heroId: 'hero_tane_01' });
    expect(base4Star).toBe(920);

    // Raising starLevel from 4 to 5 adds exactly +200
    const base5Star = calculateActiveDeckMauriPower({ heroId: 'hero_tane_01', heroStarLevel: 5 });
    expect(base5Star - base4Star).toBe(200);

    // Raising heroLevel from 1 to 10 adds (9 * 120) = 1080
    const lv10Hero = calculateActiveDeckMauriPower({ heroId: 'hero_tane_01', heroLevel: 10 });
    expect(lv10Hero - base4Star).toBe(1080);

    // Equipping any Kill Milestone Border ALWAYS contributes 0 (cosmetic-safe)
    const withKillBorder = calculateActiveDeckMauriPower({
      heroId: 'hero_tane_01',
      equippedKillBorder: 'KILLS_100000',
    });
    expect(withKillBorder).toBe(base4Star);

    // Card instances: 5★ Lv15 Mythic Moko + active 4th skill
    const withCards = calculateActiveDeckMauriPower({
      heroId: 'hero_tane_01',
      heroLevel: 1,
      heroGearPower: 50,
      cardInstances: [
        {
          instanceId: 'inst_1',
          cardId: 'tane_forest_taniwha', // rarity 5 -> 500
          level: 15, // 15 * 15 = 225
          maxLevel: 15,
          xp: 0,
          isLocked: true,
          mokoTier: 'MYTHIC', // +260
          hasLv10Breakthrough: true,
          inheritedSkill: {
            skillId: 'stoneskin_6',
            inheritanceProgress: 100,
            isActive: true, // +120
          },
        },
        {
          instanceId: 'inst_2',
          cardId: 'tane_kauri_scout', // rarity 2 -> 200
          level: 10, // 10 * 15 = 150
          maxLevel: 10,
          xp: 0,
          isLocked: false,
          mokoTier: 'NONE', // +0
          hasLv10Breakthrough: false,
        },
      ],
    });
    // Hero: 800 + 120 + 50 = 970
    // inst_1: 500 + 225 + 260 + 120 = 1105
    // inst_2: 200 + 150 + 0 = 350
    expect(withCards).toBe(2425);
  });
});

describe('Record-keeping, Kill Milestone Borders & Māui Hook Hero Striking', () => {
  it('tracks per-card kills, deaths, damage, highestHit, and recentHistory inside sessionRecordDeltas', () => {
    let state = makeBaseState({ activeSide: 'PLAYER' });
    state.lanes[0].playerSide = makeUnit('tane_forest_taniwha', 'p_taniwha');
    state.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_imp', { currentHp: 100 });

    state = stepLaneCombat(state);
    const killerDelta = state.sessionRecordDeltas?.tane_forest_taniwha;
    const victimDelta = state.sessionRecordDeltas?.whiro_shadow_imp;

    expect(killerDelta?.kills).toBe(1);
    expect(killerDelta?.damageDealt).toBeGreaterThan(0);
    expect(killerDelta?.highestHit).toBe(killerDelta?.damageDealt);
    expect(killerDelta?.recentHistory[0]).toMatchObject({
      type: 'KILL',
      otherCardId: 'whiro_shadow_imp',
    });

    expect(victimDelta?.deaths).toBe(1);
    expect(victimDelta?.recentHistory[0]).toMatchObject({
      type: 'DEATH',
      otherCardId: 'tane_forest_taniwha',
    });
  });

  it('emits KILL_MILESTONE_UNLOCKED at exact 100 / 1,000 / 10,000 / 100,000 thresholds for cards and Heroes', () => {
    const thresholds = [
      { baseline: 99, tier: 'KILLS_100', total: 100 },
      { baseline: 999, tier: 'KILLS_1000', total: 1000 },
      { baseline: 9999, tier: 'KILLS_10000', total: 10000 },
      { baseline: 99999, tier: 'KILLS_100000', total: 100000 },
    ] as const;

    for (const tc of thresholds) {
      // Card milestone
      let cardState = makeBaseState({
        activeSide: 'PLAYER',
        careerKillBaseline: { tane_forest_taniwha: tc.baseline },
      });
      cardState.lanes[0].playerSide = makeUnit('tane_forest_taniwha', 'p_t');
      cardState.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_i', { currentHp: 10 });
      cardState = stepLaneCombat(cardState);
      expect(cardState.eventLog).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'KILL_MILESTONE_UNLOCKED',
            payload: {
              entityType: 'CARD',
              instanceId: 'tane_forest_taniwha',
              borderTier: tc.tier,
              totalKills: tc.total,
            },
          }),
        ])
      );

      // Hero milestone (Tū-Rangatira Lv 1 Hook lethal hit)
      let heroState = makeBaseState({
        activeSide: 'PLAYER',
        playerHero: {
          definitionId: 'hero_tumatauenga_02',
          currentHp: 3500,
          maxHp: 3500,
          currentMana: 100,
          level: 1,
        },
        careerKillBaseline: { hero_tumatauenga_02: tc.baseline },
      });
      heroState.lanes[2].enemySide = makeUnit('whiro_shadow_imp', 'e_hook', { currentHp: 100 });
      heroState = stepHeroPhase(heroState);
      expect(heroState.eventLog).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'KILL_MILESTONE_UNLOCKED',
            payload: {
              entityType: 'HERO',
              instanceId: 'hero_tumatauenga_02',
              borderTier: tc.tier,
              totalKills: tc.total,
            },
          }),
        ])
      );
    }
  });

  it('executes Tū-Rangatira Te Wero o Tū dragging strongest enemy to Lane 0 and striking 1x (Lv1), 2x (Lv5), and 5x (Lv10)', () => {
    const runTuAtLevel = (level: number) => {
      let state = makeBaseState({
        activeSide: 'PLAYER',
        playerHero: {
          definitionId: 'hero_tumatauenga_02',
          currentHp: 3500,
          maxHp: 3500,
          currentMana: 100,
          level,
        },
      });
      state.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_weak', { currentAtk: 100, currentHp: 2000, maxHp: 2000 });
      state.lanes[3].enemySide = makeUnit('whiro_rarohenga_lord', 'e_strong', { currentAtk: 610, currentHp: 5000, maxHp: 5000 });
      return stepHeroPhase(state);
    };

    // Lv 1: 1x strike (450 dmg), dragged from Lane 3 -> Lane 0
    const lv1 = runTuAtLevel(1);
    const lv1Strikes = (lv1.eventLog ?? []).filter((e) => e.type === 'HERO_STRIKE_RESOLVED');
    expect(lv1Strikes).toHaveLength(1);
    expect(lv1Strikes[0].payload).toMatchObject({
      hitIndex: 1,
      totalHits: 1,
      targetInstanceId: 'e_strong',
      damage: 450,
      draggedToFront: true,
    });
    expect(lv1.lanes[0].enemySide?.instanceId).toBe('e_strong');
    expect(lv1.eventLog?.some((e) => e.type === 'UNIT_DRAGGED_TO_FRONT' && e.payload.fromLaneIndex === 3 && e.payload.toLaneIndex === 0)).toBe(true);
    expect(lv1.sessionRecordDeltas?.hero_tumatauenga_02?.damageDealt).toBe(450);

    // Lv 5: 2x strikes (650 dmg each = 1300 total)
    const lv5 = runTuAtLevel(5);
    const lv5Strikes = (lv5.eventLog ?? []).filter((e) => e.type === 'HERO_STRIKE_RESOLVED');
    expect(lv5Strikes).toHaveLength(2);
    expect(lv5Strikes[0].payload).toMatchObject({ hitIndex: 1, totalHits: 2, damage: 650, targetInstanceId: 'e_strong' });
    expect(lv5Strikes[1].payload).toMatchObject({ hitIndex: 2, totalHits: 2, damage: 650, targetInstanceId: 'e_strong' });
    expect(lv5.sessionRecordDeltas?.hero_tumatauenga_02?.damageDealt).toBe(1300);

    // Lv 10: 5x strikes (950 dmg each = 4750 total)
    const lv10 = runTuAtLevel(10);
    const lv10Strikes = (lv10.eventLog ?? []).filter((e) => e.type === 'HERO_STRIKE_RESOLVED');
    expect(lv10Strikes).toHaveLength(5);
    expect(lv10Strikes.every((s) => s.payload.damage === 950 && s.payload.totalHits === 5)).toBe(true);
    expect(lv10.sessionRecordDeltas?.hero_tumatauenga_02?.damageDealt).toBe(4750);
  });
});
