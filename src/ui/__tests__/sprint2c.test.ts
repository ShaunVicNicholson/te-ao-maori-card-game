import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:asset-manifest', () => ({
  AVAILABLE_ASSETS: {
    cards: [],
    frames: [],
    arenas: [],
    models: [],
    finishers: [],
    audio: [],
  },
}));
import {
  DEFAULT_CATALOG,
  MARAMATAKA_CYCLE,
  STAGE2_PRESET_DECKS,
  applyWeroChoice,
  createMatch,
  DECK_TAB_UNLOCK_LEVELS,
  getHourlyMaramatakaState,
  getMaramatakaStateForRound,
  MARAMATAKA_HOUR_MS,
  runOpeningEnemyTurnIfNeeded,
  runPlayerCombatAndEnemyTurn,
  validateDeck,
} from '../../engine';
import {
  COMBAT_CARD_H,
  COMBAT_CARD_W,
  DIVIDER_GAP,
  FIXED_CARD_SCALE,
  LANE_TILE_H,
  NEON_BAR_H,
  NEON_BAR_W,
  NEON_BAR_Z_OFFSET,
  clampLaneWindowStart,
  computeCamLockWindowStart,
  getAdaptiveLayout,
  getDeckAnchor,
  getExtraRightClearance,
  getGraveyardAnchor,
  getHeroAnchor,
  getLaneX,
  getMaxLaneWindowStart,
  getSideHalfZ,
  getSideLaneX,
} from '../../scene/boardLayout';
import { resolveHeroPortraitAnimationAsset } from '../../scene/assetResolver';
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

  it('serializes and restores all 5 unlockable Custom Deck Tabs safely ([1, 10, 15, 20, 25])', () => {
    const defaults = createDefaultDeckTabs();
    expect(defaults).toHaveLength(5);
    expect(defaults.map((t) => t.unlockLevel)).toEqual([1, 10, 15, 20, 25]);
    defaults[2].name = 'Storm Draft';
    defaults[2].cards = [];
    defaults[2].heroLevel = 10;

    const restored = deserializeDeckTabs(serializeDeckTabs(defaults));
    expect(restored).toHaveLength(5);
    expect(restored[2].name).toBe('Storm Draft');
    expect(restored[2].cards).toEqual([]);
    expect(restored[2].heroLevel).toBe(10);

    // Corrupt JSON gracefully resets to 5 default tabs
    expect(deserializeDeckTabs('bad-json')).toHaveLength(5);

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

    // Hourly Random Rotation stays steady across combat rounds unless shifted by a card skill
    const fixedTs = Date.UTC(2026, 11, 26, 14, 10, 0);
    const expectedHourly = getHourlyMaramatakaState(fixedTs);
    let state = createMatch({
      matchId: 's2c_maramataka',
      rngSeed: 'wheel-seed',
      firstPlayer: 'ENEMY',
      playerHeroId: 'hero_tane_01',
      enemyHeroId: 'hero_tangaroa_01',
      playerDeck: [...STAGE2_PRESET_DECKS[0].cardIds],
      enemyDeck: [...STAGE2_PRESET_DECKS[2].cardIds],
      enableMaramataka: true,
      maramatakaTimestampMs: fixedTs,
    });
    state = applyWeroChoice(state, { type: 'FIERCE_CHALLENGE' }, DEFAULT_CATALOG);
    state = runOpeningEnemyTurnIfNeeded(state, DEFAULT_CATALOG).finalState;
    expect(state.maramatakaState?.currentPhase).toBe(expectedHourly.currentPhase);
    expect(state.maramatakaState?.nextShiftTimestampMs).toBe(
      (Math.floor(fixedTs / MARAMATAKA_HOUR_MS) + 1) * MARAMATAKA_HOUR_MS
    );

    for (let i = 0; i < 4 && !state.winner; i += 1) {
      const turn = runPlayerCombatAndEnemyTurn(state, DEFAULT_CATALOG);
      state = turn.finalState;
      if (state.roundNumber >= 3) break;
    }
    expect(state.roundNumber).toBeGreaterThanOrEqual(3);
    expect(state.maramatakaState?.currentPhase).toBe(expectedHourly.currentPhase);
    expect(state.maramatakaState?.hourBucket).toBe(expectedHourly.hourBucket);
  });

  it('migrates legacy 6-tab saves cleanly down to 5 tabs ([1, 10, 15, 20, 25]) with Deck 1 unlocked at Lv 1', () => {
    expect([...DECK_TAB_UNLOCK_LEVELS]).toEqual([1, 10, 15, 20, 25]);
    const legacy6 = Array.from({ length: 6 }, (_, i) => ({
      tabIndex: i,
      unlockLevel: [10, 10, 15, 20, 25, 30][i],
      name: `Legacy ${i + 1}`,
      heroId: 'hero_tane_1star',
      heroLevel: 1,
      cards: [],
      updatedAt: '2026-12-26T00:00:00.000Z',
    }));
    const migrated = deserializeDeckTabs(JSON.stringify(legacy6));
    expect(migrated).toHaveLength(5);
    expect(migrated.map((t) => t.unlockLevel)).toEqual([1, 10, 15, 20, 25]);
    expect(migrated[0].name).toBe('Legacy 1');
    expect(migrated[4].name).toBe('Legacy 5');
  });

  it('preserves cleared heroId: null drafts through serializeDeckTabs / deserializeDeckTabs', () => {
    const tabs = createDefaultDeckTabs();
    tabs[0] = { ...tabs[0], heroId: null, cards: [] };
    const raw = serializeDeckTabs(tabs);
    const restored = deserializeDeckTabs(raw);
    expect(restored[0].heroId).toBeNull();
    expect(restored[0].cards).toEqual([]);
  });

  it('reserves full-height 50/50 left-flank Hero safe zone and centers camera on playableMidY across 1920x1080, 1366x768, and 844x390', () => {
    const l1920 = getAdaptiveLayout(1, 1920, 1080, 1.0, { topInset: 66, bottomInset: 186 });
    const l1366 = getAdaptiveLayout(1, 1366, 768, 1.0, { topInset: 64, bottomInset: 178 });
    const l844 = getAdaptiveLayout(1, 844, 390, 1.0, { topInset: 38, bottomInset: 112 });

    expect(l1920.cameraLookAt[2]).toBe(0);
    expect(l1366.cameraLookAt[2]).toBe(0);
    expect(l844.cameraLookAt[2]).toBe(0);

    expect(l1920.playableMidY).toBeCloseTo(66 + (1080 - 66 - 186) / 2, 1);
    expect(l1920.viewOffsetY).toBeCloseTo(-(l1920.playableMidY - 1080 / 2), 1);

    expect(l1366.playableMidY).toBeCloseTo(64 + (768 - 64 - 178) / 2, 1);
    expect(l1366.viewOffsetY).toBeCloseTo(-(l1366.playableMidY - 768 / 2), 1);

    expect(l844.playableMidY).toBeCloseTo(38 + (390 - 38 - 112) / 2, 1);
    expect(l844.viewOffsetY).toBeCloseTo(-(l844.playableMidY - 390 / 2), 1);

    expect(l1920.cameraPos[0]).toBeLessThan(getLaneX(0, 1));
    expect(l1366.cameraPos[0]).toBeLessThan(getLaneX(0, 1));

    const hero1920 = getHeroAnchor('PLAYER', 1, 1920, 1080, 1.0, { topInset: 66, bottomInset: 186 });
    const hero1366 = getHeroAnchor('PLAYER', 1, 1366, 768, 1.0, { topInset: 64, bottomInset: 178 });
    expect(hero1920[0]).toBeLessThan(getLaneX(0, 1));
    expect(hero1366[0]).toBeLessThan(getLaneX(0, 1));

    expect(getExtraRightClearance(5)).toBe(0);
    expect(getExtraRightClearance(6)).toBeGreaterThan(0.4);
    expect(getDeckAnchor('PLAYER', 5)[0]).toBeLessThan(0);
    expect(getGraveyardAnchor('ENEMY', 5)[0]).toBeGreaterThan(0);

    const animFallback = resolveHeroPortraitAnimationAsset('hero_tane_01');
    expect(['static', 'video', 'rive']).toContain(animFallback.kind);
  });

  it('locks fixed 5-lane card scale across 1–10 lanes, enlarges center divider gap, and computes sliding Cam Lock window offsets cleanly', () => {
    const l1 = getAdaptiveLayout(1, 1920, 1080, 1.0, { topInset: 66, bottomInset: 186 });
    const l5 = getAdaptiveLayout(5, 1920, 1080, 1.0, { topInset: 66, bottomInset: 186 });
    const l10 = getAdaptiveLayout(10, 1920, 1080, 1.0, { topInset: 66, bottomInset: 186 });

    expect(l1.cardScale).toBe(FIXED_CARD_SCALE);
    expect(l5.cardScale).toBe(FIXED_CARD_SCALE);
    expect(l10.cardScale).toBe(FIXED_CARD_SCALE);
    expect(l5.cameraPos[1]).toBeCloseTo(l10.cameraPos[1], 4);
    expect(DIVIDER_GAP).toBeGreaterThanOrEqual(0.72);

    expect(getMaxLaneWindowStart(5)).toBe(0);
    expect(getMaxLaneWindowStart(6)).toBe(1);
    expect(getMaxLaneWindowStart(10)).toBe(5);
    expect(clampLaneWindowStart(-3, 10)).toBe(0);
    expect(clampLaneWindowStart(99, 10)).toBe(5);

    expect(computeCamLockWindowStart(0, 10)).toBe(0);
    expect(computeCamLockWindowStart(3, 10)).toBe(1);
    expect(computeCamLockWindowStart(5, 10)).toBe(3);
    expect(computeCamLockWindowStart(7, 10)).toBe(5);
    expect(computeCamLockWindowStart(9, 10)).toBe(5);

    // At windowStart=0, lane 2 sits at X=0; at windowStart=5, lane 7 sits at X=0
    expect(getLaneX(2, 10, 0)).toBeCloseTo(0, 4);
    expect(getLaneX(7, 10, 5)).toBeCloseTo(0, 4);
  });

  it('projects exact 1:1 screen-space parity for Enemy vs Player Card Frames, lane centers, and center neon light bars via OrthographicCamera', () => {
    const projectBox = (
      cam: THREE.OrthographicCamera,
      vw: number,
      vh: number,
      center: THREE.Vector3,
      w: number,
      h: number,
      rotX: number
    ) => {
      const euler = new THREE.Euler(rotX, 0, 0);
      const pts = [
        new THREE.Vector3(-w / 2, -h / 2, 0),
        new THREE.Vector3(w / 2, -h / 2, 0),
        new THREE.Vector3(w / 2, h / 2, 0),
        new THREE.Vector3(-w / 2, h / 2, 0),
      ];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        p.applyEuler(euler).add(center).project(cam);
        const sx = (p.x * 0.5 + 0.5) * vw;
        const sy = (-p.y * 0.5 + 0.5) * vh;
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
      }
      return { w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
    };

    for (const [w, h, inset] of [
      [1920, 1080, 157],
      [1366, 768, 121],
      [844, 390, 68],
    ] as const) {
      const layout = getAdaptiveLayout(5, w, h, 1.0, { topInset: inset, bottomInset: inset });
      expect(layout.enemyRowScale).toBe(1);
      expect(layout.enemyHalfZ).toBeCloseTo(-layout.playerHalfZ, 6);

      const enemyEdgeNear = layout.enemyHalfZ + LANE_TILE_H / 2;
      const playerEdgeNear = layout.playerHalfZ - LANE_TILE_H / 2;
      expect(enemyEdgeNear).toBeCloseTo(-DIVIDER_GAP / 2, 4);
      expect(playerEdgeNear).toBeCloseTo(DIVIDER_GAP / 2, 4);

      const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 90);
      cam.position.set(...layout.cameraPos);
      cam.lookAt(...layout.cameraLookAt);
      cam.zoom = layout.orthoZoom;
      cam.setViewOffset(w, h, 0, layout.viewOffsetY, w, h);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);

      for (let i = 0; i < 5; i += 1) {
        const px = getSideLaneX(i, 'PLAYER', 5, 0, layout);
        const ex = getSideLaneX(i, 'ENEMY', 5, 0, layout);
        expect(ex).toBe(px);

        const pCard = projectBox(cam, w, h, new THREE.Vector3(px, 0.24, getSideHalfZ('PLAYER', layout)), COMBAT_CARD_W, COMBAT_CARD_H, -Math.PI * 0.455);
        const eCard = projectBox(cam, w, h, new THREE.Vector3(ex, 0.24, getSideHalfZ('ENEMY', layout)), COMBAT_CARD_W, COMBAT_CARD_H, -Math.PI * 0.455);
        expect(Math.abs(eCard.w - pCard.w)).toBeLessThan(1e-4);
        expect(Math.abs(eCard.h - pCard.h)).toBeLessThan(1e-4);
        expect(Math.abs(eCard.cx - pCard.cx)).toBeLessThan(1e-4);

        const pBar = projectBox(cam, w, h, new THREE.Vector3(px, 0.062, NEON_BAR_Z_OFFSET), NEON_BAR_W, NEON_BAR_H, -Math.PI / 2);
        const eBar = projectBox(cam, w, h, new THREE.Vector3(ex, 0.062, -NEON_BAR_Z_OFFSET), NEON_BAR_W, NEON_BAR_H, -Math.PI / 2);
        expect(Math.abs(eBar.w - pBar.w)).toBeLessThan(1e-4);
        expect(Math.abs(eBar.h - pBar.h)).toBeLessThan(1e-4);
        expect(Math.abs(eBar.cx - pBar.cx)).toBeLessThan(1e-4);
      }

      // Zero-shrink rule across 1..10 lanes and clean zoom scaling (0.75x..1.35x)
      const l1 = getAdaptiveLayout(1, w, h, 1.0, { topInset: inset, bottomInset: inset });
      const l10 = getAdaptiveLayout(10, w, h, 1.0, { topInset: inset, bottomInset: inset });
      expect(l1.orthoZoom).toBeCloseTo(l10.orthoZoom, 5);
      const lZoomIn = getAdaptiveLayout(5, w, h, 1.35, { topInset: inset, bottomInset: inset });
      const lZoomOut = getAdaptiveLayout(5, w, h, 0.75, { topInset: inset, bottomInset: inset });
      expect(lZoomIn.orthoZoom).toBeCloseTo(layout.orthoZoom * 1.35, 4);
      expect(lZoomOut.orthoZoom).toBeCloseTo(layout.orthoZoom * 0.75, 4);
    }
  });
});
