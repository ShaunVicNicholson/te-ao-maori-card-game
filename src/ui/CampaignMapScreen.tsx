import { useEffect, useMemo, useState } from 'react';
import {
  CAMPAIGN_CHAPTERS,
  DEFAULT_CATALOG,
  FACTION_COUNTERS,
  canClaimStarMilestoneChest,
  canQuickClearNode,
  deriveAccountLevelFromXp,
  getAccountProgression,
  getCampaignChapter,
  getCampaignUnlockHints,
  getCardDefinition,
  getChapterStarCount,
  getHeroDefinition,
  getNextCampaignNode,
  getTotalCampaignStars,
  hasUnclaimedStarChest,
  isChapterUnlocked,
  isNodeUnlocked,
  resolveCampaignBattleLaunch,
  resolveInitialCampaignSelection,
  type AtuaFaction,
  type CampaignChapter,
  type CampaignNode,
  type CampaignProgressState,
  type CardDefinition,
  type CustomDeckTab,
  type StagePackPurchaseResult,
  type StarMilestoneClaimResult,
  type StarMilestoneThreshold,
} from '../engine';
import { getCardPortraitDataUrl, getHeroPortraitDataUrl } from '../scene';
import { ATUA_LABELS, UI_STRINGS, type LanguageMode } from './i18n';
import { OpponentDeckStudyModal } from './OpponentDeckStudyModal';

interface CampaignMapScreenProps {
  progress: CampaignProgressState;
  deckTabs: readonly CustomDeckTab[];
  deckSource: 'PROGRESSION' | number;
  isInspectorOpen?: boolean;
  lang: LanguageMode;
  onChangeLang: (lang: LanguageMode) => void;
  onSelectDeckSource: (source: 'PROGRESSION' | number) => void;
  onEditDeck: () => void;
  onResetStarterDeck: () => void;
  onResetCampaignSave: () => void;
  onInspectCard: (card: CardDefinition, level?: number) => void;
  onInspectHero: (heroId: string, level: number, maxHpOverride?: number) => void;
  onSelectLocation?: (chapterId: string, nodeId: string | null) => void;
  onLaunchEncounter: (node: CampaignNode) => void;
  onReplayTutorial?: (node: CampaignNode) => void;
  onQuickClear: (node: CampaignNode) => void;
  onClaimStarChest: (
    chapterId: string,
    threshold: StarMilestoneThreshold
  ) => StarMilestoneClaimResult | null;
  onPurchaseSupportPack: (node: CampaignNode) => StagePackPurchaseResult | null;
  onAddCardToCampaignDeck: (cardId: string) => { ok: boolean; reason?: string };
  isFullscreen?: boolean;
  fullscreenSupported?: boolean;
  onToggleFullscreen?: () => void;
  onOpenDeckBuilder: () => void;
  onClose: () => void;
}

type CampaignViewMode = 'OVERWORLD' | 'REGION';

const FACTION_COLORS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#38e896',
  TANGAROA: '#2ce0f5',
  TAWHIRIMATEA: '#58aeff',
  TUMATAUENGA: '#f0563c',
  WHIRO: '#c074ff',
};

const FACTION_ICONS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '🌿',
  TANGAROA: '🌊',
  TAWHIRIMATEA: '⚡',
  TUMATAUENGA: '⚔',
  WHIRO: '✦',
};

/**
 * Scenic 10-stage S-curve pathway coordinates inside SVG viewBox `0 0 960 620`,
 * filling ~85% of the regional canvas cleanly between `.region-top-hud` and the chunky bottom chest bar.
 */
const REGION_TRAIL_POINTS: Record<string, Array<{ x: number; y: number }>> = {
  ch1_far_north: [
    { x: 92, y: 188 },
    { x: 280, y: 146 },
    { x: 468, y: 192 },
    { x: 656, y: 146 },
    { x: 854, y: 192 },
    { x: 854, y: 368 },
    { x: 658, y: 412 },
    { x: 470, y: 362 },
    { x: 282, y: 412 },
    { x: 96, y: 368 },
  ],
  ch2_waipoua: [
    { x: 94, y: 376 },
    { x: 282, y: 412 },
    { x: 470, y: 362 },
    { x: 658, y: 410 },
    { x: 854, y: 364 },
    { x: 854, y: 190 },
    { x: 656, y: 148 },
    { x: 468, y: 194 },
    { x: 280, y: 148 },
    { x: 96, y: 192 },
  ],
  ch3_moana: [
    { x: 94, y: 196 },
    { x: 282, y: 150 },
    { x: 468, y: 194 },
    { x: 656, y: 148 },
    { x: 854, y: 198 },
    { x: 854, y: 372 },
    { x: 658, y: 412 },
    { x: 470, y: 364 },
    { x: 282, y: 408 },
    { x: 96, y: 364 },
  ],
};

function getChestIcon(threshold: StarMilestoneThreshold): string {
  if (threshold === 10) return '🧺';
  if (threshold === 20) return '🛶';
  return '👑';
}

function getFactionCounteredBy(target: AtuaFaction): AtuaFaction {
  const entry = (Object.entries(FACTION_COUNTERS) as Array<[AtuaFaction, AtuaFaction]>).find(
    ([, beaten]) => beaten === target
  );
  return entry ? entry[0] : 'TANE_MAHUTA';
}

function buildCurvedPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const midX = (a.x + b.x) / 2;
  const bend = a.y < b.y ? -28 : 28;
  return `M ${a.x} ${a.y} Q ${midX} ${(a.y + b.y) / 2 + bend} ${b.x} ${b.y}`;
}

function renderStars(earned: number, sizeClass = '') {
  return (
    <span className={`camp-stars ${sizeClass}`} aria-label={`${earned} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={`camp-star ${i <= earned ? 'is-lit' : ''}`}>
          {i <= earned ? '★' : '☆'}
        </span>
      ))}
    </span>
  );
}

/**
 * Chapter-themed close-up regional landscape SVG backdrop (960 × 620).
 */
function RegionBackdropArt({ chapterId }: { chapterId: string }) {
  if (chapterId === 'ch2_waipoua') {
    return (
      <>
        <defs>
          <radialGradient id="regBgWaipoua" cx="52%" cy="38%" r="72%">
            <stop offset="0%" stopColor="#164231" />
            <stop offset="56%" stopColor="#0d261e" />
            <stop offset="100%" stopColor="#06120f" />
          </radialGradient>
        </defs>
        <rect width="960" height="620" fill="url(#regBgWaipoua)" />
        {/* Canopy sunbeams */}
        <path d="M 180 0 L 310 0 L 470 620 L 290 620 Z" fill="rgba(118,242,175,0.045)" />
        <path d="M 520 0 L 660 0 L 820 620 L 640 620 Z" fill="rgba(241,201,107,0.04)" />
        {/* Distant ngahere ridge silhouettes */}
        <path d="M 0 360 Q 160 280 320 340 T 660 290 T 960 350 L 960 620 L 0 620 Z" fill="rgba(7,24,18,0.62)" />
        <path d="M 0 470 Q 220 400 440 460 T 960 430 L 960 620 L 0 620 Z" fill="rgba(5,16,13,0.75)" />
        {/* Towering kauri trunks */}
        <g fill="rgba(14,34,26,0.75)">
          <rect x="64" y="0" width="24" height="510" rx="6" />
          <rect x="348" y="0" width="18" height="390" rx="5" />
          <rect x="616" y="0" width="22" height="460" rx="6" />
          <rect x="878" y="0" width="28" height="540" rx="7" />
        </g>
        {/* Stylized koru / fern silhouettes */}
        <path d="M 38 560 Q 95 495 142 548" fill="none" stroke="rgba(56,232,150,0.22)" strokeWidth="4" />
        <path d="M 792 556 Q 842 486 912 542" fill="none" stroke="rgba(56,232,150,0.2)" strokeWidth="4" />
        {/* Carved pou markers */}
        <rect x="462" y="218" width="10" height="42" rx="2" fill="rgba(128,88,52,0.5)" stroke="rgba(241,201,107,0.35)" strokeWidth="1" />
        <rect x="740" y="346" width="10" height="38" rx="2" fill="rgba(128,88,52,0.5)" stroke="rgba(241,201,107,0.35)" strokeWidth="1" />
        {/* Glowing tītīwai motes */}
        {[
          [110, 170], [220, 120], [380, 160], [510, 130], [648, 118], [760, 290],
          [190, 480], [450, 508], [670, 492], [855, 420], [308, 250], [590, 326],
        ].map(([cx, cy], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={idx % 3 === 0 ? 3 : 2}
            fill={idx % 2 === 0 ? '#7ef7c2' : '#ffe082'}
            opacity="0.58"
            className="region-mote"
          />
        ))}
      </>
    );
  }

  if (chapterId === 'ch3_moana') {
    return (
      <>
        <defs>
          <radialGradient id="regBgMoana" cx="50%" cy="46%" r="74%">
            <stop offset="0%" stopColor="#0f4c5e" />
            <stop offset="56%" stopColor="#082a39" />
            <stop offset="100%" stopColor="#04131b" />
          </radialGradient>
        </defs>
        <rect width="960" height="620" fill="url(#regBgMoana)" />
        {/* Shimmering wave contours */}
        <g fill="none" stroke="rgba(44,224,245,0.12)" strokeWidth="2.5">
          <path d="M 0 140 Q 160 112 320 148 T 660 132 T 960 156" />
          <path d="M 0 280 Q 190 250 380 286 T 740 264 T 960 294" />
          <path d="M 0 426 Q 170 398 340 434 T 700 412 T 960 442" />
          <path d="M 0 546 Q 210 518 420 554 T 820 528 T 960 552" />
        </g>
        {/* Reef shoal & volcanic island silhouettes */}
        <ellipse cx="132" cy="404" rx="76" ry="38" fill="rgba(22,82,78,0.68)" stroke="rgba(44,224,245,0.34)" strokeWidth="2" />
        <ellipse cx="268" cy="256" rx="72" ry="36" fill="rgba(22,82,78,0.64)" stroke="rgba(44,224,245,0.32)" strokeWidth="2" />
        <ellipse cx="422" cy="392" rx="82" ry="42" fill="rgba(20,72,72,0.72)" stroke="rgba(44,224,245,0.36)" strokeWidth="2" />
        <ellipse cx="562" cy="248" rx="68" ry="35" fill="rgba(24,78,76,0.65)" stroke="rgba(44,224,245,0.3)" strokeWidth="2" />
        <ellipse cx="698" cy="366" rx="74" ry="38" fill="rgba(18,64,68,0.72)" stroke="rgba(44,224,245,0.34)" strokeWidth="2" />
        <ellipse cx="812" cy="192" rx="92" ry="48" fill="rgba(16,58,66,0.8)" stroke="rgba(241,201,107,0.35)" strokeWidth="2" />
        {/* Island peak accents */}
        <path d="M 756 190 L 794 142 L 832 190 Z" fill="rgba(14,40,48,0.85)" />
        <path d="M 384 388 L 418 352 L 456 388 Z" fill="rgba(14,48,46,0.68)" />
        {/* Sea mist sparkles */}
        {[
          [94, 210], [218, 492], [350, 170], [492, 512], [634, 152], [758, 494], [892, 340],
        ].map(([cx, cy], idx) => (
          <circle key={idx} cx={cx} cy={cy} r="2.5" fill="#7cf6ff" opacity="0.5" className="region-mote" />
        ))}
      </>
    );
  }

  // Chapter 1 — Te Hiku o te Ika coastal headland
  return (
    <>
      <defs>
        <linearGradient id="regBgFarNorth" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#122e3c" />
          <stop offset="38%" stopColor="#133d38" />
          <stop offset="100%" stopColor="#091a19" />
        </linearGradient>
        <radialGradient id="capeSun" cx="80%" cy="22%" r="36%">
          <stop offset="0%" stopColor="rgba(255,216,102,0.22)" />
          <stop offset="100%" stopColor="rgba(255,216,102,0)" />
        </radialGradient>
      </defs>
      <rect width="960" height="620" fill="url(#regBgFarNorth)" />
      <rect width="960" height="620" fill="url(#capeSun)" />
      {/* Meeting Tasman & Pacific waves */}
      <g fill="none" stroke="rgba(44,224,245,0.14)" strokeWidth="2">
        <path d="M 0 180 Q 140 160 280 185 T 560 170" />
        <path d="M 590 120 Q 740 96 960 132" />
        <path d="M 0 532 Q 190 500 380 540 T 960 518" />
      </g>
      {/* Coastal headland landmass */}
      <path
        d="M 0 420 Q 140 368 296 320 T 592 224 T 802 126 Q 900 100 960 148 L 960 520 Q 760 540 520 510 T 0 558 Z"
        fill="rgba(22,62,48,0.72)"
        stroke="rgba(118,224,174,0.34)"
        strokeWidth="2.5"
      />
      {/* Cape Reinga ridge accent */}
      <path
        d="M 650 240 L 792 124 L 912 186 L 838 258 Z"
        fill="rgba(30,78,56,0.58)"
      />
      {/* Pōhutukawa coastal silhouettes */}
      <g fill="rgba(10,32,24,0.75)">
        <ellipse cx="118" cy="494" rx="44" ry="18" />
        <ellipse cx="642" cy="396" rx="38" ry="15" />
        <circle cx="826" cy="142" r="7" fill="rgba(241,201,107,0.68)" />
      </g>
      {/* Golden-emerald wind streaks */}
      <g fill="none" stroke="rgba(241,201,107,0.16)" strokeWidth="2" strokeLinecap="round">
        <path d="M 96 292 Q 210 264 318 282" />
        <path d="M 426 168 Q 536 146 648 164" />
        <path d="M 678 432 Q 778 408 886 426" />
      </g>
    </>
  );
}

/**
 * Two-Tier Interactive Aotearoa Story Campaign Map (Te Ara o Aotearoa):
 * - Tier 1: Full-height North-to-South Aotearoa Overworld Map (9 Chapters + regional star tallies)
 * - Tier 2: Chapter-themed Close-Up Regional Stage Map (carved trail, gliding Hero marker, bold per-stage Tohu stars)
 * Strictly fits inside `height: 100dvh; overflow: hidden;` with zero page scrollbars.
 */
export function CampaignMapScreen({
  progress,
  deckTabs,
  deckSource,
  isInspectorOpen = false,
  lang,
  onChangeLang,
  onSelectDeckSource,
  onEditDeck,
  onResetStarterDeck,
  onResetCampaignSave,
  onInspectCard,
  onInspectHero,
  onSelectLocation,
  onLaunchEncounter,
  onReplayTutorial,
  onQuickClear,
  onClaimStarChest,
  onPurchaseSupportPack,
  onAddCardToCampaignDeck,
  isFullscreen = false,
  fullscreenSupported = true,
  onToggleFullscreen,
  onOpenDeckBuilder,
  onClose,
}: CampaignMapScreenProps) {
  const s = UI_STRINGS[lang];
  const initialSelection = useMemo(
    () => resolveInitialCampaignSelection(progress, false),
    // Resolve once on mount so the map always reopens where the player last battled
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialViewMode: CampaignViewMode = useMemo(() => {
    const savedChId = progress.lastPlayedChapterId;
    if (savedChId && isChapterUnlocked(savedChId, progress, false)) {
      return 'REGION';
    }
    if (progress.lastPlayedNodeId) {
      return 'REGION';
    }
    return 'OVERWORLD';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [viewMode, setViewMode] = useState<CampaignViewMode>(initialViewMode);
  const [selectedChapterId, setSelectedChapterId] = useState<string>(initialSelection.chapterId);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(initialSelection.nodeId);
  const [clueOpen, setClueOpen] = useState(false);
  const [keteKohaOpen, setKeteKohaOpen] = useState(false);
  const [packReveal, setPackReveal] = useState<StagePackPurchaseResult | null>(null);
  const [packAddedCardId, setPackAddedCardId] = useState<string | null>(null);
  const [chestReveal, setChestReveal] = useState<StarMilestoneClaimResult | null>(null);
  const [chestAddedCardId, setChestAddedCardId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [studyModalOpen, setStudyModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const lvInfo = useMemo(() => deriveAccountLevelFromXp(progress.accountXp), [progress.accountXp]);
  const totalStars = useMemo(() => getTotalCampaignStars(progress), [progress]);
  const chapter = useMemo(
    () => getCampaignChapter(selectedChapterId) ?? CAMPAIGN_CHAPTERS[0],
    [selectedChapterId]
  );
  const selectedNode = useMemo(
    () => chapter.nodes.find((n) => n.id === selectedNodeId) ?? chapter.nodes[0] ?? null,
    [chapter, selectedNodeId]
  );

  const playableUnlockedChapters = useMemo(
    () => CAMPAIGN_CHAPTERS.filter((c) => c.playable && isChapterUnlocked(c.id, progress, false)),
    [progress]
  );

  const activeFrontierChapterId = useMemo(() => {
    for (const ch of playableUnlockedChapters) {
      const lastNode = ch.nodes[ch.nodes.length - 1];
      if (!lastNode || (progress.nodeRecords[lastNode.id]?.clears ?? 0) === 0) {
        return ch.id;
      }
    }
    return playableUnlockedChapters[playableUnlockedChapters.length - 1]?.id ?? 'ch1_far_north';
  }, [playableUnlockedChapters, progress.nodeRecords]);

  const chapterStars = useMemo(() => {
    const st = getChapterStarCount(progress, chapter.id);
    return { earned: st.earnedStars, max: st.maxStars };
  }, [chapter.id, progress]);
  const chapterClaimedThresholds = useMemo(
    () => progress.claimedStarChests[chapter.id] ?? [],
    [progress.claimedStarChests, chapter.id]
  );

  const enemyHero = useMemo(
    () => (selectedNode ? getHeroDefinition(selectedNode.enemyHeroId, DEFAULT_CATALOG) : null),
    [selectedNode]
  );
  const enemyHeroPortrait = useMemo(
    () => (enemyHero ? getHeroPortraitDataUrl(enemyHero) : ''),
    [enemyHero]
  );
  const enemyDeckPreview = useMemo(() => {
    if (!selectedNode) return [];
    const seen = new Map<string, { card: CardDefinition; count: number }>();
    for (const cid of selectedNode.enemyDeck) {
      const existing = seen.get(cid);
      if (existing) {
        existing.count += 1;
      } else {
        seen.set(cid, { card: getCardDefinition(cid, DEFAULT_CATALOG), count: 1 });
      }
    }
    return Array.from(seen.values());
  }, [selectedNode]);

  const enemyMaxHp =
    selectedNode && enemyHero ? selectedNode.enemyHeroHpOverride ?? enemyHero.baseHp : 0;

  useEffect(() => {
    if (!selectedNode && studyModalOpen) setStudyModalOpen(false);
    setClueOpen(false);
  }, [selectedNode?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleEnterChapter = (ch: CampaignChapter) => {
    setSelectedChapterId(ch.id);
    if (!ch.playable || !isChapterUnlocked(ch.id, progress, false)) {
      return;
    }
    // Prefer lastPlayedNodeId if inside this chapter, else first uncleared unlocked node, else node 1
    let targetNodeId = ch.nodes[0]?.id ?? '';
    if (progress.lastPlayedNodeId && ch.nodes.some((n) => n.id === progress.lastPlayedNodeId)) {
      targetNodeId = progress.lastPlayedNodeId;
    } else {
      const frontier = ch.nodes.find(
        (n) => isNodeUnlocked(n.id, progress, false) && (progress.nodeRecords[n.id]?.clears ?? 0) === 0
      );
      if (frontier) targetNodeId = frontier.id;
    }
    setSelectedNodeId(targetNodeId);
    onSelectLocation?.(ch.id, targetNodeId || null);
    setViewMode('REGION');
  };

  const handleSelectNode = (node: CampaignNode) => {
    setSelectedChapterId(node.chapterId);
    setSelectedNodeId(node.id);
    onSelectLocation?.(node.chapterId, node.id);
  };

  const unlockedNodesInChapter = useMemo(
    () => chapter.nodes.filter((n) => isNodeUnlocked(n.id, progress, false)),
    [chapter, progress]
  );
  const currentUnlockedNodePos = unlockedNodesInChapter.findIndex((n) => n.id === selectedNode?.id);

  const handleStepStage = (dir: -1 | 1) => {
    if (unlockedNodesInChapter.length === 0) return;
    const base = currentUnlockedNodePos >= 0 ? currentUnlockedNodePos : 0;
    const nextIdx = base + dir;
    if (nextIdx < 0 || nextIdx >= unlockedNodesInChapter.length) return;
    handleSelectNode(unlockedNodesInChapter[nextIdx]);
  };

  const handleHopChapter = (dir: -1 | 1) => {
    const idx = playableUnlockedChapters.findIndex((c) => c.id === chapter.id);
    const next = playableUnlockedChapters[idx + dir];
    if (!next) return;
    handleEnterChapter(next);
  };

  // Desktop ArrowLeft / ArrowRight navigation along unlocked trail nodes in Tier 2
  useEffect(() => {
    if (
      viewMode !== 'REGION' ||
      studyModalOpen ||
      isInspectorOpen ||
      resetConfirmOpen ||
      keteKohaOpen ||
      Boolean(chestReveal)
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepStage(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepStage(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleQuickClear = (node: CampaignNode) => {
    onQuickClear(node);
    setToast(
      `⚡ Quick Clear! +${node.repeatReward.xp} XP • +${node.repeatReward.mauriPoints} Mauri • +${node.repeatReward.taMokoInk} Ink`
    );
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleClaimStarChest = (chId: string, threshold: StarMilestoneThreshold) => {
    const res = onClaimStarChest(chId, threshold);
    if (!res) return;
    setChestAddedCardId(null);
    setChestReveal(res);
  };

  const handleBuySupportPack = () => {
    if (!selectedNode?.supportPack) return;
    const res = onPurchaseSupportPack(selectedNode);
    if (!res) {
      setToast(s.insufficientKoha);
      window.setTimeout(() => setToast(null), 2200);
      return;
    }
    setPackAddedCardId(null);
    setPackReveal(res);
  };

  const handleAddCardFromModal = (cardId: string, source: 'chest' | 'pack') => {
    const res = onAddCardToCampaignDeck(cardId);
    if (res.ok) {
      if (source === 'chest') setChestAddedCardId(cardId);
      if (source === 'pack') setPackAddedCardId(cardId);
      setToast(s.addedToDeckBtn);
      window.setTimeout(() => setToast(null), 2200);
    } else {
      setToast(s.deckFullSwapLabel);
      window.setTimeout(() => setToast(null), 2400);
    }
  };

  const xpPct = lvInfo.progressPct;
  const nodeRec = selectedNode ? progress.nodeRecords[selectedNode.id] : undefined;
  const nodeUnlocked = selectedNode ? isNodeUnlocked(selectedNode.id, progress, false) : false;
  const quickClearReady = selectedNode ? canQuickClearNode(selectedNode.id, progress) : false;
  const nextJumpNode = useMemo(() => {
    if (!selectedNode || (nodeRec?.clears ?? 0) < 1) return null;
    const candidate = getNextCampaignNode(selectedNode.id);
    if (!candidate || !isNodeUnlocked(candidate.id, progress, false)) return null;
    return candidate;
  }, [selectedNode, nodeRec?.clears, progress]);

  const customDecksUnlocked = progress.accountLevel >= 10;
  const effectiveDeckSource: 'PROGRESSION' | number = customDecksUnlocked
    ? deckSource
    : 'PROGRESSION';
  const accountProg = useMemo(
    () => getAccountProgression(progress.accountLevel, progress.accountXp),
    [progress.accountLevel, progress.accountXp]
  );
  const selectedCustomTab =
    customDecksUnlocked && typeof effectiveDeckSource === 'number'
      ? deckTabs[effectiveDeckSource] ?? null
      : null;
  const activeCampaignDeck = selectedCustomTab ?? progress.campaignProgressionDeck;
  const activeHeroDef = useMemo(
    () =>
      activeCampaignDeck.heroId
        ? getHeroDefinition(activeCampaignDeck.heroId, DEFAULT_CATALOG)
        : null,
    [activeCampaignDeck.heroId]
  );
  const activeHeroPortrait = useMemo(
    () => (activeHeroDef ? getHeroPortraitDataUrl(activeHeroDef, { includeCaption: false }) : ''),
    [activeHeroDef]
  );
  const playerDeckPreview = useMemo(() => {
    const seen = new Map<string, { card: CardDefinition; count: number }>();
    for (const entry of activeCampaignDeck.cards) {
      const existing = seen.get(entry.cardId);
      if (existing) {
        existing.count += 1;
      } else {
        seen.set(entry.cardId, { card: getCardDefinition(entry.cardId, DEFAULT_CATALOG), count: 1 });
      }
    }
    return Array.from(seen.values());
  }, [activeCampaignDeck.cards]);
  const emptyUnlockedSlots = Math.max(
    0,
    accountProg.unlockedCardSlots - activeCampaignDeck.cards.length
  );
  const deckLaunchCheck = useMemo(() => {
    if (!selectedNode) return { ok: false as const, error: '' };
    return resolveCampaignBattleLaunch(progress, selectedNode, {
      customTab: selectedCustomTab,
      catalog: DEFAULT_CATALOG,
    });
  }, [progress, selectedNode, selectedCustomTab]);
  const activeDeckCost = useMemo(() => {
    let total = 0;
    for (const c of activeCampaignDeck.cards) {
      const def = getCardDefinition(c.cardId, DEFAULT_CATALOG);
      total +=
        def.deckCost +
        Math.floor((Math.max(1, c.level) - 1) / 3) +
        (c.hasLv10Breakthrough ? 2 : 0) +
        (c.hasActive4thSkill ? 2 : 0);
    }
    return total;
  }, [activeCampaignDeck.cards]);

  const unlockCardDef = useMemo(
    () =>
      selectedNode?.firstClearCardRewardId
        ? getCardDefinition(selectedNode.firstClearCardRewardId, DEFAULT_CATALOG)
        : null,
    [selectedNode]
  );
  const unlockCardOwned = unlockCardDef ? progress.unlockedCardIds.includes(unlockCardDef.id) : false;
  const unlockHeroId =
    selectedNode?.firstClearHeroRewardId ?? selectedNode?.firstClearReward.unlockHeroId;
  const unlockHeroDef = useMemo(
    () => (unlockHeroId ? getHeroDefinition(unlockHeroId, DEFAULT_CATALOG) : null),
    [unlockHeroId]
  );
  const unlockHeroOwned = unlockHeroDef ? progress.unlockedHeroIds.includes(unlockHeroDef.id) : false;

  const canLaunch = nodeUnlocked && deckLaunchCheck.ok;
  const chAccent = FACTION_COLORS[chapter.regionFaction];

  // Stage 2+ Tactical Clue (authored bilingual clue from campaign.json, disabled on Stage 1 tutorial)
  const showTacticalClue = Boolean(
    selectedNode && !selectedNode.isTutorialStage && !(chapter.number === 1 && selectedNode.nodeIndex === 1) && enemyHero
  );
  const tacticalClueText = useMemo(() => {
    if (!selectedNode || !enemyHero) return '';
    if (selectedNode.tacticalClues) {
      return lang === 'MI'
        ? selectedNode.tacticalClues.mi
        : lang === 'EN'
        ? selectedNode.tacticalClues.en
        : selectedNode.tacticalClues.reoRua;
    }
    const counterFaction = getFactionCounteredBy(enemyHero.faction);
    const counterLabel = ATUA_LABELS[counterFaction][lang];
    const enemyLabel = ATUA_LABELS[enemyHero.faction][lang];
    return `${counterLabel} counters ${enemyLabel} (+20% dealt / -15% taken).`;
  }, [selectedNode, enemyHero, lang]);

  // Te Kete Koha Stage Support pool (authored per-stage supportPack pool with transparent equal-weight odds)
  const supportPackCards = useMemo(() => {
    if (!enemyHero || !selectedNode) return [];
    const hints = getCampaignUnlockHints();
    const poolIds = selectedNode.supportPack?.cardPool;
    const poolDefs = poolIds && poolIds.length > 0
      ? poolIds.map((id) => getCardDefinition(id, DEFAULT_CATALOG))
      : Object.values(DEFAULT_CATALOG.cards)
          .filter((c) => c.traits.includes(getFactionCounteredBy(enemyHero.faction)) && c.rarity <= 4)
          .sort((a, b) => a.rarity - b.rarity || a.waitTime - b.waitTime)
          .slice(0, 4);
    return poolDefs.map((card) => ({
      card,
      owned: progress.unlockedCardIds.includes(card.id),
      hint: hints.cards[card.id] ?? s.lockedStoryHint,
    }));
  }, [enemyHero, selectedNode, progress.unlockedCardIds, s.lockedStoryHint]);

  const activeChapterIdx = playableUnlockedChapters.findIndex((c) => c.id === chapter.id);
  const regionPoints = REGION_TRAIL_POINTS[chapter.id] ?? REGION_TRAIL_POINTS.ch1_far_north;
  const selectedNodeIdx = Math.max(
    0,
    chapter.nodes.findIndex((n) => n.id === selectedNode?.id)
  );
  const heroMarkerPoint = regionPoints[selectedNodeIdx] ?? regionPoints[0];

  const getChapterStatus = (ch: CampaignChapter): 'mastered' | 'completed' | 'frontier' | 'locked' => {
    if (!ch.playable || !isChapterUnlocked(ch.id, progress, false)) return 'locked';
    const st = getChapterStarCount(progress, ch.id);
    if (st.maxStars > 0 && st.earnedStars >= st.maxStars) return 'mastered';
    const last = ch.nodes[ch.nodes.length - 1];
    if (last && (progress.nodeRecords[last.id]?.clears ?? 0) >= 1) return 'completed';
    if (ch.id === activeFrontierChapterId) return 'frontier';
    return 'completed';
  };

  const chapterUnlockHint = (ch: CampaignChapter): string => {
    if (!ch.playable) return ch.description;
    if (ch.number > 1) return `Clear Chapter ${ch.number - 1} Guardian Boss to unlock this region.`;
    return ch.description;
  };

  return (
    <div
      className="camp-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={s.campaignTitle}
      data-testid="campaign-map-screen"
    >
      {/* Slim Top Header Bar */}
      <header className="camp-header">
        <div className="camp-header-left">
          <h1 className="camp-title">
            <span className="btn-label-full">{s.campaignTitle}</span>
            <span className="btn-label-compact">Te Ara</span>
          </h1>
          <div className="camp-currencies">
            <span className="camp-cur-pill camp-lv-pill" data-testid="campaign-account-level">
              Lv <strong>{progress.accountLevel}</strong>
              <span className="camp-xp-track" data-testid="campaign-xp-bar" aria-hidden="true">
                <span className="camp-xp-fill" style={{ width: `${xpPct}%` }} />
              </span>
              <span className="camp-xp-txt">
                {lvInfo.currentLevelXp.toLocaleString()}/{lvInfo.nextLevelXp.toLocaleString()}
              </span>
            </span>
            <span
              className={`camp-cur-pill ${customDecksUnlocked ? 'camp-custom-unlocked' : 'camp-custom-locked'}`}
              data-testid="campaign-custom-decks-lock-pill"
            >
              {customDecksUnlocked ? `✓ ${s.customDecksUnlocked}` : `🔒 ${s.customDecksLockShort}`}
            </span>
            <span className="camp-cur-pill" data-testid="campaign-total-stars">
              ★ {totalStars.earned}/{totalStars.max}
            </span>
            <span className="camp-cur-pill camp-koha-pill" data-testid="campaign-koha">
              ❖ {progress.koha.toLocaleString()} <span className="btn-label-full">{s.kohaLabel}</span>
            </span>
            <span className="camp-cur-pill" data-testid="campaign-mauri">
              ✦ {progress.mauriPoints.toLocaleString()}
            </span>
            <span className="camp-cur-pill" data-testid="campaign-ink">
              ◈ {progress.taMokoInk}
            </span>
          </div>
        </div>

        <div className="camp-header-right">
          <button
            type="button"
            className="toggle-pill camp-reset-btn"
            onPointerUp={() => setResetConfirmOpen(true)}
            data-testid="campaign-reset-save-btn"
            aria-label={s.resetCampaignSaveBtn}
          >
            <span className="btn-label-full">↺ {s.resetCampaignSaveBtn}</span>
            <span className="btn-label-compact">↺ Reset</span>
          </button>
          <div className="lang-group" role="group" aria-label="Language mode">
            {(['EN', 'REO_RUA', 'MI'] as const).map((code) => (
              <button
                key={code}
                type="button"
                className={`lang-btn ${lang === code ? 'active' : ''}`}
                onPointerUp={() => onChangeLang(code)}
                data-testid={`camp-lang-${code}`}
              >
                <span className="btn-label-full">
                  {code === 'EN' ? 'EN' : code === 'REO_RUA' ? 'Reo Rua' : 'Te Reo'}
                </span>
                <span className="btn-label-compact">
                  {code === 'EN' ? 'EN' : code === 'REO_RUA' ? 'RR' : 'MI'}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="toggle-pill"
            onPointerUp={onOpenDeckBuilder}
            data-testid="campaign-deck-builder-btn"
          >
            <span className="btn-label-full">{lang === 'MI' ? 'Waihanga Pūranga' : 'Deck Builder'}</span>
            <span className="btn-label-compact">{lang === 'MI' ? 'Pūranga' : 'Deck'}</span>
          </button>
          {fullscreenSupported && onToggleFullscreen && (
            <button
              type="button"
              className="toggle-pill camp-fullscreen-btn"
              onPointerUp={onToggleFullscreen}
              data-testid="campaign-fullscreen-btn"
              aria-label={isFullscreen ? s.exitFullscreen : s.fullscreen}
              title={isFullscreen ? s.exitFullscreen : s.fullscreen}
            >
              <span className="btn-label-full">{isFullscreen ? `✕ ${s.exitFullscreen}` : `⛶ ${s.fullscreen}`}</span>
              <span className="btn-label-compact">{isFullscreen ? '✕' : '⛶'}</span>
            </button>
          )}
          <button
            type="button"
            className="toggle-pill camp-close-btn"
            onPointerUp={onClose}
            data-testid="campaign-close-btn"
          >
            <span className="btn-label-full">{s.quickBattleBtn}</span>
            <span className="btn-label-compact">{lang === 'MI' ? 'Pakanga' : 'Battle'}</span>
          </button>
        </div>
      </header>

      {/* Main Two-Tier Full-Height Interactive Body (Zero Tiny Bottom Stage Bar) */}
      {viewMode === 'OVERWORLD' ? (
        <div
          key="overworld"
          className="camp-body camp-body-overworld camp-tier-stage"
          data-testid="overworld-map-view"
        >
          {/* Tier 1 — Full-Height Aotearoa Overworld Map */}
          <section className="ow-map-pane" aria-label="Aotearoa Overworld Map">
            <div className="ow-sky-banner">{s.ngarangiFutureLabel}</div>

            <svg
              viewBox="115 56 770 876"
              className="ow-map-svg"
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                <radialGradient id="aotearoaOcean" cx="50%" cy="52%" r="65%">
                  <stop offset="0%" stopColor="#142d40" />
                  <stop offset="56%" stopColor="#0a1724" />
                  <stop offset="100%" stopColor="#050a10" />
                </radialGradient>
                <linearGradient id="islandLand" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#23523d" />
                  <stop offset="52%" stopColor="#16352d" />
                  <stop offset="100%" stopColor="#1c273c" />
                </linearGradient>
              </defs>

              <rect width="1000" height="960" fill="url(#aotearoaOcean)" rx="18" />

              {/* Subtle Ngā Rangi Tūhāhā stars in upper sky */}
              {[
                [140, 42], [260, 26], [390, 52], [530, 22], [680, 46], [820, 34],
                [190, 88], [760, 84], [890, 74],
              ].map(([cx, cy], idx) => (
                <circle key={idx} cx={cx} cy={cy} r={idx % 2 === 0 ? 2.2 : 1.4} fill="#fde68a" opacity="0.55" />
              ))}

              {/* Subtle Kōwhaiwhai sea-current curves */}
              <path d="M 40 260 Q 220 210 350 300 T 680 280 T 960 360" fill="none" stroke="rgba(44,224,245,0.09)" strokeWidth="2.5" />
              <path d="M 60 600 Q 240 540 420 620 T 760 580 T 940 680" fill="none" stroke="rgba(44,224,245,0.08)" strokeWidth="2" />
              <path d="M 90 800 Q 300 760 520 840 T 920 790" fill="none" stroke="rgba(192,116,255,0.07)" strokeWidth="2" />

              {/* Te Ika-a-Māui (North Island) */}
              <path
                d="M 358 108 L 414 118 L 456 178 L 492 228 L 542 246 L 598 296 L 626 312 L 584 358 L 568 424 L 538 492 L 496 522 L 474 494 L 444 452 L 392 436 L 382 396 L 424 358 L 434 282 L 408 224 L 368 164 Z"
                fill="url(#islandLand)"
                stroke="rgba(118, 224, 174, 0.48)"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Te Waipounamu (South Island) */}
              <path
                d="M 456 544 L 486 566 L 452 622 L 402 688 L 354 756 L 306 812 L 244 828 L 210 792 L 236 724 L 298 656 L 368 590 L 424 548 Z"
                fill="url(#islandLand)"
                stroke="rgba(118, 224, 174, 0.4)"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Rakiura (Stewart Island) */}
              <path
                d="M 254 854 L 298 858 L 304 892 L 266 902 L 242 882 Z"
                fill="url(#islandLand)"
                stroke="rgba(192, 116, 255, 0.42)"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />

              {/* Carved Travel Route connecting all 9 Chapters */}
              {CAMPAIGN_CHAPTERS.slice(0, -1).map((fromCh, idx) => {
                const toCh = CAMPAIGN_CHAPTERS[idx + 1];
                const lit = fromCh.playable && isChapterUnlocked(toCh.id, progress, false);
                return (
                  <path
                    key={`${fromCh.id}_${toCh.id}`}
                    d={`M ${fromCh.mapPos.x} ${fromCh.mapPos.y + (fromCh.number <= 2 ? 22 : 0)} L ${toCh.mapPos.x} ${toCh.mapPos.y + (toCh.number <= 2 ? 22 : 0)}`}
                    fill="none"
                    stroke={lit ? FACTION_COLORS[fromCh.regionFaction] : 'rgba(241, 201, 107, 0.28)'}
                    strokeWidth={lit ? 4.5 : 2.5}
                    strokeDasharray={lit ? undefined : '8 8'}
                    opacity={lit ? 0.9 : 0.65}
                  />
                );
              })}

              {/* 9 Interactive Regional Location Pins with Bold Regional Star Tallies */}
              {CAMPAIGN_CHAPTERS.map((ch) => {
                const status = getChapterStatus(ch);
                const isSelected = ch.id === chapter.id;
                const col = FACTION_COLORS[ch.regionFaction];
                const chSt = getChapterStarCount(progress, ch.id);
                const hasChestReady = hasUnclaimedStarChest(progress, ch.id);
                const py = ch.mapPos.y + (ch.number <= 2 ? 22 : 0);
                const px = ch.mapPos.x;
                const isLeftLabel = ch.number % 2 === 1;
                const unlocked = status !== 'locked';

                return (
                  <g
                    key={ch.id}
                    className={`ow-pin ow-pin-${status} ${isSelected ? 'is-selected' : ''}`}
                    style={{ cursor: 'pointer' }}
                    data-testid={`overworld-chapter-pin-${ch.number}`}
                    onPointerUp={() => {
                      if (unlocked) {
                        handleEnterChapter(ch);
                      } else {
                        setSelectedChapterId(ch.id);
                      }
                    }}
                    onMouseEnter={() => setSelectedChapterId(ch.id)}
                  >
                    {status === 'frontier' && (
                      <circle
                        cx={px}
                        cy={py}
                        r="36"
                        fill="none"
                        stroke={col}
                        strokeWidth="3.5"
                        className="ow-frontier-ring"
                      />
                    )}
                    {isSelected && (
                      <circle
                        cx={px}
                        cy={py}
                        r="30"
                        fill="none"
                        stroke="#ffe082"
                        strokeWidth="3"
                      />
                    )}
                    <circle
                      cx={px}
                      cy={py}
                      r={ch.playable ? 23 : 16}
                      fill={unlocked ? '#0c1824' : '#14151e'}
                      stroke={unlocked ? col : 'rgba(200,206,216,0.42)'}
                      strokeWidth={isSelected ? 4 : 3}
                      data-testid={`campaign-chapter-${ch.number}`}
                    />
                    <text
                      x={px}
                      y={py + 6}
                      textAnchor="middle"
                      fill={unlocked ? '#fff6dc' : '#b2bcc9'}
                      fontSize={ch.playable ? 17 : 13}
                      fontWeight="900"
                    >
                      {status === 'mastered' || status === 'completed'
                        ? '✓'
                        : unlocked
                        ? ch.number
                        : '🔒'}
                    </text>

                    {/* High-contrast Regional Pill Label + Bold Star Tally (★ X / 30) right next to pin */}
                    <g transform={`translate(${isLeftLabel ? px - 34 : px + 34}, ${py})`}>
                      <rect
                        x={isLeftLabel ? -214 : -4}
                        y="-25"
                        width="218"
                        height="50"
                        rx="10"
                        fill={isSelected ? 'rgba(24, 20, 8, 0.92)' : 'rgba(6, 12, 20, 0.86)'}
                        stroke={isSelected ? '#ffd866' : unlocked ? col : 'rgba(180,190,204,0.34)'}
                        strokeWidth={isSelected ? 2 : 1.4}
                      />
                      <text
                        x={isLeftLabel ? -12 : 10}
                        y="-4"
                        textAnchor={isLeftLabel ? 'end' : 'start'}
                        fill={isSelected ? '#fff6dc' : unlocked ? '#eefbf4' : '#b3bcc8'}
                        fontSize="16.5"
                        fontWeight="800"
                      >
                        Ch {ch.number} · {ch.reoName}
                      </text>
                      <text
                        x={isLeftLabel ? -12 : 10}
                        y="17"
                        textAnchor={isLeftLabel ? 'end' : 'start'}
                        fill={unlocked ? '#ffd866' : '#9ca6b4'}
                        fontSize="15.5"
                        fontWeight="900"
                      >
                        {ch.playable
                          ? `★ ${chSt.earnedStars} / ${chSt.maxStars}`
                          : `🔒 0 / 30 ★`}
                      </text>
                    </g>

                    {/* Pulsing Unclaimed Milestone Chest Indicator on Overworld Pin */}
                    {hasChestReady && (
                      <g
                        transform={`translate(${px + (isLeftLabel ? 26 : -26)}, ${py - 26})`}
                        data-testid={`overworld-chest-badge-${ch.number}`}
                        className="ow-chest-pulse"
                      >
                        <circle r="15" fill="#2a1e08" stroke="#ffd866" strokeWidth="2.5" />
                        <text y="5.5" textAnchor="middle" fontSize="15">🎁</text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </section>

          {/* Right Overworld Region Overview Card — Full-Height Flex Column (Zero Dead Space) */}
          <aside
            className="camp-brief-pane ow-overview-card"
            style={{ '--ch-col': chAccent } as React.CSSProperties}
            data-testid="overworld-overview-card"
          >
            <div className="camp-brief-scroll">
              <div className="ow-banner-card">
                <div className="camp-ch-header">
                  <div className="ow-banner-top-row">
                    <div className="camp-ch-kicker">
                      {FACTION_ICONS[chapter.regionFaction]} Chapter {chapter.number} ·{' '}
                      {ATUA_LABELS[chapter.regionFaction][lang]}
                    </div>
                    {chapter.playable && (
                      <span className={`ow-status-badge is-${getChapterStatus(chapter)}`}>
                        {getChapterStatus(chapter) === 'mastered'
                          ? `★ ${s.statusMastered}`
                          : getChapterStatus(chapter) === 'completed'
                          ? `✓ ${s.statusCompleted}`
                          : getChapterStatus(chapter) === 'frontier'
                          ? `✦ ${s.statusFrontier}`
                          : `🔒 ${s.statusLocked}`}
                      </span>
                    )}
                  </div>
                  <h2>{lang === 'MI' ? chapter.reoName : chapter.name}</h2>
                  <p className="camp-ch-desc">
                    {lang === 'MI' ? chapter.reoDescription : chapter.description}
                  </p>
                </div>

                {chapter.playable && (
                  <div className="ow-star-progress">
                    <div className="ow-status-row">
                      <span className="ow-big-stars">
                        ★ {chapterStars.earned} / {chapterStars.max}
                      </span>
                      <span className="ow-progress-pct">
                        {Math.round((chapterStars.earned / Math.max(1, chapterStars.max)) * 100)}%
                      </span>
                    </div>
                    <div className="rscb-track ow-progress-track">
                      <div
                        className="rscb-fill"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((chapterStars.earned / Math.max(1, chapterStars.max)) * 100)
                          )}%`,
                        }}
                      />
                      <span className="rscb-tick" style={{ left: '33.33%' }} />
                      <span className="rscb-tick" style={{ left: '66.66%' }} />
                      <span className="rscb-tick" style={{ left: '100%' }} />
                    </div>
                  </div>
                )}
              </div>

              {chapter.playable ? (
                <>
                  {/* Region Highlights: Stage 10 Guardian Boss & 30★ Guaranteed Powerful Card */}
                  {(() => {
                    const bossNode = chapter.nodes[chapter.nodes.length - 1];
                    const bossHero = bossNode
                      ? getHeroDefinition(bossNode.enemyHeroId, DEFAULT_CATALOG)
                      : null;
                    const chest30 = chapter.starMilestoneChests?.find((c) => c.threshold === 30);
                    const card30 = chest30?.rewardCardId
                      ? getCardDefinition(chest30.rewardCardId, DEFAULT_CATALOG)
                      : null;
                    if (!bossHero && !card30) return null;
                    return (
                      <div className="ow-highlights-grid" data-testid="overworld-highlights-grid">
                        {bossHero && bossNode && (
                          <button
                            type="button"
                            className="ow-highlight-card"
                            style={{ '--hl-col': FACTION_COLORS[bossHero.faction] } as React.CSSProperties}
                            onPointerUp={() =>
                              onInspectHero(
                                bossHero.id,
                                bossNode.enemyHeroLevel,
                                bossNode.enemyHeroHpOverride
                              )
                            }
                            data-testid="overworld-boss-highlight"
                          >
                            <span className="ow-hl-kicker">👑 {s.regionBossLabel}</span>
                            <div className="ow-hl-portrait-wrap">
                              <img
                                src={getHeroPortraitDataUrl(bossHero, { includeCaption: false })}
                                alt={bossHero.name}
                              />
                              <span className="ow-hl-badge">
                                {bossNode.enemyDeck.length} {s.cardsCountShort}
                              </span>
                            </div>
                            <strong className="ow-hl-name">{bossHero.name}</strong>
                            <span className="ow-hl-sub">
                              {'★'.repeat(bossHero.starLevel)} · Lv {bossNode.enemyHeroLevel}
                            </span>
                          </button>
                        )}
                        {card30 && (
                          <button
                            type="button"
                            className="ow-highlight-card is-gold"
                            style={{ '--hl-col': '#ffd866' } as React.CSSProperties}
                            onPointerUp={() => onInspectCard(card30, 1)}
                            data-testid="overworld-30star-highlight"
                          >
                            <span className="ow-hl-kicker">✦ {s.region30StarRewardLabel}</span>
                            <div className="ow-hl-portrait-wrap">
                              <img src={getCardPortraitDataUrl(card30)} alt={card30.name} />
                              <span className="ow-hl-badge is-gold-badge">W{card30.waitTime}</span>
                            </div>
                            <strong className="ow-hl-name">
                              {lang === 'MI' ? card30.reoName : card30.name}
                            </strong>
                            <span className="ow-hl-sub">
                              {'★'.repeat(card30.rarity)} · ⚔{card30.baseAtk} · ♥{card30.baseHp}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Enlarged 3-Tier Milestone Chest Cards (10★ / 20★ / 30★) */}
                  {chapter.starMilestoneChests && chapter.starMilestoneChests.length > 0 && (
                    <div className="ow-chests-list" data-testid="overworld-chests-list">
                      <div className="camp-box-title">{s.milestoneChestsHeading}</div>
                      {chapter.starMilestoneChests.map((chest) => {
                        const claimed = chapterClaimedThresholds.includes(chest.threshold);
                        const claimable = canClaimStarMilestoneChest(
                          progress,
                          chapter.id,
                          chest.threshold
                        );
                        const cardReward = chest.rewardCardId
                          ? getCardDefinition(chest.rewardCardId, DEFAULT_CATALOG)
                          : null;
                        return (
                          <div
                            key={chest.threshold}
                            className={`ow-chest-row ${claimable ? 'is-claimable' : ''} ${
                              claimed ? 'is-claimed' : ''
                            }`}
                          >
                            <span className="ow-chest-row-icon">{getChestIcon(chest.threshold)}</span>
                            <div className="ow-chest-meta">
                              <strong>
                                {chest.threshold}★ {chest.reoName}
                              </strong>
                              <span>
                                {cardReward
                                  ? `${cardReward.rarity}★ ${lang === 'MI' ? cardReward.reoName : cardReward.name} + ${chest.koha} Koha`
                                  : [
                                      chest.mauriPoints > 0 ? `+${chest.mauriPoints} Mauri` : null,
                                      chest.koha > 0 ? `+${chest.koha} Koha` : null,
                                      chest.taMokoInk > 0 ? `+${chest.taMokoInk} Ink` : null,
                                      chest.heroShards ? `+${chest.heroShards} Shards` : null,
                                      chest.xp > 0 ? `+${chest.xp} XP` : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                              </span>
                            </div>
                            {claimed ? (
                              <span className="ow-chest-state is-done">✓ {s.claimedLabel}</span>
                            ) : claimable ? (
                              <button
                                type="button"
                                className="camp-chest-btn"
                                onPointerUp={() => handleClaimStarChest(chapter.id, chest.threshold)}
                              >
                                {s.claimNowBtn}
                              </button>
                            ) : (
                              <span className="ow-chest-state">
                                🔒 {chapterStars.earned}/{chest.threshold}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!isChapterUnlocked(chapter.id, progress, false) && (
                    <div className="ow-lock-note">🔒 {chapterUnlockHint(chapter)}</div>
                  )}
                </>
              ) : (
                <div className="ow-lock-note">
                  <strong>🔒 {s.lockedPreview}</strong>
                  <p>{lang === 'MI' ? chapter.reoDescription : chapter.description}</p>
                </div>
              )}
            </div>

            <div className="camp-brief-footer">
              {chapter.playable && (
                <button
                  type="button"
                  className="btn-primary ow-enter-btn"
                  disabled={!isChapterUnlocked(chapter.id, progress, false)}
                  onPointerUp={() => handleEnterChapter(chapter)}
                  data-testid="overworld-enter-region-btn"
                >
                  {isChapterUnlocked(chapter.id, progress, false)
                    ? `${s.enterRegionBtn} →`
                    : `🔒 ${s.statusLocked}`}
                </button>
              )}
              <div className="ow-mini-legend">
                <span><strong>★ {totalStars.earned}/{totalStars.max}</strong> Total Tohu</span>
                <span>{playableUnlockedChapters.length} / 3 Playable Unlocked</span>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        <div
          key={`region_${chapter.id}`}
          className="camp-body camp-body-region camp-tier-stage"
          data-testid="region-stage-map"
        >
          {/* Tier 2 — Spacious Chapter-Themed Close-Up Regional Stage Map */}
          <section
            className="region-map-wrap"
            style={{ '--ch-col': chAccent } as React.CSSProperties}
            aria-label={chapter.name}
          >
            {/* Top Region HUD Row (flex space-between guarantees zero overlap at every viewport width) */}
            <div className="region-top-hud">
              <div className="region-nav-bar" data-testid="region-nav-bar">
                <button
                  type="button"
                  className="region-back-btn"
                  data-testid="back-to-overworld-btn"
                  onPointerUp={() => setViewMode('OVERWORLD')}
                >
                  <span className="btn-label-full">← {s.backToOverworldBtn}</span>
                  <span className="btn-label-compact">← Map</span>
                </button>
                <div className="region-nav-title">
                  <strong>
                    {FACTION_ICONS[chapter.regionFaction]} Ch {chapter.number} · {chapter.reoName}
                  </strong>
                  <span className="region-nav-stars">
                    ★ {chapterStars.earned} / {chapterStars.max}
                  </span>
                </div>
                <div className="region-ch-hops">
                  <button
                    type="button"
                    className="region-hop-btn"
                    disabled={activeChapterIdx <= 0}
                    onPointerUp={() => handleHopChapter(-1)}
                    data-testid="region-prev-ch-btn"
                    aria-label="Previous chapter"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="region-hop-btn"
                    disabled={activeChapterIdx < 0 || activeChapterIdx >= playableUnlockedChapters.length - 1}
                    onPointerUp={() => handleHopChapter(1)}
                    data-testid="region-next-ch-btn"
                    aria-label="Next chapter"
                  >
                    ›
                  </button>
                </div>
              </div>

              <div className="region-trail-controls region-trail-controls-top" data-testid="region-trail-controls">
                <button
                  type="button"
                  className="region-step-btn"
                  disabled={currentUnlockedNodePos <= 0}
                  onPointerUp={() => handleStepStage(-1)}
                  data-testid="region-prev-stage-btn"
                  aria-label={s.prevStageBtn}
                >
                  <span className="btn-label-full">← {s.prevStageBtn}</span>
                  <span className="btn-label-compact">←</span>
                </button>
                <button
                  type="button"
                  className="region-step-btn"
                  disabled={
                    currentUnlockedNodePos < 0 ||
                    currentUnlockedNodePos >= unlockedNodesInChapter.length - 1
                  }
                  onPointerUp={() => handleStepStage(1)}
                  data-testid="region-next-stage-btn"
                  aria-label={s.nextStageBtn}
                >
                  <span className="btn-label-full">{s.nextStageBtn} →</span>
                  <span className="btn-label-compact">→</span>
                </button>
              </div>
            </div>

            {/* Close-Up Regional Landscape SVG + Curved 10-Stage Trail */}
            <svg viewBox="0 0 960 620" className="region-map-svg" preserveAspectRatio="none">
              <RegionBackdropArt chapterId={chapter.id} />

              {/* Curved path segments between all 10 encounter nodes */}
              {chapter.nodes.slice(0, -1).map((fromNode, i) => {
                const toNode = chapter.nodes[i + 1];
                const a = regionPoints[i];
                const b = regionPoints[i + 1];
                if (!a || !b) return null;
                const lit = isNodeUnlocked(toNode.id, progress, false);
                return (
                  <g key={`${fromNode.id}_${toNode.id}`}>
                    <path
                      d={buildCurvedPath(a, b)}
                      fill="none"
                      stroke="rgba(4, 10, 14, 0.72)"
                      strokeWidth={lit ? 11 : 7}
                      strokeLinecap="round"
                    />
                    <path
                      d={buildCurvedPath(a, b)}
                      fill="none"
                      stroke={lit ? chAccent : 'rgba(241, 201, 107, 0.36)'}
                      strokeWidth={lit ? 7.5 : 4.5}
                      strokeLinecap="round"
                      strokeDasharray={lit ? undefined : '10 10'}
                      opacity={lit ? 0.94 : 0.75}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Interactive 10 Stage Nodes Overlaid at Exact Scenic Trail % Positions */}
            <div className="region-nodes-layer">
              {chapter.nodes.map((node, idx) => {
                const pt = regionPoints[idx];
                if (!pt) return null;
                const unlocked = isNodeUnlocked(node.id, progress, false);
                const rec = progress.nodeRecords[node.id];
                const earned = rec?.stars ?? 0;
                const isCleared = (rec?.clears ?? 0) >= 1;
                const isMastered = earned >= 3;
                const isSelected = selectedNode?.id === node.id;
                const nodeState = !unlocked
                  ? 'locked'
                  : isMastered
                  ? 'mastered'
                  : isCleared
                  ? 'cleared'
                  : 'frontier';

                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`region-node-anchor is-${nodeState} ${node.isBoss ? 'is-boss' : ''} ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    style={{
                      left: `${(pt.x / 960) * 100}%`,
                      top: `${(pt.y / 620) * 100}%`,
                    }}
                    data-testid={`campaign-node-${node.id}`}
                    data-node-state={nodeState}
                    onPointerUp={() => handleSelectNode(node)}
                  >
                    <span className="region-node-medallion">
                      {!unlocked ? (
                        '🔒'
                      ) : node.isBoss ? (
                        <span className="boss-crest">👑</span>
                      ) : (
                        `${chapter.number}-${node.nodeIndex}`
                      )}
                      {isCleared && <span className="region-node-check">✓</span>}
                    </span>
                    <div className="region-node-info">
                      <span
                        className="region-node-stars"
                        data-testid={`node-stars-${node.id}`}
                      >
                        {renderStars(earned, 'region-stars-lg')}
                      </span>
                      <span className="region-node-name">
                        {node.isBoss ? 'BOSS · ' : ''}
                        {lang === 'MI' ? node.reoName : node.name}
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* Animated Active Hero / Kaitiaki Traveler Marker Gliding Along Trail */}
              {heroMarkerPoint && activeHeroDef && (
                <div
                  className="hero-traveler-marker"
                  style={{
                    left: `${(heroMarkerPoint.x / 960) * 100}%`,
                    top: `${(heroMarkerPoint.y / 620) * 100}%`,
                    borderColor: FACTION_COLORS[activeHeroDef.faction],
                    boxShadow: `0 0 18px ${FACTION_COLORS[activeHeroDef.faction]}99`,
                  }}
                  data-testid="hero-traveler-marker"
                  aria-hidden="true"
                >
                  <img src={activeHeroPortrait} alt="" draggable={false} />
                </div>
              )}
            </div>

            {/* Docked 3-Tier Regional Star Milestone Chest Bar (10★ / 20★ / 30★) */}
            {chapter.starMilestoneChests && chapter.starMilestoneChests.length > 0 && (
              <div
                className="region-star-chest-bar"
                data-testid="region-star-chest-bar"
                aria-label="Regional Star Milestone Chests"
              >
                <div className="rscb-progress-col">
                  <div className="rscb-progress-head">
                    <span className="rscb-star-total" data-testid="region-chest-bar-total">
                      ★ {chapterStars.earned} / {chapterStars.max}
                    </span>
                    <span className="rscb-sub">10★ · 20★ · 30★</span>
                  </div>
                  <div className="rscb-track">
                    <div
                      className="rscb-fill"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((chapterStars.earned / Math.max(1, chapterStars.max)) * 100)
                        )}%`,
                      }}
                    />
                    <span className="rscb-tick" style={{ left: '33.33%' }} />
                    <span className="rscb-tick" style={{ left: '66.66%' }} />
                    <span className="rscb-tick" style={{ left: '100%' }} />
                  </div>
                </div>

                <div className="rscb-chests-row">
                  {chapter.starMilestoneChests.map((chest) => {
                    const claimed = chapterClaimedThresholds.includes(chest.threshold);
                    const claimable = canClaimStarMilestoneChest(
                      progress,
                      chapter.id,
                      chest.threshold
                    );
                    const remaining = Math.max(0, chest.threshold - chapterStars.earned);
                    const cardReward = chest.rewardCardId
                      ? getCardDefinition(chest.rewardCardId, DEFAULT_CATALOG)
                      : null;

                    return (
                      <div
                        key={chest.threshold}
                        className={`rscb-chest-slot is-tier-${chest.threshold} ${
                          claimed ? 'is-claimed' : claimable ? 'is-claimable' : 'is-locked'
                        }`}
                        title={
                          claimed
                            ? s.claimedLabel
                            : claimable
                            ? s.claimNowBtn
                            : `${s.collectPrefix} ${remaining} ${s.collectStarsSuffix}`
                        }
                        data-testid={`star-chest-${chest.threshold}`}
                        data-chest-state={claimed ? 'claimed' : claimable ? 'claimable' : 'locked'}
                      >
                        <button
                          type="button"
                          className="rscb-chest-btn"
                          onPointerUp={() => {
                            if (claimable) {
                              handleClaimStarChest(chapter.id, chest.threshold);
                            } else if (cardReward) {
                              onInspectCard(cardReward, 1);
                            } else {
                              setToast(
                                claimed
                                  ? `✓ ${chest.reoName} — ${s.claimedLabel}`
                                  : `🔒 ${s.collectPrefix} ${remaining} ${s.collectStarsSuffix}`
                              );
                              window.setTimeout(() => setToast(null), 2200);
                            }
                          }}
                        >
                          {cardReward ? (
                            <img
                              src={getCardPortraitDataUrl(cardReward)}
                              alt={cardReward.name}
                              className="rscb-card-preview"
                            />
                          ) : (
                            <span className="rscb-chest-icon">{getChestIcon(chest.threshold)}</span>
                          )}
                          <div className="rscb-chest-meta">
                            <span className="rscb-chest-title">
                              <strong>{chest.threshold}★</strong> {chest.reoName}
                            </span>
                            <span className="rscb-chest-detail">
                              {cardReward
                                ? `${cardReward.rarity}★ ${lang === 'MI' ? cardReward.reoName : cardReward.name}`
                                : chest.heroShards
                                ? `+${chest.mauriPoints}M · +${chest.koha}K · +${chest.heroShards} Shards`
                                : `+${chest.mauriPoints}M · +${chest.koha}K · +${chest.xp} XP`}
                            </span>
                          </div>
                          <span
                            className={`rscb-chest-badge ${
                              claimed ? 'is-done' : claimable ? 'is-ready' : 'is-lock'
                            }`}
                          >
                            {claimed ? `✓ ${s.claimedLabel}` : claimable ? s.claimNowBtn : `🔒 ${remaining}★`}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Docked Right Encounter Briefing Card — Full-Height Flex Column (Zero Dead Space) */}
          <aside className="camp-brief-pane" style={{ '--ch-col': chAccent } as React.CSSProperties}>
            {selectedNode && enemyHero ? (
              <div className="camp-node-detail">
                <div className="camp-brief-scroll">
                  {/* 1. Stage Header Card */}
                  <div className="camp-stage-header-card">
                    <div className="camp-detail-head">
                      <img src={enemyHeroPortrait} alt="" className="camp-enemy-portrait" />
                      <div className="camp-detail-meta">
                        <div className="camp-detail-badges">
                          {selectedNode.isTutorial && (
                            <span className="camp-tag camp-tag-tut">{s.tutorialBadge}</span>
                          )}
                          {selectedNode.isBoss && (
                            <span className="camp-tag camp-tag-boss">{s.bossBadge}</span>
                          )}
                          {renderStars(nodeRec?.stars ?? 0, 'camp-header-stars')}
                        </div>
                        <h3>{lang === 'MI' ? selectedNode.reoName : selectedNode.name}</h3>
                        <div className="camp-enemy-sub">
                          vs {enemyHero.name} ({enemyHero.starLevel}★ · Lv {selectedNode.enemyHeroLevel}) ·{' '}
                          {selectedNode.enemyDeck.length} {s.cardsCountShort}
                        </div>
                      </div>
                    </div>
                    <p className="camp-detail-desc">
                      {lang === 'MI' ? selectedNode.reoDescription : selectedNode.description}
                    </p>
                  </div>

                  {/* 2. Interactive Opponent VS Your Deck Matchup Stack */}
                  <div className="camp-vs-stack" data-testid="campaign-vs-stack">
                    {/* Top Box — Opponent Deck (TE RŌPŪ HOARIRI) */}
                    <div
                      role="button"
                      tabIndex={0}
                      className="camp-opp-preview"
                      style={{ '--opp-col': FACTION_COLORS[enemyHero.faction] } as React.CSSProperties}
                      data-testid="campaign-opp-deck-preview"
                      onPointerUp={() => setStudyModalOpen(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setStudyModalOpen(true);
                        }
                      }}
                    >
                      <div className="camp-opp-preview-head">
                        <span className="camp-box-title">
                          {s.opponentDeckTitle} ({selectedNode.enemyDeck.length} {s.cardsCountShort})
                        </span>
                        <button
                          type="button"
                          className="camp-study-pill"
                          data-testid="campaign-study-opp-btn"
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            setStudyModalOpen(true);
                          }}
                        >
                          🔍 {s.studyOpponentDeckBtn}
                        </button>
                      </div>
                      <div className="camp-opp-preview-body">
                        <div className="camp-opp-hero-mini" data-testid="campaign-opp-hero-mini">
                          <img
                            src={getHeroPortraitDataUrl(enemyHero, { includeCaption: false })}
                            alt={enemyHero.name}
                          />
                          <div className="camp-opp-hero-mini-meta">
                            <strong>{enemyHero.name}</strong>
                            <span className="camp-opp-hero-reo">{enemyHero.reoTitle}</span>
                            <span className="camp-opp-hero-stats">
                              {'★'.repeat(enemyHero.starLevel)} · Lv {selectedNode.enemyHeroLevel} · ♥
                              {enemyMaxHp}
                            </span>
                          </div>
                        </div>
                        <div className="camp-opp-cards-strip" data-testid="campaign-opp-cards-strip">
                          {enemyDeckPreview.map(({ card, count }) => (
                            <div
                              key={card.id}
                              className="camp-opp-thumb-card"
                              style={{ borderColor: `${FACTION_COLORS[card.traits[0]]}cc` }}
                              title={lang === 'MI' ? card.reoName : card.name}
                            >
                              <img src={getCardPortraitDataUrl(card)} alt={card.name} draggable={false} />
                              <span className="camp-opp-thumb-wait">W{card.waitTime}</span>
                              {count > 1 && <span className="camp-opp-thumb-qty">×{count}</span>}
                              <span className="camp-opp-thumb-atk-hp">
                                ⚔{card.baseAtk} · ♥{card.baseHp}
                              </span>
                              <span className="camp-opp-thumb-stars">{'★'.repeat(card.rarity)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Center Carved VS Divider */}
                    <div className="camp-vs-divider" aria-hidden="true">
                      <span className="camp-vs-line" />
                      <span className="camp-vs-badge">VS</span>
                      <span className="camp-vs-line" />
                    </div>

                    {/* Bottom Box — Your Deck (TŌ RŌPŪ) */}
                    <div
                      role="button"
                      tabIndex={0}
                      className={`camp-opp-preview camp-player-preview ${!canLaunch && nodeUnlocked ? 'is-issue' : ''}`}
                      style={
                        {
                          '--opp-col': activeHeroDef
                            ? FACTION_COLORS[activeHeroDef.faction]
                            : '#38e896',
                        } as React.CSSProperties
                      }
                      data-testid="campaign-your-deck-panel"
                      onPointerUp={onEditDeck}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onEditDeck();
                        }
                      }}
                    >
                      <div className="camp-opp-preview-head">
                        <span className="camp-box-title">
                          {s.yourDeckTitle}
                        </span>
                        <div className="camp-your-deck-pills">
                          <span className="camp-deck-stat" data-testid="campaign-active-deck-slots">
                            {activeCampaignDeck.cards.length}/{accountProg.unlockedCardSlots}
                          </span>
                          <span
                            className={`camp-deck-stat ${activeDeckCost > accountProg.maxDeckCost ? 'is-over' : ''}`}
                            data-testid="campaign-active-deck-cost"
                          >
                            {activeDeckCost}/{accountProg.maxDeckCost}
                          </span>
                          <button
                            type="button"
                            className={`camp-study-pill camp-edit-inline-btn ${!canLaunch && nodeUnlocked ? 'is-highlighted' : ''}`}
                            onPointerUp={(e) => {
                              e.stopPropagation();
                              onEditDeck();
                            }}
                            data-testid="campaign-edit-deck-btn"
                          >
                            ✎ {s.editDeckBtn}
                          </button>
                        </div>
                      </div>

                      {customDecksUnlocked ? (
                        <div
                          className="camp-vs-select-row"
                          onPointerUp={(e) => e.stopPropagation()}
                        >
                          <select
                            className="preset-select camp-deck-select"
                            value={
                              typeof effectiveDeckSource === 'number'
                                ? String(effectiveDeckSource)
                                : 'PROGRESSION'
                            }
                            onChange={(e) => {
                              const v = e.target.value;
                              onSelectDeckSource(v === 'PROGRESSION' ? 'PROGRESSION' : Number(v));
                            }}
                            data-testid="campaign-deck-tab-select"
                            aria-label="Campaign Deck Source"
                          >
                            <option value="PROGRESSION">{s.campaignProgressionDeck}</option>
                            {deckTabs.map((t, i) => {
                              const unlocked = i < accountProg.unlockedDeckTabs;
                              return (
                                <option key={t.tabIndex} value={String(i)} disabled={!unlocked}>
                                  {unlocked ? t.name : `🔒 Lv ${t.unlockLevel} — ${t.name}`}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <span
                          className="camp-custom-lock-badge camp-custom-lock-subrow"
                          data-testid="campaign-custom-decks-locked"
                        >
                          🔒 {s.customDecksLockFull}
                        </span>
                      )}

                      <div className="camp-opp-preview-body">
                        {activeHeroDef ? (
                          <div
                            className="camp-opp-hero-mini"
                            data-testid="campaign-your-hero-mini"
                            onPointerUp={(e) => {
                              e.stopPropagation();
                              onInspectHero(activeHeroDef.id, activeCampaignDeck.heroLevel);
                            }}
                          >
                            <img src={activeHeroPortrait} alt={activeHeroDef.name} />
                            <div className="camp-opp-hero-mini-meta">
                              <strong>{activeHeroDef.name}</strong>
                              <span className="camp-opp-hero-reo">{activeHeroDef.reoTitle}</span>
                              <span className="camp-opp-hero-stats">
                                {'★'.repeat(activeHeroDef.starLevel)} · Lv {activeCampaignDeck.heroLevel} · ♥
                                {activeHeroDef.baseHp}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="camp-opp-hero-mini is-empty-hero">
                            <span className="camp-deck-stat">{s.noHeroSlotted}</span>
                          </div>
                        )}

                        <div className="camp-opp-cards-strip" data-testid="campaign-your-cards-strip">
                          {playerDeckPreview.map(({ card, count }) => (
                            <div
                              key={card.id}
                              className="camp-opp-thumb-card"
                              style={{ borderColor: `${FACTION_COLORS[card.traits[0]]}cc` }}
                              title={lang === 'MI' ? card.reoName : card.name}
                            >
                              <img src={getCardPortraitDataUrl(card)} alt={card.name} draggable={false} />
                              <span className="camp-opp-thumb-wait">W{card.waitTime}</span>
                              {count > 1 && <span className="camp-opp-thumb-qty">×{count}</span>}
                              <span className="camp-opp-thumb-atk-hp">
                                ⚔{card.baseAtk} · ♥{card.baseHp}
                              </span>
                              <span className="camp-opp-thumb-stars">{'★'.repeat(card.rarity)}</span>
                            </div>
                          ))}
                          {Array.from({ length: emptyUnlockedSlots }).map((_, i) => (
                            <div
                              key={`empty_slot_${i}`}
                              className="camp-opp-thumb-card camp-empty-slot-thumb"
                              aria-label="Empty unlocked slot"
                            >
                              <span>+</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {nodeUnlocked && !deckLaunchCheck.ok && (
                        <div
                          className="camp-deck-error-row"
                          data-testid="campaign-deck-error"
                          onPointerUp={(e) => e.stopPropagation()}
                        >
                          <span>⚠ {deckLaunchCheck.error}</span>
                          {!selectedCustomTab && (
                            <button
                              type="button"
                              className="camp-starter-btn"
                              onPointerUp={onResetStarterDeck}
                              data-testid="campaign-use-starter-btn"
                            >
                              {s.useStarterBtn}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. Bold Tohu 1 / 2 / 3 Objectives */}
                  <div className="camp-tohu-box">
                    <div className="camp-box-title">{s.tohuMastery}</div>
                    {selectedNode.tohuObjectives.map((obj) => {
                      const done = Boolean(nodeRec?.[obj.id]);
                      return (
                        <div key={obj.id} className={`camp-tohu-row ${done ? 'is-done' : ''}`}>
                          <span className="camp-tohu-star">{done ? '★' : '☆'}</span>
                          <span>{lang === 'MI' ? obj.reoLabel : obj.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* 5. Enlarged First-Clear Card & Hero Unlock Preview */}
                  {(unlockCardDef || unlockHeroDef) && (
                    <div className="camp-unlock-box" data-testid="campaign-unlock-preview">
                      <div className="camp-box-title">{s.firstClearUnlock}</div>
                      {unlockCardDef && (
                        <button
                          type="button"
                          className="camp-unlock-card-btn"
                          onPointerUp={() => onInspectCard(unlockCardDef)}
                          data-testid="campaign-unlock-card-btn"
                        >
                          <img
                            src={getCardPortraitDataUrl(unlockCardDef)}
                            alt={unlockCardDef.name}
                            className="camp-unlock-thumb"
                          />
                          <div className="camp-unlock-meta">
                            <div className="camp-unlock-name-row">
                              <strong>{lang === 'MI' ? unlockCardDef.reoName : unlockCardDef.name}</strong>
                              <span className="camp-unlock-stars">{'★'.repeat(unlockCardDef.rarity)}</span>
                            </div>
                            <span className="camp-unlock-stats">
                              {FACTION_ICONS[unlockCardDef.traits[0]]} W{unlockCardDef.waitTime} · Cost{' '}
                              {unlockCardDef.deckCost} · ⚔{unlockCardDef.baseAtk} · ♥{unlockCardDef.baseHp}
                            </span>
                          </div>
                          <span
                            className={`camp-unlock-badge ${unlockCardOwned ? 'is-owned' : 'is-new'}`}
                            data-testid="campaign-unlock-card-badge"
                          >
                            {unlockCardOwned ? s.unlockedBadge : s.newUnlockBadge}
                          </span>
                        </button>
                      )}
                      {unlockHeroDef && (
                        <button
                          type="button"
                          className="camp-unlock-card-btn camp-unlock-hero-btn"
                          onPointerUp={() => onInspectHero(unlockHeroDef.id, 1)}
                          data-testid="campaign-unlock-hero-btn"
                        >
                          <img
                            src={getHeroPortraitDataUrl(unlockHeroDef, { includeCaption: false })}
                            alt={unlockHeroDef.name}
                            className="camp-unlock-thumb"
                          />
                          <div className="camp-unlock-meta">
                            <div className="camp-unlock-name-row">
                              <strong>{unlockHeroDef.name}</strong>
                              <span className="camp-unlock-stars">{'★'.repeat(unlockHeroDef.starLevel)}</span>
                            </div>
                            <span className="camp-unlock-stats">{unlockHeroDef.reoTitle}</span>
                          </div>
                          <span className={`camp-unlock-badge ${unlockHeroOwned ? 'is-owned' : 'is-new'}`}>
                            {unlockHeroOwned ? s.unlockedBadge : s.newUnlockBadge}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 6. Stage 2+ Tactical Clue & Te Kete Koha Support Controls */}
                  {(showTacticalClue || selectedNode.supportPack) && (
                    <div className="camp-support-section">
                      <div className="camp-support-row">
                        {showTacticalClue && (
                          <button
                            type="button"
                            className="camp-clue-btn"
                            data-testid="campaign-tactical-clue-toggle"
                            aria-expanded={clueOpen}
                            onPointerUp={() => setClueOpen((v) => !v)}
                          >
                            <span>💡 {s.tacticalClueBtn}</span>
                            <span>{clueOpen ? '▾' : '▸'}</span>
                          </button>
                        )}
                        {selectedNode.supportPack && (
                          <button
                            type="button"
                            className="camp-kete-btn"
                            data-testid="campaign-kete-koha-btn"
                            onPointerUp={() => {
                              setPackReveal(null);
                              setPackAddedCardId(null);
                              setKeteKohaOpen(true);
                            }}
                          >
                            🧺 {s.keteKohaBtn} ({selectedNode.supportPack.kohaCost})
                          </button>
                        )}
                      </div>
                      {showTacticalClue && clueOpen && (
                        <div className="camp-clue-body" data-testid="campaign-tactical-clue-body">
                          {tacticalClueText}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Pinned Bottom Footer — Reward Pills + Full-Width Primary CTA */}
                <div className="camp-brief-footer">
                  <div className="camp-rewards-row">
                    <span className="camp-rew-pill">+{selectedNode.firstClearReward.xp} XP</span>
                    <span className="camp-rew-pill">+{selectedNode.firstClearReward.mauriPoints} Mauri</span>
                    <span className="camp-rew-pill">+{selectedNode.firstClearReward.taMokoInk} Ink</span>
                    {(selectedNode.firstClearReward.koha ?? 0) > 0 && (
                      <span className="camp-rew-pill camp-rew-koha">
                        +{selectedNode.firstClearReward.koha} {s.kohaLabel}
                      </span>
                    )}
                  </div>

                  <div className="camp-actions">
                    <button
                      type="button"
                      className="btn-primary camp-launch-btn"
                      disabled={!canLaunch}
                      onPointerUp={() => {
                        if (!canLaunch) return;
                        onLaunchEncounter(selectedNode);
                      }}
                      data-testid="campaign-launch-btn"
                    >
                      {!nodeUnlocked ? `🔒 ${s.statusLocked}` : !deckLaunchCheck.ok ? 'Fix Deck' : s.launchEncounter}
                    </button>
                    {selectedNode.isTutorialStage && onReplayTutorial && (
                      <button
                        type="button"
                        className="toggle-pill camp-qc-btn"
                        disabled={!canLaunch}
                        onPointerUp={() => {
                          if (!canLaunch) return;
                          onReplayTutorial(selectedNode);
                        }}
                        data-testid="campaign-replay-tutorial-btn"
                      >
                        🎓 {s.replayTutorialBtn}
                      </button>
                    )}
                    {quickClearReady && (
                      <button
                        type="button"
                        className="toggle-pill camp-qc-btn"
                        onPointerUp={() => handleQuickClear(selectedNode)}
                        data-testid="campaign-quick-clear-btn"
                      >
                        ⚡ {s.quickClear}
                      </button>
                    )}
                    {nextJumpNode && (
                      <button
                        type="button"
                        className="toggle-pill camp-next-jump-btn"
                        onPointerUp={() => {
                          if (nextJumpNode.chapterId !== chapter.id) {
                            const targetCh = getCampaignChapter(nextJumpNode.chapterId);
                            if (targetCh) handleEnterChapter(targetCh);
                          } else {
                            handleSelectNode(nextJumpNode);
                          }
                        }}
                        data-testid="campaign-jump-next-btn"
                      >
                        {s.nextStageBtn} →
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="camp-node-detail camp-empty-detail">
                <h3>{s.lockedPreview}</h3>
                <p>{lang === 'MI' ? chapter.reoDescription : chapter.description}</p>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Te Kete Koha — Stage Counter Support Pack Modal (Transparent Equal-Weight Odds) */}
      {keteKohaOpen && enemyHero && selectedNode && (
        <div
          className="modal-backdrop camp-reset-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={s.keteKohaTitle}
          data-testid="kete-koha-modal"
          onPointerUp={(e) => {
            if (e.target === e.currentTarget) setKeteKohaOpen(false);
          }}
        >
          <div className="victory-modal kete-koha-modal">
            <div className="camp-ch-kicker">
              🧺 {s.keteKohaTitle} · ❖ {progress.koha.toLocaleString()} {s.kohaLabel}
            </div>
            <h3>
              {selectedNode.supportPack
                ? lang === 'MI'
                  ? selectedNode.supportPack.reoDescription
                  : selectedNode.supportPack.description
                : `${ATUA_LABELS[getFactionCounteredBy(enemyHero.faction)][lang]} Counters ${ATUA_LABELS[enemyHero.faction][lang]}`}
            </h3>
            <p className="kete-koha-desc">{s.supportPackOddsNote}</p>

            {packReveal && (
              <div className="chest-reveal-card-box kete-reveal-box" data-testid="kete-koha-reveal">
                <img
                  src={getCardPortraitDataUrl(getCardDefinition(packReveal.cardId, DEFAULT_CATALOG))}
                  alt=""
                  className="chest-reveal-portrait"
                  onPointerUp={() =>
                    onInspectCard(getCardDefinition(packReveal.cardId, DEFAULT_CATALOG), 1)
                  }
                />
                <div className="chest-reveal-card-meta">
                  <strong>
                    {lang === 'MI'
                      ? getCardDefinition(packReveal.cardId, DEFAULT_CATALOG).reoName
                      : getCardDefinition(packReveal.cardId, DEFAULT_CATALOG).name}
                  </strong>
                  <span>
                    {packReveal.isDuplicate
                      ? `${s.duplicateMauriBonus}: +${packReveal.duplicateMauriBonus}`
                      : s.newCardUnlockedTitle}
                  </span>
                  {!packReveal.isDuplicate && (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={packAddedCardId === packReveal.cardId}
                      onPointerUp={() => handleAddCardFromModal(packReveal.cardId, 'pack')}
                      data-testid="kete-add-to-deck-btn"
                    >
                      {packAddedCardId === packReveal.cardId
                        ? s.addedToDeckBtn
                        : s.addToCampaignDeckBtn}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="kete-koha-grid">
              {supportPackCards.map(({ card, owned, hint }) => (
                <button
                  key={card.id}
                  type="button"
                  className="kete-card-chip"
                  style={{ borderColor: `${FACTION_COLORS[card.traits[0]]}88` }}
                  onPointerUp={() => onInspectCard(card, 1)}
                >
                  <img src={getCardPortraitDataUrl(card)} alt={card.name} />
                  <div className="kete-card-meta">
                    <strong>{lang === 'MI' ? card.reoName : card.name}</strong>
                    <span>
                      {'★'.repeat(card.rarity)} · W{card.waitTime}
                    </span>
                    <span className={owned ? 'kete-owned' : 'kete-hint'}>
                      {owned ? s.unlockedBadge : `🔒 ${hint}`}
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <div className="victory-actions">
              {selectedNode.supportPack && (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={progress.koha < selectedNode.supportPack.kohaCost}
                  onPointerUp={handleBuySupportPack}
                  data-testid="kete-koha-buy-btn"
                >
                  {progress.koha < selectedNode.supportPack.kohaCost
                    ? `${s.insufficientKoha} (${selectedNode.supportPack.kohaCost})`
                    : `${s.buySupportPackBtn} (${selectedNode.supportPack.kohaCost} ${s.kohaLabel})`}
                </button>
              )}
              <button
                type="button"
                className="toggle-pill"
                onPointerUp={() => setKeteKohaOpen(false)}
                data-testid="kete-koha-close-btn"
              >
                {s.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Celebratory 3-Tier Star Milestone Chest Reveal Modal */}
      {chestReveal && (
        <div
          className="modal-backdrop camp-reset-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={s.chestRevealTitle}
          data-testid="chest-reveal-modal"
          onPointerUp={(e) => {
            if (e.target === e.currentTarget) setChestReveal(null);
          }}
        >
          <div className="victory-modal chest-reveal-modal">
            <div className="camp-ch-kicker">
              {getChestIcon(chestReveal.chest.threshold)} {chestReveal.chest.threshold}★ ·{' '}
              {chestReveal.chest.reoName}
            </div>
            <h2>{s.chestRevealTitle}</h2>

            <div className="camp-rewards-row chest-reveal-pills">
              {chestReveal.rewards.mauriPoints > 0 && (
                <span className="camp-rew-pill">+{chestReveal.rewards.mauriPoints} Mauri</span>
              )}
              {chestReveal.rewards.koha > 0 && (
                <span className="camp-rew-pill camp-rew-koha">
                  +{chestReveal.rewards.koha} {s.kohaLabel}
                </span>
              )}
              {chestReveal.rewards.taMokoInk > 0 && (
                <span className="camp-rew-pill">+{chestReveal.rewards.taMokoInk} Ink</span>
              )}
              {chestReveal.rewards.xp > 0 && (
                <span className="camp-rew-pill">+{chestReveal.rewards.xp} XP</span>
              )}
              {chestReveal.rewards.heroShards > 0 && (
                <span className="camp-rew-pill">+{chestReveal.rewards.heroShards} Shards</span>
              )}
              {chestReveal.rewards.heroLevelGained > 0 && (
                <span className="camp-rew-pill camp-rew-koha">
                  +{chestReveal.rewards.heroLevelGained} {s.heroLevelUpBonus}
                </span>
              )}
              {chestReveal.rewards.duplicateMauriBonus > 0 && (
                <span className="camp-rew-pill">
                  {s.duplicateMauriBonus}: +{chestReveal.rewards.duplicateMauriBonus}
                </span>
              )}
            </div>

            {chestReveal.rewards.rewardCardId && (() => {
              const card = getCardDefinition(chestReveal.rewards.rewardCardId, DEFAULT_CATALOG);
              const added = chestAddedCardId === card.id;
              return (
                <div className="chest-reveal-card-box" data-testid="chest-reveal-card-showcase">
                  <button
                    type="button"
                    className="chest-reveal-portrait-btn"
                    onPointerUp={() => onInspectCard(card, 1)}
                    aria-label={card.name}
                  >
                    <img
                      src={getCardPortraitDataUrl(card)}
                      alt={card.name}
                      className="chest-reveal-portrait"
                    />
                  </button>
                  <div className="chest-reveal-card-meta">
                    <div className="vic-unlock-title-row">
                      <strong>{lang === 'MI' ? card.reoName : card.name}</strong>
                      <span className="vic-unlock-stars">{'★'.repeat(card.rarity)}</span>
                    </div>
                    <span className="camp-unlock-stats">
                      {FACTION_ICONS[card.traits[0]]} W{card.waitTime} · Cost {card.deckCost} · ⚔
                      {card.baseAtk} · ♥{card.baseHp}
                    </span>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={added}
                      onPointerUp={() => handleAddCardFromModal(card.id, 'chest')}
                      data-testid="chest-add-to-deck-btn"
                    >
                      {added ? s.addedToDeckBtn : s.addToCampaignDeckBtn}
                    </button>
                  </div>
                </div>
              );
            })()}

            {chestReveal.leveledUp && (
              <div className="camp-levelup-banner">
                ✦ {s.levelUpTitle} Lv {chestReveal.previousLevel} → Lv {chestReveal.newLevel}
              </div>
            )}

            <button
              type="button"
              className="toggle-pill"
              onPointerUp={() => setChestReveal(null)}
              data-testid="chest-reveal-close-btn"
            >
              {s.close}
            </button>
          </div>
        </div>
      )}

      {resetConfirmOpen && (
        <div
          className="modal-backdrop camp-reset-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={s.resetCampaignConfirmTitle}
          data-testid="campaign-reset-confirm-dialog"
          onPointerUp={(e) => {
            if (e.target === e.currentTarget) setResetConfirmOpen(false);
          }}
        >
          <div className="victory-modal camp-reset-modal">
            <h3>{s.resetCampaignConfirmTitle}</h3>
            <p>{s.resetCampaignConfirmBody}</p>
            <div className="victory-actions">
              <button
                type="button"
                className="toggle-pill"
                onPointerUp={() => setResetConfirmOpen(false)}
                data-testid="campaign-reset-cancel-btn"
              >
                {s.cancelBtn}
              </button>
              <button
                type="button"
                className="btn-primary camp-reset-confirm-btn"
                onPointerUp={() => {
                  setResetConfirmOpen(false);
                  onResetCampaignSave();
                  setSelectedChapterId('ch1_far_north');
                  setSelectedNodeId('ch1_1');
                  setViewMode('OVERWORLD');
                  setToast('↺ Campaign reset to Account Lv 1!');
                  window.setTimeout(() => setToast(null), 2600);
                }}
                data-testid="campaign-reset-confirm-btn"
              >
                {s.confirmResetBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {studyModalOpen && selectedNode && (
        <OpponentDeckStudyModal
          chapter={chapter}
          node={selectedNode}
          lang={lang}
          isInspectorOpen={isInspectorOpen}
          canLaunch={canLaunch}
          launchDisabledReason={
            !nodeUnlocked
              ? s.lockedPreview
              : !deckLaunchCheck.ok
              ? deckLaunchCheck.error
              : undefined
          }
          onInspectHero={(heroId, level, maxHpOverride) =>
            onInspectHero(heroId, level, maxHpOverride)
          }
          onInspectCard={(card, level) => onInspectCard(card, level)}
          onLaunchEncounter={(n) => onLaunchEncounter(n)}
          onClose={() => setStudyModalOpen(false)}
        />
      )}

      {toast && (
        <div className="camp-toast" role="status" data-testid="campaign-toast">
          {toast}
        </div>
      )}
    </div>
  );
}
