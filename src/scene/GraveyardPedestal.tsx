import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine/catalog';
import type { AtuaFaction, Side } from '../engine/types';
import { resolveCardTextures } from './assetResolver';
import { getGraveyardAnchor } from './boardLayout';

interface GraveyardPedestalProps {
  side: Side;
  faction: AtuaFaction;
  visibleLaneCount: number;
  graveyard: string[];
  exiled: string[];
  isSealed: boolean;
  sealFlashTimestamp?: number;
  onOpen: (side: Side) => void;
}

const GY_FACTION_COLORS: Record<AtuaFaction, { bright: string; rim: string; bg: string }> = {
  TANE_MAHUTA: { bright: '#5ef5a8', rim: '#2cd688', bg: 'rgba(8, 26, 18, 0.95)' },
  TANGAROA: { bright: '#45ecff', rim: '#1bc4db', bg: 'rgba(7, 24, 32, 0.95)' },
  TAWHIRIMATEA: { bright: '#6bb8ff', rim: '#3d8cf5', bg: 'rgba(10, 18, 34, 0.95)' },
  TUMATAUENGA: { bright: '#ff704d', rim: '#d9452c', bg: 'rgba(32, 12, 10, 0.95)' },
  WHIRO: { bright: '#c97dff', rim: '#9e4cf5', bg: 'rgba(22, 10, 34, 0.95)' },
};

function createBadgeTexture(
  side: Side,
  faction: AtuaFaction,
  graveyardCount: number,
  exiledCount: number,
  isSealed: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 224;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 224);

  const pal = GY_FACTION_COLORS[faction];
  // High-DPI badge plate themed to Hero's Atua faction
  ctx.fillStyle = isSealed ? 'rgba(64, 14, 42, 0.95)' : pal.bg;
  ctx.strokeStyle = isSealed ? '#ff6488' : pal.bright;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 196, 26);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f2e6c8';
  ctx.font = 'bold 36px Georgia, serif';
  ctx.fillText(side === 'PLAYER' ? 'TE PŌ • PILE' : 'RAROHENGA', 256, 74, 446);

  ctx.fillStyle = isSealed ? '#ffb5c4' : '#ffffff';
  ctx.font = 'bold 58px system-ui, sans-serif';
  ctx.fillText(`GY ${graveyardCount}`, exiledCount > 0 ? 164 : 256, 148);

  if (exiledCount > 0) {
    ctx.fillStyle = '#ff8b9e';
    ctx.font = 'bold 50px system-ui, sans-serif';
    ctx.fillText(`EX ${exiledCount}`, 354, 148);
  }

  if (isSealed) {
    ctx.fillStyle = '#ffdb73';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('LOCKED • RĀHUI PŌ', 256, 192);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Physical 2.5D stone-carved Graveyard pedestal situated on the right flank of the 10-lane board.
 * Dynamically themed to the owning Hero's Atua faction across all 5 Atua palettes.
 */
export function GraveyardPedestal({
  side,
  faction,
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
    () => createBadgeTexture(side, faction, graveyard.length, exiled.length, isSealed),
    [side, faction, graveyard.length, exiled.length, isSealed]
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
  const pal = GY_FACTION_COLORS[faction];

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
      {/* Stepped carved obsidian pedestal with Hero-faction rim glow */}
      <mesh position={[0, -0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.14, 0.22, 1.56]} />
        <meshStandardMaterial
          color={hovered ? '#232a38' : '#131822'}
          roughness={0.56}
          metalness={0.32}
          emissive={new THREE.Color(isSealed ? '#ff4f78' : pal.rim)}
          emissiveIntensity={hovered ? 0.42 : 0.16}
        />
      </mesh>
      <mesh position={[0, 0.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.0, 0.1, 1.38]} />
        <meshStandardMaterial color="#1c2230" roughness={0.5} metalness={0.3} />
      </mesh>

      {/* Recessed Hero-faction diamond glyph rim */}
      <mesh position={[0, 0.156, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.48, 0.56, 4]} />
        <meshBasicMaterial
          color={isSealed ? '#ff4f78' : pal.bright}
          transparent
          opacity={hovered ? 0.95 : 0.62}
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
                color={isTop ? '#2a3140' : '#1d222e'}
                roughness={0.65}
                metalness={0.22}
                emissive={new THREE.Color(pal.rim)}
                emissiveIntensity={0.14}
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

      {/* Live high-DPI Graveyard + Exiled count badge hovering cleanly in front of pedestal */}
      <mesh position={[0, 0.58, 0.94]} rotation={[-0.34, 0, 0]}>
        <planeGeometry args={[1.38, 0.6]} />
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
