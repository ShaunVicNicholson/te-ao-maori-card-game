import type { AtuaFaction, EngineEvent, MaramatakaPhase, MaramatakaState, MatchState } from './types';

export interface MaramatakaPhaseInfo {
  phase: MaramatakaPhase;
  alignedFaction: AtuaFaction;
  roundsPerPhase: number;
}

/**
 * Deterministic 5-phase Maramataka Lunar Turn Cycle rotating every 2 full rounds (4 alternating turns):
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
  };
}

/**
 * Advances `state.maramatakaState` deterministically from `state.roundNumber` (plus any manual
 * `state.maramatakaPhaseShift` from cards like Rona me te Marama) and emits
 * `MARAMATAKA_SHIFTED` whenever the cycle transitions into a new lunar phase.
 */
export function advanceMaramatakaIfNeeded(
  state: MatchState,
  emitFn: (event: EngineEvent) => void
): void {
  if (!state.maramatakaState) return;
  const next = getMaramatakaStateForRound(state.roundNumber, state.maramatakaPhaseShift ?? 0);
  const phaseChanged = next.phaseIndex !== state.maramatakaState.phaseIndex;
  state.maramatakaState = next;
  if (phaseChanged) {
    emitFn({
      type: 'MARAMATAKA_SHIFTED',
      payload: {
        phase: next.currentPhase,
        alignedFaction: next.alignedFaction,
        roundNumber: state.roundNumber,
      },
    });
  }
}

/**
 * Manually shifts the active Maramataka lunar phase forward/backward by `delta` phases
 * (e.g. Rona me te Marama's ON_DEPLOY ability) and emits `MARAMATAKA_SHIFTED`.
 */
export function shiftMaramatakaPhase(
  state: MatchState,
  delta: number,
  emitFn: (event: EngineEvent) => void
): MaramatakaState {
  const safeDelta = Math.trunc(delta) || 1;
  state.maramatakaPhaseShift = (state.maramatakaPhaseShift ?? 0) + safeDelta;
  const next = getMaramatakaStateForRound(state.roundNumber, state.maramatakaPhaseShift);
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
