import type { AtuaFaction, EngineEvent, MaramatakaPhase, MaramatakaState, MatchState } from './types';

export interface MaramatakaPhaseInfo {
  phase: MaramatakaPhase;
  alignedFaction: AtuaFaction;
  roundsPerPhase: number;
}

/**
 * 5-Phase Maramataka Lunar Cycle (Global Hourly Random Rotation — no back-to-back repeats):
 * 1. HOATA           -> Tāne-mahuta (+15% healing & Root Barrier)
 * 2. TANGAROA_A_MUA  -> Tangaroa (+10% Dodge cap 70%, +15% Frost/Ambush potency)
 * 3. TAMATEA         -> Tāwhirimātea (+15% lightning/wind skill damage)
 * 4. RAKAUNUI        -> Tūmatauenga (+10% physical ATK, +5 bonus Hero Mana on direct Hero strikes)
 * 5. WHIRO_MOON      -> Whiro (+15% Mākutu Backlash, Blight, and Drain potency)
 */
export const MARAMATAKA_CYCLE: readonly MaramatakaPhaseInfo[] = [
  { phase: 'HOATA', alignedFaction: 'TANE_MAHUTA', roundsPerPhase: 2 },
  { phase: 'TANGAROA_A_MUA', alignedFaction: 'TANGAROA', roundsPerPhase: 2 },
  { phase: 'TAMATEA', alignedFaction: 'TAWHIRIMATEA', roundsPerPhase: 2 },
  { phase: 'RAKAUNUI', alignedFaction: 'TUMATAUENGA', roundsPerPhase: 2 },
  { phase: 'WHIRO_MOON', alignedFaction: 'WHIRO', roundsPerPhase: 2 },
] as const;

export const MARAMATAKA_ROUNDS_PER_PHASE = 2;
export const MARAMATAKA_HOUR_MS = 3_600_000;

/**
 * Deterministic 32-bit integer avalanche hash (pure, zero Math.random).
 */
function hashHourBucket(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x = x ^ (x >>> 16);
  return x >>> 0;
}

/**
 * O(1) deterministic hourly random phase selector guaranteed NEVER to repeat the
 * previous hour's phase (`phase(h) !== phase(h - 1)` for every integer hour `h`).
 * - Even hour buckets pick pseudo-randomly from all 5 phases.
 * - Odd hour buckets exclude both neighboring even buckets (h - 1 and h + 1).
 */
export function getHourlyMaramatakaPhaseIndex(hourBucket: number): number {
  const h = Math.floor(hourBucket);
  const count = MARAMATAKA_CYCLE.length;
  if (((h % 2) + 2) % 2 === 0) {
    return hashHourBucket(h) % count;
  }
  const prevEven = hashHourBucket(h - 1) % count;
  const nextEven = hashHourBucket(h + 1) % count;
  const candidates: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (i !== prevEven && i !== nextEven) {
      candidates.push(i);
    }
  }
  return candidates[hashHourBucket(h) % candidates.length];
}

/**
 * Computes the global Hourly Random Maramataka state for any epoch timestamp.
 * Passing a fixed `timestampMs` keeps tests 100% deterministic.
 */
export function getHourlyMaramatakaState(
  timestampMs: number,
  phaseShift = 0
): MaramatakaState {
  const safeTs = Number.isFinite(timestampMs) ? timestampMs : 0;
  const hourBucket = Math.floor(safeTs / MARAMATAKA_HOUR_MS);
  const nextShiftTimestampMs = (hourBucket + 1) * MARAMATAKA_HOUR_MS;
  const count = MARAMATAKA_CYCLE.length;
  const baseIndex = getHourlyMaramatakaPhaseIndex(hourBucket);
  const phaseIndex = (((baseIndex + Math.trunc(phaseShift)) % count) + count) % count;
  const info = MARAMATAKA_CYCLE[phaseIndex];

  return {
    currentPhase: info.phase,
    alignedFaction: info.alignedFaction,
    roundsRemainingInPhase: 0,
    phaseIndex,
    hourBucket,
    nextShiftTimestampMs,
    rotationMode: 'HOURLY_RANDOM',
  };
}

/**
 * Legacy helper retained for existing deterministic unit tests referencing specific phases by round.
 */
export function getMaramatakaStateForRound(roundNumber: number, phaseShift = 0): MaramatakaState {
  const safeRound = Math.max(1, Math.floor(roundNumber));
  const zeroBased = safeRound - 1;
  const count = MARAMATAKA_CYCLE.length;
  const baseIndex = Math.floor(zeroBased / MARAMATAKA_ROUNDS_PER_PHASE);
  const phaseIndex = (((baseIndex + Math.floor(phaseShift)) % count) + count) % count;
  const roundsRemainingInPhase =
    MARAMATAKA_ROUNDS_PER_PHASE - (zeroBased % MARAMATAKA_ROUNDS_PER_PHASE);
  const info = MARAMATAKA_CYCLE[phaseIndex];

  return {
    currentPhase: info.phase,
    alignedFaction: info.alignedFaction,
    roundsRemainingInPhase,
    phaseIndex,
    hourBucket: 0,
    nextShiftTimestampMs: MARAMATAKA_HOUR_MS,
    rotationMode: 'HOURLY_RANDOM',
  };
}

/**
 * Maramataka now runs on global Hourly Random Rotation — combat rounds do NOT
 * auto-rotate the lunar phase mid-match (only card skills like Rona me te Marama do).
 */
export function advanceMaramatakaIfNeeded(
  _state: MatchState,
  _emitFn: (event: EngineEvent) => void
): void {
  // Intentionally a no-op during combat rounds under HOURLY_RANDOM rotation.
}

/**
 * Manually shifts the active match's local Maramataka lunar phase forward/backward by `delta`
 * phases (e.g. Rona me te Marama's ON_DEPLOY ability) without altering the global hourly clock.
 */
export function shiftMaramatakaPhase(
  state: MatchState,
  delta: number,
  emitFn: (event: EngineEvent) => void
): MaramatakaState {
  const safeDelta = Math.trunc(delta) || 1;
  const count = MARAMATAKA_CYCLE.length;
  state.maramatakaPhaseShift = (state.maramatakaPhaseShift ?? 0) + safeDelta;

  const baseState = state.maramatakaState ?? getHourlyMaramatakaState(0);
  const nextIndex = (((baseState.phaseIndex + safeDelta) % count) + count) % count;
  const info = MARAMATAKA_CYCLE[nextIndex];
  const next: MaramatakaState = {
    ...baseState,
    currentPhase: info.phase,
    alignedFaction: info.alignedFaction,
    phaseIndex: nextIndex,
    rotationMode: 'HOURLY_RANDOM',
  };
  state.maramatakaState = next;
  emitFn({
    type: 'MARAMATAKA_SHIFTED',
    payload: {
      phase: next.currentPhase,
      alignedFaction: next.alignedFaction,
      roundNumber: state.roundNumber,
    },
  });
  return next;
}

export function getMaramatakaHealBarrierMultiplier(
  state: MatchState,
  faction: AtuaFaction
): number {
  return state.maramatakaState?.currentPhase === 'HOATA' && faction === 'TANE_MAHUTA' ? 1.15 : 1.0;
}

export function getMaramatakaTangaroaDodgeBonus(
  state: MatchState,
  isTangaroaUnit: boolean
): number {
  return state.maramatakaState?.currentPhase === 'TANGAROA_A_MUA' && isTangaroaUnit ? 10 : 0;
}

export function getMaramatakaTangaroaSkillMultiplier(
  state: MatchState,
  faction: AtuaFaction
): number {
  return state.maramatakaState?.currentPhase === 'TANGAROA_A_MUA' && faction === 'TANGAROA'
    ? 1.15
    : 1.0;
}

export function getMaramatakaTawhiriSkillMultiplier(
  state: MatchState,
  faction: AtuaFaction
): number {
  return state.maramatakaState?.currentPhase === 'TAMATEA' && faction === 'TAWHIRIMATEA'
    ? 1.15
    : 1.0;
}

export function getMaramatakaTuAtkMultiplier(
  state: MatchState,
  isTumatauengaUnit: boolean
): number {
  return state.maramatakaState?.currentPhase === 'RAKAUNUI' && isTumatauengaUnit ? 1.1 : 1.0;
}

export function getMaramatakaTuHeroStrikeManaBonus(
  state: MatchState,
  isTumatauengaUnit: boolean
): number {
  return state.maramatakaState?.currentPhase === 'RAKAUNUI' && isTumatauengaUnit ? 5 : 0;
}

export function getMaramatakaWhiroPotencyMultiplier(
  state: MatchState,
  faction: AtuaFaction
): number {
  return state.maramatakaState?.currentPhase === 'WHIRO_MOON' && faction === 'WHIRO' ? 1.15 : 1.0;
}
