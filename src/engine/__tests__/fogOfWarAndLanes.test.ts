import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  STAGE2_PRESET_DECKS,
  applyWeroChoice,
  createMatch,
  deploySingleCard,
  getSanitizedMatchStateForPlayer,
  stepDrawAndTick,
  type EngineEvent,
} from '../index';

describe('Stage 2 Alpha Fixes — Single-Side Lanes, CARD_DRAWN & Symmetric Fog of War', () => {
  it('populates ONLY activeSide half on lane creation and Wero Fierce Challenge', () => {
    // 1. Wero Fierce Challenge manifests ONLY secondPlayer's half
    let weroState = createMatch({
      matchId: 'single_side_wero',
      rngSeed: 'single-wero-1',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });
    expect(weroState.lanes).toHaveLength(0);
    weroState = applyWeroChoice(weroState, { type: 'FIERCE_CHALLENGE' }, DEFAULT_CATALOG);
    expect(weroState.lanes).toHaveLength(1);
    expect(weroState.lanes[0].playerTerrain).toBe('TANE_MAHUTA');
    expect(weroState.lanes[0].playerSide).toBeNull();
    expect(weroState.lanes[0].enemyTerrain).toBe('NEUTRAL');
    expect(weroState.lanes[0].enemySide).toBeNull();

    // 2. Player deploy into fresh Lane 0 leaves enemySide === null and enemyTerrain === 'NEUTRAL'
    let pState = createMatch({
      matchId: 'single_side_player',
      rngSeed: 'single-player-1',
      firstPlayer: 'PLAYER',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });
    pState.activePhase = 'DEPLOY';
    pState.playerHand[0].currentWait = 0;
    const pRes = deploySingleCard(pState, 'PLAYER', 0, DEFAULT_CATALOG);
    expect(pRes.state.lanes).toHaveLength(1);
    expect(pRes.state.lanes[0].playerSide).not.toBeNull();
    expect(pRes.state.lanes[0].playerTerrain).toBe('TANE_MAHUTA');
    expect(pRes.state.lanes[0].enemySide).toBeNull();
    expect(pRes.state.lanes[0].enemyTerrain).toBe('NEUTRAL');

    // 3. Enemy deploy into fresh Lane 0 leaves playerSide === null and playerTerrain === 'NEUTRAL'
    let eState = createMatch({
      matchId: 'single_side_enemy',
      rngSeed: 'single-enemy-1',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });
    eState.activePhase = 'DEPLOY';
    eState.enemyHand[0].currentWait = 0;
    const eRes = deploySingleCard(eState, 'ENEMY', 0, DEFAULT_CATALOG);
    expect(eRes.state.lanes).toHaveLength(1);
    expect(eRes.state.lanes[0].enemySide).not.toBeNull();
    expect(eRes.state.lanes[0].enemyTerrain).toBe('WHIRO');
    expect(eRes.state.lanes[0].playerSide).toBeNull();
    expect(eRes.state.lanes[0].playerTerrain).toBe('NEUTRAL');
  });

  it('emits CARD_DRAWN on opening deal (3+3) and Step 2 draw only when Hand < 5', () => {
    let state = createMatch({
      matchId: 'card_drawn_test',
      rngSeed: 'draw-seed-1',
      firstPlayer: 'PLAYER',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });

    const openingDraws = (state.eventLog ?? []).filter((e) => e.type === 'CARD_DRAWN');
    expect(openingDraws).toHaveLength(6);

    const pOpening = openingDraws.filter((e) => e.type === 'CARD_DRAWN' && e.payload.side === 'PLAYER');
    const eOpening = openingDraws.filter((e) => e.type === 'CARD_DRAWN' && e.payload.side === 'ENEMY');
    expect(pOpening.map((e) => e.type === 'CARD_DRAWN' && e.payload.remainingDeckCount)).toEqual([9, 8, 7]);
    expect(eOpening.map((e) => e.type === 'CARD_DRAWN' && e.payload.remainingDeckCount)).toEqual([9, 8, 7]);

    // Step 2 draws 1 card when Hand has 3 (< 5) and emits CARD_DRAWN with remainingDeckCount 6
    const streamed: EngineEvent[] = [];
    state = stepDrawAndTick(state, DEFAULT_CATALOG, (ev) => streamed.push(ev));
    expect(state.playerHand).toHaveLength(4);
    expect(streamed).toHaveLength(1);
    expect(streamed[0]).toMatchObject({
      type: 'CARD_DRAWN',
      payload: { side: 'PLAYER', remainingDeckCount: 6, handIndex: 3 },
    });

    // Draw once more to reach Hand 5
    state = stepDrawAndTick(state, DEFAULT_CATALOG);
    expect(state.playerHand).toHaveLength(5);

    // At Hand === 5, Step 2 MUST NOT draw or emit CARD_DRAWN
    const fullHandDraws: EngineEvent[] = [];
    state = stepDrawAndTick(state, DEFAULT_CATALOG, (ev) => fullHandDraws.push(ev));
    expect(state.playerHand).toHaveLength(5);
    expect(state.playerDeck).toHaveLength(5);
    expect(fullHandDraws).toHaveLength(0);
  });

  it('enforces symmetric fog of war in getSanitizedMatchStateForPlayer for both PLAYER and ENEMY viewers', () => {
    const authState = createMatch({
      matchId: 'fog_test',
      rngSeed: 'fog-seed-1',
      firstPlayer: 'PLAYER',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_whiro_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[1].cardIds],
      shuffleDecks: false,
    });
    const origPlayerHand = authState.playerHand.map((c) => ({ ...c }));
    const origEnemyHand = authState.enemyHand.map((c) => ({ ...c }));
    const origPlayerDeck = [...authState.playerDeck];
    const origEnemyDeck = [...authState.enemyDeck];

    // --- Viewer: PLAYER ---
    const forPlayer = getSanitizedMatchStateForPlayer(authState, 'PLAYER');
    expect(forPlayer.viewerSide).toBe('PLAYER');
    expect(forPlayer.playerHand).toEqual(origPlayerHand);
    expect(forPlayer.playerDeck).toEqual(origPlayerDeck);
    expect(forPlayer.enemyHand).toEqual([]);
    expect(forPlayer.enemyHandCount).toBe(3);
    expect(forPlayer.opponentHandCount).toBe(3);
    expect(forPlayer.redactedOpponentHand).toEqual([
      { hidden: true, slotIndex: 0 },
      { hidden: true, slotIndex: 1 },
      { hidden: true, slotIndex: 2 },
    ]);
    expect(forPlayer.enemyDeck).toHaveLength(origEnemyDeck.length);
    expect(forPlayer.enemyDeck.every((id) => id === 'HIDDEN')).toBe(true);

    const pViewDraws = (forPlayer.eventLog ?? []).filter((e) => e.type === 'CARD_DRAWN');
    expect(pViewDraws.filter((e) => e.payload.side === 'PLAYER').every((e) => typeof e.payload.cardId === 'string')).toBe(true);
    expect(pViewDraws.filter((e) => e.payload.side === 'ENEMY').every((e) => e.payload.cardId === undefined)).toBe(true);

    // --- Viewer: ENEMY (exact mirror) ---
    const forEnemy = getSanitizedMatchStateForPlayer(authState, 'ENEMY');
    expect(forEnemy.viewerSide).toBe('ENEMY');
    expect(forEnemy.enemyHand).toEqual(origEnemyHand);
    expect(forEnemy.enemyDeck).toEqual(origEnemyDeck);
    expect(forEnemy.playerHand).toEqual([]);
    expect(forEnemy.opponentHandCount).toBe(3);
    expect(forEnemy.redactedOpponentHand).toEqual([
      { hidden: true, slotIndex: 0 },
      { hidden: true, slotIndex: 1 },
      { hidden: true, slotIndex: 2 },
    ]);
    expect(forEnemy.playerDeck).toHaveLength(origPlayerDeck.length);
    expect(forEnemy.playerDeck.every((id) => id === 'HIDDEN')).toBe(true);

    const eViewDraws = (forEnemy.eventLog ?? []).filter((e) => e.type === 'CARD_DRAWN');
    expect(eViewDraws.filter((e) => e.payload.side === 'ENEMY').every((e) => typeof e.payload.cardId === 'string')).toBe(true);
    expect(eViewDraws.filter((e) => e.payload.side === 'PLAYER').every((e) => e.payload.cardId === undefined)).toBe(true);

    // Authoritative state MUST never be mutated
    expect(authState.playerHand).toEqual(origPlayerHand);
    expect(authState.enemyHand).toEqual(origEnemyHand);
    expect(authState.playerDeck).toEqual(origPlayerDeck);
    expect(authState.enemyDeck).toEqual(origEnemyDeck);
  });
});
