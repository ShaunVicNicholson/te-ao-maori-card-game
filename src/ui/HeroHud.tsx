import { DEFAULT_CATALOG, getBoardFramingMetrics, getHeroDefinition, isGraveyardSealed } from '../engine';
import type { KillBorderTier, MatchState, Side } from '../engine/types';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { ReoTerm } from './ReoTerm';

interface HeroHudProps {
  matchState: MatchState;
  side: Side;
  lang: LanguageMode;
  heroLevel?: number;
  killBorder?: KillBorderTier;
  onOpenGraveyard?: (side: Side) => void;
  onInspectHero?: (side: Side) => void;
}

export function HeroHud({
  matchState,
  side,
  lang,
  heroLevel = 1,
  killBorder = 'NONE',
  onOpenGraveyard,
  onInspectHero,
}: HeroHudProps) {
  const s = UI_STRINGS[lang];
  const hero = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
  const heroDef = getHeroDefinition(hero.definitionId, DEFAULT_CATALOG);
  const deckCount = side === 'PLAYER' ? matchState.playerDeck.length : matchState.enemyDeck.length;
  const graveyardCount =
    side === 'PLAYER' ? matchState.playerGraveyard.length : matchState.enemyGraveyard.length;
  const exiledCount =
    side === 'PLAYER' ? matchState.playerExiled.length : matchState.enemyExiled.length;
  const sealed = isGraveyardSealed(matchState, side, DEFAULT_CATALOG);

  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const factionCount =
    side === 'PLAYER' ? metrics.playerWhakapapaCount : metrics.enemyWhakapapaCount;

  const hpPct = Math.max(0, Math.min(100, (hero.currentHp / hero.maxHp) * 100));
  const manaPct = Math.max(0, Math.min(100, hero.currentMana));
  const isTane = heroDef.faction === 'TANE_MAHUTA';

  return (
    <aside
      className={`hero-hud hero-hud-interactive kill-border-${killBorder} ${side === 'PLAYER' ? 'hero-player' : 'hero-enemy'} ${isTane ? 'faction-tane' : 'faction-whiro'}`}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${heroDef.name}`}
      data-testid={`${side.toLowerCase()}-hero-panel`}
      onPointerUp={() => onInspectHero?.(side)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspectHero?.(side);
        }
      }}
    >
      <div className="hero-header">
        <div className={`hero-crest ${isTane ? 'crest-tane' : 'crest-whiro'}`}>
          {isTane ? '🌿' : '🌑'}
        </div>
        <div className="hero-meta">
          <div className="hero-name-row">
            <span className="hero-name">{heroDef.name}</span>
            <span className="hero-inspect-icon" aria-hidden="true">ⓘ</span>
          </div>
          <div className="hero-title">{heroDef.reoTitle}</div>
          <div className="hero-rank-row">
            <span
              className={`hero-stars ${isTane ? 'stars-tane' : 'stars-gold'}`}
              data-testid={`${side.toLowerCase()}-hero-stars`}
              aria-label={`${heroDef.starLevel} star hero`}
            >
              {'★'.repeat(heroDef.starLevel)}
            </span>
            <span className="hero-level-badge" data-testid={`${side.toLowerCase()}-hero-level`}>
              Lv {hero.level ?? heroLevel}
            </span>
          </div>
        </div>
      </div>

      {/* HP Bar */}
      <div className="bar-wrap" aria-label={`${heroDef.name} HP`}>
        <div className="bar-label">
          <span>HP</span>
          <span>
            {hero.currentHp} / {hero.maxHp}
          </span>
        </div>
        <div className="bar-track">
          <div className={`bar-fill ${isTane ? 'hp-tane' : 'hp-whiro'}`} style={{ width: `${hpPct}%` }} />
        </div>
      </div>

      {/* 0–100 Mana Bar */}
      <div className={`bar-wrap ${hero.currentMana >= 100 ? 'mana-ready' : ''}`} aria-label={`${heroDef.name} Mana`}>
        <div className="bar-label">
          <span onPointerUp={(e) => e.stopPropagation()}>
            <ReoTerm term="Mana" lang={lang} />
          </span>
          <span>{hero.currentMana} / 100</span>
        </div>
        <div className="bar-track">
          <div className="bar-fill mana-fill" style={{ width: `${manaPct}%` }} />
        </div>
      </div>

      {/* 5-Tier Escalating Whakapapa indicator (2 / 4 / 6 / 8 / 10) */}
      <div className="hero-badges-5">
        <span className="wp-label" onPointerUp={(e) => e.stopPropagation()}>
          <ReoTerm term="Whakapapa" lang={lang} /> ({factionCount})
        </span>
        <div className="wp-tier-row">
          {([2, 4, 6, 8, 10] as const).map((tier) => (
            <span
              key={tier}
              className={`whakapapa-tier-pip ${factionCount >= tier ? 'active' : ''}`}
              title={`Whakapapa Tier ${tier}`}
            >
              {tier}
            </span>
          ))}
        </div>
      </div>

      {/* Counters: Deck, Graveyard, Enemy Hand */}
      <div className="zone-counters">
        <div className="zone-pill">
          <span className="zone-k">{s.deck}</span>
          <span className="zone-v">{deckCount}</span>
        </div>
        <button
          type="button"
          className={`zone-pill zone-btn ${sealed ? 'zone-sealed' : ''}`}
          data-testid={`${side.toLowerCase()}-graveyard-count`}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onOpenGraveyard?.(side);
          }}
          title="Open Graveyard Inspector"
        >
          <span className="zone-k">{sealed ? '🔒 GY' : s.graveyard}</span>
          <span className="zone-v">{graveyardCount}</span>
        </button>
        {exiledCount > 0 && (
          <div className="zone-pill zone-exiled" data-testid={`${side.toLowerCase()}-exiled-count`}>
            <span className="zone-k">Exiled</span>
            <span className="zone-v">{exiledCount}</span>
          </div>
        )}
        {side === 'ENEMY' && (
          <div className="zone-pill" data-testid="enemy-hand-count">
            <span className="zone-k">{s.hand}</span>
            <span className="zone-v">{matchState.enemyHandCount}</span>
          </div>
        )}
      </div>
    </aside>
  );
}
