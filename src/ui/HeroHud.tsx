import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CATALOG, getBoardFramingMetrics, getHeroDefinition, isGraveyardSealed } from '../engine';
import type { KillBorderTier, MatchState, Side } from '../engine/types';
import { getHeroPortraitDataUrl, resolveHeroPortraitAnimationAsset } from '../scene';
import type { LanguageMode } from './i18n';
import { ReoTerm } from './ReoTerm';
import type { HeroAbilityAnimState } from './useMatchSession';

interface HeroHudProps {
  matchState: MatchState;
  side: Side;
  lang: LanguageMode;
  heroLevel?: number;
  killBorder?: KillBorderTier;
  whakapapaFlashTs?: number;
  abilityAnim?: HeroAbilityAnimState;
  onOpenGraveyard?: (side: Side) => void;
  onInspectHero?: (side: Side) => void;
}

const SPARK_ANGLES = [0, 58, 118, 185, 248, 310] as const;

export function HeroHud({
  matchState,
  side,
  lang,
  heroLevel = 1,
  killBorder = 'NONE',
  whakapapaFlashTs,
  abilityAnim = null,
  onInspectHero,
}: HeroHudProps) {
  const [crestFlashing, setCrestFlashing] = useState(false);

  useEffect(() => {
    if (!whakapapaFlashTs) return;
    setCrestFlashing(true);
    const id = window.setTimeout(() => setCrestFlashing(false), 1150);
    return () => window.clearTimeout(id);
  }, [whakapapaFlashTs]);

  const hero = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
  const heroDef = getHeroDefinition(hero.definitionId, DEFAULT_CATALOG);
  const portraitUrl = useMemo(
    () => getHeroPortraitDataUrl(heroDef, { includeCaption: false }),
    [heroDef]
  );
  const portraitAnimAsset = useMemo(
    () => resolveHeroPortraitAnimationAsset(heroDef.id),
    [heroDef.id]
  );
  const sealed = isGraveyardSealed(matchState, side, DEFAULT_CATALOG);

  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const factionCount =
    side === 'PLAYER' ? metrics.playerWhakapapaCount : metrics.enemyWhakapapaCount;

  const hpPct = Math.max(0, Math.min(100, (hero.currentHp / hero.maxHp) * 100));
  const manaPct = Math.max(0, Math.min(100, hero.currentMana));
  const factionClassMap = {
    TANE_MAHUTA: 'tane',
    TANGAROA: 'tangaroa',
    TAWHIRIMATEA: 'tawhirimatea',
    TUMATAUENGA: 'tumatauenga',
    WHIRO: 'whiro',
  } as const;
  const facKey = factionClassMap[heroDef.faction];

  const activeAnimKind = abilityAnim?.kind ?? (crestFlashing ? 'WHAKAPAPA' : null);
  const animClass =
    activeAnimKind === 'HERO_SKILL'
      ? 'is-realm-surging is-ability-skill'
      : activeAnimKind === 'HERO_STRIKE'
      ? 'is-realm-surging is-ability-strike'
      : activeAnimKind === 'WHAKAPAPA'
      ? 'is-realm-surging is-ability-whakapapa'
      : '';

  return (
    <aside
      className={`hero-hud hero-hud-interactive kill-border-${killBorder} ${side === 'PLAYER' ? 'hero-player' : 'hero-enemy'} faction-${facKey} ${animClass}`}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${heroDef.name}`}
      data-testid={`${side.toLowerCase()}-hero-panel`}
      data-tutorial-target={side === 'PLAYER' ? 'player-hero-box' : undefined}
      data-hero-faction={heroDef.faction}
      data-hero-anim={activeAnimKind ?? 'IDLE'}
      onPointerUp={() => onInspectHero?.(side)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspectHero?.(side);
        }
      }}
    >
      {/* Enlarged Animation-Ready Hero Portrait Stage (overflow: visible for outer aura/burst VFX) */}
      <div className={`hero-portrait-stage crest-${facKey} ${activeAnimKind ? 'is-whakapapa-flash' : ''}`}>
        <div className="hero-outer-aura" aria-hidden="true" />
        <div className="hero-shockwave-ring" aria-hidden="true" />
        <div className="hero-burst-sparks" aria-hidden="true">
          {SPARK_ANGLES.map((deg, idx) => (
            <span
              key={deg}
              className="hero-burst-spark"
              style={{ '--spark-angle': `${deg}deg`, '--spark-delay': `${idx * 30}ms` } as React.CSSProperties}
            />
          ))}
        </div>

        <div className="hero-portrait-media-clip">
          {portraitAnimAsset.kind === 'video' ? (
            <video
              src={portraitAnimAsset.url}
              poster={portraitUrl}
              className="hero-portrait-img"
              autoPlay
              loop
              muted
              playsInline
            />
          ) : (
            <img src={portraitUrl} alt={heroDef.name} className="hero-portrait-img" draggable={false} />
          )}
          <div className="hero-ta-moko-flash" aria-hidden="true" />
          <div className="hero-portrait-scrim" aria-hidden="true" />

          {/* Top corner badges: Stars & Inspect */}
          <div className="hero-stage-top-badges">
            <span
              className={`hero-stars-pill ${facKey === 'tane' ? 'stars-tane' : 'stars-gold'}`}
              data-testid={`${side.toLowerCase()}-hero-stars`}
              aria-label={`${heroDef.starLevel} star hero`}
            >
              {'★'.repeat(heroDef.starLevel)}
            </span>
            <span className="hero-stage-top-right">
              <span className="hero-level-badge hero-stage-lv" data-testid={`${side.toLowerCase()}-hero-level`}>
                Lv {hero.level ?? heroLevel}
              </span>
              <span className="hero-inspect-icon hero-stage-inspect" aria-hidden="true">ⓘ</span>
            </span>
          </div>

          {sealed && <span className="hero-sealed-tag hero-stage-sealed">🔒 Rāhui</span>}

          {/* Single uncluttered Name & Reo Title overlay */}
          <div className="hero-stage-identity">
            <span className="hero-name">{heroDef.name}</span>
            <span className="hero-title">{heroDef.reoTitle}</span>
          </div>
        </div>
      </div>

      {/* Compact Vital Gauges & Whakapapa Tier Pips (Zero redundant Deck/GY/Hand counters) */}
      <div className="hero-vitals">
        <div className="bar-wrap" aria-label={`${heroDef.name} HP`}>
          <div className="bar-label">
            <span>HP</span>
            <span>
              {hero.currentHp} / {hero.maxHp}
            </span>
          </div>
          <div className="bar-track bar-track-lg">
            <div className={`bar-fill hp-${facKey}`} style={{ width: `${hpPct}%` }} />
          </div>
        </div>

        <div
          className={`bar-wrap ${hero.currentMana >= 100 ? 'mana-ready' : ''}`}
          aria-label={`${heroDef.name} Mana`}
          data-tutorial-target={side === 'PLAYER' ? 'player-hero-mana' : undefined}
        >
          <div className="bar-label">
            <span onPointerUp={(e) => e.stopPropagation()}>
              <ReoTerm term="Mana" lang={lang} />
            </span>
            <span>{hero.currentMana} / 100</span>
          </div>
          <div className="bar-track bar-track-mana">
            <div className="bar-fill mana-fill" style={{ width: `${manaPct}%` }} />
          </div>
        </div>

        <div className="hero-badges-5">
          <span className="wp-label" onPointerUp={(e) => e.stopPropagation()}>
            <ReoTerm term="Whakapapa" lang={lang} /> ({factionCount})
          </span>
          <div className="wp-tier-row">
            {([2, 4, 6, 8, 10] as const).map((tier) => {
              const isUnlocked = heroDef.learnedWhakapapaTiers.includes(tier);
              const isActive = isUnlocked && factionCount >= tier;
              return (
                <span
                  key={tier}
                  className={`whakapapa-tier-pip ${isActive ? 'active' : ''} ${!isUnlocked ? 'is-locked' : ''}`}
                  data-testid={`${side.toLowerCase()}-wp-pip-${tier}`}
                  title={
                    isUnlocked
                      ? `Whakapapa Tier ${tier}`
                      : `Locked on ${heroDef.starLevel}★ Hero`
                  }
                >
                  {isUnlocked ? tier : '🔒'}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
