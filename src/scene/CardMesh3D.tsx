import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { CardDefinition, KillBorderTier, LaneUnit, Side } from '../engine/types';
import { buildUnitBadgeCanvas, resolveCardTextures } from './assetResolver';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from './boardLayout';
import { createPauaFresnelMaterial, createTaMokoMaterial, shouldShowMoko } from './shaders';

interface CardMesh3DProps {
  unit: LaneUnit;
  card: CardDefinition;
  position: [number, number, number];
  side: Side;
  mokoPreview: boolean;
  whakapapaActive: boolean;
  killBorder?: KillBorderTier;
  scale?: number;
  lungeTimestamp?: number;
  onSelect?: (unit: LaneUnit, card: CardDefinition) => void;
}

export function CardMesh3D({
  unit,
  card,
  position,
  side,
  mokoPreview,
  whakapapaActive,
  killBorder,
  scale = 1,
  lungeTimestamp,
  onSelect,
}: CardMesh3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const pointerTilt = useRef({ x: 0, y: 0 });
  const deployProgress = useRef(0);
  const [hovered, setHovered] = useState(false);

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
        faction: card.traits[0],
        hasMoko: shouldShowMoko(card, unit, mokoPreview),
        ignitionProgress: whakapapaActive || mokoPreview ? 1.0 : 0.15,
      }),
    [portrait, mokoMask, card]
  );

  const pauaMaterial = useMemo(() => createPauaFresnelMaterial(card), [card]);

  useEffect(() => {
    return () => {
      mokoMaterial.dispose();
      pauaMaterial.dispose();
    };
  }, [mokoMaterial, pauaMaterial]);

  useEffect(() => {
    const show = shouldShowMoko(card, unit, mokoPreview);
    mokoMaterial.uniforms.uHasMoko.value = show ? 1.0 : 0.0;
  }, [card, unit, mokoPreview, mokoMaterial]);

  const targetIgnition = mokoPreview ? 1.0 : whakapapaActive ? 0.92 : card.mokoTier === 'MYTHIC' ? 0.78 : 0.15;

  const baseRotationX = -Math.PI * 0.455; // Slight tilt toward the 24° camera for crisp readability
  const isPlayer = side === 'PLAYER';
  const dirZ = isPlayer ? -1 : 1;

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    mokoMaterial.uniforms.uTime.value = t;
    pauaMaterial.uniforms.uTime.value = t;

    const currentIgn = mokoMaterial.uniforms.uIgnitionProgress.value as number;
    mokoMaterial.uniforms.uIgnitionProgress.value = THREE.MathUtils.lerp(
      currentIgn,
      targetIgnition,
      Math.min(1, delta * 5)
    );

    if (!groupRef.current) return;

    // 0.2s snappy deploy slam bounce
    deployProgress.current = Math.min(1, deployProgress.current + delta * 4.5);
    const slam = 1 - deployProgress.current;
    const slamY = slam * slam * 1.15;

    // Optional lunge animation when ATTACK_RESOLVED fires for this lane & side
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

    const hoverLift = hovered ? 0.18 : 0;
    const idleFloat = Math.sin(t * 2 + position[0] * 1.3) * 0.015;

    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, position[0], Math.min(1, delta * 10));
    groupRef.current.position.y = THREE.MathUtils.lerp(
      groupRef.current.position.y,
      position[1] + slamY + lungeY + hoverLift + idleFloat,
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
    e.stopPropagation();
    const local = e.point;
    pointerTilt.current.x = THREE.MathUtils.clamp((local.x - position[0]) / (CARD_WIDTH * 0.5), -1, 1);
    pointerTilt.current.y = THREE.MathUtils.clamp((local.z - position[2]) / (CARD_HEIGHT * 0.5), -1, 1);
  };

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onSelect?.(unit, card);
  };

  const hasBarrier = unit.activeStatuses.some((s) => s.type === 'BARRIER' && (s.value ?? 0) > 0);
  const hasMakutu = unit.activeStatuses.some(
    (s) => s.type === 'MAKUTU_BACKLASH' || s.type === 'MAKUTU_SEAL' || s.type === 'BLIGHT'
  );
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

      {/* Portrait plane driven by Section 3 Tā Moko Emissive Mask Shader */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.002]} material={mokoMaterial}>
        <planeGeometry args={[CARD_WIDTH - 0.06, CARD_HEIGHT - 0.06]} />
      </mesh>

      {/* Carved faction frame layer (transparent cutout) */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.005]}>
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={frame} transparent depthWrite={false} />
      </mesh>

      {/* Dynamic ATK, HP, Barrier, and Status badges */}
      <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.009]}>
        <planeGeometry args={[CARD_WIDTH, CARD_HEIGHT]} />
        <meshBasicMaterial map={badgeTexture} transparent depthWrite={false} />
      </mesh>

      {/* Subtle defensive pounamu Barrier rim glow */}
      {hasBarrier && (
        <mesh position={[0, 0, 0]}>
          <ringGeometry args={[CARD_WIDTH * 0.56, CARD_WIDTH * 0.62, 32]} />
          <meshBasicMaterial color="#5ef5a8" transparent opacity={0.42} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Subtle violet Mākutu curse halo */}
      {hasMakutu && (
        <mesh position={[0, 0, -0.01]}>
          <ringGeometry args={[CARD_WIDTH * 0.52, CARD_WIDTH * 0.6, 6]} />
          <meshBasicMaterial color="#c459ff" transparent opacity={0.55} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Visual-only Kill Milestone Border aura */}
      {borderColor && (
        <mesh position={[0, 0, CARD_THICKNESS / 2 + 0.012]}>
          <planeGeometry args={[CARD_WIDTH + 0.08, CARD_HEIGHT + 0.08]} />
          <meshBasicMaterial color={borderColor} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
