import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine/catalog';
import type { AtuaFaction, LaneState, MatchState, Side } from '../engine/types';
import {
  getDeployDropZoneTexture,
  getHeroDomainBackdropTexture,
  getHeroDomainBorderTexture,
  getTerrainTexture,
} from './assetResolver';
import {
  DIVIDER_GAP,
  LANE_HALF_DEPTH,
  getAdaptiveLayout,
  getHalfZ,
  getLaneX,
  getNextPlayerDeployLaneIndex,
  type ActiveShockwave,
} from './boardLayout';
import {
  createHalfDividerStripMaterial,
  createOverrideShockwaveMaterial,
  getAtuaShaderColor,
} from './shaders';

interface WharenuiBoardProps {
  matchState: MatchState;
  displaySlotCount: number;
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
  laneIndex,
}: {
  terrain: AtuaFaction | 'NEUTRAL';
  oppTerrain: AtuaFaction | 'NEUTRAL';
  z: number;
  width: number;
  laneIndex: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ptsRef = useRef<THREE.Points>(null);
  const shimmerRef = useRef<THREE.Mesh>(null);
  const arcRef = useRef<THREE.Mesh>(null);

  const particles = useMemo(
    () => makeBoundedParticles(26, laneIndex + (z > 0 ? 1 : 17), width * 0.9, LANE_HALF_DEPTH * 0.85, 0.72),
    [laneIndex, z, width]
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
              <meshStandardMaterial color="#279e61" roughness={0.65} emissive="#0f3d24" emissiveIntensity={0.4} />
            </mesh>
            <mesh castShadow position={[0.08, 0.09, 0.04]} rotation={[0.4, 0, -0.5]}>
              <coneGeometry args={[0.08, 0.22, 5]} />
              <meshStandardMaterial color="#55e095" roughness={0.55} emissive="#1c6e41" emissiveIntensity={0.35} />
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
          <planeGeometry args={[width * 0.92, LANE_HALF_DEPTH * 0.92]} />
          <meshBasicMaterial color="#4bf0ff" transparent opacity={0.18} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
        {/* Polished coastal pāua shell accents */}
        {[-0.52, 0.52].map((ox, i) => (
          <mesh key={i} position={[ox, 0.06, i === 0 ? -0.86 : 0.86]} rotation={[0.2, i * 1.4, 0]}>
            <sphereGeometry args={[0.11, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
            <meshStandardMaterial color="#1ea8ba" emissive="#135c6b" emissiveIntensity={0.5} roughness={0.22} metalness={0.55} />
          </mesh>
        ))}
        {/* Foaming shoreline mist particles */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#b8f9ff" size={0.075} transparent opacity={0.68} depthWrite={false} />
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
            <meshStandardMaterial color="#2b3d5c" roughness={0.45} metalness={0.4} emissive="#2a68bd" emissiveIntensity={0.55} />
          </mesh>
        ))}
        {/* Crackling electric-blue static arc */}
        <mesh ref={arcRef} rotation={[-Math.PI / 2, 0, 0.45]} position={[0, 0.05, 0]}>
          <planeGeometry args={[width * 0.86, 0.055]} />
          <meshBasicMaterial color="#7fd0ff" transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
        {/* High-velocity wind streaks */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#a8dcff" size={0.08} transparent opacity={0.72} depthWrite={false} />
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
              <meshStandardMaterial color="#291712" roughness={0.82} emissive="#5c1f10" emissiveIntensity={0.22} />
            </mesh>
            <mesh castShadow position={[0.1, 0.12, 0.06]} rotation={[0.08, 0, -0.14]}>
              <cylinderGeometry args={[0.03, 0.045, 0.26, 6]} />
              <meshStandardMaterial color="#3b1e16" roughness={0.85} />
            </mesh>
          </group>
        ))}
        {/* Swirling crimson kōkōwai war-dust and cinder embers */}
        <points ref={ptsRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[particles, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#ff9d57" size={0.072} transparent opacity={0.72} depthWrite={false} />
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
            />
          </mesh>
        ))}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.5, 0.65, 6]} />
          <meshBasicMaterial color="#9c42f5" transparent opacity={0.22} side={THREE.DoubleSide} />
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
}: {
  laneIndex: number;
  playerTerrain: AtuaFaction | 'NEUTRAL';
  enemyTerrain: AtuaFaction | 'NEUTRAL';
  width: number;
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
      />
    </points>
  );
}

function LockedLaneHexOverlay({ z, width }: { z: number; width: number }) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ringRef.current) return;
    ringRef.current.rotation.z = state.clock.elapsedTime * 0.6;
  });

  return (
    <group position={[0, 0.08, z]}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.6, 6]} />
        <meshBasicMaterial color="#d25eff" transparent opacity={0.78} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 4]} position={[0, 0.01, 0]}>
        <planeGeometry args={[width * 0.82, 0.1]} />
        <meshBasicMaterial color="#ff6ce0" transparent opacity={0.72} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, -Math.PI / 4]} position={[0, 0.01, 0]}>
        <planeGeometry args={[width * 0.82, 0.1]} />
        <meshBasicMaterial color="#ff6ce0" transparent opacity={0.72} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function DeployDropZoneTile({
  laneIndex,
  displaySlotCount,
  laneHalfWidth,
  dragging,
}: {
  laneIndex: number;
  displaySlotCount: number;
  laneHalfWidth: number;
  dragging: boolean;
}) {
  const tex = useMemo(() => getDeployDropZoneTexture(), []);
  const groupRef = useRef<THREE.Group>(null);
  const targetX = getLaneX(laneIndex, displaySlotCount);
  const z = getHalfZ('PLAYER');

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, targetX, Math.min(1, delta * 9));
    const pulse = (dragging ? 1.04 : 1.0) + Math.sin(state.clock.elapsedTime * 3.5) * 0.025;
    groupRef.current.scale.set(pulse, 1, pulse);
  });

  return (
    <group ref={groupRef} position={[targetX, 0.07, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[laneHalfWidth * 0.96, LANE_HALF_DEPTH * 0.94]} />
        <meshBasicMaterial
          map={tex}
          transparent
          opacity={dragging ? 0.95 : 0.72}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function DynamicLaneColumn({
  lane,
  displaySlotCount,
  laneHalfWidth,
  isCombatActive,
  activeSide,
  halfDividerMats,
}: {
  lane: LaneState;
  displaySlotCount: number;
  laneHalfWidth: number;
  isCombatActive: boolean;
  activeSide: Side;
  halfDividerMats: Record<AtuaFaction, THREE.ShaderMaterial>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const playerHalfRef = useRef<THREE.Group>(null);
  const enemyHalfRef = useRef<THREE.Group>(null);
  const playerSpawn = useRef(0);
  const enemySpawn = useRef(0);
  const targetX = getLaneX(lane.laneIndex, displaySlotCount);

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
  });

  const pz = getHalfZ('PLAYER');
  const ez = getHalfZ('ENEMY');

  const getRough = (t: AtuaFaction | 'NEUTRAL') =>
    t === 'TANGAROA' ? 0.22 : t === 'WHIRO' ? 0.35 : t === 'TUMATAUENGA' ? 0.88 : 0.74;
  const getMetal = (t: AtuaFaction | 'NEUTRAL') =>
    t === 'TANGAROA' ? 0.42 : t === 'WHIRO' ? 0.25 : t === 'TAWHIRIMATEA' ? 0.2 : 0.08;

  return (
    <group ref={groupRef} position={[targetX, 0, 0]}>
      {/* Player Half — rendered ONLY when occupied or active terrain/status */}
      {hasPlayerHalf && (
        <group ref={playerHalfRef} scale={[0.01, 0.01, 0.01]}>
          <mesh position={[0, 0, pz]} receiveShadow>
            <boxGeometry args={[laneHalfWidth, 0.08, LANE_HALF_DEPTH]} />
            <meshStandardMaterial
              map={playerTex}
              roughness={getRough(lane.playerTerrain)}
              metalness={getMetal(lane.playerTerrain)}
              emissive={new THREE.Color(TERRAIN_EMISSIVE[lane.playerTerrain])}
              emissiveIntensity={lane.playerTerrain === 'NEUTRAL' ? 0 : 0.38}
            />
          </mesh>
          <TerrainProps
            terrain={lane.playerTerrain}
            oppTerrain={lane.enemyTerrain}
            z={pz}
            width={laneHalfWidth}
            laneIndex={lane.laneIndex}
          />
          {lane.playerLaneStatuses.length > 0 && <LockedLaneHexOverlay z={pz} width={laneHalfWidth} />}
        </group>
      )}

      {/* Player-side independent center divider light strip */}
      {playerStripFaction && (
        <mesh
          position={[0, 0.062, 0.085]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={halfDividerMats[playerStripFaction]}
        >
          <planeGeometry args={[laneHalfWidth * 0.94, 0.105]} />
        </mesh>
      )}

      {/* Enemy Half — rendered ONLY when occupied or active terrain/status (Zero Ghosting) */}
      {hasEnemyHalf && (
        <group ref={enemyHalfRef} scale={[0.01, 0.01, 0.01]}>
          <mesh position={[0, 0, ez]} receiveShadow>
            <boxGeometry args={[laneHalfWidth, 0.08, LANE_HALF_DEPTH]} />
            <meshStandardMaterial
              map={enemyTex}
              roughness={getRough(lane.enemyTerrain)}
              metalness={getMetal(lane.enemyTerrain)}
              emissive={new THREE.Color(TERRAIN_EMISSIVE[lane.enemyTerrain])}
              emissiveIntensity={lane.enemyTerrain === 'NEUTRAL' ? 0 : 0.38}
            />
          </mesh>
          <TerrainProps
            terrain={lane.enemyTerrain}
            oppTerrain={lane.playerTerrain}
            z={ez}
            width={laneHalfWidth}
            laneIndex={lane.laneIndex}
          />
          {lane.enemyLaneStatuses.length > 0 && <LockedLaneHexOverlay z={ez} width={laneHalfWidth} />}
        </group>
      )}

      {/* Enemy-side independent center divider light strip */}
      {enemyStripFaction && (
        <mesh
          position={[0, 0.062, -0.085]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={halfDividerMats[enemyStripFaction]}
        >
          <planeGeometry args={[laneHalfWidth * 0.94, 0.105]} />
        </mesh>
      )}

      {/* Center-Line Elemental Dynamic Clash (only when both opposing halves hold different active terrains) */}
      <CenterLineClashVfx
        laneIndex={lane.laneIndex}
        playerTerrain={lane.playerTerrain}
        enemyTerrain={lane.enemyTerrain}
        width={laneHalfWidth}
      />

      {/* Sequential Combat Focus Highlight — scoped to active/occupied half only */}
      {isCombatActive && (activeSide === 'PLAYER' ? hasPlayerHalf : hasEnemyHalf) && (
        <mesh
          position={[0, 0.11, activeSide === 'PLAYER' ? pz : ez]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[laneHalfWidth + 0.06, LANE_HALF_DEPTH + 0.06]} />
          <meshBasicMaterial
            color={activeSide === 'PLAYER' ? '#4df5a2' : '#cf78ff'}
            transparent
            opacity={0.22}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

function ShockwaveMesh({
  shockwave,
  displaySlotCount,
  laneHalfWidth,
}: {
  shockwave: ActiveShockwave;
  displaySlotCount: number;
  laneHalfWidth: number;
}) {
  const mat = useMemo(
    () => createOverrideShockwaveMaterial(getAtuaShaderColor(shockwave.faction)),
    [shockwave.faction]
  );

  useEffect(() => {
    return () => mat.dispose();
  }, [mat]);

  useFrame(() => {
    const elapsed = (performance.now() - shockwave.startedAt) / 650;
    mat.uniforms.uProgress.value = THREE.MathUtils.clamp(elapsed, 0, 1);
  });

  const x = getLaneX(shockwave.laneIndex, displaySlotCount);
  const z = getHalfZ(shockwave.side);

  return (
    <mesh position={[x, 0.14, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
      <planeGeometry args={[laneHalfWidth * 1.9, LANE_HALF_DEPTH * 1.35]} />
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

function getWhakapapaBorderGlow(tier: 0 | 2 | 4 | 6 | 8 | 10): number {
  switch (tier) {
    case 10:
      return 1.85;
    case 8:
      return 1.45;
    case 6:
      return 1.15;
    case 4:
      return 0.88;
    case 2:
      return 0.65;
    default:
      return 0.42;
  }
}

/**
 * Open atmospheric Hero-aligned domain half (backdrop plane, sleek glowing elemental U-border,
 * corner sigil caps, and bounded ambient particles) replacing the removed brown wooden board slab.
 */
function HeroDomainHalf({
  side,
  faction,
  heroId,
  whakapapaTier,
  boardWidth,
  boardDepth,
}: {
  side: Side;
  faction: AtuaFaction;
  heroId: string;
  whakapapaTier: 0 | 2 | 4 | 6 | 8 | 10;
  boardWidth: number;
  boardDepth: number;
}) {
  const sign = side === 'PLAYER' ? 1 : -1;
  const backdropTex = useMemo(() => getHeroDomainBackdropTexture(faction, heroId), [faction, heroId]);
  const borderTex = useMemo(() => getHeroDomainBorderTexture(faction, heroId), [faction, heroId]);
  const accentColor = useMemo(() => getAtuaShaderColor(faction), [faction]);
  const backdropEmissive = useMemo(() => new THREE.Color(TERRAIN_EMISSIVE[faction]), [faction]);

  const outerBorderMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const railMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const backdropMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const ptsRef = useRef<THREE.Points>(null);

  const backdropWidth = boardWidth + 16;
  const backdropDepth = boardDepth * 0.5 + 10;
  const halfRailLen = boardDepth * 0.5 - 0.06;
  const railCenterZ = sign * (DIVIDER_GAP * 0.5 + halfRailLen * 0.5 + 0.03);
  const outerBorderZ = sign * (boardDepth / 2 + 0.14);

  const particles = useMemo(
    () =>
      makeBoundedParticles(
        44,
        side === 'PLAYER' ? 13 : 37,
        boardWidth + 5.6,
        boardDepth * 0.5 + 3.2,
        1.45
      ),
    [boardWidth, boardDepth, side]
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const baseGlow = getWhakapapaBorderGlow(whakapapaTier);
    const pulse = whakapapaTier >= 4 ? Math.sin(t * (2.2 + whakapapaTier * 0.12)) * 0.14 : Math.sin(t * 1.1) * 0.04;
    const targetBorder = Math.max(0.28, baseGlow + pulse);
    const targetBg = 0.12 + (whakapapaTier / 10) * 0.26;
    const alpha = Math.min(1, delta * 5);

    if (outerBorderMatRef.current) {
      outerBorderMatRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        outerBorderMatRef.current.emissiveIntensity,
        targetBorder,
        alpha
      );
    }
    if (railMatRef.current) {
      railMatRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        railMatRef.current.emissiveIntensity,
        targetBorder * 0.9,
        alpha
      );
    }
    if (backdropMatRef.current) {
      backdropMatRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        backdropMatRef.current.emissiveIntensity,
        targetBg,
        alpha
      );
    }

    if (ptsRef.current) {
      if (faction === 'TAWHIRIMATEA') {
        ptsRef.current.position.x = ((t * 1.25) % 2.4) - 1.2;
      } else if (faction === 'TANGAROA') {
        ptsRef.current.position.x = Math.sin(t * 0.85) * 0.45;
        ptsRef.current.position.z = sign * (boardDepth * 0.28) + Math.cos(t * 1.1) * 0.2;
      } else if (faction === 'TUMATAUENGA') {
        ptsRef.current.position.y = 0.1 + ((t * 0.26) % 0.72);
      } else {
        ptsRef.current.position.y = 0.16 + Math.sin(t * 0.7 + sign) * 0.16;
      }
    }
  });

  const particleOpacity = 0.48 + (whakapapaTier / 10) * 0.34;

  return (
    <group>
      {/* Seamless open half-arena atmospheric backdrop plane */}
      <mesh
        position={[0, -0.045, sign * (backdropDepth / 2)]}
        rotation={[-Math.PI / 2, 0, side === 'ENEMY' ? Math.PI : 0]}
        receiveShadow
      >
        <planeGeometry args={[backdropWidth, backdropDepth]} />
        <meshStandardMaterial
          ref={backdropMatRef}
          map={backdropTex}
          roughness={0.86}
          metalness={0.1}
          emissive={backdropEmissive}
          emissiveIntensity={0.12}
        />
      </mesh>

      {/* Sleek carved elemental outer perimeter border */}
      <mesh position={[0, 0.025, outerBorderZ]} receiveShadow>
        <boxGeometry args={[boardWidth + 0.36, 0.12, 0.24]} />
        <meshStandardMaterial
          ref={outerBorderMatRef}
          map={borderTex}
          roughness={0.34}
          metalness={0.38}
          emissive={accentColor}
          emissiveIntensity={0.42}
        />
      </mesh>

      {/* Left & right half-scoped glowing perimeter rails */}
      {[-boardWidth / 2 - 0.12, boardWidth / 2 + 0.12].map((rx, idx) => (
        <mesh key={idx} position={[rx, 0.02, railCenterZ]} receiveShadow>
          <boxGeometry args={[0.16, 0.1, halfRailLen]} />
          <meshStandardMaterial
            ref={idx === 0 ? railMatRef : undefined}
            color="#0e131c"
            roughness={0.32}
            metalness={0.45}
            emissive={accentColor}
            emissiveIntensity={getWhakapapaBorderGlow(whakapapaTier) * 0.9}
          />
        </mesh>
      ))}

      {/* Sleek low elemental corner sigil caps (replaces tall brown wooden posts) */}
      {[-boardWidth / 2 - 0.14, boardWidth / 2 + 0.14].map((cx, idx) => (
        <mesh key={idx} position={[cx, 0.09, outerBorderZ]} rotation={[0, Math.PI / 4, 0]}>
          <octahedronGeometry args={[0.15, 0]} />
          <meshStandardMaterial
            color="#101824"
            roughness={0.22}
            metalness={0.65}
            emissive={accentColor}
            emissiveIntensity={Math.max(0.75, getWhakapapaBorderGlow(whakapapaTier))}
          />
        </mesh>
      ))}

      {/* Bounded faction-specific ambient domain particles */}
      <points ref={ptsRef} position={[0, 0.15, sign * (boardDepth * 0.28)]}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color={DOMAIN_PARTICLE_COLOR[faction]}
          size={faction === 'TAWHIRIMATEA' ? 0.085 : 0.105}
          transparent
          opacity={particleOpacity}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

/**
 * Open Split Hero-Domain 2.5D Battlefield (zero brown wooden board slab or timber rails).
 * Each Hero half displays its Atua domain backdrop, elemental outer perimeter border,
 * and Whakapapa-responsive ambient glow while preserving single-side lanes and independent
 * per-lane, per-half center divider lighting.
 */
export function WharenuiBoard({
  matchState,
  displaySlotCount,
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
}: WharenuiBoardProps) {
  const layout = getAdaptiveLayout(displaySlotCount);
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
    }
  });

  const nextPlayerLane = showDeploySlot ? getNextPlayerDeployLaneIndex(matchState) : -1;

  return (
    <group>
      {/* Split Hero-Aligned Domain Backgrounds & Glowing Elemental Perimeter Borders */}
      <HeroDomainHalf
        side="ENEMY"
        faction={enemyHeroFaction}
        heroId={enemyHeroId}
        whakapapaTier={enemyWhakapapaTier}
        boardWidth={boardWidth}
        boardDepth={boardDepth}
      />
      <HeroDomainHalf
        side="PLAYER"
        faction={playerHeroFaction}
        heroId={playerHeroId}
        whakapapaTier={playerWhakapapaTier}
        boardWidth={boardWidth}
        boardDepth={boardDepth}
      />

      {/* Sleek unlit dark obsidian center kōwhaiwhai horizon line (per-lane strips ignite independently above) */}
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <boxGeometry args={[boardWidth + 0.16, 0.025, DIVIDER_GAP + 0.02]} />
        <meshStandardMaterial color="#0e131c" roughness={0.62} metalness={0.32} />
      </mesh>
      <mesh position={[0, 0.055, 0]} receiveShadow>
        <boxGeometry args={[boardWidth + 0.12, 0.008, 0.03]} />
        <meshStandardMaterial color="#242c3b" roughness={0.48} metalness={0.45} />
      </mesh>

      {matchState.lanes.map((lane) => (
        <DynamicLaneColumn
          key={lane.laneIndex}
          lane={lane}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
          isCombatActive={activeCombatLane === lane.laneIndex}
          activeSide={matchState.activeSide}
          halfDividerMats={halfDividerMats}
        />
      ))}

      {nextPlayerLane !== -1 && (
        <DeployDropZoneTile
          laneIndex={nextPlayerLane}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
          dragging={draggingReadyCard}
        />
      )}

      {shockwaves.map((sw) => (
        <ShockwaveMesh
          key={sw.id}
          shockwave={sw}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
        />
      ))}
    </group>
  );
}
