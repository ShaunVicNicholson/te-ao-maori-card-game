import { DEFAULT_CATALOG } from './catalog';
import { validateDeck } from './deckValidation';
import type {
  CardCatalog,
  CardDefinition,
  DeckValidationResult,
  HeroDefinition,
} from './types';

export const DECK_CODE_PREFIX = 'KAITIAKI-V1-';
const DECK_CODE_VERSION = 1;

export interface DeckSharePayload {
  heroId: string;
  heroLevel: number;
  cardIds: string[];
}

export type DeckCodeCatalogInput =
  | CardCatalog
  | { cards: readonly CardDefinition[]; heroes: readonly HeroDefinition[] };

export type DecodeDeckCodeResult =
  | { ok: true; deck: DeckSharePayload; validation: DeckValidationResult }
  | {
      ok: false;
      error: string;
      deck?: DeckSharePayload;
      validation?: DeckValidationResult;
    };

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(bytes: readonly number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    if (has1) out += B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)];
    if (has2) out += B64_ALPHABET[b2 & 63];
  }
  return out;
}

function fromBase64Url(str: string): number[] | null {
  if (!str || !/^[A-Za-z0-9\-_]+$/.test(str)) return null;
  if (str.length % 4 === 1) return null;
  const out: number[] = [];
  for (let i = 0; i < str.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(str[i]);
    const c1 = B64_ALPHABET.indexOf(str[i + 1]);
    if (c0 < 0 || c1 < 0) return null;
    out.push((c0 << 2) | (c1 >> 4));
    if (i + 2 < str.length) {
      const c2 = B64_ALPHABET.indexOf(str[i + 2]);
      if (c2 < 0) return null;
      out.push(((c1 & 15) << 4) | (c2 >> 2));
      if (i + 3 < str.length) {
        const c3 = B64_ALPHABET.indexOf(str[i + 3]);
        if (c3 < 0) return null;
        out.push(((c2 & 3) << 6) | c3);
      }
    }
  }
  return out;
}

/**
 * Deterministic 32-bit FNV-1a checksum encoded as 6 uppercase hex characters.
 * Pure TypeScript — zero DOM, Node, or WebCrypto dependencies.
 */
function computeChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
}

function normalizeCatalog(input: DeckCodeCatalogInput): {
  cardsList: CardDefinition[];
  heroesList: HeroDefinition[];
  cardCatalog: CardCatalog;
} {
  if (Array.isArray(input.cards) && Array.isArray(input.heroes)) {
    const cardsList = [...input.cards].sort((a, b) => a.id.localeCompare(b.id));
    const heroesList = [...input.heroes].sort((a, b) => a.id.localeCompare(b.id));
    const cardsMap: Record<string, CardDefinition> = {};
    const heroesMap: Record<string, HeroDefinition> = {};
    for (const c of cardsList) cardsMap[c.id] = c;
    for (const h of heroesList) heroesMap[h.id] = h;
    return { cardsList, heroesList, cardCatalog: { cards: cardsMap, heroes: heroesMap } };
  }

  const rec = input as CardCatalog;
  const cardsList = Object.values(rec.cards).sort((a, b) => a.id.localeCompare(b.id));
  const heroesList = Object.values(rec.heroes).sort((a, b) => a.id.localeCompare(b.id));
  return { cardsList, heroesList, cardCatalog: rec };
}

/**
 * Encodes a Hero, Hero Level (1..10), and 1..10 Creature card IDs into a compact,
 * checksum-validated shareable code (`KAITIAKI-V1-<payload>-<6HEX>`).
 */
export function encodeDeckCode(
  deck: DeckSharePayload,
  catalog: DeckCodeCatalogInput = DEFAULT_CATALOG
): string {
  const { cardsList, heroesList } = normalizeCatalog(catalog);
  const heroIndex = heroesList.findIndex((h) => h.id === deck.heroId);
  if (heroIndex < 0) {
    throw new Error(`Unknown hero id for deck code: "${deck.heroId}".`);
  }
  if (!Array.isArray(deck.cardIds) || deck.cardIds.length < 1 || deck.cardIds.length > 10) {
    throw new Error('Deck share code requires between 1 and 10 creature cards.');
  }
  const heroLevel = Math.max(1, Math.min(10, Math.floor(deck.heroLevel || 1)));
  const cardIndices: number[] = [];
  for (const cid of deck.cardIds) {
    const idx = cardsList.findIndex((c) => c.id === cid);
    if (idx < 0) {
      throw new Error(`Unknown card id for deck code: "${cid}".`);
    }
    cardIndices.push(idx);
  }

  const bytes: number[] = [
    DECK_CODE_VERSION,
    heroIndex & 0xff,
    heroLevel & 0xff,
    cardIndices.length & 0xff,
  ];
  for (const idx of cardIndices) {
    bytes.push((idx >> 8) & 0xff, idx & 0xff);
  }

  const payload = toBase64Url(bytes);
  const stem = `${DECK_CODE_PREFIX}${payload}`;
  const checksum = computeChecksum(stem);
  return `${stem}-${checksum}`;
}

/**
 * Decodes, checksum-verifies, and validates a `KAITIAKI-V1-...` share code
 * against the supplied catalog and Account Level / Deck Space limits.
 */
export function decodeDeckCode(
  rawCode: string,
  catalog: DeckCodeCatalogInput = DEFAULT_CATALOG,
  options?: { accountLevel?: number; maxDeckCost?: number }
): DecodeDeckCodeResult {
  if (typeof rawCode !== 'string') {
    return { ok: false, error: 'Deck code must be a string.' };
  }
  const cleaned = rawCode.trim();
  if (!cleaned.startsWith(DECK_CODE_PREFIX)) {
    return { ok: false, error: 'Invalid deck code prefix (expected KAITIAKI-V1-...).' };
  }
  const body = cleaned.slice(DECK_CODE_PREFIX.length);
  const dashIdx = body.lastIndexOf('-');
  if (dashIdx <= 0) {
    return { ok: false, error: 'Malformed deck code: missing checksum.' };
  }
  const payload = body.slice(0, dashIdx);
  const checksum = body.slice(dashIdx + 1).toUpperCase();
  const expectedChecksum = computeChecksum(`${DECK_CODE_PREFIX}${payload}`);
  if (checksum !== expectedChecksum) {
    return { ok: false, error: 'Deck code checksum mismatch — code may be corrupted or edited.' };
  }

  const bytes = fromBase64Url(payload);
  if (!bytes || bytes.length < 6) {
    return { ok: false, error: 'Corrupted deck code payload.' };
  }

  const [version, heroIndex, heroLevel, cardCount] = bytes;
  if (version !== DECK_CODE_VERSION) {
    return { ok: false, error: `Unsupported deck code version: ${version}.` };
  }
  if (cardCount < 1 || cardCount > 10) {
    return { ok: false, error: `Invalid card count (${cardCount}) in deck code.` };
  }
  const expectedLen = 4 + cardCount * 2;
  if (bytes.length !== expectedLen) {
    return { ok: false, error: 'Deck code length does not match encoded card count.' };
  }
  if (heroLevel < 1 || heroLevel > 10) {
    return { ok: false, error: `Invalid Hero level (${heroLevel}) in deck code.` };
  }

  const { cardsList, heroesList, cardCatalog } = normalizeCatalog(catalog);
  const hero = heroesList[heroIndex];
  if (!hero) {
    return { ok: false, error: `Unknown Hero index (${heroIndex}) in deck code.` };
  }

  const cardIds: string[] = [];
  for (let i = 0; i < cardCount; i += 1) {
    const hi = bytes[4 + i * 2];
    const lo = bytes[5 + i * 2];
    const idx = (hi << 8) | lo;
    const card = cardsList[idx];
    if (!card) {
      return { ok: false, error: `Unknown card index (${idx}) in deck code.` };
    }
    cardIds.push(card.id);
  }

  const deck: DeckSharePayload = { heroId: hero.id, heroLevel, cardIds };
  const validation = validateDeck(hero.id, cardIds, {
    catalog: cardCatalog,
    heroLevel,
    accountLevel: options?.accountLevel ?? 100,
    maxDeckCost: options?.maxDeckCost,
  });

  if (!validation.isBattleReady) {
    return {
      ok: false,
      error: validation.errors.join(' ') || 'Deck is not battle-ready for your Account Level.',
      deck,
      validation,
    };
  }

  return { ok: true, deck, validation };
}
