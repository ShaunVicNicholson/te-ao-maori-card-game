import { useEffect, useMemo } from 'react';
import { DEFAULT_CATALOG, getBoardFramingMetrics, getHeroDefinition } from '../engine';
import type { MatchState, Side } from '../engine/types';
import { getHeroPortraitDataUrl } from '../scene';
import { UI_STRINGS, type LanguageMode } from './i18n';

interface HeroDetailsModalProps {
  matchState: MatchState;
  side: Side;
  lang: LanguageMode;
  onClose: () => void;
}

const FACTION_LABELS: Record<string, string> = {
  TANE_MAHUTA: 'Tāne-mahuta • Ngahere',
  WHIRO: 'Whiro • Rarohenga',
  TANGAROA: 'Tangaroa • Moana',
  TAWHIRIMATEA: 'Tāwhirimātea • Storm',
  TUMATAUENGA: 'Tūmatauenga • War',
};

export function HeroDetailsModal({ matchState, side, lang, onClose }: HeroDetailsModalProps) {
  const s = UI_STRINGS[lang];
  const heroState = side === 'PLAYER' ? matchState.playerHero : matchState.enemyHero;
  const heroDef = getHeroDefinition(heroState.definitionId, DEFAULT_CATALOG);
  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const factionCount =
    side === 'PLAYER' ? metrics.playerWhakapapaCount : metrics.enemyWhakapapaCount;
  const activeTier =
    side === 'PLAYER' ? metrics.playerActiveWhakapapaTier : metrics.enemyActiveWhakapapaTier;

  const deckCount = side === 'PLAYER' ? matchState.playerDeck.length : matchState.enemyDeck.length;
  const graveyardCount =
    side === 'PLAYER' ? matchState.playerGraveyard.length : matchState.enemyGraveyard.length;
  const exiledCount =
    side === 'PLAYER' ? matchState.playerExiled.length : matchState.enemyExiled.length;

  const portraitUrl = useMemo(() => getHeroPortraitDataUrl(heroDef), [heroDef]);
  const isTane = heroDef.faction === 'TANE_MAHUTA';
  const hpPct = Math.max(0, Math.min(100, (heroState.currentHp / heroState.maxHp) * 100));
  const manaPct = Math.max(0, Math.min(100, heroState.currentMana));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${heroDef.name} Details`}
      data-testid="hero-details-modal"
      onPointerUp={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`hero-details-modal ${isTane ? 'faction-tane' : 'faction-whiro'}`}>
        <button
          type="button"
          className="hero-modal-close"
          data-testid="hero-modal-close"
          onClick={onClose}
          aria-label={s.close}
        >
          ×
        </button>

        <div className="hero-modal-top">
          <div className="hero-modal-portrait">
            <img src={portraitUrl} alt={heroDef.name} draggable={false} />
          </div>

          <div className="hero-modal-identity">
            <div className="hero-modal-faction-row">
              <span className={`hero-faction-pill ${isTane ? 'pill-tane' : 'pill-whiro'}`}>
                {FACTION_LABELS[heroDef.faction] ?? heroDef.faction}
              </span>
              <span className="hero-side-tag">{side === 'PLAYER' ? 'Player Hero' : 'Enemy Hero'}</span>
            </div>

            <h2>{heroDef.name}</h2>
            <p className="hero-modal-reo-title">{heroDef.reoTitle}</p>

            <div className="hero-modal-stars" data-testid="hero-modal-stars">
              <span className="stars-glyph">{'★'.repeat(heroDef.starLevel)}</span>
              <span className="stars-label">{heroDef.starLevel}★</span>
            </div>

            <div className="hero-modal-bars">
              <div className="bar-wrap">
                <div className="bar-label">
                  <span>HP</span>
                  <span>
                    {heroState.currentHp} / {heroState.maxHp}
                  </span>
                </div>
                <div className="bar-track">
                  <div className={`bar-fill ${isTane ? 'hp-tane' : 'hp-whiro'}`} style={{ width: `${hpPct}%` }} />
                </div>
              </div>
              <div className="bar-wrap">
                <div className="bar-label">
                  <span>Mana</span>
                  <span>{heroState.currentMana} / 100</span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill mana-fill" style={{ width: `${manaPct}%` }} />
                </div>
              </div>
            </div>

            <div className="hero-modal-counters">
              <span>{s.deck}: <strong>{deckCount}</strong></span>
              <span>{s.graveyard}: <strong>{graveyardCount}</strong></span>
              {exiledCount > 0 && <span>Exiled: <strong>{exiledCount}</strong></span>}
              {side === 'ENEMY' && <span>{s.hand}: <strong>{matchState.enemyHandCount}</strong></span>}
            </div>
          </div>
        </div>

        <div className="hero-modal-body">
          {/* Bilingual Bio / Pūrākau Lore */}
          <section className="hero-modal-section" data-testid="hero-modal-bio">
            <h3>{lang === 'MI' ? 'Kōrero / Whakapapa' : 'Bio & Pūrākau Lore'}</h3>
            {lang === 'EN' && <p>{heroDef.bio}</p>}
            {lang === 'MI' && <p className="hero-modal-reo-bio">{heroDef.reoBio}</p>}
            {lang === 'REO_RUA' && (
              <>
                <p>{heroDef.bio}</p>
                <p className="hero-modal-reo-bio">{heroDef.reoBio}</p>
              </>
            )}
          </section>

          {/* 100-Mana Active Skill */}
          <section className="hero-modal-section">
            <h3>{lang === 'MI' ? 'Pūkenga 100-Mana' : '100-Mana Active Skill'}</h3>
            <div className="hero-ability-card active-skill-card">
              <div className="hero-ability-head">
                <strong>{heroDef.activeSkill.name}</strong>
                <span className="hero-ability-badge">
                  Rank {heroDef.activeSkill.rank} • {heroDef.activeSkill.manaCost} Mana
                </span>
              </div>
              <p>{heroDef.activeSkill.description}</p>
            </div>
          </section>

          {/* Passive Talents */}
          {heroDef.talentDetails && heroDef.talentDetails.length > 0 && (
            <section className="hero-modal-section">
              <h3>{lang === 'MI' ? 'Pūmanawa' : 'Passive Talents'}</h3>
              <div className="hero-talent-list">
                {heroDef.talentDetails.map((t) => (
                  <div key={t.id} className="hero-ability-card">
                    <strong>{t.name}</strong>
                    <p>{t.description}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* All 5 Whakapapa Threshold Abilities (2 / 4 / 6 / 8 / 10) */}
          <section className="hero-modal-section">
            <h3>
              {lang === 'MI' ? 'Whakapapa (2 / 4 / 6 / 8 / 10)' : `Whakapapa Abilities — Active Units: ${factionCount}`}
            </h3>
            <div className="hero-wp-grid">
              {([2, 4, 6, 8, 10] as const).map((tier) => {
                const unlocked = heroDef.learnedWhakapapaTiers.includes(tier);
                const ws = heroDef.whakapapaSkills.find((s) => s.tier === tier);
                if (!unlocked || !ws) {
                  return (
                    <div
                      key={tier}
                      className="hero-wp-item is-locked"
                      data-testid={`hero-wp-tier-${tier}-locked`}
                    >
                      <div className="hero-ability-head">
                        <span className="hero-wp-tier-badge">Tier {tier}</span>
                        <strong>🔒 Locked</strong>
                      </div>
                      <p>Unlocks on higher-★ Heroes (above {heroDef.starLevel}★).</p>
                    </div>
                  );
                }
                const isMet = factionCount >= ws.tier;
                const isHighestActive = activeTier === ws.tier;
                return (
                  <div
                    key={ws.tier}
                    className={`hero-wp-item ${isMet ? 'is-met' : ''} ${isHighestActive ? 'is-active' : ''}`}
                    data-testid={`hero-wp-tier-${ws.tier}`}
                  >
                    <div className="hero-ability-head">
                      <span className="hero-wp-tier-badge">Tier {ws.tier}</span>
                      <strong>{ws.name}</strong>
                      {isHighestActive && <span className="hero-wp-active-tag">ACTIVE</span>}
                    </div>
                    <p>{ws.description}</p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
