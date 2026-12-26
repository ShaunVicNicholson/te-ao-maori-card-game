import { useEffect, useMemo } from 'react';
import {
  DEFAULT_CATALOG,
  calculateActiveDeckMauriPower,
  getCardDefinition,
  getHeroDefinition,
  type AtuaFaction,
  type CampaignChapter,
  type CampaignNode,
  type CardDefinition,
} from '../engine';
import { getCardPortraitDataUrl, getHeroPortraitDataUrl } from '../scene';
import { ATUA_LABELS, UI_STRINGS, type LanguageMode } from './i18n';
import { MythicCardMedia } from './MythicCardMedia';

interface OpponentDeckStudyModalProps {
  chapter: CampaignChapter;
  node: CampaignNode;
  lang: LanguageMode;
  isInspectorOpen: boolean;
  canLaunch: boolean;
  launchDisabledReason?: string;
  onInspectHero: (heroId: string, level: number, maxHpOverride?: number) => void;
  onInspectCard: (card: CardDefinition, level: number) => void;
  onLaunchEncounter: (node: CampaignNode) => void;
  onClose: () => void;
}

const FACTION_COLORS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '#38e896',
  TANGAROA: '#2ce0f5',
  TAWHIRIMATEA: '#58aeff',
  TUMATAUENGA: '#f0563c',
  WHIRO: '#c074ff',
};

const FACTION_ICONS: Record<AtuaFaction, string> = {
  TANE_MAHUTA: '🌿',
  TANGAROA: '🌊',
  TAWHIRIMATEA: '⚡',
  TUMATAUENGA: '⚔',
  WHIRO: '✦',
};

/**
 * Enlarged Opponent Deck Study Modal (Te Rōpū Hoariri / Scout Opponent).
 * Strictly read-only over `/src/engine/` catalog & power rating helper.
 * Stacks cleanly below `EntityInspectorModal` (z-index 150 vs 220) so closing
 * the Hero/Card Inspector returns straight back to this Study Modal.
 */
export function OpponentDeckStudyModal({
  chapter,
  node,
  lang,
  isInspectorOpen,
  canLaunch,
  launchDisabledReason,
  onInspectHero,
  onInspectCard,
  onLaunchEncounter,
  onClose,
}: OpponentDeckStudyModalProps) {
  const s = UI_STRINGS[lang];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isInspectorOpen) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInspectorOpen, onClose]);

  const enemyHero = useMemo(
    () => getHeroDefinition(node.enemyHeroId, DEFAULT_CATALOG),
    [node.enemyHeroId]
  );
  const enemyMaxHp = node.enemyHeroHpOverride ?? enemyHero.baseHp;
  const enemyHeroPortrait = useMemo(
    () => getHeroPortraitDataUrl(enemyHero, { includeCaption: false }),
    [enemyHero]
  );
  const heroColor = FACTION_COLORS[enemyHero.faction];

  const lineup = useMemo(() => {
    return node.enemyDeck.map((cid, idx) => ({
      key: `${cid}_${idx}`,
      index: idx,
      card: getCardDefinition(cid, DEFAULT_CATALOG),
    }));
  }, [node.enemyDeck]);

  const portraitMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of lineup) {
      if (!map[item.card.id]) {
        map[item.card.id] = getCardPortraitDataUrl(item.card);
      }
    }
    return map;
  }, [lineup]);

  const telemetry = useMemo(() => {
    const waitCurve = { w2: 0, w4: 0, w6: 0 };
    const traitCounts: Partial<Record<AtuaFaction, number>> = {};
    for (const item of lineup) {
      if (item.card.waitTime === 2) waitCurve.w2 += 1;
      else if (item.card.waitTime === 4) waitCurve.w4 += 1;
      else waitCurve.w6 += 1;
      for (const trait of item.card.traits) {
        traitCounts[trait] = (traitCounts[trait] ?? 0) + 1;
      }
    }
    const dominantFactions = (Object.entries(traitCounts) as Array<[AtuaFaction, number]>)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);
    const mauriPower = calculateActiveDeckMauriPower(
      {
        heroId: enemyHero.id,
        heroLevel: node.enemyHeroLevel,
        heroStarLevel: enemyHero.starLevel,
        defaultCardLevel: node.enemyHeroLevel,
        cardIds: node.enemyDeck,
      },
      DEFAULT_CATALOG
    );
    return { waitCurve, dominantFactions, mauriPower };
  }, [lineup, enemyHero, node.enemyHeroLevel, node.enemyDeck]);

  return (
    <div
      className="opp-study-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={s.opponentDeckTitle}
      data-testid="opp-study-modal"
      onPointerUp={(e) => {
        if (isInspectorOpen) return;
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="opp-study-modal"
        style={{ '--study-col': heroColor } as React.CSSProperties}
      >
        {/* Header with encounter tag, enemy deck telemetry & close */}
        <header className="opp-study-header">
          <div className="opp-study-title-block">
            <div className="opp-study-kicker">
              <span className="opp-study-ch-pill">
                Ch {chapter.number} · {chapter.reoName}
              </span>
              {node.isTutorial && <span className="camp-tag camp-tag-tut">{s.tutorialBadge}</span>}
              {node.isBoss && <span className="camp-tag camp-tag-boss">{s.bossBadge}</span>}
              <span className="opp-study-prompt">{s.studyModalSubtitle}</span>
            </div>
            <h2>
              {s.opponentDeckTitle} — {lang === 'MI' ? node.reoName : node.name}
            </h2>
          </div>

          <div className="opp-study-telemetry">
            <span className="opp-tel-pill" data-testid="opp-study-card-count">
              {lineup.length} {s.cardsCountShort}
            </span>
            {telemetry.dominantFactions.map(([fac, count]) => (
              <span
                key={fac}
                className="opp-tel-pill"
                style={{ borderColor: `${FACTION_COLORS[fac]}88`, color: FACTION_COLORS[fac] }}
              >
                {FACTION_ICONS[fac]} {ATUA_LABELS[fac][lang]} ({count})
              </span>
            ))}
            <span className="opp-tel-pill" data-testid="opp-study-wait-curve">
              W2:{telemetry.waitCurve.w2} · W4:{telemetry.waitCurve.w4} · W6:{telemetry.waitCurve.w6}
            </span>
            <span className="opp-tel-pill opp-tel-mauri" data-testid="opp-study-mauri">
              ✦ {s.enemyMauriPower}: {telemetry.mauriPower.toLocaleString()}
            </span>
          </div>

          <button
            type="button"
            className="opp-study-close"
            data-testid="opp-study-close-btn"
            aria-label={s.close}
            onPointerUp={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            ×
          </button>
        </header>

        {/* Main 2-Column Body: Left 5:7 Hero Showcase + Right Creature Grid */}
        <div className="opp-study-body">
          {/* Left Showcase Column — Interactive 5:7 Enemy Hero Card */}
          <button
            type="button"
            className={`opp-study-hero-card ${enemyHero.starLevel === 5 ? 'is-five-star' : ''}`}
            style={{
              borderColor: heroColor,
              boxShadow: `0 0 26px ${heroColor}3d, inset 0 0 28px ${heroColor}18`,
            }}
            data-testid="opp-study-hero-card"
            onPointerUp={(e) => {
              e.stopPropagation();
              onInspectHero(enemyHero.id, node.enemyHeroLevel, enemyMaxHp);
            }}
          >
            <div
              className="opp-study-hero-art"
              style={{
                background: `radial-gradient(circle at 50% 42%, ${heroColor}2e, #070b12 80%)`,
              }}
            >
              <img src={enemyHeroPortrait} alt={enemyHero.name} draggable={false} />
              <span className="opp-study-stars">{'★'.repeat(enemyHero.starLevel)}</span>
              <span className="opp-study-lv-badge">Lv {node.enemyHeroLevel}</span>
              <span className="opp-study-hp-badge">♥ {enemyMaxHp.toLocaleString()}</span>
              <span className="opp-study-inspect-pill">ⓘ {s.inspectHeroBadge}</span>
            </div>
            <div className="opp-study-hero-body">
              <div className="opp-study-hero-name">{enemyHero.name}</div>
              <div className="opp-study-hero-reo" style={{ color: heroColor }}>
                {FACTION_ICONS[enemyHero.faction]} {enemyHero.reoTitle}
              </div>
              <div className="opp-study-hero-skill">
                <strong>⚡ {enemyHero.activeSkill.name}</strong>
                <span>{enemyHero.activeSkill.description}</span>
              </div>
              <div className="db2-hero-wp-pips">
                {([2, 4, 6, 8, 10] as const).map((tier) => {
                  const unlocked = enemyHero.learnedWhakapapaTiers.includes(tier);
                  return (
                    <span
                      key={tier}
                      className={`db2-hero-wp-pip ${unlocked ? 'is-unlocked' : 'is-locked'}`}
                      style={unlocked ? { borderColor: `${heroColor}aa`, color: heroColor } : undefined}
                    >
                      {tier}
                    </span>
                  );
                })}
              </div>
            </div>
          </button>

          {/* Right Grid — Full Enemy Creature Lineup (2 rows x up to 5 cards at 1920x1080) */}
          <div className="opp-study-card-grid" data-testid="opp-study-card-grid">
            {lineup.map(({ key, index, card }) => {
              const fCol = FACTION_COLORS[card.traits[0]];
              return (
                <button
                  key={key}
                  type="button"
                  className={`opp-study-card ${card.rarity === 5 ? 'is-mythic5' : ''}`}
                  style={{ borderColor: `${fCol}bb` }}
                  data-testid={`opp-study-card-${index}`}
                  data-card-id={card.id}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    onInspectCard(card, node.enemyHeroLevel);
                  }}
                >
                  <div className="opp-study-card-art">
                    <MythicCardMedia card={card} portraitSrc={portraitMap[card.id]} />
                    <span className="opp-card-wait">W{card.waitTime}</span>
                    <span className="opp-card-lv">Lv {node.enemyHeroLevel}</span>
                    <span className="opp-card-info" aria-hidden="true">
                      ⓘ
                    </span>
                  </div>
                  <div className="opp-study-card-meta">
                    <div className="opp-study-card-name" title={card.name}>
                      {lang === 'MI' ? card.reoName : card.name}
                    </div>
                    <div className="opp-study-card-sub">
                      <span className="opp-study-card-stars">{'★'.repeat(card.rarity)}</span>
                      <span className="opp-study-card-fac" style={{ color: fCol }}>
                        {FACTION_ICONS[card.traits[0]]}
                      </span>
                    </div>
                    <div className="opp-study-card-stats">
                      <span className="stat-atk">⚔{card.baseAtk}</span>
                      <span className="stat-hp">♥{card.baseHp}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer Bar */}
        <footer className="opp-study-footer">
          <div className="opp-study-footer-note">
            {!canLaunch && launchDisabledReason ? (
              <span className="opp-study-disabled-reason">⚠ {launchDisabledReason}</span>
            ) : (
              <span>{s.studyModalSubtitle}</span>
            )}
          </div>
          <div className="opp-study-footer-actions">
            <button
              type="button"
              className="toggle-pill"
              data-testid="opp-study-footer-close-btn"
              onPointerUp={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              {s.close}
            </button>
            <button
              type="button"
              className="btn-primary opp-study-launch-btn"
              data-testid="opp-study-launch-btn"
              disabled={!canLaunch}
              onPointerUp={(e) => {
                e.stopPropagation();
                if (!canLaunch) return;
                onClose();
                onLaunchEncounter(node);
              }}
            >
              {s.launchEncounter}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
