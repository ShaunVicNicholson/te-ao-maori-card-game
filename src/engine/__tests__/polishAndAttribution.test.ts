import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  applyWeroChoice,
  createMatch,
  formatSkillDescription,
  formatSkillTrigger,
  runPlayerCombatAndEnemyTurn,
} from '../index';
import {
  getDeckAnchor,
  getExtraRightClearance,
  getGraveyardAnchor,
} from '../../scene/boardLayout';
import { formatMatchEndReason } from '../../ui/i18n';

const FORBIDDEN_RAW_TOKENS = [
  'MANA_GAIN',
  'FRIENDLY_HERO',
  'ENEMY_HERO',
  'LANE_ENEMY',
  'ADJACENT_ALLIES',
  'LOWEST_HP_ALLY',
  'LOWEST_HP_ENEMY',
  'RANDOM_HAND_ALLY',
  'ALL_ALLIES',
  'ALL_ENEMIES',
  'FRIENDLY_GRAVEYARD',
  'ENEMY_GRAVEYARD',
  'ON_DEPLOY',
  'TURN_START',
  'ON_ATTACK',
  'ON_DEATH',
  'ROUND_END',
  'MAKUTU_BACKLASH',
  'MAKUTU_SEAL',
  'MAKUTU_LOCKED_LANE',
  'GRAVEYARD_SEAL',
  'TIDE_SHIFT',
  'TERRAIN_OVERRIDE',
];

function startReadyPlayerMatch(overrides: {
  playerHeroId?: string;
  enemyHeroId?: string;
  playerDeck?: string[];
  enemyDeck?: string[];
  seed?: string;
}) {
  const raw = createMatch({
    matchId: `test_${overrides.seed ?? 'polish'}`,
    rngSeed: overrides.seed ?? 'polish-seed',
    shuffleDecks: false,
    turnOrderMode: 'PLAYER_FIRST',
    playerHeroId: overrides.playerHeroId ?? 'hero_tane_01',
    enemyHeroId: overrides.enemyHeroId ?? 'hero_whiro_01',
    playerDeck: overrides.playerDeck ?? ['tane_kauri_scout', 'tane_ngahere_runner'],
    enemyDeck: overrides.enemyDeck ?? ['whiro_shadow_imp', 'whiro_fallen_toa'],
  });
  return applyWeroChoice(raw, { type: 'FIERCE_CHALLENGE' }, DEFAULT_CATALOG);
}

describe('formatSkillDescription & formatSkillTrigger', () => {
  it('formats every skill across all 88 cards with zero raw enum tokens in EN, REO_RUA, and TE_REO', () => {
    const cards = Object.values(DEFAULT_CATALOG.cards);
    expect(cards.length).toBe(88);

    const langs = ['EN', 'REO_RUA', 'TE_REO'] as const;
    for (const card of cards) {
      for (const sk of card.skills) {
        for (const lang of langs) {
          const text = formatSkillDescription(sk, lang);
          expect(text.trim().length, `${card.id}/${sk.id} (${lang})`).toBeGreaterThan(8);
          for (const tok of FORBIDDEN_RAW_TOKENS) {
            expect(text, `${card.id}/${sk.id} (${lang}) leaked ${tok}: ${text}`).not.toContain(tok);
          }
          const trig = formatSkillTrigger(sk.trigger, lang);
          expect(trig).not.toBe(sk.trigger);
        }
      }
    }
  });

  it('produces readable sentences for key Stage 1 cards lacking JSON description', () => {
    const fallenToa = DEFAULT_CATALOG.cards.whiro_fallen_toa;
    const manaSurge = fallenToa.skills.find((s) => s.effectType === 'MANA_GAIN')!;
    expect(formatSkillDescription(manaSurge, 'EN')).toContain('+6 Mana');
    expect(formatSkillDescription(manaSurge, 'EN')).toContain('Hero');

    const kauriScout = DEFAULT_CATALOG.cards.tane_kauri_scout;
    const rootBarrier = kauriScout.skills.find((s) => s.effectType === 'BARRIER')!;
    expect(formatSkillDescription(rootBarrier, 'EN')).toContain('Barrier');
  });
});

describe('Specific Cause-of-Death Attribution (Zero "Battlefield Hazard")', () => {
  it('attributes Blight DoT lethal ticks to "Blight" without creating a fake killer record', () => {
    const state = startReadyPlayerMatch({});
    state.lanes = [{
      laneIndex: 0,
      playerTerrain: 'NEUTRAL',
      enemyTerrain: 'NEUTRAL',
      playerLaneStatuses: [],
      enemyLaneStatuses: [],
      playerSide: {
        instanceId: 'p_blight_victim',
        cardId: 'tane_kauri_scout',
        currentAtk: 100,
        currentHp: 50,
        maxHp: 500,
        hasAttacked: false,
        activeStatuses: [{ type: 'BLIGHT', duration: 3, value: 120 }],
      },
      enemySide: {
        instanceId: 'e_survivor',
        cardId: 'whiro_shadow_imp',
        currentAtk: 10,
        currentHp: 1500,
        maxHp: 1500,
        hasAttacked: false,
        activeStatuses: [],
      },
    }];
    state.playerHand = [];
    state.enemyHand = [];

    const result = runPlayerCombatAndEnemyTurn(state, DEFAULT_CATALOG);
    const victimHist = result.finalState.sessionRecordDeltas?.tane_kauri_scout?.recentHistory ?? [];
    const blightDeath = victimHist.find((h) => h.type === 'DEATH' && h.otherCardName === 'Blight');
    expect(blightDeath).toBeDefined();
    expect(victimHist.some((h) => h.otherCardName === 'Battlefield Hazard')).toBe(false);
    expect(result.finalState.sessionRecordDeltas?.status_blight).toBeUndefined();
  });

  it('attributes Mākutu: Backlash self-kills to "Mākutu: Backlash"', () => {
    const state = startReadyPlayerMatch({});
    state.lanes = [{
      laneIndex: 0,
      playerTerrain: 'TANE_MAHUTA',
      enemyTerrain: 'NEUTRAL',
      playerLaneStatuses: [],
      enemyLaneStatuses: [],
      playerSide: {
        instanceId: 'p_backlash_victim',
        cardId: 'tane_kauri_scout',
        currentAtk: 200,
        currentHp: 80,
        maxHp: 600,
        hasAttacked: false,
        activeStatuses: [{ type: 'MAKUTU_BACKLASH', duration: 2, value: 240 }],
      },
      enemySide: {
        instanceId: 'e_blocker',
        cardId: 'whiro_shadow_imp',
        currentAtk: 10,
        currentHp: 1500,
        maxHp: 1500,
        hasAttacked: false,
        activeStatuses: [],
      },
    }];
    state.playerHand = [];
    state.enemyHand = [];

    const result = runPlayerCombatAndEnemyTurn(state, DEFAULT_CATALOG);
    const victimHist = result.finalState.sessionRecordDeltas?.tane_kauri_scout?.recentHistory ?? [];
    expect(victimHist.some((h) => h.type === 'DEATH' && h.otherCardName === 'Mākutu: Backlash')).toBe(true);
    expect(victimHist.some((h) => h.otherCardName === 'Battlefield Hazard')).toBe(false);
  });

  it('attributes Rarohenga Mist lethal terrain chip to "Rarohenga Mist"', () => {
    const state = startReadyPlayerMatch({});
    state.lanes = [{
      laneIndex: 0,
      playerTerrain: 'NEUTRAL',
      enemyTerrain: 'WHIRO',
      playerLaneStatuses: [],
      enemyLaneStatuses: [],
      playerSide: {
        instanceId: 'p_mist_victim',
        cardId: 'tane_ngahere_runner',
        currentAtk: 10,
        currentHp: 15,
        maxHp: 600,
        hasAttacked: false,
        activeStatuses: [],
      },
      enemySide: {
        instanceId: 'e_anchor',
        cardId: 'whiro_curse_weaver',
        currentAtk: 10,
        currentHp: 2000,
        maxHp: 2000,
        hasAttacked: false,
        activeStatuses: [],
      },
    }];
    state.playerHand = [];
    state.enemyHand = [];

    const result = runPlayerCombatAndEnemyTurn(state, DEFAULT_CATALOG);
    const victimHist = result.finalState.sessionRecordDeltas?.tane_ngahere_runner?.recentHistory ?? [];
    expect(victimHist.some((h) => h.type === 'DEATH' && h.otherCardName === 'Rarohenga Mist')).toBe(true);
    expect(victimHist.some((h) => h.otherCardName === 'Battlefield Hazard')).toBe(false);
  });

  it('attributes Hero Active Skill (Curse of Rarohenga) and Whakapapa (Shadow Siphon) kills specifically while crediting Hero kills', () => {
    // 1. Hero Active Skill: Te Pōuri (Curse of Rarohenga)
    const s1 = startReadyPlayerMatch({
      playerHeroId: 'hero_whiro_01',
      enemyHeroId: 'hero_tane_01',
      playerDeck: ['whiro_shadow_imp'],
      enemyDeck: ['tane_kauri_scout'],
    });
    s1.playerHero.level = 10;
    s1.playerHero.currentMana = 100;
    s1.playerHand = [];
    s1.enemyHand = [];
    s1.lanes = [{
      laneIndex: 0,
      playerTerrain: 'WHIRO',
      enemyTerrain: 'NEUTRAL',
      playerLaneStatuses: [],
      enemyLaneStatuses: [],
      playerSide: {
        instanceId: 'p_imp',
        cardId: 'whiro_shadow_imp',
        currentAtk: 10,
        currentHp: 1500,
        maxHp: 1500,
        hasAttacked: false,
        activeStatuses: [],
      },
      enemySide: {
        instanceId: 'e_scout_victim',
        cardId: 'tane_kauri_scout',
        currentAtk: 10,
        currentHp: 60,
        maxHp: 600,
        hasAttacked: false,
        activeStatuses: [],
      },
    }];
    const r1 = runPlayerCombatAndEnemyTurn(s1, DEFAULT_CATALOG);
    const h1 = r1.finalState.sessionRecordDeltas?.tane_kauri_scout?.recentHistory ?? [];
    expect(h1.some((h) => h.type === 'DEATH' && h.otherCardName.includes('Te Pōuri') && h.otherCardName.includes('Curse of Rarohenga'))).toBe(true);
    expect((r1.finalState.sessionRecordDeltas?.hero_whiro_01?.kills ?? 0)).toBeGreaterThanOrEqual(1);

    // 2. Whakapapa Skill: Te Pōuri (Shadow Siphon)
    const s2 = startReadyPlayerMatch({
      playerHeroId: 'hero_whiro_01',
      enemyHeroId: 'hero_tane_01',
      playerDeck: ['whiro_shadow_imp', 'whiro_fallen_toa'],
      enemyDeck: ['tane_ngahere_runner'],
    });
    s2.playerHero.currentMana = 0;
    s2.playerHand = [];
    s2.enemyHand = [];
    s2.lanes = [
      {
        laneIndex: 0,
        playerTerrain: 'WHIRO',
        enemyTerrain: 'NEUTRAL',
        playerLaneStatuses: [],
        enemyLaneStatuses: [],
        playerSide: {
          instanceId: 'p_w1',
          cardId: 'whiro_shadow_imp',
          currentAtk: 10,
          currentHp: 1500,
          maxHp: 1500,
          hasAttacked: false,
          activeStatuses: [],
        },
        enemySide: {
          instanceId: 'e_runner_victim',
          cardId: 'tane_ngahere_runner',
          currentAtk: 10,
          currentHp: 40,
          maxHp: 600,
          hasAttacked: false,
          activeStatuses: [],
        },
      },
      {
        laneIndex: 1,
        playerTerrain: 'WHIRO',
        enemyTerrain: 'NEUTRAL',
        playerLaneStatuses: [],
        enemyLaneStatuses: [],
        playerSide: {
          instanceId: 'p_w2',
          cardId: 'whiro_fallen_toa',
          currentAtk: 10,
          currentHp: 1500,
          maxHp: 1500,
          hasAttacked: false,
          activeStatuses: [],
        },
        enemySide: null,
      }
    ];
    const r2 = runPlayerCombatAndEnemyTurn(s2, DEFAULT_CATALOG);
    const h2 = r2.finalState.sessionRecordDeltas?.tane_ngahere_runner?.recentHistory ?? [];
    expect(h2.some((h) => h.type === 'DEATH' && h.otherCardName === 'Te Pōuri (Shadow Siphon)')).toBe(true);
    expect((r2.finalState.sessionRecordDeltas?.hero_whiro_01?.kills ?? 0)).toBeGreaterThanOrEqual(1);
  });
});

describe('6–10 Lane Horizontal Camera Breathing Room & Bilingual End Reasons', () => {
  it('adds extra right-flank clearance only for 6–10 lanes without altering 1–5 lane framing', () => {
    for (let n = 1; n <= 5; n++) {
      expect(getExtraRightClearance(n)).toBe(0);
    }
    expect(getExtraRightClearance(6)).toBeGreaterThan(0.4);
    expect(getExtraRightClearance(10)).toBeGreaterThan(getExtraRightClearance(6));

    expect(getDeckAnchor('PLAYER', 5)[0]).toBeLessThan(0);
    expect(getGraveyardAnchor('PLAYER', 5)[0]).toBeGreaterThan(0);
    expect(getDeckAnchor('ENEMY', 5)[2]).toBeLessThan(0);
    expect(getGraveyardAnchor('PLAYER', 5)[2]).toBeGreaterThan(0);
  });

  it('formats all match-end reasons cleanly across EN, REO_RUA, and MI with zero raw enums', () => {
    const reasons = ['HERO_DEATH', 'BOARD_WIPE', 'SUDDEN_DEATH_TIMEOUT'] as const;
    const winners = ['PLAYER', 'ENEMY', 'DRAW'] as const;
    const langs = ['EN', 'REO_RUA', 'MI'] as const;

    for (const r of reasons) {
      for (const w of winners) {
        for (const lang of langs) {
          const text = formatMatchEndReason(r, w, lang);
          expect(text.length).toBeGreaterThan(5);
          expect(text).not.toContain('HERO_DEATH');
          expect(text).not.toContain('BOARD_WIPE');
          expect(text).not.toContain('SUDDEN_DEATH_TIMEOUT');
        }
      }
    }
  });
});
