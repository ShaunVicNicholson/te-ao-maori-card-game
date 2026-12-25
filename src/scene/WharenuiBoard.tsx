import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine/catalog';
import { getUnitActiveTraits } from '../engine/combatMath';
import type { AtuaFaction, LaneState, MatchState, Side } from '../engine/types';
import {
  getDeployDropZoneTexture,
  getHeroDomainBackdropTexture,
  getTerrainTexture,
  resolveHeroRealmAsset,
} from './assetResolver';
import {
  DIVIDER_GAP,
  LANE_TILE_H,
  LANE_TILE_W,
  NEON_BAR_H,
  NEON_BAR_W,
  NEON_BAR_Z_OFFSET,
  getAdaptiveLayout,
  getLaneX,
  getNextPlayerDeployLaneIndex,
  getSideHalfZ,
  getSideLaneX,
  type ActiveShockwave,
  type AdaptiveLayout,
  type RealmSurgeEvent,
} from './boardLayout';
import {
  createHalfDividerStripMaterial,
  createHeroRealmMaterial,
  createOverrideShockwaveMaterial,
  createWhakapapaLandMaterial,
  getAtuaShaderColor,
} from './shaders';

interface WharenuiBoardProps {
  matchState: MatchState;
  displaySlotCount: number;
  laneWindowStart?: number;
  layout?: AdaptiveLayout;
  clipHalfWidth?: number;
  clipPlanes?: THREE.Plane[];
  showDeploySlot: boolean;
  draggingReadyCard: boolean;
  shockwaves: ActiveShockwave[];
  activeCombatLane: number | null;
  playerHeroFaction: AtuaFaction;
  enemyHeroFaction: AtuaFaction;
  playerHeroId: string;
  enemyHeroId: string;
  playerWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  enemyWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  playerRealmSurge?: RealmSurgeEvent | null;
  enemyRealmSurge?: RealmSurgeEvent | null;
}

const TERRAIN_EMISSIVE: Record<AtuaFaction | 'NEUTRAL', string> = {
  NEUTRAL: '#000000',
  TANE_MAHUTA: '#0c3b22',
  TANGAROA: '#0b4454',
  TAWHIRIMATEA: '#132a4f',
  TUMATAUENGA: '#47150d',
  WHIRO: '#2b0f4a',
};

const ATUA_FACTIONS: readonly AtuaFaction[] = [
  'TANE_MAHUTA',
  'TANGAROA',
  'TAWHIRIMATEA',
  'TUMATAUENGA',
  'WHIRO',
];

/**
 * Compact deterministic particle positions (bounded to 24-36 particles/half, well below 250/lane).
 */
function makeBoundedParticles(count: number, seed: number, spreadX: number, spreadZ: number, height: number) {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const h1 = ((i * 73 + seed * 19) % 100) / 100 - 0.5;
    const h2 = ((i * 41 + seed * 31) % 100) / 100;
    const h3 = ((i * 29 + seed * 47) % 100) / 100 - 0.5;
    arr[i * 3] = h1 * spreadX;
    arr[i * 3 + 1] = 0.08 + h2 * height;
    arr[i * 3 + 2] = h3 * spreadZ;
  }
  return arr;
}

function TerrainProps({
  terrain,
  oppTerrain,
  z,
  width,
  laneHalfDepth = LANE_TILE_H,
  laneIndex,
  clipPlanes,
}: {
  terrain: AtuaFaction | 'NEUTRAL';
  oppTerrain: AtuaFaction | 'NEUTRAL';
  z: number;
  width: number;
  laneHalfDepth?: number;
  laneIndex: number;
  clipPlanes: THREE.Plane[];
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ptsRef = useRef<THREE.Points>(null);
  const shimmerRef = useRef<THREE.Mesh>(null);
  const arcRef = useRef<THREE.Mesh>(null);

  const particles = useMemo(
    () => makeBoundedParticles(26, laneIndex + (z > 0 ? 1 : 17), width * 0.9, laneHalfDepth * 0.85, 0.72),
    [laneIndex, z, width, laneHalfDepth]
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (terrain === 'TANE_MAHUTA' && groupRef.current) {
      // Wind-bending interaction when Tāwhirimātea opposes Tāne-mahuta
      const windPush = oppTerrain === 'TAWHIRIMATEA' ? 0.24 + Math.sin(t * 5.2 + laneIndex) * 0.14 : Math.sin(t * 1.4 + laneIndex) * 0.04;
      groupRef.current.rotation.z = windPush;
    }
    if (terrain === 'TANGAROA' && shimmerRef.current) {
      (shimmerRef.current.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(t * 2.8 + laneIndex) * 0.08;
      if (ptsRef.current) {
        ptsRef.current.position.z = Math.sin(t * 1.9 + laneIndex) * 0.16;
      }
    }
    if (terrain === 'TAWHIRIMATEA') {
      if (ptsRef.current) {
        ptsRef.current.position.x = ((t * 1.4 + laneIndex * 0.2) % 0.9) - 0.45;
      }
      if (arcRef.current) {
        const flash = Math.sin(t * 14 + laneIndex * 2.7);
        (arcRef.current.material as THREE.MeshBasicMaterial).opacity = flash > 0.65 ? 0.85 : 0.12;
      }
    }
    if (terrain === 'TUMATAUENGA' && ptsRef.current) {
      ptsRef.current.position.y = (t * 0.24 + laneIndex * 0.11) % 0.42;
    }
  });

  if (terrain === 'TANE_MAHUTA') {
    return (
      <group ref={groupRef} position={[0, 0.04, z]}>
        {[-0.56, 0.56].map((ox, i) => (
          <group key={i} position={[ox, 0, i === 0 ? -0.82 : 0.82]} rotation={[0.25 * (i === 0 ? 1 : -1), i * 1.1, 0]}>
            <mesh castShadow position={[0, 0.14, 0]}>
              <coneGeometry args={[0.14, 0.32, 5]} />
              <meshStandardMaterial color="#279e61" roughness={0.65} emissive="#0f3d24" emissiveIntensity={0.4} clippingPlanes={clipPlanes} />
            </mesh>
            <mesh castShadow position={[0.08, 0.09, 0.04]} rotation={[0.4, 0, -0.5]}>
              <coneGeometry args={[0.08, 0.22, 5]} />
              <meshStandardMaterial color="#55e095" roughness={0.55} emissive="#1c6e41" emissiveIntensity={0.35} clippingPlanes={clipPlanes} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  if (terrain === 'TANGAROA') {
    return (
      <group position={[0, 0.045, z]}>
        {/* Translucent caustic shimmer layer */}
        <mesh ref={shimmerRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <planeGeometry args={[width * 0.92, laneHalfDepth * 0.92]} />
          <meshBasicMaterial color="#4bf0ff" transparent opacity={0.18} depthWrite={false} blending={THREE.AdditiveBlending} clippingPlanes={clipPlanes} />
        </mesh>
        {/* Polished coastal pāua shell accents */}
        {[-0.52, 0.52].map((ox, i) => (
          <mesh key={i} position={[ox, 0.06, i === 0 ? -0.86 : 0.86]} rotation={[0.2, i * 1.4, 0]}>
            <sphereGeometry args={[0.11, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
            <meshStandardMaterial color="#1ea8ba" emissive="#135c6b" emissiveIntensity={0.5} roughness={0.22} metalness={0.55} clippingPlanes={clipPlanes} />
          </mesh>
        ))}
        {/* Foaming shoreline mist particles */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#b8f9ff" size={0.075} transparent opacity={0.68} depthWrite={false} clippingPlanes={clipPlanes} />
        </points>
      </group>
    );
  }

  if (terrain === 'TAWHIRIMATEA') {
    return (
      <group position={[0, 0.045, z]}>
        {/* Storm-swept slate rock shards */}
        {[-0.54, 0.54].map((ox, i) => (
          <mesh key={i} castShadow position={[ox, 0.14, i === 0 ? -0.84 : 0.84]} rotation={[0.25, i * 0.9, 0.35 * (i === 0 ? -1 : 1)]}>
            <tetrahedronGeometry args={[0.14, 0]} />
            <meshStandardMaterial color="#2b3d5c" roughness={0.45} metalness={0.4} emissive="#2a68bd" emissiveIntensity={0.55} clippingPlanes={clipPlanes} />
          </mesh>
        ))}
        {/* Crackling electric-blue static arc */}
        <mesh ref={arcRef} rotation={[-Math.PI / 2, 0, 0.45]} position={[0, 0.05, 0]}>
          <planeGeometry args={[width * 0.86, 0.055]} />
          <meshBasicMaterial color="#7fd0ff" transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} clippingPlanes={clipPlanes} />
        </mesh>
        {/* High-velocity wind streaks */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#a8dcff" size={0.08} transparent opacity={0.72} depthWrite={false} clippingPlanes={clipPlanes} />
        </points>
      </group>
    );
  }

  if (terrain === 'TUMATAUENGA') {
    return (
      <group position={[0, 0.04, z]}>
        {/* Charred pā palisade rākau stakes (strictly war & earth — NO lava) */}
        {[-0.58, 0.58].map((ox, i) => (
          <group key={i} position={[ox, 0, i === 0 ? -0.84 : 0.84]}>
            <mesh castShadow position={[0, 0.18, 0]} rotation={[0, 0, i === 0 ? 0.08 : -0.08]}>
              <cylinderGeometry args={[0.04, 0.06, 0.38, 6]} />
              <meshStandardMaterial color="#291712" roughness={0.82} emissive="#5c1f10" emissiveIntensity={0.22} clippingPlanes={clipPlanes} />
            </mesh>
            <mesh castShadow position={[0.1, 0.12, 0.06]} rotation={[0.08, 0, -0.14]}>
              <cylinderGeometry args={[0.03, 0.045, 0.26, 6]} />
              <meshStandardMaterial color="#3b1e16" roughness={0.85} clippingPlanes={clipPlanes} />
            </mesh>
          </group>
        ))}
        {/* Swirling crimson kōkōwai war-dust and cinder embers */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#ff9d57" size={0.072} transparent opacity={0.72} depthWrite={false} clippingPlanes={clipPlanes} />
        </points>
      </group>
    );
  }

  if (terrain === 'WHIRO') {
    return (
      <group position={[0, 0.04, z]}>
        {[-0.54, 0.54].map((ox, i) => (
          <mesh key={i} castShadow position={[ox, 0.15, i === 0 ? -0.82 : 0.82]} rotation={[0.15, i * 0.8, 0.2 * (i === 0 ? 1 : -1)]}>
            <octahedronGeometry args={[0.15, 0]} />
            <meshStandardMaterial
              color="#2b1246"
              roughness={0.3}
              metalness={0.5}
              emissive="#7e2bd4"
              emissiveIntensity={0.65}
              clippingPlanes={clipPlanes}
            />
          </mesh>
        ))}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.5, 0.65, 6]} />
          <meshBasicMaterial color="#9c42f5" transparent opacity={0.22} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
        </mesh>
      </group>
    );
  }

  return null;
}

/**
 * Center-line elemental collision VFX when opposing lane halves hold different active terrains.
 */
function CenterLineClashVfx({
  laneIndex,
  playerTerrain,
  enemyTerrain,
  width,
  clipPlanes,
}: {
  laneIndex: number;
  playerTerrain: AtuaFaction | 'NEUTRAL';
  enemyTerrain: AtuaFaction | 'NEUTRAL';
  width: number;
  clipPlanes: THREE.Plane[];
}) {
  const ptsRef = useRef<THREE.Points>(null);
  const particles = useMemo(
    () => makeBoundedParticles(20, laneIndex * 11 + 5, width * 0.78, 0.34, 0.75),
    [laneIndex, width]
  );

  const isSteamClash =
    (playerTerrain === 'TANGAROA' && enemyTerrain === 'TUMATAUENGA') ||
    (playerTerrain === 'TUMATAUENGA' && enemyTerrain === 'TANGAROA');
  const isWindLeafClash =
    (playerTerrain === 'TAWHIRIMATEA' && enemyTerrain === 'TANE_MAHUTA') ||
    (playerTerrain === 'TANE_MAHUTA' && enemyTerrain === 'TAWHIRIMATEA');

  const clashColor = isSteamClash
    ? '#e6f7fa'
    : isWindLeafClash
    ? '#8ef5c0'
    : '#f5cf6e';

  useFrame((state) => {
    if (!ptsRef.current) return;
    const t = state.clock.elapsedTime;
    if (isSteamClash) {
      ptsRef.current.position.y = (t * 0.42 + laneIndex * 0.13) % 0.65;
    } else if (isWindLeafClash) {
      ptsRef.current.position.x = Math.sin(t * 4.2 + laneIndex) * 0.32;
      ptsRef.current.position.y = 0.08 + Math.sin(t * 2.6 + laneIndex) * 0.16;
    } else {
      ptsRef.current.position.y = 0.08 + Math.sin(t * 3.1 + laneIndex) * 0.12;
    }
  });

  if (
    playerTerrain === 'NEUTRAL' ||
    enemyTerrain === 'NEUTRAL' ||
    playerTerrain === enemyTerrain
  ) {
    return null;
  }

  return (
    <points ref={ptsRef} position={[0, 0.12, 0]}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[particles, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={clashColor}
        size={isSteamClash ? 0.16 : 0.11}
        transparent
        opacity={isSteamClash ? 0.48 : 0.72}
        depthWrite={false}
        clippingPlanes={clipPlanes}
      />
    </points>
  );
}

function LockedLaneHexOverlay({ z, width, clipPlanes }: { z: number; width: number; clipPlanes: THREE.Plane[] }) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ringRef.current) return;
    ringRef.current.rotation.z = state.clock.elapsedTime * 0.6;
  });

  return (
    <group position={[0, 0.08, z]}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.6, 6]} />
        <meshBasicMaterial color="#d25eff" transparent opacity={0.78} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 4]} position={[0, 0.01, 0]}>
        <planeGeometry args={[width * 0.82, 0.1]} />
        <meshBasicMaterial color="#ff6ce0" transparent opacity={0.72} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, -Math.PI / 4]} position={[0, 0.01, 0]}>
        <planeGeometry args={[width * 0.82, 0.1]} />
        <meshBasicMaterial color="#ff6ce0" transparent opacity={0.72} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
      </mesh>
    </group>
  );
}

function DeployDropZoneTile({
  laneIndex,
  displaySlotCount,
  laneWindowStart,
  laneHalfWidth,
  playerHalfZ,
  dragging,
  clipPlanes,
}: {
  laneIndex: number;
  displaySlotCount: number;
  laneWindowStart: number;
  laneHalfWidth: number;
  playerHalfZ: number;
  dragging: boolean;
  clipPlanes: THREE.Plane[];
}) {
  const tex = useMemo(() => getDeployDropZoneTexture(), []);
  const groupRef = useRef<THREE.Group>(null);
  const targetX = getLaneX(laneIndex, displaySlotCount, laneWindowStart);
  const z = playerHalfZ;

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, targetX, Math.min(1, delta * 9));
    const pulse = (dragging ? 1.04 : 1.0) + Math.sin(state.clock.elapsedTime * 3.5) * 0.025;
    groupRef.current.scale.set(pulse, 1, pulse);
  });

  return (
    <group ref={groupRef} position={[targetX, 0.07, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[laneHalfWidth * 0.96, LANE_TILE_H * 0.94]} />
        <meshBasicMaterial
          map={tex}
          transparent
          opacity={dragging ? 0.95 : 0.72}
          depthWrite={false}
          clippingPlanes={clipPlanes}
        />
      </mesh>
    </group>
  );
}

function isHalfWhakapapaConnected(
  matchState: MatchState,
  lane: LaneState,
  side: Side,
  heroFaction: AtuaFaction
): boolean {
  const unit = side === 'PLAYER' ? lane.playerSide : lane.enemySide;
  const laneTerrain = side === 'PLAYER' ? lane.playerTerrain : lane.enemyTerrain;
  if (unit) {
    const cardDef = getCardDefinition(unit.cardId, DEFAULT_CATALOG);
    const activeTraits = getUnitActiveTraits(matchState, side, unit, DEFAULT_CATALOG);
    const matchesHero =
      activeTraits.includes(heroFaction) || cardDef.traits.includes(heroFaction);
    const overriddenToForeign =
      laneTerrain !== 'NEUTRAL' &&
      !cardDef.traits.includes(laneTerrain) &&
      laneTerrain !== heroFaction;
    return matchesHero && !overriddenToForeign;
  }
  return laneTerrain === heroFaction;
}

/**
 * Seamless feathered Whakapapa-connected living Atua land plane.
 * Shares exact world-space shader coordinates, uTime, and surge wave phase with HeroDomainHalf.
 */
function WhakapapaLandPlane({
  side,
  faction,
  terrainTexture,
  laneHalfWidth,
  laneHalfDepth = LANE_TILE_H,
  mergeLeft,
  mergeRight,
  whakapapaTier,
  realmSurge,
  clipHalfWidth,
}: {
  side: Side;
  faction: AtuaFaction;
  terrainTexture: THREE.Texture;
  laneHalfWidth: number;
  laneHalfDepth?: number;
  mergeLeft: boolean;
  mergeRight: boolean;
  whakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  realmSurge?: RealmSurgeEvent | null;
  clipHalfWidth: number;
}) {
  const sign: 1 | -1 = side === 'PLAYER' ? 1 : -1;
  const mat = useMemo(
    () =>
      createWhakapapaLandMaterial({
        terrainTexture,
        faction,
        sideSign: sign,
      }),
    [terrainTexture, faction, sign]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((state, delta) => {
    mat.uniforms.uTime.value = state.clock.elapsedTime;
    mat.uniforms.uClipHalfW.value = clipHalfWidth;
    mat.uniforms.uWhakapapaTier.value = THREE.MathUtils.lerp(
      mat.uniforms.uWhakapapaTier.value as number,
      whakapapaTier,
      Math.min(1, delta * 4)
    );
    mat.uniforms.uMergeLeft.value = mergeLeft ? 1 : 0;
    mat.uniforms.uMergeRight.value = mergeRight ? 1 : 0;

    if (realmSurge) {
      const progress = THREE.MathUtils.clamp((performance.now() - realmSurge.startedAt) / 1150, 0, 1);
      const intensity = realmSurge.kind === 'HERO_SKILL' ? 1.0 : getSurgeIntensityForTier(realmSurge.tier);
      mat.uniforms.uSurgeProgress.value = progress;
      mat.uniforms.uSurgeIntensity.value = intensity;
    } else {
      mat.uniforms.uSurgeProgress.value = 1;
      mat.uniforms.uSurgeIntensity.value = 0;
    }
  });

  const z = sign * (laneHalfDepth / 2 + DIVIDER_GAP / 2 + 0.14);

  return (
    <mesh position={[0, 0.018, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
      <planeGeometry args={[laneHalfWidth + 0.72, laneHalfDepth + 0.72]} />
    </mesh>
  );
}

/**
 * Crisp 4-edge contained perimeter frame for off-faction (non-Whakapapa) terrain tiles
 * so foreign Atua ground reads distinctly without merging into the Hero's living realm.
 */
function OffFactionContainedBorder({
  z,
  width,
  laneHalfDepth = LANE_TILE_H,
  faction,
  clipPlanes,
}: {
  z: number;
  width: number;
  laneHalfDepth?: number;
  faction: AtuaFaction | 'NEUTRAL';
  clipPlanes: THREE.Plane[];
}) {
  if (faction === 'NEUTRAL') return null;
  const color = getAtuaShaderColor(faction);
  const t = 0.065;
  const halfW = width / 2;
  const halfD = laneHalfDepth / 2;
  return (
    <group position={[0, 0.048, z]}>
      <mesh position={[0, 0, -halfD + t / 2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width + 0.02, t]} />
        <meshBasicMaterial color={color} transparent opacity={0.86} depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>
      <mesh position={[0, 0, halfD - t / 2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width + 0.02, t]} />
        <meshBasicMaterial color={color} transparent opacity={0.86} depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>
      <mesh position={[-halfW + t / 2, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[t, laneHalfDepth]} />
        <meshBasicMaterial color={color} transparent opacity={0.86} depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>
      <mesh position={[halfW - t / 2, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[t, laneHalfDepth]} />
        <meshBasicMaterial color={color} transparent opacity={0.86} depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>
    </group>
  );
}

function DynamicLaneColumn({
  lane,
  displaySlotCount,
  laneWindowStart,
  laneHalfWidth,
  layout,
  clipHalfWidth,
  clipPlanes,
  isCombatActive,
  activeSide,
  halfDividerMats,
  playerHeroFaction,
  enemyHeroFaction,
  playerIsWhakapapa,
  playerMergeLeft,
  playerMergeRight,
  enemyIsWhakapapa,
  enemyMergeLeft,
  enemyMergeRight,
  playerWhakapapaTier,
  enemyWhakapapaTier,
  playerRealmSurge,
  enemyRealmSurge,
}: {
  lane: LaneState;
  displaySlotCount: number;
  laneWindowStart: number;
  laneHalfWidth: number;
  layout: AdaptiveLayout;
  clipHalfWidth: number;
  clipPlanes: THREE.Plane[];
  isCombatActive: boolean;
  activeSide: Side;
  halfDividerMats: Record<AtuaFaction, THREE.ShaderMaterial>;
  playerHeroFaction: AtuaFaction;
  enemyHeroFaction: AtuaFaction;
  playerIsWhakapapa: boolean;
  playerMergeLeft: boolean;
  playerMergeRight: boolean;
  enemyIsWhakapapa: boolean;
  enemyMergeLeft: boolean;
  enemyMergeRight: boolean;
  playerWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  enemyWhakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  playerRealmSurge?: RealmSurgeEvent | null;
  enemyRealmSurge?: RealmSurgeEvent | null;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const playerHalfRef = useRef<THREE.Group>(null);
  const enemyHalfRef = useRef<THREE.Group>(null);
  const playerSurgeEdgeRef = useRef<THREE.MeshBasicMaterial>(null);
  const enemySurgeEdgeRef = useRef<THREE.MeshBasicMaterial>(null);
  const playerSpawn = useRef(0);
  const enemySpawn = useRef(0);
  const targetX = getLaneX(lane.laneIndex, displaySlotCount, laneWindowStart);

  const playerMatchesHero =
    lane.playerSide !== null &&
    getCardDefinition(lane.playerSide.cardId, DEFAULT_CATALOG).traits.includes(playerHeroFaction);
  const enemyMatchesHero =
    lane.enemySide !== null &&
    getCardDefinition(lane.enemySide.cardId, DEFAULT_CATALOG).traits.includes(enemyHeroFaction);

  const hasPlayerHalf =
    lane.playerSide !== null ||
    lane.playerTerrain !== 'NEUTRAL' ||
    lane.playerLaneStatuses.length > 0;
  const hasEnemyHalf =
    lane.enemySide !== null ||
    lane.enemyTerrain !== 'NEUTRAL' ||
    lane.enemyLaneStatuses.length > 0;

  // Independent per-lane, per-half center divider strip faction (strictly card-driven, zero cross-bleed)
  const playerStripFaction: AtuaFaction | null = lane.playerSide
    ? getCardDefinition(lane.playerSide.cardId, DEFAULT_CATALOG).traits[0]
    : lane.playerTerrain !== 'NEUTRAL'
    ? lane.playerTerrain
    : null;
  const enemyStripFaction: AtuaFaction | null = lane.enemySide
    ? getCardDefinition(lane.enemySide.cardId, DEFAULT_CATALOG).traits[0]
    : lane.enemyTerrain !== 'NEUTRAL'
    ? lane.enemyTerrain
    : null;

  const playerTex = useMemo(
    () => getTerrainTexture(lane.playerTerrain, lane.laneIndex),
    [lane.playerTerrain, lane.laneIndex]
  );
  const enemyTex = useMemo(
    () => getTerrainTexture(lane.enemyTerrain, lane.laneIndex),
    [lane.enemyTerrain, lane.laneIndex]
  );

  useEffect(() => {
    if (!hasPlayerHalf) playerSpawn.current = 0;
  }, [hasPlayerHalf]);

  useEffect(() => {
    if (!hasEnemyHalf) enemySpawn.current = 0;
  }, [hasEnemyHalf]);

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.position.x = THREE.MathUtils.lerp(
        groupRef.current.position.x,
        targetX,
        Math.min(1, delta * 9)
      );
    }
    if (playerHalfRef.current && hasPlayerHalf) {
      playerSpawn.current = Math.min(1, playerSpawn.current + delta * 4.5);
      const ease = 1 - Math.pow(1 - playerSpawn.current, 3);
      playerHalfRef.current.scale.set(ease, ease, ease);
    }
    if (enemyHalfRef.current && hasEnemyHalf) {
      enemySpawn.current = Math.min(1, enemySpawn.current + delta * 4.5);
      const ease = 1 - Math.pow(1 - enemySpawn.current, 3);
      enemyHalfRef.current.scale.set(ease, ease, ease);
    }
    if (playerSurgeEdgeRef.current) {
      if (playerRealmSurge && playerMatchesHero) {
        const p = THREE.MathUtils.clamp((performance.now() - playerRealmSurge.startedAt) / 1150, 0, 1);
        const inten = playerRealmSurge.kind === 'HERO_SKILL' ? 1.0 : getSurgeIntensityForTier(playerRealmSurge.tier);
        playerSurgeEdgeRef.current.opacity = Math.sin(p * Math.PI) * 0.72 * inten;
      } else {
        playerSurgeEdgeRef.current.opacity = 0;
      }
    }
    if (enemySurgeEdgeRef.current) {
      if (enemyRealmSurge && enemyMatchesHero) {
        const p = THREE.MathUtils.clamp((performance.now() - enemyRealmSurge.startedAt) / 1150, 0, 1);
        const inten = enemyRealmSurge.kind === 'HERO_SKILL' ? 1.0 : getSurgeIntensityForTier(enemyRealmSurge.tier);
        enemySurgeEdgeRef.current.opacity = Math.sin(p * Math.PI) * 0.72 * inten;
      } else {
        enemySurgeEdgeRef.current.opacity = 0;
      }
    }
  });

  const pz = layout.playerHalfZ;
  const ez = layout.enemyHalfZ;

  const getRough = (t: AtuaFaction | 'NEUTRAL') =>
    t === 'TANGAROA' ? 0.22 : t === 'WHIRO' ? 0.35 : t === 'TUMATAUENGA' ? 0.88 : 0.74;
  const getMetal = (t: AtuaFaction | 'NEUTRAL') =>
    t === 'TANGAROA' ? 0.42 : t === 'WHIRO' ? 0.25 : t === 'TAWHIRIMATEA' ? 0.2 : 0.08;

  return (
    <group ref={groupRef} position={[targetX, 0, 0]}>
      {/* Player Half — rendered ONLY when occupied or active terrain/status */}
      {hasPlayerHalf && (
        <group ref={playerHalfRef} scale={[0.01, 0.01, 0.01]}>
          {playerIsWhakapapa ? (
            <WhakapapaLandPlane
              side="PLAYER"
              faction={playerHeroFaction}
              terrainTexture={playerTex}
              laneHalfWidth={LANE_TILE_W}
              laneHalfDepth={LANE_TILE_H}
              mergeLeft={playerMergeLeft}
              mergeRight={playerMergeRight}
              whakapapaTier={playerWhakapapaTier}
              realmSurge={playerRealmSurge}
              clipHalfWidth={clipHalfWidth}
            />
          ) : (
            <>
              <mesh position={[0, 0, pz]} receiveShadow>
                <boxGeometry args={[LANE_TILE_W, 0.08, LANE_TILE_H]} />
                <meshStandardMaterial
                  map={playerTex}
                  roughness={getRough(lane.playerTerrain)}
                  metalness={getMetal(lane.playerTerrain)}
                  emissive={new THREE.Color(TERRAIN_EMISSIVE[lane.playerTerrain])}
                  emissiveIntensity={lane.playerTerrain === 'NEUTRAL' ? 0 : 0.38}
                  clippingPlanes={clipPlanes}
                />
              </mesh>
              <OffFactionContainedBorder z={pz} width={LANE_TILE_W} laneHalfDepth={LANE_TILE_H} faction={lane.playerTerrain} clipPlanes={clipPlanes} />
            </>
          )}
          <TerrainProps
            terrain={lane.playerTerrain}
            oppTerrain={lane.enemyTerrain}
            z={pz}
            width={LANE_TILE_W}
            laneHalfDepth={LANE_TILE_H}
            laneIndex={lane.laneIndex}
            clipPlanes={clipPlanes}
          />
          <mesh position={[0, 0.055, pz]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[LANE_TILE_W + 0.14, LANE_TILE_H + 0.14]} />
            <meshBasicMaterial
              ref={playerSurgeEdgeRef}
              color={getAtuaShaderColor(playerHeroFaction)}
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              clippingPlanes={clipPlanes}
            />
          </mesh>
          {lane.playerLaneStatuses.length > 0 && <LockedLaneHexOverlay z={pz} width={LANE_TILE_W} clipPlanes={clipPlanes} />}
        </group>
      )}

      {/* Player-side independent center neon light bar (shared NEON_BAR_* constants) */}
      {playerStripFaction && (
        <mesh
          position={[0, 0.062, NEON_BAR_Z_OFFSET]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={halfDividerMats[playerStripFaction]}
        >
          <planeGeometry args={[NEON_BAR_W, NEON_BAR_H]} />
        </mesh>
      )}

      {/* Enemy Half — exact 1:1 identical shared geometry & column alignment */}
      {hasEnemyHalf && (
        <group ref={enemyHalfRef} scale={[0.01, 0.01, 0.01]}>
          {enemyIsWhakapapa ? (
            <WhakapapaLandPlane
              side="ENEMY"
              faction={enemyHeroFaction}
              terrainTexture={enemyTex}
              laneHalfWidth={LANE_TILE_W}
              laneHalfDepth={LANE_TILE_H}
              mergeLeft={enemyMergeLeft}
              mergeRight={enemyMergeRight}
              whakapapaTier={enemyWhakapapaTier}
              realmSurge={enemyRealmSurge}
              clipHalfWidth={clipHalfWidth}
            />
          ) : (
            <>
              <mesh position={[0, 0, ez]} receiveShadow>
                <boxGeometry args={[LANE_TILE_W, 0.08, LANE_TILE_H]} />
                <meshStandardMaterial
                  map={enemyTex}
                  roughness={getRough(lane.enemyTerrain)}
                  metalness={getMetal(lane.enemyTerrain)}
                  emissive={new THREE.Color(TERRAIN_EMISSIVE[lane.enemyTerrain])}
                  emissiveIntensity={lane.enemyTerrain === 'NEUTRAL' ? 0 : 0.38}
                  clippingPlanes={clipPlanes}
                />
              </mesh>
              <OffFactionContainedBorder
                z={ez}
                width={LANE_TILE_W}
                laneHalfDepth={LANE_TILE_H}
                faction={lane.enemyTerrain}
                clipPlanes={clipPlanes}
              />
            </>
          )}
          <TerrainProps
            terrain={lane.enemyTerrain}
            oppTerrain={lane.playerTerrain}
            z={ez}
            width={LANE_TILE_W}
            laneHalfDepth={LANE_TILE_H}
            laneIndex={lane.laneIndex}
            clipPlanes={clipPlanes}
          />
          <mesh position={[0, 0.055, ez]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[LANE_TILE_W + 0.14, LANE_TILE_H + 0.14]} />
            <meshBasicMaterial
              ref={enemySurgeEdgeRef}
              color={getAtuaShaderColor(enemyHeroFaction)}
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              clippingPlanes={clipPlanes}
            />
          </mesh>
          {lane.enemyLaneStatuses.length > 0 && (
            <LockedLaneHexOverlay z={ez} width={LANE_TILE_W} clipPlanes={clipPlanes} />
          )}
        </group>
      )}

      {/* Enemy-side independent center neon light bar (shared NEON_BAR_* constants, symmetric -Z) */}
      {enemyStripFaction && (
        <mesh
          position={[0, 0.062, -NEON_BAR_Z_OFFSET]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={halfDividerMats[enemyStripFaction]}
        >
          <planeGeometry args={[NEON_BAR_W, NEON_BAR_H]} />
        </mesh>
      )}

      {/* Center-Line Elemental Dynamic Clash (only when both opposing halves hold different active terrains) */}
      <CenterLineClashVfx
        laneIndex={lane.laneIndex}
        playerTerrain={lane.playerTerrain}
        enemyTerrain={lane.enemyTerrain}
        width={laneHalfWidth}
        clipPlanes={clipPlanes}
      />

      {/* Sequential Combat Focus Highlight — scoped to active/occupied half only */}
      {isCombatActive && (activeSide === 'PLAYER' ? hasPlayerHalf : hasEnemyHalf) && (
        <mesh
          position={[0, 0.11, activeSide === 'PLAYER' ? pz : ez]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[LANE_TILE_W + 0.06, LANE_TILE_H + 0.06]} />
          <meshBasicMaterial
            color={activeSide === 'PLAYER' ? '#4df5a2' : '#cf78ff'}
            transparent
            opacity={0.22}
            depthWrite={false}
            clippingPlanes={clipPlanes}
          />
        </mesh>
      )}
    </group>
  );
}

function ShockwaveMesh({
  shockwave,
  displaySlotCount,
  laneWindowStart,
  layout,
  clipPlanes,
}: {
  shockwave: ActiveShockwave;
  displaySlotCount: number;
  laneWindowStart: number;
  layout: AdaptiveLayout;
  clipPlanes: THREE.Plane[];
}) {
  const mat = useMemo(() => {
    const m = createOverrideShockwaveMaterial(getAtuaShaderColor(shockwave.faction));
    m.clippingPlanes = clipPlanes;
    return m;
  }, [shockwave.faction, clipPlanes]);

  useEffect(() => {
    return () => mat.dispose();
  }, [mat]);

  useFrame(() => {
    const elapsed = (performance.now() - shockwave.startedAt) / 650;
    mat.uniforms.uProgress.value = THREE.MathUtils.clamp(elapsed, 0, 1);
  });

  const x = getSideLaneX(shockwave.laneIndex, shockwave.side, displaySlotCount, laneWindowStart, layout);
  const z = getSideHalfZ(shockwave.side, layout);

  return (
    <mesh position={[x, 0.14, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
      <planeGeometry args={[LANE_TILE_W * 1.9, LANE_TILE_H * 1.35]} />
    </mesh>
  );
}

const DOMAIN_PARTICLE_COLOR: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#7bf5b3',
  TANGAROA: '#5ef0ff',
  TAWHIRIMATEA: '#7ac4ff',
  TUMATAUENGA: '#ff8b4a',
  WHIRO: '#c46eff',
};

function getSurgeIntensityForTier(tier: number): number {
  if (tier >= 10) return 1.0;
  if (tier >= 8) return 0.86;
  if (tier >= 6) return 0.7;
  if (tier >= 4) return 0.52;
  if (tier >= 2) return 0.34;
  return 0.25;
}

/**
 * Open Living Animated Full-Half Hero Realm (zero static perimeter box border).
 * Renders moody high-contrast faction shader animation spanning the entire half-viewport,
 * supports zero-404 drop-in /assets/arenas/hero_realm_* assets, and sweeps a luminous
 * elemental wave across the half on WHAKAPAPA_TRIGGERED / HERO_SKILL_FIRED.
 */
function HeroDomainHalf({
  side,
  faction,
  heroId,
  whakapapaTier,
  realmSurge,
  boardWidth,
  boardDepth,
}: {
  side: Side;
  faction: AtuaFaction;
  heroId: string;
  whakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  realmSurge?: RealmSurgeEvent | null;
  boardWidth: number;
  boardDepth: number;
}) {
  const sign: 1 | -1 = side === 'PLAYER' ? 1 : -1;
  const proceduralTex = useMemo(() => getHeroDomainBackdropTexture(faction, heroId), [faction, heroId]);
  const realmAsset = useMemo(() => resolveHeroRealmAsset(heroId, faction), [heroId, faction]);
  const realmMat = useMemo(
    () =>
      createHeroRealmMaterial({
        baseTexture: proceduralTex,
        faction,
        sideSign: sign,
      }),
    [proceduralTex, faction, sign]
  );

  // Clean zero-404 drop-in asset swap for .webm/.mov VideoTexture or .webp Texture
  useEffect(() => {
    if (realmAsset.kind === 'procedural' || !realmAsset.url) {
      realmMat.uniforms.uBaseMap.value = proceduralTex;
      return;
    }
    let disposed = false;
    let dynamicTex: THREE.Texture | null = null;
    let videoEl: HTMLVideoElement | null = null;

    if (realmAsset.kind === 'video') {
      videoEl = document.createElement('video');
      videoEl.src = realmAsset.url;
      videoEl.loop = true;
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.crossOrigin = 'anonymous';
      videoEl.play().catch(() => {});
      dynamicTex = new THREE.VideoTexture(videoEl);
      dynamicTex.colorSpace = THREE.SRGBColorSpace;
      realmMat.uniforms.uBaseMap.value = dynamicTex;
    } else if (realmAsset.kind === 'image') {
      const loader = new THREE.TextureLoader();
      loader.load(realmAsset.url, (loaded) => {
        if (disposed) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        dynamicTex = loaded;
        realmMat.uniforms.uBaseMap.value = loaded;
      });
    }

    return () => {
      disposed = true;
      realmMat.uniforms.uBaseMap.value = proceduralTex;
      if (dynamicTex) dynamicTex.dispose();
      if (videoEl) {
        videoEl.pause();
        videoEl.src = '';
      }
    };
  }, [realmAsset, proceduralTex, realmMat]);

  useEffect(() => {
    return () => realmMat.dispose();
  }, [realmMat]);

  const ptsRef = useRef<THREE.Points>(null);
  const ptsMatRef = useRef<THREE.PointsMaterial>(null);

  // Oversized seamless half-viewport planes ensuring full edge-to-edge coverage across ultrawide/zoom
  const backdropWidth = Math.max(boardWidth + 36, 56);
  const backdropDepth = Math.max(boardDepth * 0.5 + 24, 32);

  const particles = useMemo(
    () =>
      makeBoundedParticles(
        52,
        side === 'PLAYER' ? 13 : 37,
        boardWidth + 14,
        boardDepth * 0.5 + 10,
        1.7
      ),
    [boardWidth, boardDepth, side]
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    realmMat.uniforms.uTime.value = t;
    realmMat.uniforms.uWhakapapaTier.value = THREE.MathUtils.lerp(
      realmMat.uniforms.uWhakapapaTier.value as number,
      whakapapaTier,
      Math.min(1, delta * 4)
    );

    let surgeBoost = 0;
    if (realmSurge) {
      const progress = THREE.MathUtils.clamp((performance.now() - realmSurge.startedAt) / 1150, 0, 1);
      const intensity = realmSurge.kind === 'HERO_SKILL' ? 1.0 : getSurgeIntensityForTier(realmSurge.tier);
      realmMat.uniforms.uSurgeProgress.value = progress;
      realmMat.uniforms.uSurgeIntensity.value = intensity;
      surgeBoost = Math.sin(progress * Math.PI) * intensity;
    } else {
      realmMat.uniforms.uSurgeProgress.value = 1;
      realmMat.uniforms.uSurgeIntensity.value = 0;
    }

    if (ptsRef.current) {
      const speedMult = 1 + surgeBoost * 2.2;
      if (faction === 'TAWHIRIMATEA') {
        ptsRef.current.position.x = ((t * 1.15 * speedMult) % 3.2) - 1.6;
      } else if (faction === 'TANGAROA') {
        ptsRef.current.position.x = Math.sin(t * 0.72 * speedMult) * 0.58;
        ptsRef.current.position.z = sign * (boardDepth * 0.34) + Math.cos(t * 0.95) * 0.25;
      } else if (faction === 'TUMATAUENGA') {
        ptsRef.current.position.y = 0.08 + ((t * 0.24 * speedMult) % 0.9);
      } else {
        ptsRef.current.position.y = 0.14 + Math.sin(t * 0.65 * speedMult + sign) * 0.2;
      }
    }
    if (ptsMatRef.current) {
      ptsMatRef.current.opacity = Math.min(0.95, 0.38 + (whakapapaTier / 10) * 0.28 + surgeBoost * 0.35);
      ptsMatRef.current.size = (faction === 'TAWHIRIMATEA' ? 0.08 : 0.105) * (1 + surgeBoost * 0.35);
    }
  });

  return (
    <group>
      {/* Seamless open Living Animated Full-Half Hero Realm plane (no box border) */}
      <mesh
        position={[0, -0.045, sign * (backdropDepth / 2)]}
        rotation={[-Math.PI / 2, 0, side === 'ENEMY' ? Math.PI : 0]}
        material={realmMat}
        receiveShadow
      >
        <planeGeometry args={[backdropWidth, backdropDepth]} />
      </mesh>

      {/* Bounded faction-specific ambient realm particles (surge faster on Whakapapa/Hero Skill) */}
      <points ref={ptsRef} position={[0, 0.14, sign * (boardDepth * 0.34)]}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={ptsMatRef}
          color={DOMAIN_PARTICLE_COLOR[faction]}
          size={faction === 'TAWHIRIMATEA' ? 0.08 : 0.105}
          transparent
          opacity={0.4}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

/**
 * Open Living Animated Full-Half Hero Realm 2.5D Battlefield
 * (zero static rectangular box frame, zero brown wooden board slab).
 */
export function WharenuiBoard({
  matchState,
  displaySlotCount,
  laneWindowStart = 0,
  layout: layoutProp,
  clipHalfWidth = 999,
  clipPlanes = [],
  showDeploySlot,
  draggingReadyCard,
  shockwaves,
  activeCombatLane,
  playerHeroFaction,
  enemyHeroFaction,
  playerHeroId,
  enemyHeroId,
  playerWhakapapaTier,
  enemyWhakapapaTier,
  playerRealmSurge,
  enemyRealmSurge,
}: WharenuiBoardProps) {
  const layout = layoutProp ?? getAdaptiveLayout(displaySlotCount);
  const { boardWidth, boardDepth, laneHalfWidth } = layout;
  const halfDividerMats = useMemo(() => {
    const map = {} as Record<AtuaFaction, THREE.ShaderMaterial>;
    for (const f of ATUA_FACTIONS) {
      map[f] = createHalfDividerStripMaterial(f);
    }
    return map;
  }, []);

  useEffect(() => {
    return () => {
      for (const f of ATUA_FACTIONS) {
        halfDividerMats[f].dispose();
      }
    };
  }, [halfDividerMats]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (const f of ATUA_FACTIONS) {
      halfDividerMats[f].uniforms.uTime.value = t;
      halfDividerMats[f].uniforms.uClipHalfW.value = clipHalfWidth;
    }
  });

  const nextPlayerLane = showDeploySlot ? getNextPlayerDeployLaneIndex(matchState) : -1;

  return (
    <group>
      {/* Split Hero-Aligned Living Animated Full-Half Realms (no perimeter box border) */}
      <HeroDomainHalf
        side="ENEMY"
        faction={enemyHeroFaction}
        heroId={enemyHeroId}
        whakapapaTier={enemyWhakapapaTier}
        realmSurge={enemyRealmSurge}
        boardWidth={boardWidth}
        boardDepth={boardDepth}
      />
      <HeroDomainHalf
        side="PLAYER"
        faction={playerHeroFaction}
        heroId={playerHeroId}
        whakapapaTier={playerWhakapapaTier}
        realmSurge={playerRealmSurge}
        boardWidth={boardWidth}
        boardDepth={boardDepth}
      />

      {/* Sleek unlit dark obsidian center kōwhaiwhai horizon bar separating Player/Enemy glow strips cleanly */}
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <boxGeometry args={[Math.max(boardWidth + 36, 56), 0.02, DIVIDER_GAP + 0.02]} />
        <meshStandardMaterial color="#0e131c" roughness={0.62} metalness={0.32} />
      </mesh>
      <mesh position={[0, 0.058, 0]} receiveShadow>
        <boxGeometry args={[Math.max(boardWidth + 36, 56), 0.012, 0.12]} />
        <meshStandardMaterial color="#212938" roughness={0.48} metalness={0.45} />
      </mesh>

      {(() => {
        const playerWpMask = matchState.lanes.map((l) =>
          isHalfWhakapapaConnected(matchState, l, 'PLAYER', playerHeroFaction)
        );
        const enemyWpMask = matchState.lanes.map((l) =>
          isHalfWhakapapaConnected(matchState, l, 'ENEMY', enemyHeroFaction)
        );
        return matchState.lanes.map((lane, idx) => (
          <DynamicLaneColumn
            key={lane.laneIndex}
            lane={lane}
            displaySlotCount={displaySlotCount}
            laneWindowStart={laneWindowStart}
            laneHalfWidth={laneHalfWidth}
            layout={layout}
            clipHalfWidth={clipHalfWidth}
            clipPlanes={clipPlanes}
            isCombatActive={activeCombatLane === lane.laneIndex}
            activeSide={matchState.activeSide}
            halfDividerMats={halfDividerMats}
            playerHeroFaction={playerHeroFaction}
            enemyHeroFaction={enemyHeroFaction}
            playerIsWhakapapa={playerWpMask[idx]}
            playerMergeLeft={idx > 0 && playerWpMask[idx - 1]}
            playerMergeRight={idx < playerWpMask.length - 1 && playerWpMask[idx + 1]}
            enemyIsWhakapapa={enemyWpMask[idx]}
            enemyMergeLeft={idx > 0 && enemyWpMask[idx - 1]}
            enemyMergeRight={idx < enemyWpMask.length - 1 && enemyWpMask[idx + 1]}
            playerWhakapapaTier={playerWhakapapaTier}
            enemyWhakapapaTier={enemyWhakapapaTier}
            playerRealmSurge={playerRealmSurge}
            enemyRealmSurge={enemyRealmSurge}
          />
        ));
      })()}

      {nextPlayerLane !== -1 && (
        <DeployDropZoneTile
          laneIndex={nextPlayerLane}
          displaySlotCount={displaySlotCount}
          laneWindowStart={laneWindowStart}
          laneHalfWidth={laneHalfWidth}
          playerHalfZ={layout.playerHalfZ}
          dragging={draggingReadyCard}
          clipPlanes={clipPlanes}
        />
      )}

      {shockwaves.map((sw) => (
        <ShockwaveMesh
          key={sw.id}
          shockwave={sw}
          displaySlotCount={displaySlotCount}
          laneWindowStart={laneWindowStart}
          layout={layout}
          clipPlanes={clipPlanes}
        />
      ))}
    </group>
  );
}
