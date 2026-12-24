import { MAX_LANES, type AtuaFaction, type MatchState, type Side } from '../engine/types';

export const MIN_VISIBLE_LANES = 3;
export const MAX_BOARD_LANES = MAX_LANES; // 10

export const LANE_HALF_DEPTH = 2.52;
export const DIVIDER_GAP = 0.3;

export const CARD_WIDTH = 1.44;
export const CARD_HEIGHT = 2.016; // Exact 750:1050 ratio (1.44 * 1050 / 750 = 2.016)
export const CARD_THICKNESS = 0.05;

export const CAMERA_FOV = 40;
export const CAMERA_PITCH_FROM_VERTICAL_DEG = 24;
const PITCH_RAD = (CAMERA_PITCH_FROM_VERTICAL_DEG * Math.PI) / 180;
const COS_PITCH = Math.cos(PITCH_RAD);
const SIN_PITCH = Math.sin(PITCH_RAD);

export const MIN_CAMERA_ZOOM = 0.75;
export const MAX_CAMERA_ZOOM = 1.35;
export const DEFAULT_CAMERA_ZOOM = 1.0;
export const CAMERA_ZOOM_STEP = 0.1;

export function clampCameraZoom(zoom: number): number {
  return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, Math.round(zoom * 100) / 100));
}

export interface AdaptiveLayout {
  visibleLaneCount: number;
  laneSpacing: number;
  laneHalfWidth: number;
  cardScale: number;
  boardWidth: number;
  boardDepth: number;
  cameraPos: [number, number, number];
  cameraLookAt: [number, number, number];
  fov: number;
}

/**
 * Returns the next vacant sequential lane index for Player's "+ Deploy Drop Zone" tile,
 * or -1 if all 10 lanes are already occupied on Player's half.
 */
export function getNextPlayerDeployLaneIndex(matchState: MatchState): number {
  const existing = matchState.lanes.findIndex((l) => l.playerSide === null);
  if (existing !== -1) return existing;
  if (matchState.lanes.length < MAX_LANES) return matchState.lanes.length;
  return -1;
}

/**
 * Number of active slots centered on screen (active lanes + optional "+ Deploy Drop Zone" slot).
 * Starts at 0 active lanes (1 display slot for centering) and grows smoothly up to 10.
 */
export function computeDisplaySlotCount(
  matchState: MatchState,
  showDeploySlot = false
): number {
  let count = matchState.lanes.length;
  if (showDeploySlot) {
    const nextIdx = getNextPlayerDeployLaneIndex(matchState);
    if (nextIdx >= count && nextIdx < MAX_LANES) {
      count = nextIdx + 1;
    }
  }
  return Math.max(1, Math.min(MAX_BOARD_LANES, count));
}

/**
 * Legacy helper kept for framing & popup mapping: returns active display slot count (at least 1).
 */
export function computeVisibleLaneCount(
  matchState: MatchState,
  draggingReadyCard = false
): number {
  return computeDisplaySlotCount(matchState, draggingReadyCard);
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Aspect-aware full-viewport camera & board framing.
 * Driven by BOTH live viewport aspect ratio (width / height) and Math.max(3, displaySlotCount),
 * reserving clean horizontal safe zones (~16% left for Heroes, right margin for Graveyard pedestals)
 * so the angled 2.5D battlefield fills ~65%–68% of the stage height with zero dead voids or clipping.
 */
export function getAdaptiveLayout(
  displaySlotCount: number,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = DEFAULT_CAMERA_ZOOM
): AdaptiveLayout {
  const clamped = Math.max(1, Math.min(MAX_BOARD_LANES, displaySlotCount));
  const frameCount = Math.max(MIN_VISIBLE_LANES, clamped);
  const t = (frameCount - MIN_VISIBLE_LANES) / (MAX_BOARD_LANES - MIN_VISIBLE_LANES);

  const laneSpacing = lerpNum(2.08, 1.56, t);
  const laneHalfWidth = lerpNum(1.9, 1.42, t);
  const cardScale = lerpNum(1.14, 0.88, t);
  const boardWidth = laneSpacing * frameCount + 0.72;
  const boardDepth = LANE_HALF_DEPTH * 2 + DIVIDER_GAP + 0.7;

  const safeW = Math.max(320, viewportWidth);
  const safeH = Math.max(240, viewportHeight);
  const aspect = Math.max(0.85, safeW / safeH);
  const isCompact = safeH <= 520 || safeW <= 960;

  // Horizontal safe-zone bounds in normalized viewport space [0..1]
  const heroReservePx = isCompact ? 176 : Math.min(256, Math.max(216, safeW * 0.16));
  const uMin = Math.min(0.28, Math.max(0.16, (heroReservePx + 18) / safeW));
  const uMax = 1 - Math.max(0.02, 24 / safeW);
  const usableWidthFrac = Math.max(0.55, uMax - uMin);
  const uMid = (uMin + uMax) / 2;

  // Full 3D horizontal footprint: left carved pillar -> tightened right Deck Pile + Graveyard cluster
  const xLeft = -(boardWidth / 2 + 0.42);
  const xRight = boardWidth / 2 + 2.78;
  const worldSpanX = xRight - xLeft;
  const worldMidX = (xLeft + xRight) / 2;

  const tanHalfFov = Math.tan((CAMERA_FOV * Math.PI) / 360);

  // Vertical fit targeting ~70%–74% of arena stage height with minimal dark voids
  const projectedHeight = (boardDepth + 0.32) * COS_PITCH + 0.64 * SIN_PITCH;
  const targetVertFill = isCompact ? 0.72 : 0.74;
  const dVert = projectedHeight / (targetVertFill * 2 * tanHalfFov);

  // Tightened horizontal fit keeping right-flank pedestals >= 16px inside viewport edge
  const dHoriz = worldSpanX / (usableWidthFrac * 2 * tanHalfFov * aspect) + 0.55;
  const baseDistance = Math.max(dVert, dHoriz);
  const zoom = clampCameraZoom(cameraZoom);
  const distance = baseDistance / zoom;

  const visHeight = 2 * distance * tanHalfFov;
  const visWidth = visHeight * aspect;

  const camX = worldMidX - (uMid - 0.5) * visWidth;
  // Tuck 2.5D arena cleanly between Enemy Hand row and bottom Player Hand dock
  const bottomDockFrac = isCompact ? 0.19 : 0.185;
  const lookZ = ((bottomDockFrac / 2) * visHeight) / COS_PITCH;

  return {
    visibleLaneCount: clamped,
    laneSpacing,
    laneHalfWidth,
    cardScale,
    boardWidth,
    boardDepth,
    cameraPos: [camX, distance * COS_PITCH, lookZ + distance * SIN_PITCH],
    cameraLookAt: [camX, 0, lookZ],
    fov: CAMERA_FOV,
  };
}

export function getLaneX(laneIndex: number, displaySlotCount = 1): number {
  const { laneSpacing, visibleLaneCount: count } = getAdaptiveLayout(displaySlotCount);
  return (laneIndex - (count - 1) / 2) * laneSpacing;
}

export function getHalfZ(side: Side): number {
  return side === 'PLAYER' ? LANE_HALF_DEPTH / 2 + DIVIDER_GAP / 2 : -(LANE_HALF_DEPTH / 2 + DIVIDER_GAP / 2);
}

export function getHeroAnchor(
  side: Side,
  displaySlotCount = MIN_VISIBLE_LANES,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = DEFAULT_CAMERA_ZOOM
): [number, number, number] {
  const layout = getAdaptiveLayout(displaySlotCount, viewportWidth, viewportHeight, cameraZoom);
  const safeW = Math.max(320, viewportWidth);
  const safeH = Math.max(240, viewportHeight);
  const aspect = Math.max(0.85, safeW / safeH);
  const tanHalfFov = Math.tan((layout.fov * Math.PI) / 360);
  const distance = layout.cameraPos[1] / COS_PITCH;
  const visWidth = 2 * distance * tanHalfFov * aspect;

  const isCompact = safeH <= 520 || safeW <= 960;
  const heroEdgePx = isCompact ? 168 : Math.min(242, Math.max(204, safeW * 0.15));
  const uHero = Math.min(0.24, heroEdgePx / safeW);
  const heroWorldX = layout.cameraLookAt[0] + (uHero - 0.5) * visWidth;

  return side === 'PLAYER'
    ? [heroWorldX, 0.55, getHalfZ('PLAYER')]
    : [heroWorldX, 0.55, getHalfZ('ENEMY')];
}

export function getDeckAnchor(side: Side, displaySlotCount = MIN_VISIBLE_LANES): [number, number, number] {
  const { boardWidth } = getAdaptiveLayout(displaySlotCount);
  const innerRightX = boardWidth / 2 + 0.90;
  return side === 'PLAYER' ? [innerRightX, 0.24, getHalfZ('PLAYER')] : [innerRightX, 0.24, getHalfZ('ENEMY')];
}

export function getGraveyardAnchor(side: Side, displaySlotCount = MIN_VISIBLE_LANES): [number, number, number] {
  const { boardWidth } = getAdaptiveLayout(displaySlotCount);
  const outerRightX = boardWidth / 2 + 2.12;
  return side === 'PLAYER' ? [outerRightX, 0.24, getHalfZ('PLAYER')] : [outerRightX, 0.24, getHalfZ('ENEMY')];
}

export interface ActiveCardDraw {
  id: string;
  side: Side;
  cardId?: string;
  startedAt: number;
}

export interface ActiveWhakapapaPulse {
  id: string;
  side: Side;
  faction: AtuaFaction;
  tier: number;
  startedAt: number;
}

export interface ActiveShockwave {
  id: string;
  laneIndex: number;
  side: Side;
  faction: AtuaFaction;
  startedAt: number;
}

export interface ActiveDodgeBlur {
  id: string;
  unitInstanceId: string;
  laneIndex: number;
  side: Side;
  startedAt: number;
}

export interface ActiveTideSlide {
  id: string;
  unitInstanceId: string;
  side: Side;
  fromLaneIndex: number;
  toLaneIndex: number;
  startedAt: number;
}

export interface ActiveLightningArc {
  id: string;
  from: [number, number, number];
  targets: Array<[number, number, number]>;
  startedAt: number;
}

export interface ActiveSkyDive {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  startedAt: number;
}

export interface ActivePierceSlash {
  id: string;
  position: [number, number, number];
  startedAt: number;
}

export interface ActiveMauriOrb {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  startedAt: number;
}

export interface ActiveResurrectionRise {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  startedAt: number;
}

export interface ActiveExileBurst {
  id: string;
  position: [number, number, number];
  startedAt: number;
}

export interface ActiveAttackLunge {
  laneIndex: number;
  side: Side;
  startedAt: number;
}

export interface ActiveHookDrag {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  startedAt: number;
}

export interface ActiveHeroStrike {
  id: string;
  position: [number, number, number];
  hitIndex: number;
  totalHits: number;
  startedAt: number;
}
