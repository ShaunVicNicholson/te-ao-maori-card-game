import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  applyWeroChoice,
  createMatch,
  discardCardsFromHand,
  formatSkillDescription,
  getSanitizedMatchStateForPlayer,
  sendCardToDeck,
  type CardSkill,
  type EngineEvent,
} from '../index';

function startMatch(seed = 'dock-vfx-seed') {
  const raw = createMatch({
    matchId: `test_${seed}`,
    rngSeed: seed,
    shuffleDecks: false,
    turnOrderMode: 'PLAYER_FIRST',
    playerHeroId: 'hero_tane_01',
    enemyHeroId: 'hero_whiro_01',
    playerDeck: [
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tane_totara_warden',
      'tane_forest_taniwha',
    ],
    enemyDeck: [
      'whiro_shadow_imp',
      'whiro_fallen_toa',
      'whiro_curse_weaver',
      'whiro_hex_tohunga',
      'whiro_ngarara_stalker',
    ],
  });
  return applyWeroChoice(raw, { type: 'FIERCE_CHALLENGE' }, DEFAULT_CATALOG);
}

describe('Send to Top/Bottom of Deck & Forced Discard (Pure Engine)', () => {
  it('SEND_TO_DECK_TOP places battlefield unit at deck index 0, bypasses Graveyard, and emits CARD_SENT_TO_DECK', () => {
    const state = startMatch('send-top');
    state.lanes = [
      {
        laneIndex: 0,
        playerTerrain: 'TANE_MAHUTA',
        enemyTerrain: 'WHIRO',
        playerLaneStatuses: [],
        enemyLaneStatuses: [],
        playerSide: {
          instanceId: 'p_0',
          cardId: 'tane_kauri_scout',
          currentAtk: 100,
          currentHp: 500,
          maxHp: 500,
          activeStatuses: [],
        },
        enemySide: {
          instanceId: 'e_0',
          cardId: 'whiro_shadow_imp',
          currentAtk: 250,
          currentHp: 400,
          maxHp: 400,
          activeStatuses: [{ type: 'BLIGHT', duration: 2, value: 40 }],
        },
      },
    ];
    const events: EngineEvent[] = [];
    const prevDeckLen = state.enemyDeck.length;
    const res = sendCardToDeck(
      state,
      'ENEMY',
      { fromZone: 'BATTLEFIELD', fromIndex: 0, position: 'TOP', sourceInstanceId: 'p_0' },
      DEFAULT_CATALOG,
      (ev) => events.push(ev)
    );

    expect(res).toMatchObject({ cardId: 'whiro_shadow_imp', position: 'TOP', remainingDeckCount: prevDeckLen + 1 });
    expect(state.lanes[0].enemySide).toBeNull();
    expect(state.enemyGraveyard).toEqual([]);
    expect(state.enemyDeck[0]).toBe('whiro_shadow_imp');
    const sentEv = events.find((e) => e.type === 'CARD_SENT_TO_DECK');
    expect(sentEv).toMatchObject({
      type: 'CARD_SENT_TO_DECK',
      payload: {
        side: 'ENEMY',
        cardId: 'whiro_shadow_imp',
        fromZone: 'BATTLEFIELD',
        fromIndex: 0,
        position: 'TOP',
        remainingDeckCount: prevDeckLen + 1,
        sourceInstanceId: 'p_0',
      },
    });
  });

  it('SEND_TO_DECK_BOTTOM appends card to the end of owner Deck and emits CARD_SENT_TO_DECK', () => {
    const state = startMatch('send-bottom');
    state.lanes = [
      {
        laneIndex: 0,
        playerTerrain: 'NEUTRAL',
        enemyTerrain: 'NEUTRAL',
        playerLaneStatuses: [],
        enemyLaneStatuses: [],
        playerSide: {
          instanceId: 'p_bot',
          cardId: 'tane_ngahere_runner',
          currentAtk: 100,
          currentHp: 500,
          maxHp: 500,
          activeStatuses: [],
        },
        enemySide: null,
      },
    ];
    const events: EngineEvent[] = [];
    const res = sendCardToDeck(
      state,
      'PLAYER',
      { fromZone: 'BATTLEFIELD', fromIndex: 0, position: 'BOTTOM' },
      DEFAULT_CATALOG,
      (ev) => events.push(ev)
    );

    expect(res?.position).toBe('BOTTOM');
    expect(state.playerDeck[state.playerDeck.length - 1]).toBe('tane_ngahere_runner');
    expect(state.playerGraveyard).toEqual([]);
    expect(events.some((e) => e.type === 'CARD_SENT_TO_DECK' && e.payload.position === 'BOTTOM')).toBe(true);
  });

  it('DISCARD_CARD moves Hand card(s) to Graveyard deterministically, reveals cardId, and skips ON_DEATH', () => {
    const sA = startMatch('discard-det');
    const sB = startMatch('discard-det');
    expect(sA.enemyHand.length).toBeGreaterThanOrEqual(2);

    const eventsA: EngineEvent[] = [];
    const eventsB: EngineEvent[] = [];
    const discA = discardCardsFromHand(sA, 'ENEMY', 1, { selection: 'RANDOM', sourceInstanceId: 'p_src' }, DEFAULT_CATALOG, (e) => eventsA.push(e));
    const discB = discardCardsFromHand(sB, 'ENEMY', 1, { selection: 'RANDOM', sourceInstanceId: 'p_src' }, DEFAULT_CATALOG, (e) => eventsB.push(e));

    expect(discA).toEqual(discB);
    expect(sA.enemyGraveyard).toEqual(discA);
    expect(sA.enemyHandCount).toBe(sA.enemyHand.length);
    const ev = eventsA.find((e) => e.type === 'CARD_DISCARDED');
    expect(ev).toMatchObject({
      type: 'CARD_DISCARDED',
      payload: {
        side: 'ENEMY',
        cardId: discA[0],
        remainingHandCount: sA.enemyHand.length,
        graveyardCount: sA.enemyGraveyard.length,
        sourceInstanceId: 'p_src',
      },
    });

    // Sanitized state preserves revealed CARD_DISCARDED cardId for player UI
    sA.eventLog = eventsA;
    const sanitized = getSanitizedMatchStateForPlayer(sA, 'PLAYER');
    const sanEv = sanitized.eventLog?.find((e) => e.type === 'CARD_DISCARDED');
    expect(sanEv?.payload.cardId).toBe(discA[0]);
  });

  it('preserves open-hand cardId on CARD_SENT_TO_DECK while keeping un-drawn enemyDeck hidden', () => {
    const state = startMatch('redact-send');
    const sentCardId = state.enemyHand[0].cardId;
    const events: EngineEvent[] = [];
    sendCardToDeck(state, 'ENEMY', { fromZone: 'HAND', fromIndex: 0, position: 'TOP' }, DEFAULT_CATALOG, (e) => events.push(e));
    state.eventLog = events;
    const sanitized = getSanitizedMatchStateForPlayer(state, 'PLAYER');
    const ev = sanitized.eventLog?.find((e) => e.type === 'CARD_SENT_TO_DECK');
    expect(ev?.payload.cardId).toBe(sentCardId);
    expect(sanitized.enemyDeck.every((id) => id === 'HIDDEN')).toBe(true);
    expect(sanitized.playerDeck.every((id) => id === 'HIDDEN')).toBe(true);
  });

  it('formats SEND_TO_DECK_TOP, SEND_TO_DECK_BOTTOM, and DISCARD_CARD cleanly with zero raw enum tokens', () => {
    const skills: CardSkill[] = [
      { id: 's1', name: 'Gale Return', inheritable: false, unlockLevel: 1, trigger: 'ON_ATTACK', effectType: 'SEND_TO_DECK_TOP', value: 1, target: 'LANE_ENEMY' },
      { id: 's2', name: 'Abyss Slip', inheritable: false, unlockLevel: 1, trigger: 'ON_DEPLOY', effectType: 'SEND_TO_DECK_BOTTOM', value: 1, target: 'LANE_ENEMY' },
      { id: 's3', name: 'Soul Purge', inheritable: false, unlockLevel: 1, trigger: 'ON_ATTACK', effectType: 'DISCARD_CARD', value: 1, target: 'ENEMY_HERO' },
    ];
    for (const sk of skills) {
      const desc = formatSkillDescription(sk, 'EN');
      expect(desc.length).toBeGreaterThan(15);
      expect(desc).not.toContain('SEND_TO_DECK');
      expect(desc).not.toContain('DISCARD_CARD');
      expect(desc).not.toContain('LANE_ENEMY');
      expect(desc).not.toContain('ENEMY_HERO');
    }
  });
});
