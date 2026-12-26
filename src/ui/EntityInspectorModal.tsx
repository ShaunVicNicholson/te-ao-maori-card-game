import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CATALOG,
  KILL_BORDER_META,
  KILL_BORDER_ORDER,
  formatSkillDescription,
  formatSkillTrigger,
  getBoardFramingMetrics,
  getHeroDefinition,
  getUnlockedKillBorders,
  mergeCombatRecordWithDelta,
  type CardDefinition,
  type KillBorderTier,
  type LaneUnit,
  type MatchState,
  type Side,
} from '../engine';
import { getCardPortraitDataUrl, getHeroPortraitDataUrl } from '../scene';
import {
  getCardCareerEntry,
  getHeroCareerEntry,
  type CareerStoreState,
} from './careerStore';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { MythicCardMedia } from './MythicCardMedia';

export type InspectedEntity =
  | { kind: 'HERO'; side: Side }
  | { kind: 'HERO_DEF'; heroId: string; level?: number; maxHpOverride?: number }
  | { kind: 'CARD'; card: CardDefinition; unit?: LaneUnit; level?: number };

interface EntityInspectorModalProps {
  entity: InspectedEntity;
  matchState: MatchState;
  career: CareerStoreState;
  lang: LanguageMode;
  globalMokoPreview: boolean;
  onEquipKillBorder: (entityType: 'CARD' | 'HERO', id: string, border: KillBorderTier) => void;
  onClose: () => void;
}

type InspectorTab = 'BIO' | 'ABILITIES' | 'MOKO_HISTORY' | 'RECORD';

const FACTION_LABELS: Record<string, string> = {
  TANE_MAHUTA: 'Tāne-mahuta • Ngahere',
  WHIRO: 'Whiro • Rarohenga',
  TANGAROA: 'Tangaroa • Moana',
  TAWHIRIMATEA: 'Tāwhirimātea • Storm',
  TUMATAUENGA: 'Tūmatauenga • War',
};

const STATUS_LABELS: Record<string, string> = {
  BARRIER: 'Root Barrier',
  MAKUTU_BACKLASH: 'Mākutu: Backlash',
  MAKUTU_SEAL: 'Mākutu: Silence',
  MAKUTU_LOCKED_LANE: 'Mākutu: Locked Lane',
  BLIGHT: 'Blight',
  FREEZE: 'Frozen',
  PARALYZE: 'Paralyzed',
  STONESKIN: 'Stoneskin',
  DODGE: 'Dodge',
  IMMUNITY: 'Tapu Immunity',
  UNYIELDING: 'Unyielding',
};

const TIPUA_FORM_GUIDE = [
  { faction: 'TANE_MAHUTA', icon: '🌿', title: 'Kererū Guise (Tāne-mahuta)', desc: 'Whakanoa cleanse on self & adjacent allies, +20% Dodge, and 350 Root Barrier on deploy. Attack heals lowest-HP ally & builds Barrier.' },
  { faction: 'TANGAROA', icon: '🌊', title: 'Te Matau-a-Māui (Tangaroa)', desc: 'Hooks the strongest enemy to Lane 1 & delays enemy Hand by +1 Wait on deploy. Attack hooks, strikes (350), and delays.' },
  { faction: 'TAWHIRIMATEA', icon: '⚡', title: 'Kāhu Flight (Tāwhirimātea)', desc: 'Aerial 220 lightning AoE + Paralysis on deploy. Attack dives straight past blockers to strike the opposing Hero for 350 storm damage.' },
  { faction: 'TUMATAUENGA', icon: '⚔', title: 'Sun-Snarer Toa (Tūmatauenga)', desc: 'Unyielding immunity, +180 ATK, and binds opposing lane enemy on deploy. Attack pierces Barriers & Stoneskin for 350 damage.' },
  { faction: 'WHIRO', icon: '🌑', title: 'Shadow of Rarohenga (Whiro)', desc: 'Marks enemy with Mākutu: Backlash (260) and drains 240 HP on deploy. Attack drains 350 HP, strips 1 buff, and applies Backlash.' },
] as const;

export function EntityInspectorModal({
  entity,
  matchState,
  career,
  lang,
  globalMokoPreview,
  onEquipKillBorder,
  onClose,
}: EntityInspectorModalProps) {
  const s = UI_STRINGS[lang];
  const [tab, setTab] = useState<InspectorTab>('BIO');
  const [previewBorder, setPreviewBorder] = useState<KillBorderTier | null>(null);

  const isHero = entity.kind === 'HERO' || entity.kind === 'HERO_DEF';
  const isLiveHero = entity.kind === 'HERO';
  const heroSide = isLiveHero ? entity.side : 'PLAYER';
  const heroState = isLiveHero
    ? heroSide === 'PLAYER'
      ? matchState.playerHero
      : matchState.enemyHero
    : null;
  const heroDef =
    entity.kind === 'HERO'
      ? getHeroDefinition(heroState!.definitionId, DEFAULT_CATALOG)
      : entity.kind === 'HERO_DEF'
      ? getHeroDefinition(entity.heroId, DEFAULT_CATALOG)
      : null;
  const cardDef = entity.kind === 'CARD' ? entity.card : null;
  const liveUnit = entity.kind === 'CARD' ? entity.unit : undefined;

  const entityId = isHero ? heroDef!.id : cardDef!.id;
  const entityType: 'HERO' | 'CARD' = isHero ? 'HERO' : 'CARD';

  const heroCareer = isHero ? getHeroCareerEntry(career, entityId) : null;
  const cardCareer = !isHero ? getCardCareerEntry(career, entityId) : null;

  const level =
    entity.kind === 'HERO'
      ? heroState!.level ?? heroCareer!.level
      : entity.kind === 'HERO_DEF'
      ? entity.level ?? heroCareer!.level
      : liveUnit?.level ?? entity.level ?? cardCareer!.level;
  const heroDisplayHp =
    entity.kind === 'HERO_DEF' ? entity.maxHpOverride ?? heroDef!.baseHp : heroDef?.baseHp ?? 0;
  const maxLevel = isHero ? 10 : cardCareer!.maxLevel;
  const mokoTier = isHero ? heroCareer!.mokoTier : cardCareer!.mokoTier;
  const mokoHistory = isHero ? heroCareer!.mokoHistory : cardCareer!.mokoHistory;
  const specialAbility = isHero ? heroCareer!.specialLearntAbility : cardCareer!.specialLearntAbility;
  const equippedBorder = isHero ? heroCareer!.equippedKillBorder : cardCareer!.equippedKillBorder;

  const baseRecord = isHero ? heroCareer!.combatRecord : cardCareer!.combatRecord;
  const liveDelta = matchState.sessionRecordDeltas?.[entityId];
  const record = useMemo(() => mergeCombatRecordWithDelta(baseRecord, liveDelta), [baseRecord, liveDelta]);
  const unlockedBorders = useMemo(
    () => getUnlockedKillBorders(record.kills),
    [record.kills]
  );

  const displayBorder = previewBorder ?? equippedBorder;
  const [localMoko, setLocalMoko] = useState(
    globalMokoPreview || (!isHero && cardDef!.mokoTier !== 'NONE')
  );

  const portraitUrl = useMemo(() => {
    if (isHero) return getHeroPortraitDataUrl(heroDef!);
    return getCardPortraitDataUrl(cardDef!);
  }, [isHero, heroDef, cardDef]);

  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const factionCount = isLiveHero
    ? heroSide === 'PLAYER'
      ? metrics.playerWhakapapaCount
      : metrics.enemyWhakapapaCount
    : 0;
  const activeTier = isLiveHero
    ? heroSide === 'PLAYER'
      ? metrics.playerActiveWhakapapaTier
      : metrics.enemyActiveWhakapapaTier
    : 0;

  const faction = isHero ? heroDef!.faction : cardDef!.traits[0];
  const isTane = faction === 'TANE_MAHUTA';
  const isWhiro = faction === 'WHIRO';
  const factionClass = `faction-${faction.toLowerCase()}`;
  const starLevel = isHero ? heroDef!.starLevel : cardDef!.rarity;
  const name = isHero ? heroDef!.name : cardDef!.name;
  const reoSubtitle = isHero ? heroDef!.reoTitle : cardDef!.reoName;
  const bio = isHero ? heroDef!.bio : cardDef!.bio;
  const reoBio = isHero ? heroDef!.reoBio : cardDef!.reoBio;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const nextThreshold =
    KILL_BORDER_ORDER.find((t) => record.kills < KILL_BORDER_META[t].threshold) ?? null;

  return (
    <div
      className="modal-backdrop inspector-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${name} Details`}
      data-testid={isHero ? 'hero-details-modal' : 'card-details-modal'}
      onPointerUp={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className={`hero-details-modal entity-inspector-modal ${factionClass} ${
          isTane ? 'faction-tane' : isWhiro ? 'faction-whiro' : 'faction-neutral'
        }`}
      >
        <button
          type="button"
          className="hero-modal-close"
          data-testid={isHero ? 'hero-modal-close' : 'inspector-modal-close'}
          onPointerUp={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label={s.close}
        >
          ×
        </button>

        {/* Top Identity Header */}
        <div className="hero-modal-top">
          <div
            className={`hero-modal-portrait kill-border-${displayBorder} ${
              !isHero && localMoko ? 'moko-glow' : ''
            } ${!isHero && cardDef?.rarity === 5 ? 'is-mythic5' : ''}`}
          >
            {!isHero && cardDef ? (
              <MythicCardMedia card={cardDef} portraitSrc={portraitUrl} />
            ) : (
              <img src={portraitUrl} alt={name} draggable={false} />
            )}
          </div>

          <div className="hero-modal-identity">
            <div className="hero-modal-faction-row">
              <span className={`hero-faction-pill ${isTane ? 'pill-tane' : isWhiro ? 'pill-whiro' : 'pill-gold'}`}>
                {FACTION_LABELS[faction] ?? faction}
              </span>
              <span className="hero-level-badge" data-testid="inspector-level-badge">
                Lv {level} / {maxLevel}
              </span>
              <span className="hero-side-tag">
                {isLiveHero
                  ? heroSide === 'PLAYER'
                    ? 'Player Hero'
                    : 'Enemy Hero'
                  : isHero
                  ? `HP ${heroDisplayHp} • ${heroDef!.activeSkill.manaCost} Mana`
                  : `Cost ${cardDef!.deckCost} • Wait ${cardDef!.waitTime}`}
              </span>
            </div>

            <h2>{name}</h2>
            <p className="hero-modal-reo-title">{reoSubtitle}</p>

            <div className="hero-modal-stars" data-testid={isHero ? 'hero-modal-stars' : 'card-modal-stars'}>
              <span className="stars-glyph">{'★'.repeat(starLevel)}</span>
              <span className="stars-label">{starLevel}★</span>
              {displayBorder !== 'NONE' && (
                <span className="border-active-pill">
                  {KILL_BORDER_META[displayBorder].name}
                </span>
              )}
            </div>

            {isLiveHero && heroState ? (
              <div className="hero-modal-bars">
                <div className="bar-wrap">
                  <div className="bar-label">
                    <span>HP</span>
                    <span>
                      {heroState.currentHp} / {heroState.maxHp}
                    </span>
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${isTane ? 'hp-tane' : 'hp-whiro'}`}
                      style={{ width: `${Math.max(0, Math.min(100, (heroState.currentHp / heroState.maxHp) * 100))}%` }}
                    />
                  </div>
                </div>
                <div className="bar-wrap">
                  <div className="bar-label">
                    <span>Mana</span>
                    <span>{heroState.currentMana} / 100</span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill mana-fill" style={{ width: `${Math.max(0, Math.min(100, heroState.currentMana))}%` }} />
                  </div>
                </div>
                <div className="bar-wrap">
                  <div className="bar-label">
                    <span>Hero Shards</span>
                    <span>{heroCareer!.shardsOwned} / {level >= 10 ? 'MAX' : level * 10}</span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill shard-fill"
                      style={{ width: `${level >= 10 ? 100 : Math.min(100, (heroCareer!.shardsOwned / (level * 10)) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : isHero ? (
              <div className="card-modal-stats-row">
                <span className="stat-chip">
                  {entity.kind === 'HERO_DEF' && entity.maxHpOverride ? 'Max HP' : 'Base HP'}{' '}
                  <strong>{heroDisplayHp}</strong>
                </span>
                <span className="stat-chip">Active Cost <strong>{heroDef!.activeSkill.manaCost}</strong></span>
                <span className="stat-chip">Shards <strong>{heroCareer!.shardsOwned}</strong></span>
              </div>
            ) : (
              <div className="card-modal-stats-row">
                <span className="stat-chip">ATK <strong>{liveUnit?.currentAtk ?? cardDef!.baseAtk}</strong></span>
                <span className="stat-chip">
                  HP <strong>{liveUnit ? `${liveUnit.currentHp}/${liveUnit.maxHp}` : cardDef!.baseHp}</strong>
                </span>
                <span className="stat-chip">Wait <strong>{cardDef!.waitTime}</strong></span>
                <button
                  type="button"
                  className={`toggle-pill ${localMoko ? 'active' : ''}`}
                  onClick={() => setLocalMoko((v) => !v)}
                >
                  {s.mokoPreview}: {localMoko ? 'ON' : 'OFF'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 4-Tab Bar */}
        <div className="inspector-tabs" role="tablist">
          {(
            [
              { id: 'BIO', label: 'Bio & Stats' },
              { id: 'ABILITIES', label: 'Abilities & Skill' },
              { id: 'MOKO_HISTORY', label: 'Tā Moko History' },
              { id: 'RECORD', label: 'Battle Record & Borders' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`inspector-tab ${tab === t.id ? 'active' : ''}`}
              data-testid={`inspector-tab-${t.id.toLowerCase()}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="hero-modal-body">
          {tab === 'BIO' && (
            <>
              <section className="hero-modal-section" data-testid="hero-modal-bio">
                <h3>{lang === 'MI' ? 'Kōrero / Whakapapa' : 'Bio & Pūrākau Lore'}</h3>
                {lang === 'EN' && <p>{bio}</p>}
                {lang === 'MI' && <p className="hero-modal-reo-bio">{reoBio}</p>}
                {lang === 'REO_RUA' && (
                  <>
                    <p>{bio}</p>
                    <p className="hero-modal-reo-bio">{reoBio}</p>
                  </>
                )}
              </section>

              <section className="hero-modal-section">
                <h3>{isHero ? 'Hero Summary' : 'Card Summary'}</h3>
                <div className="inspector-summary-grid">
                  <div className="summary-tile">
                    <span>Level</span>
                    <strong>Lv {level} / {maxLevel}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Tā Moko Tier</span>
                    <strong>{mokoTier}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Total Kills</span>
                    <strong>{record.kills.toLocaleString()}</strong>
                  </div>
                  <div className="summary-tile">
                    <span>Total Deaths</span>
                    <strong>{record.deaths.toLocaleString()}</strong>
                  </div>
                </div>
              </section>

              {!isHero && liveUnit && liveUnit.activeStatuses.length > 0 && (
                <section className="hero-modal-section">
                  <h3>Active Statuses</h3>
                  <div className="status-chips">
                    {liveUnit.activeStatuses.map((st, i) => (
                      <span key={`${st.type}_${i}`} className="status-chip">
                        {STATUS_LABELS[st.type] ?? st.type.replace(/_/g, ' ')}
                        {st.value !== undefined ? ` (${st.value})` : ''}
                      </span>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {tab === 'ABILITIES' && (
            <>
              {isHero ? (
                <>
                  <section className="hero-modal-section">
                    <h3>100-Mana Active Skill & Lv 1 / Lv 5 / Lv 10 Milestones</h3>
                    <div className="hero-ability-card active-skill-card">
                      <div className="hero-ability-head">
                        <strong>{heroDef!.activeSkill.name}</strong>
                        <span className="hero-ability-badge">
                          Lv {level} / {heroDef!.activeSkill.maxHeroLevel} • {heroDef!.activeSkill.manaCost} Mana
                        </span>
                      </div>
                      <p>{heroDef!.activeSkill.description}</p>
                      <div className="milestone-list">
                        {([1, 5, 10] as const).map((mlv) => {
                          const unlocked = level >= mlv;
                          const text =
                            mlv === 1
                              ? heroDef!.activeSkill.levelMilestones.lv1
                              : mlv === 5
                              ? heroDef!.activeSkill.levelMilestones.lv5
                              : heroDef!.activeSkill.levelMilestones.lv10;
                          return (
                            <div key={mlv} className={`milestone-row ${unlocked ? 'is-unlocked' : ''}`}>
                              <span className="milestone-pill">Lv {mlv}</span>
                              <span>{text}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {heroDef!.talentDetails && heroDef!.talentDetails.length > 0 && (
                    <section className="hero-modal-section">
                      <h3>Passive Talents</h3>
                      <div className="hero-talent-list">
                        {heroDef!.talentDetails.map((t) => (
                          <div key={t.id} className="hero-ability-card">
                            <strong>{t.name}</strong>
                            <p>{t.description}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="hero-modal-section">
                    <h3>Whakapapa Abilities — Active Units: {factionCount}</h3>
                    <div className="hero-wp-grid">
                      {([2, 4, 6, 8, 10] as const).map((tier) => {
                        const unlocked = heroDef!.learnedWhakapapaTiers.includes(tier);
                        const ws = heroDef!.whakapapaSkills.find((s) => s.tier === tier);
                        if (!unlocked || !ws) {
                          return (
                            <div
                              key={tier}
                              className="hero-wp-item is-locked"
                              data-testid={`inspector-wp-tier-${tier}-locked`}
                            >
                              <div className="hero-ability-head">
                                <span className="hero-wp-tier-badge">Tier {tier}</span>
                                <strong>🔒 Locked</strong>
                              </div>
                              <p>Unlocks on higher-★ Heroes (above {heroDef!.starLevel}★).</p>
                            </div>
                          );
                        }
                        const isMet = factionCount >= ws.tier;
                        const isHighestActive = activeTier === ws.tier;
                        return (
                          <div
                            key={ws.tier}
                            className={`hero-wp-item ${isMet ? 'is-met' : ''} ${isHighestActive ? 'is-active' : ''}`}
                            data-testid={`inspector-wp-tier-${ws.tier}`}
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
                </>
              ) : (
                <>
                  {!isHero && cardDef!.traits.length > 1 && (
                    <div className="inspector-multi-traits" data-testid="inspector-multi-traits">
                      {cardDef!.traits.map((tr) => {
                        const isActiveForm = liveUnit?.activeTipuaForm === tr;
                        return (
                          <span
                            key={tr}
                            className={`inspector-trait-pill ${isActiveForm ? 'is-active' : ''}`}
                          >
                            {FACTION_LABELS[tr]?.split('•')[0].trim() ?? tr}
                            {isActiveForm ? ' • ACTIVE' : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  <section className="hero-modal-section">
                    <h3>Native Card Skills</h3>
                    <div className="hero-talent-list">
                      {cardDef!.skills.map((sk) => {
                        const unlocked = level >= sk.unlockLevel;
                        return (
                          <div key={sk.id} className={`hero-ability-card ${unlocked ? '' : 'is-dormant'}`}>
                            <div className="hero-ability-head">
                              <strong>{sk.name}</strong>
                              <span className="hero-ability-badge">
                                Lv {sk.unlockLevel} • {formatSkillTrigger(sk.trigger, lang === 'MI' ? 'TE_REO' : lang)} • {sk.inheritable ? 'Inheritable' : 'Locked'}
                              </span>
                            </div>
                            <p>
                              {formatSkillDescription(sk, lang === 'MI' ? 'TE_REO' : lang)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {!isHero && cardDef!.id === 'tipua_maui' && (
                    <section className="hero-modal-section" data-testid="maui-tipua-forms">
                      <h3>5 Tipua Elemental Forms (Tipua Alignment)</h3>
                      <div className="hero-wp-grid">
                        {TIPUA_FORM_GUIDE.map((fg) => {
                          const isActiveForm = liveUnit?.activeTipuaForm === fg.faction;
                          return (
                            <div
                              key={fg.faction}
                              className={`hero-wp-item ${isActiveForm ? 'is-met is-active' : ''}`}
                            >
                              <div className="hero-ability-head">
                                <span className="hero-wp-tier-badge">{fg.icon}</span>
                                <strong>{fg.title}</strong>
                                {isActiveForm && <span className="hero-wp-active-tag">ACTIVE</span>}
                              </div>
                              <p>{fg.desc}</p>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* Tā Moko Special Learnt Ability (4th Skill Slot) */}
              <section className="hero-modal-section">
                <h3>Tā Moko Special Learnt Ability</h3>
                {specialAbility ? (
                  <div className={`hero-ability-card ${specialAbility.isActive ? 'active-skill-card' : 'is-dormant'}`}>
                    <div className="hero-ability-head">
                      <strong>{specialAbility.name}</strong>
                      <span className={`hero-ability-badge ${specialAbility.isActive ? 'badge-ignited' : ''}`}>
                        {specialAbility.isActive ? 'IGNITED' : 'DORMANT'}
                      </span>
                    </div>
                    <p>{specialAbility.description}</p>
                  </div>
                ) : (
                  <div className="hero-ability-card is-dormant">
                    <p>1–2★ cards max out at Lv 10 and cannot inherit a 4th Tā Moko skill.</p>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'MOKO_HISTORY' && (
            <section className="hero-modal-section">
              <h3>Tā Moko Engraving & Breakthrough Log</h3>
              <div className="moko-timeline">
                {mokoHistory.map((item, idx) => (
                  <div key={`${item.tier}_${idx}`} className="moko-timeline-item">
                    <div className="moko-timeline-head">
                      <span className="hero-wp-tier-badge">{item.tier}</span>
                      <span className="moko-timeline-date">{item.unlockedAt}</span>
                      <span className="moko-timeline-ink">{item.inkSpent} Ink</span>
                    </div>
                    <p>{item.note}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {tab === 'RECORD' && (
            <>
              <section className="hero-modal-section">
                <h3>Lifetime & Live Match Battle Record</h3>
                <div className="inspector-summary-grid record-grid">
                  <div className="summary-tile"><span>Battles</span><strong>{record.battlesPlayed}</strong></div>
                  <div className="summary-tile"><span>W / L</span><strong>{record.wins} / {record.losses}</strong></div>
                  <div className="summary-tile"><span>Total Kills</span><strong>{record.kills.toLocaleString()}</strong></div>
                  <div className="summary-tile"><span>Total Deaths</span><strong>{record.deaths.toLocaleString()}</strong></div>
                  <div className="summary-tile"><span>Damage Dealt</span><strong>{record.totalDamageDealt.toLocaleString()}</strong></div>
                  <div className="summary-tile"><span>Healing Done</span><strong>{record.totalHealingDone.toLocaleString()}</strong></div>
                  <div className="summary-tile"><span>Highest Hit</span><strong>{record.highestSingleHit.toLocaleString()}</strong></div>
                  <div className="summary-tile">
                    <span>Next Border</span>
                    <strong>{nextThreshold ? `${KILL_BORDER_META[nextThreshold].threshold.toLocaleString()} Kills` : 'MAX'}</strong>
                  </div>
                </div>
              </section>

              <section className="hero-modal-section">
                <h3>Kill Milestone Prestige Borders (Cosmetic Only • +0 Power)</h3>
                <div className="kill-border-list">
                  {KILL_BORDER_ORDER.map((tier) => {
                    const meta = KILL_BORDER_META[tier];
                    const isUnlocked = unlockedBorders.includes(tier);
                    const isEquipped = equippedBorder === tier;
                    const isPreviewed = previewBorder === tier;
                    const pct = Math.min(100, (record.kills / meta.threshold) * 100);
                    return (
                      <div key={tier} className={`kill-border-row ${isUnlocked ? 'is-unlocked' : ''}`}>
                        <div className={`border-swatch kill-border-${tier}`} />
                        <div className="border-info">
                          <div className="border-title-line">
                            <strong>{meta.name}</strong>
                            <span className="border-reo">{meta.reoName}</span>
                            <span className="border-req">{meta.threshold.toLocaleString()} Kills</span>
                          </div>
                          <div className="bar-track">
                            <div className="bar-fill mana-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="border-desc">{meta.description}</div>
                        </div>
                        <div className="border-actions">
                          <button
                            type="button"
                            className={`toggle-pill ${isPreviewed ? 'active' : ''}`}
                            onClick={() => setPreviewBorder(isPreviewed ? null : tier)}
                          >
                            {isPreviewed ? 'Stop' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            className={`toggle-pill ${isEquipped ? 'active' : ''}`}
                            disabled={!isUnlocked}
                            onClick={() =>
                              onEquipKillBorder(entityType, entityId, isEquipped ? 'NONE' : tier)
                            }
                          >
                            {isEquipped ? 'Equipped' : isUnlocked ? 'Equip' : 'Locked'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="hero-modal-section">
                <h3>Recent Kill & Death History</h3>
                {record.recentHistory.length === 0 ? (
                  <p className="history-empty">No recorded kills or deaths yet. Play a round to populate this ledger!</p>
                ) : (
                  <div className="combat-history-list">
                    {record.recentHistory.map((ev, idx) => (
                      <div key={`${ev.timestamp}_${idx}`} className={`history-row ${ev.type === 'KILL' ? 'is-kill' : 'is-death'}`}>
                        <span className="history-type">{ev.type}</span>
                        <span className="history-target">
                          {ev.type === 'KILL' ? `Slain ${ev.otherCardName}` : `Slain by ${ev.otherCardName}`}
                        </span>
                        <span className="history-dmg">{ev.damage > 0 ? `${ev.damage} dmg` : ''}</span>
                        <span className="history-ts">{ev.timestamp}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
