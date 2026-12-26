import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CATALOG,
  KILL_BORDER_META,
  applyCampaignDefeat,
  applyCampaignVictoryRewards,
  applyQuickClear,
  canAddCardToCampaignDeck,
  canAddCardToDeckTab,
  claimStarMilestoneChest,
  createInitialCampaignProgressionDeck,
  deriveAccountLevelFromXp,
  evaluateTohuMastery,
  formatSkillDescription,
  getBoardFramingMetrics,
  getCampaignChapter,
  getCampaignNode,
  getCardDefinition,
  getHeroDefinition,
  isGraveyardSealed,
  purchaseStageSupportPack,
  resolveCampaignBattleLaunch,
  setLastPlayedCampaignLocation,
  type AtuaFaction,
  type CampaignNode,
  type CampaignProgressState,
  type CampaignProgressionDeck,
  type CampaignRewardSummary,
  type CustomDeckTab,
  type KillBorderTier,
  type Side,
  type StagePackPurchaseResult,
  type StarMilestoneClaimResult,
  type StarMilestoneThreshold,
  type TohuEvaluationResult,
} from '../engine';
import {
  BattlefieldCanvas,
  CAMERA_ZOOM_STEP,
  DEFAULT_CAMERA_ZOOM,
  FIXED_VISIBLE_WINDOW_LANES,
  MAX_CAMERA_ZOOM,
  MIN_CAMERA_ZOOM,
  clampCameraZoom,
  clampLaneWindowStart,
  computeCamLockWindowStart,
  computeDisplaySlotCount,
  getCardPortraitDataUrl,
  getHeroPortraitDataUrl,
  getMaxLaneWindowStart,
  getNextPlayerDeployLaneIndex,
  isAudioMuted,
  setAudioMuted,
  type StageVerticalInsets,
} from '../scene';
import { BattleTutorialOverlay } from './BattleTutorialOverlay';
import { CampaignMapScreen } from './CampaignMapScreen';
import {
  loadCampaignProgress,
  loadSandboxMode,
  loadStage1TutorialDone,
  resetCampaignProgressStorage,
  saveCampaignProgress,
  saveSandboxMode,
  saveStage1TutorialDone,
} from './campaignStore';
import { DeckBuilderScreen } from './DeckBuilderScreen';
import {
  loadActiveDeckTabIndex,
  loadDeckTabs,
  loadSandboxAccountLevel,
  saveActiveDeckTabIndex,
  saveDeckTabs,
  saveSandboxAccountLevel,
} from './deckStore';
import { EnemyHandRow } from './EnemyHandRow';
import { EntityInspectorModal, type InspectedEntity } from './EntityInspectorModal';
import { FloatingPopups } from './FloatingPopups';
import { GraveyardDrawer } from './GraveyardDrawer';
import { HandDock } from './HandDock';
import { HeroHud } from './HeroHud';
import { REO_GLOSSARY, UI_STRINGS, formatMatchEndReason, type LanguageMode } from './i18n';
import { LaneWindowControls } from './LaneWindowControls';
import { MaramatakaWheel } from './MaramatakaWheel';
import { useFullscreen } from './useFullscreen';
import { useMatchSession } from './useMatchSession';
import { WeroModal } from './WeroModal';

export function App() {
  const {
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
    activeSetup,
    initiativeBanner,
    dismissInitiativeBanner,
    maramatakaShiftTs,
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
  } = useMatchSession();

  const [lang, setLang] = useState<LanguageMode>('REO_RUA');
  const [mokoPreview, setMokoPreview] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deckBuilderOpen, setDeckBuilderOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [campaignProgress, setCampaignProgress] = useState<CampaignProgressState>(() =>
    loadCampaignProgress()
  );
  const [deckTabs, setDeckTabs] = useState<CustomDeckTab[]>(() => loadDeckTabs());
  const [activeDeckTabIndex, setActiveDeckTabIndex] = useState<number>(() =>
    loadActiveDeckTabIndex()
  );
  const [sandboxAccountLevel, setSandboxAccountLevel] = useState<number>(() =>
    loadSandboxAccountLevel()
  );
  const [sandboxMode, setSandboxMode] = useState<boolean>(() => loadSandboxMode());
  const [campaignDeckSource, setCampaignDeckSource] = useState<'PROGRESSION' | number>('PROGRESSION');
  const [deckBuilderMode, setDeckBuilderMode] = useState<'QUICK_BATTLE' | 'CAMPAIGN_PROGRESSION'>(
    'QUICK_BATTLE'
  );
  const [returnToCampaignAfterDeckBuilder, setReturnToCampaignAfterDeckBuilder] = useState(false);
  const [highlightCardId, setHighlightCardId] = useState<string | null>(null);
  const [addedUnlockMatchId, setAddedUnlockMatchId] = useState<string | null>(null);
  const [dismissedTutorialMatchId, setDismissedTutorialMatchId] = useState<string | null>(null);
  const [stage1TutorialDone, setStage1TutorialDone] = useState<boolean>(() =>
    loadStage1TutorialDone()
  );
  const [tutorialSessionActive, setTutorialSessionActive] = useState<boolean>(false);
  const [campaignOutcome, setCampaignOutcome] = useState<{
    matchId: string;
    node: CampaignNode;
    evalResult: TohuEvaluationResult;
    summary: CampaignRewardSummary;
  } | null>(null);
  const [campaignDefeatOutcome, setCampaignDefeatOutcome] = useState<{
    matchId: string;
    summary: CampaignRewardSummary;
  } | null>(null);
  const committedCampaignMatchIdRef = useRef<string | null>(null);
  const [camLockEnabled, setCamLockEnabled] = useState(true);
  const [laneWindowStart, setLaneWindowStart] = useState(0);

  const activeCampaignNode = useMemo(
    () => (activeSetup.campaignNodeId ? getCampaignNode(activeSetup.campaignNodeId) ?? null : null),
    [activeSetup.campaignNodeId]
  );

  // Idempotently evaluate Tohu mastery and persist Campaign Victory / Defeat Consolation rewards
  useEffect(() => {
    if (
      !matchState.winner ||
      !activeCampaignNode ||
      committedCampaignMatchIdRef.current === matchState.matchId
    ) {
      return;
    }
    if (matchState.winner === 'PLAYER') {
      committedCampaignMatchIdRef.current = matchState.matchId;
      const evalResult = evaluateTohuMastery(matchState, activeCampaignNode);
      setCampaignProgress((prev) => {
        const summary = applyCampaignVictoryRewards(prev, activeCampaignNode, evalResult);
        saveCampaignProgress(summary.nextProgress);
        setCampaignOutcome({
          matchId: matchState.matchId,
          node: activeCampaignNode,
          evalResult,
          summary,
        });
        return summary.nextProgress;
      });
    } else if (matchState.winner === 'ENEMY') {
      committedCampaignMatchIdRef.current = matchState.matchId;
      setCampaignProgress((prev) => {
        const summary = applyCampaignDefeat(prev, activeCampaignNode);
        saveCampaignProgress(summary.nextProgress);
        setCampaignDefeatOutcome({
          matchId: matchState.matchId,
          summary,
        });
        return summary.nextProgress;
      });
    }
  }, [matchState, activeCampaignNode]);

  const effectiveCampaignDeckSource: 'PROGRESSION' | number =
    campaignProgress.accountLevel < 10 ? 'PROGRESSION' : campaignDeckSource;
  const activeDeckTab = deckTabs[activeDeckTabIndex] ?? deckTabs[0];

  const handleToggleSandboxMode = (next: boolean) => {
    setSandboxMode(next);
    saveSandboxMode(next);
  };

  const handleChangeDeckTabs = (
    updater: CustomDeckTab[] | ((prev: CustomDeckTab[]) => CustomDeckTab[]),
    persist = true
  ) => {
    setDeckTabs((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (persist) saveDeckTabs(next);
      return next;
    });
  };

  const handleChangeActiveDeckTabIndex = (idx: number) => {
    setActiveDeckTabIndex(idx);
    saveActiveDeckTabIndex(idx);
  };

  const handleChangeSandboxAccountLevel = (nextLv: number) => {
    const clamped = Math.max(1, Math.min(100, Math.floor(nextLv)));
    setSandboxAccountLevel(clamped);
    saveSandboxAccountLevel(clamped);
  };

  const handleUpdateCampaignProgressionDeck = (nextDeck: CampaignProgressionDeck) => {
    setCampaignProgress((prev) => {
      const next = { ...prev, campaignProgressionDeck: nextDeck };
      saveCampaignProgress(next);
      return next;
    });
  };

  const handleResetCampaignDeckToStarter = () => {
    handleUpdateCampaignProgressionDeck(createInitialCampaignProgressionDeck());
  };

  const handleResetCampaignSave = () => {
    const fresh = resetCampaignProgressStorage();
    setCampaignProgress(fresh);
    setStage1TutorialDone(false);
    setTutorialSessionActive(false);
    setCampaignDeckSource('PROGRESSION');
    setCampaignOutcome(null);
    setCampaignDefeatOutcome(null);
    setAddedUnlockMatchId(null);
    committedCampaignMatchIdRef.current = null;
  };

  const handleOpenDeckBuilderFromCampaign = (cardIdToHighlight?: string) => {
    setReturnToCampaignAfterDeckBuilder(true);
    setDeckBuilderMode(
      effectiveCampaignDeckSource === 'PROGRESSION' ? 'CAMPAIGN_PROGRESSION' : 'QUICK_BATTLE'
    );
    if (typeof effectiveCampaignDeckSource === 'number') {
      handleChangeActiveDeckTabIndex(effectiveCampaignDeckSource);
    }
    setHighlightCardId(cardIdToHighlight ?? null);
    setCampaignOpen(false);
    setDeckBuilderOpen(true);
  };

  const handleCloseDeckBuilder = () => {
    setDeckBuilderOpen(false);
    setHighlightCardId(null);
    setDeckBuilderMode('QUICK_BATTLE');
    if (returnToCampaignAfterDeckBuilder) {
      setReturnToCampaignAfterDeckBuilder(false);
      setCampaignOpen(true);
    }
  };

  const handleSelectCampaignLocation = (chapterId: string, nodeId: string | null) => {
    setCampaignProgress((prev) => {
      const next = setLastPlayedCampaignLocation(prev, chapterId, nodeId);
      if (next !== prev) {
        saveCampaignProgress(next);
      }
      return next;
    });
  };

  const handleLaunchCampaignEncounter = (node: CampaignNode, forceTutorial = false) => {
    // Strictly isolated: Sandbox Mode & Quick Battle decks NEVER bypass Lv 1–9 gate!
    const customTab =
      campaignProgress.accountLevel >= 10 && typeof effectiveCampaignDeckSource === 'number'
        ? deckTabs[effectiveCampaignDeckSource] ?? null
        : null;
    const launch = resolveCampaignBattleLaunch(campaignProgress, node, {
      customTab,
      catalog: DEFAULT_CATALOG,
    });
    if (!launch.ok) {
      return;
    }

    setCampaignProgress((prev) => {
      const next = setLastPlayedCampaignLocation(prev, node.chapterId, node.id);
      if (next !== prev) {
        saveCampaignProgress(next);
      }
      return next;
    });

    const isTutNode = node.id === 'ch1_1' || Boolean(node.isTutorialStage);
    const shouldShowTutorial = isTutNode && (forceTutorial || !stage1TutorialDone);
    if (forceTutorial) {
      saveStage1TutorialDone(false);
      setStage1TutorialDone(false);
    }
    setTutorialSessionActive(shouldShowTutorial);

    committedCampaignMatchIdRef.current = null;
    setCampaignOutcome(null);
    setCampaignDefeatOutcome(null);
    setAddedUnlockMatchId(null);
    setDismissedTutorialMatchId(null);
    setCampaignOpen(false);
    setDeckBuilderOpen(false);
    setReturnToCampaignAfterDeckBuilder(false);
    startCustomMatch(launch.setup);
  };

  const handleFinishStage1Tutorial = () => {
    saveStage1TutorialDone(true);
    setStage1TutorialDone(true);
    setTutorialSessionActive(false);
  };

  const handleCampaignQuickClear = (node: CampaignNode) => {
    setCampaignProgress((prev) => {
      const res = applyQuickClear(prev, node);
      if (!res) return prev;
      saveCampaignProgress(res.nextProgress);
      return res.nextProgress;
    });
  };

  const handleCampaignClaimStarChest = (
    chapterId: string,
    threshold: StarMilestoneThreshold
  ): StarMilestoneClaimResult | null => {
    const ch = getCampaignChapter(chapterId);
    if (!ch) return null;
    const res = claimStarMilestoneChest(campaignProgress, ch, threshold);
    if (!res) return null;
    saveCampaignProgress(res.nextProgress);
    setCampaignProgress(res.nextProgress);
    return res;
  };

  const handlePurchaseSupportPack = (node: CampaignNode): StagePackPurchaseResult | null => {
    const res = purchaseStageSupportPack(campaignProgress, node);
    if (!res) return null;
    saveCampaignProgress(res.nextProgress);
    setCampaignProgress(res.nextProgress);
    return res;
  };

  const handleAddUnlockedCardToCampaignDeck = (
    cardId: string
  ): { ok: boolean; reason?: string } => {
    const check = canAddCardToCampaignDeck(campaignProgress, cardId, DEFAULT_CATALOG);
    if (!check.ok || !check.nextDeck) {
      return { ok: false, reason: check.reason };
    }
    handleUpdateCampaignProgressionDeck(check.nextDeck);
    return { ok: true };
  };

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);
  const [cameraZoom, setCameraZoom] = useState(DEFAULT_CAMERA_ZOOM);
  const [inspectedEntity, setInspectedEntity] = useState<InspectedEntity | null>(null);
  const [muted, setMuted] = useState(isAudioMuted());
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const [draggingReadyCard, setDraggingReadyCard] = useState(false);
  const [openGraveyardSide, setOpenGraveyardSide] = useState<Side | null>(null);

  const metrics = useMemo(() => getBoardFramingMetrics(matchState, DEFAULT_CATALOG), [matchState]);
  const showDeploySlot =
    !matchState.winner &&
    matchState.activeSide === 'PLAYER' &&
    matchState.activePhase === 'DEPLOY' &&
    (metrics.canDeployAnyCard || draggingReadyCard);
  const displaySlotCount = useMemo(
    () => computeDisplaySlotCount(matchState, showDeploySlot),
    [matchState, showDeploySlot]
  );
  const maxLaneWindowStart = getMaxLaneWindowStart(displaySlotCount);
  const effectiveLaneWindowStart = clampLaneWindowStart(laneWindowStart, displaySlotCount);
  const isCombatTracking =
    camLockEnabled &&
    maxLaneWindowStart > 0 &&
    (isResolving || matchState.activePhase === 'COMBAT');

  useEffect(() => {
    setActiveLaneWindowOffset(effectiveLaneWindowStart);
  }, [effectiveLaneWindowStart, setActiveLaneWindowOffset]);

  // Keep lane window strictly clamped when lanes collapse or match restarts
  useEffect(() => {
    setLaneWindowStart((prev) => clampLaneWindowStart(prev, displaySlotCount));
  }, [displaySlotCount]);

  // Automatic Combat Camera-Follow Lock tracking Lane 1 -> Lane 10 (and Hook-Drags)
  useEffect(() => {
    if (!isCombatTracking || activeCombatLane === null) return;
    setLaneWindowStart(computeCamLockWindowStart(activeCombatLane, displaySlotCount));
  }, [isCombatTracking, activeCombatLane, displaySlotCount]);

  const handleManualLaneWindow = (nextStart: number) => {
    if (isCombatTracking) {
      setCamLockEnabled(false);
    }
    setLaneWindowStart(clampLaneWindowStart(nextStart, displaySlotCount));
  };

  const handleStepLaneWindow = (delta: number) => {
    handleManualLaneWindow(effectiveLaneWindowStart + delta);
  };

  const handleDeployCardWithPan = (handIndex: number) => {
    const nextIdx = getNextPlayerDeployLaneIndex(matchState);
    dispatchAction({ type: 'DEPLOY_CARD', handIndex });
    if (nextIdx >= FIXED_VISIBLE_WINDOW_LANES) {
      const targetSlotCount = Math.min(10, Math.max(displaySlotCount, nextIdx + 2));
      setLaneWindowStart(clampLaneWindowStart(nextIdx - 3, targetSlotCount));
    }
  };

  const topBarRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const lastEnemyHandHRef = useRef<number>(0);
  const [stageLayout, setStageLayout] = useState<{
    topBarH: number;
    stageH: number;
    topInset: number;
    bottomInset: number;
    playableMidY: number;
    heroColTop: number;
    heroColHeight: number;
  }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    const isCompact = h <= 460 || w <= 920;
    const topBarH = isCompact ? 36 : 44;
    const stageH = Math.max(240, h - topBarH);
    const topInset = isCompact ? 70 : 148;
    const bottomInset = isCompact ? 70 : 148;
    const playableHeight = Math.max(160, stageH - topInset - bottomInset);
    const playableMidY = topInset + playableHeight / 2;
    const heroTopPad = isCompact ? 6 : 12;
    const glossaryReserve = isCompact ? 38 : 54;
    const heroHalfSpan = Math.max(
      96,
      Math.min(playableMidY - heroTopPad, stageH - glossaryReserve - playableMidY)
    );
    return {
      topBarH,
      stageH,
      topInset,
      bottomInset,
      playableMidY,
      heroColTop: Math.round(playableMidY - heroHalfSpan),
      heroColHeight: Math.round(heroHalfSpan * 2),
    };
  });

  useLayoutEffect(() => {
    const measure = () => {
      const topBarEl = topBarRef.current;
      const stageEl = stageRef.current;
      if (!stageEl) return;

      const stageRect = stageEl.getBoundingClientRect();
      const stageH = Math.max(240, stageRect.height);
      const winW = window.innerWidth;
      const isCompact = stageH <= 440 || winW <= 920;
      const topBarH = topBarEl ? Math.round(topBarEl.getBoundingClientRect().height) : isCompact ? 36 : 44;

      const enemyRowEl = stageEl.querySelector('.enemy-hand-row') as HTMLElement | null;
      if (enemyRowEl) {
        const er = enemyRowEl.getBoundingClientRect();
        if (er.height > 12) {
          lastEnemyHandHRef.current = Math.round(er.bottom - stageRect.top);
        }
      }
      const topInset =
        lastEnemyHandHRef.current > 0
          ? Math.min(stageH * 0.28, lastEnemyHandHRef.current)
          : isCompact
          ? 70
          : 148;

      const handDockEl = stageEl.querySelector('.hand-dock') as HTMLElement | null;
      const measuredBottom = handDockEl ? Math.round(handDockEl.getBoundingClientRect().height) : 0;
      const bottomInset = measuredBottom > 24 ? measuredBottom : isCompact ? 70 : 148;

      const playableHeight = Math.max(160, stageH - topInset - bottomInset);
      const playableMidY = topInset + playableHeight / 2;

      const heroTopPad = isCompact ? 6 : 12;
      const glossaryReserve = isCompact ? 38 : 54;
      const heroHalfSpan = Math.max(
        96,
        Math.min(playableMidY - heroTopPad, stageH - glossaryReserve - playableMidY)
      );
      const heroColTop = Math.round(playableMidY - heroHalfSpan);
      const heroColHeight = Math.round(heroHalfSpan * 2);

      setStageLayout((prev) => {
        if (
          Math.abs(prev.topBarH - topBarH) < 1 &&
          Math.abs(prev.stageH - stageH) < 1 &&
          Math.abs(prev.topInset - topInset) < 1 &&
          Math.abs(prev.bottomInset - bottomInset) < 1 &&
          Math.abs(prev.heroColTop - heroColTop) < 1 &&
          Math.abs(prev.heroColHeight - heroColHeight) < 1
        ) {
          return prev;
        }
        return { topBarH, stageH, topInset, bottomInset, playableMidY, heroColTop, heroColHeight };
      });
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro) {
      if (topBarRef.current) ro.observe(topBarRef.current);
      if (stageRef.current) {
        ro.observe(stageRef.current);
        const dock = stageRef.current.querySelector('.hand-dock');
        if (dock) ro.observe(dock);
        const enemyRow = stageRef.current.querySelector('.enemy-hand-row');
        if (enemyRow) ro.observe(enemyRow);
      }
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [matchState.enemyHand.length, matchState.playerHand.length]);

  const stageInsets = useMemo<StageVerticalInsets>(
    () => ({ topInset: stageLayout.topInset, bottomInset: stageLayout.bottomInset }),
    [stageLayout.topInset, stageLayout.bottomInset]
  );

  const cardKillBorders = useMemo(() => {
    const map: Record<string, KillBorderTier> = {};
    for (const [id, entry] of Object.entries(career.cards)) {
      map[id] = entry.equippedKillBorder;
    }
    return map;
  }, [career.cards]);

  const playerHeroDef = useMemo(
    () => getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG),
    [matchState.playerHero.definitionId]
  );
  const enemyHeroDef = useMemo(
    () => getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG),
    [matchState.enemyHero.definitionId]
  );

  const s = UI_STRINGS[lang];

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
  };

  const phaseText = matchState.winner
    ? s.phaseEnded
    : matchState.activePhase === 'WERO'
    ? s.phaseWero
    : isResolving
    ? s.phaseResolving
    : s.phaseDeploy;

  const endDeployEnabled =
    !isResolving &&
    !matchState.winner &&
    matchState.activeSide === 'PLAYER' &&
    matchState.activePhase === 'DEPLOY';

  const turnBannerText =
    matchState.activeSide === 'PLAYER' ? s.yourTurnBanner : s.enemyTurnBanner;

  return (
    <div className="game-shell">
      {/* Single Slim Top Control Bar with inline Turn Status */}
      <header ref={topBarRef} className="top-bar" data-tutorial-target="top-utility-bar">
        <div className="top-bar-left">
          <div className="round-pill" data-testid="round-badge">
            {s.round} {matchState.roundNumber} • {s.turn} {matchState.turnNumber}
          </div>
          <div className="phase-pill" data-testid="phase-badge">
            {phaseText}
          </div>
        </div>

        <div className="top-bar-center">
          {matchState.activePhase !== 'WERO' && !matchState.winner && (
            <div
              className={`turn-banner ${matchState.activeSide === 'PLAYER' ? 'banner-player' : 'banner-enemy'}`}
              data-testid="turn-banner"
              aria-live="polite"
            >
              <span className="turn-banner-title">{turnBannerText}</span>
              {eventTicker && (
                <span className="turn-banner-ticker" data-testid="event-ticker">
                  • {eventTicker}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="top-bar-controls">
          {/* 1x / 2x / 3x Speed Toggle */}
          <button
            type="button"
            className={`toggle-pill ${speed > 1 ? 'active' : ''}`}
            onClick={() => setSpeed((v) => (v === 1 ? 2 : v === 2 ? 3 : 1))}
            data-testid="speed-toggle"
          >
            {s.speed}: {speed}x
          </button>

          {/* Compact Camera Zoom Controls (- / Auto / +) */}
          <div className="zoom-group" role="group" aria-label="Camera zoom">
            <button
              type="button"
              className="zoom-btn"
              onClick={() => setCameraZoom((z) => clampCameraZoom(z - CAMERA_ZOOM_STEP))}
              disabled={cameraZoom <= MIN_CAMERA_ZOOM}
              data-testid="zoom-out-btn"
              title="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className={`zoom-btn zoom-auto ${Math.abs(cameraZoom - DEFAULT_CAMERA_ZOOM) < 0.01 ? 'active' : ''}`}
              onClick={() => setCameraZoom(DEFAULT_CAMERA_ZOOM)}
              data-testid="zoom-auto-btn"
              title="Reset zoom to Auto"
            >
              {Math.abs(cameraZoom - DEFAULT_CAMERA_ZOOM) < 0.01 ? 'Auto' : `${cameraZoom.toFixed(1)}x`}
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={() => setCameraZoom((z) => clampCameraZoom(z + CAMERA_ZOOM_STEP))}
              disabled={cameraZoom >= MAX_CAMERA_ZOOM}
              data-testid="zoom-in-btn"
              title="Zoom in"
            >
              +
            </button>
          </div>

          <button
            type="button"
            className={`toggle-pill cam-lock-pill ${camLockEnabled ? 'active' : ''} ${isCombatTracking ? 'is-cam-lock-tracking' : ''}`}
            onPointerUp={() => setCamLockEnabled((v) => !v)}
            data-testid="cam-lock-toggle"
            aria-pressed={camLockEnabled}
            title={
              camLockEnabled
                ? 'Combat Camera-Follow Lock ON (auto-tracks fighting lanes 1–10)'
                : 'Free Camera ON (manual sliding only)'
            }
          >
            {camLockEnabled ? '🔒 Cam Lock' : '🔓 Free Cam'}
          </button>

          {fullscreenSupported && (
            <button
              type="button"
              className={`toggle-pill ${isFullscreen ? 'active' : ''}`}
              onPointerUp={toggleFullscreen}
              data-testid="fullscreen-toggle-btn"
              title={isFullscreen ? s.exitFullscreen : s.fullscreen}
            >
              {isFullscreen ? '⤡' : '⛶'}
            </button>
          )}

          {/* Consolidated Secondary Controls inside dismissible ⚙ Settings Popover */}
          <div className="settings-wrap">
            <button
              type="button"
              className={`toggle-pill settings-btn ${settingsOpen ? 'active' : ''}`}
              onPointerUp={() => setSettingsOpen((v) => !v)}
              data-testid="settings-toggle-btn"
              aria-expanded={settingsOpen}
              aria-label={s.settings}
            >
              ⚙ {s.settings}
            </button>

            {settingsOpen && (
              <>
                <div
                  className="settings-backdrop"
                  onPointerUp={() => setSettingsOpen(false)}
                />
                <aside
                  className="settings-popover"
                  role="dialog"
                  aria-label={s.settings}
                  data-testid="settings-popover"
                >
                  <div className="settings-pop-head">
                    <strong>⚙ {s.settings}</strong>
                    <button
                      type="button"
                      className="preset-close"
                      aria-label={s.close}
                      onPointerUp={() => setSettingsOpen(false)}
                    >
                      ×
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">{s.terrainMode}</span>
                    <button
                      type="button"
                      className={`toggle-pill ${terrainPersistence === 'card-linked' ? 'active' : ''}`}
                      onPointerUp={() =>
                        setTerrainPersistence(terrainPersistence === 'persistent' ? 'card-linked' : 'persistent')
                      }
                      data-testid="terrain-persistence-toggle"
                    >
                      {terrainPersistence === 'persistent' ? s.persistent : s.cardLinked}
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">{s.mokoPreview}</span>
                    <button
                      type="button"
                      className={`toggle-pill ${mokoPreview ? 'active' : ''}`}
                      onPointerUp={() => setMokoPreview((v) => !v)}
                      data-testid="moko-preview-toggle"
                    >
                      {mokoPreview ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="settings-row">
                    <span className="settings-label">Audio</span>
                    <button
                      type="button"
                      className="toggle-pill"
                      onPointerUp={handleToggleMute}
                      data-testid="audio-mute-toggle"
                    >
                      {muted ? s.unmute : s.mute}
                    </button>
                  </div>

                  <div className="settings-row settings-row-col">
                    <span className="settings-label">Language / Reo</span>
                    <div className="lang-group" role="group" aria-label="Language mode">
                      {(['EN', 'REO_RUA', 'MI'] as const).map((code) => (
                        <button
                          key={code}
                          type="button"
                          className={`lang-btn ${lang === code ? 'active' : ''}`}
                          onPointerUp={() => setLang(code)}
                          data-testid={`lang-${code}`}
                        >
                          {code === 'EN' ? 'EN' : code === 'REO_RUA' ? 'Reo Rua' : 'Te Reo'}
                        </button>
                      ))}
                    </div>
                  </div>
                </aside>
              </>
            )}
          </div>

          <button
            type="button"
            className={`toggle-pill camp-open-btn ${campaignOpen ? 'active' : ''}`}
            onPointerUp={() => setCampaignOpen(true)}
            data-testid="open-campaign-btn"
          >
            🗺 {s.campaignBtn}
          </button>

          <button
            type="button"
            className={`toggle-pill db-open-btn ${deckBuilderOpen ? 'active' : ''}`}
            onPointerUp={() => setDeckBuilderOpen(true)}
            data-testid="open-deck-builder-btn"
          >
            {s.deckBuilderBtn}
          </button>
        </div>
      </header>

      {/* Main 2.5D Three.js Battlefield */}
      <main
        ref={stageRef}
        className="arena-stage"
        data-playable-mid-y={Math.round(stageLayout.playableMidY)}
        style={
          {
            '--top-bar-h': `${stageLayout.topBarH}px`,
            '--top-dock-h': `${stageLayout.topInset}px`,
            '--bottom-dock-h': `${stageLayout.bottomInset}px`,
            '--playable-mid-y': `${stageLayout.playableMidY}px`,
            '--hero-col-top': `${stageLayout.heroColTop}px`,
            '--hero-col-height': `${stageLayout.heroColHeight}px`,
          } as React.CSSProperties
        }
      >
        <BattlefieldCanvas
          matchState={matchState}
          mokoPreview={mokoPreview}
          draggingReadyCard={draggingReadyCard}
          cameraZoom={cameraZoom}
          stageInsets={stageInsets}
          laneWindowStart={effectiveLaneWindowStart}
          onStepLaneWindow={handleStepLaneWindow}
          onChangeCameraZoom={setCameraZoom}
          shockwaves={shockwaves}
          mauriOrbs={mauriOrbs}
          resurrectionRises={resurrectionRises}
          exileBursts={exileBursts}
          cardDraws={cardDraws}
          sentToDecks={sentToDecks}
          discardedCards={discardedCards}
          whakapapaPulses={whakapapaPulses}
          hookDrags={hookDrags}
          heroStrikes={heroStrikes}
          dodgeBlurs={dodgeBlurs}
          tideSlides={tideSlides}
          lightningArcs={lightningArcs}
          skyDives={skyDives}
          pierceSlashes={pierceSlashes}
          lunges={lunges}
          cardKillBorders={cardKillBorders}
          activeCombatLane={activeCombatLane}
          playerDeckLabel={s.playerDeckPedestal}
          enemyDeckLabel={s.enemyDeckPedestal}
          playerRealmSurge={playerRealmSurge}
          enemyRealmSurge={enemyRealmSurge}
          sealFlashSide={sealFlash?.side ?? null}
          sealFlashTimestamp={sealFlash?.ts}
          onSelectUnit={(unit, card) => setInspectedEntity({ kind: 'CARD', unit, card })}
          onOpenGraveyard={(side) => setOpenGraveyardSide(side)}
        />

        {/* Mirrored Top Enemy 5-Slot Hand Dock: [ PŪRANGA HOARIRI ] — [ 5 Slots ] — [ RAROHENGA ] */}
        <EnemyHandRow
          enemyHand={matchState.enemyHand}
          enemyFaction={enemyHeroDef.faction}
          enemyDeckCount={matchState.enemyDeck.length}
          enemyGraveyard={matchState.enemyGraveyard}
          enemyExiled={matchState.enemyExiled}
          enemyDeckLabel={s.enemyDeckPedestal}
          isGraveyardSealed={isGraveyardSealed(matchState, 'ENEMY', DEFAULT_CATALOG)}
          sealFlashTimestamp={sealFlash?.side === 'ENEMY' ? sealFlash.ts : undefined}
          deckPulse={enemyDeckPulse}
          cardKillBorders={cardKillBorders}
          lang={lang}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onOpenGraveyard={() => setOpenGraveyardSide('ENEMY')}
        />

        {/* Interactive Maramataka Lunar Wheel HUD (Top-Right Safe Zone) */}
        <MaramatakaWheel
          maramatakaState={matchState.maramatakaState}
          shiftTimestamp={maramatakaShiftTs}
          lang={lang}
        />

        {/* Non-blocking Contextual Far North Tutorial Callout Banner (hidden while Interactive Spotlight Coach runs) */}
        {activeCampaignNode?.tutorialTip &&
          !tutorialSessionActive &&
          !matchState.winner &&
          !campaignOpen &&
          !deckBuilderOpen &&
          dismissedTutorialMatchId !== matchState.matchId && (
            <div
              className="tutorial-callout-banner"
              role="status"
              data-testid="tutorial-callout-banner"
            >
              <span>
                {lang === 'MI'
                  ? activeCampaignNode.tutorialTip.mi
                  : lang === 'EN'
                  ? activeCampaignNode.tutorialTip.en
                  : activeCampaignNode.tutorialTip.reoRua}
              </span>
              <button
                type="button"
                className="preset-close"
                aria-label={s.close}
                onPointerUp={() => setDismissedTutorialMatchId(matchState.matchId)}
              >
                ×
              </button>
            </div>
          )}

        {/* Non-blocking Fair Initiative & Enemy Wero Announcement Banner */}
        {initiativeBanner && !matchState.winner && !activeCampaignNode?.tutorialTip && (
          <div
            className="initiative-banner"
            role="status"
            data-testid="initiative-banner"
            onPointerUp={dismissInitiativeBanner}
          >
            <strong>{s.youGoFirstTitle}</strong>
            <span>
              {initiativeBanner.choice === 'FIERCE_CHALLENGE'
                ? s.enemyChoseFierce
                : s.enemyChoseMeasured}
            </span>
          </div>
        )}

        {/* Kill Milestone Celebration Banner */}
        {milestoneToast && milestoneToast.borderTier !== 'NONE' && (
          <div className="milestone-toast" role="status" data-testid="milestone-toast">
            ★ {KILL_BORDER_META[milestoneToast.borderTier].name} Unlocked ({milestoneToast.totalKills.toLocaleString()} Kills)!
          </div>
        )}

        <FloatingPopups
          popups={popups}
          visibleLaneCount={displaySlotCount}
          laneWindowStart={effectiveLaneWindowStart}
          playableMidPct={(stageLayout.playableMidY / Math.max(1, stageLayout.stageH)) * 100}
        />

        {/* 5-Lane Horizontal Sliding Controls & Lane Window Indicator (shown only when > 5 lanes) */}
        <LaneWindowControls
          displaySlotCount={displaySlotCount}
          laneWindowStart={effectiveLaneWindowStart}
          camLockActive={isCombatTracking}
          onChangeWindowStart={handleManualLaneWindow}
        />

        {/* Left-Flank Stacked Heroes (Enemy upper-left, Player lower-left) */}
        <div className="left-hero-stack" data-testid="left-hero-stack">
          <HeroHud
            matchState={matchState}
            side="ENEMY"
            lang={lang}
            heroLevel={career.heroes[matchState.enemyHero.definitionId]?.level ?? 1}
            killBorder={career.heroes[matchState.enemyHero.definitionId]?.equippedKillBorder ?? 'NONE'}
            whakapapaFlashTs={enemyWhakapapaFlashTs}
            abilityAnim={enemyHeroAnim}
            onOpenGraveyard={setOpenGraveyardSide}
            onInspectHero={(side) => setInspectedEntity({ kind: 'HERO', side })}
          />
          <HeroHud
            matchState={matchState}
            side="PLAYER"
            lang={lang}
            heroLevel={career.heroes[matchState.playerHero.definitionId]?.level ?? 1}
            killBorder={career.heroes[matchState.playerHero.definitionId]?.equippedKillBorder ?? 'NONE'}
            whakapapaFlashTs={playerWhakapapaFlashTs}
            abilityAnim={playerHeroAnim}
            onOpenGraveyard={setOpenGraveyardSide}
            onInspectHero={(side) => setInspectedEntity({ kind: 'HERO', side })}
          />
        </div>

        {/* Compact Collapsed Bottom-Left Reo Glossary Toggle & Drawer */}
        <button
          type="button"
          className={`glossary-toggle-btn ${glossaryOpen ? 'active' : ''}`}
          onClick={() => setGlossaryOpen((v) => !v)}
          data-testid="glossary-toggle-btn"
          aria-expanded={glossaryOpen}
        >
          {lang === 'MI' ? 'Kupu Māori (?)' : 'Reo Glossary (?)'}
        </button>

        {glossaryOpen && (
          <aside className="glossary-drawer" role="dialog" aria-label="Reo Māori Glossary" data-testid="glossary-drawer">
            <div className="glossary-drawer-header">
              <strong>{lang === 'MI' ? 'Papakupu Māori' : 'Reo Rua Glossary'}</strong>
              <button
                type="button"
                className="glossary-drawer-close"
                onClick={() => setGlossaryOpen(false)}
                aria-label={s.close}
              >
                ×
              </button>
            </div>
            <div className="glossary-drawer-list">
              {Object.values(REO_GLOSSARY).map((entry) => (
                <div key={entry.term} className="glossary-entry">
                  <div className="glossary-entry-head">
                    <span className="glossary-entry-term">{entry.term}</span>
                    <span className="glossary-entry-pron">{entry.pronunciation}</span>
                  </div>
                  <div className="glossary-entry-meaning">{entry.meaning}</div>
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* Bottom-Right Auto-Play Toggle & End Deploy / Start Combat Controls */}
        <div className="bottom-right-actions">
          <button
            type="button"
            className={`btn-autoplay ${autoPlay ? 'is-on' : ''}`}
            onClick={() => setAutoPlay((v) => !v)}
            disabled={Boolean(matchState.winner)}
            aria-pressed={autoPlay}
            data-testid="autoplay-toggle-btn"
          >
            {autoPlay ? 'Auto: ON' : 'Auto: OFF'}
          </button>

          <button
            type="button"
            className="btn-end-turn"
            disabled={!endDeployEnabled}
            onClick={() => dispatchAction({ type: 'END_TURN' })}
            data-testid="end-turn-btn"
            data-tutorial-target="end-deploy-btn"
          >
            {s.endDeployBtn}
          </button>
        </div>

        {/* Mirrored Bottom Player 5-Slot Hand Dock: [ TE PŪRANGA ] — [ 5 Slots ] — [ TE PŌ • PILE ] */}
        <HandDock
          matchState={matchState}
          playerFaction={playerHeroDef.faction}
          deckLabel={s.playerDeckPedestal}
          isGraveyardSealed={isGraveyardSealed(matchState, 'PLAYER', DEFAULT_CATALOG)}
          sealFlashTimestamp={sealFlash?.side === 'PLAYER' ? sealFlash.ts : undefined}
          deckPulse={playerDeckPulse}
          lang={lang}
          disabled={isResolving || Boolean(matchState.winner)}
          cardKillBorders={cardKillBorders}
          onDeployCard={handleDeployCardWithPan}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onOpenGraveyard={() => setOpenGraveyardSide('PLAYER')}
          onDraggingChange={setDraggingReadyCard}
        />

        {/* Real In-Battle "Click Here!" Interactive Spotlight Tutorial Coach (Ch 1-1) */}
        {tutorialSessionActive &&
          (activeCampaignNode?.id === 'ch1_1' || activeCampaignNode?.isTutorialStage) &&
          !matchState.winner &&
          !campaignOpen &&
          !deckBuilderOpen &&
          !inspectedEntity && (
            <BattleTutorialOverlay
              matchState={matchState}
              isResolving={isResolving}
              lang={lang}
              onComplete={handleFinishStage1Tutorial}
              onSkip={handleFinishStage1Tutorial}
            />
          )}
      </main>

      {/* Wero Opening Phase Modal — ONLY shown when Enemy goes first (human is Player 2) */}
      {matchState.activePhase === 'WERO' &&
        matchState.firstPlayer === 'ENEMY' &&
        !matchState.winner &&
        !deckBuilderOpen &&
        !campaignOpen && (
          <WeroModal
          matchState={matchState}
          lang={lang}
          onChoose={(choice) => dispatchAction({ type: 'WERO_CHOICE', choice })}
        />
      )}

      {/* Aotearoa Story Campaign Map Screen (Ch 1–3 playable + Ch 4–9 preview) */}
      {campaignOpen && (
        <CampaignMapScreen
          progress={campaignProgress}
          deckTabs={deckTabs}
          deckSource={effectiveCampaignDeckSource}
          isInspectorOpen={Boolean(inspectedEntity)}
          lang={lang}
          onChangeLang={setLang}
          onSelectDeckSource={setCampaignDeckSource}
          onEditDeck={() => handleOpenDeckBuilderFromCampaign()}
          onResetStarterDeck={handleResetCampaignDeckToStarter}
          onResetCampaignSave={handleResetCampaignSave}
          onInspectCard={(card, level) => setInspectedEntity({ kind: 'CARD', card, level })}
          onInspectHero={(heroId, level, maxHpOverride) =>
            setInspectedEntity({ kind: 'HERO_DEF', heroId, level, maxHpOverride })
          }
          onSelectLocation={handleSelectCampaignLocation}
          onLaunchEncounter={(node) => handleLaunchCampaignEncounter(node, false)}
          onReplayTutorial={(node) => handleLaunchCampaignEncounter(node, true)}
          onQuickClear={handleCampaignQuickClear}
          onClaimStarChest={handleCampaignClaimStarChest}
          onPurchaseSupportPack={handlePurchaseSupportPack}
          onAddCardToCampaignDeck={handleAddUnlockedCardToCampaignDeck}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          onToggleFullscreen={toggleFullscreen}
          onOpenDeckBuilder={() => {
            setDeckBuilderMode('QUICK_BATTLE');
            setReturnToCampaignAfterDeckBuilder(true);
            setHighlightCardId(null);
            setCampaignOpen(false);
            setDeckBuilderOpen(true);
          }}
          onClose={() => setCampaignOpen(false)}
        />
      )}

      {/* Touch-First 10-Card Mixed-Faction Deck Builder & Match Setup Screen */}
      {deckBuilderOpen && (
        <DeckBuilderScreen
          mode={deckBuilderMode}
          campaignDeck={campaignProgress.campaignProgressionDeck}
          onChangeCampaignDeck={handleUpdateCampaignProgressionDeck}
          initialSetup={activeSetup}
          deckTabs={deckTabs}
          activeTabIndex={activeDeckTabIndex}
          onChangeDeckTabs={handleChangeDeckTabs}
          onChangeActiveTabIndex={handleChangeActiveDeckTabIndex}
          unlockedCardIds={campaignProgress.unlockedCardIds}
          unlockedHeroIds={campaignProgress.unlockedHeroIds}
          highlightCardId={highlightCardId}
          returnLabel={returnToCampaignAfterDeckBuilder ? s.returnToCampaignBtn : undefined}
          lang={lang}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          isInspectorOpen={Boolean(inspectedEntity)}
          sandboxMode={sandboxMode}
          sandboxAccountLevel={sandboxAccountLevel}
          onChangeSandboxAccountLevel={handleChangeSandboxAccountLevel}
          campaignAccountLevel={campaignProgress.accountLevel}
          onToggleSandboxMode={handleToggleSandboxMode}
          onToggleFullscreen={toggleFullscreen}
          onChangeLang={setLang}
          onInspectHero={(heroId, level) => setInspectedEntity({ kind: 'HERO_DEF', heroId, level })}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onLaunchBattle={(setup) => {
            setCampaignOutcome(null);
            setCampaignDefeatOutcome(null);
            setReturnToCampaignAfterDeckBuilder(false);
            setHighlightCardId(null);
            setDeckBuilderMode('QUICK_BATTLE');
            startCustomMatch({ ...setup, campaignNodeId: undefined });
            setDeckBuilderOpen(false);
          }}
          onClose={handleCloseDeckBuilder}
        />
      )}

      {/* Unified 4-Tab Card & Hero Inspector Modal */}
      {inspectedEntity && (
        <EntityInspectorModal
          entity={inspectedEntity}
          matchState={matchState}
          career={career}
          lang={lang}
          globalMokoPreview={mokoPreview}
          onEquipKillBorder={onEquipKillBorder}
          onClose={() => setInspectedEntity(null)}
        />
      )}

      {/* Interactive Graveyard Inspector Drawer (Te Pō / Rarohenga + Exiled tab) */}
      {openGraveyardSide && (
        <GraveyardDrawer
          side={openGraveyardSide}
          matchState={matchState}
          lang={lang}
          onInspectCard={(card) => setInspectedEntity({ kind: 'CARD', card })}
          onClose={() => setOpenGraveyardSide(null)}
        />
      )}

      {/* Campaign Victory Tohu Mastery & Rewards Summary Modal */}
      {matchState.winner === 'PLAYER' &&
        activeCampaignNode &&
        campaignOutcome &&
        campaignOutcome.matchId === matchState.matchId &&
        !deckBuilderOpen &&
        !campaignOpen && (() => {
          const unlockedCardId = campaignOutcome.summary.newlyUnlockedCardId;
          const unlockedHeroId =
            campaignOutcome.summary.newlyUnlockedHeroId ?? campaignOutcome.summary.unlockedHeroId;
          const unlockedCard = unlockedCardId
            ? getCardDefinition(unlockedCardId, DEFAULT_CATALOG)
            : null;
          const unlockedHero = unlockedHeroId
            ? getHeroDefinition(unlockedHeroId, DEFAULT_CATALOG)
            : null;
          const isUsingProgressionDeck = effectiveCampaignDeckSource === 'PROGRESSION';
          const targetCustomTab =
            !isUsingProgressionDeck && typeof effectiveCampaignDeckSource === 'number'
              ? deckTabs[effectiveCampaignDeckSource] ?? activeDeckTab
              : activeDeckTab;
          const addProgCheck =
            unlockedCardId && isUsingProgressionDeck
              ? canAddCardToCampaignDeck(campaignProgress, unlockedCardId, DEFAULT_CATALOG)
              : null;
          const addCustomCheck =
            unlockedCardId && !isUsingProgressionDeck
              ? canAddCardToDeckTab(
                  targetCustomTab,
                  unlockedCardId,
                  campaignProgress.accountLevel,
                  DEFAULT_CATALOG
                )
              : null;
          const canAddUnlockedCard = isUsingProgressionDeck
            ? Boolean(addProgCheck?.ok && addProgCheck.nextDeck)
            : Boolean(addCustomCheck?.ok && addCustomCheck.nextTab);
          const vicLvInfo = deriveAccountLevelFromXp(campaignProgress.accountXp);
          const alreadyAdded = addedUnlockMatchId === matchState.matchId;
          const factionGlyph: Record<AtuaFaction, string> = {
            TANE_MAHUTA: '🌿',
            TANGAROA: '🌊',
            TAWHIRIMATEA: '⚡',
            TUMATAUENGA: '⚔',
            WHIRO: '✦',
          };
          const skillLang = lang === 'MI' ? 'TE_REO' : lang;
          const primarySkillText =
            unlockedCard && unlockedCard.skills[0]
              ? formatSkillDescription(unlockedCard.skills[0], skillLang)
              : null;

          return (
            <div
              className="modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Campaign Victory"
              data-testid="campaign-victory-modal"
            >
              <div className="victory-modal camp-victory-modal">
                <div className="camp-vic-kicker">
                  {activeCampaignNode.isTutorial ? s.tutorialBadge : s.campaignBtn} •{' '}
                  {lang === 'MI' ? activeCampaignNode.reoName : activeCampaignNode.name}
                </div>
                <h2>{s.victoryTitle}</h2>
                <div className="camp-vic-stars" data-testid="campaign-victory-stars">
                  {[1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`camp-vic-star ${i <= campaignOutcome.evalResult.stars ? 'is-lit' : ''}`}
                    >
                      ★
                    </span>
                  ))}
                </div>

                {/* First-Clear Card & Hero Unlock Showcase */}
                {(unlockedCard || unlockedHero) && (
                  <div
                    className="vic-unlock-showcase"
                    data-testid="victory-card-unlock-showcase"
                  >
                    <div className="vic-unlock-head">
                      <span>✦ {s.newCardUnlockedTitle}</span>
                    </div>
                    {unlockedCard && (
                      <div className="vic-unlock-card-row">
                        <img
                          src={getCardPortraitDataUrl(unlockedCard)}
                          alt={unlockedCard.name}
                          className="vic-unlock-portrait"
                        />
                        <div className="vic-unlock-meta">
                          <div className="vic-unlock-title-row">
                            <strong>{lang === 'MI' ? unlockedCard.reoName : unlockedCard.name}</strong>
                            <span className="vic-unlock-stars">
                              {'★'.repeat(unlockedCard.rarity)}
                            </span>
                          </div>
                          <div className="vic-unlock-stats">
                            <span>{factionGlyph[unlockedCard.traits[0]]}</span>
                            <span>W{unlockedCard.waitTime}</span>
                            <span>Cost {unlockedCard.deckCost}</span>
                            <span>⚔{unlockedCard.baseAtk}</span>
                            <span>♥{unlockedCard.baseHp}</span>
                          </div>
                          {primarySkillText && (
                            <div className="vic-unlock-skill">{primarySkillText}</div>
                          )}
                          <div className="vic-unlock-actions">
                            <button
                              type="button"
                              className={`btn-primary vic-add-btn ${alreadyAdded ? 'is-added' : ''}`}
                              data-testid="victory-add-to-deck-btn"
                              disabled={alreadyAdded || !canAddUnlockedCard}
                              onPointerUp={() => {
                                if (alreadyAdded || !canAddUnlockedCard) return;
                                if (isUsingProgressionDeck && addProgCheck?.nextDeck) {
                                  handleUpdateCampaignProgressionDeck(addProgCheck.nextDeck);
                                  setAddedUnlockMatchId(matchState.matchId);
                                } else if (!isUsingProgressionDeck && addCustomCheck?.nextTab) {
                                  const targetIdx =
                                    typeof effectiveCampaignDeckSource === 'number'
                                      ? effectiveCampaignDeckSource
                                      : activeDeckTabIndex;
                                  setDeckTabs((prev) => {
                                    const next = prev.map((t, idx) =>
                                      idx === targetIdx
                                        ? {
                                            ...addCustomCheck.nextTab!,
                                            updatedAt: new Date().toISOString(),
                                          }
                                        : t
                                    );
                                    saveDeckTabs(next);
                                    return next;
                                  });
                                  setAddedUnlockMatchId(matchState.matchId);
                                }
                              }}
                            >
                              {alreadyAdded
                                ? s.addedToDeckBtn
                                : canAddUnlockedCard
                                ? isUsingProgressionDeck
                                  ? s.addToCampaignDeckBtn
                                  : s.addToActiveDeckBtn
                                : s.deckFullSwapLabel}
                            </button>
                            <button
                              type="button"
                              className="toggle-pill"
                              data-testid="victory-edit-deck-btn"
                              onPointerUp={() => {
                                setCampaignOutcome(null);
                                handleOpenDeckBuilderFromCampaign(unlockedCard.id);
                              }}
                            >
                              {s.editDeckBtn}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {unlockedHero && (
                      <div className="vic-unlock-hero-ribbon" data-testid="victory-hero-unlock">
                        <img
                          src={getHeroPortraitDataUrl(unlockedHero, { includeCaption: false })}
                          alt={unlockedHero.name}
                        />
                        <div>
                          <strong>
                            ★ {unlockedHero.name} ({unlockedHero.starLevel}★ Hero)
                          </strong>
                          <span>{unlockedHero.reoTitle}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="camp-vic-objectives">
                  {activeCampaignNode.tohuObjectives.map((obj) => {
                    const hit = campaignOutcome.evalResult[obj.id];
                    return (
                      <div key={obj.id} className={`camp-tohu-row ${hit ? 'is-done' : ''}`}>
                        <span className="camp-tohu-star">{hit ? '★' : '☆'}</span>
                        <span>{lang === 'MI' ? obj.reoLabel : obj.label}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="camp-rewards-row camp-vic-rewards">
                  <span className="camp-rew-pill">
                    +{campaignOutcome.summary.xpAwarded} XP
                    {campaignOutcome.summary.tohuBonusXp > 0
                      ? ` (incl. +${campaignOutcome.summary.tohuBonusXp} Tohu)`
                      : ''}
                  </span>
                  <span className="camp-rew-pill">+{campaignOutcome.summary.mauriAwarded} Mauri</span>
                  <span className="camp-rew-pill">+{campaignOutcome.summary.inkAwarded} Ink</span>
                  {campaignOutcome.summary.kohaAwarded > 0 && (
                    <span className="camp-rew-pill camp-rew-koha" data-testid="victory-koha-reward">
                      +{campaignOutcome.summary.kohaAwarded} Koha
                    </span>
                  )}
                </div>
                <div className="vic-xp-bar-wrap" data-testid="victory-xp-bar">
                  <div className="vic-xp-bar-head">
                    <strong>Account Lv {vicLvInfo.accountLevel}</strong>
                    <span>
                      {vicLvInfo.currentLevelXp.toLocaleString()} / {vicLvInfo.nextLevelXp.toLocaleString()} XP ({vicLvInfo.progressPct}%)
                    </span>
                  </div>
                  <div className="vic-xp-track">
                    <div
                      className="vic-xp-fill"
                      style={{ width: `${vicLvInfo.progressPct}%` }}
                    />
                  </div>
                </div>
                {campaignOutcome.summary.leveledUp && (
                  <div className="camp-levelup-banner" data-testid="campaign-levelup-banner">
                    ✦ {s.levelUpTitle} Lv {campaignOutcome.summary.previousLevel} → Lv{' '}
                    {campaignOutcome.summary.newLevel}
                  </div>
                )}
                {campaignOutcome.summary.unlockedCustomDecks && (
                  <div className="camp-lv10-unlock-banner" data-testid="campaign-lv10-unlock-banner">
                    ★ {s.lv10UnlockBanner}
                  </div>
                )}
                <div className="victory-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onPointerUp={() => {
                      setCampaignOutcome(null);
                      setCampaignOpen(true);
                    }}
                    data-testid="campaign-back-to-map-btn"
                  >
                    {s.backToMap}
                  </button>
                  <button
                    type="button"
                    className="toggle-pill"
                    onPointerUp={() => handleLaunchCampaignEncounter(activeCampaignNode)}
                  >
                    {s.playAgain}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Standard Victory / Defeat Modal (hidden while Deck Builder, Campaign Map, or Campaign Victory Modal is open) */}
      {matchState.winner &&
        !deckBuilderOpen &&
        !campaignOpen &&
        !(matchState.winner === 'PLAYER' && activeCampaignNode && campaignOutcome?.matchId === matchState.matchId) && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Match result">
          <div className="victory-modal">
            <h2>
              {matchState.winner === 'PLAYER'
                ? s.victoryTitle
                : matchState.winner === 'ENEMY'
                ? s.defeatTitle
                : s.drawTitle}
            </h2>
            <p data-testid="victory-reason-text">
              {s.round} {matchState.roundNumber} • {formatMatchEndReason(matchState.endReason, matchState.winner, lang)}
            </p>
            {activeCampaignNode &&
              matchState.winner === 'ENEMY' &&
              campaignDefeatOutcome?.matchId === matchState.matchId && (
                <div className="camp-rewards-row camp-vic-rewards">
                  <span className="camp-rew-pill">
                    +{campaignDefeatOutcome.summary.xpAwarded} {s.defeatConsolationXp}
                  </span>
                </div>
              )}
            <div className="victory-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  committedCampaignMatchIdRef.current = null;
                  setCampaignOutcome(null);
                  setCampaignDefeatOutcome(null);
                  restartMatch();
                }}
              >
                {s.playAgain}
              </button>
              {activeCampaignNode && (
                <button
                  type="button"
                  className="toggle-pill"
                  onPointerUp={() => setCampaignOpen(true)}
                >
                  {s.backToMap}
                </button>
              )}
              <button
                type="button"
                className="toggle-pill"
                onPointerUp={() => setDeckBuilderOpen(true)}
              >
                {s.deckBuilderBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
