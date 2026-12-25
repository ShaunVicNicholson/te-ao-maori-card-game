import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_CATALOG, getCardDefinition, isGraveyardSealed } from '../engine';
import type { CardDefinition, MatchState, Side } from '../engine/types';
import { getCardPortraitDataUrl } from '../scene';
import { type LanguageMode } from './i18n';

interface GraveyardDrawerProps {
  side: Side;
  matchState: MatchState;
  lang: LanguageMode;
  onInspectCard?: (card: CardDefinition) => void;
  onClose: () => void;
}

export function GraveyardDrawer({ side, matchState, lang, onInspectCard, onClose }: GraveyardDrawerProps) {
  const [tab, setTab] = useState<'GRAVEYARD' | 'EXILED'>('GRAVEYARD');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const graveyard = side === 'PLAYER' ? matchState.playerGraveyard : matchState.enemyGraveyard;
  const exiled = side === 'PLAYER' ? matchState.playerExiled : matchState.enemyExiled;
  const isSealed = isGraveyardSealed(matchState, side, DEFAULT_CATALOG);
  const sealedTurns =
    side === 'PLAYER' ? matchState.playerGraveyardSealedTurns : matchState.enemyGraveyardSealedTurns;

  const activeList = tab === 'GRAVEYARD' ? graveyard : exiled;

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const id of [...graveyard, ...exiled]) {
      if (!map[id]) {
        map[id] = getCardPortraitDataUrl(getCardDefinition(id, DEFAULT_CATALOG));
      }
    }
    return map;
  }, [graveyard, exiled]);

  const title =
    lang === 'MI'
      ? side === 'PLAYER'
        ? 'Urupā — Te Pō'
        : 'Urupā Hoariri — Rarohenga'
      : side === 'PLAYER'
      ? 'Player Graveyard (Te Pō)'
      : 'Enemy Graveyard (Rarohenga)';

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <aside className="graveyard-drawer" onClick={(e) => e.stopPropagation()} data-testid="graveyard-drawer">
        <div className="drawer-header">
          <div>
            <h3>{title}</h3>
            {isSealed && (
              <div className="drawer-seal-badge" data-testid="graveyard-sealed-banner">
                🔒 Rāhui Pō — Sealed{sealedTurns > 0 ? ` (${sealedTurns}t)` : ' (5★ Aura)'}
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            aria-label="Close Graveyard Drawer"
            data-testid="graveyard-drawer-close"
          >
            ✕
          </button>
        </div>

        <div className="drawer-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'GRAVEYARD'}
            className={`drawer-tab ${tab === 'GRAVEYARD' ? 'active' : ''}`}
            onClick={() => setTab('GRAVEYARD')}
            data-testid="drawer-tab-graveyard"
          >
            Graveyard ({graveyard.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'EXILED'}
            className={`drawer-tab exiled ${tab === 'EXILED' ? 'active' : ''}`}
            onClick={() => setTab('EXILED')}
            data-testid="drawer-tab-exiled"
          >
            Exiled / Banished ({exiled.length})
          </button>
        </div>

        <div className="drawer-list">
          {activeList.length === 0 ? (
            <div className="drawer-empty">
              {tab === 'GRAVEYARD'
                ? 'No fallen units in this Graveyard yet.'
                : 'No units permanently Exiled / Banished.'}
            </div>
          ) : (
            activeList.map((cardId, idx) => {
              const def = getCardDefinition(cardId, DEFAULT_CATALOG);
              return (
                <button
                  key={`${cardId}_${idx}`}
                  type="button"
                  className={`drawer-card-row drawer-card-clickable ${tab === 'EXILED' ? 'is-exiled' : ''}`}
                  data-testid={`graveyard-card-${idx}`}
                  onClick={() => onInspectCard?.(def)}
                >
                  <img src={portraits[cardId]} alt={def.name} />
                  <div className="drawer-card-meta">
                    <div className="drawer-card-title">
                      #{idx + 1} {def.name}
                    </div>
                    <div className="drawer-card-reo">{def.reoName}</div>
                    <div className="drawer-card-stats">
                      <span>ATK {def.baseAtk}</span>
                      <span>HP {def.baseHp}</span>
                      <span>{'★'.repeat(def.rarity)}</span>
                    </div>
                    <div className="drawer-card-skills">
                      {def.skills.map((sk) => sk.name).join(' • ')}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
