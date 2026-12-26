import {
  CURRENT_CAMPAIGN_SCHEMA_VERSION,
  STARTER_UNLOCKED_CARD_IDS,
  STARTER_UNLOCKED_HERO_IDS,
  createInitialCampaignProgress,
  createInitialCampaignProgressionDeck,
  deriveAccountLevelFromXp,
  getCampaignNode,
  resolveValidHeroId,
  type CampaignNodeRecord,
  type CampaignProgressState,
  type CampaignProgressionDeck,
  type DeckCardEntry,
} from '../engine';

export const CAMPAIGN_STORAGE_KEY = 'te_ao_maori_campaign_v1';
export const SANDBOX_MODE_STORAGE_KEY = 'te_ao_maori_sandbox_mode_v1';
export const STAGE1_TUTORIAL_DONE_KEY = 'te_ao_maori_stage1_tutorial_done_v1';

function clampNonNegInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

export function serializeCampaignProgress(state: CampaignProgressState): string {
  return JSON.stringify(state);
}

export function isLegacyCampaignSave(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return true;
    const obj = parsed as Record<string, unknown>;
    return (
      typeof obj.campaignSchemaVersion !== 'number' ||
      obj.campaignSchemaVersion < CURRENT_CAMPAIGN_SCHEMA_VERSION
    );
  } catch {
    return true;
  }
}

export function deserializeCampaignProgress(raw: string | null | undefined): CampaignProgressState {
  const base = createInitialCampaignProgress();
  if (!raw || typeof raw !== 'string') return base;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    const obj = parsed as Record<string, unknown>;

    // Clean automatic v1 -> v2 Campaign Save Reset:
    // Any legacy save missing `campaignSchemaVersion >= 2` cleanly restarts at Account Lv 1 v2
    // without touching Quick Battle / Sandbox custom deck tabs.
    if (
      typeof obj.campaignSchemaVersion !== 'number' ||
      obj.campaignSchemaVersion < CURRENT_CAMPAIGN_SCHEMA_VERSION
    ) {
      return base;
    }

    const accountXp = clampNonNegInt(obj.accountXp, 0);
    // Always recalibrate accountLevel strictly from total accountXp via quadratic curve
    const lvInfo = deriveAccountLevelFromXp(accountXp);

    const nodeRecords: Record<string, CampaignNodeRecord> = {};
    if (obj.nodeRecords && typeof obj.nodeRecords === 'object') {
      for (const [nodeId, rawRec] of Object.entries(obj.nodeRecords as Record<string, unknown>)) {
        if (!rawRec || typeof rawRec !== 'object') continue;
        const r = rawRec as Record<string, unknown>;
        const tohu1 = Boolean(r.tohu1);
        const tohu2 = Boolean(r.tohu2);
        const tohu3 = Boolean(r.tohu3);
        const stars = ((tohu1 ? 1 : 0) + (tohu2 ? 1 : 0) + (tohu3 ? 1 : 0)) as 0 | 1 | 2 | 3;
        nodeRecords[nodeId] = {
          tohu1,
          tohu2,
          tohu3,
          stars,
          clears: clampNonNegInt(r.clears, stars > 0 ? 1 : 0),
        };
      }
    }

    const heroSet = new Set<string>([
      ...STARTER_UNLOCKED_HERO_IDS,
      ...(Array.isArray(obj.unlockedHeroIds)
        ? obj.unlockedHeroIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : []),
    ]);
    const cardSet = new Set<string>([
      ...STARTER_UNLOCKED_CARD_IDS,
      ...(Array.isArray(obj.unlockedCardIds)
        ? obj.unlockedCardIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : []),
    ]);
    for (const [nodeId, rec] of Object.entries(nodeRecords)) {
      if (rec.clears >= 1) {
        const nodeDef = getCampaignNode(nodeId);
        if (nodeDef) {
          if (nodeDef.firstClearCardRewardId) {
            cardSet.add(nodeDef.firstClearCardRewardId);
          }
          const heroUnlock = nodeDef.firstClearHeroRewardId ?? nodeDef.firstClearReward.unlockHeroId;
          if (heroUnlock) {
            heroSet.add(heroUnlock);
          }
        }
      }
    }
    const unlockedHeroIds = Array.from(heroSet);
    const unlockedCardIds = Array.from(cardSet);

    const claimedStarChests: Record<string, number[]> = {};
    if (obj.claimedStarChests && typeof obj.claimedStarChests === 'object') {
      for (const [chId, rawList] of Object.entries(obj.claimedStarChests as Record<string, unknown>)) {
        if (!Array.isArray(rawList)) continue;
        const cleaned = Array.from(
          new Set(
            rawList
              .map((v) => Number(v))
              .filter((n) => n === 10 || n === 20 || n === 30)
          )
        ).sort((a, b) => a - b);
        if (cleaned.length > 0) {
          claimedStarChests[chId] = cleaned;
        }
      }
    }

    const purchasedStagePackIds = Array.isArray(obj.purchasedStagePackIds)
      ? Array.from(
          new Set(
            obj.purchasedStagePackIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : [];

    const lastPlayedChapterId =
      typeof obj.lastPlayedChapterId === 'string' && obj.lastPlayedChapterId.trim().length > 0
        ? obj.lastPlayedChapterId
        : null;
    const lastPlayedNodeId =
      typeof obj.lastPlayedNodeId === 'string' && obj.lastPlayedNodeId.trim().length > 0
        ? obj.lastPlayedNodeId
        : null;

    let campaignProgressionDeck: CampaignProgressionDeck = createInitialCampaignProgressionDeck();
    if (obj.campaignProgressionDeck && typeof obj.campaignProgressionDeck === 'object') {
      const pd = obj.campaignProgressionDeck as Record<string, unknown>;
      const heroId =
        pd.heroId === null
          ? null
          : typeof pd.heroId === 'string' && pd.heroId.trim().length > 0
          ? resolveValidHeroId(pd.heroId.trim())
          : 'hero_tane_1star';
      const heroLevel = Math.max(
        1,
        Math.min(10, clampNonNegInt(pd.heroLevel, 1) || 1)
      );
      const cards: DeckCardEntry[] = Array.isArray(pd.cards)
        ? pd.cards
            .map((entry): DeckCardEntry | null => {
              if (typeof entry === 'string' && entry.trim().length > 0) {
                return {
                  cardId: entry.trim(),
                  level: 1,
                  hasLv10Breakthrough: false,
                  hasActive4thSkill: false,
                };
              }
              if (!entry || typeof entry !== 'object') return null;
              const ce = entry as Record<string, unknown>;
              if (typeof ce.cardId !== 'string' || !ce.cardId.trim()) return null;
              return {
                cardId: ce.cardId.trim(),
                level: Math.max(1, Math.min(15, clampNonNegInt(ce.level, 1) || 1)),
                hasLv10Breakthrough: Boolean(ce.hasLv10Breakthrough),
                hasActive4thSkill: Boolean(ce.hasActive4thSkill),
              };
            })
            .filter((c): c is DeckCardEntry => c !== null)
            .slice(0, 10)
        : campaignProgressionDeck.cards;
      campaignProgressionDeck = {
        heroId,
        heroLevel,
        cards,
      };
    }

    return {
      campaignSchemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
      accountXp,
      accountLevel: lvInfo.accountLevel,
      mauriPoints: clampNonNegInt(obj.mauriPoints, 0),
      taMokoInk: clampNonNegInt(obj.taMokoInk, 0),
      koha: clampNonNegInt(obj.koha, 0),
      heroShards: clampNonNegInt(obj.heroShards, 0),
      purchasedStagePackIds,
      unlockedHeroIds,
      unlockedCardIds,
      campaignProgressionDeck,
      nodeRecords,
      claimedStarChests,
      lastPlayedChapterId,
      lastPlayedNodeId,
    };
  } catch {
    return base;
  }
}

export function loadCampaignProgress(): CampaignProgressState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialCampaignProgress();
  }
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    const hydrated = deserializeCampaignProgress(raw);
    if (raw && isLegacyCampaignSave(raw)) {
      // Persist clean v2 reset immediately so subsequent loads are already v2
      saveCampaignProgress(hydrated);
    }
    return hydrated;
  } catch {
    return createInitialCampaignProgress();
  }
}

export function saveCampaignProgress(state: CampaignProgressState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignProgress(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Resets ONLY Campaign Progression back to a brand-new Account Lv 1 save
 * (with BOTH starter cards equipped) without wiping Quick Battle / Sandbox Custom Deck Tabs.
 */
export function resetCampaignProgressStorage(): CampaignProgressState {
  const fresh = createInitialCampaignProgress();
  saveCampaignProgress(fresh);
  saveStage1TutorialDone(false);
  return fresh;
}

export function loadStage1TutorialDone(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const raw = window.localStorage.getItem(STAGE1_TUTORIAL_DONE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function saveStage1TutorialDone(done: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (done) {
      window.localStorage.setItem(STAGE1_TUTORIAL_DONE_KEY, '1');
    } else {
      window.localStorage.removeItem(STAGE1_TUTORIAL_DONE_KEY);
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadSandboxMode(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const raw = window.localStorage.getItem(SANDBOX_MODE_STORAGE_KEY);
    if (raw === '1' || raw === 'true') return true;
    return false;
  } catch {
    return false;
  }
}

export function saveSandboxMode(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SANDBOX_MODE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota errors gracefully
  }
}
