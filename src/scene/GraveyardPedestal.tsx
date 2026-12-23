import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine/catalog';
import type { Side } from '../engine/types';
import { resolveCardTextures } from './assetResolver';
import { getGraveyardAnchor } from './boardLayout';

interface GraveyardPedestalProps {
  side: Side;
  visibleLaneCount: number;
  graveyard: string[];
  exiled: string[];
  isSealed: boolean;
  sealFlashTimestamp?: number;
  onOpen: (side: Side) => void;
}

function createBadgeTexture(
  side: Side,
  graveyardCount: number,
  exiledCount: number,
  isSealed: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 112);

  // Badge plate
  ctx.fillStyle = isSealed ? 'rgba(64, 14, 42, 0.94)' : 'rgba(18, 20, 30, 0.9)';
  ctx.strokeStyle = isSealed ? '#ff6488' : side === 'PLAYER' ? '#5ef5a8' : '#c074ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 96, 14);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8dfc9';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(side === 'PLAYER' ? 'TE PŌ • PILE' : 'RAROHENGA', 128, 36);

  ctx.fillStyle = isSealed ? '#ffb5c4' : '#ffffff';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(`GY ${graveyardCount}`, exiledCount > 0 ? 84 : 128, 72);

  if (exiledCount > 0) {
    ctx.fillStyle = '#ff8b9e';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(`EX ${exiledCount}`, 178, 72);
  }

  if (isSealed) {
    ctx.fillStyle = '#ffdb73';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText('LOCKED • RĀHUI PŌ', 128, 96);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Physical 2.5D stone-carved Graveyard pedestal situated on the right flank of the 10-lane board.
 * Stacks miniature fallen card meshes, displays live Graveyard + Exiled count badges, clamps
 * glowing spectral lock chains when sealed, and opens the Graveyard Inspector Drawer onPointerUp.
 */
export function GraveyardPedestal({
  side,
  visibleLaneCount,
  graveyard,
  exiled,
  isSealed,
  sealFlashTimestamp,
  onOpen,
}: GraveyardPedestalProps) {
  const [hovered, setHovered] = useState(false);
  const sigilRef = useRef<THREE.Mesh>(null);
  const chainMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const anchor = getGraveyardAnchor(side, visibleLaneCount);
  const topCardId = graveyard.length > 0 ? graveyard[graveyard.length - 1] : null;
  const topCardTex = useMemo(() => {
    if (!topCardId) return null;
    try {
      const def = getCardDefinition(topCardId, DEFAULT_CATALOG);
      return resolveCardTextures(def).portrait;
    } catch {
      return null;
    }
  }, [topCardId]);

  const badgeTex = useMemo(
    () => createBadgeTexture(side, graveyard.length, exiled.length, isSealed),
    [side, graveyard.length, exiled.length, isSealed]
  );

  useEffect(() => {
    return () => {
      badgeTex.dispose();
    };
  }, [badgeTex]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (sigilRef.current && isSealed) {
      sigilRef.current.rotation.z = t * 0.8;
    }
    if (chainMatRef.current && isSealed) {
      const flashActive =
        sealFlashTimestamp !== undefined && performance.now() - sealFlashTimestamp < 520;
      chainMatRef.current.emissive.set(flashActive ? '#ff2a5f' : '#d6992e');
      chainMatRef.current.emissiveIntensity = flashActive ? 2.4 : 0.75 + Math.sin(t * 3.0) * 0.25;
    }
  });

  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onOpen(side);
  };

  const stackCount = Math.min(8, graveyard.length);
  const accentColor = side === 'PLAYER' ? '#2cd688' : '#a254ff';

  return (
    <group
      position={[anchor[0], 0, anchor[2]]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onPointerUp={handlePointerUp}
    >
      {/* Stepped carved stone / obsidian pedestal */}
      <mesh position={[0, -0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.48, 0.22, 1.88]} />
        <meshStandardMaterial
          color={hovered ? '#2d2833' : '#1f1c22'}
          roughness={0.62}
          metalness={0.28}
          emissive={hovered ? new THREE.Color(accentColor) : new THREE.Color('#000000')}
          emissiveIntensity={hovered ? 0.35 : 0}
        />
      </mesh>
      <mesh position={[0, 0.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.22, 0.1, 1.56]} />
        <meshStandardMaterial color="#2b2628" roughness={0.55} metalness={0.25} />
      </mesh>

      {/* Recessed faction rim border */}
      <mesh position={[0, 0.156, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.48, 0.56, 4]} />
        <meshBasicMaterial
          color={isSealed ? '#ff4f78' : accentColor}
          transparent
          opacity={hovered ? 0.9 : 0.45}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Physically stacked miniature fallen card meshes */}
      {Array.from({ length: stackCount }).map((_, idx) => {
        const isTop = idx === stackCount - 1;
        const y = 0.18 + idx * 0.048;
        const rotJitter = ((idx % 3) - 1) * 0.04;
        return (
          <group key={idx} position={[0, y, 0]} rotation={[0, rotJitter, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.88, 0.036, 1.22]} />
              <meshStandardMaterial
                color={isTop ? '#38303b' : '#262129'}
                roughness={0.72}
                metalness={0.18}
              />
            </mesh>
            {isTop && topCardTex && (
              <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[0.82, 1.16]} />
                <meshStandardMaterial
                  map={topCardTex}
                  color="#b8b0bd"
                  roughness={0.65}
                  emissive="#1a1220"
                  emissiveIntensity={0.25}
                />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Live Graveyard + Exiled count badge hovering cleanly in front of pedestal */}
      <mesh position={[0, 0.62, 1.04]} rotation={[-0.38, 0, 0]}>
        <planeGeometry args={[1.45, 0.64]} />
        <meshBasicMaterial map={badgeTex} transparent depthWrite={false} />
      </mesh>

      {/* Glowing spectral lock chains & Rāhui Pō sigil when Graveyard is sealed */}
      {isSealed && (
        <group position={[0, 0.25 + stackCount * 0.048, 0]}>
          <mesh rotation={[0, Math.PI / 4, 0]} castShadow>
            <boxGeometry args={[1.52, 0.09, 0.1]} />
            <meshStandardMaterial
              ref={chainMatRef}
              color="#221526"
              metalness={0.75}
              roughness={0.25}
              emissive="#d6992e"
              emissiveIntensity={0.85}
            />
          </mesh>
          <mesh rotation={[0, -Math.PI / 4, 0]} castShadow>
            <boxGeometry args={[1.52, 0.09, 0.1]} />
            <meshStandardMaterial
              color="#221526"
              metalness={0.75}
              roughness={0.25}
              emissive="#a83bff"
              emissiveIntensity={0.9}
            />
          </mesh>
          <mesh ref={sigilRef} position={[0, 0.18, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.24, 0.36, 6]} />
            <meshBasicMaterial color="#ff5e82" transparent opacity={0.9} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}
