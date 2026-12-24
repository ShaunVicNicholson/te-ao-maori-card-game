import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CATALOG,
  STAGE2_PRESET_DECKS,
  getAccountProgression,
  getCardDefinition,
  getEffectiveCardCost,
  getHeroDefinition,
  validateDeck,
  type AtuaFaction,
  type CardDefinition,
  type CustomDeckTab,
  type DeckCardEntry,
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
  onToggleFullscreen?: () => void;
  onChangeLang: (lang: LanguageMode) => void;
  onInspectHero: (heroId: string, level: number) => void;
  onInspectCard: (card: CardDefinition) => void;
  onLaunchBattle: (setup: CustomMatchSetup) => void;
  onClose: () => void;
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
    ...card.skills.flatMap((sk) => [sk.id, sk.name, sk.effectType, sk.trigger]),
  ];
  return haystacks.some((h) => h.toLowerCase().includes(q));
}

export function DeckBuilderScreen({
  initialSetup,
  lang,
  isFullscreen = false,
  fullscreenSupported = true,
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

  const [searchQuery, setSearchQuery] = useState('');
  const [heroFactionFilter, setHeroFactionFilter] = useState<AtuaFaction | 'ALL'>('ALL');
  const [factionFilter, setFactionFilter] = useState<AtuaFaction | 'ALL'>('ALL');
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL');
  const [waitFilter, setWaitFilter] = useState<number | 'ALL'>('ALL');
  const heroScrollRef = useRef<HTMLDivElement>(null);

  const progression = useMemo(() => getAccountProgression(accountLevel), [accountLevel]);

  // If Account Level slider drops below the active tab's unlock requirement, switch to Deck 1
  useEffect(() => {
    if (activeTabIndex >= progression.unlockedDeckTabs) {
      setActiveTabIndex(0);
    }
  }, [progression.unlockedDeckTabs, activeTabIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (renamingTab !== null) {
          setRenamingTab(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, renamingTab]);

  const activeTab = tabs[activeTabIndex] ?? tabs[0];
  const allHeroes = useMemo(() => Object.values(DEFAULT_CATALOG.heroes), []);
  const visibleHeroes = useMemo(() => {
    const base =
      heroFactionFilter === 'ALL'
        ? allHeroes
        : allHeroes.filter((h) => h.faction === heroFactionFilter);
    return base;
  }, [allHeroes, heroFactionFilter]);
  const allCards = useMemo(() => Object.values(DEFAULT_CATALOG.cards), []);

  const heroPortraitMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const hero of allHeroes) map[hero.id] = getHeroPortraitDataUrl(hero);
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
    let epic = 0;
    let multiTrait = 0;

    activeTab.cards.forEach((entry, idx) => {
      const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
      const effCost = validation.perCardEffectiveCosts[idx] ?? getEffectiveCardCost(def, entry);
      copies[entry.cardId] = (copies[entry.cardId] ?? 0) + 1;
      if (def.rarity === 5) mythic += 1;
      if (def.rarity === 4) epic += 1;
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

    grouped.sort((a, b) => a.def.waitTime - b.def.waitTime || a.effectiveCost - b.effectiveCost || a.def.name.localeCompare(b.def.name));

    const waitColumns: Record<2 | 4 | 6, typeof grouped> = {
      2: grouped.filter((g) => g.def.waitTime === 2),
      4: grouped.filter((g) => g.def.waitTime === 4),
      6: grouped.filter((g) => g.def.waitTime === 6),
    };

    return { copies, grouped, waitColumns, mythic, epic, multiTrait };
  }, [activeTab.cards, validation.perCardEffectiveCosts]);

  const filteredCards = useMemo(() => {
    return allCards.filter((card) => {
      if (factionFilter !== 'ALL' && !card.traits.includes(factionFilter)) return false;
      if (rarityFilter !== 'ALL' && card.rarity !== rarityFilter) return false;
      if (waitFilter !== 'ALL' && card.waitTime !== waitFilter) return false;
      if (!matchesSearch(card, searchQuery)) return false;
      return true;
    });
  }, [allCards, factionFilter, rarityFilter, waitFilter, searchQuery]);

  const selectedHero = getHeroDefinition(activeTab.heroId, DEFAULT_CATALOG);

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

  const handleAddOneCard = (card: CardDefinition) => {
    const cap = card.rarity === 5 ? 1 : 2;
    mutateActiveTab((tab) => {
      const current = tab.cards.filter((c) => c.cardId === card.id).length;
      if (current >= cap) return tab;
      const nextEntry: DeckCardEntry = {
        cardId: card.id,
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      };
      return { ...tab, cards: [...tab.cards, nextEntry] };
    });
  };

  const handleTileTap = (card: CardDefinition) => {
    const cap = card.rarity === 5 ? 1 : 2;
    mutateActiveTab((tab) => {
      const current = tab.cards.filter((c) => c.cardId === card.id).length;
      if (current >= cap) {
        const idx = tab.cards.map((c) => c.cardId).lastIndexOf(card.id);
        if (idx === -1) return tab;
        const next = [...tab.cards];
        next.splice(idx, 1);
        return { ...tab, cards: next };
      }
      const nextEntry: DeckCardEntry = {
        cardId: card.id,
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      };
      return { ...tab, cards: [...tab.cards, nextEntry] };
    });
  };

  // Unrestricted removal down to 0 cards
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

  const handleClearAll = () => {
    mutateActiveTab((tab) => ({ ...tab, cards: [] }));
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
  };

  const commitRename = () => {
    if (renamingTab === null) return;
    const trimmed = renameDraft.trim().slice(0, 28);
    if (trimmed.length > 0) {
      setTabs((prev) => {
        const next = prev.map((t, i) =>
          i === renamingTab ? { ...t, name: trimmed, updatedAt: new Date().toISOString() } : t
        );
        saveDeckTabs(next);
        return next;
      });
      setDirtyTabs((prev) => ({ ...prev, [renamingTab]: false }));
    }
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
    if (!validation.isBattleReady) return;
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

  const costPct = Math.min(100, (validation.totalDeckCost / Math.max(1, validation.maxDeckCost)) * 100);
  const waitTotal = Math.max(
    1,
    validation.waitCurve.wait2 + validation.waitCurve.wait4 + validation.waitCurve.wait6
  );

  const scrollHeroStrip = (dir: -1 | 1) => {
    if (!heroScrollRef.current) return;
    heroScrollRef.current.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  // Shared sub-components rendered cleanly inside each of the 3 layout modes
  const renderHeroBar = (compact = false) => (
    <div className={`db2-hero-strip db2-hero-panel ${compact ? 'is-compact' : ''}`}>
      <div className="db2-hero-meta-bar">
        <div className="db2-hero-filter-group">
          <span className="db2-hero-count-badge" data-testid="db-hero-count-badge">
            {allHeroes.length} Heroes
          </span>
          <button
            type="button"
            className={`db2-hero-fac-pill ${heroFactionFilter === 'ALL' ? 'active' : ''}`}
            data-testid="db-hero-filter-ALL"
            onPointerUp={() => setHeroFactionFilter('ALL')}
          >
            All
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
              onPointerUp={() => setHeroFactionFilter(fac)}
            >
              {FACTION_ICONS[fac]}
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
              onPointerUp={() => mutateActiveTab((tab) => ({ ...tab, heroLevel: lv }))}
            >
              Lv {lv}
            </button>
          ))}
          <span className="db2-lv-readout" data-testid="db-hero-level-readout">
            Lv {activeTab.heroLevel} / 10
          </span>
        </div>
      </div>

      <div className="db2-hero-carousel-wrap">
        <button
          type="button"
          className="db2-hero-arrow"
          data-testid="db-hero-scroll-left"
          aria-label="Scroll heroes left"
          onPointerUp={() => scrollHeroStrip(-1)}
        >
          ◀
        </button>
        <div className="db2-hero-pills db2-hero-grid" ref={heroScrollRef} data-testid="db-hero-grid">
          {visibleHeroes.map((hero) => {
            const selected = hero.id === activeTab.heroId;
            const fColor = FACTION_COLORS[hero.faction];
            return (
              <button
                key={hero.id}
                type="button"
                className={`db2-hero-chip ${selected ? 'is-selected' : ''} ${hero.starLevel === 5 ? 'is-five-star' : ''}`}
                style={
                  selected
                    ? { borderColor: fColor, boxShadow: `0 0 10px ${fColor}66` }
                    : { borderColor: `${fColor}44` }
                }
                data-testid={`db-hero-${hero.id}`}
                onPointerUp={() => mutateActiveTab((tab) => ({ ...tab, heroId: hero.id }))}
              >
                <img src={heroPortraitMap[hero.id]} alt={hero.name} draggable={false} />
                <span className="db2-hero-chip-text">
                  <span className="db2-hero-chip-name">{hero.name}</span>
                  <span className="db2-hero-chip-sub" style={{ color: fColor }}>
                    {FACTION_ICONS[hero.faction]} {hero.starLevel}★
                  </span>
                </span>
                <span
                  className="db2-hero-chip-info"
                  role="button"
                  tabIndex={-1}
                  data-testid={`db-inspect-hero-${hero.id}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onInspectHero(hero.id, selected ? activeTab.heroLevel : 1);
                  }}
                >
                  ⓘ
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="db2-hero-arrow"
          data-testid="db-hero-scroll-right"
          aria-label="Scroll heroes right"
          onPointerUp={() => scrollHeroStrip(1)}
        >
          ▶
        </button>
      </div>
    </div>
  );

  const renderSearchAndFilters = () => (
    <div className="db-filter-bar db2-filter-bar">
      <div className="db2-search-row">
        <div className="db2-search-wrap">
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
              onPointerUp={() => setSearchQuery('')}
            >
              ×
            </button>
          )}
        </div>

        <div className="db-filter-row">
          <button
            type="button"
            className={`db-filter-pill ${factionFilter === 'ALL' ? 'active' : ''}`}
            data-testid="filter-faction-ALL"
            onPointerUp={() => setFactionFilter('ALL')}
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
              onPointerUp={() => setFactionFilter(fac)}
            >
              {FACTION_ICONS[fac]} {ATUA_LABELS[fac][lang]}
            </button>
          ))}
        </div>

        <div className="db-filter-group">
          {(['ALL', 2, 3, 4, 5] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`db-filter-pill ${rarityFilter === r ? 'active' : ''}`}
              data-testid={`filter-rarity-${r}`}
              onPointerUp={() => setRarityFilter(r)}
            >
              {r === 'ALL' ? s.allRarities : `${r}★`}
            </button>
          ))}
        </div>

        <div className="db-filter-group">
          {(['ALL', 2, 4, 6] as const).map((w) => (
            <button
              key={w}
              type="button"
              className={`db-filter-pill ${waitFilter === w ? 'active' : ''}`}
              data-testid={`filter-wait-${w}`}
              onPointerUp={() => setWaitFilter(w)}
            >
              {w === 'ALL' ? s.allWaits : `W${w}`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const renderCollectionGrid = () => (
    <div className="db-card-grid db2-card-grid" data-testid="db-card-grid">
      {filteredCards.map((card) => {
        const count = deckMeta.copies[card.id] ?? 0;
        const cap = card.rarity === 5 ? 1 : 2;
        const isMulti = card.traits.length > 1;
        const primaryColor = FACTION_COLORS[card.traits[0]];
        const effCost = getEffectiveCardCost(card, { level: 1 });
        return (
          <div
            key={card.id}
            className={`db-card-tile ${count > 0 ? 'in-deck' : ''} ${count >= cap ? 'at-cap' : ''} ${isMulti ? 'is-multi' : ''}`}
            data-testid={`db-card-${card.id}`}
            style={{ borderColor: count > 0 ? primaryColor : undefined }}
            onPointerUp={() => handleTileTap(card)}
            role="button"
            tabIndex={0}
          >
            <div className="db-card-art-wrap">
              <img
                src={cardPortraitMap[card.id]}
                alt={card.name}
                className="db-card-art"
                draggable={false}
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
            <div className="db-card-body">
              <div className="db-card-name" title={card.name}>
                {lang === 'MI' ? card.reoName : card.name}
              </div>
              <div className="db-card-meta">
                <span className="db-card-stars">{'★'.repeat(card.rarity)}</span>
                {isMulti && (
                  <span
                    className={`db-multi-badge ${card.traits.length >= 5 ? 'is-five-trait' : ''}`}
                    data-testid={`db-multi-badge-${card.id}`}
                  >
                    {card.traits.length}-Trait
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
                  className={`db2-col-qty-count ${count >= cap ? 'is-full' : ''}`}
                  data-testid={`db-copies-${card.id}`}
                >
                  {count}/{cap}
                </span>
                <button
                  type="button"
                  className="db2-col-qty-btn is-plus"
                  data-testid={`db-add-${card.id}`}
                  aria-label={`Add one ${card.name}`}
                  disabled={count >= cap}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (count < cap) handleAddOneCard(card);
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
        <div className="db2-empty-search">No cards match “{searchQuery}”.</div>
      )}
    </div>
  );

  const renderValidationAndLaunch = (compact = false) => (
    <div className={`db2-val-block ${compact ? 'is-compact' : ''}`}>
      <div className="db2-val-scroll">
        <div className="db-metrics-row">
        <div className="db-metric-box">
          <span>{s.deckCountLabel}</span>
          <strong data-testid="db-deck-count">
            {validation.cardCount} / {validation.unlockedCardSlots}
          </strong>
        </div>
        <div className="db-metric-box">
          <span>{s.mauriPowerLabel}</span>
          <strong className="mauri-val" data-testid="db-mauri-power">
            {validation.mauriPowerRating.toLocaleString()}
          </strong>
        </div>
      </div>

      <div className="db-bar-block">
        <div className="db-bar-label">
          <span>{s.deckCostLabel}</span>
          <strong
            className={validation.totalDeckCost > validation.maxDeckCost ? 'is-over' : ''}
            data-testid="db-deck-cost"
          >
            {validation.totalDeckCost} / {validation.maxDeckCost}
          </strong>
        </div>
        <div className="bar-track">
          <div
            className={`bar-fill ${validation.totalDeckCost > validation.maxDeckCost ? 'cost-over' : 'mana-fill'}`}
            style={{ width: `${costPct}%` }}
          />
        </div>
      </div>

      <div className="db-cap-pills">
        <span className={`db-cap-pill ${deckMeta.mythic > 2 ? 'is-over' : ''}`}>
          5★ {deckMeta.mythic}/2
        </span>
        <span className={`db-cap-pill ${deckMeta.epic > 3 ? 'is-over' : ''}`}>
          4★ {deckMeta.epic}/3
        </span>
        <span className={`db-cap-pill ${deckMeta.multiTrait > 1 ? 'is-over' : ''}`}>
          Multi {deckMeta.multiTrait}/1
        </span>
      </div>

      <div className="db-bar-block">
        <div className="db-bar-label">
          <span>{s.waitCurveLabel}</span>
          <span className="db-wait-legend">
            W2:{validation.waitCurve.wait2} · W4:{validation.waitCurve.wait4} · W6:{validation.waitCurve.wait6}
          </span>
        </div>
        <div className="db-wait-curve-track">
          <div className="wait-seg w2" style={{ width: `${(validation.waitCurve.wait2 / waitTotal) * 100}%` }} />
          <div className="wait-seg w4" style={{ width: `${(validation.waitCurve.wait4 / waitTotal) * 100}%` }} />
          <div className="wait-seg w6" style={{ width: `${(validation.waitCurve.wait6 / waitTotal) * 100}%` }} />
        </div>
      </div>

      <div
        className={`db-validation-box ${
          !validation.isValid
            ? 'is-invalid'
            : validation.isBattleReady
            ? 'is-valid'
            : 'is-draft'
        }`}
        data-testid="db-validation-box"
      >
        {!validation.isValid ? (
          <ul>
            {validation.errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        ) : validation.isBattleReady ? (
          <span>✓ {s.validationReady}</span>
        ) : (
          <span>{s.emptyDraftHint}</span>
        )}
      </div>

      <div className="db2-presets-opp">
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
                onPointerUp={() => handleApplyPreset(preset.id)}
              >
                {FACTION_ICONS[hero.faction]}{' '}
                {preset.id === 'preset_hybrid_pouakai' ? 'Te Pouākai' : preset.name}
              </button>
            );
          })}
        </div>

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
                onPointerUp={() => setTurnOrderMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      </div>

      <button
        type="button"
        className="btn-primary db-launch-btn db2-launch-sticky"
        data-testid="launch-battle-btn"
        disabled={!validation.isBattleReady}
        onPointerUp={handleLaunch}
      >
        {s.launchBattleBtn}
      </button>
    </div>
  );

  return (
    <div
      className="deckbuilder-overlay db2-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={s.deckBuilderTitle}
      data-testid="deck-builder-screen"
    >
      {/* Top Action Header */}
      <header className="db-header db2-header">
        <div className="db-header-left">
          <h1 className="db-title">{s.deckBuilderTitle}</h1>
          <span className="db-sub-badge">
            {selectedHero.name} Lv {activeTab.heroLevel}
          </span>
        </div>

        <div className="db2-layout-switcher" role="group" aria-label="Deck builder layout">
          {(
            [
              { id: 'HORIZONTAL_STACK', label: s.layoutStack, testId: 'layout-horizontal-stack' },
              { id: 'CLASSIC_LIST', label: s.layoutList, testId: 'layout-classic-list' },
              { id: 'VISUAL_SLOTS', label: s.layoutSlots, testId: 'layout-visual-slots' },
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
            disabled={activeTab.cards.length === 0}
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

      {/* Account Level Progression Bar (Lv 1–100) + 6 Unlockable Deck Tabs */}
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
          <span className="db2-acct-stat">
            Cost {validation.totalDeckCost}/{progression.maxDeckCost}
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

      {/* Layout Mode 1: Curve Stack View */}
      {layoutMode === 'HORIZONTAL_STACK' && (
        <div className="db2-layout-horizontal">
          <section className="db-panel db2-horiz-top">
            {renderHeroBar(true)}
            {renderSearchAndFilters()}
            {renderCollectionGrid()}
          </section>

          <section className="db-panel db2-horiz-dock" data-testid="curve-stack-dock">
            <div className="db2-wait-columns">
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
                            className="db2-stack-strip"
                            data-testid={`stack-strip-${g.cardId}`}
                            style={{ borderLeftColor: FACTION_COLORS[g.def.traits[0]] }}
                            onPointerUp={() => handleRemoveCardById(g.cardId)}
                            title="Tap to remove 1 copy"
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

            <div className="db2-horiz-sidebar">{renderValidationAndLaunch(true)}</div>
          </section>
        </div>
      )}

      {/* Layout Mode 2: Compact List View (~72% / ~28%) */}
      {layoutMode === 'CLASSIC_LIST' && (
        <div className="db2-layout-classic">
          <section className="db-panel db2-classic-main">
            {renderHeroBar(true)}
            {renderSearchAndFilters()}
            {renderCollectionGrid()}
          </section>

          <section className="db-panel db2-classic-sidebar" data-testid="compact-list-sidebar">
            <div className="db-panel-head">
              <h2>
                {activeTab.name} ({validation.cardCount}/{validation.unlockedCardSlots})
              </h2>
            </div>
            <div className="db2-list-scroll">
              {deckMeta.grouped.length === 0 ? (
                <div className="db2-empty-list">{s.emptyDraftHint}</div>
              ) : (
                deckMeta.grouped.map((g) => {
                  const cap = g.def.rarity === 5 ? 1 : 2;
                  return (
                    <div
                      key={g.cardId}
                      className="db2-compact-row"
                      data-testid={`list-row-${g.cardId}`}
                      style={{ borderLeftColor: FACTION_COLORS[g.def.traits[0]] }}
                      onPointerUp={() => handleRemoveCardById(g.cardId)}
                      title="Tap row or − to remove 1 copy"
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
                          disabled={g.count >= cap}
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            if (g.count < cap) handleAddOneCard(g.def);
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
                  );
                })
              )}
            </div>
            <div className="db2-classic-footer">{renderValidationAndLaunch(true)}</div>
          </section>
        </div>
      )}

      {/* Layout Mode 3: 10-Slot Board Grid */}
      {layoutMode === 'VISUAL_SLOTS' && (
        <div className="db2-layout-slots">
          <section className="db-panel db2-slots-collection">
            {renderHeroBar(true)}
            {renderSearchAndFilters()}
            {renderCollectionGrid()}
          </section>

          <section className="db-panel db2-slots-tray" data-testid="visual-slots-tray">
            <div className="db-panel-head">
              <h2>
                10-Slot Board Tray ({validation.cardCount}/{validation.unlockedCardSlots} {s.unlockedSlots})
              </h2>
            </div>

            <div className="db2-plinth-grid">
              {Array.from({ length: 10 }).map((_, slotIdx) => {
                const isSlotUnlocked = slotIdx < progression.unlockedCardSlots;
                const entry = activeTab.cards[slotIdx];
                if (!isSlotUnlocked) {
                  return (
                    <div key={slotIdx} className="db2-plinth is-locked" data-testid={`visual-slot-${slotIdx}`}>
                      <span className="db2-plinth-lock">🔒</span>
                      <span className="db2-plinth-req">
                        {s.unlocksAtLv} {slotIdx + 1}
                      </span>
                    </div>
                  );
                }
                if (!entry) {
                  return (
                    <div key={slotIdx} className="db2-plinth is-open" data-testid={`visual-slot-${slotIdx}`}>
                      <span className="db2-plinth-num">Slot {slotIdx + 1}</span>
                      <span className="db2-plinth-empty">+</span>
                    </div>
                  );
                }
                const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
                const effCost = validation.perCardEffectiveCosts[slotIdx] ?? getEffectiveCardCost(def, entry);
                return (
                  <div
                    key={slotIdx}
                    className="db2-plinth is-filled"
                    style={{ borderColor: FACTION_COLORS[def.traits[0]] }}
                    data-testid={`visual-slot-${slotIdx}`}
                    onPointerUp={() => handleRemoveCardAtIndex(slotIdx)}
                    title="Tap slot or × to remove"
                  >
                    <img src={cardPortraitMap[def.id]} alt={def.name} draggable={false} />
                    <span className="db2-plinth-cost">{effCost}</span>
                    <button
                      type="button"
                      className="db2-plinth-remove"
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
                      className="db2-plinth-info"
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
                    <div className="db2-plinth-label">
                      <span>{lang === 'MI' ? def.reoName : def.name}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="db2-slots-footer">{renderValidationAndLaunch(true)}</div>
          </section>
        </div>
      )}
    </div>
  );
}
