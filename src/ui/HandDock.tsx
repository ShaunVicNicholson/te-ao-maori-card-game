import { useMemo, useRef, useState } from 'react';
import { DEFAULT_CATALOG, getBoardFramingMetrics, getCardDefinition } from '../engine';
import type { CardDefinition, KillBorderTier, MatchState } from '../engine/types';
import { getCardPortraitDataUrl } from '../scene';
import { UI_STRINGS, type LanguageMode } from './i18n';
import { MythicCardMedia } from './MythicCardMedia';

interface HandDockProps {
  matchState: MatchState;
  lang: LanguageMode;
  disabled: boolean;
  cardKillBorders?: Record<string, KillBorderTier>;
  onDeployCard: (handIndex: number) => void;
  onInspectCard?: (card: CardDefinition) => void;
  onDraggingChange: (dragging: boolean) => void;
}

interface DragState {
  handIndex: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
}

export function HandDock({
  matchState,
  lang,
  disabled,
  cardKillBorders,
  onDeployCard,
  onInspectCard,
  onDraggingChange,
}: HandDockProps) {
  const s = UI_STRINGS[lang];
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tilts, setTilts] = useState<Record<number, { rx: number; ry: number }>>({});
  const pointerIdRef = useRef<number | null>(null);

  const metrics = getBoardFramingMetrics(matchState, DEFAULT_CATALOG);
  const canDeployPhase = !disabled && matchState.activeSide === 'PLAYER' && metrics.canDeployAnyCard;
  const readyCount = matchState.playerHand.filter((h) => h.currentWait === 0).length;

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const h of matchState.playerHand) {
      if (!map[h.cardId]) {
        map[h.cardId] = getCardPortraitDataUrl(getCardDefinition(h.cardId, DEFAULT_CATALOG));
      }
    }
    return map;
  }, [matchState.playerHand]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number, isReady: boolean) => {
    if (!canDeployPhase || !isReady) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerIdRef.current = e.pointerId;
    setDrag({
      handIndex,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    });
    onDraggingChange(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilts((prev) => ({
      ...prev,
      [handIndex]: { rx: -ny * 14, ry: nx * 16 },
    }));

    if (drag && drag.handIndex === handIndex && pointerIdRef.current === e.pointerId) {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      setDrag({
        ...drag,
        x: e.clientX,
        y: e.clientY,
        moved: drag.moved || dist > 10,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>, handIndex: number) => {
    if (!drag || drag.handIndex !== handIndex) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const draggedUpOntoBoard = e.clientY < window.innerHeight * 0.72;
    const wasTap = !drag.moved;

    setDrag(null);
    pointerIdRef.current = null;
    onDraggingChange(false);

    if (canDeployPhase && (draggedUpOntoBoard || wasTap)) {
      onDeployCard(handIndex);
    }
  };

  const handlePointerCancel = () => {
    setDrag(null);
    pointerIdRef.current = null;
    onDraggingChange(false);
  };

  return (
    <section className="hand-dock" aria-label="Player Hand">
      <div className="hand-hint">
        {readyCount > 0 && canDeployPhase ? s.dragHint : s.noUnitsReady}
      </div>
      <div className="hand-cards">
        {matchState.playerHand.map((entry, idx) => {
          const def = getCardDefinition(entry.cardId, DEFAULT_CATALOG);
          const isReady = entry.currentWait === 0;
          const isDragging = drag?.handIndex === idx;
          const tilt = tilts[idx] ?? { rx: 0, ry: 0 };
          const dx = isDragging ? drag.x - drag.startX : 0;
          const dy = isDragging ? drag.y - drag.startY : 0;
          const killBorder = cardKillBorders?.[entry.cardId] ?? 'NONE';

          const isPlayable = isReady && canDeployPhase;
          const baseLift = isPlayable ? -8 : 4;
          const factionKey = def.traits[0].toLowerCase();

          return (
            <button
              key={`${entry.cardId}_${idx}`}
              type="button"
              className={`hand-card hand-faction-${factionKey} kill-border-${killBorder} ${
                def.rarity === 5 ? 'is-mythic5' : ''
              } ${isPlayable ? 'is-ready' : 'is-waiting'} ${isDragging ? 'is-dragging' : ''}`}
              style={{
                transform: isDragging
                  ? `translate(${dx}px, ${dy}px) scale(1.08) rotateY(${tilt.ry}deg)`
                  : `translateY(${baseLift}px) perspective(600px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }}
              onPointerDown={(e) => handlePointerDown(e, idx, isReady)}
              onPointerMove={(e) => handlePointerMove(e, idx)}
              onPointerUp={(e) => {
                if (isReady && canDeployPhase) {
                  handlePointerUp(e, idx);
                } else {
                  onInspectCard?.(def);
                }
              }}
              onPointerCancel={handlePointerCancel}
              onPointerLeave={() => setTilts((prev) => ({ ...prev, [idx]: { rx: 0, ry: 0 } }))}
              aria-label={`${def.name} (${isReady ? s.ready : `${s.wait} ${entry.currentWait}`})`}
              data-testid={`hand-card-${idx}`}
            >
              <MythicCardMedia card={def} portraitSrc={portraits[entry.cardId]} />
              <div className={`wait-badge ${isReady ? 'ready' : ''}`}>
                {isReady ? s.ready : `${entry.currentWait}`}
              </div>
              <span
                className="hand-inspect-btn"
                role="button"
                tabIndex={-1}
                aria-label={`Inspect ${def.name}`}
                data-testid={`hand-inspect-${idx}`}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  onInspectCard?.(def);
                }}
              >
                ⓘ
              </span>
              <div className="hand-card-name">
                {lang === 'MI' ? def.reoName : def.name}
              </div>
              <div className="hand-card-stats">
                <span className="stat-atk">{def.baseAtk}</span>
                <span className="stat-hp">{def.baseHp}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
