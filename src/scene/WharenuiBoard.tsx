import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AtuaFaction, LaneState, MatchState, Side } from '../engine/types';
import { getDeployDropZoneTexture, getTerrainTexture, getTukutukuTexture } from './assetResolver';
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
  createKowhaiwhaiDividerMaterial,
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
}

function TerrainProps({ terrain, z }: { terrain: AtuaFaction | 'NEUTRAL'; z: number }) {
  if (terrain === 'TANE_MAHUTA') {
    return (
      <group position={[0, 0.04, z]}>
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
}: {
  lane: LaneState;
  displaySlotCount: number;
  laneHalfWidth: number;
  isCombatActive: boolean;
  activeSide: Side;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const spawnProgress = useRef(0);
  const targetX = getLaneX(lane.laneIndex, displaySlotCount);

  const playerTex = useMemo(
    () => getTerrainTexture(lane.playerTerrain, lane.laneIndex),
    [lane.playerTerrain, lane.laneIndex]
  );
  const enemyTex = useMemo(
    () => getTerrainTexture(lane.enemyTerrain, lane.laneIndex),
    [lane.enemyTerrain, lane.laneIndex]
  );

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    spawnProgress.current = Math.min(1, spawnProgress.current + delta * 4.5);
    const ease = 1 - Math.pow(1 - spawnProgress.current, 3);
    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, targetX, Math.min(1, delta * 9));
    groupRef.current.scale.set(ease, ease, ease);
  });

  const pz = getHalfZ('PLAYER');
  const ez = getHalfZ('ENEMY');

  return (
    <group ref={groupRef} position={[targetX, 0, 0]} scale={[0.01, 0.01, 0.01]}>
      {/* Player Half */}
      <mesh position={[0, 0, pz]} receiveShadow>
        <boxGeometry args={[laneHalfWidth, 0.08, LANE_HALF_DEPTH]} />
        <meshStandardMaterial
          map={playerTex}
          roughness={lane.playerTerrain === 'WHIRO' ? 0.35 : 0.78}
          metalness={lane.playerTerrain === 'WHIRO' ? 0.25 : 0.08}
          emissive={
            lane.playerTerrain === 'TANE_MAHUTA'
              ? new THREE.Color('#0c3b22')
              : lane.playerTerrain === 'WHIRO'
              ? new THREE.Color('#2b0f4a')
              : new THREE.Color('#000000')
          }
          emissiveIntensity={lane.playerTerrain === 'NEUTRAL' ? 0 : 0.38}
        />
      </mesh>
      <TerrainProps terrain={lane.playerTerrain} z={pz} />
      {lane.playerLaneStatuses.length > 0 && <LockedLaneHexOverlay z={pz} width={laneHalfWidth} />}

      {/* Enemy Half */}
      <mesh position={[0, 0, ez]} receiveShadow>
        <boxGeometry args={[laneHalfWidth, 0.08, LANE_HALF_DEPTH]} />
        <meshStandardMaterial
          map={enemyTex}
          roughness={lane.enemyTerrain === 'WHIRO' ? 0.35 : 0.78}
          metalness={lane.enemyTerrain === 'WHIRO' ? 0.25 : 0.08}
          emissive={
            lane.enemyTerrain === 'TANE_MAHUTA'
              ? new THREE.Color('#0c3b22')
              : lane.enemyTerrain === 'WHIRO'
              ? new THREE.Color('#2b0f4a')
              : new THREE.Color('#000000')
          }
          emissiveIntensity={lane.enemyTerrain === 'NEUTRAL' ? 0 : 0.38}
        />
      </mesh>
      <TerrainProps terrain={lane.enemyTerrain} z={ez} />
      {lane.enemyLaneStatuses.length > 0 && <LockedLaneHexOverlay z={ez} width={laneHalfWidth} />}

      {/* Sequential Combat Focus Highlight */}
      {isCombatActive && (
        <mesh position={[0, 0.11, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[laneHalfWidth + 0.08, LANE_HALF_DEPTH * 2 + DIVIDER_GAP + 0.12]} />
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

function AmbientGlowwormsAndMist({ boardWidth }: { boardWidth: number }) {
  const motesRef = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const count = 90;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const spreadX = ((i * 73) % 100) / 100;
      const spreadZ = ((i * 41) % 100) / 100;
      arr[i * 3] = (spreadX - 0.5) * (boardWidth + 3.2);
      arr[i * 3 + 1] = 0.25 + (((i * 29) % 100) / 100) * 1.8;
      arr[i * 3 + 2] = side * (2.55 + spreadZ * 1.45);
    }
    return arr;
  }, [boardWidth]);

  useFrame((state) => {
    if (!motesRef.current) return;
    const t = state.clock.elapsedTime;
    motesRef.current.position.y = Math.sin(t * 0.65) * 0.14;
    motesRef.current.rotation.y = Math.sin(t * 0.15) * 0.03;
  });

  return (
    <group>
      <points ref={motesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#76f7be" size={0.11} transparent opacity={0.78} depthWrite={false} />
      </points>

      {[-3.45, 3.45].map((z, idx) => (
        <mesh key={idx} position={[0, 0.05, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[boardWidth + 5.2, 2.2]} />
          <meshBasicMaterial color={idx === 0 ? '#2b1a42' : '#163829'} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Open carved Wharenui arena with ZERO pre-drawn empty lane boxes.
 * Dynamically manifests split-lane tiles on LANE_CREATED, auto-centers active lanes (1→10),
 * and shows ONE glowing "+ Deploy Drop Zone" tile during the Player's Deploy phase.
 */
export function WharenuiBoard({
  matchState,
  displaySlotCount,
  showDeploySlot,
  draggingReadyCard,
  shockwaves,
  activeCombatLane,
}: WharenuiBoardProps) {
  const layout = getAdaptiveLayout(displaySlotCount);
  const tukutukuTex = useMemo(() => getTukutukuTexture(), []);
  const dividerMat = useMemo(() => createKowhaiwhaiDividerMaterial(), []);

  useEffect(() => {
    return () => {
      dividerMat.dispose();
    };
  }, [dividerMat]);

  useFrame((state) => {
    dividerMat.uniforms.uTime.value = state.clock.elapsedTime;
    const activeCount = Math.max(1, matchState.lanes.length);
    dividerMat.uniforms.uVisibleLanes.value = activeCount;
    const laneColors = dividerMat.uniforms.uLaneColors.value as THREE.Color[];
    let clashes = 0;

    for (let i = 0; i < 10; i++) {
      const lane = matchState.lanes[i];
      if (!lane) {
        laneColors[i].set('#b59457');
        continue;
      }
      if (lane.playerTerrain !== 'NEUTRAL' && lane.enemyTerrain !== 'NEUTRAL' && lane.playerTerrain !== lane.enemyTerrain) {
        clashes += 1;
        laneColors[i].set('#f5cf6e');
      } else if (lane.playerTerrain === 'TANE_MAHUTA' || lane.enemyTerrain === 'TANE_MAHUTA') {
        laneColors[i].set('#26e88e');
      } else if (lane.playerTerrain === 'WHIRO' || lane.enemyTerrain === 'WHIRO') {
        laneColors[i].set('#ab4dff');
      } else {
        laneColors[i].set('#b59457');
      }
    }
    dividerMat.uniforms.uIntensity.value = 0.25 + clashes * 0.16;
  });

  const nextPlayerLane = showDeploySlot ? getNextPlayerDeployLaneIndex(matchState) : -1;
  const { boardWidth, boardDepth, laneHalfWidth } = layout;

  return (
    <group>
      {/* Open carved tōtara & obsidian Wharenui arena surface (NO pre-drawn empty lane boxes!) */}
      <mesh position={[0, -0.18, 0]} receiveShadow>
        <boxGeometry args={[boardWidth + 0.45, 0.28, boardDepth + 0.45]} />
        <meshStandardMaterial color="#191412" roughness={0.62} metalness={0.22} />
      </mesh>
      <mesh position={[0, -0.03, 0]} receiveShadow>
        <boxGeometry args={[boardWidth - 0.1, 0.02, boardDepth - 0.1]} />
        <meshStandardMaterial color="#201b18" roughness={0.78} metalness={0.12} />
      </mesh>

      {/* Tukutuku lattice top & bottom frame rails */}
      {[-boardDepth / 2 - 0.12, boardDepth / 2 + 0.12].map((z, idx) => (
        <mesh key={idx} position={[0, 0.04, z]} castShadow receiveShadow>
          <boxGeometry args={[boardWidth + 0.65, 0.24, 0.34]} />
          <meshStandardMaterial map={tukutukuTex} roughness={0.55} />
        </mesh>
      ))}

      {/* Side carved tōtara rails */}
      {[-boardWidth / 2 - 0.12, boardWidth / 2 + 0.12].map((x, idx) => (
        <mesh key={idx} position={[x, 0.06, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.34, 0.28, boardDepth + 0.4]} />
          <meshStandardMaterial color="#302117" roughness={0.58} metalness={0.18} />
        </mesh>
      ))}

      {/* Four carved corner pou pillars */}
      {[
        [-boardWidth / 2 - 0.16, -boardDepth / 2 - 0.16],
        [boardWidth / 2 + 0.16, -boardDepth / 2 - 0.16],
        [-boardWidth / 2 - 0.16, boardDepth / 2 + 0.16],
        [boardWidth / 2 + 0.16, boardDepth / 2 + 0.16],
      ].map(([px, pz], idx) => (
        <group key={idx} position={[px, 0.26, pz]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.18, 0.24, 0.72, 6]} />
            <meshStandardMaterial color="#3c281a" roughness={0.5} metalness={0.2} />
          </mesh>
          <mesh position={[0, 0.4, 0]}>
            <octahedronGeometry args={[0.13, 0]} />
            <meshStandardMaterial color="#e0be70" emissive="#8c6821" emissiveIntensity={0.6} roughness={0.28} metalness={0.7} />
          </mesh>
        </group>
      ))}

      {/* Glowing animated kōwhaiwhai center-line divider across active arena */}
      <mesh position={[0, 0.055, 0]} rotation={[-Math.PI / 2, 0, 0]} material={dividerMat}>
        <planeGeometry args={[boardWidth - 0.5, DIVIDER_GAP + 0.08]} />
      </mesh>

      {/* ONLY dynamically manifested active lanes (0 → 10) */}
      {matchState.lanes.map((lane) => (
        <DynamicLaneColumn
          key={lane.laneIndex}
          lane={lane}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
          isCombatActive={activeCombatLane === lane.laneIndex}
          activeSide={matchState.activeSide}
        />
      ))}

      {/* Single subtle glowing "+ Deploy Drop Zone" tile during Player's Deploy phase */}
      {nextPlayerLane !== -1 && (
        <DeployDropZoneTile
          laneIndex={nextPlayerLane}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
          dragging={draggingReadyCard}
        />
      )}

      {/* Instant Lane Terrain Override shatter shockwaves */}
      {shockwaves.map((sw) => (
        <ShockwaveMesh
          key={sw.id}
          shockwave={sw}
          displaySlotCount={displaySlotCount}
          laneHalfWidth={laneHalfWidth}
        />
      ))}

      <AmbientGlowwormsAndMist boardWidth={boardWidth} />
    </group>
  );
}
