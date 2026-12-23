/**
 * Pure deterministic PRNG for /src/engine/.
 * Uses cyrb128 string hashing + mulberry32 so every draw is stateless and JSON-replayable
 * via (rngSeed, rngCursor) stored directly on MatchState.
 */

function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

function mulberry32Step(seedInt: number): number {
  let t = (seedInt + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function nextFloat(seed: string, cursor: number): { value: number; nextCursor: number } {
  const [h1] = cyrb128(`${seed}:${cursor}`);
  return {
    value: mulberry32Step(h1),
    nextCursor: cursor + 1,
  };
}

export function nextInt(
  seed: string,
  cursor: number,
  maxExclusive: number
): { value: number; nextCursor: number } {
  if (maxExclusive <= 1) {
    return { value: 0, nextCursor: cursor + 1 };
  }
  const { value, nextCursor } = nextFloat(seed, cursor);
  return {
    value: Math.floor(value * maxExclusive),
    nextCursor,
  };
}

export function shuffleDeterministic<T>(
  items: readonly T[],
  seed: string,
  cursor: number
): { items: T[]; nextCursor: number } {
  const result = items.slice();
  let currentCursor = cursor;
  for (let i = result.length - 1; i > 0; i--) {
    const roll = nextInt(seed, currentCursor, i + 1);
    currentCursor = roll.nextCursor;
    const j = roll.value;
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return { items: result, nextCursor: currentCursor };
}
