/**
 * LocalStorage persistence layer for custom decks, 6 unlockable Deck Tabs,
 * Layout mode preference, and Sandbox Account Level (Lv 1–100).
 * Pure serialization helpers are safe in Node/Vitest with zero DOM dependency.
 * Structured cleanly for future Supabase `player_decks` sync.
 */
import {
  DECK_TAB_UNLOCK_LEVELS,
  MAX_ACCOUNT_LEVEL,
  STAGE2_PRESET_DECKS,
  resolveValidHeroId,
  type CustomDeckTab,
  type DeckCardEntry,
} from '../engine';

export const MAX_CUSTOM_DECK_SLOTS = 5;
export const CUSTOM_DECKS_STORAGE_KEY = 'te_ao_maori_custom_decks_v1';
export const DECK_TABS_STORAGE_KEY = 'te_ao_maori_deck_tabs_v2';
export const DECK_LAYOUT_STORAGE_KEY = 'te_ao_maori_deck_layout_v1';
export const ACCOUNT_LEVEL_STORAGE_KEY = 'te_ao_maori_sandbox_account_lv_v1';
export const ACTIVE_DECK_TAB_STORAGE_KEY = 'te_ao_maori_active_deck_tab_v1';

export type DeckBuilderLayoutMode = 'VISUAL_SLOTS';

export interface SavedDeckSlot {
  id: string;
  name: string;
  heroId: string;
  heroLevel: number;
  cardIds: string[];
  updatedAt: string;
}

function clampHeroLevel(level: unknown): number {
  const num = typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1;
  return Math.max(1, Math.min(10, num));
}

function clampCardLevel(level: unknown): number {
  const num = typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1;
  return Math.max(1, Math.min(15, num));
}

function clampAccountLv(level: unknown): number {
  const num = typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 25;
  return Math.max(1, Math.min(MAX_ACCOUNT_LEVEL, num));
}

function sanitizeSlot(raw: unknown): SavedDeckSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.heroId !== 'string' || !obj.heroId.trim()) return null;
  if (!Array.isArray(obj.cardIds)) return null;

  const cardIds = obj.cardIds
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .slice(0, 10);

  const name =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim().slice(0, 36)
      : 'Custom Deck';

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim().length > 0
      ? obj.updatedAt
      : new Date().toISOString();

  return {
    id: obj.id.trim(),
    name,
    heroId: resolveValidHeroId(obj.heroId.trim()),
    heroLevel: clampHeroLevel(obj.heroLevel),
    cardIds,
    updatedAt,
  };
}

export function serializeSavedDecks(slots: readonly SavedDeckSlot[]): string {
  const normalized = slots
    .slice(0, MAX_CUSTOM_DECK_SLOTS)
    .map((slot) => ({
      id: slot.id,
      name: slot.name.trim().slice(0, 36) || 'Custom Deck',
      heroId: slot.heroId,
      heroLevel: clampHeroLevel(slot.heroLevel),
      cardIds: slot.cardIds.slice(0, 10),
      updatedAt: slot.updatedAt,
    }));
  return JSON.stringify(normalized);
}

export function deserializeSavedDecks(raw: string | null | undefined): SavedDeckSlot[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: SavedDeckSlot[] = [];
    for (const item of parsed) {
      const clean = sanitizeSlot(item);
      if (clean) {
        results.push(clean);
      }
      if (results.length >= MAX_CUSTOM_DECK_SLOTS) break;
    }
    return results;
  } catch {
    return [];
  }
}

export function upsertSavedDeck(
  existing: readonly SavedDeckSlot[],
  nextSlot: SavedDeckSlot
): SavedDeckSlot[] {
  const clean: SavedDeckSlot = {
    ...nextSlot,
    name: nextSlot.name.trim().slice(0, 36) || 'Custom Deck',
    heroLevel: clampHeroLevel(nextSlot.heroLevel),
    cardIds: nextSlot.cardIds.slice(0, 10),
    updatedAt: nextSlot.updatedAt || new Date().toISOString(),
  };

  const idx = existing.findIndex((s) => s.id === clean.id);
  if (idx >= 0) {
    const copy = [...existing];
    copy[idx] = clean;
    return copy.slice(0, MAX_CUSTOM_DECK_SLOTS);
  }
  return [clean, ...existing].slice(0, MAX_CUSTOM_DECK_SLOTS);
}

export function deleteSavedDeck(
  existing: readonly SavedDeckSlot[],
  slotId: string
): SavedDeckSlot[] {
  return existing.filter((s) => s.id !== slotId);
}

export function loadSavedDecks(): SavedDeckSlot[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    return deserializeSavedDecks(window.localStorage.getItem(CUSTOM_DECKS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveSavedDecks(slots: readonly SavedDeckSlot[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_DECKS_STORAGE_KEY, serializeSavedDecks(slots));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/* ============================================================================
   5 Unlockable Custom Deck Tabs (Lv 1, 10, 15, 20, 25) + Account Lv
   ============================================================================ */

/**
 * Starter Deck Tab (Deck 1 unlocked immediately at Account Lv 1 with BOTH starter cards).
 */
export function createStarterDeckTab(): CustomDeckTab {
  return {
    tabIndex: 0,
    unlockLevel: 1,
    name: 'Deck 1 — Starter Ngahere',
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
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultDeckTabs(): CustomDeckTab[] {
  const now = new Date().toISOString();
  return DECK_TAB_UNLOCK_LEVELS.map((unlockLevel, tabIndex) => {
    if (tabIndex === 0) {
      return createStarterDeckTab();
    }
    const preset = STAGE2_PRESET_DECKS[tabIndex] ?? STAGE2_PRESET_DECKS[0];
    return {
      tabIndex,
      unlockLevel,
      name: `Deck ${tabIndex + 1}`,
      heroId: preset.heroId,
      heroLevel: 1,
      cards: preset.cardIds.map((cardId) => ({
        cardId,
        level: 1,
        hasLv10Breakthrough: false,
        hasActive4thSkill: false,
      })),
      updatedAt: now,
    };
  });
}

function sanitizeCardEntry(raw: unknown): DeckCardEntry | null {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return { cardId: raw.trim(), level: 1, hasLv10Breakthrough: false, hasActive4thSkill: false };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.cardId !== 'string' || !obj.cardId.trim()) return null;
  return {
    cardId: obj.cardId.trim(),
    level: clampCardLevel(obj.level),
    hasLv10Breakthrough: Boolean(obj.hasLv10Breakthrough),
    hasActive4thSkill: Boolean(obj.hasActive4thSkill),
  };
}

export function serializeDeckTabs(tabs: readonly CustomDeckTab[]): string {
  const defaults = createDefaultDeckTabs();
  const normalized = DECK_TAB_UNLOCK_LEVELS.map((unlockLevel, idx) => {
    const src = tabs.find((t) => t.tabIndex === idx) ?? tabs[idx] ?? defaults[idx];
    return {
      tabIndex: idx,
      unlockLevel,
      name: src.name.trim().slice(0, 28) || `Deck ${idx + 1}`,
      heroId: src.heroId ? resolveValidHeroId(src.heroId) : null,
      heroLevel: clampHeroLevel(src.heroLevel),
      cards: src.cards.slice(0, 10).map((c) => ({
        cardId: c.cardId,
        level: clampCardLevel(c.level),
        hasLv10Breakthrough: Boolean(c.hasLv10Breakthrough),
        hasActive4thSkill: Boolean(c.hasActive4thSkill),
      })),
      updatedAt: src.updatedAt || new Date().toISOString(),
    };
  });
  return JSON.stringify(normalized);
}

export function deserializeDeckTabs(raw: string | null | undefined): CustomDeckTab[] {
  const defaults = createDefaultDeckTabs();
  if (!raw || typeof raw !== 'string') return defaults;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaults;
    return DECK_TAB_UNLOCK_LEVELS.map((unlockLevel, idx) => {
      const candidate = parsed.find(
        (item: unknown) =>
          item && typeof item === 'object' && (item as Record<string, unknown>).tabIndex === idx
      ) as Record<string, unknown> | undefined;
      if (!candidate) return defaults[idx];
      const heroId =
        candidate.heroId === null
          ? null
          : typeof candidate.heroId === 'string' && candidate.heroId.trim().length > 0
          ? resolveValidHeroId(candidate.heroId.trim())
          : defaults[idx].heroId;
      const cards = Array.isArray(candidate.cards)
        ? candidate.cards
            .map((c) => sanitizeCardEntry(c))
            .filter((c): c is DeckCardEntry => c !== null)
            .slice(0, 10)
        : defaults[idx].cards;
      return {
        tabIndex: idx,
        unlockLevel,
        name:
          typeof candidate.name === 'string' && candidate.name.trim().length > 0
            ? candidate.name.trim().slice(0, 28)
            : defaults[idx].name,
        heroId,
        heroLevel: clampHeroLevel(candidate.heroLevel),
        cards,
        updatedAt:
          typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim().length > 0
            ? candidate.updatedAt
            : defaults[idx].updatedAt,
      };
    });
  } catch {
    return defaults;
  }
}

export function loadDeckTabs(): CustomDeckTab[] {
  if (typeof window === 'undefined' || !window.localStorage) return createDefaultDeckTabs();
  try {
    return deserializeDeckTabs(window.localStorage.getItem(DECK_TABS_STORAGE_KEY));
  } catch {
    return createDefaultDeckTabs();
  }
}

export function saveDeckTabs(tabs: readonly CustomDeckTab[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DECK_TABS_STORAGE_KEY, serializeDeckTabs(tabs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadDeckLayoutMode(): DeckBuilderLayoutMode {
  return 'VISUAL_SLOTS';
}

export function saveDeckLayoutMode(_mode: DeckBuilderLayoutMode): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DECK_LAYOUT_STORAGE_KEY, 'VISUAL_SLOTS');
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadSandboxAccountLevel(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 25;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_LEVEL_STORAGE_KEY);
    if (!raw) return 25;
    return clampAccountLv(Number(raw));
  } catch {
    return 25;
  }
}

export function saveSandboxAccountLevel(level: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ACCOUNT_LEVEL_STORAGE_KEY, String(clampAccountLv(level)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveDeckTabIndex(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(ACTIVE_DECK_TAB_STORAGE_KEY);
    const n = raw ? Math.floor(Number(raw)) : 0;
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(DECK_TAB_UNLOCK_LEVELS.length - 1, n));
  } catch {
    return 0;
  }
}

export function saveActiveDeckTabIndex(index: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clamped = Math.max(0, Math.min(DECK_TAB_UNLOCK_LEVELS.length - 1, Math.floor(index)));
    window.localStorage.setItem(ACTIVE_DECK_TAB_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
