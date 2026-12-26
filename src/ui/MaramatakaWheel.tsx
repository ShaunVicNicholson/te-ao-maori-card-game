import { useEffect, useState } from 'react';
import {
  MARAMATAKA_CYCLE,
  getHourlyMaramatakaState,
  type MaramatakaPhase,
  type MaramatakaState,
} from '../engine';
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

function formatCountdownMs(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Custom Atua-colored SVG Lunar Phase Medallion (ZERO OS moon emojis):
 * 1. HOATA (Tāne-mahuta)          — Glowing Emerald/Pounamu Crescent (#10B981)
 * 2. TANGAROA_A_MUA (Tangaroa)    — Luminous Ocean Turquoise Half Moon (#06B6D4)
 * 3. TAMATEA (Tāwhirimātea)       — Electric Storm-Blue Gibbous (#3B82F6)
 * 4. RAKAUNUI (Tūmatauenga)       — Radiant Kōkōwai Crimson Full Orb (#EF4444)
 * 5. WHIRO_MOON (Whiro)           — Pitch-Black Obsidian Core + Violet Corona (#8B5CF6)
 */
export function MaramatakaMoonSvg({
  phase,
  size = 28,
}: {
  phase: MaramatakaPhase;
  size?: number;
}) {
  const clipId = `moonClip_${phase}_${size}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      className={`maramataka-moon-svg moon-${phase.toLowerCase()}`}
      data-testid={`maramataka-moon-svg-${phase}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="18" cy="18" r="12" />
        </clipPath>
      </defs>

      {phase === 'HOATA' && (
        <>
          <circle cx="18" cy="18" r="15.5" fill="rgba(16, 185, 129, 0.16)" stroke="#10B981" strokeOpacity="0.45" strokeWidth="1.2" />
          <circle cx="18" cy="18" r="12" fill="#06281E" />
          <g clipPath={`url(#${clipId})`}>
            <circle cx="18" cy="18" r="12" fill="#10B981" />
            <circle cx="11.5" cy="17.2" r="11.5" fill="#06281E" />
          </g>
          <circle cx="18" cy="18" r="12" fill="none" stroke="#34D399" strokeWidth="1.2" strokeOpacity="0.7" />
        </>
      )}

      {phase === 'TANGAROA_A_MUA' && (
        <>
          <circle cx="18" cy="18" r="15.5" fill="rgba(6, 182, 212, 0.16)" stroke="#06B6D4" strokeOpacity="0.48" strokeWidth="1.2" />
          <circle cx="18" cy="18" r="12" fill="#072430" />
          <path d="M 18 6 A 12 12 0 0 1 18 30 Z" fill="#06B6D4" />
          <circle cx="18" cy="18" r="12" fill="none" stroke="#22D3EE" strokeWidth="1.2" strokeOpacity="0.75" />
        </>
      )}

      {phase === 'TAMATEA' && (
        <>
          <circle cx="18" cy="18" r="15.5" fill="rgba(59, 130, 246, 0.18)" stroke="#3B82F6" strokeOpacity="0.5" strokeWidth="1.2" />
          <circle cx="18" cy="18" r="12" fill="#0B1A33" />
          <g clipPath={`url(#${clipId})`}>
            <path d="M 18 6 A 12 12 0 0 1 18 30 Z" fill="#3B82F6" />
            <ellipse cx="18" cy="18" rx="6.8" ry="12" fill="#3B82F6" />
          </g>
          <circle cx="18" cy="18" r="12" fill="none" stroke="#60A5FA" strokeWidth="1.2" strokeOpacity="0.75" />
        </>
      )}

      {phase === 'RAKAUNUI' && (
        <>
          <circle cx="18" cy="18" r="16" fill="rgba(239, 68, 68, 0.22)" stroke="#F87171" strokeOpacity="0.58" strokeWidth="1.2" />
          <circle cx="18" cy="18" r="12" fill="#DC2626" />
          <circle cx="15" cy="14" r="5" fill="#EF4444" opacity="0.85" />
          <circle cx="18" cy="18" r="12" fill="none" stroke="#F87171" strokeWidth="1.6" />
        </>
      )}

      {phase === 'WHIRO_MOON' && (
        <>
          <circle cx="18" cy="18" r="15.8" fill="rgba(139, 92, 246, 0.24)" stroke="#A855F7" strokeOpacity="0.6" strokeWidth="1.4" />
          <circle cx="18" cy="18" r="12" fill="#090512" stroke="#8B5CF6" strokeWidth="2.4" />
          <circle cx="18" cy="18" r="9.8" fill="#090512" stroke="#C084FC" strokeOpacity="0.45" strokeWidth="0.9" />
        </>
      )}
    </svg>
  );
}

export function MaramatakaWheel({
  maramatakaState,
  shiftTimestamp,
  lang,
}: MaramatakaWheelProps) {
  const [open, setOpen] = useState(false);
  const [pulsing, setPulsing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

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

  // Automatically refresh the wheel on global hour rollover while preserving mid-battle card shifts
  const displayState =
    nowMs >= maramatakaState.nextShiftTimestampMs
      ? getHourlyMaramatakaState(nowMs)
      : maramatakaState;

  const remainingMs = Math.max(0, displayState.nextShiftTimestampMs - nowMs);
  const countdownText = formatCountdownMs(remainingMs);
  const s = UI_STRINGS[lang];
  const activeMeta = MARAMATAKA_I18N[displayState.currentPhase];
  const rotationDeg = -(displayState.phaseIndex * SEGMENT_ANGLE);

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
              const isActive = idx === displayState.phaseIndex;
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

        <span className="maramataka-glyph maramataka-glyph-svg" aria-hidden="true">
          <MaramatakaMoonSvg phase={displayState.currentPhase} size={30} />
        </span>

        <span className="maramataka-countdown" data-testid="maramataka-countdown">
          {countdownText}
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
                <span className="maramataka-active-glyph">
                  <MaramatakaMoonSvg phase={displayState.currentPhase} size={40} />
                </span>
                <div className="maramataka-active-meta">
                  <span
                    className="maramataka-active-badge"
                    style={{ color: activeMeta.color }}
                    data-testid="maramataka-next-shift"
                  >
                    {s.maramatakaActive} • {s.nextShiftIn} {countdownText}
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
                const isActive = idx === displayState.phaseIndex;
                return (
                  <div
                    key={info.phase}
                    className={`maramataka-rot-row ${isActive ? 'is-active' : ''}`}
                    style={isActive ? { borderColor: meta.color } : undefined}
                  >
                    <span className="maramataka-rot-index">{idx + 1}</span>
                    <span className="maramataka-rot-glyph">
                      <MaramatakaMoonSvg phase={info.phase} size={26} />
                    </span>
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
