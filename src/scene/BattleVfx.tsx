import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition, getHeroDefinition } from '../engine/catalog';
import { getBoardFramingMetrics, getUnitActiveTraits } from '../engine/combatMath';
import type { AtuaFaction, MatchState, Side } from '../engine/types';
import { getCardBackTexture, resolveCardTextures } from './assetResolver';
import {
  getAdaptiveLayout,
  getDeckAnchor,
  getGraveyardAnchor,
  getHandSlotAnchor,
  getHeroAnchor,
  getSideHalfZ,
  getSideLaneX,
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
  type ActiveSkyDive,
  type ActiveWhakapapaPulse,
  type AdaptiveLayout,
} from './boardLayout';
import { getAtuaShaderColor } from './shaders';

interface BattleVfxProps {
  matchState: MatchState;
  displaySlotCount: number;
  laneWindowStart?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  cameraZoom?: number;
  layout?: AdaptiveLayout;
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
 * Physical 2.5D card draw flight from that side's Deck Pile into their 5-Slot Hand Dock:
 * - Lifts off synchronously locked to the owning Hero's Atua card-back color (zero stale flash).
 * - Smoothly flips face-up mid-flight for BOTH Player and Enemy (open-hand tactical visibility).
 */
function CardDrawFlight({
  draw,
  displaySlotCount,
}: {
  draw: ActiveCardDraw;
  displaySlotCount: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  // Synchronously resolve faction-matched card-back texture & rim color BEFORE frame 0
  const cardBackTex = getCardBackTexture(draw.ownerHeroFaction);
  const rimColor = useMemo(() => getAtuaShaderColor(draw.ownerHeroFaction), [draw.ownerHeroFaction]);
  const frontTex = useMemo(() => {
    if (!draw.cardId) return null;
    try {
      const def = getCardDefinition(draw.cardId, DEFAULT_CATALOG);
      return resolveCardTextures(def).portrait;
    } catch {
      return null;
    }
  }, [draw.cardId]);

  const start = useMemo(() => {
    const deckPos = getDeckAnchor(draw.side, displaySlotCount);
    return new THREE.Vector3(deckPos[0], deckPos[1] + 0.42, deckPos[2]);
  }, [draw.side, displaySlotCount]);

  const end = useMemo(() => {
    const slotPos = getHandSlotAnchor(draw.side, draw.handIndex ?? 0);
    return new THREE.Vector3(slotPos[0], slotPos[1] + 0.35, slotPos[2]);
  }, [draw.side, draw.handIndex]);

  useFrame(() => {
    if (!groupRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - draw.startedAt) / 520, 0, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    groupRef.current.position.lerpVectors(start, end, ease);
    groupRef.current.position.y += Math.sin(t * Math.PI) * 1.45;

    // Both Player and Enemy draws lift face-down in ownerHeroFaction color and flip smoothly face-up
    groupRef.current.rotation.set(-0.55 + t * 0.25, t * Math.PI, 0);
    const scale = 0.72 + Math.sin(t * Math.PI) * 0.28;
    groupRef.current.scale.setScalar(scale);
  });

  return (
    <group
      ref={groupRef}
      position={[start.x, start.y, start.z]}
      rotation={[-0.55, 0, 0]}
      scale={[0.72, 0.72, 0.72]}
    >
      {/* Card thickness core tinted synchronously to owning Hero's Atua rim */}
      <mesh>
        <boxGeometry args={[0.88, 1.24, 0.04]} />
        <meshStandardMaterial
          color="#1d2230"
          roughness={0.5}
          metalness={0.32}
          emissive={rimColor}
          emissiveIntensity={0.32}
        />
      </mesh>
      {/* Back face (locked to ownerHeroFaction from frame 0) */}
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[0.84, 1.19]} />
        <meshStandardMaterial map={cardBackTex} roughness={0.4} metalness={0.22} />
      </mesh>
      {/* Front face (revealed smoothly as the card flips face-up into either Hand Dock) */}
      {frontTex && (
        <mesh position={[0, 0, -0.022]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.84, 1.19]} />
          <meshStandardMaterial map={frontTex} roughness={0.35} metalness={0.18} />
        </mesh>
      )}
    </group>
  );
}

/**
 * Send-to-Deck flight animation (`CARD_SENT_TO_DECK`):
 * - TOP: high arc landing on top of the flanking Deck Pile with a golden crest flash ring.
 * - BOTTOM: arcs down and slips beneath the Deck Pile base with a teal/obsidian slip trail.
 */
function CardSentToDeckFlight({
  sent,
  displaySlotCount,
  laneWindowStart = 0,
  layout,
}: {
  sent: ActiveCardSentToDeck;
  displaySlotCount: number;
  laneWindowStart?: number;
  layout: AdaptiveLayout;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const backTex = getCardBackTexture(sent.ownerHeroFaction);
  const isTop = sent.position === 'TOP';

  const start = useMemo(() => {
    if (sent.fromZone === 'BATTLEFIELD') {
      return new THREE.Vector3(
        getSideLaneX(sent.fromIndex, sent.side, displaySlotCount, laneWindowStart, layout),
        0.55,
        getSideHalfZ(sent.side, layout)
      );
    }
    if (sent.fromZone === 'HAND') {
      const p = getHandSlotAnchor(sent.side, sent.fromIndex);
      return new THREE.Vector3(p[0], p[1] + 0.35, p[2]);
    }
    const g = getGraveyardAnchor(sent.side, displaySlotCount);
    return new THREE.Vector3(g[0], g[1] + 0.35, g[2]);
  }, [sent, displaySlotCount, laneWindowStart]);

  const end = useMemo(() => {
    const d = getDeckAnchor(sent.side, displaySlotCount);
    return new THREE.Vector3(d[0], isTop ? d[1] + 0.65 : d[1] - 0.12, d[2]);
  }, [sent.side, displaySlotCount, isTop]);

  useFrame(() => {
    if (!groupRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - sent.startedAt) / 620, 0, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    groupRef.current.position.lerpVectors(start, end, ease);
    groupRef.current.position.y += isTop ? Math.sin(t * Math.PI) * 1.95 : -Math.sin(t * Math.PI) * 0.45;
    groupRef.current.rotation.set(-0.45, t * Math.PI * (isTop ? 1 : -1), 0);
    groupRef.current.scale.setScalar(0.86 - t * 0.22);

    if (flashRef.current) {
      const fp = THREE.MathUtils.clamp((t - 0.68) / 0.32, 0, 1);
      flashRef.current.visible = fp > 0;
      flashRef.current.scale.setScalar(0.5 + fp * 1.8);
      (flashRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - fp) * 0.92;
    }
  });

  return (
    <group>
      <group ref={groupRef} position={[start.x, start.y, start.z]}>
        <mesh>
          <boxGeometry args={[0.84, 1.18, 0.04]} />
          <meshStandardMaterial
            color="#1c2230"
            emissive={new THREE.Color(isTop ? '#f1c96b' : '#2dd4bf')}
            emissiveIntensity={0.55}
          />
        </mesh>
        <mesh position={[0, 0, 0.022]}>
          <planeGeometry args={[0.8, 1.14]} />
          <meshStandardMaterial map={backTex} roughness={0.4} metalness={0.25} />
        </mesh>
      </group>
      <mesh ref={flashRef} position={[end.x, end.y + 0.12, end.z]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.32, 0.68, 24]} />
        <meshBasicMaterial
          color={isTop ? '#ffe078' : '#32d9c8'}
          transparent
          opacity={0.9}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/**
 * Forced Discard flight animation (`CARD_DISCARDED`):
 * Lifts the card out of its 5-slot Hand position with a crimson/violet severance spark,
 * reveals Enemy card face-up mid-flight, and flings it into that side's flanking Graveyard pile.
 */
function CardDiscardedFlight({
  discard,
  displaySlotCount,
}: {
  discard: ActiveCardDiscarded;
  displaySlotCount: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const faceTex = useMemo(() => {
    try {
      const def = getCardDefinition(discard.cardId, DEFAULT_CATALOG);
      return resolveCardTextures(def).portrait;
    } catch {
      return getCardBackTexture(discard.ownerHeroFaction);
    }
  }, [discard.cardId, discard.ownerHeroFaction]);

  const start = useMemo(() => {
    const p = getHandSlotAnchor(discard.side, discard.handIndex);
    return new THREE.Vector3(p[0], p[1] + 0.35, p[2]);
  }, [discard.side, discard.handIndex]);

  const end = useMemo(() => {
    const g = getGraveyardAnchor(discard.side, displaySlotCount);
    return new THREE.Vector3(g[0], g[1] + 0.45, g[2]);
  }, [discard.side, displaySlotCount]);

  useFrame(() => {
    if (!groupRef.current) return;
    const t = THREE.MathUtils.clamp((performance.now() - discard.startedAt) / 620, 0, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    groupRef.current.position.lerpVectors(start, end, ease);
    groupRef.current.position.y += Math.sin(t * Math.PI) * 1.45;
    groupRef.current.rotation.set(-0.4, 0, t * 0.65);
    groupRef.current.scale.setScalar(0.92 - t * 0.28);
  });

  return (
    <group ref={groupRef} position={[start.x, start.y, start.z]}>
      <mesh>
        <boxGeometry args={[0.84, 1.18, 0.04]} />
        <meshStandardMaterial color="#2b1224" emissive="#e11d48" emissiveIntensity={0.62} />
      </mesh>
      <mesh position={[0, 0, 0.022]}>
        <planeGeometry args={[0.8, 1.14]} />
        <meshStandardMaterial map={faceTex} roughness={0.42} metalness={0.2} />
      </mesh>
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

function DodgeMistRing({
  blur,
  displaySlotCount,
  laneWindowStart = 0,
  layout,
}: {
  blur: ActiveDodgeBlur;
  displaySlotCount: number;
  laneWindowStart?: number;
  layout: AdaptiveLayout;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const x = getSideLaneX(blur.laneIndex, blur.side, displaySlotCount, laneWindowStart, layout);
  const z = getSideHalfZ(blur.side, layout);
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
  laneWindowStart = 0,
  viewportWidth = 1280,
  viewportHeight = 720,
  cameraZoom = 1.0,
  layout: layoutProp,
  mauriOrbs,
  resurrectionRises,
  exileBursts,
  cardDraws = [],
  sentToDecks = [],
  discardedCards = [],
  whakapapaPulses = [],
  hookDrags = [],
  heroStrikes = [],
  dodgeBlurs = [],
  lightningArcs = [],
  skyDives = [],
  pierceSlashes = [],
}: BattleVfxProps) {
  const layout = useMemo(
    () => layoutProp ?? getAdaptiveLayout(displaySlotCount, viewportWidth, viewportHeight, cameraZoom),
    [layoutProp, displaySlotCount, viewportWidth, viewportHeight, cameraZoom]
  );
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
        position: [
          getSideLaneX(lane.laneIndex, pulse.side, displaySlotCount, laneWindowStart, layout),
          0.1,
          getSideHalfZ(pulse.side, layout),
        ],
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
            position: [
              getSideLaneX(lane.laneIndex, side, displaySlotCount, laneWindowStart, layout),
              0.42,
              getSideHalfZ(side, layout),
            ],
            color: heroColor,
          });
        }
      }
    }
  }

  const playerHeroDef = getHeroDefinition(matchState.playerHero.definitionId, DEFAULT_CATALOG);
  const enemyHeroDef = getHeroDefinition(matchState.enemyHero.definitionId, DEFAULT_CATALOG);

  // Pre-warm both Hero faction card-back textures synchronously so frame 0 of CARD_DRAWN never flashes
  useMemo(() => {
    getCardBackTexture(playerHeroDef.faction);
    getCardBackTexture(enemyHeroDef.faction);
  }, [playerHeroDef.faction, enemyHeroDef.faction]);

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
        <CardDrawFlight
          key={`${draw.side}-${draw.ownerHeroFaction}-${draw.id}`}
          draw={draw}
          displaySlotCount={displaySlotCount}
        />
      ))}

      {sentToDecks.map((sent) => (
        <CardSentToDeckFlight
          key={sent.id}
          sent={sent}
          displaySlotCount={displaySlotCount}
          laneWindowStart={laneWindowStart}
          layout={layout}
        />
      ))}

      {discardedCards.map((disc) => (
        <CardDiscardedFlight
          key={disc.id}
          discard={disc}
          displaySlotCount={displaySlotCount}
        />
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
        <DodgeMistRing
          key={blur.id}
          blur={blur}
          displaySlotCount={displaySlotCount}
          laneWindowStart={laneWindowStart}
          layout={layout}
        />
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
