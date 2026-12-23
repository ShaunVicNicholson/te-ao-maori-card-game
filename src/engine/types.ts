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
  | 'EXILE_GRAVEYARD';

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
  | { type: 'UNIT_DEPLOYED'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; unit: LaneUnit } }
  | { type: 'TERRAIN_CHANGED'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; terrain: AtuaFaction | 'NEUTRAL' } }
  | { type: 'TERRAIN_OVERRIDDEN'; payload: { laneIndex: number; side: 'PLAYER' | 'ENEMY'; newTerrain: AtuaFaction; oldTerrain: AtuaFaction } }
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
  rngCursor?: number;
  nextInstanceSeq?: number;
  defaultUnitLevel?: number;
  winner?: MatchWinner;
  endReason?: MatchEndReason;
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
  playerHeroId?: string;
  enemyHeroId?: string;
  playerHeroLevel?: number;
  enemyHeroLevel?: number;
  careerKillBaseline?: Record<string, number>;
  playerDeck: string[];
  enemyDeck: string[];
  defaultUnitLevel?: number;
  shuffleDecks?: boolean;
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
