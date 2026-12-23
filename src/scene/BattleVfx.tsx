import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from '../engine/catalog';
import { getBoardFramingMetrics } from '../engine/combatMath';
import type { AtuaFaction, MatchState, Side } from '../engine/types';
import {
  getHalfZ,
  getHeroAnchor,
  getLaneX,
  type ActiveExileBurst,
  type ActiveHeroStrike,
  type ActiveHookDrag,
  type ActiveMauriOrb,
  type ActiveResurrectionRise,
} from './boardLayout';
import { getAtuaShaderColor } from './shaders';

interface BattleVfxProps {
  matchState: MatchState;
  displaySlotCount: number;
  viewportWidth?: number;
  viewportHeight?: number;
  cameraZoom?: number;
  mauriOrbs: ActiveMauriOrb[];
  resurrectionRises: ActiveResurrectionRise[];
  exileBursts: ActiveExileBurst[];
  hookDrags?: ActiveHookDrag[];
  heroStrikes?: ActiveHeroStrike[];
}

function WhakapapaThread({
  from,
  to,
  color,
  tier,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: THREE.Color;
  tier: number;
}) {
  const geometry = useMemo(() => {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += tier >= 8 ? 1.55 : tier >= 6 ? 1.3 : tier >= 4 ? 1.0 : 0.72;
    const radius = tier >= 10 ? 0.068 : tier >= 8 ? 0.056 : tier >= 6 ? 0.048 : tier >= 4 ? 0.038 : 0.024;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    return new THREE.TubeGeometry(curve, 24, radius, 6, false);
  }, [from, to, tier]);

  useEffect(() => {
    return () => geometry.dispose();
  }, [geometry]);

  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((state) => {
    if (!matRef.current) return;
    const speed = tier >= 8 ? 7.0 : tier >= 6 ? 5.5 : tier >= 4 ? 4.2 : 2.8;
    const base = tier >= 8 ? 0.78 : tier >= 4 ? 0.65 : 0.5;
    matRef.current.opacity = Math.min(1, base + Math.sin(state.clock.elapsedTime * speed) * 0.22);
  });

  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial ref={matRef} color={color} transparent opacity={0.72} depthWrite={false} />
    </mesh>
  );
}

function SkyBeamPillar({ position, color }: { position: [number, number, number]; color: THREE.Color }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    const pulse = 0.85 + Math.sin(state.clock.elapsedTime * 5.0 + position[0]) * 0.2;
    ref.current.scale.set(pulse, 1, pulse);
  });
  return (
    <mesh ref={ref} position={[position[0], 3.8, position[2]]}>
      <cylinderGeometry args={[0.16, 0.42, 7.6, 12, 1, true]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.38}
        side={THREE.DoubleSide}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

function Tier8ShockwaveRing({ color }: { color: THREE.Color }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!ref.current) return;
    const p = (state.clock.elapsedTime * 0.45) % 1;
    ref.current.scale.setScalar(1 + p * 8.5);
    (ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.42;
  });
  return (
    <mesh ref={ref} position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.75, 0.92, 48]} />
      <meshBasicMaterial color={color} transparent opacity={0.4} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

function MauriSoulOrb({ orb }: { orb: ActiveMauriOrb }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const start = useMemo(() => new THREE.Vector3(...orb.from), [orb.from]);
  const end = useMemo(() => new THREE.Vector3(...orb.to), [orb.to]);

  useFrame(() => {
    if (!meshRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - orb.startedAt) / 720, 0, 1);
    meshRef.current.position.lerpVectors(start, end, t);
    meshRef.current.position.y += Math.sin(t * Math.PI) * 1.9;
    const s = (1 - t * 0.4) * (0.85 + Math.sin(t * Math.PI) * 0.45);
    meshRef.current.scale.setScalar(s);
  });

  return (
    <mesh ref={meshRef} position={orb.from}>
      <sphereGeometry args={[0.18, 12, 12]} />
      <meshBasicMaterial color={orb.color} transparent opacity={0.92} />
    </mesh>
  );
}

function ResurrectionSpiritCard({ rise }: { rise: ActiveResurrectionRise }) {
  const groupRef = useRef<THREE.Group>(null);
  const start = useMemo(() => new THREE.Vector3(...rise.from), [rise.from]);
  const end = useMemo(() => new THREE.Vector3(...rise.to), [rise.to]);

  useFrame(() => {
    if (!groupRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - rise.startedAt) / 760, 0, 1);
    groupRef.current.position.lerpVectors(start, end, t);
    groupRef.current.position.y += Math.sin(t * Math.PI) * 2.2;
    groupRef.current.rotation.y = t * Math.PI * 2;
    const s = 0.65 + Math.sin(t * Math.PI) * 0.45;
    groupRef.current.scale.setScalar(s);
  });

  return (
    <group ref={groupRef} position={rise.from}>
      <mesh>
        <boxGeometry args={[0.92, 1.28, 0.06]} />
        <meshBasicMaterial color={rise.color} transparent opacity={0.85} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.55, 0.72, 24]} />
        <meshBasicMaterial color="#ffe285" transparent opacity={0.8} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function ExileMistBurst({ burst }: { burst: ActiveExileBurst }) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!ringRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - burst.startedAt) / 700, 0, 1);
    ringRef.current.scale.setScalar(0.4 + t * 2.2);
    (ringRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
  });

  return (
    <mesh ref={ringRef} position={burst.position} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.25, 0.65, 6]} />
      <meshBasicMaterial color="#ff3a6e" transparent opacity={0.9} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

function HookDragLine({ drag }: { drag: ActiveHookDrag }) {
  const geometry = useMemo(() => {
    const start = new THREE.Vector3(...drag.from);
    const end = new THREE.Vector3(...drag.to);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 1.8;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    return new THREE.TubeGeometry(curve, 24, 0.06, 6, false);
  }, [drag.from, drag.to]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    if (!matRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - drag.startedAt) / 620, 0, 1);
    matRef.current.opacity = (1 - t) * 0.95;
  });

  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial ref={matRef} color="#ffd86e" transparent opacity={0.95} depthWrite={false} />
    </mesh>
  );
}

function HeroStrikeBurst({ strike }: { strike: ActiveHeroStrike }) {
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!ringRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - strike.startedAt) / 520, 0, 1);
    ringRef.current.scale.setScalar(0.35 + t * (1.8 + strike.hitIndex * 0.15));
    (ringRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.95;
  });

  return (
    <mesh ref={ringRef} position={strike.position} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.32, 0.72, 24]} />
      <meshBasicMaterial color="#ff9d47" transparent opacity={0.95} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

function HauBreathSurge({
  side,
  faction,
  displaySlotCount,
  viewportWidth,
  viewportHeight,
  cameraZoom,
  active,
  tier,
}: {
  side: Side;
  faction: AtuaFaction;
  displaySlotCount: number;
  viewportWidth: number;
  viewportHeight: number;
  cameraZoom: number;
  active: boolean;
  tier: number;
}) {
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const color = useMemo(() => getAtuaShaderColor(faction), [faction]);
  const anchor = getHeroAnchor(side, displaySlotCount, viewportWidth, viewportHeight, cameraZoom);

  useFrame((state) => {
    if (!active && tier < 4) return;
    const t = state.clock.elapsedTime;
    if (ring1Ref.current) {
      const p = (t * 0.9) % 1;
      ring1Ref.current.scale.setScalar(0.5 + p * (active ? 2.1 : 1.5));
      (ring1Ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * (active ? 0.78 : 0.45);
    }
    if (ring2Ref.current) {
      const p = (t * 0.9 + 0.5) % 1;
      ring2Ref.current.scale.setScalar(0.5 + p * (active ? 2.1 : 1.5));
      (ring2Ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * (active ? 0.62 : 0.35);
    }
  });

  if (!active && tier < 4) return null;

  return (
    <group position={[anchor[0], 0.2, anchor[2]]}>
      <mesh ref={ring1Ref} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.45, 0.62, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={ring2Ref} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.35, 0.52, 32]} />
        <meshBasicMaterial color="#f5d57a" transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Escalating 5-Tier Whakapapa VFX (2 / 4 / 6 / 8 / 10):
 * - Tier 2: thin glowing lineage threads
 * - Tier 4: brighter pulsing threads + Hero crest aura ring
 * - Tier 6: ambient arena dim (25%) + thicker Convergence Beams
 * - Tier 8: heavy arena dim (50%) + kōwhaiwhai shockwave ring + Tā Moko ignition
 * - Tier 10: full 10-card neon Tā Moko ignition + vertical Atua sky-beam pillars
 */
export function BattleVfx({
  matchState,
  displaySlotCount,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = 1.0,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  hookDrags = [],
  heroStrikes = [],
}: BattleVfxProps) {
  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const threads: Array<{ key: string; from: [number, number, number]; to: [number, number, number]; color: THREE.Color; tier: number }> = [];
  const skyBeams: Array<{ key: string; position: [number, number, number]; color: THREE.Color }> = [];
  let maxTierColor: THREE.Color | null = null;
  let maxTier = 0;

  const playerTier = metrics.playerActiveWhakapapaTier;
  const enemyTier = metrics.enemyActiveWhakapapaTier;

  for (const side of ['PLAYER', 'ENEMY'] as const) {
    const heroState = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
    const heroDef = getHeroDefinition(heroState.definitionId, DEFAULT_CATALOG);
    const matchingUnits: Array<{ laneIndex: number; instanceId: string }> = [];

    for (const lane of matchState.lanes) {
      const u = side === 'PLAYER' ? lane.playerSide : lane.enemySide;
      if (!u) continue;
      const def = getCardDefinition(u.cardId, DEFAULT_CATALOG);
      if (def.traits.includes(heroDef.faction)) {
        matchingUnits.push({ laneIndex: lane.laneIndex, instanceId: u.instanceId });
      }
    }

    const tier = side === 'PLAYER' ? playerTier : enemyTier;

    if (tier >= 2) {
      const color = getAtuaShaderColor(heroDef.faction);
      const heroAnchor = getHeroAnchor(side, displaySlotCount, viewportWidth, viewportHeight, cameraZoom);
      if (tier > maxTier) {
        maxTier = tier;
        maxTierColor = color;
      }

      for (const m of matchingUnits) {
        const pos: [number, number, number] = [getLaneX(m.laneIndex, displaySlotCount), 0.42, getHalfZ(side)];
        threads.push({
          key: `${side}-${m.instanceId}`,
          from: pos,
          to: heroAnchor,
          color,
          tier,
        });
        if (tier >= 10) {
          skyBeams.push({ key: `beam-${side}-${m.instanceId}`, position: pos, color });
        }
      }
      if (tier >= 10) {
        skyBeams.push({ key: `beam-hero-${side}`, position: heroAnchor, color });
      }
    }
  }

  const playerHeroDef = getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG);
  const enemyHeroDef = getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG);

  return (
    <group>
      {threads.map((th) => (
        <WhakapapaThread key={th.key} from={th.from} to={th.to} color={th.color} tier={th.tier} />
      ))}

      {maxTier >= 8 && maxTierColor && <Tier8ShockwaveRing color={maxTierColor} />}

      {skyBeams.map((b) => (
        <SkyBeamPillar key={b.key} position={b.position} color={b.color} />
      ))}

      {mauriOrbs.map((orb) => (
        <MauriSoulOrb key={orb.id} orb={orb} />
      ))}

      {resurrectionRises.map((rise) => (
        <ResurrectionSpiritCard key={rise.id} rise={rise} />
      ))}

      {exileBursts.map((burst) => (
        <ExileMistBurst key={burst.id} burst={burst} />
      ))}

      {hookDrags.map((drag) => (
        <HookDragLine key={drag.id} drag={drag} />
      ))}

      {heroStrikes.map((strike) => (
        <HeroStrikeBurst key={strike.id} strike={strike} />
      ))}

      <HauBreathSurge
        side="PLAYER"
        faction={playerHeroDef.faction}
        displaySlotCount={displaySlotCount}
        viewportWidth={viewportWidth}
        viewportHeight={viewportHeight}
        cameraZoom={cameraZoom}
        active={matchState.playerHero.currentMana >= 100}
        tier={playerTier}
      />
      <HauBreathSurge
        side="ENEMY"
        faction={enemyHeroDef.faction}
        displaySlotCount={displaySlotCount}
        viewportWidth={viewportWidth}
        viewportHeight={viewportHeight}
        cameraZoom={cameraZoom}
        active={matchState.enemyHero.currentMana >= 100}
        tier={enemyTier}
      />
    </group>
  );
}
