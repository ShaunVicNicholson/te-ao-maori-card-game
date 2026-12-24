import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from '../engine/catalog';
import { getBoardFramingMetrics, getUnitActiveTraits } from '../engine/combatMath';
import type { AtuaFaction, MatchState, Side } from '../engine/types';
import { getCardBackTexture, resolveCardTextures } from './assetResolver';
import {
  getDeckAnchor,
  getHalfZ,
  getHeroAnchor,
  getLaneX,
  type ActiveCardDraw,
  type ActiveDodgeBlur,
  type ActiveExileBurst,
  type ActiveHeroStrike,
  type ActiveHookDrag,
  type ActiveLightningArc,
  type ActiveMauriOrb,
  type ActivePierceSlash,
  type ActiveResurrectionRise,
  type ActiveSkyDive,
  type ActiveWhakapapaPulse,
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
  cardDraws?: ActiveCardDraw[];
  whakapapaPulses?: ActiveWhakapapaPulse[];
  hookDrags?: ActiveHookDrag[];
  heroStrikes?: ActiveHeroStrike[];
  dodgeBlurs?: ActiveDodgeBlur[];
  lightningArcs?: ActiveLightningArc[];
  skyDives?: ActiveSkyDive[];
  pierceSlashes?: ActivePierceSlash[];
}

/**
 * Brief, non-blinking faction ground-aura pulse directly beneath matching deployed units
 * triggered momentarily when WHAKAPAPA_TRIGGERED fires (ZERO connecting lines to Heroes).
 */
function WhakapapaGroundPulse({
  position,
  color,
  startedAt,
  tier,
}: {
  position: [number, number, number];
  color: THREE.Color;
  startedAt: number;
  tier: number;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(() => {
    if (!ringRef.current || !matRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - startedAt) / 1050, 0, 1);
    const maxScale = tier >= 8 ? 1.9 : tier >= 6 ? 1.65 : tier >= 4 ? 1.45 : 1.25;
    ringRef.current.scale.setScalar(0.55 + t * maxScale);
    matRef.current.opacity = (1 - t) * 0.82;
  });

  return (
    <mesh ref={ringRef} position={[position[0], 0.09, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.55, 0.88, 32]} />
      <meshBasicMaterial
        ref={matRef}
        color={color}
        transparent
        opacity={0.82}
        side={THREE.DoubleSide}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

/**
 * Physical 2.5D card draw flight from that side's Deck Pile into their Hand:
 * - Player draw arcs toward bottom-center Hand and flips smoothly face-up mid-flight.
 * - Enemy draw arcs toward top-center Enemy Hand and remains STRICTLY face-down (card back only).
 */
function CardDrawFlight({
  draw,
  displaySlotCount,
}: {
  draw: ActiveCardDraw;
  displaySlotCount: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const cardBackTex = useMemo(() => getCardBackTexture(), []);
  const frontTex = useMemo(() => {
    if (draw.side !== 'PLAYER' || !draw.cardId) return null;
    try {
      const def = getCardDefinition(draw.cardId, DEFAULT_CATALOG);
      return resolveCardTextures(def).portrait;
    } catch {
      return null;
    }
  }, [draw.side, draw.cardId]);

  const start = useMemo(() => {
    const deckPos = getDeckAnchor(draw.side, displaySlotCount);
    return new THREE.Vector3(deckPos[0], deckPos[1] + 0.42, deckPos[2]);
  }, [draw.side, displaySlotCount]);

  const end = useMemo(() => {
    return draw.side === 'PLAYER'
      ? new THREE.Vector3(0, 1.05, 4.4)
      : new THREE.Vector3(0, 1.05, -4.15);
  }, [draw.side]);

  useFrame(() => {
    if (!groupRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - draw.startedAt) / 520, 0, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    groupRef.current.position.lerpVectors(start, end, ease);
    groupRef.current.position.y += Math.sin(t * Math.PI) * 1.45;

    // Player flips smoothly face-up; Enemy stays strictly face-down
    if (draw.side === 'PLAYER') {
      groupRef.current.rotation.set(-0.55 + t * 0.25, t * Math.PI, 0);
    } else {
      groupRef.current.rotation.set(-0.55, 0, 0);
    }
    const scale = 0.72 + Math.sin(t * Math.PI) * 0.28;
    groupRef.current.scale.setScalar(scale);
  });

  return (
    <group ref={groupRef} position={[start.x, start.y, start.z]}>
      {/* Card thickness core */}
      <mesh>
        <boxGeometry args={[0.88, 1.24, 0.04]} />
        <meshStandardMaterial color="#2b211a" roughness={0.6} metalness={0.25} />
      </mesh>
      {/* Back face (facing camera at rotation.y = 0) */}
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[0.84, 1.19]} />
        <meshStandardMaterial map={cardBackTex} roughness={0.4} metalness={0.22} />
      </mesh>
      {/* Front face (revealed ONLY when flipping for local Player) */}
      {draw.side === 'PLAYER' && frontTex && (
        <mesh position={[0, 0, -0.022]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.84, 1.19]} />
          <meshStandardMaterial map={frontTex} roughness={0.35} metalness={0.18} />
        </mesh>
      )}
    </group>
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

function DodgeMistRing({ blur, displaySlotCount }: { blur: ActiveDodgeBlur; displaySlotCount: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const x = getLaneX(blur.laneIndex, displaySlotCount);
  const z = getHalfZ(blur.side);
  useFrame(() => {
    if (!ref.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - blur.startedAt) / 480, 0, 1);
    ref.current.scale.setScalar(0.5 + t * 1.9);
    (ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.82;
  });
  return (
    <mesh ref={ref} position={[x, 0.42, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.3, 0.78, 24]} />
      <meshBasicMaterial color="#5ef2ff" transparent opacity={0.8} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

function ChainLightningBolt({ arc }: { arc: ActiveLightningArc }) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const tubes = useMemo(() => {
    return arc.targets.map((target, idx) => {
      const start = new THREE.Vector3(target[0], 4.6, target[2]);
      const mid1 = new THREE.Vector3(target[0] + (idx % 2 === 0 ? 0.35 : -0.35), 2.8, target[2] + 0.15);
      const mid2 = new THREE.Vector3(target[0] - (idx % 2 === 0 ? 0.25 : -0.25), 1.4, target[2] - 0.1);
      const end = new THREE.Vector3(target[0], 0.4, target[2]);
      const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
      return new THREE.TubeGeometry(curve, 16, 0.055, 5, false);
    });
  }, [arc.targets]);

  useEffect(() => () => tubes.forEach((g) => g.dispose()), [tubes]);

  useFrame(() => {
    if (!matRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - arc.startedAt) / 440, 0, 1);
    matRef.current.opacity = (1 - t) * (0.75 + Math.sin(t * 28) * 0.25);
  });

  return (
    <group>
      <meshBasicMaterial ref={matRef} color="#85d2ff" transparent opacity={0.95} depthWrite={false} />
      {tubes.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color="#85d2ff" transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

function SkyStrikeTrail({ dive }: { dive: ActiveSkyDive }) {
  const geometry = useMemo(() => {
    const start = new THREE.Vector3(dive.from[0], 3.4, dive.from[2]);
    const end = new THREE.Vector3(...dive.to);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 1.6;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    return new THREE.TubeGeometry(curve, 20, 0.11, 6, false);
  }, [dive.from, dive.to]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    if (!matRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - dive.startedAt) / 520, 0, 1);
    matRef.current.opacity = (1 - t) * 0.88;
  });

  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial ref={matRef} color="#4d9aff" transparent opacity={0.85} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  );
}

function PierceSlashBurst({ slash }: { slash: ActivePierceSlash }) {
  const gRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!gRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - slash.startedAt) / 460, 0, 1);
    const s = 0.4 + t * 1.9;
    gRef.current.scale.set(s, s, s);
  });
  return (
    <group ref={gRef} position={slash.position} rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
      <mesh>
        <planeGeometry args={[1.65, 0.22]} />
        <meshBasicMaterial color="#ff5c38" transparent opacity={0.92} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <planeGeometry args={[1.35, 0.14]} />
        <meshBasicMaterial color="#ffd07a" transparent opacity={0.85} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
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
}: {
  side: Side;
  faction: AtuaFaction;
  displaySlotCount: number;
  viewportWidth: number;
  viewportHeight: number;
  cameraZoom: number;
  active: boolean;
}) {
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const color = useMemo(() => getAtuaShaderColor(faction), [faction]);
  const anchor = getHeroAnchor(side, displaySlotCount, viewportWidth, viewportHeight, cameraZoom);

  useFrame((state) => {
    if (!active) return;
    const t = state.clock.elapsedTime;
    if (ring1Ref.current) {
      const p = (t * 0.9) % 1;
      ring1Ref.current.scale.setScalar(0.5 + p * 2.1);
      (ring1Ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.78;
    }
    if (ring2Ref.current) {
      const p = (t * 0.9 + 0.5) % 1;
      ring2Ref.current.scale.setScalar(0.5 + p * 2.1);
      (ring2Ref.current.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.62;
    }
  });

  if (!active) return null;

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
 * Line-free 5-Tier Whakapapa VFX (ground aura pulses + Hero crest flash + Tier 8/10 escalation),
 * physical CARD_DRAWN flights, and Stage 2 Combat Skill VFX.
 * ZERO blinking energy lines connecting cards to Hero portraits.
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
  cardDraws = [],
  whakapapaPulses = [],
  hookDrags = [],
  heroStrikes = [],
  dodgeBlurs = [],
  lightningArcs = [],
  skyDives = [],
  pierceSlashes = [],
}: BattleVfxProps) {
  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const groundPulses: Array<{
    key: string;
    position: [number, number, number];
    color: THREE.Color;
    startedAt: number;
    tier: number;
  }> = [];
  const skyBeams: Array<{ key: string; position: [number, number, number]; color: THREE.Color }> = [];
  let maxTierColor: THREE.Color | null = null;
  let maxTier = 0;

  const playerTier = metrics.playerActiveWhakapapaTier;
  const enemyTier = metrics.enemyActiveWhakapapaTier;

  for (const pulse of whakapapaPulses) {
    const heroColor = getAtuaShaderColor(pulse.faction);
    for (const lane of matchState.lanes) {
      const u = pulse.side === 'PLAYER' ? lane.playerSide : lane.enemySide;
      if (!u) continue;
      const activeTraits = getUnitActiveTraits(matchState, pulse.side, u, DEFAULT_CATALOG);
      if (!activeTraits.includes(pulse.faction)) continue;
      groundPulses.push({
        key: `${pulse.id}-${u.instanceId}`,
        position: [getLaneX(lane.laneIndex, displaySlotCount), 0.1, getHalfZ(pulse.side)],
        color: heroColor,
        startedAt: pulse.startedAt,
        tier: pulse.tier,
      });
    }
  }

  for (const side of ['PLAYER', 'ENEMY'] as const) {
    const heroState = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
    const heroDef = getHeroDefinition(heroState.definitionId, DEFAULT_CATALOG);
    const tier = side === 'PLAYER' ? playerTier : enemyTier;

    if (tier >= 8) {
      const heroColor = getAtuaShaderColor(heroDef.faction);
      if (tier > maxTier) {
        maxTier = tier;
        maxTierColor = heroColor;
      }
      if (tier >= 10) {
        for (const lane of matchState.lanes) {
          const u = side === 'PLAYER' ? lane.playerSide : lane.enemySide;
          if (!u) continue;
          const activeTraits = getUnitActiveTraits(matchState, side, u, DEFAULT_CATALOG);
          if (!activeTraits.includes(heroDef.faction)) continue;
          skyBeams.push({
            key: `beam-${side}-${u.instanceId}`,
            position: [getLaneX(lane.laneIndex, displaySlotCount), 0.42, getHalfZ(side)],
            color: heroColor,
          });
        }
      }
    }
  }

  const playerHeroDef = getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG);
  const enemyHeroDef = getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG);

  return (
    <group>
      {groundPulses.map((p) => (
        <WhakapapaGroundPulse
          key={p.key}
          position={p.position}
          color={p.color}
          startedAt={p.startedAt}
          tier={p.tier}
        />
      ))}

      {cardDraws.map((draw) => (
        <CardDrawFlight key={draw.id} draw={draw} displaySlotCount={displaySlotCount} />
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

      {dodgeBlurs.map((blur) => (
        <DodgeMistRing key={blur.id} blur={blur} displaySlotCount={displaySlotCount} />
      ))}

      {lightningArcs.map((arc) => (
        <ChainLightningBolt key={arc.id} arc={arc} />
      ))}

      {skyDives.map((dive) => (
        <SkyStrikeTrail key={dive.id} dive={dive} />
      ))}

      {pierceSlashes.map((slash) => (
        <PierceSlashBurst key={slash.id} slash={slash} />
      ))}

      <HauBreathSurge
        side="PLAYER"
        faction={playerHeroDef.faction}
        displaySlotCount={displaySlotCount}
        viewportWidth={viewportWidth}
        viewportHeight={viewportHeight}
        cameraZoom={cameraZoom}
        active={matchState.playerHero.currentMana >= 100}
      />
      <HauBreathSurge
        side="ENEMY"
        faction={enemyHeroDef.faction}
        displaySlotCount={displaySlotCount}
        viewportWidth={viewportWidth}
        viewportHeight={viewportHeight}
        cameraZoom={cameraZoom}
        active={matchState.enemyHero.currentMana >= 100}
      />
    </group>
  );
}
