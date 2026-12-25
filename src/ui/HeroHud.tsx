import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CATALOG, getBoardFramingMetrics, getHeroDefinition, isGraveyardSealed } from '../engine';
import type { KillBorderTier, MatchState, Side } from '../engine/types';
import { getHeroPortraitDataUrl } from '../scene';
import type { LanguageMode } from './i18n';
import { ReoTerm } from './ReoTerm';

interface HeroHudProps {
  matchState: MatchState;
  side: Side;
  lang: LanguageMode;
  heroLevel?: number;
  killBorder?: KillBorderTier;
  whakapapaFlashTs?: number;
  onOpenGraveyard?: (side: Side) => void;
  onInspectHero?: (side: Side) => void;
}

export function HeroHud({
  matchState,
  side,
  lang,
  heroLevel = 1,
  killBorder = 'NONE',
  whakapapaFlashTs,
  onInspectHero,
}: HeroHudProps) {
  const [crestFlashing, setCrestFlashing] = useState(false);

  useEffect(() => {
    if (!whakapapaFlashTs) return;
    setCrestFlashing(true);
    const id = window.setTimeout(() => setCrestFlashing(false), 1050);
    return () => window.clearTimeout(id);
  }, [whakapapaFlashTs]);

  const hero = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
  const heroDef = getHeroDefinition(hero.definitionId, DEFAULT_CATALOG);
  const portraitUrl = useMemo(() => getHeroPortraitDataUrl(heroDef), [heroDef]);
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

  return (
    <aside
      className={`hero-hud hero-hud-interactive kill-border-${killBorder} ${side === 'PLAYER' ? 'hero-player' : 'hero-enemy'} faction-${facKey}`}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${heroDef.name}`}
      data-testid={`${side.toLowerCase()}-hero-panel`}
      data-hero-faction={heroDef.faction}
      onPointerUp={() => onInspectHero?.(side)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspectHero?.(side);
        }
      }}
    >
      <div className="hero-header">
        <div className={`hero-portrait-frame crest-${facKey} ${crestFlashing ? 'is-whakapapa-flash' : ''}`}>
          <img src={portraitUrl} alt={heroDef.name} className="hero-portrait-img" draggable={false} />
          <span className="hero-level-badge hero-portrait-lv" data-testid={`${side.toLowerCase()}-hero-level`}>
            Lv {hero.level ?? heroLevel}
          </span>
        </div>
        <div className="hero-meta">
          <div className="hero-name-row">
            <span className="hero-name">{heroDef.name}</span>
            <span className="hero-inspect-icon" aria-hidden="true">ⓘ</span>
          </div>
          <div className="hero-title">{heroDef.reoTitle}</div>
          <div className="hero-rank-row">
            <span
              className={`hero-stars ${facKey === 'tane' ? 'stars-tane' : 'stars-gold'}`}
              data-testid={`${side.toLowerCase()}-hero-stars`}
              aria-label={`${heroDef.starLevel} star hero`}
            >
              {'★'.repeat(heroDef.starLevel)}
            </span>
            {sealed && <span className="hero-sealed-tag">🔒 Rāhui</span>}
          </div>
        </div>
      </div>

      {/* Chunky High-Contrast HP Bar */}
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

      {/* Chunky High-Contrast 0–100 Mana Bar */}
      <div className={`bar-wrap ${hero.currentMana >= 100 ? 'mana-ready' : ''}`} aria-label={`${heroDef.name} Mana`}>
        <div className="bar-label">
          <span onPointerUp={(e) => e.stopPropagation()}>
            <ReoTerm term="Mana" lang={lang} />
          </span>
          <span>{hero.currentMana} / 100</span>
        </div>
        <div className="bar-track bar-track-lg">
          <div className="bar-fill mana-fill" style={{ width: `${manaPct}%` }} />
        </div>
      </div>

      {/* 5-Tier Escalating Whakapapa indicator (2 / 4 / 6 / 8 / 10) */}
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
                {isUnlocked ? tier : `🔒`}
              </span>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
