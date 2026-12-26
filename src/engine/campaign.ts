import rawCampaign from '../data/campaign.json';
import { DEFAULT_CATALOG, getCardDefinition } from './catalog';
import { getMaxDeckCost, getUnlockedCardSlots, getUnlockedDeckTabs, validateDeck } from './deckValidation';
import { MAX_ACCOUNT_LEVEL } from './types';
import type {
  CampaignChapter,
  CampaignNode,
  CampaignProgressState,
  CampaignProgressionDeck,
  CampaignStarMilestoneChest,
  CampaignSupportPack,
  CardCatalog,
  CustomDeckTab,
  DeckCardEntry,
  MatchState,
  StarMilestoneThreshold,
  TohuEvaluationResult,
  TohuObjective,
} from './types';

export const CURRENT_CAMPAIGN_SCHEMA_VERSION = 3;
export const STARTER_UNLOCKED_HERO_IDS = ['hero_tane_1star'] as const;
export const STARTER_UNLOCKED_CARD_IDS = ['tane_kauri_scout', 'tane_ngahere_runner'] as const;
export const DUPLICATE_REWARD_MAURI_BONUS = 250;

export const CAMPAIGN_CHAPTERS: readonly CampaignChapter[] =
  rawCampaign.chapters as unknown as CampaignChapter[];

/**
 * Escalating quadratic XP requirement to advance from `level` to `level + 1`:
 * Lv 1->2: 120 | Lv 2->3: 260 | Lv 3->4: 490 | Lv 4->5: 810 | ... | Lv 9->10: 3,760.
 * Cumulative milestones: Lv 2 = 120, Lv 3 = 380, Lv 4 = 870, Lv 5 = 1,680, Lv 10 = 13,680.
 */
export function xpToNextLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_ACCOUNT_LEVEL - 1, Math.floor(level)));
  return Math.round(120 + (lv - 1) * 95 + Math.pow(lv - 1, 2) * 45);
}

export function getXpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.min(MAX_ACCOUNT_LEVEL, Math.floor(level)));
  if (lv <= 1) return 0;
  let total = 0;
  for (let i = 1; i < lv; i += 1) {
    total += xpToNextLevel(i);
  }
  return total;
}

export function deriveAccountLevelFromXp(totalXp: number): {
  accountLevel: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let accountLevel = 1;
  while (
    accountLevel < MAX_ACCOUNT_LEVEL &&
    safeXp >= getXpRequiredForLevel(accountLevel + 1)
  ) {
    accountLevel += 1;
  }
  const baseXp = getXpRequiredForLevel(accountLevel);
  const nextXp =
    accountLevel >= MAX_ACCOUNT_LEVEL
      ? baseXp
      : getXpRequiredForLevel(accountLevel + 1);
  const currentLevelXp = safeXp - baseXp;
  const nextLevelXp = Math.max(1, nextXp - baseXp);
  const progressPct =
    accountLevel >= MAX_ACCOUNT_LEVEL
      ? 100
      : Math.min(100, Math.max(0, Math.round((currentLevelXp / nextLevelXp) * 100)));
  return {
    accountLevel,
    currentLevelXp,
    nextLevelXp,
    progressPct,
  };
}

export function getAccountLevelFromXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const derived = deriveAccountLevelFromXp(totalXp);
  return {
    level: derived.accountLevel,
    currentLevelXp: derived.currentLevelXp,
    nextLevelXp: derived.nextLevelXp,
    progressPct: derived.progressPct,
  };
}

export function createInitialCampaignProgressionDeck(): CampaignProgressionDeck {
  return {
    heroId: 'hero_tane_1star',
    heroLevel: 1,
    cards: [
      {
        cardId: 'tane_kauri_scout',
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      },
      {
        cardId: 'tane_ngahere_runner',
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      },
    ],
  };
}

export function createInitialCampaignProgress(): CampaignProgressState {
  return {
    campaignSchemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
    accountXp: 0,
    accountLevel: 1,
    mauriPoints: 0,
    taMokoInk: 0,
    koha: 0,
    heroShards: 0,
    purchasedStagePackIds: [],
    unlockedHeroIds: [...STARTER_UNLOCKED_HERO_IDS],
    unlockedCardIds: [...STARTER_UNLOCKED_CARD_IDS],
    campaignProgressionDeck: createInitialCampaignProgressionDeck(),
    nodeRecords: {},
    claimedStarChests: {},
    lastPlayedChapterId: null,
    lastPlayedNodeId: null,
  };
}

export function setLastPlayedCampaignLocation(
  progress: CampaignProgressState,
  chapterId: string | null,
  nodeId: string | null
): CampaignProgressState {
  const validChapter = chapterId && getCampaignChapter(chapterId) ? chapterId : null;
  const nodeObj = nodeId ? getCampaignNode(nodeId) : undefined;
  const resolvedChapterId = nodeObj ? nodeObj.chapterId : validChapter;
  const resolvedNodeId = nodeObj ? nodeObj.id : null;
  if (
    progress.lastPlayedChapterId === resolvedChapterId &&
    progress.lastPlayedNodeId === resolvedNodeId
  ) {
    return progress;
  }
  return {
    ...progress,
    lastPlayedChapterId: resolvedChapterId,
    lastPlayedNodeId: resolvedNodeId,
  };
}

/**
 * Returns the latest unlocked playable frontier encounter:
 * the first unlocked un-cleared node, or the furthest unlocked playable node
 * if all unlocked nodes are cleared.
 */
export function getFrontierCampaignNode(
  progress: CampaignProgressState,
  sandboxAllOpen = false
): CampaignNode | undefined {
  const all = getAllPlayableNodes();
  if (all.length === 0) return undefined;
  let lastUnlocked: CampaignNode | undefined;
  for (const node of all) {
    if (!isNodeUnlocked(node.id, progress, sandboxAllOpen)) continue;
    lastUnlocked = node;
    if ((progress.nodeRecords[node.id]?.clears ?? 0) === 0) {
      return node;
    }
  }
  return lastUnlocked ?? all[0];
}

/**
 * Resolves which Chapter & Node the Campaign Map should open on:
 * 1. Exact persisted `lastPlayedChapterId` / `lastPlayedNodeId` (if still valid)
 * 2. Latest unlocked frontier node (if any nodes have been cleared)
 * 3. Chapter 1 / Stage 1 on a brand-new save.
 */
export function resolveInitialCampaignSelection(
  progress: CampaignProgressState,
  sandboxAllOpen = false
): { chapterId: string; nodeId: string } {
  const fallbackCh = CAMPAIGN_CHAPTERS[0];
  const fallbackNodeId = fallbackCh?.nodes[0]?.id ?? 'ch1_1';
  const fallback = {
    chapterId: fallbackCh?.id ?? 'ch1_far_north',
    nodeId: fallbackNodeId,
  };

  if (progress.lastPlayedNodeId) {
    const savedNode = getCampaignNode(progress.lastPlayedNodeId);
    if (savedNode) {
      return { chapterId: savedNode.chapterId, nodeId: savedNode.id };
    }
  }

  if (progress.lastPlayedChapterId) {
    const savedCh = getCampaignChapter(progress.lastPlayedChapterId);
    if (savedCh) {
      return {
        chapterId: savedCh.id,
        nodeId: savedCh.nodes[0]?.id ?? '',
      };
    }
  }

  const hasAnyClear = Object.values(progress.nodeRecords).some((r) => r.clears > 0);
  if (hasAnyClear) {
    const frontier = getFrontierCampaignNode(progress, sandboxAllOpen);
    if (frontier) {
      return { chapterId: frontier.chapterId, nodeId: frontier.id };
    }
  }

  return fallback;
}

export function getCampaignChapter(chapterId: string): CampaignChapter | undefined {
  return CAMPAIGN_CHAPTERS.find((c) => c.id === chapterId);
}

export function getCampaignNode(nodeId: string): CampaignNode | undefined {
  for (const ch of CAMPAIGN_CHAPTERS) {
    const found = ch.nodes.find((n) => n.id === nodeId);
    if (found) return found;
  }
  return undefined;
}

export function getAllPlayableNodes(): CampaignNode[] {
  const out: CampaignNode[] = [];
  for (const ch of CAMPAIGN_CHAPTERS) {
    if (!ch.playable) continue;
    out.push(...ch.nodes);
  }
  return out;
}

export function getNextCampaignNode(nodeId: string): CampaignNode | undefined {
  const all = getAllPlayableNodes();
  const idx = all.findIndex((n) => n.id === nodeId);
  if (idx < 0 || idx + 1 >= all.length) return undefined;
  return all[idx + 1];
}

export function getChapterStarCount(
  progress: CampaignProgressState,
  chapterId: string
): { earnedStars: number; maxStars: number } {
  const ch = getCampaignChapter(chapterId);
  const maxStars = ch && ch.nodes.length > 0 ? ch.nodes.length * 3 : 30;
  if (!ch || !ch.playable) return { earnedStars: 0, maxStars: 30 };
  let earnedStars = 0;
  for (const n of ch.nodes) {
    earnedStars += progress.nodeRecords[n.id]?.stars ?? 0;
  }
  return { earnedStars, maxStars };
}

export function getChapterEarnedStars(
  chapterId: string,
  progress: CampaignProgressState
): { earned: number; max: number } {
  const { earnedStars, maxStars } = getChapterStarCount(progress, chapterId);
  return { earned: earnedStars, max: maxStars };
}

export function getTotalCampaignStars(progress: CampaignProgressState): {
  earned: number;
  max: number;
} {
  let earned = 0;
  let max = 0;
  for (const ch of CAMPAIGN_CHAPTERS) {
    if (!ch.playable) continue;
    const stats = getChapterEarnedStars(ch.id, progress);
    earned += stats.earned;
    max += stats.max;
  }
  return { earned, max };
}

export function isChapterUnlocked(
  chapterId: string,
  progress: CampaignProgressState,
  sandboxAllOpen = false
): boolean {
  const ch = getCampaignChapter(chapterId);
  if (!ch || !ch.playable) return false;
  if (sandboxAllOpen || ch.number === 1) return true;
  const prevChapter = CAMPAIGN_CHAPTERS.find((c) => c.number === ch.number - 1);
  if (!prevChapter || !prevChapter.playable) return true;
  const lastNode = prevChapter.nodes[prevChapter.nodes.length - 1];
  if (!lastNode) return true;
  return (progress.nodeRecords[lastNode.id]?.clears ?? 0) >= 1;
}

export function isNodeUnlocked(
  nodeId: string,
  progress: CampaignProgressState,
  sandboxAllOpen = false
): boolean {
  const node = getCampaignNode(nodeId);
  if (!node) return false;
  const ch = getCampaignChapter(node.chapterId);
  if (!ch || !ch.playable) return false;
  if (sandboxAllOpen) return true;
  if (!isChapterUnlocked(ch.id, progress, false)) return false;
  if (node.nodeIndex === 1) return true;
  const prev = ch.nodes.find((n) => n.nodeIndex === node.nodeIndex - 1);
  if (!prev) return true;
  return (progress.nodeRecords[prev.id]?.clears ?? 0) >= 1;
}

export function canQuickClearNode(
  nodeId: string,
  progress: CampaignProgressState
): boolean {
  const rec = progress.nodeRecords[nodeId];
  return Boolean(rec && (rec.tohu3 || rec.stars >= 3));
}

function evaluateObjective(matchState: MatchState, obj: TohuObjective): boolean {
  const won = matchState.winner === 'PLAYER';
  if (!won) return false;
  const events = matchState.eventLog ?? [];

  switch (obj.type) {
    case 'WIN_MATCH':
      return true;
    case 'MIN_WHAKAPAPA_TIER': {
      const req = obj.value ?? 2;
      return events.some(
        (ev) =>
          ev.type === 'WHAKAPAPA_TRIGGERED' &&
          ev.payload.side === 'PLAYER' &&
          ev.payload.tier >= req
      );
    }
    case 'MAX_UNITS_LOST': {
      const maxLost = obj.value ?? 1;
      const lostCount = matchState.playerGraveyard.length + matchState.playerExiled.length;
      return lostCount <= maxLost;
    }
    case 'MIN_TERRAIN_OVERRIDES': {
      const req = obj.value ?? 1;
      const count = events.filter(
        (ev) => ev.type === 'TERRAIN_OVERRIDDEN' && ev.payload.side === 'PLAYER'
      ).length;
      return count >= req;
    }
    case 'MIN_HERO_HP_PERCENT': {
      const reqPct = obj.value ?? 70;
      const maxHp = Math.max(1, matchState.playerHero.maxHp);
      return (matchState.playerHero.currentHp / maxHp) * 100 >= reqPct;
    }
    case 'WIN_WITHIN_ROUNDS': {
      const maxRounds = obj.value ?? 10;
      return matchState.roundNumber <= maxRounds;
    }
    case 'MIN_DECK_RETURNS': {
      const req = obj.value ?? 1;
      const count = events.filter(
        (ev) => ev.type === 'CARD_SENT_TO_DECK' && ev.payload.side === 'ENEMY'
      ).length;
      return count >= req;
    }
    case 'MIN_DISCARDS': {
      const req = obj.value ?? 1;
      const count = events.filter(
        (ev) => ev.type === 'CARD_DISCARDED' && ev.payload.side === 'ENEMY'
      ).length;
      return count >= req;
    }
    case 'MIN_DODGES': {
      const req = obj.value ?? 1;
      const count = events.filter(
        (ev) => ev.type === 'DODGE_TRIGGERED' && ev.payload.side === 'PLAYER'
      ).length;
      return count >= req;
    }
    case 'MIN_CLEANSES': {
      const req = obj.value ?? 1;
      const count = events.filter((ev) => ev.type === 'STATUS_CLEANSED').length;
      return count >= req;
    }
  }
}

/**
 * Pure Tohu 3-Star Mastery evaluator for any completed Campaign encounter.
 */
export function evaluateTohuMastery(
  matchState: MatchState,
  node: CampaignNode
): TohuEvaluationResult {
  const [o1, o2, o3] = node.tohuObjectives;
  const tohu1 = evaluateObjective(matchState, o1);
  const tohu2 = evaluateObjective(matchState, o2);
  const tohu3 = evaluateObjective(matchState, o3);
  const stars = ((tohu1 ? 1 : 0) + (tohu2 ? 1 : 0) + (tohu3 ? 1 : 0)) as 0 | 1 | 2 | 3;
  return { tohu1, tohu2, tohu3, stars };
}

export interface CampaignRewardSummary {
  nextProgress: CampaignProgressState;
  newlyEarnedStars: number;
  xpAwarded: number;
  xpGained: number;
  tohuBonusXp: number;
  mauriAwarded: number;
  mauriGained: number;
  inkAwarded: number;
  inkGained: number;
  kohaAwarded: number;
  kohaGained: number;
  newlyUnlockedCardId?: string;
  newlyUnlockedHeroId?: string;
  unlockedHeroId?: string;
  leveledUp: boolean;
  unlockedCustomDecks: boolean;
  previousLevel: number;
  newLevel: number;
}

export function applyCampaignVictoryRewards(
  progress: CampaignProgressState,
  node: CampaignNode,
  evaluation: TohuEvaluationResult
): CampaignRewardSummary {
  const prevRec = progress.nodeRecords[node.id] ?? {
    tohu1: false,
    tohu2: false,
    tohu3: false,
    stars: 0 as const,
    clears: 0,
  };
  const isFirstClear = prevRec.clears === 0;
  const merged1 = prevRec.tohu1 || evaluation.tohu1;
  const merged2 = prevRec.tohu2 || evaluation.tohu2;
  const merged3 = prevRec.tohu3 || evaluation.tohu3;
  const mergedStars = ((merged1 ? 1 : 0) + (merged2 ? 1 : 0) + (merged3 ? 1 : 0)) as
    | 0
    | 1
    | 2
    | 3;
  const newlyEarnedStars = Math.max(0, mergedStars - prevRec.stars);

  // Base + one-time first-clear bonus + one-time Tohu 2 (+30) & Tohu 3 (+50) bonuses
  const reward = isFirstClear ? node.firstClearReward : node.repeatReward;
  const tohu2BonusXp = !prevRec.tohu2 && evaluation.tohu2 ? 30 : 0;
  const tohu3BonusXp = !prevRec.tohu3 && evaluation.tohu3 ? 50 : 0;
  const tohuBonusXp = tohu2BonusXp + tohu3BonusXp;
  const xpAwarded = reward.xp + tohuBonusXp;
  const mauriAwarded = reward.mauriPoints;
  const inkAwarded = reward.taMokoInk;
  const kohaAwarded = reward.koha ?? 0;

  const previousLevel = progress.accountLevel;
  const nextTotalXp = progress.accountXp + xpAwarded;
  const lvInfo = deriveAccountLevelFromXp(nextTotalXp);

  let newlyUnlockedCardId: string | undefined;
  const unlockedCardSet = new Set(progress.unlockedCardIds);
  if (isFirstClear && node.firstClearCardRewardId && !unlockedCardSet.has(node.firstClearCardRewardId)) {
    unlockedCardSet.add(node.firstClearCardRewardId);
    newlyUnlockedCardId = node.firstClearCardRewardId;
  }

  let newlyUnlockedHeroId: string | undefined;
  const unlockedHeroSet = new Set(progress.unlockedHeroIds);
  const heroUnlockCandidate = node.firstClearHeroRewardId ?? reward.unlockHeroId;
  if (isFirstClear && heroUnlockCandidate && !unlockedHeroSet.has(heroUnlockCandidate)) {
    unlockedHeroSet.add(heroUnlockCandidate);
    newlyUnlockedHeroId = heroUnlockCandidate;
  }

  return {
    nextProgress: {
      ...progress,
      accountXp: nextTotalXp,
      accountLevel: lvInfo.accountLevel,
      mauriPoints: progress.mauriPoints + mauriAwarded,
      taMokoInk: progress.taMokoInk + inkAwarded,
      koha: progress.koha + kohaAwarded,
      unlockedHeroIds: Array.from(unlockedHeroSet),
      unlockedCardIds: Array.from(unlockedCardSet),
      nodeRecords: {
        ...progress.nodeRecords,
        [node.id]: {
          tohu1: merged1,
          tohu2: merged2,
          tohu3: merged3,
          stars: mergedStars,
          clears: prevRec.clears + 1,
        },
      },
      lastPlayedChapterId: node.chapterId,
      lastPlayedNodeId: node.id,
    },
    newlyEarnedStars,
    xpAwarded,
    xpGained: xpAwarded,
    tohuBonusXp,
    mauriAwarded,
    mauriGained: mauriAwarded,
    inkAwarded,
    inkGained: inkAwarded,
    kohaAwarded,
    kohaGained: kohaAwarded,
    newlyUnlockedCardId,
    newlyUnlockedHeroId,
    unlockedHeroId: newlyUnlockedHeroId,
    leveledUp: lvInfo.accountLevel > previousLevel,
    unlockedCustomDecks: previousLevel < 10 && lvInfo.accountLevel >= 10,
    previousLevel,
    newLevel: lvInfo.accountLevel,
  };
}

export const applyCampaignVictory = applyCampaignVictoryRewards;

/**
 * Awards fair 20% defeat consolation XP (no unlocks, no node clear increments).
 */
export function applyCampaignDefeat(
  progress: CampaignProgressState,
  node: CampaignNode
): CampaignRewardSummary {
  const xpAwarded = Math.round(node.repeatReward.xp * 0.2);
  const previousLevel = progress.accountLevel;
  const nextTotalXp = progress.accountXp + xpAwarded;
  const lvInfo = deriveAccountLevelFromXp(nextTotalXp);

  return {
    nextProgress: {
      ...progress,
      accountXp: nextTotalXp,
      accountLevel: lvInfo.accountLevel,
      lastPlayedChapterId: node.chapterId,
      lastPlayedNodeId: node.id,
    },
    newlyEarnedStars: 0,
    xpAwarded,
    xpGained: xpAwarded,
    tohuBonusXp: 0,
    mauriAwarded: 0,
    mauriGained: 0,
    inkAwarded: 0,
    inkGained: 0,
    kohaAwarded: 0,
    kohaGained: 0,
    leveledUp: lvInfo.accountLevel > previousLevel,
    unlockedCustomDecks: previousLevel < 10 && lvInfo.accountLevel >= 10,
    previousLevel,
    newLevel: lvInfo.accountLevel,
  };
}

export function applyQuickClear(
  progress: CampaignProgressState,
  node: CampaignNode
): CampaignRewardSummary | null {
  if (!canQuickClearNode(node.id, progress)) return null;
  const prevRec = progress.nodeRecords[node.id];
  const reward = node.repeatReward;
  const kohaAwarded = reward.koha ?? 0;
  const previousLevel = progress.accountLevel;
  const nextTotalXp = progress.accountXp + reward.xp;
  const lvInfo = deriveAccountLevelFromXp(nextTotalXp);
  return {
    nextProgress: {
      ...progress,
      accountXp: nextTotalXp,
      accountLevel: lvInfo.accountLevel,
      mauriPoints: progress.mauriPoints + reward.mauriPoints,
      taMokoInk: progress.taMokoInk + reward.taMokoInk,
      koha: progress.koha + kohaAwarded,
      nodeRecords: {
        ...progress.nodeRecords,
        [node.id]: {
          ...prevRec,
          clears: prevRec.clears + 1,
        },
      },
      lastPlayedChapterId: node.chapterId,
      lastPlayedNodeId: node.id,
    },
    newlyEarnedStars: 0,
    xpAwarded: reward.xp,
    xpGained: reward.xp,
    tohuBonusXp: 0,
    mauriAwarded: reward.mauriPoints,
    mauriGained: reward.mauriPoints,
    inkAwarded: reward.taMokoInk,
    inkGained: reward.taMokoInk,
    kohaAwarded,
    kohaGained: kohaAwarded,
    leveledUp: lvInfo.accountLevel > previousLevel,
    unlockedCustomDecks: previousLevel < 10 && lvInfo.accountLevel >= 10,
    previousLevel,
    newLevel: lvInfo.accountLevel,
  };
}

export function canClaimStarMilestoneChest(
  progress: CampaignProgressState,
  chapterId: string,
  threshold: StarMilestoneThreshold
): boolean {
  const ch = getCampaignChapter(chapterId);
  if (!ch || !ch.playable) return false;
  const chest = ch.starMilestoneChests?.find((c) => c.threshold === threshold);
  if (!chest) return false;
  const claimed = progress.claimedStarChests[chapterId] ?? [];
  if (claimed.includes(threshold)) return false;
  return getChapterStarCount(progress, chapterId).earnedStars >= threshold;
}

export function hasUnclaimedStarChest(
  progress: CampaignProgressState,
  chapterId: string
): boolean {
  const ch = getCampaignChapter(chapterId);
  if (!ch || !ch.playable || !ch.starMilestoneChests) return false;
  return ch.starMilestoneChests.some((c) =>
    canClaimStarMilestoneChest(progress, chapterId, c.threshold)
  );
}

export interface StarMilestoneClaimResult {
  nextProgress: CampaignProgressState;
  chest: CampaignStarMilestoneChest;
  rewards: {
    mauriPoints: number;
    koha: number;
    taMokoInk: number;
    xp: number;
    heroShards: number;
    heroLevelGained: number;
    rewardCardId?: string;
    newlyUnlockedCardId?: string;
    duplicateMauriBonus: number;
  };
  leveledUp: boolean;
  unlockedCustomDecks: boolean;
  previousLevel: number;
  newLevel: number;
}

export function claimStarMilestoneChest(
  progress: CampaignProgressState,
  chapterDef: CampaignChapter,
  chestThreshold: StarMilestoneThreshold
): StarMilestoneClaimResult | null {
  if (!chapterDef.playable) return null;
  const chest = chapterDef.starMilestoneChests?.find((c) => c.threshold === chestThreshold);
  if (!chest) return null;
  const prevClaimed = progress.claimedStarChests[chapterDef.id] ?? [];
  if (prevClaimed.includes(chestThreshold)) return null;
  const { earnedStars } = getChapterStarCount(progress, chapterDef.id);
  if (earnedStars < chestThreshold) return null;

  const previousLevel = progress.accountLevel;
  const nextTotalXp = progress.accountXp + chest.xp;
  const lvInfo = deriveAccountLevelFromXp(nextTotalXp);

  const unlockedCardSet = new Set(progress.unlockedCardIds);
  let newlyUnlockedCardId: string | undefined;
  let duplicateMauriBonus = 0;
  if (chest.rewardCardId) {
    if (!unlockedCardSet.has(chest.rewardCardId)) {
      unlockedCardSet.add(chest.rewardCardId);
      newlyUnlockedCardId = chest.rewardCardId;
    } else {
      duplicateMauriBonus = DUPLICATE_REWARD_MAURI_BONUS;
    }
  }

  const prevHeroLevel = progress.campaignProgressionDeck.heroLevel;
  const nextHeroLevel = chest.campaignHeroLevelGain
    ? Math.min(10, prevHeroLevel + chest.campaignHeroLevelGain)
    : prevHeroLevel;
  const heroLevelGained = nextHeroLevel - prevHeroLevel;
  const heroShardsGained = chest.heroShards ?? 0;

  return {
    nextProgress: {
      ...progress,
      accountXp: nextTotalXp,
      accountLevel: lvInfo.accountLevel,
      mauriPoints: progress.mauriPoints + chest.mauriPoints + duplicateMauriBonus,
      koha: progress.koha + chest.koha,
      taMokoInk: progress.taMokoInk + chest.taMokoInk,
      heroShards: progress.heroShards + heroShardsGained,
      unlockedCardIds: Array.from(unlockedCardSet),
      campaignProgressionDeck: {
        ...progress.campaignProgressionDeck,
        heroLevel: nextHeroLevel,
      },
      claimedStarChests: {
        ...progress.claimedStarChests,
        [chapterDef.id]: [...prevClaimed, chestThreshold].sort((a, b) => a - b),
      },
    },
    chest,
    rewards: {
      mauriPoints: chest.mauriPoints,
      koha: chest.koha,
      taMokoInk: chest.taMokoInk,
      xp: chest.xp,
      heroShards: heroShardsGained,
      heroLevelGained,
      rewardCardId: chest.rewardCardId,
      newlyUnlockedCardId,
      duplicateMauriBonus,
    },
    leveledUp: lvInfo.accountLevel > previousLevel,
    unlockedCustomDecks: previousLevel < 10 && lvInfo.accountLevel >= 10,
    previousLevel,
    newLevel: lvInfo.accountLevel,
  };
}

export interface StagePackPurchaseResult {
  nextProgress: CampaignProgressState;
  pack: CampaignSupportPack;
  kohaSpent: number;
  cardId: string;
  isDuplicate: boolean;
  duplicateMauriBonus: number;
}

export function purchaseStageSupportPack(
  progress: CampaignProgressState,
  node: CampaignNode
): StagePackPurchaseResult | null {
  const pack = node.supportPack;
  if (!pack || pack.cardPool.length === 0) return null;
  if (progress.koha < pack.kohaCost) return null;

  const unlockedSet = new Set(progress.unlockedCardIds);
  const firstUnowned = pack.cardPool.find((cid) => !unlockedSet.has(cid));
  const isDuplicate = !firstUnowned;
  const cardId = firstUnowned ?? pack.cardPool[0];
  const duplicateMauriBonus = isDuplicate ? DUPLICATE_REWARD_MAURI_BONUS : 0;
  if (firstUnowned) {
    unlockedSet.add(firstUnowned);
  }
  const purchasedSet = new Set(progress.purchasedStagePackIds);
  purchasedSet.add(pack.id);

  return {
    nextProgress: {
      ...progress,
      koha: progress.koha - pack.kohaCost,
      mauriPoints: progress.mauriPoints + duplicateMauriBonus,
      unlockedCardIds: Array.from(unlockedSet),
      purchasedStagePackIds: Array.from(purchasedSet),
    },
    pack,
    kohaSpent: pack.kohaCost,
    cardId,
    isDuplicate,
    duplicateMauriBonus,
  };
}

/**
 * Pure helper mapping every Campaign-unlockable card/hero ID to its concise
 * unlock stage hint (e.g., "Ch 1-1", "Ch 2-10 Boss", "Ch 1 (30★ Chest)").
 */
export function getCampaignUnlockHints(): {
  cards: Record<string, string>;
  heroes: Record<string, string>;
} {
  const cards: Record<string, string> = {};
  const heroes: Record<string, string> = {};

  for (const ch of CAMPAIGN_CHAPTERS) {
    if (!ch.playable) continue;
    for (const node of ch.nodes) {
      if (node.firstClearCardRewardId && !cards[node.firstClearCardRewardId]) {
        cards[node.firstClearCardRewardId] = `Ch ${ch.number}-${node.nodeIndex}`;
      }
      const heroId = node.firstClearHeroRewardId ?? node.firstClearReward.unlockHeroId;
      if (heroId && !heroes[heroId]) {
        heroes[heroId] = `Ch ${ch.number}-${node.nodeIndex}${node.isBoss ? ' Boss' : ''}`;
      }
    }
    for (const chest of ch.starMilestoneChests ?? []) {
      if (chest.rewardCardId && !cards[chest.rewardCardId]) {
        cards[chest.rewardCardId] = `Ch ${ch.number} (${chest.threshold}★ Chest)`;
      }
    }
  }

  return { cards, heroes };
}

export function validateDeckOwnership(
  heroId: string | null,
  cards: readonly (string | DeckCardEntry)[],
  unlockedHeroIds: readonly string[],
  unlockedCardIds: readonly string[]
): { allOwned: boolean; lockedHero: boolean; lockedCardIds: string[] } {
  const heroSet = new Set(unlockedHeroIds);
  const cardSet = new Set(unlockedCardIds);
  const lockedHero = heroId !== null && !heroSet.has(heroId);
  const lockedCardSet = new Set<string>();
  for (const entry of cards) {
    const cid = typeof entry === 'string' ? entry : entry.cardId;
    if (!cardSet.has(cid)) {
      lockedCardSet.add(cid);
    }
  }
  const lockedCardIds = Array.from(lockedCardSet);
  return {
    allOwned: !lockedHero && lockedCardIds.length === 0,
    lockedHero,
    lockedCardIds,
  };
}

/**
 * Pure check for 1-click "+ Add to Active Deck" from the Victory Unlock Showcase.
 * Returns an immutable `nextTab` when both an unlocked slot AND Deck Space are available.
 */
export function canAddCardToDeckTab(
  tab: CustomDeckTab,
  cardId: string,
  accountLevel: number,
  catalog: CardCatalog = DEFAULT_CATALOG
): {
  ok: boolean;
  reason?: 'SLOTS_FULL' | 'COST_EXCEEDED' | 'UNKNOWN_CARD';
  nextTab?: CustomDeckTab;
} {
  try {
    getCardDefinition(cardId, catalog);
  } catch {
    return { ok: false, reason: 'UNKNOWN_CARD' };
  }
  const unlockedSlots = getUnlockedCardSlots(accountLevel);
  if (tab.cards.length >= unlockedSlots) {
    return { ok: false, reason: 'SLOTS_FULL' };
  }
  const candidateCards: DeckCardEntry[] = [
    ...tab.cards,
    {
      cardId,
      level: 1,
      hasLv10Breakthrough: false,
      hasActive4thSkill: false,
    },
  ];
  const maxDeckCost = getMaxDeckCost(accountLevel);
  const check = validateDeck(tab.heroId, candidateCards, {
    accountLevel,
    maxDeckCost,
    heroLevel: tab.heroLevel,
    catalog,
  });
  if (check.totalDeckCost > maxDeckCost) {
    return { ok: false, reason: 'COST_EXCEEDED' };
  }
  return {
    ok: true,
    nextTab: {
      ...tab,
      cards: candidateCards,
      updatedAt: tab.updatedAt,
    },
  };
}

export interface CampaignBattleLaunchSetup {
  playerHeroId: string;
  playerHeroLevel: number;
  playerCardIds: string[];
  enemyHeroId: string;
  enemyHeroLevel: number;
  enemyHeroHpOverride?: number;
  enemyCardIds: string[];
  turnOrderMode: 'PLAYER_FIRST';
  campaignNodeId: string;
}

/**
 * Pure check for 1-click "+ Add to Campaign Deck" on the Victory Unlock Showcase.
 */
export function canAddCardToCampaignDeck(
  progress: CampaignProgressState,
  cardId: string,
  catalog: CardCatalog = DEFAULT_CATALOG
): {
  ok: boolean;
  reason?: 'SLOTS_FULL' | 'COST_EXCEEDED' | 'UNKNOWN_CARD';
  nextDeck?: CampaignProgressionDeck;
} {
  try {
    getCardDefinition(cardId, catalog);
  } catch {
    return { ok: false, reason: 'UNKNOWN_CARD' };
  }
  const deck = progress.campaignProgressionDeck;
  const unlockedSlots = getUnlockedCardSlots(progress.accountLevel);
  if (deck.cards.length >= unlockedSlots) {
    return { ok: false, reason: 'SLOTS_FULL' };
  }
  const candidateCards: DeckCardEntry[] = [
    ...deck.cards,
    {
      cardId,
      level: 1,
      hasLv10Breakthrough: false,
      hasActive4thSkill: false,
    },
  ];
  const maxDeckCost = getMaxDeckCost(progress.accountLevel);
  const check = validateDeck(deck.heroId, candidateCards, {
    accountLevel: progress.accountLevel,
    maxDeckCost,
    heroLevel: deck.heroLevel,
    catalog,
  });
  if (check.totalDeckCost > maxDeckCost) {
    return { ok: false, reason: 'COST_EXCEEDED' };
  }
  return {
    ok: true,
    nextDeck: {
      ...deck,
      cards: candidateCards,
    },
  };
}

/**
 * Strictly constructs a Campaign encounter launch payload:
 * - Account Lv 1–9: ALWAYS uses `progress.campaignProgressionDeck` (completely ignoring
 *   any Quick Battle / Sandbox custom deck tab passed in).
 * - Account Lv 10+: Allows any unlocked Custom Deck Tab (`tabIndex < getUnlockedDeckTabs(accountLevel)`),
 *   or falls back to `progress.campaignProgressionDeck` when `customTab` is omitted/null.
 * - Zero Sandbox bypass: always enforces real `accountLevel`, slots, Deck Space, and ownership.
 */
export function resolveCampaignBattleLaunch(
  progress: CampaignProgressState,
  node: CampaignNode,
  options?: {
    customTab?: CustomDeckTab | null;
    catalog?: CardCatalog;
  }
): { ok: true; setup: CampaignBattleLaunchSetup } | { ok: false; error: string } {
  const catalog = options?.catalog ?? DEFAULT_CATALOG;
  const realAccountLevel = Math.max(1, Math.min(MAX_ACCOUNT_LEVEL, Math.floor(progress.accountLevel)));
  const unlockedTabs = getUnlockedDeckTabs(realAccountLevel);

  let selectedDeck: { heroId: string | null; heroLevel: number; cards: DeckCardEntry[] } =
    progress.campaignProgressionDeck;

  if (realAccountLevel >= 10 && options?.customTab) {
    if (options.customTab.tabIndex >= unlockedTabs) {
      return {
        ok: false,
        error: `Custom Deck Tab ${options.customTab.tabIndex + 1} unlocks at Account Lv ${options.customTab.unlockLevel}.`,
      };
    }
    selectedDeck = options.customTab;
  }

  const validation = validateDeck(selectedDeck.heroId, selectedDeck.cards, {
    accountLevel: realAccountLevel,
    heroLevel: selectedDeck.heroLevel,
    catalog,
  });

  if (!selectedDeck.heroId || selectedDeck.cards.length === 0) {
    return { ok: false, error: 'Add at least 1 Hero and 1 card to your Campaign deck.' };
  }
  if (validation.cardCount > validation.unlockedCardSlots) {
    return {
      ok: false,
      error: `Deck exceeds ${validation.unlockedCardSlots} unlocked slot${validation.unlockedCardSlots === 1 ? '' : 's'} — Edit Deck.`,
    };
  }
  if (validation.totalDeckCost > validation.maxDeckCost) {
    return {
      ok: false,
      error: `Deck Cost ${validation.totalDeckCost}/${validation.maxDeckCost} exceeds space — Edit Deck.`,
    };
  }
  if (!validation.isBattleReady) {
    return { ok: false, error: validation.errors[0] ?? 'Fix your Campaign deck before launching.' };
  }

  const ownership = validateDeckOwnership(
    selectedDeck.heroId,
    selectedDeck.cards,
    progress.unlockedHeroIds,
    progress.unlockedCardIds
  );
  if (!ownership.allOwned) {
    return { ok: false, error: 'Deck contains locked cards/Hero — swap in Edit Deck.' };
  }

  return {
    ok: true,
    setup: {
      playerHeroId: selectedDeck.heroId,
      playerHeroLevel: selectedDeck.heroLevel,
      playerCardIds: selectedDeck.cards.map((c) => c.cardId),
      enemyHeroId: node.enemyHeroId,
      enemyHeroLevel: node.enemyHeroLevel,
      enemyHeroHpOverride: node.enemyHeroHpOverride,
      enemyCardIds: [...node.enemyDeck],
      turnOrderMode: 'PLAYER_FIRST',
      campaignNodeId: node.id,
    },
  };
}
