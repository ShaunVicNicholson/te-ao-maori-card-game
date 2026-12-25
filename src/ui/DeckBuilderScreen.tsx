import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  DEFAULT_CATALOG,
  STAGE2_PRESET_DECKS,
  getAccountProgression,
  getCardDefinition,
  getEffectiveCardCost,
  getHeroDefinition,
  sanitizeDeckName,
  validateDeck,
  type AtuaFaction,
  type CardDefinition,
  type CustomDeckTab,
  type DeckCardEntry,
  type HeroDefinition,
  type TurnOrderMode,
} from '../engine';
import { getCardPortraitDataUrl, getHeroPortraitDataUrl } from '../scene';
import {
  loadDeckLayoutMode,
  loadDeckTabs,
  loadSandboxAccountLevel,
  saveDeckLayoutMode,
  saveDeckTabs,
  saveSandboxAccountLevel,
  type DeckBuilderLayoutMode,
} from './deckStore';
import { ATUA_LABELS, UI_STRINGS, type LanguageMode } from './i18n';
import { HeroBackdropLayer } from './HeroBackdropLayer';
import { MythicCardMedia } from './MythicCardMedia';

export interface CustomMatchSetup {
  playerHeroId: string;
  playerHeroLevel: number;
  playerCardIds: string[];
  enemyHeroId: string;
  enemyHeroLevel: number;
  enemyCardIds: string[];
  turnOrderMode?: TurnOrderMode;
}

interface DeckBuilderScreenProps {
  initialSetup: CustomMatchSetup;
  lang: LanguageMode;
  isFullscreen?: boolean;
  fullscreenSupported?: boolean;
  isInspectorOpen?: boolean;
  onToggleFullscreen?: () => void;
  onChangeLang: (lang: LanguageMode) => void;
  onInspectHero: (heroId: string, level: number) => void;
  onInspectCard: (card: CardDefinition) => void;
  onLaunchBattle: (setup: CustomMatchSetup) => void;
  onClose: () => void;
}

type DragKind = 'CARD_ADD' | 'CARD_REMOVE';
type DropZone = 'CARD_SLOTS' | 'OUTSIDE';
type CardSortMode = 'WAIT' | 'COST' | 'RARITY' | 'ATK';
type SetupPopover = 'PRESETS' | 'OPPONENT' | null;

interface DragSession {
  kind: DragKind;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  overZone: DropZone;
  card: CardDefinition;
  removeIndex?: number;
}

const FACTION_FILTER_ORDER: readonly AtuaFaction[] = [
  'TANE_MAHUTA',
  'TANGAROA',
  'TAWHIRIMATEA',
  'TUMATAUENGA',
  'WHIRO',
];

const FACTION_COLORS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#34d399',
  TANGAROA: '#22d3ee',
  TAWHIRIMATEA: '#60a5fa',
  TUMATAUENGA: '#f87171',
  WHIRO: '#c084fc',
};

const FACTION_ICONS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '🌿',
  TANGAROA: '🌊',
  TAWHIRIMATEA: '⚡',
  TUMATAUENGA: '⚔',
  WHIRO: '🌑',
};

const QUICK_ACCOUNT_LEVELS = [1, 5, 10, 25, 50, 100] as const;

function matchesSearch(card: CardDefinition, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystacks: string[] = [
    card.id,
    card.name,
    card.reoName,
    card.bio,
    card.reoBio,
    ...card.traits,
    ...card.traits.map((t) => ATUA_LABELS[t].EN),
    ...card.traits.map((t) => ATUA_LABELS[t].REO_RUA),
    ...card.skills.flatMap((sk) => [
      sk.id,
      sk.name,
      sk.description ?? '',
      sk.reoDescription ?? '',
      sk.effectType,
      sk.trigger,
    ]),
  ];
  return haystacks.some((h) => h.toLowerCase().includes(q));
}

function matchesHeroSearch(hero: HeroDefinition, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystacks: string[] = [
    hero.id,
    hero.name,
    hero.reoTitle,
    hero.faction,
    ATUA_LABELS[hero.faction].EN,
    ATUA_LABELS[hero.faction].REO_RUA,
    hero.bio,
    hero.reoBio,
    hero.activeSkill.name,
    hero.activeSkill.description ?? '',
    ...(hero.talentDetails?.flatMap((t) => [t.name, t.description]) ?? []),
  ];
  return haystacks.some((h) => h.toLowerCase().includes(q));
}

export function DeckBuilderScreen({
  initialSetup,
  lang,
  isFullscreen = false,
  fullscreenSupported = true,
  isInspectorOpen = false,
  onToggleFullscreen,
  onChangeLang,
  onInspectHero,
  onInspectCard,
  onLaunchBattle,
  onClose,
}: DeckBuilderScreenProps) {
  const s = UI_STRINGS[lang];

  const [tabs, setTabs] = useState<CustomDeckTab[]>(() => loadDeckTabs());
  const [activeTabIndex, setActiveTabIndex] = useState<number>(0);
  const [dirtyTabs, setDirtyTabs] = useState<Record<number, boolean>>({});
  const [renamingTab, setRenamingTab] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const [accountLevel, setAccountLevel] = useState<number>(() => loadSandboxAccountLevel());
  const [layoutMode, setLayoutMode] = useState<DeckBuilderLayoutMode>(() => loadDeckLayoutMode());

  const [enemyHeroId, setEnemyHeroId] = useState(initialSetup.enemyHeroId);
  const [enemyHeroLevel, setEnemyHeroLevel] = useState(initialSetup.enemyHeroLevel);
  const [turnOrderMode, setTurnOrderMode] = useState<TurnOrderMode>(
    initialSetup.turnOrderMode ?? 'RANDOM'
  );
  const [enemyDeckKey, setEnemyDeckKey] = useState<string>(() => {
    const match = STAGE2_PRESET_DECKS.find(
      (p) =>
        p.cardIds.length === initialSetup.enemyCardIds.length &&
        p.cardIds.every((id, i) => id === initialSetup.enemyCardIds[i])
    );
    return match ? `preset:${match.id}` : `preset:${STAGE2_PRESET_DECKS[1].id}`;
  });

  // Hero Selection Menu Modal state
  const [heroMenuOpen, setHeroMenuOpen] = useState(false);
  const [heroSearchQuery, setHeroSearchQuery] = useState('');
  const [heroFactionFilter, setHeroFactionFilter] = useState<AtuaFaction | 'ALL'>('ALL');
  const [heroRarityFilter, setHeroRarityFilter] = useState<'ALL' | 1 | 2 | 3 | 4 | 5>('ALL');

  // Bottom Card Conveyor filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<AtuaFaction | 'ALL' | 'MULTI'>('ALL');
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL');
  const [waitFilter, setWaitFilter] = useState<number | 'ALL'>('ALL');
  const [cardSort, setCardSort] = useState<CardSortMode>('WAIT');

  // Compact Telemetry popovers (Starter Presets / Opponent & Turn Order)
  const [openPopover, setOpenPopover] = useState<SetupPopover>(null);
  const popoverAreaRef = useRef<HTMLDivElement>(null);

  const heroScrollRef = useRef<HTMLDivElement>(null);
  const conveyorScrollRef = useRef<HTMLDivElement>(null);
  const deckRowRef = useRef<HTMLDivElement>(null);
  const cardSlotsRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(0);
  const [dragState, setDragState] = useState<DragSession | null>(null);

  const [stageMetrics, setStageMetrics] = useState({
    slotW: 142,
    slotH: 200,
    heroW: 250,
    heroH: 412,
    gap: 12,
    heroGap: 18,
    trayW: 758,
  });

  // Live ResizeObserver computing the exact maximum 5:7 card dimensions filling the upper stage
  useEffect(() => {
    const el = deckRowRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      if (width <= 0 || height <= 0) return;

      const isCompact = height < 240 || width < 900;
      const padX = isCompact ? 8 : 28;
      const padY = isCompact ? 6 : 20;
      const gap = isCompact ? 5 : 12;
      const heroGap = isCompact ? 8 : 18;
      const usableW = Math.max(200, width - padX);
      const usableH = Math.max(100, height - padY);
      const maxSlotH_fromHeight = (usableH - gap) / 2;
      const maxSlotW_fromWidth = (usableW - heroGap - 4 * gap) / 6.5;
      const minH = isCompact ? 54 : 120;
      const slotH = Math.max(
        minH,
        Math.floor(Math.min(maxSlotH_fromHeight, maxSlotW_fromWidth * (7 / 5)))
      );
      const slotW = Math.floor(slotH * (5 / 7));
      const heroH = slotH * 2 + gap;
      const heroW = Math.floor(
        Math.max(
          slotW * 1.5,
          Math.min(heroH * 0.66, usableW - 5 * slotW - 4 * gap - heroGap)
        )
      );
      const gridW = 5 * slotW + 4 * gap;
      const trayW = Math.max(gridW, Math.floor(usableW - heroW - heroGap));

      setStageMetrics((prev) =>
        prev.slotW === slotW &&
        prev.slotH === slotH &&
        prev.heroW === heroW &&
        prev.heroH === heroH &&
        prev.gap === gap &&
        prev.heroGap === heroGap &&
        prev.trayW === trayW
          ? prev
          : { slotW, slotH, heroW, heroH, gap, heroGap, trayW }
      );
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const progression = useMemo(() => getAccountProgression(accountLevel), [accountLevel]);

  // If Account Level slider drops below the active tab's unlock requirement, switch to Deck 1
  useEffect(() => {
    if (activeTabIndex >= progression.unlockedDeckTabs) {
      setActiveTabIndex(0);
    }
  }, [progression.unlockedDeckTabs, activeTabIndex]);

  // Yield Escape cleanly when EntityInspectorModal is mounted on top of Hero Menu or Deck Builder
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isInspectorOpen) return;
      if (renamingTab !== null) {
        setRenamingTab(null);
      } else if (heroMenuOpen) {
        setHeroMenuOpen(false);
      } else if (openPopover !== null) {
        setOpenPopover(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInspectorOpen, renamingTab, heroMenuOpen, openPopover, onClose]);

  // Click outside closes telemetry popovers cleanly
  useEffect(() => {
    if (!openPopover) return;
    const handleOutside = (e: PointerEvent) => {
      if (!popoverAreaRef.current) return;
      if (!popoverAreaRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [openPopover]);

  const activeTab = tabs[activeTabIndex] ?? tabs[0];
  const allHeroes = useMemo(() => Object.values(DEFAULT_CATALOG.heroes), []);
  const visibleHeroes = useMemo(() => {
    return allHeroes
      .filter((h) => (heroFactionFilter === 'ALL' ? true : h.faction === heroFactionFilter))
      .filter((h) => (heroRarityFilter === 'ALL' ? true : h.starLevel === heroRarityFilter))
      .filter((h) => matchesHeroSearch(h, heroSearchQuery))
      .sort(
        (a, b) =>
          a.starLevel - b.starLevel ||
          FACTION_FILTER_ORDER.indexOf(a.faction) - FACTION_FILTER_ORDER.indexOf(b.faction) ||
          a.name.localeCompare(b.name)
      );
  }, [allHeroes, heroFactionFilter, heroRarityFilter, heroSearchQuery]);

  const allCards = useMemo(() => Object.values(DEFAULT_CATALOG.cards), []);

  const heroPortraitMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const hero of allHeroes) {
      map[hero.id] = getHeroPortraitDataUrl(hero, { includeCaption: false });
    }
    return map;
  }, [allHeroes]);

  const cardPortraitMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const card of allCards) map[card.id] = getCardPortraitDataUrl(card);
    return map;
  }, [allCards]);

  // Pure engine validation driven strictly by Account Level & per-card effective costs
  const validation = useMemo(
    () =>
      validateDeck(activeTab.heroId, activeTab.cards, {
        accountLevel: progression.accountLevel,
        heroLevel: activeTab.heroLevel,
        catalog: DEFAULT_CATALOG,
      }),
    [activeTab.heroId, activeTab.heroLevel, activeTab.cards, progression.accountLevel]
  );

  // Display-only copy counts and grouped stacks
  const deckMeta = useMemo(() => {
    const copies: Record<string, number> = {};
    const grouped: Array<{
      cardId: string;
      def: CardDefinition;
      count: number;
      level: number;
      effectiveCost: number;
      indices: number[];
    }> = [];
    const groupMap = new Map<string, (typeof grouped)[number]>();
    let mythic = 0;
    let multiTrait = 0;

    activeTab.cards.forEach((entry, idx) => {
      const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
      const effCost = validation.perCardEffectiveCosts[idx] ?? getEffectiveCardCost(def, entry);
      copies[entry.cardId] = (copies[entry.cardId] ?? 0) + 1;
      if (def.rarity === 5) mythic += 1;
      if (def.traits.length > 1) multiTrait += 1;

      const existing = groupMap.get(entry.cardId);
      if (existing) {
        existing.count += 1;
        existing.indices.push(idx);
      } else {
        const g = {
          cardId: entry.cardId,
          def,
          count: 1,
          level: entry.level,
          effectiveCost: effCost,
          indices: [idx],
        };
        groupMap.set(entry.cardId, g);
        grouped.push(g);
      }
    });

    grouped.sort(
      (a, b) =>
        a.def.waitTime - b.def.waitTime ||
        a.effectiveCost - b.effectiveCost ||
        a.def.name.localeCompare(b.def.name)
    );

    const waitColumns: Record<2 | 4 | 6, typeof grouped> = {
      2: grouped.filter((g) => g.def.waitTime === 2),
      4: grouped.filter((g) => g.def.waitTime === 4),
      6: grouped.filter((g) => g.def.waitTime === 6),
    };

    return { copies, grouped, waitColumns, mythic, multiTrait };
  }, [activeTab.cards, validation.perCardEffectiveCosts]);

  const filteredCards = useMemo(() => {
    const filtered = allCards.filter((card) => {
      if (factionFilter === 'MULTI') {
        if (card.traits.length <= 1) return false;
      } else if (factionFilter !== 'ALL' && !card.traits.includes(factionFilter)) {
        return false;
      }
      if (rarityFilter !== 'ALL' && card.rarity !== rarityFilter) return false;
      if (waitFilter !== 'ALL' && card.waitTime !== waitFilter) return false;
      if (!matchesSearch(card, searchQuery)) return false;
      return true;
    });

    return filtered.sort((a, b) => {
      const costA = getEffectiveCardCost(a, { level: 1 });
      const costB = getEffectiveCardCost(b, { level: 1 });
      switch (cardSort) {
        case 'COST':
          return costA - costB || a.waitTime - b.waitTime || a.name.localeCompare(b.name);
        case 'RARITY':
          return b.rarity - a.rarity || a.waitTime - b.waitTime || a.name.localeCompare(b.name);
        case 'ATK':
          return b.baseAtk - a.baseAtk || b.baseHp - a.baseHp || a.name.localeCompare(b.name);
        case 'WAIT':
        default:
          return a.waitTime - b.waitTime || costA - costB || a.name.localeCompare(b.name);
      }
    });
  }, [allCards, factionFilter, rarityFilter, waitFilter, searchQuery, cardSort]);

  const selectedHero = activeTab.heroId
    ? getHeroDefinition(activeTab.heroId, DEFAULT_CATALOG)
    : null;

  const selectedEnemyHero = useMemo(
    () => getHeroDefinition(enemyHeroId, DEFAULT_CATALOG),
    [enemyHeroId]
  );

  const resolvedEnemyCards = useMemo(() => {
    if (enemyDeckKey.startsWith('tab:')) {
      const idx = Number(enemyDeckKey.slice(4));
      const tab = tabs[idx];
      if (tab && tab.cards.length >= 1) return tab.cards.map((c) => c.cardId);
    }
    const presetId = enemyDeckKey.startsWith('preset:') ? enemyDeckKey.slice(7) : enemyDeckKey;
    const preset = STAGE2_PRESET_DECKS.find((p) => p.id === presetId) ?? STAGE2_PRESET_DECKS[1];
    return [...preset.cardIds];
  }, [enemyDeckKey, tabs]);

  const mutateActiveTab = (updater: (tab: CustomDeckTab) => CustomDeckTab) => {
    setTabs((prev) =>
      prev.map((tab, idx) =>
        idx === activeTabIndex
          ? { ...updater(tab), updatedAt: new Date().toISOString() }
          : tab
      )
    );
    setDirtyTabs((prev) => ({ ...prev, [activeTabIndex]: true }));
  };

  const handleAccountLevelChange = (nextLv: number) => {
    const clamped = Math.max(1, Math.min(100, Math.floor(nextLv)));
    setAccountLevel(clamped);
    saveSandboxAccountLevel(clamped);
  };

  const handleLayoutChange = (nextMode: DeckBuilderLayoutMode) => {
    setLayoutMode(nextMode);
    saveDeckLayoutMode(nextMode);
  };

  // Space-Limit-Only: players may add any card freely (no copy, rarity, or multi-trait cap).
  const handleAddOneCard = (card: CardDefinition) => {
    mutateActiveTab((tab) => {
      const nextEntry: DeckCardEntry = {
        cardId: card.id,
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      };
      return { ...tab, cards: [...tab.cards, nextEntry] };
    });
  };

  const handleRemoveCardById = (cardId: string) => {
    mutateActiveTab((tab) => {
      const idx = tab.cards.map((c) => c.cardId).lastIndexOf(cardId);
      if (idx === -1) return tab;
      const next = [...tab.cards];
      next.splice(idx, 1);
      return { ...tab, cards: next };
    });
  };

  const handleRemoveCardAtIndex = (index: number) => {
    mutateActiveTab((tab) => {
      if (index < 0 || index >= tab.cards.length) return tab;
      const next = [...tab.cards];
      next.splice(index, 1);
      return { ...tab, cards: next };
    });
  };

  const handleUnequipHero = () => {
    mutateActiveTab((tab) => ({ ...tab, heroId: null }));
  };

  const handleEquipHero = (heroId: string) => {
    mutateActiveTab((tab) => ({ ...tab, heroId }));
    setHeroMenuOpen(false);
  };

  const handleClearAll = () => {
    mutateActiveTab((tab) => ({ ...tab, heroId: null, cards: [] }));
  };

  const handleQuickSave = () => {
    saveDeckTabs(tabs);
    setDirtyTabs((prev) => ({ ...prev, [activeTabIndex]: false }));
    setSavedToast(s.savedToast);
    window.setTimeout(() => setSavedToast(null), 1800);
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = STAGE2_PRESET_DECKS.find((p) => p.id === presetId);
    if (!preset) return;
    mutateActiveTab((tab) => ({
      ...tab,
      heroId: preset.heroId,
      cards: preset.cardIds.map((cardId) => ({
        cardId,
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      })),
    }));
    setOpenPopover(null);
  };

  const commitRename = () => {
    if (renamingTab === null) return;
    const sanitized = sanitizeDeckName(renameDraft, renamingTab);
    setTabs((prev) => {
      const next = prev.map((t, i) =>
        i === renamingTab ? { ...t, name: sanitized, updatedAt: new Date().toISOString() } : t
      );
      saveDeckTabs(next);
      return next;
    });
    setDirtyTabs((prev) => ({ ...prev, [renamingTab]: false }));
    setRenamingTab(null);
  };

  const handleEnemyHeroChange = (nextHeroId: string) => {
    setEnemyHeroId(nextHeroId);
    const matchingPreset = STAGE2_PRESET_DECKS.find((p) => p.heroId === nextHeroId);
    if (matchingPreset) {
      setEnemyDeckKey(`preset:${matchingPreset.id}`);
      return;
    }
    const heroDef = getHeroDefinition(nextHeroId, DEFAULT_CATALOG);
    const factionPreset = STAGE2_PRESET_DECKS.find(
      (p) => getHeroDefinition(p.heroId, DEFAULT_CATALOG).faction === heroDef.faction
    );
    if (factionPreset) {
      setEnemyDeckKey(`preset:${factionPreset.id}`);
    }
  };

  const handleLaunch = () => {
    if (!validation.isBattleReady || !activeTab.heroId) return;
    onLaunchBattle({
      playerHeroId: activeTab.heroId,
      playerHeroLevel: activeTab.heroLevel,
      playerCardIds: activeTab.cards.map((c) => c.cardId),
      enemyHeroId,
      enemyHeroLevel,
      enemyCardIds: resolvedEnemyCards,
      turnOrderMode,
    });
  };

  const costPct = Math.min(
    100,
    (validation.totalDeckCost / Math.max(1, validation.maxDeckCost)) * 100
  );
  const waitTotal = Math.max(
    1,
    validation.waitCurve.wait2 + validation.waitCurve.wait4 + validation.waitCurve.wait6
  );

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const hitTestZone = (clientX: number, clientY: number): DropZone => {
    const cardRect = cardSlotsRef.current?.getBoundingClientRect();
    if (
      cardRect &&
      clientX >= cardRect.left - 8 &&
      clientX <= cardRect.right + 8 &&
      clientY >= cardRect.top - 8 &&
      clientY <= cardRect.bottom + 8
    ) {
      return 'CARD_SLOTS';
    }
    return 'OUTSIDE';
  };

  const actionsRef = useRef({
    addCard: (_card: CardDefinition) => {},
    removeById: (_cardId: string) => {},
    removeAtIndex: (_idx: number) => {},
    inspectCard: onInspectCard,
  });
  actionsRef.current = {
    addCard: handleAddOneCard,
    removeById: handleRemoveCardById,
    removeAtIndex: handleRemoveCardAtIndex,
    inspectCard: onInspectCard,
  };

  useEffect(() => {
    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      clearLongPress();
      dragRef.current = null;
      setDragState(null);
      if (cancelled) return;

      if (d.active) {
        const zone = hitTestZone(e.clientX, e.clientY);
        suppressNextClickRef.current = Date.now() + 140;
        if (d.kind === 'CARD_ADD' && zone === 'CARD_SLOTS') {
          actionsRef.current.addCard(d.card);
        } else if (d.kind === 'CARD_REMOVE' && zone !== 'CARD_SLOTS') {
          if (d.removeIndex !== undefined) {
            actionsRef.current.removeAtIndex(d.removeIndex);
          } else {
            actionsRef.current.removeById(d.card.id);
          }
        }
      } else {
        if (d.kind === 'CARD_ADD') {
          actionsRef.current.addCard(d.card);
        } else if (d.kind === 'CARD_REMOVE') {
          if (d.removeIndex !== undefined) {
            actionsRef.current.removeAtIndex(d.removeIndex);
          } else {
            actionsRef.current.removeById(d.card.id);
          }
        }
      }
    };

    const handleMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const dist = Math.hypot(dx, dy);

      if (!d.active) {
        if (dist < 6) return;
        clearLongPress();
        if (d.pointerType === 'touch' && d.kind === 'CARD_ADD') {
          // Preserve horizontal swipe scrolling inside the sideways card conveyor
          if (Math.abs(dx) > Math.abs(dy) * 1.15) {
            dragRef.current = null;
            setDragState(null);
            return;
          }
          // Only lift upward drags out of the bottom conveyor on touchscreens
          if (dy > -6 || Math.abs(dy) < Math.abs(dx)) {
            dragRef.current = null;
            setDragState(null);
            return;
          }
        }
        d.active = true;
      }

      d.x = e.clientX;
      d.y = e.clientY;
      d.overZone = hitTestZone(e.clientX, e.clientY);
      setDragState({ ...d });
    };

    const handleUp = (e: PointerEvent) => finishDrag(e, false);
    const handleCancel = (e: PointerEvent) => finishDrag(e, true);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    return () => {
      clearLongPress();
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
    };
  }, []);

  const beginCardPointer = (
    e: ReactPointerEvent<HTMLElement>,
    kind: DragKind,
    card: CardDefinition,
    removeIndex?: number
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (Date.now() < suppressNextClickRef.current) return;

    clearLongPress();
    dragRef.current = {
      kind,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
      overZone: 'OUTSIDE',
      card,
      removeIndex,
    };

    if (e.pointerType === 'touch') {
      longPressTimerRef.current = window.setTimeout(() => {
        const cur = dragRef.current;
        if (cur && !cur.active && cur.pointerId === e.pointerId) {
          dragRef.current = null;
          setDragState(null);
          actionsRef.current.inspectCard(card);
        }
      }, 450);
    }
  };

  const scrollHorizontal = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1, step: number) => {
    if (!ref.current) return;
    ref.current.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const handleWheelToHorizontal = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  const isCardAddDrag = dragState?.active && dragState.kind === 'CARD_ADD';
  const isCardRemoveDrag = dragState?.active && dragState.kind === 'CARD_REMOVE';

  const cardDropClass = `${isCardAddDrag ? 'is-drop-target' : ''} ${
    isCardAddDrag && dragState?.overZone === 'CARD_SLOTS' ? 'is-drop-over' : ''
  } ${isCardRemoveDrag && dragState?.overZone !== 'CARD_SLOTS' ? 'is-remove-ready' : ''}`;

  const turnOrderShort =
    turnOrderMode === 'PLAYER_FIRST'
      ? s.turnOrderPlayerFirst
      : turnOrderMode === 'ENEMY_FIRST'
      ? s.turnOrderEnemyFirst
      : '50/50';

  const activeHeroColor = selectedHero ? FACTION_COLORS[selectedHero.faction] : '#f1c96b';

  const renderActiveHeroAnchor = () => {
    if (!selectedHero) {
      return (
        <div
          role="button"
          tabIndex={0}
          className="db3-hero-slot is-empty"
          style={{ width: `${stageMetrics.heroW}px`, height: `${stageMetrics.heroH}px` }}
          data-testid="active-hero-slot"
          data-hero-empty="true"
          onClick={() => setHeroMenuOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setHeroMenuOpen(true);
            }
          }}
          title={s.clickToSelectHero}
        >
          <span className="db3-hero-empty-crown" aria-hidden="true">👑</span>
          <span className="db3-hero-empty-eyebrow">{s.heroSlotTitle}</span>
          <strong className="db3-hero-empty-cta">{s.clickToSelectHero}</strong>
        </div>
      );
    }

    const fColor = FACTION_COLORS[selectedHero.faction];
    return (
      <div
        role="button"
        tabIndex={0}
        className="db3-hero-slot is-filled"
        style={{
          width: `${stageMetrics.heroW}px`,
          height: `${stageMetrics.heroH}px`,
          borderColor: fColor,
          boxShadow: `0 0 18px ${fColor}44, inset 0 0 22px ${fColor}1a`,
        }}
        data-testid="active-hero-slot"
        data-hero-id={selectedHero.id}
        data-hero-empty="false"
        draggable={false}
        onClick={() => setHeroMenuOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setHeroMenuOpen(true);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onInspectHero(selectedHero.id, activeTab.heroLevel);
        }}
        title={`${selectedHero.name} — ${s.clickToChangeHero} • Right-click for details`}
      >
        <div
          className="db3-hero-slot-art"
          style={{ background: `radial-gradient(circle at 50% 45%, ${fColor}28, #080b12 80%)` }}
        >
          <img src={heroPortraitMap[selectedHero.id]} alt={selectedHero.name} draggable={false} />
          <span className="db3-hero-slot-stars">{'★'.repeat(selectedHero.starLevel)}</span>
          <button
            type="button"
            className="db3-hero-slot-inspect"
            data-testid="active-hero-inspect-btn"
            aria-label={`Inspect ${selectedHero.name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onInspectHero(selectedHero.id, activeTab.heroLevel);
            }}
          >
            ⓘ
          </button>
          <button
            type="button"
            className="db3-hero-slot-unequip"
            data-testid="active-hero-unequip-btn"
            aria-label={`Unequip ${selectedHero.name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              handleUnequipHero();
            }}
          >
            ×
          </button>
        </div>

        <div className="db3-hero-slot-body">
          <div className="db3-hero-slot-title-row">
            <div className="db3-hero-slot-name">{selectedHero.name}</div>
            <span className="db3-hero-hp-pill">♥{selectedHero.baseHp}</span>
          </div>
          <div className="db3-hero-slot-reo" style={{ color: fColor }}>
            {selectedHero.reoTitle}
          </div>
          <div
            className="db3-hero-slot-lv-row"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {([1, 5, 10] as const).map((lv) => (
              <button
                key={lv}
                type="button"
                className={`db-slot-lv-btn ${activeTab.heroLevel === lv ? 'active' : ''}`}
                data-testid={`slot-hero-lv-${lv}`}
                onClick={(e) => {
                  e.stopPropagation();
                  mutateActiveTab((tab) => ({ ...tab, heroLevel: lv }));
                }}
              >
                Lv {lv}
              </button>
            ))}
          </div>
          <div className="db2-hero-wp-pips" data-testid={`active-hero-wp-${selectedHero.id}`}>
            {([2, 4, 6, 8, 10] as const).map((tier) => {
              const unlocked = selectedHero.learnedWhakapapaTiers.includes(tier);
              return (
                <span
                  key={tier}
                  className={`db2-hero-wp-pip ${unlocked ? 'is-unlocked' : 'is-locked'}`}
                  style={unlocked ? { borderColor: `${fColor}aa`, color: fColor } : undefined}
                >
                  {tier}
                </span>
              );
            })}
          </div>
          <div className="db3-hero-change-pill">{s.clickToChangeHero}</div>
        </div>
      </div>
    );
  };

  const renderSlotGridTray = () => (
    <div
      ref={cardSlotsRef}
      className={`db3-cards-stage is-slot-grid ${cardDropClass}`}
      data-testid="visual-slots-card-slots"
    >
      <div
        className="db3-slot-grid"
        style={{
          gridTemplateColumns: `repeat(5, ${stageMetrics.slotW}px)`,
          gridTemplateRows: `repeat(2, ${stageMetrics.slotH}px)`,
          gap: `${stageMetrics.gap}px`,
        }}
      >
        {Array.from({ length: 10 }).map((_, slotIdx) => {
          const isSlotUnlocked = slotIdx < progression.unlockedCardSlots;
          const entry = activeTab.cards[slotIdx];
          if (!isSlotUnlocked) {
            return (
              <div
                key={slotIdx}
                className="db3-slot-card is-locked"
                data-testid={`visual-slot-${slotIdx}`}
              >
                <span className="db2-plinth-lock">🔒</span>
                <span className="db2-plinth-req">
                  {s.unlocksAtLv} {slotIdx + 1}
                </span>
              </div>
            );
          }
          if (!entry) {
            return (
              <div
                key={slotIdx}
                className="db3-slot-card is-open"
                data-testid={`visual-slot-${slotIdx}`}
              >
                <span className="db3-slot-num">#{slotIdx + 1}</span>
                <span className="db3-slot-plus">+</span>
              </div>
            );
          }
          const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
          const effCost =
            validation.perCardEffectiveCosts[slotIdx] ?? getEffectiveCardCost(def, entry);
          const fColor = FACTION_COLORS[def.traits[0]];
          return (
            <div
              key={slotIdx}
              className={`db3-slot-card is-filled ${def.rarity === 5 ? 'is-mythic5' : ''}`}
              style={{ borderColor: fColor }}
              data-testid={`visual-slot-${slotIdx}`}
              draggable={false}
              onContextMenu={(e) => {
                e.preventDefault();
                onInspectCard(def);
              }}
              onPointerDown={(e) => beginCardPointer(e, 'CARD_REMOVE', def, slotIdx)}
              title="Drag out or tap × to remove • Right-click for details"
            >
              <div className="db3-slot-art">
                <MythicCardMedia card={def} portraitSrc={cardPortraitMap[def.id]} />
                <span className="db-card-wait">W{def.waitTime}</span>
                <span className="db3-slot-cost-badge">{effCost}</span>
                <button
                  type="button"
                  className="db3-slot-remove"
                  data-testid={`slot-remove-${slotIdx}`}
                  aria-label={`Remove ${def.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    handleRemoveCardAtIndex(slotIdx);
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  ×
                </button>
                <button
                  type="button"
                  className="db3-slot-info"
                  data-testid={`slot-inspect-${slotIdx}`}
                  aria-label={`Inspect ${def.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onInspectCard(def);
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  ⓘ
                </button>
              </div>
              <div className="db3-slot-meta">
                <div className="db3-slot-name" title={def.name}>
                  {lang === 'MI' ? def.reoName : def.name}
                </div>
                <div className="db3-slot-stats">
                  <span className="stat-atk">⚔{def.baseAtk}</span>
                  <span className="stat-hp">♥{def.baseHp}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderCurveStackTray = () => (
    <div
      ref={cardSlotsRef}
      className={`db3-cards-stage db3-curve-stage ${cardDropClass}`}
      style={{ width: `${stageMetrics.trayW}px`, height: `${stageMetrics.heroH}px` }}
      data-testid="curve-stack-card-slots"
    >
      <div className="db2-wait-columns db3-wait-columns">
        {([2, 4, 6] as const).map((wait) => {
          const col = deckMeta.waitColumns[wait];
          const colCount = col.reduce((sum, g) => sum + g.count, 0);
          return (
            <div key={wait} className="db2-wait-col">
              <div className="db2-wait-col-head">
                <span>Wait {wait}</span>
                <strong>{colCount}</strong>
              </div>
              <div className="db2-wait-stack">
                {col.length === 0 ? (
                  <div className="db2-wait-empty">—</div>
                ) : (
                  col.map((g) => (
                    <div
                      key={g.cardId}
                      className={`db2-stack-strip ${g.def.rarity === 5 ? 'is-mythic5' : ''}`}
                      data-testid={`stack-strip-${g.cardId}`}
                      style={{ borderLeftColor: FACTION_COLORS[g.def.traits[0]] }}
                      draggable={false}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onInspectCard(g.def);
                      }}
                      onPointerDown={(e) => beginCardPointer(e, 'CARD_REMOVE', g.def)}
                      title="Drag out or tap − to remove • Right-click for details"
                    >
                      <span className="db2-strip-cost">{g.effectiveCost}</span>
                      <span className="db2-strip-name">
                        {lang === 'MI' ? g.def.reoName : g.def.name}
                      </span>
                      <span className="db2-strip-qty">×{g.count}</span>
                      <button
                        type="button"
                        className="db2-qty-btn is-danger"
                        data-testid={`stack-remove-${g.cardId}`}
                        aria-label={`Remove one ${g.def.name}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => {
                          e.stopPropagation();
                          handleRemoveCardById(g.cardId);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="db2-qty-btn"
                        data-testid={`stack-inspect-${g.cardId}`}
                        aria-label={`Inspect ${g.def.name}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => {
                          e.stopPropagation();
                          onInspectCard(g.def);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        ⓘ
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderCompactListTray = () => (
    <div
      ref={cardSlotsRef}
      className={`db3-cards-stage db3-list-stage ${cardDropClass}`}
      style={{ width: `${stageMetrics.trayW}px`, height: `${stageMetrics.heroH}px` }}
      data-testid="compact-list-card-slots"
    >
      <div className="db2-list-scroll db3-list-scroll">
        {deckMeta.grouped.length === 0 ? (
          <div className="db2-empty-list">{s.emptyDraftHint}</div>
        ) : (
          deckMeta.grouped.map((g) => (
            <div
              key={g.cardId}
              className={`db2-compact-row ${g.def.rarity === 5 ? 'is-mythic5' : ''}`}
              data-testid={`list-row-${g.cardId}`}
              style={{ borderLeftColor: FACTION_COLORS[g.def.traits[0]] }}
              draggable={false}
              onContextMenu={(e) => {
                e.preventDefault();
                onInspectCard(g.def);
              }}
              onPointerDown={(e) => beginCardPointer(e, 'CARD_REMOVE', g.def)}
              title="Drag out or tap − to remove • Right-click for details"
            >
              <span className="db2-strip-wait">W{g.def.waitTime}</span>
              <span className="db2-strip-cost">{g.effectiveCost}</span>
              <span className="db2-strip-name" title={g.def.name}>
                {lang === 'MI' ? g.def.reoName : g.def.name}
              </span>
              <span className="db2-strip-lv">Lv{g.level}</span>
              <div
                className="db2-row-controls"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="db2-qty-btn is-danger"
                  data-testid={`list-remove-${g.cardId}`}
                  aria-label={`Remove one ${g.def.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    handleRemoveCardById(g.cardId);
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  −
                </button>
                <span className="db2-strip-qty">×{g.count}</span>
                <button
                  type="button"
                  className="db2-qty-btn"
                  data-testid={`list-add-${g.cardId}`}
                  aria-label={`Add one ${g.def.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    handleAddOneCard(g.def);
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  +
                </button>
                <button
                  type="button"
                  className="db2-qty-btn"
                  data-testid={`list-inspect-${g.cardId}`}
                  aria-label={`Inspect ${g.def.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onInspectCard(g.def);
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  ⓘ
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div
      className="deckbuilder-overlay db2-overlay db3-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={s.deckBuilderTitle}
      data-testid="deck-builder-screen"
    >
      {/* Full-Screen Equipped Hero Background (1★–4★ Static / 5★ Living Animated) */}
      <HeroBackdropLayer hero={selectedHero} />

      {/* Tier 1: Slim Top Utility Header */}
      <header className="db-header db2-header">
        <div className="db-header-left">
          <h1 className="db-title">{s.deckBuilderTitle}</h1>
          <span
            className="db-sub-badge"
            style={
              selectedHero
                ? { borderColor: `${activeHeroColor}88`, color: '#fff6de' }
                : undefined
            }
            data-testid="db-header-hero-status"
          >
            {selectedHero
              ? `${selectedHero.name} Lv ${activeTab.heroLevel}`
              : s.noHeroSlotted}
          </span>
        </div>

        <div className="db2-layout-switcher" role="group" aria-label="Deck builder layout">
          {(
            [
              { id: 'VISUAL_SLOTS', label: s.layoutSlots, testId: 'layout-visual-slots' },
              { id: 'HORIZONTAL_STACK', label: s.layoutStack, testId: 'layout-horizontal-stack' },
              { id: 'CLASSIC_LIST', label: s.layoutList, testId: 'layout-classic-list' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`db2-layout-btn ${layoutMode === m.id ? 'active' : ''}`}
              data-testid={m.testId}
              onPointerUp={() => handleLayoutChange(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="db-header-right">
          <button
            type="button"
            className="db2-action-btn is-danger"
            data-testid="db-clear-btn"
            disabled={activeTab.cards.length === 0 && activeTab.heroId === null}
            onPointerUp={handleClearAll}
          >
            {s.clearAll}
          </button>

          <button
            type="button"
            className="db2-action-btn is-save"
            data-testid="quick-save-btn"
            onPointerUp={handleQuickSave}
          >
            {dirtyTabs[activeTabIndex] && (
              <span className="db2-dirty-dot" title={s.unsavedChanges} />
            )}
            {s.quickSave}
          </button>

          {savedToast && (
            <span className="db2-saved-toast" data-testid="quick-save-toast">
              ✓ {savedToast}
            </span>
          )}

          {fullscreenSupported && onToggleFullscreen && (
            <button
              type="button"
              className={`toggle-pill ${isFullscreen ? 'active' : ''}`}
              data-testid="db-fullscreen-toggle-btn"
              onPointerUp={onToggleFullscreen}
              title={isFullscreen ? s.exitFullscreen : s.fullscreen}
            >
              {isFullscreen ? '⤡' : '⛶'}
            </button>
          )}

          <div className="lang-group" role="group" aria-label="Language mode">
            {(['EN', 'REO_RUA', 'MI'] as const).map((code) => (
              <button
                key={code}
                type="button"
                className={`lang-btn ${lang === code ? 'active' : ''}`}
                onPointerUp={() => onChangeLang(code)}
                data-testid={`db-lang-${code}`}
              >
                {code === 'EN' ? 'EN' : code === 'REO_RUA' ? 'Reo Rua' : 'Te Reo'}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="toggle-pill"
            data-testid="db-close-btn"
            onPointerUp={onClose}
          >
            ← {s.backToBattleBtn}
          </button>
        </div>
      </header>

      {/* Tier 1b: Slim Deck Tabs (1–6) + Account Level (Lv 1–100) Row */}
      <div className="db2-sub-bar">
        <div className="db2-tabs-strip" role="tablist" aria-label="Custom deck tabs">
          {tabs.map((tab, idx) => {
            const isUnlocked = idx < progression.unlockedDeckTabs;
            const isActive = idx === activeTabIndex;
            const isDirty = Boolean(dirtyTabs[idx]);
            return (
              <div
                key={tab.tabIndex}
                className={`db2-tab ${isActive ? 'is-active' : ''} ${!isUnlocked ? 'is-locked' : ''}`}
                data-testid={`deck-tab-${idx}`}
                title={!isUnlocked ? `${s.unlocksAtLv} ${tab.unlockLevel}` : tab.name}
                onPointerUp={() => {
                  if (!isUnlocked) return;
                  setActiveTabIndex(idx);
                }}
              >
                {!isUnlocked ? (
                  <span className="db2-tab-locked-text">
                    🔒 {s.unlocksAtLv} {tab.unlockLevel}
                  </span>
                ) : renamingTab === idx ? (
                  <input
                    type="text"
                    className="db2-tab-rename-input"
                    value={renameDraft}
                    autoFocus
                    maxLength={28}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setRenamingTab(null);
                    }}
                    onPointerUp={(e) => e.stopPropagation()}
                  />
                ) : (
                  <>
                    <span className="db2-tab-name">
                      {isDirty && <span className="db2-dirty-dot" />}
                      {tab.name}
                    </span>
                    <button
                      type="button"
                      className="db2-tab-edit"
                      aria-label={`Rename ${tab.name}`}
                      data-testid={`rename-tab-${idx}`}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        setRenamingTab(idx);
                        setRenameDraft(tab.name);
                      }}
                    >
                      ✎
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="db2-acct-bar">
          <span className="db2-acct-badge" data-testid="account-level-badge">
            {s.accountLevel} <strong>{progression.accountLevel}</strong>
          </span>
          <span className="db2-acct-stat" data-testid="unlocked-slots-badge">
            {s.unlockedSlots} {progression.unlockedCardSlots}/10
          </span>
          <input
            type="range"
            className="db2-acct-slider"
            min={1}
            max={100}
            value={accountLevel}
            onChange={(e) => handleAccountLevelChange(Number(e.target.value))}
            data-testid="account-level-slider"
            aria-label="Sandbox Account Level"
          />
          <div className="db2-acct-jumps">
            {QUICK_ACCOUNT_LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                className={`db2-jump-btn ${accountLevel === lv ? 'active' : ''}`}
                data-testid={`acct-lv-${lv}`}
                onPointerUp={() => handleAccountLevelChange(lv)}
              >
                {lv}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tier 2: Upper Main Stage — Active Deck Only (1 Hero Slot + 10 Card Slots) */}
      <main className="db3-stage" data-testid="db-active-deck-stage">
        <div className="db3-deck-row" ref={deckRowRef}>
          <div
            className="db3-stage-row-inner"
            data-testid="db-stage-frame"
            style={{ gap: `${stageMetrics.heroGap}px` }}
          >
            {renderActiveHeroAnchor()}
            {layoutMode === 'VISUAL_SLOTS' && renderSlotGridTray()}
            {layoutMode === 'HORIZONTAL_STACK' && renderCurveStackTray()}
            {layoutMode === 'CLASSIC_LIST' && renderCompactListTray()}
          </div>
        </div>

        {/* Compact Deck Telemetry & Match Setup Strip */}
        <div
          className="db3-telemetry-bar"
          ref={popoverAreaRef}
          style={{
            maxWidth: `${Math.max(
              960,
              stageMetrics.heroW + stageMetrics.heroGap + 5 * stageMetrics.slotW + 4 * stageMetrics.gap
            )}px`,
          }}
        >
          <div className="db3-tel-chip">
            <span>{s.deckCountLabel}</span>
            <strong data-testid="db-deck-count">
              {validation.cardCount} / {validation.unlockedCardSlots}
            </strong>
          </div>

          <div className="db3-tel-meter">
            <div className="db3-tel-meter-top">
              <span>{s.deckCostLabel}</span>
              <strong
                className={validation.totalDeckCost > validation.maxDeckCost ? 'is-over' : ''}
                data-testid="db-deck-cost"
              >
                {validation.totalDeckCost} / {validation.maxDeckCost}
              </strong>
            </div>
            <div className="bar-track db3-bar-track">
              <div
                className={`bar-fill ${
                  validation.totalDeckCost > validation.maxDeckCost ? 'cost-over' : 'mana-fill'
                }`}
                style={{ width: `${costPct}%` }}
              />
            </div>
          </div>

          <div className="db3-tel-chip">
            <span>{s.mauriPowerLabel}</span>
            <strong className="mauri-val" data-testid="db-mauri-power">
              {validation.mauriPowerRating.toLocaleString()}
            </strong>
          </div>

          <div className="db3-tel-meter db3-tel-wait">
            <div className="db3-tel-meter-top">
              <span>{s.waitCurveLabel}</span>
              <span className="db-wait-legend">
                W2:{validation.waitCurve.wait2} · W4:{validation.waitCurve.wait4} · W6:
                {validation.waitCurve.wait6}
              </span>
            </div>
            <div className="db-wait-curve-track">
              <div
                className="wait-seg w2"
                style={{ width: `${(validation.waitCurve.wait2 / waitTotal) * 100}%` }}
              />
              <div
                className="wait-seg w4"
                style={{ width: `${(validation.waitCurve.wait4 / waitTotal) * 100}%` }}
              />
              <div
                className="wait-seg w6"
                style={{ width: `${(validation.waitCurve.wait6 / waitTotal) * 100}%` }}
              />
            </div>
          </div>

          {/* Starter Presets Popover Trigger */}
          <div className="db3-popover-anchor">
            <button
              type="button"
              className={`db3-setup-btn ${openPopover === 'PRESETS' ? 'active' : ''}`}
              data-testid="db-presets-toggle"
              onClick={() => setOpenPopover((p) => (p === 'PRESETS' ? null : 'PRESETS'))}
            >
              ✦ {s.presetsBtn} ▾
            </button>
            {openPopover === 'PRESETS' && (
              <div className="db3-popover db3-presets-popover" role="menu">
                <div className="db3-popover-title">{s.presetsLabel}</div>
                <div className="db-preset-grid">
                  {STAGE2_PRESET_DECKS.map((preset) => {
                    const hero = getHeroDefinition(preset.heroId, DEFAULT_CATALOG);
                    const col = FACTION_COLORS[hero.faction];
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className="db-preset-btn"
                        data-testid={`db-preset-${preset.id}`}
                        style={{ borderColor: `${col}88` }}
                        onClick={() => handleApplyPreset(preset.id)}
                      >
                        {FACTION_ICONS[hero.faction]}{' '}
                        {preset.id === 'preset_hybrid_pouakai' ? 'Te Pouākai' : preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Opponent & Turn Order Popover Trigger */}
          <div className="db3-popover-anchor">
            <button
              type="button"
              className={`db3-setup-btn ${openPopover === 'OPPONENT' ? 'active' : ''}`}
              data-testid="db-opponent-toggle"
              onClick={() => setOpenPopover((p) => (p === 'OPPONENT' ? null : 'OPPONENT'))}
            >
              {FACTION_ICONS[selectedEnemyHero.faction]} vs {selectedEnemyHero.name} ·{' '}
              {turnOrderShort} ▾
            </button>
            {openPopover === 'OPPONENT' && (
              <div className="db3-popover db3-opponent-popover" role="dialog" aria-label={s.matchSetupBtn}>
                <div className="db3-popover-title">{s.matchSetupBtn}</div>
                <div className="db-opp-grid">
                  <select
                    className="preset-select"
                    value={enemyHeroId}
                    onChange={(e) => handleEnemyHeroChange(e.target.value)}
                    data-testid="db-enemy-hero-select"
                    aria-label="Opponent hero"
                  >
                    {allHeroes.map((h) => (
                      <option key={h.id} value={h.id}>
                        {FACTION_ICONS[h.faction]} vs {h.name} ({h.starLevel}★)
                      </option>
                    ))}
                  </select>
                  <div className="db-opp-lv-row">
                    <select
                      className="preset-select"
                      value={enemyDeckKey}
                      onChange={(e) => setEnemyDeckKey(e.target.value)}
                      data-testid="db-enemy-deck-select"
                      aria-label="Opponent deck"
                    >
                      {STAGE2_PRESET_DECKS.map((p) => (
                        <option key={p.id} value={`preset:${p.id}`}>
                          {p.name}
                        </option>
                      ))}
                      {tabs
                        .filter((t, i) => i < progression.unlockedDeckTabs && t.cards.length >= 1)
                        .map((t) => (
                          <option key={t.tabIndex} value={`tab:${t.tabIndex}`}>
                            ★ {t.name}
                          </option>
                        ))}
                    </select>
                    <select
                      className="preset-select db-opp-lv"
                      value={enemyHeroLevel}
                      onChange={(e) => setEnemyHeroLevel(Number(e.target.value))}
                      data-testid="db-enemy-level-select"
                      aria-label="Opponent hero level"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((lv) => (
                        <option key={lv} value={lv}>
                          Lv {lv}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="db2-turn-order-row" role="group" aria-label={s.turnOrderLabel}>
                    <span className="db2-to-label">{s.turnOrderLabel}:</span>
                    {(
                      [
                        { id: 'RANDOM', label: s.turnOrderRandom },
                        { id: 'PLAYER_FIRST', label: s.turnOrderPlayerFirst },
                        { id: 'ENEMY_FIRST', label: s.turnOrderEnemyFirst },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`db2-to-btn ${turnOrderMode === opt.id ? 'active' : ''}`}
                        data-testid={`turn-order-${opt.id}`}
                        onClick={() => setTurnOrderMode(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Validation Status Pill */}
          <div
            className={`db3-val-pill ${
              !validation.hasHero || !validation.isValid
                ? 'is-invalid'
                : validation.isBattleReady
                ? 'is-valid'
                : 'is-draft'
            }`}
            data-testid="db-validation-box"
            title={validation.errors.join(' • ')}
          >
            {!validation.hasHero
              ? s.slotHeroAndCardPrompt
              : !validation.isValid
              ? validation.errors[0]
              : validation.isBattleReady
              ? `✓ ${s.validationReady}`
              : s.emptyDraftHint}
          </div>

          {/* Launch Battle */}
          <button
            type="button"
            className="btn-primary db3-launch-btn"
            data-testid="launch-battle-btn"
            disabled={!validation.isBattleReady}
            onPointerUp={handleLaunch}
          >
            {s.launchBattleBtn}
          </button>
        </div>
      </main>

      {/* Tier 3: Bottom Full-Width Sideways Scrolling Card Conveyor (All 88 Cards) */}
      <section className="db3-conveyor-dock" data-testid="db-card-conveyor-dock">
        <div className="db3-conveyor-toolbar">
          <div className="db2-search-wrap db3-search-wrap">
            <span className="db2-search-icon" aria-hidden="true">⌕</span>
            <input
              type="text"
              className="db2-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={s.searchPlaceholder}
              data-testid="collection-search-input"
              aria-label="Search cards"
            />
            {searchQuery && (
              <button
                type="button"
                className="db2-search-clear"
                data-testid="collection-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
              >
                ×
              </button>
            )}
          </div>

          <div className="db3-filter-cluster">
            <button
              type="button"
              className={`db-filter-pill ${factionFilter === 'ALL' ? 'active' : ''}`}
              data-testid="filter-faction-ALL"
              onClick={() => setFactionFilter('ALL')}
            >
              {s.allFactions}
            </button>
            {FACTION_FILTER_ORDER.map((fac) => (
              <button
                key={fac}
                type="button"
                className={`db-filter-pill ${factionFilter === fac ? 'active' : ''}`}
                data-testid={`filter-faction-${fac}`}
                style={
                  factionFilter === fac
                    ? { borderColor: FACTION_COLORS[fac], color: FACTION_COLORS[fac] }
                    : undefined
                }
                title={ATUA_LABELS[fac][lang]}
                onClick={() => setFactionFilter(fac)}
              >
                {FACTION_ICONS[fac]} {ATUA_LABELS[fac][lang]}
              </button>
            ))}
            <button
              type="button"
              className={`db-filter-pill is-multi ${factionFilter === 'MULTI' ? 'active' : ''}`}
              data-testid="filter-faction-MULTI"
              onClick={() => setFactionFilter('MULTI')}
            >
              ✦ {lang === 'MI' ? 'Maha' : 'Multi-Trait'}
            </button>
          </div>

          <div className="db3-filter-cluster">
            {(['ALL', 2, 3, 4, 5] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`db-filter-pill ${rarityFilter === r ? 'active' : ''}`}
                data-testid={`filter-rarity-${r}`}
                onClick={() => setRarityFilter(r)}
              >
                {r === 'ALL' ? s.allRarities : `${r}★`}
              </button>
            ))}
          </div>

          <div className="db3-filter-cluster">
            {(['ALL', 2, 4, 6] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={`db-filter-pill ${waitFilter === w ? 'active' : ''}`}
                data-testid={`filter-wait-${w}`}
                onClick={() => setWaitFilter(w)}
              >
                {w === 'ALL' ? s.allFactions : `W${w}`}
              </button>
            ))}
          </div>

          <div className="db3-filter-cluster db3-sort-cluster">
            <span className="db3-sort-label">{s.sortLabel}:</span>
            {(
              [
                { id: 'WAIT', label: s.sortWait },
                { id: 'COST', label: s.sortCost },
                { id: 'RARITY', label: s.sortRarity },
                { id: 'ATK', label: s.sortAtk },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`db-filter-pill db3-sort-pill ${cardSort === opt.id ? 'active' : ''}`}
                data-testid={`sort-cards-${opt.id}`}
                onClick={() => setCardSort(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="db3-toolbar-right">
            <span className="db2-hero-count-badge" data-testid="db-filtered-card-count">
              {filteredCards.length} Cards
            </span>
          </div>
        </div>

        <div className="db3-conveyor-rail">
          <button
            type="button"
            className="db3-rail-arrow"
            data-testid="conveyor-scroll-left"
            aria-label="Scroll cards left"
            onClick={() => scrollHorizontal(conveyorScrollRef, -1, 560)}
          >
            ‹
          </button>

          <div
            className="db3-conveyor-strip"
            ref={conveyorScrollRef}
            data-testid="db-card-grid"
            onWheel={handleWheelToHorizontal}
          >
          {filteredCards.map((card) => {
            const count = deckMeta.copies[card.id] ?? 0;
            const isMulti = card.traits.length > 1;
            const primaryColor = FACTION_COLORS[card.traits[0]];
            const effCost = getEffectiveCardCost(card, { level: 1 });
            return (
              <div
                key={card.id}
                className={`db-card-tile db3-conveyor-card ${count > 0 ? 'in-deck' : ''} ${
                  isMulti ? 'is-multi' : ''
                } ${card.rarity === 5 ? 'is-mythic5' : ''}`}
                data-testid={`db-card-${card.id}`}
                style={{ borderColor: count > 0 ? primaryColor : `${primaryColor}66` }}
                draggable={false}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onInspectCard(card);
                }}
                onPointerDown={(e) => beginCardPointer(e, 'CARD_ADD', card)}
                title={`${card.name} — ${s.dragUpHint}`}
                role="button"
                tabIndex={0}
              >
                <div className="db3-conveyor-art">
                  <MythicCardMedia
                    card={card}
                    portraitSrc={cardPortraitMap[card.id]}
                    className="db-card-art"
                    scrollRoot={conveyorScrollRef.current}
                  />
                  <span className="db-card-wait">W{card.waitTime}</span>
                  <span className="db-card-cost" title="Effective Deck Cost">
                    {effCost}
                  </span>
                  <button
                    type="button"
                    className="db-card-info"
                    data-testid={`db-inspect-card-${card.id}`}
                    aria-label={`Inspect ${card.name}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      onInspectCard(card);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    ⓘ
                  </button>
                </div>

                <div className="db3-conveyor-body">
                  <div className="db3-conveyor-name" title={card.name}>
                    {lang === 'MI' ? card.reoName : card.name}
                  </div>
                  <div className="db-card-meta">
                    <span className="db-card-stars">{'★'.repeat(card.rarity)}</span>
                    {isMulti && (
                      <span
                        className={`db-multi-badge ${card.traits.length >= 5 ? 'is-five-trait' : ''}`}
                        data-testid={`db-multi-badge-${card.id}`}
                      >
                        {card.traits.length}T
                      </span>
                    )}
                  </div>
                  {isMulti && (
                    <div className="db2-trait-crest-row" data-testid={`db-trait-badges-${card.id}`}>
                      {card.traits.map((t) => (
                        <span
                          key={t}
                          className="db2-trait-crest-pip"
                          style={{ borderColor: FACTION_COLORS[t], color: FACTION_COLORS[t] }}
                          title={ATUA_LABELS[t][lang]}
                        >
                          {FACTION_ICONS[t]}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="db-card-stats">
                    <span className="stat-atk">⚔{card.baseAtk}</span>
                    <span className="stat-hp">♥{card.baseHp}</span>
                  </div>
                  <div
                    className="db2-col-qty-bar"
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={`db2-col-qty-btn is-minus ${count > 0 ? 'is-enabled' : ''}`}
                      data-testid={`db-remove-${card.id}`}
                      aria-label={`Remove one ${card.name}`}
                      disabled={count === 0}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        if (count > 0) handleRemoveCardById(card.id);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      −
                    </button>
                    <span
                      className={`db2-col-qty-count ${count > 0 ? 'is-in-deck' : ''}`}
                      data-testid={`db-copies-${card.id}`}
                    >
                      {count > 0 ? `×${count}` : '0'}
                    </span>
                    <button
                      type="button"
                      className="db2-col-qty-btn is-plus"
                      data-testid={`db-add-${card.id}`}
                      aria-label={`Add one ${card.name}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        handleAddOneCard(card);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {filteredCards.length === 0 && (
            <div className="db2-empty-search db3-empty-conveyor">
              No cards match “{searchQuery}”.
            </div>
          )}
          </div>

          <button
            type="button"
            className="db3-rail-arrow"
            data-testid="conveyor-scroll-right"
            aria-label="Scroll cards right"
            onClick={() => scrollHorizontal(conveyorScrollRef, 1, 560)}
          >
            ›
          </button>
        </div>
      </section>

      {/* Click-Hero Selection Menu Modal (All 25 Heroes — z-index: 100, below EntityInspectorModal z-index: 110) */}
      {heroMenuOpen && (
        <div
          className="db3-hero-menu-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={s.selectHeroTitle}
          data-testid="hero-selection-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHeroMenuOpen(false);
          }}
        >
          <div className="db3-hero-menu-modal">
            <div className="db3-hero-menu-head">
              <div className="db3-hero-menu-title-wrap">
                <h2>{s.selectHeroTitle}</h2>
                <span className="db2-hero-count-badge" data-testid="db-hero-count-badge">
                  {visibleHeroes.length} / {allHeroes.length} Heroes
                </span>
                <span className="db2-control-hint">{s.heroMenuHint}</span>
              </div>
              <button
                type="button"
                className="db3-hero-menu-close"
                data-testid="hero-menu-close-btn"
                aria-label="Close hero selection"
                onClick={() => setHeroMenuOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="db3-hero-menu-toolbar">
              <div className="db2-search-wrap db3-hero-search">
                <span className="db2-search-icon" aria-hidden="true">⌕</span>
                <input
                  type="text"
                  className="db2-search-input"
                  value={heroSearchQuery}
                  onChange={(e) => setHeroSearchQuery(e.target.value)}
                  placeholder={s.heroSearchPlaceholder}
                  data-testid="hero-menu-search-input"
                  aria-label="Search heroes"
                />
                {heroSearchQuery && (
                  <button
                    type="button"
                    className="db2-search-clear"
                    aria-label="Clear hero search"
                    onClick={() => setHeroSearchQuery('')}
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="db3-filter-cluster">
                <button
                  type="button"
                  className={`db2-hero-fac-pill ${heroFactionFilter === 'ALL' ? 'active' : ''}`}
                  data-testid="db-hero-filter-ALL"
                  onClick={() => setHeroFactionFilter('ALL')}
                >
                  {s.allFactions}
                </button>
                {FACTION_FILTER_ORDER.map((fac) => (
                  <button
                    key={fac}
                    type="button"
                    className={`db2-hero-fac-pill ${heroFactionFilter === fac ? 'active' : ''}`}
                    data-testid={`db-hero-filter-${fac}`}
                    style={
                      heroFactionFilter === fac
                        ? { borderColor: FACTION_COLORS[fac], color: FACTION_COLORS[fac] }
                        : undefined
                    }
                    title={ATUA_LABELS[fac][lang]}
                    onClick={() => setHeroFactionFilter(fac)}
                  >
                    {FACTION_ICONS[fac]} {ATUA_LABELS[fac][lang]}
                  </button>
                ))}
              </div>

              <div className="db3-filter-cluster" role="group" aria-label="Hero star filter">
                {(['ALL', 1, 2, 3, 4, 5] as const).map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`db2-hero-fac-pill db2-hero-star-pill ${
                      heroRarityFilter === star ? 'active' : ''
                    }`}
                    data-testid={`db-hero-rarity-${star}`}
                    onClick={() => setHeroRarityFilter(star)}
                  >
                    {star === 'ALL' ? 'All ★' : `${star}★`}
                  </button>
                ))}
              </div>

              <div className="db2-hero-lv-group">
                <span>{s.heroLevelLabel}</span>
                {([1, 5, 10] as const).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    className={`db-lv-chip ${activeTab.heroLevel === lv ? 'active' : ''}`}
                    data-testid={`hero-level-${lv}`}
                    onClick={() => mutateActiveTab((tab) => ({ ...tab, heroLevel: lv }))}
                  >
                    Lv {lv}
                  </button>
                ))}
              </div>

              <div className="db3-toolbar-right">
                <button
                  type="button"
                  className="db3-scroll-btn"
                  data-testid="db-hero-scroll-left"
                  aria-label="Scroll heroes left"
                  onClick={() => scrollHorizontal(heroScrollRef, -1, 460)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="db3-scroll-btn"
                  data-testid="db-hero-scroll-right"
                  aria-label="Scroll heroes right"
                  onClick={() => scrollHorizontal(heroScrollRef, 1, 460)}
                >
                  ›
                </button>
              </div>
            </div>

            <div
              className="db3-hero-menu-strip"
              ref={heroScrollRef}
              data-testid="db-hero-grid"
              onWheel={handleWheelToHorizontal}
            >
              {visibleHeroes.map((hero) => {
                const isEquipped = hero.id === activeTab.heroId;
                const fColor = FACTION_COLORS[hero.faction];
                return (
                  <div
                    key={hero.id}
                    role="button"
                    tabIndex={0}
                    draggable={false}
                    className={`db3-hero-menu-card ${isEquipped ? 'is-equipped' : ''} ${
                      hero.starLevel === 5 ? 'is-five-star' : ''
                    }`}
                    style={
                      isEquipped
                        ? { borderColor: fColor, boxShadow: `0 0 22px ${fColor}77` }
                        : { borderColor: `${fColor}66` }
                    }
                    data-testid={`db-hero-${hero.id}`}
                    onClick={() => handleEquipHero(hero.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleEquipHero(hero.id);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onInspectHero(hero.id, activeTab.heroLevel);
                    }}
                    title={`${hero.name} — ${s.heroMenuHint}`}
                  >
                    <div
                      className="db3-hero-menu-art"
                      style={{
                        background: `radial-gradient(circle at 50% 35%, ${fColor}26, #080b12 78%)`,
                      }}
                    >
                      <img src={heroPortraitMap[hero.id]} alt={hero.name} draggable={false} />
                      <span className="db3-hero-slot-stars">{'★'.repeat(hero.starLevel)}</span>
                      <span className="db3-hero-slot-hp">♥{hero.baseHp}</span>
                      {isEquipped && (
                        <span
                          className="db3-equipped-badge"
                          data-testid="hero-equipped-badge"
                          style={{ borderColor: fColor, color: fColor }}
                        >
                          ✓ {s.equippedBadge}
                        </span>
                      )}
                      <button
                        type="button"
                        className="db3-hero-menu-info"
                        data-testid={`db-inspect-hero-${hero.id}`}
                        aria-label={`Inspect ${hero.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectHero(hero.id, activeTab.heroLevel);
                        }}
                      >
                        ⓘ
                      </button>
                    </div>
                    <div className="db3-hero-menu-body">
                      <div className="db3-hero-menu-name">{hero.name}</div>
                      <div className="db3-hero-menu-reo" style={{ color: fColor }}>
                        {FACTION_ICONS[hero.faction]} {hero.reoTitle}
                      </div>
                      <div className="db3-hero-menu-skill" title={hero.activeSkill.name}>
                        ⚡ {hero.activeSkill.name}
                      </div>
                      <div className="db2-hero-wp-pips" data-testid={`db-hero-wp-${hero.id}`}>
                        {([2, 4, 6, 8, 10] as const).map((tier) => {
                          const unlocked = hero.learnedWhakapapaTiers.includes(tier);
                          return (
                            <span
                              key={tier}
                              className={`db2-hero-wp-pip ${unlocked ? 'is-unlocked' : 'is-locked'}`}
                              style={
                                unlocked ? { borderColor: `${fColor}aa`, color: fColor } : undefined
                              }
                            >
                              {tier}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
              {visibleHeroes.length === 0 && (
                <div className="db2-empty-search db3-empty-conveyor">
                  No heroes match “{heroSearchQuery}”.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Left-Click Hold & Drag Ghost Preview (Card Add / Remove) */}
      {dragState?.active && (
        <div
          className={`db2-drag-ghost ${
            dragState.kind === 'CARD_REMOVE'
              ? dragState.overZone !== 'CARD_SLOTS'
                ? 'is-remove'
                : ''
              : dragState.overZone === 'CARD_SLOTS'
              ? 'is-ready-drop'
              : ''
          }`}
          data-testid="db-drag-ghost"
          style={{
            left: dragState.x,
            top: dragState.y,
            borderColor: FACTION_COLORS[dragState.card.traits[0]],
          }}
        >
          <img src={cardPortraitMap[dragState.card.id]} alt="" draggable={false} />
          <div className="db2-drag-ghost-meta">
            <strong>{lang === 'MI' ? dragState.card.reoName : dragState.card.name}</strong>
            <span>
              {dragState.kind === 'CARD_REMOVE' ? `− ${s.dropToRemove}` : `+ ${s.dropToAdd}`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
