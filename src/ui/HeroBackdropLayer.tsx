import { useEffect, useMemo, useRef, useState } from 'react';
import type { AtuaFaction, HeroDefinition } from '../engine/types';
import { resolveHeroBackdropAsset } from '../scene';

interface HeroBackdropLayerProps {
  hero: HeroDefinition | null;
}

type BackdropMode = 'empty' | 'static' | 'animated';

interface BackdropPalette {
  top: string;
  mid: string;
  bot: string;
  primary: string;
  secondary: string;
  glow: string;
}

const BACKDROP_PALETTES: Record<AtuaFaction, BackdropPalette> = {
  TANE_MAHUTA: {
    top: '#071f17',
    mid: '#0f3d2b',
    bot: '#050c0a',
    primary: '#3ef09b',
    secondary: '#f2d37b',
    glow: 'rgba(62, 240, 155, 0.28)',
  },
  TANGAROA: {
    top: '#051c29',
    mid: '#0c4357',
    bot: '#040c12',
    primary: '#2ce2f5',
    secondary: '#b8f7ff',
    glow: 'rgba(44, 226, 245, 0.28)',
  },
  TAWHIRIMATEA: {
    top: '#0b1429',
    mid: '#1b3159',
    bot: '#050912',
    primary: '#57adff',
    secondary: '#e0f1ff',
    glow: 'rgba(87, 173, 255, 0.3)',
  },
  TUMATAUENGA: {
    top: '#240b08',
    mid: '#521a12',
    bot: '#0c0505',
    primary: '#f2573b',
    secondary: '#f5be67',
    glow: 'rgba(242, 87, 59, 0.3)',
  },
  WHIRO: {
    top: '#140824',
    mid: '#341459',
    bot: '#07040d',
    primary: '#c073ff',
    secondary: '#e5bcff',
    glow: 'rgba(192, 115, 255, 0.3)',
  },
};

interface ParticleSeed {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  phase: number;
  alt: boolean;
}

function createSeededParticles(seedStr: string, count: number): ParticleSeed[] {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const next = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
  const list: ParticleSeed[] = [];
  for (let i = 0; i < count; i++) {
    list.push({
      x: next(),
      y: next(),
      size: 1.5 + next() * 3.8,
      speed: 0.025 + next() * 0.065,
      drift: (next() - 0.5) * 0.04,
      phase: next() * Math.PI * 2,
      alt: next() > 0.65,
    });
  }
  return list;
}

function drawKoruWatermark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  lineWidth: number,
  dir: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const turns = 1.95;
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns * dir;
    const rad = r * (1 - t * 0.84);
    const x = Math.cos(angle) * rad;
    const y = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawFactionEmblem(
  ctx: CanvasRenderingContext2D,
  faction: AtuaFaction,
  cx: number,
  cy: number,
  r: number,
  primary: string,
  secondary: string,
  time: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  if (faction === 'TANE_MAHUTA') {
    const sway = Math.sin(time * 0.7) * 0.05;
    ctx.rotate(sway);
    drawKoruWatermark(ctx, 0, 0, r * 0.72, primary, 5, 1);
    drawKoruWatermark(ctx, 0, 0, r * 0.44, secondary, 3, -1);
  } else if (faction === 'TANGAROA') {
    ctx.strokeStyle = primary;
    ctx.lineWidth = 4;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      const oy = i * r * 0.16;
      for (let x = -r * 0.78; x <= r * 0.78; x += 12) {
        const y = oy + Math.sin(x * 0.025 + time * 1.4 + i) * 14;
        if (x === -r * 0.78) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    drawKoruWatermark(ctx, 0, -r * 0.12, r * 0.34, secondary, 3.5, 1);
  } else if (faction === 'TAWHIRIMATEA') {
    ctx.rotate(time * 0.18);
    drawKoruWatermark(ctx, 0, 0, r * 0.76, primary, 4.5, 1);
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.85);
    ctx.lineTo(r * 0.06, -r * 0.1);
    ctx.lineTo(-r * 0.14, 0);
    ctx.lineTo(r * 0.2, r * 0.85);
    ctx.stroke();
  } else if (faction === 'TUMATAUENGA') {
    // Niho Taniwha war chevrons — strictly war & earth (NO lava)
    ctx.strokeStyle = primary;
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const s = r * (0.36 + i * 0.22);
      ctx.beginPath();
      ctx.moveTo(-s, s * 0.55);
      ctx.lineTo(0, -s * 0.72);
      ctx.lineTo(s, s * 0.55);
      ctx.stroke();
    }
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.88);
    ctx.lineTo(0, r * 0.76);
    ctx.stroke();
  } else {
    // Whiro Rarohenga eclipse & swirling runes
    ctx.strokeStyle = primary;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    drawKoruWatermark(ctx, 0, 0, r * 0.58, secondary, 3, -1);
    ctx.rotate(-time * 0.12);
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function renderBackdropFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  hero: HeroDefinition | null,
  particles: ParticleSeed[],
  time: number,
  animated: boolean
) {
  ctx.clearRect(0, 0, w, h);

  if (!hero) {
    // Refined quiet Wharehanga dark backdrop when Hero Slot is empty
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#171d29');
    bg.addColorStop(0.55, '#0c1018');
    bg.addColorStop(1, '#05070c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalAlpha = 0.09;
    drawKoruWatermark(ctx, w * 0.22, h * 0.46, Math.min(w, h) * 0.26, '#f1c96b', 4, 1);
    drawKoruWatermark(ctx, w * 0.78, h * 0.46, Math.min(w, h) * 0.26, '#f1c96b', 4, -1);
    ctx.restore();
    return;
  }

  const pal = BACKDROP_PALETTES[hero.faction];
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, pal.top);
  bg.addColorStop(0.52, pal.mid);
  bg.addColorStop(1, pal.bot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Horizon radial aura
  const pulse = animated ? 1 + Math.sin(time * 1.1) * 0.08 : 1;
  const cx = w * 0.5;
  const cy = h * 0.42;
  const rad = Math.max(w, h) * 0.46 * pulse;
  const aura = ctx.createRadialGradient(cx, cy, 20, cx, cy, rad);
  aura.addColorStop(0, pal.glow);
  aura.addColorStop(0.55, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, w, h);

  // Subtle carved kōwhaiwhai / Tā Moko flanking watermark arcs
  ctx.save();
  ctx.globalAlpha = animated ? 0.14 + Math.sin(time * 1.4) * 0.04 : 0.1;
  drawKoruWatermark(ctx, w * 0.12, h * 0.36, Math.min(w, h) * 0.3, pal.primary, 4, 1);
  drawKoruWatermark(ctx, w * 0.88, h * 0.36, Math.min(w, h) * 0.3, pal.secondary, 4, -1);
  ctx.restore();

  // Monumental center Atua crest emblem
  ctx.save();
  ctx.globalAlpha = animated ? 0.26 + Math.sin(time * 1.25) * 0.05 : 0.2;
  drawFactionEmblem(ctx, hero.faction, cx, cy, Math.min(w, h) * 0.34, pal.primary, pal.secondary, animated ? time : 0);
  ctx.restore();

  if (!animated) {
    // Static star-tier ambient grain sheen for 1★–4★ Heroes
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = pal.secondary;
    for (let i = 0; i < 24; i++) {
      const p = particles[i % particles.length];
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, p.size * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // ---- 5★ Mythic Living Animated Effects (60 FPS) ----
  // Sweeping elemental light wave ribbons
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = pal.primary;
  ctx.lineWidth = 2.4;
  for (let band = 0; band < 3; band++) {
    ctx.beginPath();
    const baseY = h * (0.28 + band * 0.22);
    for (let x = 0; x <= w; x += 28) {
      const wave =
        Math.sin(x * 0.0045 + time * (1.2 + band * 0.3) + band * 1.8) * 32 +
        Math.cos(x * 0.009 - time * 0.9) * 12;
      if (x === 0) ctx.moveTo(x, baseY + wave);
      else ctx.lineTo(x, baseY + wave);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Pulsing luminous Tā Moko / kōwhaiwhai shock rings radiating from center
  ctx.save();
  for (let rIdx = 0; rIdx < 2; rIdx++) {
    const p = (((time * 0.22 + rIdx * 0.5) % 1) + 1) % 1;
    const ringR = Math.max(0.5, p * Math.max(w, h) * 0.62);
    ctx.globalAlpha = (1 - p) * 0.22;
    ctx.strokeStyle = rIdx === 0 ? pal.primary : pal.secondary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Faction-specific animated atmosphere
  if (hero.faction === 'TANE_MAHUTA') {
    // Swaying golden-emerald canopy sunbeams
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const bx = w * (0.14 + i * 0.18) + Math.sin(time * 0.5 + i) * 28;
      const beamGrad = ctx.createLinearGradient(bx, 0, bx + 110, h * 0.85);
      beamGrad.addColorStop(0, 'rgba(130, 255, 185, 0.11)');
      beamGrad.addColorStop(1, 'rgba(130, 255, 185, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 35, 0);
      ctx.lineTo(bx + 55, 0);
      ctx.lineTo(bx + 190, h);
      ctx.lineTo(bx + 45, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (hero.faction === 'TAWHIRIMATEA') {
    // High-velocity diagonal storm wind streaks + periodic lightning arc
    ctx.save();
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.24;
    for (let i = 0; i < 16; i++) {
      const p = particles[i];
      const lx = ((p.x + time * (0.28 + p.speed * 2.2)) % 1.2 - 0.1) * w;
      const ly = ((p.y + time * 0.14) % 1.1) * h;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - 90, ly - 30);
      ctx.stroke();
    }
    const flashPhase = time % 3.6;
    if (flashPhase < 0.16) {
      ctx.globalAlpha = (1 - flashPhase / 0.16) * 0.65;
      ctx.strokeStyle = '#dff2ff';
      ctx.lineWidth = 2.6;
      const startX = w * (0.22 + ((Math.floor(time / 3.6) * 37) % 56) / 100);
      ctx.beginPath();
      ctx.moveTo(startX, 0);
      for (let seg = 1; seg <= 6; seg++) {
        const jx = startX + Math.sin(seg * 4.7 + Math.floor(time)) * 42;
        ctx.lineTo(jx, (h * 0.72 * seg) / 6);
      }
      ctx.stroke();
    }
    ctx.restore();
  } else if (hero.faction === 'TUMATAUENGA') {
    // Subtle war-dust crimson diagonal glow bands (strictly war & earth — NO lava)
    ctx.save();
    const dust = ctx.createLinearGradient(0, h, 0, h * 0.35);
    dust.addColorStop(0, 'rgba(242, 87, 59, 0.22)');
    dust.addColorStop(1, 'rgba(242, 87, 59, 0)');
    ctx.fillStyle = dust;
    ctx.fillRect(0, h * 0.35, w, h * 0.65);
    ctx.restore();
  }

  // Drifting deterministic Atua particles (~72 motes)
  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const rise = (p.y - time * p.speed) % 1;
    const py = (rise < 0 ? rise + 1 : rise) * h;
    const px = ((p.x + Math.sin(time * 0.9 + p.phase) * p.drift) % 1) * w;
    const alpha = 0.22 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.2 + p.phase));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.alt ? pal.secondary : pal.primary;
    ctx.beginPath();
    ctx.arc(px, py, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function BackdropSurface({ hero }: { hero: HeroDefinition | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const asset = useMemo(
    () => (hero ? resolveHeroBackdropAsset(hero.id, hero.starLevel === 5) : { kind: 'procedural' as const }),
    [hero]
  );
  const particles = useMemo(
    () => createSeededParticles(hero?.id ?? 'wharehanga_empty', 72),
    [hero?.id]
  );
  const isAnimated = Boolean(hero && hero.starLevel === 5);

  useEffect(() => {
    if (asset.kind !== 'procedural') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!isAnimated || prefersReduced) {
        renderBackdropFrame(ctx, width, height, hero, particles, 0, false);
      }
    };

    resize();
    window.addEventListener('resize', resize);

    if (isAnimated && !prefersReduced) {
      let startedAt: number | null = null;
      const loop = (now: number) => {
        if (startedAt === null) startedAt = now;
        const elapsed = Math.max(0, (now - startedAt) / 1000);
        renderBackdropFrame(ctx, width, height, hero, particles, elapsed, true);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [asset.kind, hero, isAnimated, particles]);

  if (asset.kind === 'video') {
    return (
      <video
        className="db3-backdrop-media"
        src={asset.url}
        autoPlay
        loop
        muted
        playsInline
      />
    );
  }
  if (asset.kind === 'image') {
    return (
      <img
        className="db3-backdrop-media"
        src={asset.url}
        alt=""
        draggable={false}
      />
    );
  }
  return <canvas ref={canvasRef} className="db3-backdrop-canvas" aria-hidden="true" />;
}

export function HeroBackdropLayer({ hero }: HeroBackdropLayerProps) {
  const [layers, setLayers] = useState<{
    current: HeroDefinition | null;
    previous: HeroDefinition | null;
    seq: number;
  }>({ current: hero, previous: null, seq: 0 });

  useEffect(() => {
    setLayers((prev) => {
      if ((prev.current?.id ?? null) === (hero?.id ?? null)) return prev;
      return { current: hero, previous: prev.current, seq: prev.seq + 1 };
    });
    const timer = window.setTimeout(() => {
      setLayers((prev) => (prev.previous ? { ...prev, previous: null } : prev));
    }, 420);
    return () => window.clearTimeout(timer);
  }, [hero?.id, hero]);

  const mode: BackdropMode = !hero
    ? 'empty'
    : hero.starLevel === 5
    ? 'animated'
    : 'static';

  return (
    <div
      className={`db3-hero-backdrop-root is-${mode}`}
      data-testid="deckbuilder-hero-backdrop"
      data-hero-id={hero?.id ?? 'none'}
      data-backdrop-mode={mode}
      aria-hidden="true"
    >
      {layers.previous !== null || layers.seq > 0 ? (
        layers.previous !== null && (
          <div key={`prev-${layers.seq - 1}`} className="db3-backdrop-layer is-fading-out">
            <BackdropSurface hero={layers.previous} />
          </div>
        )
      ) : null}
      <div key={`cur-${layers.seq}`} className="db3-backdrop-layer is-active">
        <BackdropSurface hero={layers.current} />
      </div>
      <div className="db3-backdrop-vignette" />
    </div>
  );
}
