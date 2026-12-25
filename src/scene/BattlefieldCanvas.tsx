import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from '../engine/catalog';
import {
  getBoardFramingMetrics,
  getUnitActiveTraits,
  isSecondaryTraitActive,
} from '../engine/combatMath';
import type { CardDefinition, KillBorderTier, LaneUnit, MatchState, Side } from '../engine/types';
import { BattleVfx } from './BattleVfx';
import {
  COMBAT_CARD_H,
  COMBAT_CARD_W,
  DEFAULT_CAMERA_ZOOM,
  FIXED_VISIBLE_WINDOW_LANES,
  FIXED_WINDOW_CLIP_HALF_W,
  NEON_BAR_H,
  NEON_BAR_W,
  NEON_BAR_Z_OFFSET,
  clampCameraZoom,
  computeDisplaySlotCount,
  getAdaptiveLayout,
  getLaneX,
  getSideHalfZ,
  getSideLaneX,
  type ActiveAttackLunge,
  type ActiveCardDiscarded,
  type ActiveCardDraw,
  type ActiveCardSentToDeck,
  type ActiveDodgeBlur,
  type ActiveExileBurst,
  type ActiveHeroStrike,
  type ActiveHookDrag,
  type ActiveLightningArc,
  type ActiveMauriOrb,
  type ActivePierceSlash,
  type ActiveResurrectionRise,
  type ActiveShockwave,
  type ActiveSkyDive,
  type ActiveTideSlide,
  type ActiveWhakapapaPulse,
  type AdaptiveLayout,
  type RealmSurgeEvent,
  type StageVerticalInsets,
} from './boardLayout';
import { CardMesh3D } from './CardMesh3D';
import { getAtuaShaderColor } from './shaders';
import { WharenuiBoard } from './WharenuiBoard';

interface BattlefieldCanvasProps {
  matchState: MatchState;
  mokoPreview: boolean;
  draggingReadyCard: boolean;
  cameraZoom?: number;
  stageInsets?: StageVerticalInsets;
  laneWindowStart?: number;
  onStepLaneWindow?: (delta: number) => void;
  onChangeCameraZoom?: (nextZoom: number) => void;
  shockwaves: ActiveShockwave[];
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  cardDraws?: ActiveCardDraw[];
  sentToDecks?: ActiveCardSentToDeck[];
  discardedCards?: ActiveCardDiscarded[];
  whakapapaPulses?: ActiveWhakapapaPulse[];
  hookDrags?: ActiveHookDrag[];
  heroStrikes?: ActiveHeroStrike[];
  dodgeBlurs?: ActiveDodgeBlur[];
  tideSlides?: ActiveTideSlide[];
  lightningArcs?: ActiveLightningArc[];
  skyDives?: ActiveSkyDive[];
  pierceSlashes?: ActivePierceSlash[];
  lunges: ActiveAttackLunge[];
  cardKillBorders?: Record<string, KillBorderTier>;
  activeCombatLane: number | null;
  playerDeckLabel?: string;
  enemyDeckLabel?: string;
  playerRealmSurge?: RealmSurgeEvent | null;
  enemyRealmSurge?: RealmSurgeEvent | null;
  sealFlashSide?: Side | null;
  sealFlashTimestamp?: number;
  onSelectUnit?: (unit: LaneUnit, card: CardDefinition) => void;
  onOpenGraveyard?: (side: Side) => void;
}

function applyOrthoCamera(
  cam: THREE.Camera,
  w: number,
  h: number,
  offsetY: number,
  zoom: number
) {
  if (!(cam instanceof THREE.OrthographicCamera)) return;
  cam.left = -w / 2;
  cam.right = w / 2;
  cam.top = h / 2;
  cam.bottom = -h / 2;
  cam.zoom = zoom;
  cam.setViewOffset(w, h, 0, offsetY, w, h);
  cam.updateProjectionMatrix();
}

function projectRectScreenMetrics(
  camera: THREE.Camera,
  viewportW: number,
  viewportH: number,
  center: THREE.Vector3,
  width: number,
  height: number,
  rotX: number
) {
  const hw = width / 2;
  const hh = height / 2;
  const euler = new THREE.Euler(rotX, 0, 0);
  const corners = [
    new THREE.Vector3(-hw, -hh, 0),
    new THREE.Vector3(hw, -hh, 0),
    new THREE.Vector3(hw, hh, 0),
    new THREE.Vector3(-hw, hh, 0),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    c.applyEuler(euler).add(center).project(camera);
    const sx = (c.x * 0.5 + 0.5) * viewportW;
    const sy = (-c.y * 0.5 + 0.5) * viewportH;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }
  return {
    w: Math.round((maxX - minX) * 100) / 100,
    h: Math.round((maxY - minY) * 100) / 100,
    cx: Math.round(((minX + maxX) / 2) * 100) / 100,
    cy: Math.round(((minY + maxY) / 2) * 100) / 100,
  };
}

function AdaptiveCameraRig({
  displaySlotCount,
  cameraZoom,
  stageInsets,
  wrapRef,
  laneWindowStart,
  laneCount,
}: {
  displaySlotCount: number;
  cameraZoom: number;
  stageInsets?: StageVerticalInsets;
  wrapRef: RefObject<HTMLDivElement | null>;
  laneWindowStart: number;
  laneCount: number;
}) {
  const { camera, size } = useThree();
  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const targetLook = useMemo(() => new THREE.Vector3(), []);
  const currentLook = useRef<THREE.Vector3 | null>(null);
  const lastViewOffsetY = useRef<number | null>(null);
  const lastViewSize = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const lastZoom = useRef<number | null>(null);
  const lastMetricKey = useRef<string>('');

  const publishProjectionMetrics = (layout: AdaptiveLayout) => {
    const el = wrapRef.current;
    if (!el || !(camera instanceof THREE.OrthographicCamera)) return;
    const numLanes = Math.min(FIXED_VISIBLE_WINDOW_LANES, Math.max(1, laneCount));
    const key = [
      size.width,
      size.height,
      Math.round(camera.zoom * 100),
      Math.round(layout.viewOffsetY * 10),
      Math.round(camera.position.x * 100),
      laneWindowStart,
      numLanes,
    ].join('|');
    if (key === lastMetricKey.current) return;
    lastMetricKey.current = key;

    const cardRotX = -Math.PI * 0.455;
    const lanes = [];
    for (let i = 0; i < numLanes; i++) {
      const lx = getLaneX(i, displaySlotCount, laneWindowStart);
      const eCard = projectRectScreenMetrics(
        camera,
        size.width,
        size.height,
        new THREE.Vector3(lx, 0.24, layout.enemyHalfZ),
        COMBAT_CARD_W,
        COMBAT_CARD_H,
        cardRotX
      );
      const pCard = projectRectScreenMetrics(
        camera,
        size.width,
        size.height,
        new THREE.Vector3(lx, 0.24, layout.playerHalfZ),
        COMBAT_CARD_W,
        COMBAT_CARD_H,
        cardRotX
      );
      const eBar = projectRectScreenMetrics(
        camera,
        size.width,
        size.height,
        new THREE.Vector3(lx, 0.062, -NEON_BAR_Z_OFFSET),
        NEON_BAR_W,
        NEON_BAR_H,
        -Math.PI / 2
      );
      const pBar = projectRectScreenMetrics(
        camera,
        size.width,
        size.height,
        new THREE.Vector3(lx, 0.062, NEON_BAR_Z_OFFSET),
        NEON_BAR_W,
        NEON_BAR_H,
        -Math.PI / 2
      );
      lanes.push({ laneIndex: i, eCard, pCard, eBar, pBar });
    }
    el.setAttribute(
      'data-projection-metrics',
      JSON.stringify({
        cameraType: camera.type,
        zoom: Math.round(camera.zoom * 100) / 100,
        enemyRowScale: layout.enemyRowScale,
        viewportW: size.width,
        viewportH: size.height,
        lanes,
      })
    );
  };

  useLayoutEffect(() => {
    const layout = getAdaptiveLayout(displaySlotCount, size.width, size.height, cameraZoom, stageInsets);
    targetPos.set(layout.cameraPos[0], layout.cameraPos[1], layout.cameraPos[2]);
    targetLook.set(layout.cameraLookAt[0], layout.cameraLookAt[1], layout.cameraLookAt[2]);
    if (!currentLook.current) {
      camera.position.copy(targetPos);
      currentLook.current = targetLook.clone();
      camera.lookAt(currentLook.current);
    }
    applyOrthoCamera(camera, size.width, size.height, layout.viewOffsetY, layout.orthoZoom);
    lastViewOffsetY.current = layout.viewOffsetY;
    lastViewSize.current = { w: size.width, h: size.height };
    lastZoom.current = layout.orthoZoom;
    publishProjectionMetrics(layout);
  }, [camera, size.width, size.height, displaySlotCount, cameraZoom, stageInsets, targetPos, targetLook, laneWindowStart, laneCount]);

  useLayoutEffect(() => {
    return () => {
      if (camera instanceof THREE.OrthographicCamera) {
        camera.clearViewOffset();
      }
    };
  }, [camera]);

  useFrame((_, delta) => {
    const layout = getAdaptiveLayout(displaySlotCount, size.width, size.height, cameraZoom, stageInsets);
    targetPos.set(layout.cameraPos[0], layout.cameraPos[1], layout.cameraPos[2]);
    targetLook.set(layout.cameraLookAt[0], layout.cameraLookAt[1], layout.cameraLookAt[2]);

    const alpha = Math.min(1, delta * 7);
    if (!currentLook.current || camera.position.distanceTo(targetPos) > 12) {
      camera.position.copy(targetPos);
      currentLook.current = targetLook.clone();
    } else {
      camera.position.lerp(targetPos, alpha);
      currentLook.current.lerp(targetLook, alpha);
    }
    camera.lookAt(currentLook.current);

    if (camera instanceof THREE.OrthographicCamera) {
      const nextZoom =
        lastZoom.current === null || Math.abs(lastZoom.current - layout.orthoZoom) > 12
          ? layout.orthoZoom
          : THREE.MathUtils.lerp(camera.zoom, layout.orthoZoom, Math.min(1, delta * 9));
      const sizeChanged = lastViewSize.current.w !== size.width || lastViewSize.current.h !== size.height;
      const offsetChanged =
        lastViewOffsetY.current === null || Math.abs(lastViewOffsetY.current - layout.viewOffsetY) > 0.25;
      const zoomChanged = Math.abs(camera.zoom - nextZoom) > 0.02;
      if (sizeChanged || offsetChanged || zoomChanged) {
        applyOrthoCamera(camera, size.width, size.height, layout.viewOffsetY, nextZoom);
        lastViewOffsetY.current = layout.viewOffsetY;
        lastViewSize.current = { w: size.width, h: size.height };
        lastZoom.current = nextZoom;
      }
    }
    publishProjectionMetrics(layout);
  });

  return null;
}

function LiveViewportVfx({
  matchState,
  displaySlotCount,
  laneWindowStart,
  cameraZoom,
  layout,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws,
  sentToDecks,
  discardedCards,
  whakapapaPulses,
  hookDrags,
  heroStrikes,
  dodgeBlurs,
  lightningArcs,
  skyDives,
  pierceSlashes,
}: {
  matchState: MatchState;
  displaySlotCount: number;
  laneWindowStart: number;
  cameraZoom: number;
  layout: AdaptiveLayout;
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  cardDraws?: ActiveCardDraw[];
  sentToDecks?: ActiveCardSentToDeck[];
  discardedCards?: ActiveCardDiscarded[];
  whakapapaPulses?: ActiveWhakapapaPulse[];
  hookDrags?: ActiveHookDrag[];
  heroStrikes?: ActiveHeroStrike[];
  dodgeBlurs?: ActiveDodgeBlur[];
  lightningArcs?: ActiveLightningArc[];
  skyDives?: ActiveSkyDive[];
  pierceSlashes?: ActivePierceSlash[];
}) {
  const size = useThree((s) => s.size);
  return (
    <BattleVfx
      matchState={matchState}
      displaySlotCount={displaySlotCount}
      laneWindowStart={laneWindowStart}
      viewportWidth={size.width}
      viewportHeight={size.height}
      cameraZoom={cameraZoom}
      layout={layout}
      mauriOrbs={mauriOrbs}
      resurrectionRises={resurrectionRises}
      exileBursts={exileBursts}
      cardDraws={cardDraws}
      sentToDecks={sentToDecks}
      discardedCards={discardedCards}
      whakapapaPulses={whakapapaPulses}
      hookDrags={hookDrags}
      heroStrikes={heroStrikes}
      dodgeBlurs={dodgeBlurs}
      lightningArcs={lightningArcs}
      skyDives={skyDives}
      pierceSlashes={pierceSlashes}
    />
  );
}

interface BattlefieldSceneContentProps {
  matchState: MatchState;
  displaySlotCount: number;
  laneWindowStart: number;
  cameraZoom: number;
  stageInsets?: StageVerticalInsets;
  wrapRef: RefObject<HTMLDivElement | null>;
  mokoPreview: boolean;
  showDeploySlot: boolean;
  draggingReadyCard: boolean;
  shockwaves: ActiveShockwave[];
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  cardDraws?: ActiveCardDraw[];
  sentToDecks?: ActiveCardSentToDeck[];
  discardedCards?: ActiveCardDiscarded[];
  whakapapaPulses?: ActiveWhakapapaPulse[];
  hookDrags?: ActiveHookDrag[];
  heroStrikes?: ActiveHeroStrike[];
  dodgeBlurs: ActiveDodgeBlur[];
  tideSlides: ActiveTideSlide[];
  lightningArcs?: ActiveLightningArc[];
  skyDives?: ActiveSkyDive[];
  pierceSlashes?: ActivePierceSlash[];
  lunges: ActiveAttackLunge[];
  cardKillBorders?: Record<string, KillBorderTier>;
  activeCombatLane: number | null;
  playerRealmSurge?: RealmSurgeEvent | null;
  enemyRealmSurge?: RealmSurgeEvent | null;
  onSelectUnit?: (unit: LaneUnit, card: CardDefinition) => void;
}

function BattlefieldSceneContent({
  matchState,
  displaySlotCount,
  laneWindowStart,
  cameraZoom,
  stageInsets,
  wrapRef,
  mokoPreview,
  showDeploySlot,
  draggingReadyCard,
  shockwaves,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws,
  sentToDecks,
  discardedCards,
  whakapapaPulses,
  hookDrags,
  heroStrikes,
  dodgeBlurs,
  tideSlides,
  lightningArcs,
  skyDives,
  pierceSlashes,
  lunges,
  cardKillBorders,
  activeCombatLane,
  playerRealmSurge,
  enemyRealmSurge,
  onSelectUnit,
}: BattlefieldSceneContentProps) {
  const size = useThree((s) => s.size);
  const layout = useMemo(
    () => getAdaptiveLayout(displaySlotCount, size.width, size.height, cameraZoom, stageInsets),
    [displaySlotCount, size.width, size.height, cameraZoom, stageInsets]
  );

  const metrics = useMemo(() => getBoardFramingMetrics(matchState, DEFAULT_CATALOG), [matchState]);
  const isSlidingWindow = displaySlotCount > FIXED_VISIBLE_WINDOW_LANES;
  const clipHalfWidth = isSlidingWindow ? FIXED_WINDOW_CLIP_HALF_W : 999;
  const clipPlanes = useMemo(
    () =>
      isSlidingWindow
        ? [
            new THREE.Plane(new THREE.Vector3(1, 0, 0), FIXED_WINDOW_CLIP_HALF_W),
            new THREE.Plane(new THREE.Vector3(-1, 0, 0), FIXED_WINDOW_CLIP_HALF_W),
          ]
        : [],
    [isSlidingWindow]
  );

  const highestTier = Math.max(metrics.playerActiveWhakapapaTier, metrics.enemyActiveWhakapapaTier);
  const ambientDim = highestTier >= 8 ? 0.5 : highestTier >= 6 ? 0.75 : 1.0;

  const playerHeroDef = useMemo(
    () => getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG),
    [matchState.playerHero.definitionId]
  );
  const enemyHeroDef = useMemo(
    () => getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG),
    [matchState.enemyHero.definitionId]
  );
  const playerLightColor = useMemo(() => getAtuaShaderColor(playerHeroDef.faction), [playerHeroDef.faction]);
  const enemyLightColor = useMemo(() => getAtuaShaderColor(enemyHeroDef.faction), [enemyHeroDef.faction]);

  const getLungeTs = (laneIndex: number, side: Side) =>
    lunges.find((l) => l.laneIndex === laneIndex && l.side === side)?.startedAt;
  const getDodgeTs = (unitId: string) =>
    dodgeBlurs.find((d) => d.unitInstanceId === unitId)?.startedAt;
  const getTideSlide = (unitId: string, side: Side) => {
    const s = tideSlides.find((t) => t.unitInstanceId === unitId);
    return s
      ? { fromX: getSideLaneX(s.fromLaneIndex, side, displaySlotCount, laneWindowStart, layout), startedAt: s.startedAt }
      : undefined;
  };

  return (
    <>
      <AdaptiveCameraRig
        displaySlotCount={displaySlotCount}
        cameraZoom={cameraZoom}
        stageInsets={stageInsets}
        wrapRef={wrapRef}
        laneWindowStart={laneWindowStart}
        laneCount={matchState.lanes.length}
      />

      <ambientLight intensity={0.48 * ambientDim} color="#d9d2c5" />
      <hemisphereLight args={['#8cc8b8', '#221528', 0.55 * ambientDim]} />
      <directionalLight
        position={[5.5, 13, 7.5]}
        intensity={1.65 * ambientDim}
        color="#fff1d6"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0005}
      />
      <pointLight
        position={[-layout.boardWidth / 2 - 1.5, 2.5, 2.5]}
        intensity={1.5 + metrics.playerActiveWhakapapaTier * 0.08}
        color={playerLightColor}
        distance={18}
      />
      <pointLight
        position={[-layout.boardWidth / 2 - 1.5, 2.5, -2.5]}
        intensity={1.5 + metrics.enemyActiveWhakapapaTier * 0.08}
        color={enemyLightColor}
        distance={18}
      />
      <pointLight position={[layout.boardWidth / 2 + 1.8, 2.8, 0]} intensity={0.9} color="#d9c6a3" distance={16} />

      <WharenuiBoard
        matchState={matchState}
        displaySlotCount={displaySlotCount}
        laneWindowStart={laneWindowStart}
        layout={layout}
        clipHalfWidth={clipHalfWidth}
        clipPlanes={clipPlanes}
        showDeploySlot={showDeploySlot}
        draggingReadyCard={draggingReadyCard}
        shockwaves={shockwaves}
        activeCombatLane={activeCombatLane}
        playerHeroFaction={playerHeroDef.faction}
        enemyHeroFaction={enemyHeroDef.faction}
        playerHeroId={playerHeroDef.id}
        enemyHeroId={enemyHeroDef.id}
        playerWhakapapaTier={metrics.playerActiveWhakapapaTier}
        enemyWhakapapaTier={metrics.enemyActiveWhakapapaTier}
        playerRealmSurge={playerRealmSurge}
        enemyRealmSurge={enemyRealmSurge}
      />

      {matchState.lanes.map((lane) => (
        <group key={lane.laneIndex}>
          {lane.playerSide && (() => {
            const card = getCardDefinition(lane.playerSide.cardId, DEFAULT_CATALOG);
            const unitActiveTraits = getUnitActiveTraits(matchState, 'PLAYER', lane.playerSide, DEFAULT_CATALOG);
            const secActive =
              card.traits.length > 1
                ? isSecondaryTraitActive(matchState, 'PLAYER', lane.playerSide, card.traits[1], DEFAULT_CATALOG)
                : false;
            return (
              <CardMesh3D
                key={lane.playerSide.instanceId}
                unit={lane.playerSide}
                card={card}
                position={[
                  getSideLaneX(lane.laneIndex, 'PLAYER', displaySlotCount, laneWindowStart, layout),
                  0.24,
                  getSideHalfZ('PLAYER', layout),
                ]}
                side="PLAYER"
                mokoPreview={mokoPreview || metrics.playerActiveWhakapapaTier >= 8}
                whakapapaActive={metrics.playerActiveWhakapapaTier >= 2}
                secondaryTraitActive={secActive}
                activeTraits={unitActiveTraits}
                activeTipuaForm={lane.playerSide.activeTipuaForm}
                killBorder={cardKillBorders?.[lane.playerSide.cardId]}
                scale={layout.cardScale}
                clipHalfWidth={clipHalfWidth}
                clipPlanes={clipPlanes}
                lungeTimestamp={getLungeTs(lane.laneIndex, 'PLAYER')}
                dodgeTimestamp={getDodgeTs(lane.playerSide.instanceId)}
                tideSlide={getTideSlide(lane.playerSide.instanceId, 'PLAYER')}
                onSelect={onSelectUnit}
              />
            );
          })()}
          {lane.enemySide && (() => {
            const card = getCardDefinition(lane.enemySide.cardId, DEFAULT_CATALOG);
            const unitActiveTraits = getUnitActiveTraits(matchState, 'ENEMY', lane.enemySide, DEFAULT_CATALOG);
            const secActive =
              card.traits.length > 1
                ? isSecondaryTraitActive(matchState, 'ENEMY', lane.enemySide, card.traits[1], DEFAULT_CATALOG)
                : false;
            return (
              <CardMesh3D
                key={lane.enemySide.instanceId}
                unit={lane.enemySide}
                card={card}
                position={[
                  getSideLaneX(lane.laneIndex, 'ENEMY', displaySlotCount, laneWindowStart, layout),
                  0.24,
                  getSideHalfZ('ENEMY', layout),
                ]}
                side="ENEMY"
                mokoPreview={mokoPreview || metrics.enemyActiveWhakapapaTier >= 8}
                whakapapaActive={metrics.enemyActiveWhakapapaTier >= 2}
                secondaryTraitActive={secActive}
                activeTraits={unitActiveTraits}
                activeTipuaForm={lane.enemySide.activeTipuaForm}
                killBorder={cardKillBorders?.[lane.enemySide.cardId]}
                scale={layout.cardScale}
                clipHalfWidth={clipHalfWidth}
                clipPlanes={clipPlanes}
                lungeTimestamp={getLungeTs(lane.laneIndex, 'ENEMY')}
                dodgeTimestamp={getDodgeTs(lane.enemySide.instanceId)}
                tideSlide={getTideSlide(lane.enemySide.instanceId, 'ENEMY')}
                onSelect={onSelectUnit}
              />
            );
          })()}
        </group>
      ))}

      <LiveViewportVfx
        matchState={matchState}
        displaySlotCount={displaySlotCount}
        laneWindowStart={laneWindowStart}
        cameraZoom={cameraZoom}
        layout={layout}
        mauriOrbs={mauriOrbs}
        resurrectionRises={resurrectionRises}
        exileBursts={exileBursts}
        cardDraws={cardDraws}
        sentToDecks={sentToDecks}
        discardedCards={discardedCards}
        whakapapaPulses={whakapapaPulses}
        hookDrags={hookDrags}
        heroStrikes={heroStrikes}
        dodgeBlurs={dodgeBlurs}
        lightningArcs={lightningArcs}
        skyDives={skyDives}
        pierceSlashes={pierceSlashes}
      />
    </>
  );
}

/**
 * 2.5D Angled Wharenui Battlefield Canvas (24° X-tilt, 40° FOV aspect-aware perspective camera).
 * Supports all 5 Atua terrains, Multi-Trait Split Tā Moko Shaders, and Stage 2 Skill VFX.
 */
export function BattlefieldCanvas({
  matchState,
  mokoPreview,
  draggingReadyCard,
  cameraZoom = DEFAULT_CAMERA_ZOOM,
  stageInsets,
  laneWindowStart = 0,
  onStepLaneWindow,
  onChangeCameraZoom,
  shockwaves,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws,
  sentToDecks,
  discardedCards,
  whakapapaPulses,
  hookDrags,
  heroStrikes,
  dodgeBlurs = [],
  tideSlides = [],
  lightningArcs,
  skyDives,
  pierceSlashes,
  lunges,
  cardKillBorders,
  activeCombatLane,
  playerRealmSurge,
  enemyRealmSurge,
  onSelectUnit,
}: BattlefieldCanvasProps) {
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; fired: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const metrics = useMemo(() => getBoardFramingMetrics(matchState, DEFAULT_CATALOG), [matchState]);
  const showDeploySlot =
    !matchState.winner &&
    matchState.activeSide === 'PLAYER' &&
    matchState.activePhase === 'DEPLOY' &&
    (metrics.canDeployAnyCard || draggingReadyCard);

  const displaySlotCount = useMemo(
    () => computeDisplaySlotCount(matchState, showDeploySlot),
    [matchState, showDeploySlot]
  );
  const isSlidingWindow = displaySlotCount > FIXED_VISIBLE_WINDOW_LANES;
  const initialLayout = useMemo(() => getAdaptiveLayout(1), []);

  const playerHeroDef = useMemo(
    () => getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG),
    [matchState.playerHero.definitionId]
  );
  const enemyHeroDef = useMemo(
    () => getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG),
    [matchState.enemyHero.definitionId]
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (
      isSlidingWindow &&
      onStepLaneWindow &&
      (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)
    ) {
      const horiz = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(horiz) > 6) {
        onStepLaneWindow(horiz > 0 ? 1 : -1);
      }
      return;
    }
    if (!onChangeCameraZoom) return;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    onChangeCameraZoom(clampCameraZoom(cameraZoom + delta));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPointsRef.current.size === 1 && isSlidingWindow && onStepLaneWindow) {
      swipeStartRef.current = { x: e.clientX, y: e.clientY, fired: false };
    } else if (touchPointsRef.current.size === 2 && onChangeCameraZoom) {
      swipeStartRef.current = null;
      const [a, b] = Array.from(touchPointsRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        zoom: cameraZoom,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' || !touchPointsRef.current.has(e.pointerId)) return;
    touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPointsRef.current.size === 1 && swipeStartRef.current && !swipeStartRef.current.fired && onStepLaneWindow) {
      const dx = e.clientX - swipeStartRef.current.x;
      const dy = e.clientY - swipeStartRef.current.y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        onStepLaneWindow(dx < 0 ? 1 : -1);
        swipeStartRef.current.fired = true;
      }
      return;
    }
    if (touchPointsRef.current.size === 2 && pinchStartRef.current && onChangeCameraZoom) {
      const [a, b] = Array.from(touchPointsRef.current.values());
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const ratio = dist / pinchStartRef.current.dist;
      onChangeCameraZoom(clampCameraZoom(pinchStartRef.current.zoom * ratio));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    touchPointsRef.current.delete(e.pointerId);
    if (touchPointsRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (touchPointsRef.current.size === 0) {
      swipeStartRef.current = null;
    }
  };

  return (
    <div
      ref={wrapRef}
      className="battlefield-canvas-wrap"
      aria-label="2.5D Split Hero-Domain Battlefield"
      data-player-domain={playerHeroDef.faction}
      data-enemy-domain={enemyHeroDef.faction}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <Canvas
        orthographic
        shadows
        dpr={[1, 2]}
        gl={{ localClippingEnabled: true }}
        camera={{
          position: initialLayout.cameraPos,
          zoom: initialLayout.orthoZoom,
          near: 0.1,
          far: 90,
        }}
        onCreated={({ camera, size }) => {
          const boot = getAdaptiveLayout(displaySlotCount, size.width, size.height, cameraZoom, stageInsets);
          camera.position.set(...boot.cameraPos);
          camera.lookAt(...boot.cameraLookAt);
          applyOrthoCamera(camera, size.width, size.height, boot.viewOffsetY, boot.orthoZoom);
        }}
      >
        <color attach="background" args={['#080b11']} />
        <fog attach="fog" args={['#080b11', 42, 74]} />

        <BattlefieldSceneContent
          matchState={matchState}
          displaySlotCount={displaySlotCount}
          laneWindowStart={laneWindowStart}
          cameraZoom={cameraZoom}
          stageInsets={stageInsets}
          wrapRef={wrapRef}
          mokoPreview={mokoPreview}
          showDeploySlot={showDeploySlot}
          draggingReadyCard={draggingReadyCard}
          shockwaves={shockwaves}
          mauriOrbs={mauriOrbs}
          resurrectionRises={resurrectionRises}
          exileBursts={exileBursts}
          cardDraws={cardDraws}
          sentToDecks={sentToDecks}
          discardedCards={discardedCards}
          whakapapaPulses={whakapapaPulses}
          hookDrags={hookDrags}
          heroStrikes={heroStrikes}
          dodgeBlurs={dodgeBlurs}
          tideSlides={tideSlides}
          lightningArcs={lightningArcs}
          skyDives={skyDives}
          pierceSlashes={pierceSlashes}
          lunges={lunges}
          cardKillBorders={cardKillBorders}
          activeCombatLane={activeCombatLane}
          playerRealmSurge={playerRealmSurge}
          enemyRealmSurge={enemyRealmSurge}
          onSelectUnit={onSelectUnit}
        />
      </Canvas>
    </div>
  );
}
