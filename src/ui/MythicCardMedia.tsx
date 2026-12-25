import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AtuaFaction, CardDefinition } from '../engine/types';
import { resolveAnimatedCardAsset } from '../scene';

interface MythicCardMediaProps {
  card: CardDefinition;
  portraitSrc: string;
  className?: string;
  scrollRoot?: HTMLElement | null;
}

const MYTHIC_FACTION_HEX: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#3ef09b',
  TANGAROA: '#2ce2f5',
  TAWHIRIMATEA: '#57adff',
  TUMATAUENGA: '#f2573b',
  WHIRO: '#c073ff',
};

/**
 * Renders crisp static `<img>` for 1★–4★ cards with zero animation overhead,
 * and GPU-accelerated live animated visuals (plus zero-404 looping `.webm`/`.mov`
 * drop-in support and IntersectionObserver pause culling) exclusively for `5★` Mythics.
 */
export function MythicCardMedia({
  card,
  portraitSrc,
  className,
  scrollRoot,
}: MythicCardMediaProps) {
  const isMythic5 = card.rarity === 5;
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVisible, setIsVisible] = useState(true);

  const videoUrl = useMemo(
    () => (isMythic5 ? resolveAnimatedCardAsset(card.id) : null),
    [card.id, isMythic5]
  );

  useEffect(() => {
    if (!isMythic5) return;
    const node = wrapRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { root: scrollRoot ?? null, threshold: 0.02 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isMythic5, scrollRoot]);

  useEffect(() => {
    if (!isMythic5 || !videoUrl || !videoRef.current) return;
    if (isVisible) {
      videoRef.current.play().catch(() => {});
    } else {
      videoRef.current.pause();
    }
  }, [isMythic5, videoUrl, isVisible]);

  if (!isMythic5) {
    return (
      <img
        src={portraitSrc}
        alt={card.name}
        className={className}
        draggable={false}
      />
    );
  }

  const primary = MYTHIC_FACTION_HEX[card.traits[0]];
  const secondary = MYTHIC_FACTION_HEX[card.traits[1] ?? card.traits[0]];
  const style = {
    '--mythic-primary': primary,
    '--mythic-secondary': secondary,
  } as CSSProperties;

  return (
    <div
      ref={wrapRef}
      className={`mythic5-media ${card.traits.length > 1 ? 'is-multi-mythic' : ''} ${
        isVisible ? 'is-in-view' : 'is-paused'
      }`}
      data-mythic-animated="true"
      style={style}
    >
      {videoUrl ? (
        <video
          ref={videoRef}
          className={`${className ?? ''} mythic5-base-img`.trim()}
          src={videoUrl}
          poster={portraitSrc}
          autoPlay
          loop
          muted
          playsInline
        />
      ) : (
        <>
          <img
            src={portraitSrc}
            alt={card.name}
            className={`${className ?? ''} mythic5-base-img`.trim()}
            draggable={false}
          />
          <span className="mythic5-aura" aria-hidden="true" />
          <span className="mythic5-particles" aria-hidden="true" />
          <span className="mythic5-moko-shimmer" aria-hidden="true" />
          <span className="mythic5-paua-foil" aria-hidden="true" />
        </>
      )}
    </div>
  );
}
