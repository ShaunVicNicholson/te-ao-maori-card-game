import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_CHAPTERS,
  CURRENT_CAMPAIGN_SCHEMA_VERSION,
  DEFAULT_CATALOG,
  applyCampaignDefeat,
  applyCampaignVictory,
  applyCampaignVictoryRewards,
  applyQuickClear,
  canAddCardToCampaignDeck,
  canClaimStarMilestoneChest,
  canQuickClearNode,
  claimStarMilestoneChest,
  computeAutoPlayActions,
  createInitialCampaignProgress,
  createMatch,
  decodeDeckCode,
  deploySingleCard,
  deriveAccountLevelFromXp,
  encodeDeckCode,
  evaluateTohuMastery,
  formatSkillDescription,
  getAccountLevelFromXp,
  getCampaignChapter,
  getCampaignNode,
  getCampaignUnlockHints,
  getChapterStarCount,
  getFrontierCampaignNode,
  getUnlockedCardSlots,
  getXpRequiredForLevel,
  hasUnclaimedStarChest,
  initializeInteractiveMatch,
  isNodeUnlocked,
  purchaseStageSupportPack,
  resolveCampaignBattleLaunch,
  resolveInitialCampaignSelection,
  runPlayerCombatAndEnemyTurn,
  setLastPlayedCampaignLocation,
  stepDeployUnits,
  stepLaneCombat,
  xpToNextLevel,
  type CustomDeckTab,
  type LaneState,
  type LaneUnit,
  type MatchState,
} from '../index';
import {
  deserializeCampaignProgress,
  serializeCampaignProgress,
} from '../../ui/campaignStore';

function makeEmptyLane(laneIndex: LaneState['laneIndex']): LaneState {
  return {
    laneIndex,
    playerTerrain: 'NEUTRAL',
    enemyTerrain: 'NEUTRAL',
    playerSide: null,
    enemySide: null,
    playerLaneStatuses: [],
    enemyLaneStatuses: [],
  };
}

function makeUnit(cardId: string, instanceId: string, overrides?: Partial<LaneUnit>): LaneUnit {
  const def = DEFAULT_CATALOG.cards[cardId];
  return {
    instanceId,
    cardId,
    currentAtk: def.baseAtk,
    currentHp: def.baseHp,
    maxHp: def.baseHp,
    level: 10,
    activeStatuses: [],
    ...overrides,
  };
}

function makeBaseState(overrides?: Partial<MatchState>): MatchState {
  const base = createMatch({
    matchId: 'v040_test',
    rngSeed: 'v040-seed',
    firstPlayer: 'PLAYER',
    playerHeroId: 'hero_tangaroa_01',
    enemyHeroId: 'hero_whiro_01',
    playerDeck: ['tane_kauri_scout', 'tane_ngahere_runner'],
    enemyDeck: ['whiro_shadow_imp', 'whiro_fallen_toa'],
    shuffleDecks: false,
  });
  return {
    ...base,
    activeSide: 'PLAYER',
    activePhase: 'DEPLOY',
    lanes: [makeEmptyLane(0), makeEmptyLane(1), makeEmptyLane(2)],
    playerHand: [],
    enemyHand: [
      { cardId: 'whiro_shadow_imp', currentWait: 2 },
      { cardId: 'whiro_fallen_toa', currentWait: 2 },
    ],
    enemyHandCount: 2,
    playerDeck: ['tane_kauri_scout'],
    enemyDeck: ['whiro_curse_weaver'],
    eventLog: [],
    ...overrides,
  };
}

describe('Milestone v0.4.0 — Live Send-to-Deck & Forced Discard Skills + Bilingual Formatting', () => {
  it('preserves exact 88 creature and 25 hero counts and formats all 88 cards cleanly across all 3 languages', () => {
    const cards = Object.values(DEFAULT_CATALOG.cards);
    const heroes = Object.values(DEFAULT_CATALOG.heroes);
    expect(cards).toHaveLength(88);
    expect(heroes).toHaveLength(25);

    const forbiddenTokens = [
      'SEND_TO_DECK',
      'DISCARD_CARD',
      'LANE_ENEMY',
      'ENEMY_HERO',
      'FRIENDLY_HERO',
      'FRIENDLY_GRAVEYARD',
      'ENEMY_GRAVEYARD',
      'GRAVEYARD_SEAL',
      'MAKUTU_LOCKED_LANE',
      'MAKUTU_BACKLASH',
    ];

    for (const card of cards) {
      for (const sk of card.skills) {
        for (const lang of ['EN', 'REO_RUA', 'TE_REO'] as const) {
          const text = formatSkillDescription(sk, lang);
          expect(text.length, `${card.id}/${sk.id}/${lang} empty`).toBeGreaterThan(12);
          for (const tok of forbiddenTokens) {
            expect(text, `${card.id}/${sk.id}/${lang} leaked ${tok}`).not.toContain(tok);
          }
        }
      }
    }
  });

  it('wires SEND_TO_DECK_TOP on tangaroa_paua_diver (ON_DEPLOY) and tawhiri_nga_hau_e_wha (ON_ATTACK)', () => {
    // 1. Pāua Diver deploys and returns opposing unit to TOP of Enemy Deck
    let s1 = makeBaseState({
      playerHand: [{ cardId: 'tangaroa_paua_diver', currentWait: 0 }],
    });
    s1.lanes[0].enemySide = makeUnit('whiro_fallen_toa', 'e_toa');
    s1 = stepDeployUnits(s1, { playerDeployIndices: [0] });

    expect(s1.lanes[0].enemySide).toBeNull();
    expect(s1.enemyDeck[0]).toBe('whiro_fallen_toa');
    expect(
      s1.eventLog?.some((e) => e.type === 'CARD_SENT_TO_DECK' && e.payload.position === 'TOP')
    ).toBe(true);

    // 2. Ngā Hau e Whā triggers SEND_TO_DECK_TOP on attack
    let s2 = makeBaseState({ activePhase: 'COMBAT' });
    s2.lanes[0].playerSide = makeUnit('tawhiri_nga_hau_e_wha', 'p_hau');
    s2.lanes[0].enemySide = makeUnit('whiro_shadow_imp', 'e_imp');
    s2 = stepLaneCombat(s2);

    expect(s2.enemyDeck[0]).toBe('whiro_shadow_imp');
    expect(
      s2.eventLog?.some((e) => e.type === 'CARD_SENT_TO_DECK' && e.payload.position === 'TOP')
    ).toBe(true);
  });

  it('wires SEND_TO_DECK_BOTTOM on tangaroa_taniwha_moana and multi_kupe (ON_DEPLOY)', () => {
    for (const cardId of ['tangaroa_taniwha_moana', 'multi_kupe'] as const) {
      let s = makeBaseState({
        playerHand: [{ cardId, currentWait: 0 }],
      });
      s.lanes[0].enemySide = makeUnit('whiro_rarohenga_lord', 'e_lord');
      s = stepDeployUnits(s, { playerDeployIndices: [0] });

      expect(s.enemyDeck[s.enemyDeck.length - 1], `${cardId} should bury enemy at bottom`).toBe(
        'whiro_rarohenga_lord'
      );
      expect(
        s.eventLog?.some((e) => e.type === 'CARD_SENT_TO_DECK' && e.payload.position === 'BOTTOM')
      ).toBe(true);
    }
  });

  it('wires DISCARD_CARD on whiro_nuku_mai_tore, whiro_kahui_tipua (ON_DEPLOY), and whiro_kurangaituku (ON_ATTACK)', () => {
    for (const cardId of ['whiro_nuku_mai_tore', 'whiro_kahui_tipua'] as const) {
      let s = makeBaseState({
        activeSide: 'PLAYER',
        playerHand: [{ cardId, currentWait: 0 }],
        enemyHand: [
          { cardId: 'tane_kauri_scout', currentWait: 1 },
          { cardId: 'tane_ngahere_runner', currentWait: 2 },
        ],
        enemyHandCount: 2,
      });
      s = stepDeployUnits(s, { playerDeployIndices: [0] });

      expect(s.enemyHand, `${cardId} should discard 1 enemy hand card`).toHaveLength(1);
      expect(s.enemyGraveyard).toHaveLength(1);
      expect(s.eventLog?.some((e) => e.type === 'CARD_DISCARDED')).toBe(true);
    }

    let s3 = makeBaseState({
      activePhase: 'COMBAT',
      enemyHand: [{ cardId: 'tane_kauri_scout', currentWait: 1 }],
      enemyHandCount: 1,
    });
    s3.lanes[0].playerSide = makeUnit('whiro_kurangaituku', 'p_kura');
    s3.lanes[0].enemySide = makeUnit('tane_totara_warden', 'e_ward');
    s3 = stepLaneCombat(s3);

    expect(s3.enemyHand).toHaveLength(0);
    expect(s3.enemyGraveyard).toContain('tane_kauri_scout');
    expect(s3.eventLog?.some((e) => e.type === 'CARD_DISCARDED')).toBe(true);
  });
});

describe('Milestone v0.4.0 — Pure Deterministic 1-Click Deck Share Codes', () => {
  it('round-trips mono and multi-trait decks with exact Hero, Level, and card list', () => {
    const sample = {
      heroId: 'hero_tangaroa_01',
      heroLevel: 5,
      cardIds: [
        'tangaroa_paua_diver',
        'tangaroa_taniwha_moana',
        'multi_kupe',
        'whiro_nuku_mai_tore',
        'tipua_maui',
      ],
    };
    const code = encodeDeckCode(sample, DEFAULT_CATALOG);
    expect(code.startsWith('KAITIAKI-V1-')).toBe(true);

    const decoded = decodeDeckCode(code, DEFAULT_CATALOG, { accountLevel: 100 });
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.deck).toEqual(sample);
      expect(decoded.validation.isBattleReady).toBe(true);
    }
  });

  it('rejects tampered checksums, malformed strings, and decks exceeding Account Level slots/cost', () => {
    const valid = encodeDeckCode(
      {
        heroId: 'hero_tane_1star',
        heroLevel: 1,
        cardIds: [
          'tangaroa_taniwha_moana',
          'multi_kupe',
          'whiro_kurangaituku',
          'tane_kauri_scout',
        ],
      },
      DEFAULT_CATALOG
    );

    // Tampered checksum
    const tampered = `${valid.slice(0, -1)}${valid.endsWith('A') ? 'B' : 'A'}`;
    expect(decodeDeckCode(tampered, DEFAULT_CATALOG).ok).toBe(false);

    // Bad prefix / malformed
    expect(decodeDeckCode('NOT-A-CODE', DEFAULT_CATALOG).ok).toBe(false);
    expect(decodeDeckCode('KAITIAKI-V1-bad', DEFAULT_CATALOG).ok).toBe(false);

    // Exceeds Lv 1 Account slot limit (1 slot)
    const lv1Check = decodeDeckCode(valid, DEFAULT_CATALOG, { accountLevel: 1 });
    expect(lv1Check.ok).toBe(false);
    if (!lv1Check.ok) {
      expect(lv1Check.error.toLowerCase()).toContain('slot');
    }

    // Valid at Lv 100
    expect(decodeDeckCode(valid, DEFAULT_CATALOG, { accountLevel: 100 }).ok).toBe(true);
  });
});

describe('Milestone v0.4.0 — Aotearoa Story Campaign (10 Stages / Location, Fair Boss Parity & 3-Tier Star Chests)', () => {
  it('defines 3 playable chapters (30 encounters: 10 per location) with fair Boss deck-size parity and 6 locked preview chapters', () => {
    expect(CAMPAIGN_CHAPTERS).toHaveLength(9);
    const playable = CAMPAIGN_CHAPTERS.filter((c) => c.playable);
    const locked = CAMPAIGN_CHAPTERS.filter((c) => !c.playable);
    expect(playable).toHaveLength(3);
    expect(locked).toHaveLength(6);
    expect(playable.every((c) => c.nodes.length === 10)).toBe(true);
    expect(playable.every((c) => (c.starMilestoneChests ?? []).length === 3)).toBe(true);

    // Only ch1_1 is the interactive Basics Tutorial stage
    expect(playable[0].nodes.filter((n) => n.isTutorialStage)).toHaveLength(1);
    expect(playable[0].nodes[0].id).toBe('ch1_1');
    expect(playable[0].nodes[0].isTutorialStage).toBe(true);

    // Fair Boss Parity: Ch 1 <= 6, Ch 2 STRICTLY <= 8 (never 10!), Ch 3 = 10
    expect(getCampaignNode('ch1_10')!.enemyDeck.length).toBeLessThanOrEqual(6);
    expect(getCampaignNode('ch2_10')!.enemyDeck.length).toBeLessThanOrEqual(8);
    expect(getCampaignNode('ch3_10')!.enemyDeck.length).toBe(10);

    // All 9 Chapters report 30 max Tohu Stars on Overworld
    const fresh = createInitialCampaignProgress();
    for (const ch of CAMPAIGN_CHAPTERS) {
      expect(getChapterStarCount(fresh, ch.id)).toEqual({ earnedStars: 0, maxStars: 30 });
    }
  });

  it('evaluates Tohu 1/2/3 stars, unlocks next nodes, grants starter Koha, Quick Clear & 3-Tier Star Milestone Chests (10★ / 20★ / 30★)', () => {
    const ch1n1 = getCampaignNode('ch1_1')!;
    const ch1n2 = getCampaignNode('ch1_2')!;
    let progress = createInitialCampaignProgress();
    expect(progress.campaignSchemaVersion).toBe(CURRENT_CAMPAIGN_SCHEMA_VERSION);
    expect(progress.accountLevel).toBe(1);
    expect(progress.koha).toBe(0);
    expect(isNodeUnlocked('ch1_1', progress)).toBe(true);
    expect(isNodeUnlocked('ch1_2', progress)).toBe(false);
    expect(canQuickClearNode('ch1_1', progress)).toBe(false);

    // Win Stage 1 within 6 rounds losing 0 units -> 3/3 Tohu stars + starter +150 Koha
    const winState = makeBaseState({
      winner: 'PLAYER',
      roundNumber: 4,
      playerGraveyard: [],
      playerExiled: [],
    });
    const eval3 = evaluateTohuMastery(winState, ch1n1);
    expect(eval3).toEqual({ tohu1: true, tohu2: true, tohu3: true, stars: 3 });

    const res = applyCampaignVictory(progress, ch1n1, eval3);
    progress = res.nextProgress;
    expect(res.newlyEarnedStars).toBe(3);
    expect(res.kohaAwarded).toBe(150);
    expect(progress.koha).toBe(150);
    expect(res.leveledUp).toBe(true);
    // ch1_1 firstClear (95) + Tohu 2 (+30) + Tohu 3 (+50) = 175 XP >= 120 -> Lv 2 (Slot 2 unlocked)
    expect(res.tohuBonusXp).toBe(80);
    expect(res.xpGained).toBe(175);
    expect(progress.accountLevel).toBe(2);
    expect(getUnlockedCardSlots(progress.accountLevel)).toBe(3);
    expect(isNodeUnlocked('ch1_2', progress)).toBe(true);
    expect(canQuickClearNode('ch1_1', progress)).toBe(true);

    // Te Kete Koha Stage Support Pack purchase deducts Koha & guarantees unowned card
    const packBuy = purchaseStageSupportPack(progress, ch1n2);
    expect(packBuy).not.toBeNull();
    expect(packBuy!.kohaSpent).toBe(ch1n2.supportPack!.kohaCost);
    expect(packBuy!.isDuplicate).toBe(false);
    expect(packBuy!.nextProgress.unlockedCardIds).toContain(packBuy!.cardId);
    expect(packBuy!.nextProgress.koha).toBe(150 - ch1n2.supportPack!.kohaCost);

    // Quick Clear awards repeat XP/Mauri/Ink
    const beforeMauri = progress.mauriPoints;
    const qc = applyQuickClear(progress, ch1n1);
    expect(qc).not.toBeNull();
    progress = qc!.nextProgress;
    expect(progress.mauriPoints).toBe(beforeMauri + ch1n1.repeatReward.mauriPoints);

    // Loss grants 0 stars
    const lossEval = evaluateTohuMastery({ ...winState, winner: 'ENEMY' }, ch1n2);
    expect(lossEval).toEqual({ tohu1: false, tohu2: false, tohu3: false, stars: 0 });

    // Milestone Chest 10★ unlocks after 4x 3★ clears (12★)
    expect(canClaimStarMilestoneChest(progress, 'ch1_far_north', 10)).toBe(false);
    expect(hasUnclaimedStarChest(progress, 'ch1_far_north')).toBe(false);
    for (const id of ['ch1_2', 'ch1_3', 'ch1_4']) {
      const node = getCampaignNode(id)!;
      progress = applyCampaignVictory(progress, node, { tohu1: true, tohu2: true, tohu3: true, stars: 3 }).nextProgress;
    }
    const ch1Def = getCampaignChapter('ch1_far_north')!;
    expect(canClaimStarMilestoneChest(progress, 'ch1_far_north', 10)).toBe(true);
    expect(hasUnclaimedStarChest(progress, 'ch1_far_north')).toBe(true);
    expect(canClaimStarMilestoneChest(progress, 'ch1_far_north', 20)).toBe(false);

    const chest10 = claimStarMilestoneChest(progress, ch1Def, 10);
    expect(chest10).not.toBeNull();
    expect(chest10!.rewards.mauriPoints).toBe(200);
    expect(chest10!.rewards.koha).toBe(60);
    expect(chest10!.rewards.xp).toBe(120);
    // Double-claim blocked
    expect(claimStarMilestoneChest(chest10!.nextProgress, ch1Def, 10)).toBeNull();

    // Clear remaining stages 5..10 -> 30/30 ★ unlocks 20★ Pounamu Waka & 30★ Waka Huia Rangatira
    progress = chest10!.nextProgress;
    for (const id of ['ch1_5', 'ch1_6', 'ch1_7', 'ch1_8', 'ch1_9', 'ch1_10']) {
      const node = getCampaignNode(id)!;
      progress = applyCampaignVictory(progress, node, { tohu1: true, tohu2: true, tohu3: true, stars: 3 }).nextProgress;
    }
    expect(getChapterStarCount(progress, 'ch1_far_north')).toEqual({ earnedStars: 30, maxStars: 30 });

    const chest20 = claimStarMilestoneChest(progress, ch1Def, 20);
    expect(chest20).not.toBeNull();
    expect(chest20!.rewards.heroShards).toBe(20);
    expect(chest20!.rewards.heroLevelGained).toBe(1);
    expect(chest20!.nextProgress.campaignProgressionDeck.heroLevel).toBe(2);

    const chest30 = claimStarMilestoneChest(chest20!.nextProgress, ch1Def, 30);
    expect(chest30).not.toBeNull();
    expect(chest30!.rewards.rewardCardId).toBe('tane_kereru_messenger');
    expect(chest30!.nextProgress.unlockedCardIds).toContain('tane_kereru_messenger');

    // Duplicate 30★ card grants +250 Mauri bonus
    const ch2Def = getCampaignChapter('ch2_waipoua')!;
    let ch2Prog: typeof progress = {
      ...chest30!.nextProgress,
      unlockedCardIds: [...chest30!.nextProgress.unlockedCardIds, 'tane_taniwha_awa'],
    };
    for (let i = 1; i <= 10; i += 1) {
      ch2Prog = applyCampaignVictory(ch2Prog, getCampaignNode(`ch2_${i}`)!, {
        tohu1: true, tohu2: true, tohu3: true, stars: 3,
      }).nextProgress;
    }
    const ch2Chest30 = claimStarMilestoneChest(ch2Prog, ch2Def, 30);
    expect(ch2Chest30).not.toBeNull();
    expect(ch2Chest30!.rewards.duplicateMauriBonus).toBe(250);

    // Ch 3 30★ unlocks 5★ Mythic Taniwha Moana
    const ch3Def = getCampaignChapter('ch3_moana')!;
    let ch3Prog = createInitialCampaignProgress();
    for (let i = 1; i <= 10; i += 1) {
      ch3Prog = applyCampaignVictory(ch3Prog, getCampaignNode(`ch3_${i}`)!, {
        tohu1: true, tohu2: true, tohu3: true, stars: 3,
      }).nextProgress;
    }
    const ch3Chest30 = claimStarMilestoneChest(ch3Prog, ch3Def, 30);
    expect(ch3Chest30).not.toBeNull();
    expect(ch3Chest30!.rewards.rewardCardId).toBe('tangaroa_taniwha_moana');
    expect(ch3Chest30!.nextProgress.unlockedCardIds).toContain('tangaroa_taniwha_moana');

    // XP progression curve stays monotonic up to Lv 100
    expect(getAccountLevelFromXp(0).level).toBe(1);
    expect(getAccountLevelFromXp(getXpRequiredForLevel(100)).level).toBe(100);
    expect(getAccountLevelFromXp(100_000_000).level).toBe(100);
  });

  it('persists lastPlayedChapterId, lastPlayedNodeId & Tohu stars across v2 reload and cleanly resets legacy v1 saves', () => {
    // 1. Fresh save defaults to Chapter 1 / Stage 1
    const fresh = createInitialCampaignProgress();
    expect(fresh.lastPlayedChapterId).toBeNull();
    expect(fresh.lastPlayedNodeId).toBeNull();
    expect(resolveInitialCampaignSelection(fresh)).toEqual({
      chapterId: 'ch1_far_north',
      nodeId: 'ch1_1',
    });

    // 2. Victory on Stage 1 updates lastPlayed* and keeps stars intact
    const ch1n1 = getCampaignNode('ch1_1')!;
    const ch1n2 = getCampaignNode('ch1_2')!;
    const ch2n2 = getCampaignNode('ch2_2')!;
    let p = applyCampaignVictory(fresh, ch1n1, {
      tohu1: true,
      tohu2: true,
      tohu3: true,
      stars: 3,
    }).nextProgress;
    expect(p.lastPlayedChapterId).toBe('ch1_far_north');
    expect(p.lastPlayedNodeId).toBe('ch1_1');

    // 3. Frontier fallback when lastPlayed* is null
    const legacyNoLast = { ...p, lastPlayedChapterId: null, lastPlayedNodeId: null };
    expect(getFrontierCampaignNode(legacyNoLast)?.id).toBe('ch1_2');
    expect(resolveInitialCampaignSelection(legacyNoLast)).toEqual({
      chapterId: 'ch1_far_north',
      nodeId: 'ch1_2',
    });

    // 4. Selecting Chapter 2 / Stage 2 persists across v2 serialize/deserialize reload
    p = setLastPlayedCampaignLocation(p, ch2n2.chapterId, ch2n2.id);
    const rehydrated = deserializeCampaignProgress(serializeCampaignProgress(p));
    expect(rehydrated.campaignSchemaVersion).toBe(CURRENT_CAMPAIGN_SCHEMA_VERSION);
    expect(rehydrated.lastPlayedChapterId).toBe('ch2_waipoua');
    expect(rehydrated.lastPlayedNodeId).toBe('ch2_2');
    expect(rehydrated.nodeRecords['ch1_1']?.stars).toBe(3);
    expect(rehydrated.koha).toBe(150);
    expect(resolveInitialCampaignSelection(rehydrated)).toEqual({
      chapterId: 'ch2_waipoua',
      nodeId: 'ch2_2',
    });

    // 5. Legacy v1 save (without campaignSchemaVersion >= 2) cleanly resets to Account Lv 1 v2
    const legacyV1 = JSON.stringify({
      accountXp: 9999,
      accountLevel: 9,
      mauriPoints: 5000,
      taMokoInk: 300,
      unlockedHeroIds: ['hero_tane_1star', 'hero_tane_3star'],
      nodeRecords: {
        ch1_n1: { tohu1: true, tohu2: true, tohu3: true, stars: 3, clears: 1 },
      },
      claimedChapterChests: ['ch1_far_north'],
    });
    const resetState = deserializeCampaignProgress(legacyV1);
    expect(resetState.campaignSchemaVersion).toBe(CURRENT_CAMPAIGN_SCHEMA_VERSION);
    expect(resetState.accountLevel).toBe(1);
    expect(resetState.accountXp).toBe(0);
    expect(resetState.mauriPoints).toBe(0);
    expect(resetState.koha).toBe(0);
    expect(resetState.nodeRecords).toEqual({});
    expect(resetState.claimedStarChests).toEqual({});
    expect(resetState.unlockedHeroIds).toEqual(['hero_tane_1star']);

    // 6. Quick Clear anchors lastPlayed* on the cleared node without wiping other fields
    const qc = applyQuickClear(rehydrated, ch1n1);
    expect(qc).not.toBeNull();
    expect(qc!.nextProgress.lastPlayedChapterId).toBe('ch1_far_north');
    expect(qc!.nextProgress.lastPlayedNodeId).toBe('ch1_1');
    expect(qc!.nextProgress.nodeRecords['ch1_1']?.stars).toBe(3);

    // 7. Victory on ch1_2 updates lastPlayed* cleanly
    const v2 = applyCampaignVictory(qc!.nextProgress, ch1n2, {
      tohu1: true,
      tohu2: false,
      tohu3: false,
      stars: 1,
    });
    expect(v2.nextProgress.lastPlayedChapterId).toBe('ch1_far_north');
    expect(v2.nextProgress.lastPlayedNodeId).toBe('ch1_2');
  });

  it('guarantees valid IDs on all 30 nodes (rewards, tacticalClues, supportPack & 30★ chests) and enforces player-owned deck launch', () => {
    const playable = CAMPAIGN_CHAPTERS.filter((c) => c.playable);
    expect(playable).toHaveLength(3);
    for (const ch of playable) {
      for (const chest of ch.starMilestoneChests ?? []) {
        if (chest.rewardCardId) {
          expect(DEFAULT_CATALOG.cards[chest.rewardCardId]).toBeDefined();
        }
      }
      for (const node of ch.nodes) {
        expect(DEFAULT_CATALOG.heroes[node.enemyHeroId], `${node.id} bad hero`).toBeDefined();
        for (const cid of node.enemyDeck) {
          expect(DEFAULT_CATALOG.cards[cid], `${node.id} bad enemy card ${cid}`).toBeDefined();
        }
        expect(node.firstClearCardRewardId, `${node.id} missing firstClearCardRewardId`).toBeTruthy();
        expect(
          DEFAULT_CATALOG.cards[node.firstClearCardRewardId],
          `${node.id} invalid card ${node.firstClearCardRewardId}`
        ).toBeDefined();
        if (node.firstClearHeroRewardId) {
          expect(
            DEFAULT_CATALOG.heroes[node.firstClearHeroRewardId],
            `${node.id} invalid hero ${node.firstClearHeroRewardId}`
          ).toBeDefined();
        }
        if (!node.isTutorialStage) {
          expect(node.tacticalClues?.en, `${node.id} missing tacticalClues.en`).toBeTruthy();
          expect(node.tacticalClues?.mi, `${node.id} missing tacticalClues.mi`).toBeTruthy();
          expect(node.supportPack?.cardPool.length, `${node.id} missing supportPack`).toBeGreaterThan(0);
          for (const cid of node.supportPack!.cardPool) {
            expect(DEFAULT_CATALOG.cards[cid], `${node.id} bad pack card ${cid}`).toBeDefined();
          }
        }
        expect((node as unknown as Record<string, unknown>).playerDeckOverride).toBeUndefined();
      }
    }

    const hints = getCampaignUnlockHints();
    expect(hints.cards['tane_kiwi_po']).toBe('Ch 1-1');
    expect(hints.heroes['hero_tane_2star']).toBe('Ch 1-10 Boss');
    expect(hints.heroes['hero_tangaroa_3star']).toBe('Ch 3-10 Boss');
    expect(hints.cards['tane_kereru_messenger']).toBe('Ch 1 (30★ Chest)');
    expect(hints.cards['tane_taniwha_awa']).toBe('Ch 2 (30★ Chest)');
    expect(hints.cards['tangaroa_taniwha_moana']).toBe('Ch 3 (30★ Chest)');

    // Fresh starter save has starter hero + starter cards
    let p = createInitialCampaignProgress();
    expect(p.unlockedHeroIds).toContain('hero_tane_1star');
    expect(p.unlockedCardIds).toContain('tane_kauri_scout');
    expect(p.unlockedCardIds).toContain('tane_ngahere_runner');

    const ch1n1 = getCampaignNode('ch1_1')!;
    const eval3 = { tohu1: true, tohu2: true, tohu3: true, stars: 3 as const };
    const first = applyCampaignVictoryRewards(p, ch1n1, eval3);
    expect(first.newlyUnlockedCardId).toBe('tane_kiwi_po');
    expect(first.tohuBonusXp).toBe(80);
    expect(first.xpGained).toBe(ch1n1.firstClearReward.xp + 80);
    expect(first.nextProgress.unlockedCardIds).toContain('tane_kiwi_po');
    expect(first.nextProgress.accountLevel).toBeGreaterThanOrEqual(2);

    // Replay does NOT duplicate unlocked card or emit newlyUnlockedCardId again
    const replay = applyCampaignVictoryRewards(first.nextProgress, ch1n1, eval3);
    expect(replay.newlyUnlockedCardId).toBeUndefined();
    expect(
      replay.nextProgress.unlockedCardIds.filter((id) => id === 'tane_kiwi_po')
    ).toHaveLength(1);

    // Boss first clear unlocks both card AND hero
    const ch1n10 = getCampaignNode('ch1_10')!;
    const bossWin = applyCampaignVictoryRewards(replay.nextProgress, ch1n10, eval3);
    expect(bossWin.newlyUnlockedCardId).toBe('tane_patupaiarehe_weaver');
    expect(bossWin.newlyUnlockedHeroId).toBe('hero_tane_2star');
    expect(bossWin.nextProgress.unlockedHeroIds).toContain('hero_tane_2star');

    // resolveCampaignBattleLaunch strictly uses campaignProgressionDeck below Lv 10
    const quickCustomTab: CustomDeckTab = {
      tabIndex: 0,
      unlockLevel: 10,
      name: 'Sneaky Quick Battle Deck',
      heroId: 'hero_tumatauenga_02',
      heroLevel: 10,
      cards: [{ cardId: 'tane_kiwi_po', level: 1, hasLv10Breakthrough: false, hasActive4thSkill: false }],
      updatedAt: '2026-12-26T00:00:00.000Z',
    };
    const launchAtLv1 = resolveCampaignBattleLaunch(p, ch1n1, {
      customTab: quickCustomTab,
    });
    expect(launchAtLv1.ok).toBe(true);
    if (launchAtLv1.ok) {
      expect(launchAtLv1.setup.playerHeroId).toBe('hero_tane_1star');
      expect(launchAtLv1.setup.playerCardIds).toEqual(['tane_kauri_scout', 'tane_ngahere_runner']);
    }

    // canAddCardToCampaignDeck checks slot & cost limits cleanly (Lv 1 starts with 2/2 slots filled!)
    const fullAtLv1 = canAddCardToCampaignDeck(p, 'tane_kiwi_po');
    expect(fullAtLv1.ok).toBe(false);
    expect(fullAtLv1.reason).toBe('SLOTS_FULL');

    const okAtLv2 = canAddCardToCampaignDeck(first.nextProgress, 'tane_kiwi_po');
    expect(okAtLv2.ok).toBe(true);
    expect(okAtLv2.nextDeck?.cards.map((c) => c.cardId)).toEqual([
      'tane_kauri_scout',
      'tane_ngahere_runner',
      'tane_kiwi_po',
    ]);

    // At Account Lv 10, unlocked Custom Deck Tabs (Tabs 1–2) launch cleanly; Tab 3 (Lv 15) is rejected
    const lv10Progress = {
      ...bossWin.nextProgress,
      accountXp: getXpRequiredForLevel(10),
      accountLevel: 10,
      unlockedHeroIds: [...bossWin.nextProgress.unlockedHeroIds, 'hero_tumatauenga_02'],
    };
    const launchCustomOk = resolveCampaignBattleLaunch(lv10Progress, ch1n1, {
      customTab: quickCustomTab,
    });
    expect(launchCustomOk.ok).toBe(true);
    if (launchCustomOk.ok) {
      expect(launchCustomOk.setup.playerHeroId).toBe('hero_tumatauenga_02');
      expect(launchCustomOk.setup.playerCardIds).toEqual(['tane_kiwi_po']);
    }
    const lockedTab3: CustomDeckTab = { ...quickCustomTab, tabIndex: 2, unlockLevel: 15 };
    expect(resolveCampaignBattleLaunch(lv10Progress, ch1n1, { customTab: lockedTab3 }).ok).toBe(false);

    // Valid v2 save recalibrates inflated accountLevel from XP
    const v2Inflated = JSON.stringify({
      campaignSchemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
      accountXp: 175,
      accountLevel: 11,
      mauriPoints: 160,
      taMokoInk: 20,
      koha: 150,
      unlockedHeroIds: ['hero_tane_1star'],
      nodeRecords: {
        ch1_1: { tohu1: true, tohu2: true, tohu3: true, stars: 3, clears: 1 },
      },
      claimedStarChests: {},
      lastPlayedChapterId: 'ch1_far_north',
      lastPlayedNodeId: 'ch1_1',
    });
    const migrated = deserializeCampaignProgress(v2Inflated);
    expect(migrated.unlockedCardIds).toContain('tane_kauri_scout');
    expect(migrated.unlockedCardIds).toContain('tane_kiwi_po');
    expect(migrated.accountLevel).toBe(2);
    expect(migrated.campaignProgressionDeck.heroId).toBe('hero_tane_1star');
  });

  it('enforces exact escalating quadratic XP curve (Lv 10 = 13,680 XP) and realistic 10-win pacing (Lv 3–4, < 5)', () => {
    expect(xpToNextLevel(1)).toBe(120);
    expect(xpToNextLevel(2)).toBe(260);
    expect(xpToNextLevel(3)).toBe(490);
    expect(xpToNextLevel(4)).toBe(810);
    expect(xpToNextLevel(9)).toBe(3760);

    expect(getXpRequiredForLevel(2)).toBe(120);
    expect(getXpRequiredForLevel(3)).toBe(380);
    expect(getXpRequiredForLevel(4)).toBe(870);
    expect(getXpRequiredForLevel(5)).toBe(1680);
    expect(getXpRequiredForLevel(10)).toBe(13680);

    expect(deriveAccountLevelFromXp(13679).accountLevel).toBe(9);
    expect(deriveAccountLevelFromXp(13680).accountLevel).toBe(10);

    // Simulate clearing all 10 Chapter 1 first-clear victories (with 2★ average)
    const nodes = Array.from({ length: 10 }, (_, i) => getCampaignNode(`ch1_${i + 1}`)!);

    let p = createInitialCampaignProgress();
    for (const n of nodes) {
      p = applyCampaignVictoryRewards(p, n, {
        tohu1: true,
        tohu2: true,
        tohu3: false,
        stars: 2,
      }).nextProgress;
    }
    expect(p.accountLevel).toBeGreaterThanOrEqual(3);
    expect(p.accountLevel).toBeLessThan(5);

    // One-time Tohu 3 bonus (+50) awarded once, NOT on repeat clear
    const ch1n1 = getCampaignNode('ch1_1')!;
    const earnTohu3 = applyCampaignVictoryRewards(p, ch1n1, {
      tohu1: true,
      tohu2: true,
      tohu3: true,
      stars: 3,
    });
    expect(earnTohu3.tohuBonusXp).toBe(50);
    const repeatTohu3 = applyCampaignVictoryRewards(earnTohu3.nextProgress, ch1n1, {
      tohu1: true,
      tohu2: true,
      tohu3: true,
      stars: 3,
    });
    expect(repeatTohu3.tohuBonusXp).toBe(0);
    expect(repeatTohu3.xpGained).toBe(ch1n1.repeatReward.xp);

    // Defeat consolation = 20% of base stage XP
    const defeat = applyCampaignDefeat(repeatTohu3.nextProgress, ch1n1);
    expect(defeat.xpGained).toBe(Math.round(ch1n1.repeatReward.xp * 0.2));
  });

  it('starts Account Lv 1 with 2 valid starter cards (8/10 cost) and wins ch1_1 deterministically via auto-play', () => {
    const fresh = createInitialCampaignProgress();
    expect(getUnlockedCardSlots(1)).toBe(2);
    expect(fresh.campaignProgressionDeck.cards.map((c) => c.cardId)).toEqual([
      'tane_kauri_scout',
      'tane_ngahere_runner',
    ]);
    expect(fresh.unlockedCardIds).toContain('tane_kauri_scout');
    expect(fresh.unlockedCardIds).toContain('tane_ngahere_runner');

    const ch1n1 = getCampaignNode('ch1_1')!;
    expect(ch1n1.enemyHeroId).toBe('hero_whiro_1star');
    expect(ch1n1.enemyHeroHpOverride).toBe(1200);
    expect(ch1n1.enemyDeck).toEqual(['whiro_shadow_imp', 'whiro_nuku_mai_tore']);

    const launch = resolveCampaignBattleLaunch(fresh, ch1n1);
    expect(launch.ok).toBe(true);
    if (!launch.ok) return;

    const baseState = createMatch({
      matchId: 'ch1_1_sim_win',
      rngSeed: 'stage1-tutorial-win',
      playerHeroId: launch.setup.playerHeroId,
      playerHeroLevel: launch.setup.playerHeroLevel,
      playerDeck: launch.setup.playerCardIds,
      enemyHeroId: launch.setup.enemyHeroId,
      enemyHeroLevel: launch.setup.enemyHeroLevel,
      enemyHeroHpOverride: launch.setup.enemyHeroHpOverride,
      enemyDeck: launch.setup.enemyCardIds,
      turnOrderMode: 'PLAYER_FIRST',
    });

    let state = initializeInteractiveMatch(baseState).finalState;

    for (let guard = 0; guard < 35 && !state.winner; guard += 1) {
      const actions = computeAutoPlayActions(state);
      for (const act of actions) {
        if (state.winner) break;
        if (act.type === 'DEPLOY_CARD') {
          state = deploySingleCard(state, 'PLAYER', act.handIndex).state;
        } else {
          state = runPlayerCombatAndEnemyTurn(state).finalState;
        }
      }
    }

    expect(state.winner).toBe('PLAYER');
  });
});
