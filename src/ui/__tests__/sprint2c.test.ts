import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  MARAMATAKA_CYCLE,
  STAGE2_PRESET_DECKS,
  applyWeroChoice,
  createMatch,
  getMaramatakaStateForRound,
  runOpeningEnemyTurnIfNeeded,
  runPlayerCombatAndEnemyTurn,
  validateDeck,
} from '../../engine';
import {
  MAX_CUSTOM_DECK_SLOTS,
  createDefaultDeckTabs,
  deleteSavedDeck,
  deserializeDeckTabs,
  deserializeSavedDecks,
  serializeDeckTabs,
  serializeSavedDecks,
  upsertSavedDeck,
  type SavedDeckSlot,
} from '../deckStore';

describe('Sprint 2C — Preset Decks, Custom Deck Store & Maramataka Wheel State', () => {
  it('validates all 6 Stage 2 preset decks with zero errors via engine validateDeck()', () => {
    expect(STAGE2_PRESET_DECKS.length).toBe(6);
    for (const preset of STAGE2_PRESET_DECKS) {
      const result = validateDeck(preset.heroId, preset.cardIds, {
        maxDeckCost: 120,
        heroLevel: 1,
        catalog: DEFAULT_CATALOG,
      });
      expect(result.isValid, `${preset.id} failed: ${result.errors.join('; ')}`).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.mauriPowerRating).toBeGreaterThan(0);
      expect(result.waitCurve.wait2 + result.waitCurve.wait4 + result.waitCurve.wait6).toBe(10);
    }
  });

  it('validates a custom mixed-faction Te Pouākai deck and rejects invalid over-cap drafts', () => {
    const validHybrid = [
      'tawhiri_te_pouakai',
      'tawhiri_gale_scout',
      'tawhiri_storm_kahu',
      'tawhiri_uira_striker',
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_tohunga_healer',
      'tangaroa_reef_runner',
      'tu_toa_vanguard',
      'whiro_shadow_imp',
    ];
    const ok = validateDeck('hero_tumatauenga_02', validHybrid, {
      heroLevel: 10,
      maxDeckCost: 120,
      catalog: DEFAULT_CATALOG,
    });
    expect(ok.isValid, ok.errors.join('; ')).toBe(true);
    expect(ok.factionBreakdown.TAWHIRIMATEA).toBeGreaterThanOrEqual(4);
    expect(ok.factionBreakdown.TANE_MAHUTA).toBeGreaterThanOrEqual(4);
    expect(ok.factionBreakdown.TANGAROA).toBe(1);
    expect(ok.factionBreakdown.TUMATAUENGA).toBe(1);
    expect(ok.factionBreakdown.WHIRO).toBe(1);

    const emptyDraft = validateDeck('hero_tane_01', [], {
      accountLevel: 25,
      catalog: DEFAULT_CATALOG,
    });
    expect(emptyDraft.isValid).toBe(true);
    expect(emptyDraft.isBattleReady).toBe(false);

    const tooMany = validateDeck('hero_tane_01', [...validHybrid, 'tane_kauri_scout'], {
      accountLevel: 25,
      maxDeckCost: 180,
      catalog: DEFAULT_CATALOG,
    });
    expect(tooMany.isValid).toBe(false);
    expect(tooMany.errors.some((e) => e.includes('unlocked slot'))).toBe(true);

    const dupMythic = [...validHybrid];
    dupMythic[1] = 'tawhiri_te_pouakai';
    const dupOk = validateDeck('hero_tane_01', dupMythic, {
      maxDeckCost: 120,
      catalog: DEFAULT_CATALOG,
    });
    expect(dupOk.isValid, dupOk.errors.join('; ')).toBe(true);
  });

  it('serializes, deserializes, upserts, caps at 5 slots, and deletes custom deck slots safely', () => {
    const baseSlot: SavedDeckSlot = {
      id: 'slot_1',
      name: 'My Storm Forest',
      heroId: 'hero_tawhirimatea_01',
      heroLevel: 5,
      cardIds: [...STAGE2_PRESET_DECKS[5].cardIds],
      updatedAt: '2026-12-24T00:00:00.000Z',
    };

    const json = serializeSavedDecks([baseSlot]);
    const restored = deserializeSavedDecks(json);
    expect(restored).toHaveLength(1);
    expect(restored[0].name).toBe('My Storm Forest');
    expect(restored[0].heroLevel).toBe(5);
    expect(restored[0].cardIds).toEqual(STAGE2_PRESET_DECKS[5].cardIds);

    // Corrupt / empty JSON fails softly to []
    expect(deserializeSavedDecks(null)).toEqual([]);
    expect(deserializeSavedDecks('not-json{{{')).toEqual([]);
    expect(deserializeSavedDecks('{"wrong":true}')).toEqual([]);

    // Clamps heroLevel and caps at MAX_CUSTOM_DECK_SLOTS (5)
    let list: SavedDeckSlot[] = [];
    for (let i = 1; i <= 7; i += 1) {
      list = upsertSavedDeck(list, {
        ...baseSlot,
        id: `slot_${i}`,
        name: `Deck ${i}`,
        heroLevel: i === 7 ? 99 : i,
      });
    }
    expect(list).toHaveLength(MAX_CUSTOM_DECK_SLOTS);
    expect(list[0].heroLevel).toBe(10);

    // Updating existing slot keeps length steady
    const updated = upsertSavedDeck(list, { ...list[0], name: 'Renamed Deck' });
    expect(updated).toHaveLength(MAX_CUSTOM_DECK_SLOTS);
    expect(updated[0].name).toBe('Renamed Deck');

    // Deleting removes the right slot
    const afterDelete = deleteSavedDeck(updated, updated[0].id);
    expect(afterDelete).toHaveLength(MAX_CUSTOM_DECK_SLOTS - 1);
  });

  it('serializes and restores all 6 unlockable Custom Deck Tabs safely', () => {
    const defaults = createDefaultDeckTabs();
    expect(defaults).toHaveLength(6);
    expect(defaults.map((t) => t.unlockLevel)).toEqual([1, 5, 10, 15, 20, 25]);
    defaults[2].name = 'Storm Draft';
    defaults[2].cards = [];
    defaults[2].heroLevel = 10;

    const restored = deserializeDeckTabs(serializeDeckTabs(defaults));
    expect(restored).toHaveLength(6);
    expect(restored[2].name).toBe('Storm Draft');
    expect(restored[2].cards).toEqual([]);
    expect(restored[2].heroLevel).toBe(10);

    // Corrupt JSON gracefully resets to 6 default tabs
    expect(deserializeDeckTabs('bad-json')).toHaveLength(6);

    // Migrates obsolete hero_maui_01 saved decks safely to hero_tumatauenga_02
    const legacyRaw = JSON.stringify([
      {
        tabIndex: 0,
        unlockLevel: 1,
        name: 'Old Maui Deck',
        heroId: 'hero_maui_01',
        heroLevel: 5,
        cards: ['tane_kauri_scout'],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const migrated = deserializeDeckTabs(legacyRaw);
    expect(migrated[0].heroId).toBe('hero_tumatauenga_02');
  });

  it('tracks Maramataka phase indicator rotation & countdown across Rounds 1 → 11 and emits MARAMATAKA_SHIFTED', () => {
    expect(MARAMATAKA_CYCLE.map((p) => p.phase)).toEqual([
      'HOATA',
      'TANGAROA_A_MUA',
      'TAMATEA',
      'RAKAUNUI',
      'WHIRO_MOON',
    ]);

    expect(getMaramatakaStateForRound(1)).toMatchObject({
      currentPhase: 'HOATA',
      phaseIndex: 0,
      roundsRemainingInPhase: 2,
    });
    expect(getMaramatakaStateForRound(2)).toMatchObject({
      currentPhase: 'HOATA',
      phaseIndex: 0,
      roundsRemainingInPhase: 1,
    });
    expect(getMaramatakaStateForRound(3)).toMatchObject({
      currentPhase: 'TANGAROA_A_MUA',
      phaseIndex: 1,
      roundsRemainingInPhase: 2,
    });
    expect(getMaramatakaStateForRound(11)).toMatchObject({
      currentPhase: 'HOATA',
      phaseIndex: 0,
      roundsRemainingInPhase: 2,
    });

    // Live match loop emits MARAMATAKA_SHIFTED when advancing from Round 2 -> Round 3
    let state = createMatch({
      matchId: 's2c_maramataka',
      rngSeed: 'wheel-seed',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_tangaroa_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[2].cardIds],
      enableMaramataka: true,
    });
    state = applyWeroChoice(state, { type: 'FIERCE_CHALLENGE' }, DEFAULT_CATALOG);
    state = runOpeningEnemyTurnIfNeeded(state, DEFAULT_CATALOG).finalState;
    expect(state.maramatakaState?.currentPhase).toBe('HOATA');

    let sawShift = false;
    for (let i = 0; i < 4 && !state.winner; i += 1) {
      const turn = runPlayerCombatAndEnemyTurn(state, DEFAULT_CATALOG);
      state = turn.finalState;
      if (turn.steps.some((st) => st.event?.type === 'MARAMATAKA_SHIFTED')) {
        sawShift = true;
      }
      if (state.roundNumber >= 3) break;
    }
    expect(state.roundNumber).toBeGreaterThanOrEqual(3);
    expect(sawShift).toBe(true);
    expect(state.maramatakaState?.currentPhase).toBe('TANGAROA_A_MUA');
  });

  it('preserves cleared heroId: null drafts through serializeDeckTabs / deserializeDeckTabs', () => {
    const tabs = createDefaultDeckTabs();
    tabs[0] = { ...tabs[0], heroId: null, cards: [] };
    const raw = serializeDeckTabs(tabs);
    const restored = deserializeDeckTabs(raw);
    expect(restored[0].heroId).toBeNull();
    expect(restored[0].cards).toEqual([]);
  });
});
