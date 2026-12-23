import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CATALOG,
  STAGE1_TANE_DECK,
  STAGE1_WHIRO_DECK,
  applyWeroChoice,
  computeAutoPlayActions,
  createMatch,
  deploySingleCard,
  getCardDefinition,
  runOpeningEnemyTurnIfNeeded,
  runPlayerCombatAndEnemyTurn,
  type EngineEvent,
  type EventPlaybackStep,
  type KillBorderTier,
  type MatchState,
  type PlayerMatchAction,
} from '../engine';
import {
  computeVisibleLaneCount,
  getGraveyardAnchor,
  getHalfZ,
  getHeroAnchor,
  getLaneX,
  playSfx,
  type ActiveAttackLunge,
  type ActiveExileBurst,
  type ActiveHeroStrike,
  type ActiveHookDrag,
  type ActiveMauriOrb,
  type ActiveResurrectionRise,
  type ActiveShockwave,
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
  kind: 'damage' | 'counter' | 'heal' | 'cleanse' | 'makutu' | 'override' | 'whakapapa' | 'hero';
  laneIndex: number;
  side: 'PLAYER' | 'ENEMY' | 'CENTER';
  createdAt: number;
}

export type TerrainPersistenceMode = 'persistent' | 'card-linked';

function makeInitialMatch(
  seed: string,
  terrainPersistence: TerrainPersistenceMode,
  career: CareerStoreState
): MatchState {
  // firstPlayer: 'ENEMY' so the human PLAYER receives the Wero Opening Phase choice,
  // then watches Enemy Turn 1 step sequentially before taking Turn 2!
  return createMatch({
    matchId: `stage1_${seed}`,
    rngSeed: seed,
    terrainPersistence,
    firstPlayer: 'ENEMY',
    playerHeroId: 'hero_tane_01',
    enemyHeroId: 'hero_whiro_01',
    playerHeroLevel: career.heroes.hero_tane_01?.level ?? 1,
    enemyHeroLevel: career.heroes.hero_whiro_01?.level ?? 1,
    careerKillBaseline: buildCareerKillBaseline(career),
    playerDeck: [...STAGE1_TANE_DECK],
    enemyDeck: [...STAGE1_WHIRO_DECK],
  });
}

let seq = 1;
const uid = (prefix: string) => `${prefix}_${seq++}`;

function describeEvent(event: EngineEvent): string {
  switch (event.type) {
    case 'LANE_CREATED':
      return `Lane ${event.payload.laneIndex + 1} manifests!`;
    case 'LANES_COLLAPSED':
      return `Lanes collapse to ${event.payload.newLaneCount}`;
    case 'UNIT_DEPLOYED': {
      const def = getCardDefinition(event.payload.unit.cardId, DEFAULT_CATALOG);
      return `${event.payload.side === 'PLAYER' ? 'Player' : 'Enemy'} deploys ${def.name} → Lane ${event.payload.laneIndex + 1}`;
    }
    case 'TERRAIN_OVERRIDDEN':
      return `Instant Terrain Override on Lane ${event.payload.laneIndex + 1}!`;
    case 'TERRAIN_CHANGED':
      return `Lane ${event.payload.laneIndex + 1} shifts to ${event.payload.terrain === 'TANE_MAHUTA' ? 'Ngahere Canopy' : event.payload.terrain === 'WHIRO' ? 'Rarohenga Mist' : 'Neutral'}`;
    case 'WHAKAPAPA_TRIGGERED':
      return `${event.payload.side === 'PLAYER' ? 'Te Wao Nui' : 'Te Pōuri'} awakens Whakapapa ${event.payload.tier}!`;
    case 'HERO_SKILL_FIRED':
      return event.payload.skillId === 'leaf_bloom'
        ? '100 Mana — Gift of Tāne!'
        : event.payload.skillId === 'maui_hook'
        ? '100 Mana — Te Matau-a-Māui!'
        : '100 Mana — Curse of Rarohenga!';
    case 'UNIT_DRAGGED_TO_FRONT':
      return `Hook drags target from Lane ${event.payload.fromLaneIndex + 1} → Lane 1!`;
    case 'HERO_STRIKE_RESOLVED':
      return `Hero Strike ${event.payload.hitIndex}/${event.payload.totalHits}: -${event.payload.damage}`;
    case 'KILL_MILESTONE_UNLOCKED':
      return `Milestone Unlocked: ${event.payload.borderTier} (${event.payload.totalKills} kills)!`;
    case 'RESURRECTION_BLOCKED':
      return `Resurrection blocked (${event.payload.reason})`;
    case 'SKILL_TRIGGERED':
      if (event.payload.skillId === 'makutu_backlash_trigger') return 'Mākutu: Backlash triggers!';
      if (event.payload.effectType === 'REVIVE') return 'Revive triggered (1x max)!';
      return `${event.payload.skillId} (${event.payload.effectType})`;
    case 'ATTACK_RESOLVED':
      return event.payload.hitHeroDirectly
        ? `Lane ${event.payload.laneIndex + 1}: Direct Hero strike for ${event.payload.damage}`
        : `Lane ${event.payload.laneIndex + 1}: Attack resolves for ${event.payload.damage}${event.payload.isCounterMatchup ? ' (+20%)' : ''}`;
    case 'STATUS_APPLIED':
      return `${event.payload.status} applied`;
    case 'STATUS_CLEANSED':
      return `Whakanoa cleansed ${event.payload.cleansedStatuses.join(', ')}`;
    case 'UNIT_DIED':
      return `Unit fell on Lane ${event.payload.laneIndex + 1} — Mauri released`;
    case 'UNIT_RESURRECTED':
      return `Resurrected ${getCardDefinition(event.payload.cardId, DEFAULT_CATALOG).name} → ${event.payload.destination === 'HAND' ? 'Hand' : `Lane ${(event.payload.laneIndex ?? 0) + 1}`}`;
    case 'UNIT_EXILED':
      return `EXILED ${getCardDefinition(event.payload.cardId, DEFAULT_CATALOG).name}!`;
    case 'GRAVEYARD_SEALED':
      return `Rāhui Pō — ${event.payload.targetSide === 'PLAYER' ? 'Player' : 'Enemy'} Graveyard SEALED!`;
    case 'MATCH_ENDED':
      return `Match ended: ${event.payload.winner}`;
    default:
      return '';
  }
}

export interface MilestoneToast {
  entityId: string;
  borderTier: KillBorderTier;
  totalKills: number;
}

export function useMatchSession() {
  const [career, setCareer] = useState<CareerStoreState>(() => loadCareerState());
  const [seedCounter, setSeedCounter] = useState(1);
  const [terrainPersistence, setTerrainPersistenceState] = useState<TerrainPersistenceMode>('persistent');
  const [speed, setSpeed] = useState<1 | 2 | 3>(1);
  const [autoPlay, setAutoPlay] = useState(false);
  const [matchState, setMatchState] = useState<MatchState>(() => {
    const initialCareer = loadCareerState();
    return makeInitialMatch('matariki-stage1-1', 'persistent', initialCareer);
  });
  const [isResolving, setIsResolving] = useState(false);
  const [eventTicker, setEventTicker] = useState<string | null>(null);
  const [activeCombatLane, setActiveCombatLane] = useState<number | null>(null);
  const [shockwaves, setShockwaves] = useState<ActiveShockwave[]>([]);
  const [mauriOrbs, setMauriOrbs] = useState<ActiveMauriOrb[]>([]);
  const [resurrectionRises, setResurrectionRises] = useState<ActiveResurrectionRise[]>([]);
  const [exileBursts, setExileBursts] = useState<ActiveExileBurst[]>([]);
  const [hookDrags, setHookDrags] = useState<ActiveHookDrag[]>([]);
  const [heroStrikes, setHeroStrikes] = useState<ActiveHeroStrike[]>([]);
  const [milestoneToast, setMilestoneToast] = useState<MilestoneToast | null>(null);
  const [sealFlash, setSealFlash] = useState<{ side: 'PLAYER' | 'ENEMY'; ts: number } | null>(null);
  const [lunges, setLunges] = useState<ActiveAttackLunge[]>([]);
  const [popups, setPopups] = useState<FloatingPopup[]>([]);

  const timersRef = useRef<number[]>([]);
  const committedMatchIdRef = useRef<string | null>(null);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const scheduleCleanup = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  /**
   * Pure visual/audio observer reacting to ONE EngineEvent at a time emitted by /src/engine/.
   * Never computes combat math, damage totals, targeting, or RNG.
   */
  const playSingleEvent = useCallback(
    (ev: EngineEvent, stateForLayout: MatchState) => {
      const now = performance.now();
      const visibleCount = computeVisibleLaneCount(stateForLayout);
      setEventTicker(describeEvent(ev));

      switch (ev.type) {
        case 'LANE_CREATED': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('click');
          break;
        }
        case 'LANES_COLLAPSED': {
          setActiveCombatLane(null);
          break;
        }
        case 'UNIT_DEPLOYED': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('deploy', getCardDefinition(ev.payload.unit.cardId, DEFAULT_CATALOG));
          break;
        }
        case 'TERRAIN_OVERRIDDEN': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('override');
          const id = uid('sw');
          setShockwaves((prev) => [
            ...prev,
            {
              id,
              laneIndex: ev.payload.laneIndex,
              side: ev.payload.side,
              faction: ev.payload.newTerrain === 'WHIRO' ? 'WHIRO' : 'TANE_MAHUTA',
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setShockwaves((prev) => prev.filter((s) => s.id !== id)), 720);

          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            { id: pid, text: 'OVERRIDE!', kind: 'override', laneIndex: ev.payload.laneIndex, side: 'CENTER', createdAt: now },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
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
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text: ev.payload.isCounterMatchup
                ? `-${ev.payload.damage} (+20%)`
                : `-${ev.payload.damage}`,
              kind: ev.payload.isCounterMatchup ? 'counter' : 'damage',
              laneIndex: ev.payload.laneIndex,
              side: ev.payload.hitHeroDirectly ? 'CENTER' : targetSide,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          break;
        }
        case 'STATUS_CLEANSED': {
          playSfx('cleanse');
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            { id: pid, text: 'WHAKANOA', kind: 'cleanse', laneIndex: 2, side: 'PLAYER', createdAt: now },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          break;
        }
        case 'STATUS_APPLIED': {
          if (ev.payload.status.startsWith('MAKUTU') || ev.payload.status === 'BLIGHT') {
            playSfx('makutu');
          } else if (ev.payload.status === 'BARRIER') {
            playSfx('barrier');
          }
          break;
        }
        case 'SKILL_TRIGGERED': {
          if (ev.payload.effectType === 'HEAL') {
            playSfx('heal');
            const pid = uid('pop');
            setPopups((prev) => [
              ...prev.slice(-8),
              { id: pid, text: '+HEAL', kind: 'heal', laneIndex: 1, side: 'PLAYER', createdAt: now },
            ]);
            scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          } else if (ev.payload.skillId === 'makutu_backlash_trigger') {
            playSfx('makutu');
            const pid = uid('pop');
            setPopups((prev) => [
              ...prev.slice(-8),
              { id: pid, text: 'MĀKUTU!', kind: 'makutu', laneIndex: 2, side: 'CENTER', createdAt: now },
            ]);
            scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          } else if (ev.payload.effectType === 'REVIVE') {
            playSfx('whakapapa');
            const pid = uid('pop');
            setPopups((prev) => [
              ...prev.slice(-8),
              { id: pid, text: 'REVIVE!', kind: 'whakapapa', laneIndex: 2, side: 'ENEMY', createdAt: now },
            ]);
            scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          }
          break;
        }
        case 'WHAKAPAPA_TRIGGERED': {
          playSfx('whakapapa');
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text: `Whakapapa ${ev.payload.tier}`,
              kind: 'whakapapa',
              laneIndex: 2,
              side: ev.payload.side,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1250);
          break;
        }
        case 'HERO_SKILL_FIRED': {
          playSfx('hero_skill');
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text:
                ev.payload.skillId === 'leaf_bloom'
                  ? 'GIFT OF TĀNE!'
                  : ev.payload.skillId === 'maui_hook'
                  ? 'TE MATAU-A-MĀUI!'
                  : 'CURSE OF RAROHENGA!',
              kind: 'hero',
              laneIndex: 2,
              side: ev.payload.side,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1350);
          break;
        }
        case 'UNIT_DRAGGED_TO_FRONT': {
          playSfx('override');
          const hid = uid('hook');
          const attackerSide = ev.payload.side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
          const from = getHeroAnchor(attackerSide, visibleCount);
          const to: [number, number, number] = [
            getLaneX(ev.payload.toLaneIndex, visibleCount),
            0.55,
            getHalfZ(ev.payload.side),
          ];
          setHookDrags((prev) => [...prev, { id: hid, from, to, startedAt: now }]);
          scheduleCleanup(() => setHookDrags((prev) => prev.filter((h) => h.id !== hid)), 660);
          break;
        }
        case 'HERO_STRIKE_RESOLVED': {
          playSfx('attack');
          const sid = uid('strike');
          const oppSide = ev.payload.side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
          const pos: [number, number, number] = [
            getLaneX(0, visibleCount),
            0.52,
            getHalfZ(oppSide),
          ];
          setHeroStrikes((prev) => [
            ...prev,
            {
              id: sid,
              position: pos,
              hitIndex: ev.payload.hitIndex,
              totalHits: ev.payload.totalHits,
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setHeroStrikes((prev) => prev.filter((s) => s.id !== sid)), 560);
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text: `STRIKE ${ev.payload.hitIndex}/${ev.payload.totalHits} -${ev.payload.damage}`,
              kind: 'counter',
              laneIndex: 0,
              side: oppSide,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1200);
          break;
        }
        case 'KILL_MILESTONE_UNLOCKED': {
          playSfx('victory');
          setMilestoneToast({
            entityId: ev.payload.instanceId,
            borderTier: ev.payload.borderTier,
            totalKills: ev.payload.totalKills,
          });
          scheduleCleanup(() => setMilestoneToast(null), 4000);
          break;
        }
        case 'UNIT_DIED': {
          setActiveCombatLane(ev.payload.laneIndex);
          playSfx('death');
          const oid = uid('orb');
          setMauriOrbs((prev) => [
            ...prev,
            {
              id: oid,
              from: [getLaneX(ev.payload.laneIndex, visibleCount), 0.55, getHalfZ(ev.payload.side)],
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
              ? [getLaneX(ev.payload.laneIndex, visibleCount), 0.55, getHalfZ(ev.payload.side)]
              : [0, 0.85, 3.8];
          setResurrectionRises((prev) => [
            ...prev,
            {
              id: rid,
              from,
              to,
              color: ev.payload.side === 'PLAYER' ? '#5ef5a8' : '#c06bff',
              startedAt: now,
            },
          ]);
          scheduleCleanup(() => setResurrectionRises((prev) => prev.filter((r) => r.id !== rid)), 820);
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text: 'RESURRECTED!',
              kind: 'whakapapa',
              laneIndex: ev.payload.laneIndex ?? 2,
              side: ev.payload.side,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1250);
          break;
        }
        case 'UNIT_EXILED': {
          playSfx('exile');
          const eid = uid('ex');
          const pos = getGraveyardAnchor(ev.payload.side, visibleCount);
          setExileBursts((prev) => [
            ...prev,
            { id: eid, position: [pos[0], 0.55, pos[2]], startedAt: now },
          ]);
          scheduleCleanup(() => setExileBursts((prev) => prev.filter((b) => b.id !== eid)), 750);
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            { id: pid, text: 'EXILED!', kind: 'makutu', laneIndex: visibleCount - 1, side: ev.payload.side, createdAt: now },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1250);
          break;
        }
        case 'GRAVEYARD_SEALED': {
          playSfx('seal');
          setSealFlash({ side: ev.payload.targetSide, ts: now });
          const pid = uid('pop');
          setPopups((prev) => [
            ...prev.slice(-8),
            {
              id: pid,
              text: 'GRAVEYARD SEALED!',
              kind: 'makutu',
              laneIndex: visibleCount - 1,
              side: ev.payload.targetSide,
              createdAt: now,
            },
          ]);
          scheduleCleanup(() => setPopups((prev) => prev.filter((p) => p.id !== pid)), 1250);
          break;
        }
        case 'MATCH_ENDED': {
          playSfx('victory');
          break;
        }
      }
    },
    [scheduleCleanup]
  );

  /**
   * Plays back an EventPlaybackStep[] queue strictly ONE event at a time (~450ms at 1x, ~220ms at 2x).
   */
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
      const stepDelay = speed === 3 ? 120 : speed === 2 ? 220 : 450;

      steps.forEach((step, idx) => {
        const id = window.setTimeout(() => {
          setMatchState(step.stateAfter);
          if (step.event) {
            playSingleEvent(step.event, step.stateAfter);
          } else if (step.label === 'ENEMY_TURN_START') {
            setActiveCombatLane(null);
            setEventTicker('ENEMY TURN — DEFENDING');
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
          // Immediately play the first visual trigger for snappy drag-drop feedback
          for (const ev of result.newEvents) {
            playSingleEvent(ev, result.state);
          }
          scheduleCleanup(() => setActiveCombatLane(null), 500);
        } catch {
          // Silently ignore invalid drop (e.g., card Wait > 0 or board full)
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
    setMatchState((prev) => ({
      ...prev,
      terrainPersistence: mode,
    }));
  }, []);

  const restartMatch = useCallback(() => {
    clearTimers();
    setAutoPlay(false);
    setIsResolving(false);
    setEventTicker(null);
    setActiveCombatLane(null);
    setShockwaves([]);
    setMauriOrbs([]);
    setResurrectionRises([]);
    setExileBursts([]);
    setHookDrags([]);
    setHeroStrikes([]);
    setMilestoneToast(null);
    setSealFlash(null);
    setLunges([]);
    setPopups([]);
    committedMatchIdRef.current = null;
    setSeedCounter((prev) => {
      const next = prev + 1;
      setMatchState(makeInitialMatch(`matariki-stage1-${next}`, terrainPersistence, career));
      return next;
    });
  }, [clearTimers, terrainPersistence, career]);

  const onEquipKillBorder = useCallback(
    (entityType: 'CARD' | 'HERO', id: string, border: KillBorderTier) => {
      setCareer((prev) => persistEquippedKillBorder(prev, entityType, id, border));
    },
    []
  );

  // Persist completed match records to localStorage career ledger once per matchId
  useEffect(() => {
    if (matchState.winner && committedMatchIdRef.current !== matchState.matchId) {
      committedMatchIdRef.current = matchState.matchId;
      setCareer((prev) => commitMatchToCareer(prev, matchState));
    }
  }, [matchState]);

  // Automatically turn Auto-Play off when the match finishes
  useEffect(() => {
    if (matchState.winner && autoPlay) {
      setAutoPlay(false);
    }
  }, [matchState.winner, autoPlay]);

  // Hands-free Auto-Play loop: dispatches pure computeAutoPlayActions(state) one step at a time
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

  return {
    matchState,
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
    shockwaves,
    mauriOrbs,
    resurrectionRises,
    exileBursts,
    hookDrags,
    heroStrikes,
    milestoneToast,
    sealFlash,
    lunges,
    popups,
    dispatchAction,
    restartMatch,
    seedCounter,
  };
}
