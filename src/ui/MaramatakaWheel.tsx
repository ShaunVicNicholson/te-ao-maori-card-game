import { useEffect, useState } from 'react';
import { MARAMATAKA_CYCLE, type MaramatakaState } from '../engine';
import { MARAMATAKA_I18N, UI_STRINGS, type LanguageMode } from './i18n';

interface MaramatakaWheelProps {
  maramatakaState?: MaramatakaState;
  shiftTimestamp?: number;
  lang: LanguageMode;
}

const SEGMENT_COUNT = MARAMATAKA_CYCLE.length;
const SEGMENT_ANGLE = 360 / SEGMENT_COUNT;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcWedge(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number
) {
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, endAngle);
  const p3 = polarToCartesian(cx, cy, innerR, endAngle);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function MaramatakaWheel({
  maramatakaState,
  shiftTimestamp,
  lang,
}: MaramatakaWheelProps) {
  const [open, setOpen] = useState(false);
  const [pulsing, setPulsing] = useState(false);

  useEffect(() => {
    if (!shiftTimestamp) return;
    setPulsing(true);
    const id = window.setTimeout(() => setPulsing(false), 1100);
    return () => window.clearTimeout(id);
  }, [shiftTimestamp]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!maramatakaState) return null;

  const s = UI_STRINGS[lang];
  const activeMeta = MARAMATAKA_I18N[maramatakaState.currentPhase];
  const rotationDeg = -(maramatakaState.phaseIndex * SEGMENT_ANGLE);

  return (
    <div className="maramataka-anchor" data-testid="maramataka-wheel-container">
      <button
        type="button"
        className={`maramataka-wheel-btn ${pulsing ? 'is-shifting' : ''} ${open ? 'is-open' : ''}`}
        data-testid="maramataka-wheel-btn"
        aria-expanded={open}
        aria-label={`${s.maramatakaTitle}: ${activeMeta.title[lang]}`}
        style={
          {
            '--maramataka-color': activeMeta.color,
            '--maramataka-glow': activeMeta.ringGlow,
          } as React.CSSProperties
        }
        onPointerUp={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <svg
          className="maramataka-svg"
          viewBox="0 0 80 80"
          aria-hidden="true"
        >
          <circle cx="40" cy="40" r="37" className="maramataka-rim" />
          <g
            className="maramataka-ring-group"
            style={{ transform: `rotate(${rotationDeg}deg)` }}
          >
            {MARAMATAKA_CYCLE.map((info, idx) => {
              const meta = MARAMATAKA_I18N[info.phase];
              const start = idx * SEGMENT_ANGLE - SEGMENT_ANGLE / 2 + 2;
              const end = idx * SEGMENT_ANGLE + SEGMENT_ANGLE / 2 - 2;
              const isActive = idx === maramatakaState.phaseIndex;
              return (
                <path
                  key={info.phase}
                  d={describeArcWedge(40, 40, 23, 34, start, end)}
                  fill={meta.color}
                  fillOpacity={isActive ? 0.96 : 0.3}
                  stroke={isActive ? '#fff7d6' : 'rgba(255,255,255,0.22)'}
                  strokeWidth={isActive ? 1.4 : 0.6}
                />
              );
            })}
          </g>
          <circle cx="40" cy="40" r="20" className="maramataka-core" />
          {/* Top indicator pointer */}
          <polygon points="40,1 35.5,8.5 44.5,8.5" fill="#fff7d6" />
        </svg>

        <span className="maramataka-glyph" aria-hidden="true">
          {activeMeta.glyph}
        </span>

        <span className="maramataka-countdown" data-testid="maramataka-countdown">
          {maramatakaState.roundsRemainingInPhase}R
        </span>

        <span className="maramataka-phase-pill" data-testid="maramataka-phase-label">
          {activeMeta.shortLabel[lang]}
        </span>
      </button>

      {open && (
        <>
          <div
            className="maramataka-backdrop"
            onPointerUp={() => setOpen(false)}
          />
          <aside
            className="maramataka-popover"
            role="dialog"
            aria-label={s.maramatakaTitle}
            data-testid="maramataka-popover"
          >
            <div className="maramataka-pop-header">
              <div>
                <div className="maramataka-pop-title">{s.maramatakaTitle}</div>
                <div className="maramataka-pop-sub">{s.maramatakaRotation}</div>
              </div>
              <button
                type="button"
                className="preset-close"
                aria-label={s.close}
                onPointerUp={() => setOpen(false)}
              >
                ×
              </button>
            </div>

            <div
              className="maramataka-active-card"
              style={{ borderColor: activeMeta.color, boxShadow: `0 0 18px ${activeMeta.ringGlow}` }}
            >
              <div className="maramataka-active-top">
                <span className="maramataka-active-glyph">{activeMeta.glyph}</span>
                <div className="maramataka-active-meta">
                  <span className="maramataka-active-badge" style={{ color: activeMeta.color }}>
                    {s.maramatakaActive} • {maramatakaState.roundsRemainingInPhase} {s.roundsLeft}
                  </span>
                  <strong>{activeMeta.title[lang]}</strong>
                  <span className="maramataka-active-faction">{activeMeta.factionLabel[lang]}</span>
                </div>
              </div>
              <p className="maramataka-active-bonus">{activeMeta.bonus[lang]}</p>
            </div>

            <div className="maramataka-rotation-list">
              {MARAMATAKA_CYCLE.map((info, idx) => {
                const meta = MARAMATAKA_I18N[info.phase];
                const isActive = idx === maramatakaState.phaseIndex;
                return (
                  <div
                    key={info.phase}
                    className={`maramataka-rot-row ${isActive ? 'is-active' : ''}`}
                    style={isActive ? { borderColor: meta.color } : undefined}
                  >
                    <span className="maramataka-rot-index">{idx + 1}</span>
                    <span className="maramataka-rot-glyph">{meta.glyph}</span>
                    <div className="maramataka-rot-copy">
                      <div className="maramataka-rot-name">
                        <strong>{meta.title[lang]}</strong>
                        <span style={{ color: meta.color }}>{meta.factionLabel[lang]}</span>
                      </div>
                      <div className="maramataka-rot-bonus">{meta.bonus[lang]}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
