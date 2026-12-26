import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CATALOG,
  STAGE2_PRESET_DECKS,
  applyWeroChoice,
  computeAutoPlayActions,
  createMatch,
  deploySingleCard,
  getCardDefinition,
  getHeroDefinition,
  getSanitizedMatchStateForPlayer,
  initializeInteractiveMatch,
  resolveValidHeroId,
  runOpeningEnemyTurnIfNeeded,
  runPlayerCombatAndEnemyTurn,
  type AtuaFaction,
  type EngineEvent,
  type EventPlaybackStep,
  type KillBorderTier,
  type MatchState,
  type PlayerMatchAction,
  type TurnOrderMode,
} from '../engine';
import {
  computeVisibleLaneCount,
  getGraveyardAnchor,
  getHalfZ,
  getHeroAnchor,
  getLaneX,
  playSfx,
  stopAdaptiveAmbience,
  updateAdaptiveAmbience,
  type ActiveAttackLunge,
  type ActiveCardDiscarded,
  type ActiveCardDraw,
  type ActiveCardSentToDeck,
  type ActiveDodgeBlur,
  type ActiveExileBurst,
  type ActiveHeroStrike,
  type ActiveHookDrag,
  type ActiveLightningArc,
  type ActiveMauriOrb,
  type ActivePierceSlash,
  type ActiveResurrectionRise,
  type ActiveShockwave,
  type ActiveSkyDive,
  type ActiveTideSlide,
  type ActiveWhakapapaPulse,
  type RealmSurgeEvent,
} from '../scene';
import {
  buildCareerKillBaseline,
  commitMatchToCareer,
  loadCareerState,
  setEquippedKillBorder as persistEquippedKillBorder,
  type CareerStoreState,
} from './careerStore';

export interface FloatingPopup {
  id: string;
  text: string;
  kind:
    | 'damage'
    | 'counter'
    | 'heal'
    | 'cleanse'
    | 'makutu'
    | 'override'
    | 'whakapapa'
    | 'hero'
    | 'dodge'
    | 'tide'
    | 'storm'
    | 'pierce'
    | 'maramataka';
  laneIndex: number;
  side: 'PLAYER' | 'ENEMY' | 'CENTER';
  createdAt: number;
}

export type TerrainPersistenceMode = 'persistent' | 'card-linked';

export interface QuickPresetOption {
  id: string;
  label: string;
  heroId: string;
  cardIds: readonly string[];
  faction: AtuaFaction;
}

export const QUICK_PRESET_OPTIONS: readonly QuickPresetOption[] = [
  ...STAGE2_PRESET_DECKS.map((p) => ({
    id: p.id,
    label: p.id === 'preset_hybrid_pouakai' ? 'Hybrid — Te Pouākai' : `${p.name} (${getHeroDefinition(p.heroId, DEFAULT_CATALOG).name})`,
    heroId: p.heroId,
    cardIds: p.cardIds,
    faction: getHeroDefinition(p.heroId, DEFAULT_CATALOG).faction,
  })),
  {
    id: 'preset_tu_striker',
    label: 'Tū-Rangatira (5★ Taiaha Hook)',
    heroId: 'hero_tumatauenga_02',
    cardIds: STAGE2_PRESET_DECKS[4].cardIds,
    faction: 'TUMATAUENGA',
  },
  {
    id: 'preset_kupe_striker',
    label: 'Kupe-o-te-Moana (5★ Ocean Hook)',
    heroId: 'hero_tangaroa_02',
    cardIds: STAGE2_PRESET_DECKS[2].cardIds,
    faction: 'TANGAROA',
  },
];

function getPresetById(id: string): QuickPresetOption {
  return QUICK_PRESET_OPTIONS.find((p) => p.id === id) ?? QUICK_PRESET_OPTIONS[0];
}

export interface SessionMatchSetup {
  playerHeroId: string;
  playerHeroLevel: number;
  playerCardIds: string[];
  enemyHeroId: string;
  enemyHeroLevel: number;
  enemyCardIds: string[];
  turnOrderMode?: TurnOrderMode;
  campaignNodeId?: string;
  playerHeroHpOverride?: number;
  enemyHeroHpOverride?: number;
}

export interface InitiativeBannerState {
  firstPlayer: 'PLAYER' | 'ENEMY';
  responderSide: 'PLAYER' | 'ENEMY';
  choice: 'MEASURED_RESPONSE' | 'FIERCE_CHALLENGE';
  ts: number;
}

export type HeroAbilityAnimState = {
  kind: 'WHAKAPAPA' | 'HERO_SKILL' | 'HERO_STRIKE';
  tier: number;
  ts: number;
} | null;

function makeCustomMatch(
  seed: string,
  terrainPersistence: TerrainPersistenceMode,
  career: CareerStoreState,
  setup: SessionMatchSetup
): MatchState {
  const safePlayerHero = resolveValidHeroId(setup.playerHeroId);
  const safeEnemyHero = resolveValidHeroId(setup.enemyHeroId);
  return createMatch({
    matchId: `s2_${seed}`,
    rngSeed: seed,
    terrainPersistence,
    turnOrderMode: setup.turnOrderMode ?? 'RANDOM',
    playerHeroId: safePlayerHero,
    enemyHeroId: safeEnemyHero,
    playerHeroLevel: setup.playerHeroLevel,
    enemyHeroLevel: setup.enemyHeroLevel,
    playerHeroHpOverride: setup.playerHeroHpOverride,
    enemyHeroHpOverride: setup.enemyHeroHpOverride,
    careerKillBaseline: buildCareerKillBaseline(career),
    playerDeck: [...setup.playerCardIds],
    enemyDeck: [...setup.enemyCardIds],
    enableMaramataka: true,
  });
}

function presetIdsToSetup(
  career: CareerStoreState,
  playerPresetId: string,
  enemyPresetId: string,
  turnOrderMode: TurnOrderMode = 'RANDOM'
): SessionMatchSetup {
  const pPreset = getPresetById(playerPresetId);
  const ePreset = getPresetById(enemyPresetId);
  const safePlayerHero = resolveValidHeroId(pPreset.heroId);
  const safeEnemyHero = resolveValidHeroId(ePreset.heroId);
  return {
    playerHeroId: safePlayerHero,
    playerHeroLevel:
      career.heroes[safePlayerHero]?.level ?? (safePlayerHero === 'hero_tumatauenga_02' || safePlayerHero === 'hero_tangaroa_02' ? 5 : 1),
    playerCardIds: [...pPreset.cardIds],
    enemyHeroId: safeEnemyHero,
    enemyHeroLevel: career.heroes[safeEnemyHero]?.level ?? 1,
    enemyCardIds: [...ePreset.cardIds],
    turnOrderMode,
  };
}

function makePresetMatch(
  seed: string,
  terrainPersistence: TerrainPersistenceMode,
  career: CareerStoreState,
  playerPresetId: string,
  enemyPresetId: string
): MatchState {
  return makeCustomMatch(
    seed,
    terrainPersistence,
    career,
    presetIdsToSetup(career, playerPresetId, enemyPresetId)
  );
}

let seq = 1;
const uid = (prefix: string) => `${prefix}_${seq++}`;

const TERRAIN_LABEL: Record<AtuaFaction | 'NEUTRAL', string> = {
  NEUTRAL: 'Neutral',
  TANE_MAHUTA: 'Ngahere Canopy',
  TANGAROA: 'Surging Tide',
  TAWHIRIMATEA: 'Raging Squall',
  TUMATAUENGA: 'Kōkōwai Battleground',
  WHIRO: 'Rarohenga Mist',
};

const HERO_SKILL_LABEL: Record<string, string> = {
  leaf_bloom: 'Gift of Tāne!',
  rarohenga_curse: 'Curse of Rarohenga!',
  roots_of_tane: 'Roots of Tāne!',
  grasp_of_rarohenga: 'Grasp of Rarohenga!',
  matau_o_tangaroa: 'Te Matau-a-Tangaroa!',
  uira_barrage: 'Uira Barrage!',
  te_wero_o_tu: 'Te Wero o Tū!',
  tidal_surge: 'Tidal Surge!',
  cyclone_fury: 'Cyclone Fury!',
  dew_of_tane: 'Dew of Tāne!',
  manuka_balm: 'Mānuka Balm!',
  bloom_barrier: 'Bloom Barrier!',
  whisper_of_blight: 'Whisper of Blight!',
  dusk_drain: 'Dusk Drain!',
  hex_of_te_po: 'Hex of Te Pō!',
  coastal_splash: 'Coastal Splash!',
  rip_current: 'Rip Current!',
  undertow_strike: 'Undertow Strike!',
  static_gust: 'Static Gust!',
  gale_spark: 'Gale Spark!',
  thunder_arc: 'Thunder Arc!',
  first_charge: 'First Charge!',
  taiaha_thrust: 'Taiaha Thrust!',
  war_cry_strike: 'War Cry Strike!',
  fury_of_tu: 'Fury of Tū!',
};

const SKILL_NAME_BY_ID: Record<string, string> = (() => {
  const map: Record<string, string> = {
    makutu_backlash_trigger: 'Mākutu: Backlash',
    tipua_alignment: 'Tipua Alignment',
    tipua_rebirth: 'Tipua Rebirth',
    maui_hook_card: 'Te Matau-a-Māui',
    solar_flare: 'Solar Flare',
    maramataka_shift: 'Maramataka Shift',
    tectonic_override: 'Tectonic Override',
    eternal_anchor: 'Eternal Anchor',
    sky_down_blessing: 'Sky-Down Blessing',
  };
  for (const card of Object.values(DEFAULT_CATALOG.cards)) {
    for (const sk of card.skills) {
      map[sk.id] = sk.name;
    }
  }
  return map;
})();

const FACTION_LABEL: Record<AtuaFaction, string> = {
  TANE_MAHUTA: 'Tāne-mahuta',
  TANGAROA: 'Tangaroa',
  TAWHIRIMATEA: 'Tāwhirimātea',
  TUMATAUENGA: 'Tūmatauenga',
  WHIRO: 'Whiro',
};

const STATUS_DISPLAY_LABEL: Record<string, string> = {
  MAKUTU_SEAL: 'Mākutu: Silence',
  MAKUTU_BACKLASH: 'Mākutu: Backlash',
  MAKUTU_LOCKED_LANE: 'Locked Lane',
  PARALYZE: 'Paralysis',
  FREEZE: 'Freeze',
  BARRIER: 'Barrier',
  BLIGHT: 'Blight',
};

function friendlyCardName(cardId: string): string {
  try {
    return getCardDefinition(cardId, DEFAULT_CATALOG).name;
  } catch {
    return 'Card';
  }
}

function describeEvent(event: EngineEvent): string {
  switch (event.type) {
    case 'LANE_CREATED':
      return `Lane ${event.payload.laneIndex + 1} manifests!`;
    case 'LANES_COLLAPSED':
      return `Lanes collapse to ${event.payload.newLaneCount}`;
    case 'WERO_RESOLVED':
      return `${event.payload.responderSide === 'PLAYER' ? 'Player' : 'Enemy'} chose ${
        event.payload.choice === 'FIERCE_CHALLENGE' ? 'Fierce Challenge' : 'Measured Response'
      }`;
    case 'CARD_DRAWN':
      if (event.payload.cardId) {
        const name = friendlyCardName(event.payload.cardId);
        return event.payload.side === 'PLAYER' ? `You draw ${name}` : `Enemy draws ${name}`;
      }
      return event.payload.side === 'PLAYER' ? 'You draw a card' : 'Enemy draws a card';
    case 'CARD_SENT_TO_DECK':
      return `${event.payload.side === 'PLAYER' ? 'Your' : 'Enemy'} card returned to ${
        event.payload.position === 'TOP' ? 'top' : 'bottom'
      } of Deck`;
    case 'CARD_DISCARDED':
      return `${event.payload.side === 'PLAYER' ? 'You discarded' : 'Enemy discarded'} ${friendlyCardName(
        event.payload.cardId
      )}`;
    case 'UNIT_DEPLOYED': {
      const def = getCardDefinition(event.payload.unit.cardId, DEFAULT_CATALOG);
      return `${event.payload.side === 'PLAYER' ? 'You deploy' : 'Enemy deploys'} ${def.name} → Lane ${
        event.payload.laneIndex + 1
      }`;
    }
    case 'TERRAIN_OVERRIDDEN':
      return `Override → ${TERRAIN_LABEL[event.payload.newTerrain]} (Lane ${event.payload.laneIndex + 1})`;
    case 'TERRAIN_CHANGED':
      return `Lane ${event.payload.laneIndex + 1}: ${TERRAIN_LABEL[event.payload.terrain]}`;
    case 'MARAMATAKA_SHIFTED':
      return `Maramataka: ${FACTION_LABEL[event.payload.alignedFaction]}`;
    case 'DODGE_TRIGGERED':
      return `Lane ${event.payload.laneIndex + 1}: Dodge!`;
    case 'TIDE_SHIFTED':
      return `Tide Shift: Lane ${event.payload.fromLaneIndex + 1} → ${event.payload.toLaneIndex + 1}`;
    case 'WHAKAPAPA_TRIGGERED':
      return `${FACTION_LABEL[event.payload.faction]} Whakapapa ${event.payload.tier}!`;
    case 'HERO_SKILL_FIRED':
      return `Hero Skill — ${HERO_SKILL_LABEL[event.payload.skillId] ?? 'Atua Power!'}`;
    case 'UNIT_DRAGGED_TO_FRONT':
      return `Hook pulls target to Lane 1!`;
    case 'HERO_STRIKE_RESOLVED':
      return `Hero Strike ${event.payload.hitIndex}/${event.payload.totalHits}: -${event.payload.damage}`;
    case 'KILL_MILESTONE_UNLOCKED':
      return `Milestone Unlocked (${event.payload.totalKills} kills)!`;
    case 'RESURRECTION_BLOCKED':
      return event.payload.reason === 'GRAVEYARD_SEALED'
        ? 'Resurrection blocked by Rāhui Pō'
        : 'Resurrection blocked (Exiled)';
    case 'SKILL_TRIGGERED': {
      const name = SKILL_NAME_BY_ID[event.payload.skillId];
      return name ? `${name}` : '';
    }
    case 'ATTACK_RESOLVED':
      return event.payload.hitHeroDirectly
        ? `Lane ${event.payload.laneIndex + 1}: Hero hit for ${event.payload.damage}`
        : `Lane ${event.payload.laneIndex + 1}: ${event.payload.damage} dmg${
            event.payload.isCounterMatchup ? ' (+20%)' : ''
          }`;
    case 'STATUS_APPLIED':
      return `${STATUS_DISPLAY_LABEL[event.payload.status] ?? 'Effect'} applied`;
    case 'STATUS_CLEANSED':
      return `Cleansed ${event.payload.cleansedStatuses
        .map((st) => STATUS_DISPLAY_LABEL[st] ?? st)
        .join(', ')}`;
    case 'UNIT_DIED':
      return `Unit fell on Lane ${event.payload.laneIndex + 1}`;
    case 'UNIT_RESURRECTED':
      return `Resurrected ${friendlyCardName(event.payload.cardId)}`;
    case 'UNIT_EXILED':
      return `Exiled ${friendlyCardName(event.payload.cardId)}`;
    case 'GRAVEYARD_SEALED':
      return `Rāhui Pō — ${event.payload.targetSide === 'PLAYER' ? 'Player' : 'Enemy'} Graveyard sealed`;
    case 'MATCH_ENDED':
      return event.payload.winner === 'PLAYER'
        ? 'Victory!'
        : event.payload.winner === 'ENEMY'
        ? 'Defeat'
        : 'Draw';
    default:
      return '';
  }
}

export interface MilestoneToast {
  entityId: string;
  borderTier: KillBorderTier;
  totalKills: number;
}

function findDominantBoardFaction(state: MatchState): { faction: AtuaFaction; intensity: number } {
  const counts: Record<AtuaFaction, number> = {
    TANE_MAHUTA: 0,
    TANGAROA: 0,
    TAWHIRIMATEA: 0,
    TUMATAUENGA: 0,
    WHIRO: 0,
  };
  let total = 0;
  for (const lane of state.lanes) {
    if (lane.playerTerrain !== 'NEUTRAL') {
      counts[lane.playerTerrain] += 1;
      total += 1;
    }
    if (lane.enemyTerrain !== 'NEUTRAL') {
      counts[lane.enemyTerrain] += 1;
      total += 1;
    }
  }
  if (total === 0) {
    const pFac = getHeroDefinition(state.playerHero.definitionId, DEFAULT_CATALOG).faction;
    return { faction: pFac, intensity: 0.25 };
  }
  let best: AtuaFaction = 'TANE_MAHUTA';
  let bestCount = -1;
  (Object.keys(counts) as AtuaFaction[]).forEach((fac) => {
    if (counts[fac] > bestCount) {
      bestCount = counts[fac];
      best = fac;
    }
  });
  return { faction: best, intensity: Math.min(1, 0.3 + total / 16) };
}

export function useMatchSession() {
  const [career, setCareer] = useState<CareerStoreState>(() => loadCareerState());
  const [seedCounter, setSeedCounter] = useState(1);
  const [playerPresetId, setPlayerPresetId] = useState('preset_tane');
  const [enemyPresetId, setEnemyPresetId] = useState('preset_whiro');
  const [activeSetup, setActiveSetup] = useState(() =>
    presetIdsToSetup(loadCareerState(), 'preset_tane', 'preset_whiro')
  );
  const [maramatakaShiftTs, setMaramatakaShiftTs] = useState<number>(0);
  const [terrainPersistence, setTerrainPersistenceState] = useState<TerrainPersistenceMode>('persistent');
  const [speed, setSpeed] = useState<1 | 2 | 3>(1);
  const [autoPlay, setAutoPlay] = useState(false);
  const [initialBoot] = useState(() => {
    const initialCareer = loadCareerState();
    const raw = makePresetMatch('matariki-s2-1', 'persistent', initialCareer, 'preset_tane', 'preset_whiro');
    return initializeInteractiveMatch(raw, DEFAULT_CATALOG);
  });
  const [matchState, setMatchState] = useState<MatchState>(() => initialBoot.finalState);
  const [initiativeBanner, setInitiativeBanner] = useState<InitiativeBannerState | null>(() =>
    initialBoot.weroEvent
      ? {
          firstPlayer: initialBoot.weroEvent.payload.firstPlayer,
          responderSide: initialBoot.weroEvent.payload.responderSide,
          choice: initialBoot.weroEvent.payload.choice,
          ts: Date.now(),
        }
      : null
  );
  const [isResolving, setIsResolving] = useState(false);
  const [eventTicker, setEventTicker] = useState<string | null>(null);
  const [activeCombatLane, setActiveCombatLane] = useState<number | null>(null);
  const [shockwaves, setShockwaves] = useState<ActiveShockwave[]>([]);
  const [mauriOrbs, setMauriOrbs] = useState<ActiveMauriOrb[]>([]);
  const [resurrectionRises, setResurrectionRises] = useState<ActiveResurrectionRise[]>([]);
  const [exileBursts, setExileBursts] = useState<ActiveExileBurst[]>([]);
  const [cardDraws, setCardDraws] = useState<ActiveCardDraw[]>([]);
  const [sentToDecks, setSentToDecks] = useState<ActiveCardSentToDeck[]>([]);
  const [discardedCards, setDiscardedCards] = useState<ActiveCardDiscarded[]>([]);
  const [playerDeckPulse, setPlayerDeckPulse] = useState<{ position: 'TOP' | 'BOTTOM'; ts: number } | null>(null);
  const [enemyDeckPulse, setEnemyDeckPulse] = useState<{ position: 'TOP' | 'BOTTOM'; ts: number } | null>(null);
  const [whakapapaPulses, setWhakapapaPulses] = useState<ActiveWhakapapaPulse[]>([]);
  const [playerWhakapapaFlashTs, setPlayerWhakapapaFlashTs] = useState<number>(0);
  const [enemyWhakapapaFlashTs, setEnemyWhakapapaFlashTs] = useState<number>(0);
  const [playerRealmSurge, setPlayerRealmSurge] = useState<RealmSurgeEvent | null>(null);
  const [enemyRealmSurge, setEnemyRealmSurge] = useState<RealmSurgeEvent | null>(null);
  const [playerHeroAnim, setPlayerHeroAnim] = useState<HeroAbilityAnimState>(null);
  const [enemyHeroAnim, setEnemyHeroAnim] = useState<HeroAbilityAnimState>(null);
  const [hookDrags, setHookDrags] = useState<ActiveHookDrag[]>([]);
  const [heroStrikes, setHeroStrikes] = useState<ActiveHeroStrike[]>([]);
  const [dodgeBlurs, setDodgeBlurs] = useState<ActiveDodgeBlur[]>([]);
  const [tideSlides, setTideSlides] = useState<ActiveTideSlide[]>([]);
  const [lightningArcs, setLightningArcs] = useState<ActiveLightningArc[]>([]);
  const [skyDives, setSkyDives] = useState<ActiveSkyDive[]>([]);
  const [pierceSlashes, setPierceSlashes] = useState<ActivePierceSlash[]>([]);
  const [milestoneToast, setMilestoneToast] = useState<MilestoneToast | null>(null);
  const [sealFlash, setSealFlash] = useState<{ side: 'PLAYER' | 'ENEMY'; ts: number } | null>(null);
  const [lunges, setLunges] = useState<ActiveAttackLunge[]>([]);
  const [popups, setPopups] = useState<FloatingPopup[]>([]);

  const timersRef = useRef<number[]>([]);
  const committedMatchIdRef = useRef<string | null>(null);
  const lastDealtMatchIdRef = useRef<string | null>(null);
  const laneWindowStartRef = useRef<number>(0);
  const setActiveLaneWindowOffset = useCallback((start: number) => {
    laneWindowStartRef.current = start;
  }, []);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      stopAdaptiveAmbience();
    };
  }, [clearTimers]);

  // Adaptive 5-Atua Taonga Pūoro audio bed following board terrain dominance
  useEffect(() => {
    const { faction, intensity } = findDominantBoardFaction(matchState);
    updateAdaptiveAmbience(faction, intensity);
  }, [matchState]);

  const scheduleCleanup = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const findUnitLocation = useCallback(
    (state: MatchState, instanceId: string): { laneIndex: number; side: 'PLAYER' | 'ENEMY' } | null => {
      for (const lane of state.lanes) {
        if (lane.playerSide?.instanceId === instanceId) return { laneIndex: lane.laneIndex, side: 'PLAYER' };
        if (lane.enemySide?.instanceId === instanceId) return { laneIndex: lane.laneIndex, side: 'ENEMY' };
      }
      return null;
    },
    []
  );

  const pushPopup = useCallback(
    (popup: Omit<FloatingPopup, 'id' | 'createdAt'>, now: number, ms = 1200) => {
      const pid = uid('pop');
      setPopups((prev) => [...prev.slice(-8), { ...popup, id: pid, createdAt: now }]);
      scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), ms);
    },
    [scheduleCleanup]
  );

  /**
   * Pure visual/audio observer reacting to ONE EngineEvent at a time emitted by /src/engine/.
   */
  const playSingleEvent = useCallback(
    (ev: EngineEvent, stateForLayout: MatchState) => {
      const now = performance.now();
      const visibleCount = computeVisibleLaneCount(stateForLayout);
      setEventTicker(describeEvent(ev));

      switch (ev.type) {
        case 'LANE_CREATED':
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('click');
          break;
        case 'LANES_COLLAPSED':
          setActiveCombatLane(null);
          break;
        case 'CARD_DRAWN': {
          playSfx('click');
          const did = uid('draw');
          const ownerHeroId =
            ev.payload.side === 'PLAYER'
              ? stateForLayout.playerHero.definitionId
              : stateForLayout.enemyHero.definitionId;
          const ownerHeroFaction = getHeroDefinition(ownerHeroId, DEFAULT_CATALOG).faction;
          const draw: ActiveCardDraw = {
            id: did,
            side: ev.payload.side,
            // Synchronously lock card-back color to owning Hero's Atua faction (zero stale flash)
            ownerHeroFaction,
            handIndex: ev.payload.handIndex,
            // Open-hand tactical visibility: reveal card face mid-flip for both PLAYER and ENEMY
            cardId: ev.payload.cardId,
            startedAt: now,
          };
          setCardDraws((prev) => [...prev.slice(-8), draw]);
          scheduleCleanup(() => setCardDraws((prev) => prev.filter((d) => d.id !== did)), 560);
          break;
        }
        case 'CARD_SENT_TO_DECK': {
          playSfx('tide_shift');
          const sid = uid('sdeck');
          const ownerHeroId =
            ev.payload.side === 'PLAYER'
              ? stateForLayout.playerHero.definitionId
              : stateForLayout.enemyHero.definitionId;
          const ownerHeroFaction = getHeroDefinition(ownerHeroId, DEFAULT_CATALOG).faction;
          const sent: ActiveCardSentToDeck = {
            id: sid,
            side: ev.payload.side,
            ownerHeroFaction,
            cardId: ev.payload.cardId,
            fromZone: ev.payload.fromZone,
            fromIndex: ev.payload.fromIndex,
            position: ev.payload.position,
            startedAt: now,
          };
          setSentToDecks((prev) => [...prev.slice(-6), sent]);
          if (ev.payload.side === 'PLAYER') {
            setPlayerDeckPulse({ position: ev.payload.position, ts: now });
            scheduleCleanup(() => setPlayerDeckPulse((cur) => (cur?.ts === now ? null : cur)), 900);
          } else {
            setEnemyDeckPulse({ position: ev.payload.position, ts: now });
            scheduleCleanup(() => setEnemyDeckPulse((cur) => (cur?.ts === now ? null : cur)), 900);
          }
          scheduleCleanup(() => setSentToDecks((prev) => prev.filter((d) => d.id !== sid)), 680);
          pushPopup(
            {
              text: ev.payload.position === 'TOP' ? 'TO DECK TOP' : 'TO DECK BOTTOM',
              kind: 'tide',
              laneIndex: ev.payload.fromZone === 'BATTLEFIELD' ? ev.payload.fromIndex : 2,
              side: ev.payload.side,
            },
            now,
            1200
          );
          break;
        }
        case 'CARD_DISCARDED': {
          playSfx('makutu');
          const did = uid('disc');
          const ownerHeroId =
            ev.payload.side === 'PLAYER'
              ? stateForLayout.playerHero.definitionId
              : stateForLayout.enemyHero.definitionId;
          const ownerHeroFaction = getHeroDefinition(ownerHeroId, DEFAULT_CATALOG).faction;
          const disc: ActiveCardDiscarded = {
            id: did,
            side: ev.payload.side,
            ownerHeroFaction,
            cardId: ev.payload.cardId,
            handIndex: ev.payload.handIndex,
            startedAt: now,
          };
          setDiscardedCards((prev) => [...prev.slice(-6), disc]);
          scheduleCleanup(() => setDiscardedCards((prev) => prev.filter((d) => d.id !== did)), 680);
          pushPopup(
            {
              text: `DISCARDED: ${friendlyCardName(ev.payload.cardId)}`,
              kind: 'makutu',
              laneIndex: 2,
              side: ev.payload.side,
            },
            now,
            1350
          );
          break;
        }
        case 'UNIT_DEPLOYED':
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('deploy', getCardDefinition(ev.payload.unit.cardId, DEFAULT_CATALOG));
          break;
        case 'MARAMATAKA_SHIFTED':
          playSfx('maramataka');
          setMaramatakaShiftTs(now);
          pushPopup(
            {
              text: `${ev.payload.phase.replace(/_/g, ' ')}`,
              kind: 'maramataka',
              laneIndex: Math.floor(visibleCount / 2),
              side: 'CENTER',
            },
            now,
            1450
          );
          break;
        case 'DODGE_TRIGGERED': {
          playSfx('dodge');
          const did = uid('dodge');
          setDodgeBlurs((prev) => [
            ...prev,
            { id: did, unitInstanceId: ev.payload.unitInstanceId, laneIndex: ev.payload.laneIndex, side: ev.payload.side, startedAt: now },
          ]);
          scheduleCleanup(() => setDodgeBlurs((prev) => prev.filter((d) => d.id !== did)), 500);
          pushPopup({ text: 'DODGE!', kind: 'dodge', laneIndex: ev.payload.laneIndex, side: ev.payload.side }, now);
          break;
        }
        case 'TIDE_SHIFTED': {
          setActiveCombatLane(ev.payload.toLaneIndex);
          playSfx('tide_shift');
          const tid = uid('tide');
          setTideSlides((prev) => [
            ...prev,
            {
              id: tid,
              unitInstanceId: ev.payload.unitInstanceId,
              side: ev.payload.side,
              fromLaneIndex: ev.payload.fromLaneIndex,
              toLaneIndex: ev.payload.toLaneIndex,
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setTideSlides((prev) => prev.filter((t) => t.id !== tid)), 520);
          pushPopup({ text: 'TIDE SHIFT!', kind: 'tide', laneIndex: ev.payload.toLaneIndex, side: ev.payload.side }, now);
          break;
        }
        case 'TERRAIN_OVERRIDDEN': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('override');
          const id = uid('sw');
          setShockwaves((prev) => [
            ...prev,
            { id, laneIndex: ev.payload.laneIndex, side: ev.payload.side, faction: ev.payload.newTerrain, startedAt: now },
          ]);
          scheduleCleanup(() => setShockwaves((prev) => prev.filter((s) => s.id !== id)), 720);
          pushPopup({ text: 'OVERRIDE!', kind: 'override', laneIndex: ev.payload.laneIndex, side: 'CENTER' }, now);
          break;
        }
        case 'ATTACK_RESOLVED': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('attack');
          const lunge: ActiveAttackLunge = {
            laneIndex: ev.payload.laneIndex,
            side: ev.payload.attackerSide,
            startedAt: now,
          };
          setLunges([lunge]);
          scheduleCleanup(() => setLunges((prev) => prev.filter((l) => l.startedAt !== now)), 420);

          const targetSide = ev.payload.attackerSide === 'PLAYER' ? 'ENEMY' : 'PLAYER';
          pushPopup(
            {
              text: ev.payload.isCounterMatchup ? `-${ev.payload.damage} (+20%)` : `-${ev.payload.damage}`,
              kind: ev.payload.isCounterMatchup ? 'counter' : 'damage',
              laneIndex: ev.payload.laneIndex,
              side: ev.payload.hitHeroDirectly ? 'CENTER' : targetSide,
            },
            now
          );
          break;
        }
        case 'STATUS_CLEANSED': {
          playSfx('cleanse');
          const loc = findUnitLocation(stateForLayout, ev.payload.targetInstanceId);
          pushPopup(
            {
              text: ev.payload.cleansedStatuses.includes('BARRIER') ? 'GALE STRIP!' : 'WHAKANOA',
              kind: ev.payload.cleansedStatuses.includes('BARRIER') ? 'storm' : 'cleanse',
              laneIndex: loc?.laneIndex ?? 2,
              side: loc?.side ?? 'PLAYER',
            },
            now
          );
          break;
        }
        case 'STATUS_APPLIED': {
          const st = ev.payload.status;
          const loc = findUnitLocation(stateForLayout, ev.payload.targetInstanceId);
          if (st === 'FREEZE') {
            playSfx('freeze');
            pushPopup({ text: 'FROZEN!', kind: 'tide', laneIndex: loc?.laneIndex ?? 1, side: loc?.side ?? 'ENEMY' }, now);
          } else if (st === 'PARALYZE') {
            playSfx('chain_lightning');
            pushPopup({ text: 'PARALYZED!', kind: 'storm', laneIndex: loc?.laneIndex ?? 1, side: loc?.side ?? 'ENEMY' }, now);
          } else if (st.startsWith('MAKUTU') || st === 'BLIGHT') {
            playSfx('makutu');
          } else if (st === 'BARRIER') {
            playSfx('barrier');
          }
          break;
        }
        case 'SKILL_TRIGGERED': {
          const sid = ev.payload.skillId;
          const srcLoc = findUnitLocation(stateForLayout, ev.payload.sourceInstanceId);
          if (srcLoc) {
            setActiveCombatLane(srcLoc.laneIndex);
          }
          if (sid.startsWith('chain_lightning')) {
            playSfx('chain_lightning');
            const targets = ev.payload.targetInstanceIds
              .map((tid) => findUnitLocation(stateForLayout, tid))
              .filter((loc): loc is { laneIndex: number; side: 'PLAYER' | 'ENEMY' } => Boolean(loc))
              .map((loc): [number, number, number] => [getLaneX(loc.laneIndex, visibleCount, laneWindowStartRef.current), 0.45, getHalfZ(loc.side)]);
            const aid = uid('arc');
            setLightningArcs((prev) => [
              ...prev,
              { id: aid, from: [getLaneX(srcLoc?.laneIndex ?? 0, visibleCount, laneWindowStartRef.current), 3.6, 0], targets, startedAt: now },
            ]);
            scheduleCleanup(() => setLightningArcs((prev) => prev.filter((a) => a.id !== aid)), 480);
            pushPopup({ text: 'CHAIN LIGHTNING!', kind: 'storm', laneIndex: srcLoc?.laneIndex ?? 1, side: 'CENTER' }, now);
          } else if (sid.startsWith('sky_strike')) {
            playSfx('sky_strike');
            const oppSide = srcLoc?.side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
            const skyId = uid('sky');
            const from: [number, number, number] = [getLaneX(srcLoc?.laneIndex ?? 0, visibleCount, laneWindowStartRef.current), 2.8, getHalfZ(srcLoc?.side ?? 'PLAYER')];
            const to = getHeroAnchor(oppSide, visibleCount);
            setSkyDives((prev) => [...prev, { id: skyId, from, to, startedAt: now }]);
            scheduleCleanup(() => setSkyDives((prev) => prev.filter((d) => d.id !== skyId)), 560);
            pushPopup({ text: 'SKY STRIKE!', kind: 'storm', laneIndex: srcLoc?.laneIndex ?? 0, side: oppSide }, now);
          } else if (sid.startsWith('shatter_barrier') || sid.startsWith('pierce') || sid.startsWith('cleave')) {
            playSfx('pierce');
            const tLoc = findUnitLocation(stateForLayout, ev.payload.targetInstanceIds[0] ?? '') ?? srcLoc;
            const pid = uid('pierce');
            const pos: [number, number, number] = [getLaneX(tLoc?.laneIndex ?? 0, visibleCount, laneWindowStartRef.current), 0.56, getHalfZ(tLoc?.side ?? 'ENEMY')];
            setPierceSlashes((prev) => [...prev, { id: pid, position: pos, startedAt: now }]);
            scheduleCleanup(() => setPierceSlashes((prev) => prev.filter((p) => p.id !== pid)), 500);
            pushPopup({ text: sid.startsWith('shatter') ? 'SHATTER!' : 'PIERCE!', kind: 'pierce', laneIndex: tLoc?.laneIndex ?? 0, side: tLoc?.side ?? 'ENEMY' }, now);
          } else if (sid === 'tipua_alignment' || sid === 'tipua_rebirth') {
            playSfx('whakapapa');
            pushPopup({ text: 'TIPUA SHIFT!', kind: 'whakapapa', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'PLAYER' }, now, 1250);
          } else if (sid === 'maui_hook_card') {
            playSfx('override');
            pushPopup({ text: 'TE MATAU-A-MĀUI!', kind: 'counter', laneIndex: srcLoc?.laneIndex ?? 0, side: 'CENTER' }, now, 1250);
          } else if (sid === 'solar_flare') {
            playSfx('override');
            pushPopup({ text: 'SOLAR FLARE!', kind: 'storm', laneIndex: srcLoc?.laneIndex ?? 1, side: 'CENTER' }, now, 1300);
          } else if (sid === 'maramataka_shift') {
            playSfx('maramataka');
            setMaramatakaShiftTs(now);
            pushPopup({ text: 'MARAMATAKA SHIFT!', kind: 'whakapapa', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'PLAYER' }, now, 1250);
          } else if (sid === 'tectonic_override') {
            playSfx('override');
            pushPopup({ text: 'TECTONIC OVERRIDE!', kind: 'pierce', laneIndex: srcLoc?.laneIndex ?? 1, side: 'CENTER' }, now, 1300);
          } else if (sid === 'eternal_anchor') {
            playSfx('barrier');
            pushPopup({ text: 'ETERNAL ANCHOR!', kind: 'whakapapa', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'PLAYER' }, now, 1250);
          } else if (sid === 'sky_down_blessing') {
            playSfx('whakapapa');
            pushPopup({ text: 'SKY-DOWN BLESSING!', kind: 'hero', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'PLAYER' }, now, 1350);
          } else if (sid.startsWith('taniwha_ambush')) {
            playSfx('tide_shift');
            pushPopup({ text: 'AMBUSH!', kind: 'tide', laneIndex: srcLoc?.laneIndex ?? 0, side: 'CENTER' }, now);
          } else if (ev.payload.effectType === 'HEAL') {
            playSfx('heal');
            pushPopup({ text: '+HEAL', kind: 'heal', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'PLAYER' }, now);
          } else if (sid === 'makutu_backlash_trigger') {
            playSfx('makutu');
            pushPopup({ text: 'MĀKUTU!', kind: 'makutu', laneIndex: srcLoc?.laneIndex ?? 2, side: 'CENTER' }, now);
          } else if (ev.payload.effectType === 'REVIVE') {
            playSfx('whakapapa');
            pushPopup({ text: sid === 'tidal_cycle' ? 'TIDAL CYCLE!' : 'REVIVE!', kind: 'whakapapa', laneIndex: srcLoc?.laneIndex ?? 1, side: srcLoc?.side ?? 'ENEMY' }, now);
          }
          break;
        }
        case 'WHAKAPAPA_TRIGGERED': {
          playSfx('whakapapa');
          const wpid = uid('wp');
          setWhakapapaPulses((prev) => [
            ...prev.slice(-4),
            {
              id: wpid,
              side: ev.payload.side,
              faction: ev.payload.faction,
              tier: ev.payload.tier,
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setWhakapapaPulses((prev) => prev.filter((p) => p.id !== wpid)), 1150);
          if (ev.payload.side === 'PLAYER') {
            setPlayerWhakapapaFlashTs(now);
            setPlayerRealmSurge({ startedAt: now, tier: ev.payload.tier, kind: 'WHAKAPAPA' });
            setPlayerHeroAnim({ kind: 'WHAKAPAPA', tier: ev.payload.tier, ts: now });
            scheduleCleanup(() => setPlayerRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setPlayerHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          } else {
            setEnemyWhakapapaFlashTs(now);
            setEnemyRealmSurge({ startedAt: now, tier: ev.payload.tier, kind: 'WHAKAPAPA' });
            setEnemyHeroAnim({ kind: 'WHAKAPAPA', tier: ev.payload.tier, ts: now });
            scheduleCleanup(() => setEnemyRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setEnemyHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          }
          pushPopup({ text: `Whakapapa ${ev.payload.tier}`, kind: 'whakapapa', laneIndex: 2, side: ev.payload.side }, now, 1250);
          break;
        }
        case 'HERO_SKILL_FIRED':
          playSfx('hero_skill');
          if (ev.payload.side === 'PLAYER') {
            setPlayerWhakapapaFlashTs(now);
            setPlayerRealmSurge({ startedAt: now, tier: 10, kind: 'HERO_SKILL' });
            setPlayerHeroAnim({ kind: 'HERO_SKILL', tier: 10, ts: now });
            scheduleCleanup(() => setPlayerRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setPlayerHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          } else {
            setEnemyWhakapapaFlashTs(now);
            setEnemyRealmSurge({ startedAt: now, tier: 10, kind: 'HERO_SKILL' });
            setEnemyHeroAnim({ kind: 'HERO_SKILL', tier: 10, ts: now });
            scheduleCleanup(() => setEnemyRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setEnemyHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          }
          pushPopup(
            {
              text: (HERO_SKILL_LABEL[ev.payload.skillId] ?? ev.payload.skillId).toUpperCase(),
              kind: 'hero',
              laneIndex: 2,
              side: ev.payload.side,
            },
            now,
            1350
          );
          break;
        case 'UNIT_DRAGGED_TO_FRONT': {
          setActiveCombatLane(ev.payload.toLaneIndex);
          playSfx('override');
          const hid = uid('hook');
          const attackerSide = ev.payload.side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
          const from = getHeroAnchor(attackerSide, visibleCount);
          const to: [number, number, number] = [getLaneX(ev.payload.toLaneIndex, visibleCount, laneWindowStartRef.current), 0.55, getHalfZ(ev.payload.side)];
          setHookDrags((prev) => [...prev, { id: hid, from, to, startedAt: now }]);
          scheduleCleanup(() => setHookDrags((prev) => prev.filter((h) => h.id !== hid)), 660);
          break;
        }
        case 'HERO_STRIKE_RESOLVED': {
          setActiveCombatLane(0);
          playSfx('pierce');
          if (ev.payload.side === 'PLAYER') {
            setPlayerWhakapapaFlashTs(now);
            setPlayerRealmSurge({ startedAt: now, tier: 10, kind: 'HERO_SKILL' });
            setPlayerHeroAnim({ kind: 'HERO_STRIKE', tier: 10, ts: now });
            scheduleCleanup(() => setPlayerRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setPlayerHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          } else {
            setEnemyWhakapapaFlashTs(now);
            setEnemyRealmSurge({ startedAt: now, tier: 10, kind: 'HERO_SKILL' });
            setEnemyHeroAnim({ kind: 'HERO_STRIKE', tier: 10, ts: now });
            scheduleCleanup(() => setEnemyRealmSurge((cur) => (cur?.startedAt === now ? null : cur)), 1250);
            scheduleCleanup(() => setEnemyHeroAnim((cur) => (cur?.ts === now ? null : cur)), 1150);
          }
          const sid = uid('strike');
          const oppSide = ev.payload.side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
          const pos: [number, number, number] = [getLaneX(0, visibleCount, laneWindowStartRef.current), 0.52, getHalfZ(oppSide)];
          setHeroStrikes((prev) => [
            ...prev,
            { id: sid, position: pos, hitIndex: ev.payload.hitIndex, totalHits: ev.payload.totalHits, startedAt: now },
          ]);
          scheduleCleanup(() => setHeroStrikes((prev) => prev.filter((s) => s.id !== sid)), 560);
          pushPopup({ text: `STRIKE ${ev.payload.hitIndex}/${ev.payload.totalHits} -${ev.payload.damage}`, kind: 'counter', laneIndex: 0, side: oppSide }, now);
          break;
        }
        case 'KILL_MILESTONE_UNLOCKED':
          playSfx('victory');
          setMilestoneToast({
            entityId: ev.payload.instanceId,
            borderTier: ev.payload.borderTier,
            totalKills: ev.payload.totalKills,
          });
          scheduleCleanup(() => setMilestoneToast(null), 4000);
          break;
        case 'UNIT_DIED': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('death');
          const oid = uid('orb');
          setMauriOrbs((prev) => [
            ...prev,
            {
              id: oid,
              from: [getLaneX(ev.payload.laneIndex, visibleCount, laneWindowStartRef.current), 0.55, getHalfZ(ev.payload.side)],
              to: getGraveyardAnchor(ev.payload.side, visibleCount),
              color: ev.payload.side === 'PLAYER' ? '#5ef5a8' : '#c46bff',
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setMauriOrbs((prev) => prev.filter((o) => o.id !== oid)), 780);
          break;
        }
        case 'UNIT_RESURRECTED': {
          playSfx('resurrect');
          const rid = uid('res');
          const from = getGraveyardAnchor(ev.payload.side, visibleCount);
          const to: [number, number, number] =
            ev.payload.destination === 'BATTLEFIELD' && ev.payload.laneIndex !== undefined
              ? [getLaneX(ev.payload.laneIndex, visibleCount, laneWindowStartRef.current), 0.55, getHalfZ(ev.payload.side)]
              : [0, 0.85, 3.8];
          setResurrectionRises((prev) => [
            ...prev,
            { id: rid, from, to, color: ev.payload.side === 'PLAYER' ? '#5ef5a8' : '#c06bff', startedAt: now },
          ]);
          scheduleCleanup(() => setResurrectionRises((prev) => prev.filter((r) => r.id !== rid)), 820);
          pushPopup({ text: 'RESURRECTED!', kind: 'whakapapa', laneIndex: ev.payload.laneIndex ?? 2, side: ev.payload.side }, now, 1250);
          break;
        }
        case 'UNIT_EXILED': {
          playSfx('exile');
          const eid = uid('ex');
          const pos = getGraveyardAnchor(ev.payload.side, visibleCount);
          setExileBursts((prev) => [...prev, { id: eid, position: [pos[0], 0.55, pos[2]], startedAt: now }]);
          scheduleCleanup(() => setExileBursts((prev) => prev.filter((b) => b.id !== eid)), 750);
          pushPopup({ text: 'EXILED!', kind: 'makutu', laneIndex: visibleCount - 1, side: ev.payload.side }, now, 1250);
          break;
        }
        case 'GRAVEYARD_SEALED':
          playSfx('seal');
          setSealFlash({ side: ev.payload.targetSide, ts: now });
          pushPopup({ text: 'GRAVEYARD SEALED!', kind: 'makutu', laneIndex: visibleCount - 1, side: ev.payload.targetSide }, now, 1250);
          break;
        case 'MATCH_ENDED':
          playSfx('victory');
          break;
      }
    },
    [findUnitLocation, pushPopup, scheduleCleanup]
  );

  const playStepQueue = useCallback(
    (steps: EventPlaybackStep[], finalState: MatchState) => {
      if (steps.length === 0) {
        setMatchState(finalState);
        setIsResolving(false);
        setActiveCombatLane(null);
        setEventTicker(null);
        return;
      }

      setIsResolving(true);
      setActiveCombatLane(0);
      const stepDelay = speed === 3 ? 120 : speed === 2 ? 220 : 450;

      steps.forEach((step, idx) => {
        const id = window.setTimeout(() => {
          setMatchState(step.stateAfter);
          if (step.event) {
            playSingleEvent(step.event, step.stateAfter);
          } else if (step.label === 'ENEMY_TURN_START') {
            setActiveCombatLane(0);
            setEventTicker(null);
          } else if (step.label === 'YOUR_TURN_READY') {
            setActiveCombatLane(null);
            setEventTicker(null);
          }

          if (idx === steps.length - 1) {
            setMatchState(finalState);
            setIsResolving(false);
            setActiveCombatLane(null);
            if (!finalState.winner) {
              setEventTicker(null);
            }
          }
        }, idx * stepDelay);
        timersRef.current.push(id);
      });
    },
    [playSingleEvent, speed]
  );

  const dispatchAction = useCallback(
    (action: PlayerMatchAction) => {
      if (isResolving || matchState.winner) return;

      if (action.type === 'WERO_CHOICE') {
        playSfx('click');
        const afterWero = applyWeroChoice(matchState, action.choice, DEFAULT_CATALOG);
        const opening = runOpeningEnemyTurnIfNeeded(afterWero, DEFAULT_CATALOG);
        playStepQueue(opening.steps, opening.finalState);
        return;
      }

      if (action.type === 'DEPLOY_CARD') {
        try {
          const result = deploySingleCard(matchState, 'PLAYER', action.handIndex, DEFAULT_CATALOG);
          setMatchState(result.state);
          for (const ev of result.newEvents) {
            playSingleEvent(ev, result.state);
          }
          scheduleCleanup(() => setActiveCombatLane(null), 500);
        } catch {
          // Silently ignore invalid drop
        }
        return;
      }

      if (action.type === 'END_TURN') {
        playSfx('click');
        const { steps, finalState } = runPlayerCombatAndEnemyTurn(matchState, DEFAULT_CATALOG);
        playStepQueue(steps, finalState);
      }
    },
    [isResolving, matchState, playSingleEvent, playStepQueue, scheduleCleanup]
  );

  const setTerrainPersistence = useCallback((mode: TerrainPersistenceMode) => {
    setTerrainPersistenceState(mode);
    setMatchState((prev) => ({ ...prev, terrainPersistence: mode }));
  }, []);

  const resetVfxAndStartSetup = useCallback(
    (setup: SessionMatchSetup) => {
      clearTimers();
      setAutoPlay(false);
      setIsResolving(false);
      setEventTicker(null);
      setActiveCombatLane(null);
      setShockwaves([]);
      setMauriOrbs([]);
      setResurrectionRises([]);
      setExileBursts([]);
      setCardDraws([]);
      setSentToDecks([]);
      setDiscardedCards([]);
      setPlayerDeckPulse(null);
      setEnemyDeckPulse(null);
      setWhakapapaPulses([]);
      setPlayerWhakapapaFlashTs(0);
      setEnemyWhakapapaFlashTs(0);
      setPlayerRealmSurge(null);
      setEnemyRealmSurge(null);
      setPlayerHeroAnim(null);
      setEnemyHeroAnim(null);
      setHookDrags([]);
      setHeroStrikes([]);
      setDodgeBlurs([]);
      setTideSlides([]);
      setLightningArcs([]);
      setSkyDives([]);
      setPierceSlashes([]);
      setMilestoneToast(null);
      setSealFlash(null);
      setLunges([]);
      setPopups([]);
      setMaramatakaShiftTs(0);
      setInitiativeBanner(null);
      committedMatchIdRef.current = null;
      setActiveSetup(setup);
      setSeedCounter((prev) => {
        const next = prev + 1;
        const raw = makeCustomMatch(`matariki-s2-${next}`, terrainPersistence, career, setup);
        const init = initializeInteractiveMatch(raw, DEFAULT_CATALOG);
        setMatchState(init.finalState);
        if (init.weroEvent) {
          const ts = Date.now();
          setInitiativeBanner({
            firstPlayer: init.weroEvent.payload.firstPlayer,
            responderSide: init.weroEvent.payload.responderSide,
            choice: init.weroEvent.payload.choice,
            ts,
          });
          const clearId = window.setTimeout(() => {
            setInitiativeBanner((cur) => (cur?.ts === ts ? null : cur));
          }, 5000);
          timersRef.current.push(clearId);
        }
        return next;
      });
    },
    [clearTimers, terrainPersistence, career]
  );

  const dismissInitiativeBanner = useCallback(() => {
    setInitiativeBanner(null);
  }, []);

  const restartMatch = useCallback(() => {
    resetVfxAndStartSetup(activeSetup);
  }, [resetVfxAndStartSetup, activeSetup]);

  const startCustomMatch = useCallback(
    (setup: SessionMatchSetup) => {
      resetVfxAndStartSetup(setup);
    },
    [resetVfxAndStartSetup]
  );

  const startPresetMatch = useCallback(
    (nextPlayerPreset: string, nextEnemyPreset: string) => {
      setPlayerPresetId(nextPlayerPreset);
      setEnemyPresetId(nextEnemyPreset);
      resetVfxAndStartSetup(presetIdsToSetup(career, nextPlayerPreset, nextEnemyPreset));
    },
    [resetVfxAndStartSetup, career]
  );

  const onEquipKillBorder = useCallback(
    (entityType: 'CARD' | 'HERO', id: string, border: KillBorderTier) => {
      setCareer((prev) => persistEquippedKillBorder(prev, entityType, id, border));
    },
    []
  );

  // Staggered opening-deal CARD_DRAWN slide-and-flip choreography for BOTH sides
  useEffect(() => {
    if (lastDealtMatchIdRef.current === matchState.matchId) return;
    const openingDraws = (matchState.eventLog ?? [])
      .filter((ev): ev is Extract<EngineEvent, { type: 'CARD_DRAWN' }> => ev.type === 'CARD_DRAWN')
      .slice(0, 6);
    if (openingDraws.length === 0) return;

    lastDealtMatchIdRef.current = matchState.matchId;

    openingDraws.forEach((ev, idx) => {
      const tid = window.setTimeout(() => {
        const now = performance.now();
        const did = uid('deal');
        const ownerHeroId =
          ev.payload.side === 'PLAYER'
            ? matchState.playerHero.definitionId
            : matchState.enemyHero.definitionId;
        const ownerHeroFaction = getHeroDefinition(ownerHeroId, DEFAULT_CATALOG).faction;
        const draw: ActiveCardDraw = {
          id: did,
          side: ev.payload.side,
          ownerHeroFaction,
          handIndex: ev.payload.handIndex,
          cardId: ev.payload.cardId,
          startedAt: now,
        };
        setCardDraws((prev) => [...prev.slice(-8), draw]);
        const cid = window.setTimeout(() => {
          setCardDraws((prev) => prev.filter((d) => d.id !== did));
        }, 560);
        timersRef.current.push(cid);
      }, idx * 65);
      timersRef.current.push(tid);
    });
  }, [matchState.matchId, matchState.eventLog, matchState.playerHero.definitionId, matchState.enemyHero.definitionId]);

  useEffect(() => {
    if (matchState.winner && committedMatchIdRef.current !== matchState.matchId) {
      committedMatchIdRef.current = matchState.matchId;
      setCareer((prev) => commitMatchToCareer(prev, matchState));
    }
  }, [matchState]);

  useEffect(() => {
    if (matchState.winner && autoPlay) {
      setAutoPlay(false);
    }
  }, [matchState.winner, autoPlay]);

  useEffect(() => {
    if (
      !autoPlay ||
      isResolving ||
      matchState.winner ||
      matchState.activeSide !== 'PLAYER' ||
      matchState.activePhase !== 'DEPLOY'
    ) {
      return;
    }

    const actions = computeAutoPlayActions(matchState, DEFAULT_CATALOG);
    if (actions.length === 0) return;

    const next = actions[0];
    const delay = speed === 3 ? 150 : speed === 2 ? 260 : 500;
    const id = window.setTimeout(() => {
      if (next.type === 'DEPLOY_CARD') {
        dispatchAction({ type: 'DEPLOY_CARD', handIndex: next.handIndex });
      } else {
        dispatchAction({ type: 'END_TURN' });
      }
    }, delay);

    return () => window.clearTimeout(id);
  }, [autoPlay, isResolving, matchState, speed, dispatchAction]);

  // Symmetric fog-of-war sanitized snapshot for ALL /src/scene/ & /src/ui/ consumers
  const sanitizedState = useMemo(
    () => getSanitizedMatchStateForPlayer(matchState, 'PLAYER'),
    [matchState]
  );

  return {
    matchState: sanitizedState,
    career,
    onEquipKillBorder,
    isResolving,
    eventTicker,
    activeCombatLane,
    speed,
    setSpeed,
    autoPlay,
    setAutoPlay,
    terrainPersistence,
    setTerrainPersistence,
    playerPresetId,
    enemyPresetId,
    activeSetup,
    initiativeBanner,
    dismissInitiativeBanner,
    maramatakaShiftTs,
    startPresetMatch,
    startCustomMatch,
    shockwaves,
    mauriOrbs,
    resurrectionRises,
    exileBursts,
    cardDraws,
    sentToDecks,
    discardedCards,
    playerDeckPulse,
    enemyDeckPulse,
    whakapapaPulses,
    playerWhakapapaFlashTs,
    enemyWhakapapaFlashTs,
    playerRealmSurge,
    enemyRealmSurge,
    playerHeroAnim,
    enemyHeroAnim,
    hookDrags,
    heroStrikes,
    dodgeBlurs,
    tideSlides,
    lightningArcs,
    skyDives,
    pierceSlashes,
    milestoneToast,
    sealFlash,
    lunges,
    popups,
    dispatchAction,
    restartMatch,
    setActiveLaneWindowOffset,
    seedCounter,
  };
}
