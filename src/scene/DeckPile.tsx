import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { AtuaFaction, Side } from '../engine/types';
import { getCardBackTexture } from './assetResolver';
import { getDeckAnchor } from './boardLayout';

interface DeckPileProps {
  side: Side;
  faction: AtuaFaction;
  visibleLaneCount: number;
  deckCount: number;
  title?: string;
}

const PEDESTAL_FACTION_COLORS: Record<AtuaFaction, { bright: string; rim: string; bg: string }> = {
  TANE_MAHUTA: { bright: '#5ef5a8', rim: '#2cd688', bg: 'rgba(8, 26, 18, 0.95)' },
  TANGAROA: { bright: '#45ecff', rim: '#1bc4db', bg: 'rgba(7, 24, 32, 0.95)' },
  TAWHIRIMATEA: { bright: '#6bb8ff', rim: '#3d8cf5', bg: 'rgba(10, 18, 34, 0.95)' },
  TUMATAUENGA: { bright: '#ff704d', rim: '#d9452c', bg: 'rgba(32, 12, 10, 0.95)' },
  WHIRO: { bright: '#c97dff', rim: '#9e4cf5', bg: 'rgba(22, 10, 34, 0.95)' },
};

function createDeckBadgeTexture(
  faction: AtuaFaction,
  deckCount: number,
  title: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 192);

  const pal = PEDESTAL_FACTION_COLORS[faction];
  ctx.fillStyle = deckCount === 0 ? 'rgba(32, 18, 20, 0.95)' : pal.bg;
  ctx.strokeStyle = pal.bright;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 164, 24);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f2e6c8';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText(title, 256, 70, 446);

  ctx.fillStyle = deckCount === 0 ? '#fca5a5' : '#fff7d6';
  ctx.font = 'bold 58px system-ui, sans-serif';
  ctx.fillText(`DECK ${deckCount}`, 256, 144);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Physical 2.5D Deck / Draw Pile on the inner right flank beside the arena rim.
 * Dynamically themed to the owning Hero's Atua faction palette across all 5 Atua.
 */
export function DeckPile({ side, faction, visibleLaneCount, deckCount, title }: DeckPileProps) {
  const anchor = getDeckAnchor(side, visibleLaneCount);
  const resolvedTitle = title ?? (side === 'PLAYER' ? 'TE PŪRANGA' : 'PŪRANGA HOARIRI');
  const cardBackTex = useMemo(() => getCardBackTexture(faction), [faction]);
  const badgeTex = useMemo(
    () => createDeckBadgeTexture(faction, deckCount, resolvedTitle),
    [faction, deckCount, resolvedTitle]
  );

  useEffect(() => {
    return () => {
      badgeTex.dispose();
    };
  }, [badgeTex]);

  const stackCount = Math.min(10, Math.max(0, deckCount));
  const pal = PEDESTAL_FACTION_COLORS[faction];

  return (
    <group position={[anchor[0], 0, anchor[2]]}>
      {/* Sleek dark obsidian deck plinth with Hero-faction rim accent */}
      <mesh position={[0, -0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.1, 0.22, 1.52]} />
        <meshStandardMaterial
          color="#121722"
          roughness={0.54}
          metalness={0.32}
          emissive={new THREE.Color(pal.rim)}
          emissiveIntensity={0.14}
        />
      </mesh>
      <mesh position={[0, 0.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.96, 0.09, 1.34]} />
        <meshStandardMaterial color="#1a2130" roughness={0.48} metalness={0.32} />
      </mesh>

      {/* Glowing Hero-faction pedestal rim border */}
      <mesh position={[0, 0.151, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.48, 0.55, 4]} />
        <meshBasicMaterial color={pal.bright} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      {/* Recessed empty-deck emblem visible once all cards are drawn */}
      {stackCount === 0 && (
        <mesh position={[0, 0.158, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.24, 0.32, 4]} />
          <meshBasicMaterial color={pal.bright} transparent opacity={0.45} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Dynamic 3D stack of face-down Hero-faction card backs shrinking with deckCount */}
      {Array.from({ length: stackCount }).map((_, idx) => {
        const isTop = idx === stackCount - 1;
        const y = 0.175 + idx * 0.042;
        const rotJitter = ((idx % 3) - 1) * 0.015;
        return (
          <group key={idx} position={[0, y, 0]} rotation={[0, rotJitter, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.86, 0.036, 1.2]} />
              <meshStandardMaterial
                color="#1c2230"
                roughness={0.52}
                metalness={0.34}
                emissive={new THREE.Color(pal.rim)}
                emissiveIntensity={0.22}
              />
            </mesh>
            {isTop && (
              <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[0.82, 1.15]} />
                <meshStandardMaterial map={cardBackTex} roughness={0.42} metalness={0.26} />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Floating high-DPI remaining-card count badge */}
      <mesh position={[0, 0.58, 0.92]} rotation={[-0.34, 0, 0]}>
        <planeGeometry args={[1.38, 0.52]} />
        <meshBasicMaterial map={badgeTex} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}
