import { MAX_LANES, type AtuaFaction, type MatchState, type Side } from '../engine/types';

export const MIN_VISIBLE_LANES = 3;
export const MAX_BOARD_LANES = MAX_LANES; // 10

export const FIXED_VISIBLE_WINDOW_LANES = 5;
export const FIXED_LANE_SPACING = 2.46;
export const FIXED_LANE_HALF_WIDTH = 2.24;
export const FIXED_CARD_SCALE = 1.4;
export const FIXED_WINDOW_CLIP_HALF_W = 6.55;

export const LANE_HALF_DEPTH = 3.08;
export const DIVIDER_GAP = 0.82;

export const CARD_WIDTH = 1.44;
export const CARD_HEIGHT = 2.016; // Exact 750:1050 ratio (1.44 * 1050 / 750 = 2.016)
export const CARD_THICKNESS = 0.05;

// Single shared dimension constants driving BOTH Enemy (-Z) and Player (+Z) rows identically
export const LANE_PITCH_X = FIXED_LANE_SPACING; // 2.46
export const LANE_TILE_W = FIXED_LANE_HALF_WIDTH; // 2.24
export const LANE_TILE_H = LANE_HALF_DEPTH; // 3.08
export const COMBAT_CARD_W = CARD_WIDTH * FIXED_CARD_SCALE; // 2.016
export const COMBAT_CARD_H = CARD_HEIGHT * FIXED_CARD_SCALE; // 2.8224
export const NEON_BAR_W = LANE_TILE_W * 0.94; // 2.1056
export const NEON_BAR_H = 0.11;
export const NEON_BAR_DEPTH = 0.014;
export const NEON_BAR_Z_OFFSET = 0.17; // Symmetric +/-0.17 around z = 0 inside DIVIDER_GAP = 0.82
export const ORTHO_CAMERA_DIST = 26;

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

export interface StageVerticalInsets {
  topInset: number;
  bottomInset: number;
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
  cameraX: number;
  orthoZoom: number;
  enemyRowScale: number;
  enemyHalfZ: number;
  playerHalfZ: number;
  fov: number;
  viewOffsetY: number;
  playableHeight: number;
  playableMidY: number;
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

export function getMaxLaneWindowStart(displaySlotCount: number): number {
  return Math.max(0, Math.min(MAX_BOARD_LANES, displaySlotCount) - FIXED_VISIBLE_WINDOW_LANES);
}

export function clampLaneWindowStart(windowStart: number, displaySlotCount: number): number {
  return Math.max(0, Math.min(getMaxLaneWindowStart(displaySlotCount), Math.round(windowStart)));
}

export function computeCamLockWindowStart(activeLaneIndex: number, displaySlotCount: number): number {
  return clampLaneWindowStart(activeLaneIndex - 2, displaySlotCount);
}

/**
 * Extra horizontal breathing room between the rightmost lane and the right-flank
 * Deck/Graveyard pedestals when 6–10 lanes are active (zero change for 1–5 lanes).
 */
export function getExtraRightClearance(displaySlotCount: number): number {
  const clamped = Math.max(1, Math.min(MAX_BOARD_LANES, displaySlotCount));
  if (clamped <= 5) return 0;
  return lerpNum(0.55, 1.15, (clamped - 6) / 4);
}

/**
 * Pitched 2.5D Orthographic Camera layout centered on playableMidY.
 * Enemy (-Z) and Player (+Z) rows share EXACT 1:1 identical geometry (enemyRowScale = 1),
 * exact 1:1 screen-space pixel size, and dead-straight vertical column alignment across 1–10 lanes.
 */
export function getAdaptiveLayout(
  displaySlotCount: number,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = DEFAULT_CAMERA_ZOOM,
  stageInsets?: StageVerticalInsets
): AdaptiveLayout {
  const clamped = Math.max(1, Math.min(MAX_BOARD_LANES, displaySlotCount));

  const laneSpacing = LANE_PITCH_X;
  const laneHalfWidth = LANE_TILE_W;
  const cardScale = FIXED_CARD_SCALE;
  const boardWidth = LANE_PITCH_X * FIXED_VISIBLE_WINDOW_LANES + 0.44;
  const boardDepth = LANE_TILE_H * 2 + DIVIDER_GAP + 0.48;

  const safeW = Math.max(320, viewportWidth);
  const safeH = Math.max(240, viewportHeight);
  const isCompact = safeH <= 460 || safeW <= 920;

  // Live playable-area vertical centering inside the arena canvas (zero top-heavy drift)
  const topInset = stageInsets?.topInset ?? (isCompact ? 70 : 148);
  const bottomInset = stageInsets?.bottomInset ?? (isCompact ? 70 : 148);
  const playableHeight = Math.max(160, safeH - topInset - bottomInset);
  const playableMidY = topInset + playableHeight / 2;
  const verticalShiftPx = playableMidY - safeH / 2;
  // Negative viewOffsetY shifts world origin z=0 downward onto playableMidY when bottom dock > top bar
  const viewOffsetY = -verticalShiftPx;

  // Horizontal safe-zone bounds in normalized viewport space [0..1]
  // Reserve ~20%–21% on the left flank so full-height 50/50 Hero boxes never overlap Lane 1
  const heroColWidthPx = isCompact
    ? Math.min(182, Math.max(154, safeW * 0.2))
    : Math.min(310, Math.max(210, safeW * 0.19));
  const heroPadLeftPx = isCompact ? 8 : 14;
  const uMin = Math.min(0.28, Math.max(0.2, (heroPadLeftPx + heroColWidthPx + 20) / safeW));
  const uMax = isCompact ? 1 - Math.max(0.03, 18 / safeW) : Math.min(0.93, 1 - Math.max(0.06, 96 / safeW));
  const usableWidthPx = Math.max(safeW * 0.52, (uMax - uMin) * safeW);
  const uMid = (uMin + uMax) / 2;

  // Constant horizontal footprint for the fixed 5-lane window across the reclaimed OPEN right flank
  const xLeft = -(boardWidth / 2 + 0.42);
  const xRight = boardWidth / 2 + 0.42;
  const worldSpanX = xRight - xLeft;
  const worldMidX = (xLeft + xRight) / 2;

  // Pitched 2.5D orthographic pixels-per-world-unit (zero shrinking when activeLaneCount > 5)
  const projectedHeight = (boardDepth + 0.24) * COS_PITCH + 0.48 * SIN_PITCH;
  const targetPlayableVertFill = isCompact ? 0.86 : 0.84;
  const ppuVert = (playableHeight * targetPlayableVertFill) / projectedHeight;
  const ppuHoriz = usableWidthPx / worldSpanX;
  const basePixelsPerUnit = Math.min(ppuVert, ppuHoriz);
  const orthoZoom = basePixelsPerUnit * clampCameraZoom(cameraZoom);

  const visWidth = safeW / orthoZoom;
  const camX = worldMidX - (uMid - 0.5) * visWidth;
  // Center camera's principal ray strictly on z = 0 (the kōwhaiwhai horizon line)
  const lookZ = 0;

  // Strict 1:1 symmetric geometry between Enemy (-Z) and Player (+Z) rows
  const halfZ = LANE_TILE_H / 2 + DIVIDER_GAP / 2;
  const playerHalfZ = halfZ;
  const enemyHalfZ = -halfZ;

  return {
    visibleLaneCount: clamped,
    laneSpacing,
    laneHalfWidth,
    cardScale,
    boardWidth,
    boardDepth,
    cameraPos: [camX, ORTHO_CAMERA_DIST * COS_PITCH, lookZ + ORTHO_CAMERA_DIST * SIN_PITCH],
    cameraLookAt: [camX, 0, lookZ],
    cameraX: camX,
    orthoZoom,
    enemyRowScale: 1,
    enemyHalfZ,
    playerHalfZ,
    fov: CAMERA_FOV,
    viewOffsetY,
    playableHeight,
    playableMidY,
  };
}

export function getLaneX(laneIndex: number, displaySlotCount = 1, laneWindowStart = 0): number {
  const clamped = Math.max(1, Math.min(MAX_BOARD_LANES, displaySlotCount));
  if (clamped <= FIXED_VISIBLE_WINDOW_LANES) {
    return (laneIndex - (clamped - 1) / 2) * FIXED_LANE_SPACING;
  }
  const winStart = clampLaneWindowStart(laneWindowStart, clamped);
  return (laneIndex - (winStart + 2)) * FIXED_LANE_SPACING;
}

export function getHalfZ(side: Side): number {
  return side === 'PLAYER' ? LANE_HALF_DEPTH / 2 + DIVIDER_GAP / 2 : -(LANE_HALF_DEPTH / 2 + DIVIDER_GAP / 2);
}

/**
 * Under the pitched 2.5D orthographic camera, Enemy (-Z) and Player (+Z) lanes share
 * exact 1:1 world and screen X coordinates with zero perspective flaring.
 */
export function getEnemyPerspectiveX(
  laneX: number,
  _cameraX = 0,
  _enemyRowScale = 1
): number {
  return laneX;
}

export function getSideLaneX(
  laneIndex: number,
  _side: Side,
  displaySlotCount = 1,
  laneWindowStart = 0,
  _layout?: Pick<AdaptiveLayout, 'cameraX' | 'enemyRowScale'>
): number {
  return getLaneX(laneIndex, displaySlotCount, laneWindowStart);
}

export function getSideHalfZ(
  side: Side,
  layout?: Pick<AdaptiveLayout, 'playerHalfZ' | 'enemyHalfZ'>
): number {
  if (!layout) return getHalfZ(side);
  return side === 'PLAYER' ? layout.playerHalfZ : layout.enemyHalfZ;
}

export function getHeroAnchor(
  side: Side,
  displaySlotCount = MIN_VISIBLE_LANES,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = DEFAULT_CAMERA_ZOOM,
  stageInsets?: StageVerticalInsets
): [number, number, number] {
  const layout = getAdaptiveLayout(displaySlotCount, viewportWidth, viewportHeight, cameraZoom, stageInsets);
  const safeW = Math.max(320, viewportWidth);
  const safeH = Math.max(240, viewportHeight);
  const visWidth = safeW / layout.orthoZoom;

  const isCompact = safeH <= 460 || safeW <= 920;
  const heroColWidthPx = isCompact
    ? Math.min(182, Math.max(154, safeW * 0.2))
    : Math.min(310, Math.max(210, safeW * 0.19));
  const heroPadLeftPx = isCompact ? 8 : 14;
  const heroEdgePx = heroPadLeftPx + heroColWidthPx;
  const uHero = Math.min(0.26, heroEdgePx / safeW);
  const heroWorldX = layout.cameraLookAt[0] + (uHero - 0.5) * visWidth;

  return side === 'PLAYER'
    ? [heroWorldX, 0.55, getHalfZ('PLAYER')]
    : [heroWorldX, 0.55, getHalfZ('ENEMY')];
}

/**
 * Relocated VFX anchor for the mirrored 5-Slot Hand Dock flanking Deck piles:
 * - Left edge of Bottom Player Hand Dock (`TE PŪRANGA`)
 * - Left edge of Top Enemy Hand Dock (`PŪRANGA HOARIRI`)
 */
export function getDeckAnchor(side: Side, _displaySlotCount = MIN_VISIBLE_LANES): [number, number, number] {
  return side === 'PLAYER' ? [-3.95, 0.35, 4.75] : [-3.95, 0.35, -4.75];
}

/**
 * Relocated VFX anchor for a target slot (0..4) inside the mirrored Top/Bottom 5-Slot Hand Dock.
 */
export function getHandSlotAnchor(side: Side, handIndex = 0): [number, number, number] {
  const clamped = Math.max(0, Math.min(4, handIndex));
  const x = (clamped - 2) * 1.18;
  return side === 'PLAYER' ? [x, 0.35, 4.75] : [x, 0.35, -4.75];
}

/**
 * Relocated VFX anchor for the mirrored 5-Slot Hand Dock flanking Graveyard piles:
 * - Right edge of Bottom Player Hand Dock (`TE PŌ • PILE`)
 * - Right edge of Top Enemy Hand Dock (`RAROHENGA`)
 */
export function getGraveyardAnchor(side: Side, _displaySlotCount = MIN_VISIBLE_LANES): [number, number, number] {
  return side === 'PLAYER' ? [3.95, 0.35, 4.75] : [3.95, 0.35, -4.75];
}

export interface RealmSurgeEvent {
  startedAt: number;
  tier: number;
  kind: 'WHAKAPAPA' | 'HERO_SKILL';
}

export interface ActiveCardDraw {
  id: string;
  side: Side;
  ownerHeroFaction: AtuaFaction;
  handIndex?: number;
  cardId?: string;
  startedAt: number;
}

export interface ActiveCardSentToDeck {
  id: string;
  side: Side;
  ownerHeroFaction: AtuaFaction;
  cardId: string;
  fromZone: 'BATTLEFIELD' | 'HAND' | 'GRAVEYARD';
  fromIndex: number;
  position: 'TOP' | 'BOTTOM';
  startedAt: number;
}

export interface ActiveCardDiscarded {
  id: string;
  side: Side;
  ownerHeroFaction: AtuaFaction;
  cardId: string;
  handIndex: number;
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
