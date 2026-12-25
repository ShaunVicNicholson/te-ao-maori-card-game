import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { AtuaFaction, CardDefinition, KillBorderTier, LaneUnit, Side } from '../engine/types';
import { buildUnitBadgeCanvas, resolveCardTextures } from './assetResolver';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from './boardLayout';
import {
  computeActiveSectorBits,
  createPauaFresnelMaterial,
  createTaMokoMaterial,
  getAtuaShaderColor,
  shouldShowMoko,
} from './shaders';

interface CardMesh3DProps {
  unit: LaneUnit;
  card: CardDefinition;
  position: [number, number, number];
  side: Side;
  mokoPreview: boolean;
  whakapapaActive: boolean;
  secondaryTraitActive?: boolean;
  activeTraits?: AtuaFaction[];
  activeTipuaForm?: AtuaFaction;
  killBorder?: KillBorderTier;
  scale?: number;
  clipHalfWidth?: number;
  clipPlanes?: THREE.Plane[];
  lungeTimestamp?: number;
  dodgeTimestamp?: number;
  tideSlide?: { fromX: number; startedAt: number };
  onSelect?: (unit: LaneUnit, card: CardDefinition) => void;
}

export function CardMesh3D({
  unit,
  card,
  position,
  side,
  mokoPreview,
  whakapapaActive,
  secondaryTraitActive = false,
  activeTraits,
  activeTipuaForm,
  killBorder,
  scale = 1,
  clipHalfWidth = 999,
  clipPlanes = [],
  lungeTimestamp,
  dodgeTimestamp,
  tideSlide,
  onSelect,
}: CardMesh3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const paralyzeRingRef = useRef<THREE.Mesh>(null);
  const pointerTilt = useRef({ x: 0, y: 0 });
  const deployProgress = useRef(0);
  const [hovered, setHovered] = useState(false);

  const isSectorMulti = card.traits.length >= 3;
  const isFiveTrait = card.traits.length >= 5;
  const isMultiTrait = card.traits.length > 1;
  const resolvedTipua = activeTipuaForm ?? card.traits[0];
  const effectiveActiveTraits =
    activeTraits && activeTraits.length > 0
      ? activeTraits
      : isFiveTrait
      ? [resolvedTipua]
      : secondaryTraitActive && card.traits[1]
      ? [card.traits[0], card.traits[1]]
      : [card.traits[0]];
  const activeSectorBits = computeActiveSectorBits(effectiveActiveTraits);
  const { portrait, frame, mokoMask } = useMemo(() => resolveCardTextures(card), [card]);

  const badgeTexture = useMemo(() => {
    const canvas = buildUnitBadgeCanvas(unit, card);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [unit, card]);

  useEffect(() => {
    return () => {
      badgeTexture.dispose();
    };
  }, [badgeTexture]);

  const mokoMaterial = useMemo(
    () =>
      createTaMokoMaterial({
        baseTexture: portrait,
        mokoMask,
        faction: isFiveTrait ? resolvedTipua : card.traits[0],
        secondaryFaction: card.traits[1],
        isMultiTrait: isMultiTrait && !isSectorMulti,
        isSectorMulti,
        activeSectorBits,
        primaryActive: true,
        secondaryActive: secondaryTraitActive,
        hasMoko: shouldShowMoko(card, unit, mokoPreview) || isMultiTrait,
        ignitionProgress: whakapapaActive || mokoPreview || isSectorMulti ? 1.0 : 0.15,
        secondaryIgnition: secondaryTraitActive || mokoPreview ? 1.0 : 0.0,
        isMythic5: card.rarity === 5,
      }),
    [portrait, mokoMask, card, isMultiTrait, isSectorMulti]
  );

  const pauaMaterial = useMemo(() => createPauaFresnelMaterial(card), [card]);

  useEffect(() => {
    return () => {
      mokoMaterial.dispose();
      pauaMaterial.dispose();
    };
  }, [mokoMaterial, pauaMaterial]);

  useEffect(() => {
    const show = shouldShowMoko(card, unit, mokoPreview) || isMultiTrait;
    mokoMaterial.uniforms.uHasMoko.value = show ? 1.0 : 0.0;
    mokoMaterial.uniforms.uSecondaryActive.value = secondaryTraitActive ? 1.0 : 0.0;
    if (isSectorMulti) {
      mokoMaterial.uniforms.uAtuaColor.value.copy(getAtuaShaderColor(effectiveActiveTraits[0]));
      mokoMaterial.uniforms.uActiveSectorBits.value = activeSectorBits;
      mokoMaterial.uniforms.uIgnitionProgress.value = isFiveTrait ? 1.65 : 1.2;
    }
  }, [card, unit, mokoPreview, mokoMaterial, isMultiTrait, isSectorMulti, isFiveTrait, activeSectorBits, effectiveActiveTraits, secondaryTraitActive]);

  const targetIgnition = mokoPreview
    ? 1.0
    : whakapapaActive
    ? 0.92
    : card.mokoTier === 'MYTHIC'
    ? 0.78
    : isMultiTrait
    ? 0.85
    : 0.15;
  const targetSecIgnition = mokoPreview ? (secondaryTraitActive ? 1.0 : 0.15) : secondaryTraitActive ? 0.95 : 0.0;

  const baseRotationX = -Math.PI * 0.455;
  const isPlayer = side === 'PLAYER';
  const dirZ = isPlayer ? -1 : 1;

  useEffect(() => {
    mokoMaterial.uniforms.uClipHalfW.value = clipHalfWidth;
    pauaMaterial.uniforms.uClipHalfW.value = clipHalfWidth;
  }, [clipHalfWidth, mokoMaterial, pauaMaterial]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    mokoMaterial.uniforms.uTime.value = t;
    pauaMaterial.uniforms.uTime.value = t;

    mokoMaterial.uniforms.uIgnitionProgress.value = THREE.MathUtils.lerp(
      mokoMaterial.uniforms.uIgnitionProgress.value as number,
      targetIgnition,
      Math.min(1, delta * 5)
    );
    mokoMaterial.uniforms.uSecondaryIgnition.value = THREE.MathUtils.lerp(
      mokoMaterial.uniforms.uSecondaryIgnition.value as number,
      targetSecIgnition,
      Math.min(1, delta * 5)
    );

    if (paralyzeRingRef.current) {
      paralyzeRingRef.current.rotation.z = t * 4.8;
    }

    if (!groupRef.current) return;

    deployProgress.current = Math.min(1, deployProgress.current + delta * 4.5);
    const slam = 1 - deployProgress.current;
    const slamY = slam * slam * 1.15;

    let lungeZ = 0;
    let lungeY = 0;
    if (lungeTimestamp) {
      const age = (performance.now() - lungeTimestamp) / 1000;
      if (age >= 0 && age < 0.36) {
        const arc = Math.sin((age / 0.36) * Math.PI);
        lungeZ = dirZ * arc * 0.65;
        lungeY = arc * 0.28;
      }
    }

    // DODGE_TRIGGERED turquoise water-mist sidestep blur offset
    let dodgeX = 0;
    if (dodgeTimestamp) {
      const age = (performance.now() - dodgeTimestamp) / 1000;
      if (age >= 0 && age < 0.42) {
        dodgeX = Math.sin((age / 0.42) * Math.PI) * 0.56;
      }
    }

    // TIDE_SHIFTED smooth horizontal wave-slide interpolation
    let desiredX = position[0] + dodgeX;
    let waveY = 0;
    if (tideSlide) {
      const p = THREE.MathUtils.clamp((performance.now() - tideSlide.startedAt) / 480, 0, 1);
      if (p < 1) {
        const ease = 1 - Math.pow(1 - p, 3);
        desiredX = THREE.MathUtils.lerp(tideSlide.fromX, position[0], ease);
        waveY = Math.sin(p * Math.PI) * 0.38;
      }
    }

    const hoverLift = hovered ? 0.12 : 0;
    const idleFloat = Math.sin(t * 2 + position[0] * 1.3) * 0.015;

    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, desiredX, Math.min(1, delta * 12));
    groupRef.current.position.y = THREE.MathUtils.lerp(
      groupRef.current.position.y,
      position[1] + slamY + lungeY + waveY + hoverLift + idleFloat,
      Math.min(1, delta * 12)
    );
    groupRef.current.position.z = THREE.MathUtils.lerp(
      groupRef.current.position.z,
      position[2] + lungeZ,
      Math.min(1, delta * 14)
    );

    groupRef.current.rotation.x = THREE.MathUtils.lerp(
      groupRef.current.rotation.x,
      baseRotationX + pointerTilt.current.y * 0.22,
      Math.min(1, delta * 10)
    );
    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      pointerTilt.current.x * 0.28,
      Math.min(1, delta * 10)
    );

    const nextScale = THREE.MathUtils.lerp(groupRef.current.scale.x, scale, Math.min(1, delta * 8));
    groupRef.current.scale.setScalar(nextScale);
  });

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (Math.abs(position[0]) > clipHalfWidth - 0.15) return;
    e.stopPropagation();
    const local = e.point;
    pointerTilt.current.x = THREE.MathUtils.clamp((local.x - position[0]) / (CARD_WIDTH * 0.5), -1, 1);
    pointerTilt.current.y = THREE.MathUtils.clamp((local.z - position[2]) / (CARD_HEIGHT * 0.5), -1, 1);
  };

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (Math.abs(position[0]) > clipHalfWidth - 0.15) return;
    e.stopPropagation();
    onSelect?.(unit, card);
  };

  const hasBarrier = unit.activeStatuses.some((s) => s.type === 'BARRIER' && (s.value ?? 0) > 0);
  const hasMakutu = unit.activeStatuses.some(
    (s) => s.type === 'MAKUTU_BACKLASH' || s.type === 'MAKUTU_SEAL' || s.type === 'BLIGHT'
  );
  const isFrozen = unit.activeStatuses.some((s) => s.type === 'FREEZE');
  const isParalyzed = unit.activeStatuses.some((s) => s.type === 'PARALYZE');

  const borderColor =
    killBorder === 'KILLS_100000'
      ? '#64f6ff'
      : killBorder === 'KILLS_10000'
      ? '#ffca4f'
      : killBorder === 'KILLS_1000'
      ? '#40f0a0'
      : killBorder === 'KILLS_100'
      ? '#d67a48'
      : null;

  return (
    <group
      ref={groupRef}
      position={[position[0], position[1] + 0.8, position[2]]}
      rotation={[baseRotationX, 0, 0]}
      onPointerOver={(e) => {
        if (Math.abs(position[0]) > clipHalfWidth - 0.15) return;
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => {
        setHovered(false);
        pointerTilt.current = { x: 0, y: 0 };
      }}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
    >
      {/* 0.05-unit thick card body with Fresnel pāua shell iridescence along bevels */}
      <mesh castShadow receiveShadow material={pauaMaterial}>
        <boxGeometry args={[CARD_WIDTH, CARD_HEIGHT, CARD_THICKNESS]} />
      </mesh>

      {/* Portrait plane driven by Single or Multi-Trait Split Tā Moko Shader */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.002]} material={mokoMaterial}>
        <planeGeometry args={[CARD_WIDTH - 0.06, CARD_HEIGHT - 0.06]} />
      </mesh>

      {/* Carved faction frame layer */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.005]}>
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={frame} transparent depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>

      {/* Dynamic ATK, HP, Barrier, and Status badges */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.009]}>
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={badgeTexture} transparent depthWrite={false} clippingPlanes={clipPlanes} />
      </mesh>

      {/* Crystalline frost lock overlay on FREEZE units */}
      {isFrozen && (
        <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.04]}>
          <octahedronGeometry args={[CARD_WIDTH * 0.62, 0]} />
          <meshStandardMaterial
            color="#9af4ff"
            emissive="#1a94b8"
            emissiveIntensity={0.45}
            transparent
            opacity={0.38}
            roughness={0.12}
            metalness={0.25}
            clippingPlanes={clipPlanes}
          />
        </mesh>
      )}

      {/* Crackling electric-blue static ring on PARALYZE units */}
      {isParalyzed && (
        <mesh ref={paralyzeRingRef} position={[0, 0, CARD_THICKNESS / 2 + 0.025]}>
          <ringGeometry args={[CARD_WIDTH * 0.5, CARD_WIDTH * 0.58, 8]} />
          <meshBasicMaterial color="#6bc6ff" transparent opacity={0.78} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
        </mesh>
      )}

      {/* Defensive pounamu Barrier rim glow */}
      {hasBarrier && (
        <mesh position={[0, 0, 0]}>
          <ringGeometry args={[CARD_WIDTH * 0.56, CARD_WIDTH * 0.62, 32]} />
          <meshBasicMaterial color="#5ef5a8" transparent opacity={0.42} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
        </mesh>
      )}

      {/* Violet Mākutu curse halo */}
      {hasMakutu && (
        <mesh position={[0, 0, -0.01]}>
          <ringGeometry args={[CARD_WIDTH * 0.52, CARD_WIDTH * 0.6, 6]} />
          <meshBasicMaterial color="#c459ff" transparent opacity={0.55} side={THREE.DoubleSide} clippingPlanes={clipPlanes} />
        </mesh>
      )}

      {/* Visual-only Kill Milestone Border aura */}
      {borderColor && (
        <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.012]}>
          <planeGeometry args={[CARD_WIDTH + 0.08, CARD_HEIGHT + 0.08]} />
          <meshBasicMaterial color={borderColor} transparent opacity={0.22} depthWrite={false} clippingPlanes={clipPlanes} />
        </mesh>
      )}
    </group>
  );
}
