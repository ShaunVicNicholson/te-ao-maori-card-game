import type { FloatingPopup } from './useMatchSession';

interface FloatingPopupsProps {
  popups: FloatingPopup[];
  visibleLaneCount: number;
}

export function FloatingPopups({ popups, visibleLaneCount }: FloatingPopupsProps) {
  const denom = Math.max(1, visibleLaneCount - 1);
  return (
    <div className="popups-layer" aria-hidden="true">
      {popups.map((p) => {
        const leftPct = 24 + (Math.min(p.laneIndex, denom) / denom) * 52;
        const topPct = p.side === 'ENEMY' ? 23 : p.side === 'PLAYER' ? 53 : 38;
        return (
          <div
            key={p.id}
            className={`floating-popup popup-${p.kind}`}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
          >
            {p.text}
          </div>
        );
      })}
    </div>
  );
}
