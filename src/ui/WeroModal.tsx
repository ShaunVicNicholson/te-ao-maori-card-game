import { useMemo } from 'react';
import { DEFAULT_CATALOG, getCardDefinition } from '../engine';
import type { MatchState, WeroAction } from '../engine/types';
import { getCardPortraitDataUrl } from '../scene';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { ReoTerm } from './ReoTerm';

interface WeroModalProps {
  matchState: MatchState;
  lang: LanguageMode;
  onChoose: (choice: WeroAction) => void;
}

export function WeroModal({ matchState, lang, onChoose }: WeroModalProps) {
  const s = UI_STRINGS[lang];

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const h of matchState.playerHand) {
      map[h.cardId] = getCardPortraitDataUrl(getCardDefinition(h.cardId, DEFAULT_CATALOG));
    }
    return map;
  }, [matchState.playerHand]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={s.weroTitle}>
      <div className="wero-modal">
        <div className="wero-header">
          <span className="wero-eyebrow">
            <ReoTerm term="Wero" lang={lang} /> • <ReoTerm term="Atua" lang={lang} />
          </span>
          <h2>{s.weroTitle}</h2>
          <p>{s.weroSubtitle}</p>
        </div>

        <div className="wero-options">
          {/* Option 1: Measured Response */}
          <div className="wero-option-card">
            <h3>{s.measuredTitle}</h3>
            <p>{s.measuredDesc}</p>
            <div className="wero-pick-label">{s.pickCardPrompt}</div>
            <div className="wero-hand-picks">
              {matchState.playerHand.map((entry, idx) => {
                const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
                const nextWait = Math.max(1, entry.currentWait - 1);
                const alreadyReady = entry.currentWait <= 1;
                return (
                  <button
                    key={`${entry.cardId}_${idx}`}
                    type="button"
                    className={`wero-card-btn ${alreadyReady ? 'is-ready-t2' : 'is-tempo-gain'}`}
                    onClick={() => onChoose({ type: 'MEASURED_RESPONSE', handIndex: idx })}
                    data-testid={`wero-measured-${idx}`}
                  >
                    <img src={portraits[entry.cardId]} alt={def.name} />
                    <span className="wero-wait-pill">
                      {alreadyReady
                        ? s.alreadyReadyTurn2
                        : `${s.wait} ${entry.currentWait} → ${nextWait}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Option 2: Fierce Challenge */}
          <div className="wero-option-card fierce">
            <h3>{s.fierceTitle}</h3>
            <p>{s.fierceDesc}</p>
            <div className="fierce-badges">
              <span className="fierce-badge">
                +25 <ReoTerm term="Mana" lang={lang} />
              </span>
              <span className="fierce-badge">
                Lane 1 → <ReoTerm term="Ngahere" lang={lang} />
              </span>
            </div>
            <button
              type="button"
              className="btn-primary wero-fierce-btn"
              onClick={() => onChoose({ type: 'FIERCE_CHALLENGE' })}
              data-testid="wero-fierce-btn"
            >
              {s.confirmFierce}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
