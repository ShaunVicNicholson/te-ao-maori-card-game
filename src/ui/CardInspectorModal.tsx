import { useMemo, useState } from 'react';
import type { CardDefinition, LaneUnit } from '../engine/types';
import { getCardPortraitDataUrl } from '../scene';
import { UI_STRINGS, type LanguageMode } from './i18n';

interface CardInspectorModalProps {
  unit: LaneUnit;
  card: CardDefinition;
  lang: LanguageMode;
  globalMokoPreview: boolean;
  onClose: () => void;
}

export function CardInspectorModal({
  unit,
  card,
  lang,
  globalMokoPreview,
  onClose,
}: CardInspectorModalProps) {
  const s = UI_STRINGS[lang];
  const [localMoko, setLocalMoko] = useState(globalMokoPreview || card.mokoTier !== 'NONE');
  const portraitUrl = useMemo(() => getCardPortraitDataUrl(card), [card]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={card.name}>
      <div className="inspector-modal" onClick={(e) => e.stopPropagation()}>
        <div className={`inspector-art ${localMoko ? 'moko-glow' : ''}`}>
          <img src={portraitUrl} alt={card.name} />
        </div>
        <div className="inspector-body">
          <div className="inspector-stars">{'★'.repeat(card.rarity)}</div>
          <h3>{card.name}</h3>
          <p className="inspector-reo">{card.reoName}</p>
          <div className="inspector-stats">
            <span>ATK {unit.currentAtk}</span>
            <span>
              HP {unit.currentHp}/{unit.maxHp}
            </span>
            <span>Wait {card.waitTime}</span>
          </div>

          <div className="inspector-section">
            <strong>Skills</strong>
            <ul>
              {card.skills.map((sk) => (
                <li key={sk.id}>
                  <span className="sk-name">{sk.name}</span> — {sk.trigger} • {sk.effectType} ({sk.value})
                </li>
              ))}
            </ul>
          </div>

          {unit.activeStatuses.length > 0 && (
            <div className="inspector-section">
              <strong>Active Statuses</strong>
              <div className="status-chips">
                {unit.activeStatuses.map((st, i) => (
                  <span key={`${st.type}_${i}`} className="status-chip">
                    {st.type}
                    {st.value !== undefined ? ` (${st.value})` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="inspector-actions">
            <button
              type="button"
              className={`toggle-pill ${localMoko ? 'active' : ''}`}
              onClick={() => setLocalMoko((v) => !v)}
            >
              {s.mokoPreview}: {localMoko ? 'ON' : 'OFF'}
            </button>
            <button type="button" className="btn-secondary" onClick={onClose}>
              {s.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
