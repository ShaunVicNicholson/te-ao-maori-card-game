import { useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from '../engine/catalog';
import {
  getBoardFramingMetrics,
  getUnitActiveTraits,
  isGraveyardSealed,
  isSecondaryTraitActive,
} from '../engine/combatMath';
import type { CardDefinition, KillBorderTier, LaneUnit, MatchState, Side } from '../engine/types';
import { BattleVfx } from './BattleVfx';
import {
  DEFAULT_CAMERA_ZOOM,
  clampCameraZoom,
  computeDisplaySlotCount,
  getAdaptiveLayout,
  getHalfZ,
  getLaneX,
  type ActiveAttackLunge,
  type ActiveCardDraw,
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
} from './boardLayout';
import { CardMesh3D } from './CardMesh3D';
import { DeckPile } from './DeckPile';
import { GraveyardPedestal } from './GraveyardPedestal';
import { getAtuaShaderColor } from './shaders';
import { WharenuiBoard } from './WharenuiBoard';

interface BattlefieldCanvasProps {
  matchState: MatchState;
  mokoPreview: boolean;
  draggingReadyCard: boolean;
  cameraZoom?: number;
  onChangeCameraZoom?: (nextZoom: number) => void;
  shockwaves: ActiveShockwave[];
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  cardDraws?: ActiveCardDraw[];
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
  sealFlashSide?: Side | null;
  sealFlashTimestamp?: number;
  onSelectUnit?: (unit: LaneUnit, card: CardDefinition) => void;
  onOpenGraveyard?: (side: Side) => void;
}

function AdaptiveCameraRig({
  displaySlotCount,
  cameraZoom,
}: {
  displaySlotCount: number;
  cameraZoom: number;
}) {
  const { camera, size } = useThree();
  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const targetLook = useMemo(() => new THREE.Vector3(), []);
  const currentLook = useRef<THREE.Vector3 | null>(null);

  useFrame((_, delta) => {
    const layout = getAdaptiveLayout(displaySlotCount, size.width, size.height, cameraZoom);
    targetPos.set(layout.cameraPos[0], layout.cameraPos[1], layout.cameraPos[2]);
    targetLook.set(layout.cameraLookAt[0], layout.cameraLookAt[1], layout.cameraLookAt[2]);

    if (!currentLook.current || camera.position.distanceTo(targetPos) > 12) {
      camera.position.copy(targetPos);
      currentLook.current = targetLook.clone();
    } else {
      const alpha = Math.min(1, delta * 7);
      camera.position.lerp(targetPos, alpha);
      currentLook.current.lerp(targetLook, alpha);
    }
    camera.lookAt(currentLook.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      if (Math.abs(camera.fov - layout.fov) > 0.01) {
        camera.fov = layout.fov;
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

function LiveViewportVfx({
  matchState,
  displaySlotCount,
  cameraZoom,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws,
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
  cameraZoom: number;
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  cardDraws?: ActiveCardDraw[];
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
      viewportWidth={size.width}
      viewportHeight={size.height}
      cameraZoom={cameraZoom}
      mauriOrbs={mauriOrbs}
      resurrectionRises={resurrectionRises}
      exileBursts={exileBursts}
      cardDraws={cardDraws}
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

/**
 * 2.5D Angled Wharenui Battlefield Canvas (24° X-tilt, 40° FOV aspect-aware perspective camera).
 * Supports all 5 Atua terrains, Multi-Trait Split Tā Moko Shaders, and Stage 2 Skill VFX.
 */
export function BattlefieldCanvas({
  matchState,
  mokoPreview,
  draggingReadyCard,
  cameraZoom = DEFAULT_CAMERA_ZOOM,
  onChangeCameraZoom,
  shockwaves,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws,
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
  playerDeckLabel,
  enemyDeckLabel,
  sealFlashSide,
  sealFlashTimestamp,
  onSelectUnit,
  onOpenGraveyard,
}: BattlefieldCanvasProps) {
  const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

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
  const initialLayout = useMemo(() => getAdaptiveLayout(1), []);
  const layout = getAdaptiveLayout(displaySlotCount);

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
  const getTideSlide = (unitId: string) => {
    const s = tideSlides.find((t) => t.unitInstanceId === unitId);
    return s ? { fromX: getLaneX(s.fromLaneIndex, displaySlotCount), startedAt: s.startedAt } : undefined;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!onChangeCameraZoom) return;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    onChangeCameraZoom(clampCameraZoom(cameraZoom + delta));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' || !onChangeCameraZoom) return;
    touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPointsRef.current.size === 2) {
      const [a, b] = Array.from(touchPointsRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        zoom: cameraZoom,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' || !onChangeCameraZoom || !touchPointsRef.current.has(e.pointerId)) return;
    touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPointsRef.current.size === 2 && pinchStartRef.current) {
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
  };

  return (
    <div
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
        shadows
        dpr={[1, 2]}
        camera={{
          position: initialLayout.cameraPos,
          fov: initialLayout.fov,
          near: 0.1,
          far: 80,
        }}
        onCreated={({ camera }) => {
          camera.lookAt(...initialLayout.cameraLookAt);
        }}
      >
        <color attach="background" args={['#080b11']} />
        <fog attach="fog" args={['#080b11', 22, 42]} />

        <AdaptiveCameraRig displaySlotCount={displaySlotCount} cameraZoom={cameraZoom} />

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
                  position={[getLaneX(lane.laneIndex, displaySlotCount), 0.34, getHalfZ('PLAYER')]}
                  side="PLAYER"
                  mokoPreview={mokoPreview || metrics.playerActiveWhakapapaTier >= 8}
                  whakapapaActive={metrics.playerActiveWhakapapaTier >= 2}
                  secondaryTraitActive={secActive}
                  activeTraits={unitActiveTraits}
                  activeTipuaForm={lane.playerSide.activeTipuaForm}
                  killBorder={cardKillBorders?.[lane.playerSide.cardId]}
                  scale={layout.cardScale}
                  lungeTimestamp={getLungeTs(lane.laneIndex, 'PLAYER')}
                  dodgeTimestamp={getDodgeTs(lane.playerSide.instanceId)}
                  tideSlide={getTideSlide(lane.playerSide.instanceId)}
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
                  position={[getLaneX(lane.laneIndex, displaySlotCount), 0.34, getHalfZ('ENEMY')]}
                  side="ENEMY"
                  mokoPreview={mokoPreview || metrics.enemyActiveWhakapapaTier >= 8}
                  whakapapaActive={metrics.enemyActiveWhakapapaTier >= 2}
                  secondaryTraitActive={secActive}
                  activeTraits={unitActiveTraits}
                  activeTipuaForm={lane.enemySide.activeTipuaForm}
                  killBorder={cardKillBorders?.[lane.enemySide.cardId]}
                  scale={layout.cardScale}
                  lungeTimestamp={getLungeTs(lane.laneIndex, 'ENEMY')}
                  dodgeTimestamp={getDodgeTs(lane.enemySide.instanceId)}
                  tideSlide={getTideSlide(lane.enemySide.instanceId)}
                  onSelect={onSelectUnit}
                />
              );
            })()}
          </group>
        ))}

        <DeckPile
          side="PLAYER"
          faction={playerHeroDef.faction}
          visibleLaneCount={displaySlotCount}
          deckCount={matchState.playerDeck.length}
          title={playerDeckLabel}
        />
        <DeckPile
          side="ENEMY"
          faction={enemyHeroDef.faction}
          visibleLaneCount={displaySlotCount}
          deckCount={matchState.enemyDeck.length}
          title={enemyDeckLabel}
        />

        <GraveyardPedestal
          side="PLAYER"
          faction={playerHeroDef.faction}
          visibleLaneCount={displaySlotCount}
          graveyard={matchState.playerGraveyard}
          exiled={matchState.playerExiled}
          isSealed={isGraveyardSealed(matchState, 'PLAYER', DEFAULT_CATALOG)}
          sealFlashTimestamp={sealFlashSide === 'PLAYER' ? sealFlashTimestamp : undefined}
          onOpen={(side) => onOpenGraveyard?.(side)}
        />
        <GraveyardPedestal
          side="ENEMY"
          faction={enemyHeroDef.faction}
          visibleLaneCount={displaySlotCount}
          graveyard={matchState.enemyGraveyard}
          exiled={matchState.enemyExiled}
          isSealed={isGraveyardSealed(matchState, 'ENEMY', DEFAULT_CATALOG)}
          sealFlashTimestamp={sealFlashSide === 'ENEMY' ? sealFlashTimestamp : undefined}
          onOpen={(side) => onOpenGraveyard?.(side)}
        />

        <LiveViewportVfx
          matchState={matchState}
          displaySlotCount={displaySlotCount}
          cameraZoom={cameraZoom}
          mauriOrbs={mauriOrbs}
          resurrectionRises={resurrectionRises}
          exileBursts={exileBursts}
          cardDraws={cardDraws}
          whakapapaPulses={whakapapaPulses}
          hookDrags={hookDrags}
          heroStrikes={heroStrikes}
          dodgeBlurs={dodgeBlurs}
          lightningArcs={lightningArcs}
          skyDives={skyDives}
          pierceSlashes={pierceSlashes}
        />
      </Canvas>
    </div>
  );
}
