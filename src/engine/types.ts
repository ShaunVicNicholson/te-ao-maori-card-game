export type AtuaFaction =
  | 'TANE_MAHUTA'
  | 'TANGAROA'
  | 'TAWHIRIMATEA'
  | 'TUMATAUENGA'
  | 'WHIRO';

export const FACTION_COUNTERS: Record<AtuaFaction, AtuaFaction> = {
  TAWHIRIMATEA: 'TANE_MAHUTA',
  TANE_MAHUTA: 'WHIRO',
  WHIRO: 'TANGAROA',
  TANGAROA: 'TUMATAUENGA',
  TUMATAUENGA: 'TAWHIRIMATEA',
};

export type MaramatakaPhase = 'HOATA' | 'TANGAROA_A_MUA' | 'TAMATEA' | 'RAKAUNUI' | 'WHIRO_MOON';

export interface MaramatakaState {
  currentPhase: MaramatakaPhase;
  alignedFaction: AtuaFaction;
  roundsRemainingInPhase: number;
  phaseIndex: number;
  hourBucket: number;
  nextShiftTimestampMs: number;
  rotationMode: 'HOURLY_RANDOM';
}

export interface DeckValidationResult {
  isValid: boolean;
  valid: boolean; // Backward-compatible alias for Stage 1 callers
  isBattleReady: boolean; // true when isValid && hasHero && cardCount >= 1
  hasHero: boolean; // true when 1 valid Hero is slotted in the Active Hero Slot
  cardCount: number;
  unlockedCardSlots: number; // Math.min(10, Math.max(1, accountLevel))
  errors: string[];
  totalDeckCost: number;
  totalCost: number; // Backward-compatible alias for Stage 1 callers
  maxDeckCost: number;
  perCardEffectiveCosts: number[];
  mauriPowerRating: number;
  waitCurve: { wait2: number; wait4: number; wait6: number };
  factionBreakdown: Partial<Record<AtuaFaction, number>>;
}

export const MAX_ACCOUNT_LEVEL = 100;
export const DECK_TAB_UNLOCK_LEVELS = [1, 10, 15, 20, 25] as const;

export interface PlayerAccountProgression {
  accountLevel: number; // 1..100
  accountXp: number;
  unlockedCardSlots: number; // Math.min(10, accountLevel + 1)
  maxDeckCost: number; // 10 at Lv 1 -> 82 at Lv 10 -> 142 at Lv 50 -> 180 cap at Lv 100
  unlockedDeckTabs: number; // 1 at Lv 1–9, 2 at Lv 10, 3 at Lv 15, 4 at Lv 20, 5 at Lv 25+
}

export interface DeckCardEntry {
  cardId: string;
  level: number;
  hasLv10Breakthrough?: boolean;
  hasActive4thSkill?: boolean;
}

export interface CampaignProgressionDeck {
  heroId: string | null;
  heroLevel: number; // 1..10
  cards: DeckCardEntry[];
}

export interface CustomDeckTab {
  tabIndex: number; // 0..5
  unlockLevel: 1 | 10 | 15 | 20 | 25;
  name: string;
  heroId: string | null;
  heroLevel: number; // 1..10
  cards: DeckCardEntry[];
  updatedAt: string;
}

export type CardRarity = 1 | 2 | 3 | 4 | 5;
export type WaitTime = 2 | 4 | 6;
export type MokoTier = 'NONE' | 'BASIC' | 'TOA' | 'RANGATIRA' | 'MYTHIC';
export type KillBorderTier =
  | 'NONE'
  | 'KILLS_100'
  | 'KILLS_1000'
  | 'KILLS_10000'
  | 'KILLS_100000';

export const KILL_BORDER_THRESHOLDS: Record<Exclude<KillBorderTier, 'NONE'>, number> = {
  KILLS_100: 100,
  KILLS_1000: 1000,
  KILLS_10000: 10000,
  KILLS_100000: 100000,
};

export interface CombatHistoryEntry {
  type: 'KILL' | 'DEATH';
  otherCardId: string;
  otherCardName: string;
  damage: number;
  roundNumber: number;
  timestamp: string;
}

export interface CombatRecord {
  battlesPlayed: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  totalDamageDealt: number;
  totalHealingDone: number;
  highestSingleHit: number;
  recentHistory: CombatHistoryEntry[]; // Capped at last 20 kills/deaths for lightweight sync
}

export interface SessionRecordDelta {
  kills: number;
  deaths: number;
  damageDealt: number;
  healingDone: number;
  highestHit: number;
  recentHistory: CombatHistoryEntry[];
}

export interface MokoHistoryEntry {
  tier: MokoTier;
  unlockedAt: string;
  inkSpent: number;
  note: string;
}

export type SkillTrigger = 'TURN_START' | 'ON_DEPLOY' | 'ON_ATTACK' | 'ON_DEATH' | 'ROUND_END' | 'PASSIVE';

export type SkillEffectType =
  | 'BUFF'
  | 'DAMAGE'
  | 'HEAL'
  | 'BARRIER'
  | 'TERRAIN_OVERRIDE'
  | 'CLEANSE'
  | 'MAKUTU_SEAL'
  | 'MAKUTU_BACKLASH'
  | 'MAKUTU_LOCKED_LANE'
  | 'DODGE'
  | 'TIDE_SHIFT'
  | 'FREEZE'
  | 'PARALYZE'
  | 'DELAY'
  | 'HASTEN'
  | 'DRAIN'
  | 'BLIGHT'
  | 'REVIVE'
  | 'MANA_GAIN'
  | 'PIERCE'
  | 'COUNTER'
  | 'SWEEP'
  | 'STONESKIN'
  | 'IMMUNITY'
  | 'GRAVEYARD_SEAL'
  | 'DISPOSAL'
  | 'EXILE_GRAVEYARD'
  | 'SEND_TO_DECK_TOP'
  | 'SEND_TO_DECK_BOTTOM'
  | 'DISCARD_CARD';

export type SkillTarget =
  | 'SELF'
  | 'LANE_ENEMY'
  | 'ADJACENT_ALLIES'
  | 'ALL_ALLIES'
  | 'ALL_ENEMIES'
  | 'LOWEST_HP_ALLY'
  | 'LOWEST_HP_ENEMY'
  | 'ENEMY_HERO'
  | 'FRIENDLY_HERO'
  | 'RANDOM_HAND_ALLY'
  | 'FRIENDLY_GRAVEYARD'
  | 'ENEMY_GRAVEYARD';

export interface CardSkill {
  id: string;
  name: string;
  description?: string;
  reoDescription?: string;
  rank?: number;
  inheritable: boolean;
  unlockLevel: 1 | 5 | 10;
  trigger: SkillTrigger;
  effectType: SkillEffectType;
  value: number;
  target: SkillTarget;
}

export interface CardDefinition {
  id: string;
  name: string;
  reoName: string;
  bio: string;
  reoBio: string;
  rarity: CardRarity;
  traits: AtuaFaction[];
  deckCost: number;
  waitTime: WaitTime;
  baseAtk: number;
  baseHp: number;
  skills: CardSkill[];
  multiTraitCap?: number;
  mokoTier: MokoTier;
  assetIds: {
    portrait: string; // .webp
    frame: string; // .webp
    mokoMask?: string; // .png
    sfxTrigger: string; // .ogg
  };
}

export interface OwnedCardInstance {
  instanceId: string;
  cardId: string;
  level: number; // 1-10 for 1-2 Star; 1-15 for 3-5 Star after Breakthrough
  maxLevel: 10 | 15;
  xp: number;
  isLocked: boolean;
  mokoTier: MokoTier;
  mokoHistory?: MokoHistoryEntry[];
  hasLv10Breakthrough: boolean;
  inheritedSkill?: {
    skillId: string;
    rank?: number;
    inheritanceProgress: number; // 0 to 100
    isActive: boolean;
  };
  combatRecord?: CombatRecord;
  unlockedKillBorders?: KillBorderTier[];
  equippedKillBorder?: KillBorderTier;
}

export interface HeroDefinition {
  id: string;
  name: string;
  reoTitle: string;
  faction: AtuaFaction;
  starLevel: CardRarity;
  bio: string;
  reoBio: string;
  baseHp: number;
  startingMana: number;
  activeSkill: {
    id: string;
    name: string;
    manaCost: 100;
    maxHeroLevel: 10;
    rank?: 1 | 2 | 3 | 4 | 5;
    description: string;
    strikeConfig?: {
      targeting: 'STRONGEST_ENEMY' | 'ALL_ENEMIES' | 'ALL_ALLIES' | 'LOWEST_HP_ENEMY';
      dragToFrontLane?: boolean;
      baseDamage: number;
      damageByLevel?: { lv1: number; lv5: number; lv10: number };
      hitsByLevel: { lv1: number; lv5: number; lv10: number };
    };
    levelMilestones: {
      lv1: string;
      lv5: string;
      lv10: string;
    };
  };
  talents: string[];
  talentDetails?: Array<{ id: string; name: string; description: string }>;
  learnedWhakapapaTiers: number[];
  whakapapaSkills: Array<{
    tier: 2 | 4 | 6 | 8 | 10;
    name: string;
    description: string;
    effectType: SkillEffectType;
    value: number;
    target: SkillTarget;
    secondaryEffect?: {
      effectType: SkillEffectType;
      value: number;
      target: SkillTarget;
    };
  }>;
  mokoTier?: MokoTier;
  assetIds?: {
    portrait: string;
    frame: string;
    mokoMask?: string;
    sfxTrigger: string;
  };
}

export interface OwnedHeroInstance {
  instanceId: string;
  heroId: string;
  level: number; // 1 to 10 max (Deck Heroes shard progression)
  maxLevel: 10;
  shardsOwned: number;
  mokoTier: MokoTier;
  mokoHistory: MokoHistoryEntry[];
  specialLearntAbility?: {
    skillId: string;
    name: string;
    description: string;
    isActive: boolean;
  };
  combatRecord: CombatRecord;
  unlockedKillBorders: KillBorderTier[];
  equippedKillBorder: KillBorderTier;
}

export type ActiveStatusType =
  | 'MAKUTU_SEAL'
  | 'MAKUTU_BACKLASH'
  | 'MAKUTU_LOCKED_LANE'
  | 'PARALYZE'
  | 'FREEZE'
  | 'BARRIER'
  | 'BLIGHT';

export interface ActiveStatus {
  type: ActiveStatusType;
  duration: number;
  value?: number;
}

export interface LaneUnit {
  instanceId: string;
  cardId: string;
  currentAtk: number;
  currentHp: number;
  maxHp: number;
  hasRevived?: boolean; // Prevents infinite ON_DEATH self-revive loops (max 1 self-revive per unit)
  activeStatuses: ActiveStatus[];
  /** Unit level (defaults to 10 in Stage 1 so all Lv1/Lv5/Lv10 starter skills are unlocked). */
  level?: number;
  /** Tracks current passive aura ATK bonus so restack/cleanse/death never double-stacks or leaks. */
  auraAtkBonus?: number;
  /** Tracks current passive aura Max HP bonus so restack/cleanse/death never double-stacks or leaks. */
  auraHpBonus?: number;
  /** Tracks whether the unit has already performed a physical strike (for Battle Rush). */
  hasAttacked?: boolean;
  /** Temporary ATK buffs (e.g., War Cry, Haka Roar) that expire cleanly at round end. */
  tempAtkBuffs?: Array<{ value: number; duration: number }>;
  /** Temporary Dodge percentage buffs (e.g., Moana Mist, Kererū Feint). */
  tempDodgeBuffs?: Array<{ value: number; duration: number }>;
  /** Temporary Moana Shield single-hit physical damage cap. */
  tempMoanaShieldCap?: { cap: number; duration: number };
  /** Temporary Unyielding immunity duration (turns). */
  tempUnyieldingDuration?: number;
  /** Guard ensuring Tidal Cycle only triggers once per unit/card per match. */
  hasUsedTidalCycle?: boolean;
  /** Locked elemental form for 5-trait Tipua creatures (e.g., tipua_maui). */
  activeTipuaForm?: AtuaFaction;
}

export const MAX_LANES = 10;

export interface LaneState {
  laneIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  playerSide: LaneUnit | null;
  enemySide: LaneUnit | null;
  playerTerrain: AtuaFaction | 'NEUTRAL';
  enemyTerrain: AtuaFaction | 'NEUTRAL';
  playerLaneStatuses: Array<{ type: 'MAKUTU_LOCKED_LANE'; duration: number; waitPenalty: number }>;
  enemyLaneStatuses: Array<{ type: 'MAKUTU_LOCKED_LANE'; duration: number; waitPenalty: number }>;
}

export type EngineEvent =
  | { type: 'LANE_CREATED'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY' } }
  | { type: 'LANES_COLLAPSED'; payload: { newLaneCount: number } }
  | {
      type: 'WERO_RESOLVED';
      payload: {
        firstPlayer: 'PLAYER' | 'ENEMY';
        responderSide: 'PLAYER' | 'ENEMY';
        choice: 'MEASURED_RESPONSE' | 'FIERCE_CHALLENGE';
        affectedCardIndex?: number;
      };
    }
  | { type: 'CARD_DRAWN'; payload: { side: 'PLAYER' | 'ENEMY'; remainingDeckCount: number; handIndex: number; cardId?: string } }
  | { type: 'CARD_SENT_TO_DECK'; payload: { side: 'PLAYER' | 'ENEMY'; cardId: string; fromZone: 'BATTLEFIELD' | 'HAND' | 'GRAVEYARD'; fromIndex: number; position: 'TOP' | 'BOTTOM'; remainingDeckCount: number; sourceInstanceId?: string } }
  | { type: 'CARD_DISCARDED'; payload: { side: 'PLAYER' | 'ENEMY'; cardId: string; handIndex: number; remainingHandCount: number; graveyardCount: number; sourceInstanceId?: string } }
  | { type: 'UNIT_DEPLOYED'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; unit: LaneUnit } }
  | { type: 'TERRAIN_CHANGED'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; terrain: AtuaFaction | 'NEUTRAL' } }
  | { type: 'TERRAIN_OVERRIDDEN'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; newTerrain: AtuaFaction; oldTerrain: AtuaFaction } }
  | { type: 'MARAMATAKA_SHIFTED'; payload: { phase: MaramatakaPhase; alignedFaction: AtuaFaction; roundNumber: number } }
  | { type: 'DODGE_TRIGGERED'; payload: { unitInstanceId: string; laneIndex: number; side: 'PLAYER' | 'ENEMY' } }
  | { type: 'TIDE_SHIFTED'; payload: { unitInstanceId: string; side: 'PLAYER' | 'ENEMY'; fromLaneIndex: number; toLaneIndex: number } }
  | { type: 'WHAKAPAPA_TRIGGERED'; payload: { side: 'PLAYER' | 'ENEMY'; tier: number; faction: AtuaFaction } }
  | { type: 'HERO_SKILL_FIRED'; payload: { side: 'PLAYER' | 'ENEMY'; skillId: string; rank: number } }
  | { type: 'HERO_STRIKE_RESOLVED'; payload: { side: 'PLAYER' | 'ENEMY'; skillId: string; hitIndex: number; totalHits: number; targetInstanceId: string; damage: number; draggedToFront: boolean } }
  | { type: 'UNIT_DRAGGED_TO_FRONT'; payload: { instanceId: string; side: 'PLAYER' | 'ENEMY'; fromLaneIndex: number; toLaneIndex: 0 } }
  | { type: 'KILL_MILESTONE_UNLOCKED'; payload: { entityType: 'CARD' | 'HERO'; instanceId: string; borderTier: KillBorderTier; totalKills: number } }
  | { type: 'SKILL_TRIGGERED'; payload: { sourceInstanceId: string; skillId: string; effectType: SkillEffectType; targetInstanceIds: string[] } }
  | { type: 'ATTACK_RESOLVED'; payload: { laneIndex: number; attackerSide: 'PLAYER' | 'ENEMY'; damage: number; isCounterMatchup: boolean; hitHeroDirectly: boolean } }
  | { type: 'STATUS_APPLIED'; payload: { targetInstanceId: string; status: string; duration: number } }
  | { type: 'STATUS_CLEANSED'; payload: { targetInstanceId: string; cleansedStatuses: string[] } }
  | { type: 'UNIT_DIED'; payload: { instanceId: string; laneIndex: number; side: 'PLAYER' | 'ENEMY' } }
  | { type: 'UNIT_RESURRECTED'; payload: { cardId: string; instanceId: string; side: 'PLAYER' | 'ENEMY'; destination: 'HAND' | 'BATTLEFIELD'; laneIndex?: number } }
  | { type: 'UNIT_EXILED'; payload: { cardId: string; side: 'PLAYER' | 'ENEMY'; sourceInstanceId: string } }
  | { type: 'GRAVEYARD_SEALED'; payload: { targetSide: 'PLAYER' | 'ENEMY'; duration: number; sourceInstanceId: string } }
  | { type: 'RESURRECTION_BLOCKED'; payload: { side: 'PLAYER' | 'ENEMY'; cardId?: string; reason: 'GRAVEYARD_SEALED' | 'EXILED' } }
  | { type: 'CHAIN_INCREMENT'; payload: { currentChain: number; multiplier: number } }
  | { type: 'CHAIN_BREAK'; payload: { brokenAtLane: number } }
  | { type: 'MATCH_ENDED'; payload: { winner: 'PLAYER' | 'ENEMY' | 'DRAW'; reason: 'HERO_DEATH' | 'BOARD_WIPE' | 'SUDDEN_DEATH_TIMEOUT' } };

export type Side = 'PLAYER' | 'ENEMY';
export type TurnOrderMode = 'RANDOM' | 'PLAYER_FIRST' | 'ENEMY_FIRST';
export type MatchWinner = 'PLAYER' | 'ENEMY' | 'DRAW';
export type MatchEndReason = 'HERO_DEATH' | 'BOARD_WIPE' | 'SUDDEN_DEATH_TIMEOUT';

export interface MatchState {
  matchId: string;
  turnNumber: number; // Increments every single player turn (1 = first player, 2 = second player, etc.)
  roundNumber: number; // Math.ceil(turnNumber / 2)
  activeSide: 'PLAYER' | 'ENEMY'; // ONLY activeSide attacks during this turn; the other side defends
  activePhase: 'WERO' | 'DRAW_TICK' | 'DEPLOY' | 'HERO' | 'COMBAT' | 'VICTORY_CHECK';
  terrainPersistence: 'persistent' | 'card-linked';
  rngSeed: string;
  actionLog?: Array<{ round: number; actor: 'PLAYER' | 'ENEMY'; actionType: string; payload?: Record<string, unknown> }>;
  eventLog?: EngineEvent[];
  sessionRecordDeltas?: Record<string, SessionRecordDelta>;
  careerKillBaseline?: Record<string, number>;
  maramatakaState?: MaramatakaState;
  maramatakaPhaseShift?: number;
  tidalCycleUsedIds?: string[];
  playerHero: {
    definitionId: string;
    currentHp: number;
    maxHp: number;
    currentMana: number;
    level?: number;
  };
  enemyHero: {
    definitionId: string;
    currentHp: number;
    maxHp: number;
    currentMana: number;
    level?: number;
  };
  lanes: LaneState[];
  playerDeck: string[];
  enemyDeck: string[];
  playerHand: Array<{ cardId: string; currentWait: number }>;
  enemyHand: Array<{ cardId: string; currentWait: number }>;
  enemyHandCount: number;
  playerGraveyard: string[];
  enemyGraveyard: string[];
  playerExiled: string[];
  enemyExiled: string[];
  playerGraveyardSealedTurns: number;
  enemyGraveyardSealedTurns: number;
  /** Optional future-mode hooks reserved from Section 9 (inactive in Stage 1). */
  takiStakesMultiplier?: 1 | 2 | 4 | 8;
  takiTahiChainCount?: number;
  rahuiState?: { playerUsed: boolean; enemyUsed: boolean; activeLaneIndex: number | null; turnsRemaining: number };
  armedTohu?: { playerTohuId: string | null; playerArmed: boolean; enemyArmed: boolean };
  /** Deterministic internal engine state (JSON-serializable for immutable snapshots & replays). */
  firstPlayer?: Side;
  turnOrderMode?: TurnOrderMode;
  rngCursor?: number;
  nextInstanceSeq?: number;
  defaultUnitLevel?: number;
  winner?: MatchWinner;
  endReason?: MatchEndReason;
}

export interface RedactedHandSlot {
  hidden: true;
  slotIndex: number;
}

export interface SanitizedMatchState extends MatchState {
  viewerSide: Side;
  opponentHandCount: number;
  redactedOpponentHand: RedactedHandSlot[];
}

export interface BoardFramingMetrics {
  activeLaneCount: number; // 0..10 (drives aspect-aware 2.5D camera auto-fit)
  playerUnitCount: number;
  enemyUnitCount: number;
  playerWhakapapaCount: number;
  enemyWhakapapaCount: number;
  playerActiveWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  enemyActiveWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  canDeployAnyCard: boolean; // True during activeSide DEPLOY phase if >=1 Hand card has wait === 0 and <10 units deployed
}

export type MatchmakingLeague = 'KORE_UTU' | 'WHANUI';

export interface PlayerMatchmakingProfile {
  playerId: string;
  progressionSpendCents: number;
  cosmeticSpendCents: number;
  eligibleLeague: MatchmakingLeague;
  optedIntoOpenLeague: boolean;
  activeDeckMauriPower: number;
}

export type WeroAction =
  | { type: 'MEASURED_RESPONSE'; handIndex: number }
  | { type: 'FIERCE_CHALLENGE' };

export interface TurnActionInput {
  playerDeployIndices?: number[];
  enemyDeployIndices?: number[];
}

export interface MatchConfig {
  matchId?: string;
  rngSeed: string;
  terrainPersistence?: 'persistent' | 'card-linked';
  firstPlayer?: Side;
  turnOrderMode?: TurnOrderMode;
  playerHeroId?: string;
  enemyHeroId?: string;
  playerHeroLevel?: number;
  enemyHeroLevel?: number;
  playerHeroHpOverride?: number;
  enemyHeroHpOverride?: number;
  careerKillBaseline?: Record<string, number>;
  playerDeck: string[];
  enemyDeck: string[];
  defaultUnitLevel?: number;
  shuffleDecks?: boolean;
  enableMaramataka?: boolean;
  maramatakaTimestampMs?: number;
}

export interface CardCatalog {
  cards: Record<string, CardDefinition>;
  heroes: Record<string, HeroDefinition>;
}

/**
 * Complete checklist of all 18 Stage 1 Creature Skill IDs from Section 9 of THE BRAIN.
 */
export const STAGE1_CREATURE_SKILL_IDS = [
  'root_barrier_2',
  'hasten_roots_1',
  'whakanoa_purify_1',
  'ngahere_mend_4',
  'patupaiarehe_aura_4',
  'stoneskin_6',
  'whakanoa_aura',
  'root_barrier_8',
  'overheal_canopy',
  'blight_2',
  'mana_surge_2',
  'makutu_backlash_4',
  'blight_4',
  'makutu_silence_1',
  'makutu_locked_lane_1',
  'rarohenga_drain_6',
  'revive_1',
  'makutu_backlash_8',
  'graveyard_seal_5star',
] as const;

export const STAGE2_CREATURE_SKILL_IDS = [
  'hero_blessing_6',
  'quick_deploy_1',
  'soul_reaper',
  'makutu_silence_2',
  'dodge_3',
  'undertow_delay_1',
  'dodge_4',
  'tide_shift_1',
  'frost_freeze_4',
  'anchor_punga',
  'moana_shield_6',
  'tide_shift_2',
  'taniwha_ambush_6',
  'dodge_6',
  'frost_freeze_8',
  'tidal_cycle',
  'paralysis_2',
  'sky_strike_2',
  'gale_strip_1',
  'squall_haste_1',
  'chain_lightning_4',
  'paralysis_4',
  'tempest_backlash_6',
  'gale_strip_2',
  'sky_strike_7',
  'eye_of_the_storm',
  'sky_strike_8',
  'chain_lightning_8',
  'battle_rush_2',
  'pierce_2',
  'bloodlust_4',
  'unyielding',
  'war_cry_4',
  'hero_slayer_4',
  'execute_6',
  'shatter_barrier_6',
  'cleave_6',
  'counter_6',
  'pierce_8',
  'rangatira_command',
  'tipua_alignment',
  'maui_hook_card',
  'tipua_rebirth',
] as const;

export interface EventPlaybackStep {
  event?: EngineEvent;
  stateAfter: MatchState;
  activeSide: Side;
  turnNumber: number;
  label?: string;
}

export type AutoPlayAction =
  | { type: 'DEPLOY_CARD'; handIndex: number }
  | { type: 'END_DEPLOY' };

export type EngineEventRecorder = (event: EngineEvent, stateAfter: MatchState) => void;

/* ============================================================================
   Aotearoa Story Campaign & Tohu 3-Star Mastery Types (v0.4.0)
   ============================================================================ */

export type TohuObjectiveType =
  | 'WIN_MATCH'
  | 'MIN_WHAKAPAPA_TIER'
  | 'MAX_UNITS_LOST'
  | 'MIN_TERRAIN_OVERRIDES'
  | 'MIN_HERO_HP_PERCENT'
  | 'WIN_WITHIN_ROUNDS'
  | 'MIN_DECK_RETURNS'
  | 'MIN_DISCARDS'
  | 'MIN_DODGES'
  | 'MIN_CLEANSES';

export interface TohuObjective {
  id: 'tohu1' | 'tohu2' | 'tohu3';
  type: TohuObjectiveType;
  value?: number;
  label: string;
  reoLabel: string;
}

export type StarMilestoneThreshold = 10 | 20 | 30;

export interface CampaignStarMilestoneChest {
  threshold: StarMilestoneThreshold;
  name: string;
  reoName: string;
  mauriPoints: number;
  koha: number;
  taMokoInk: number;
  xp: number;
  heroShards?: number;
  campaignHeroLevelGain?: number;
  rewardCardId?: string;
}

export interface CampaignSupportPack {
  id: string;
  name: string;
  reoName: string;
  kohaCost: number;
  cardPool: string[];
  description: string;
  reoDescription: string;
}

export interface CampaignReward {
  xp: number;
  mauriPoints: number;
  taMokoInk: number;
  koha?: number;
  unlockHeroId?: string;
}

export interface CampaignNode {
  id: string;
  chapterId: string;
  nodeIndex: number; // 1..10
  name: string;
  reoName: string;
  description: string;
  reoDescription: string;
  isTutorial: boolean;
  isTutorialStage?: boolean;
  isBoss: boolean;
  tutorialTip?: {
    en: string;
    reoRua: string;
    mi: string;
  };
  tacticalClues?: {
    en: string;
    reoRua: string;
    mi: string;
  };
  supportPack?: CampaignSupportPack;
  enemyHeroId: string;
  enemyHeroLevel: number;
  enemyHeroHpOverride?: number;
  enemyDeck: string[];
  firstClearCardRewardId: string;
  firstClearHeroRewardId?: string;
  tohuObjectives: [TohuObjective, TohuObjective, TohuObjective];
  firstClearReward: CampaignReward;
  repeatReward: CampaignReward;
  mapOffset: { x: number; y: number };
}

export interface CampaignChapter {
  id: string;
  number: number; // 1..9
  name: string;
  reoName: string;
  regionFaction: AtuaFaction;
  playable: boolean;
  mapPos: { x: number; y: number }; // 0..1000 SVG coordinate space
  description: string;
  reoDescription: string;
  nodes: CampaignNode[];
  starMilestoneChests?: CampaignStarMilestoneChest[];
}

export interface TohuEvaluationResult {
  tohu1: boolean;
  tohu2: boolean;
  tohu3: boolean;
  stars: 0 | 1 | 2 | 3;
}

export interface CampaignNodeRecord {
  tohu1: boolean;
  tohu2: boolean;
  tohu3: boolean;
  stars: 0 | 1 | 2 | 3;
  clears: number;
}

export interface CampaignProgressState {
  campaignSchemaVersion: number;
  accountXp: number;
  accountLevel: number;
  mauriPoints: number;
  taMokoInk: number;
  koha: number;
  heroShards: number;
  purchasedStagePackIds: string[];
  unlockedHeroIds: string[];
  unlockedCardIds: string[];
  campaignProgressionDeck: CampaignProgressionDeck;
  nodeRecords: Record<string, CampaignNodeRecord>;
  claimedStarChests: Record<string, number[]>;
  lastPlayedChapterId: string | null;
  lastPlayedNodeId: string | null;
}
