import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  STAGE2_PRESET_DECKS,
  applyWeroChoice,
  createMatch,
  deploySingleCard,
  initializeInteractiveMatch,
  runPlayerCombatAndEnemyTurn,
} from '../index';

describe('Fair Turn Initiative, Opening Tempo & Symmetric Wero', () => {
  it('PLAYER_FIRST gives Player Turn 1, auto-resolves Enemy Wero, ticks Wait-2 to 0, and lets Player act before Enemy', () => {
    const raw = createMatch({
      matchId: 'init_p1',
      rngSeed: 'player-first-seed',
      turnOrderMode: 'PLAYER_FIRST',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [
        'tane_kauri_scout', // Wait 2 -> opens at 1 -> ticks to 0 on Turn 1!
        'tane_ngahere_runner', // Wait 2 -> opens at 1 -> ticks to 0 on Turn 1!
        'tane_tohunga_healer', // Wait 4 -> opens at 3 -> ticks to 2 on Turn 1
        'tane_totara_warden',
      ],
      enemyDeck: [
        'whiro_shadow_imp', // Wait 2 -> opens at 1
        'whiro_curse_weaver', // Wait 4 -> opens at 3
        'whiro_hex_tohunga', // Wait 4 -> opens at 3
        'whiro_fallen_toa',
      ],
      shuffleDecks: false,
    });

    expect(raw.firstPlayer).toBe('PLAYER');
    expect(raw.turnOrderMode).toBe('PLAYER_FIRST');
    expect(raw.activeSide).toBe('PLAYER');
    expect(raw.turnNumber).toBe(1);

    // Active Turn-1 Opening Tempo: Wait 2 -> 1, Wait 4 -> 3
    expect(raw.playerHand.map((c) => c.currentWait)).toEqual([1, 1, 3]);
    expect(raw.enemyHand.map((c) => c.currentWait)).toEqual([1, 3, 3]);

    // Interactive bootstrap auto-resolves AI Wero and ticks Player Turn 1 to DEPLOY
    const init = initializeInteractiveMatch(raw, DEFAULT_CATALOG);
    expect(init.weroEvent).toBeDefined();
    expect(init.weroEvent?.payload.firstPlayer).toBe('PLAYER');
    expect(init.weroEvent?.payload.responderSide).toBe('ENEMY');
    expect(init.finalState.activeSide).toBe('PLAYER');
    expect(init.finalState.activePhase).toBe('DEPLOY');
    expect(init.finalState.turnNumber).toBe(1);
    // Player's Wait-2 cards are READY (0 wait) on Turn 1!
    expect(init.finalState.playerHand[0].currentWait).toBe(0);
    expect(init.finalState.playerHand[1].currentWait).toBe(0);

    // Player deploys & attacks before Enemy ever gets a turn
    const deployed = deploySingleCard(init.finalState, 'PLAYER', 0, DEFAULT_CATALOG);
    expect(deployed.state.lanes[0].playerSide).not.toBeNull();
    expect(deployed.state.lanes[0].enemySide).toBeNull();

    const turnResult = runPlayerCombatAndEnemyTurn(deployed.state, DEFAULT_CATALOG);
    const firstAttack = turnResult.steps.find((s) => s.event?.type === 'ATTACK_RESOLVED');
    expect(firstAttack?.event?.type === 'ATTACK_RESOLVED' && firstAttack.event.payload.attackerSide).toBe('PLAYER');
  });

  it('ENEMY_FIRST gives Enemy Turn 1, prompts human Player for Wero, and guards Measured Response minimum wait = 1', () => {
    const raw = createMatch({
      matchId: 'init_e1',
      rngSeed: 'enemy-first-seed',
      turnOrderMode: 'ENEMY_FIRST',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [
        'tane_kauri_scout', // Wait 2 -> opens at 1
        'tane_tohunga_healer', // Wait 4 -> opens at 3
        'tane_forest_taniwha', // Wait 6 -> opens at 5
        'tane_ngahere_runner',
      ],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });

    expect(raw.firstPlayer).toBe('ENEMY');
    expect(raw.activeSide).toBe('ENEMY');
    expect(raw.turnOrderMode).toBe('ENEMY_FIRST');

    // Interactive bootstrap leaves WERO open for human Player 2
    const init = initializeInteractiveMatch(raw, DEFAULT_CATALOG);
    expect(init.weroEvent).toBeUndefined();
    expect(init.finalState.activePhase).toBe('WERO');
    expect(init.finalState.firstPlayer).toBe('ENEMY');

    // Measured Response on Wait-2 card (already at 1) stays floored at 1 prior to Turn 2 tick
    const floorCheck = applyWeroChoice(raw, { type: 'MEASURED_RESPONSE', handIndex: 0 }, DEFAULT_CATALOG);
    expect(floorCheck.playerHand[0].currentWait).toBe(1);
    expect(floorCheck.eventLog?.some((e) => e.type === 'WERO_RESOLVED' && e.payload.responderSide === 'PLAYER')).toBe(true);

    // Measured Response on Wait-4 card (at 3) drops cleanly to 2
    const tempoCheck = applyWeroChoice(raw, { type: 'MEASURED_RESPONSE', handIndex: 1 }, DEFAULT_CATALOG);
    expect(tempoCheck.playerHand[1].currentWait).toBe(2);
  });

  it('RANDOM mode produces both PLAYER and ENEMY outcomes deterministically across seeds', () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const seed = `fair-coin-${i}`;
      const m1 = createMatch({
        rngSeed: seed,
        turnOrderMode: 'RANDOM',
        playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
        enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      });
      const m2 = createMatch({
        rngSeed: seed,
        turnOrderMode: 'RANDOM',
        playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
        enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      });
      // Deterministic for the same seed
      expect(m1.firstPlayer).toBe(m2.firstPlayer);
      outcomes.add(m1.firstPlayer!);
    }
    expect(outcomes.has('PLAYER')).toBe(true);
    expect(outcomes.has('ENEMY')).toBe(true);
  });
});
