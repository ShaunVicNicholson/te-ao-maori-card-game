import { FIXED_VISIBLE_WINDOW_LANES } from '../scene';
import type { FloatingPopup } from './useMatchSession';

interface FloatingPopupsProps {
  popups: FloatingPopup[];
  visibleLaneCount: number;
  laneWindowStart?: number;
  playableMidPct?: number;
}

export function FloatingPopups({
  popups,
  visibleLaneCount,
  laneWindowStart = 0,
  playableMidPct = 44,
}: FloatingPopupsProps) {
  const isSliding = visibleLaneCount > FIXED_VISIBLE_WINDOW_LANES;
  const denom = isSliding
    ? FIXED_VISIBLE_WINDOW_LANES - 1
    : Math.max(1, visibleLaneCount - 1);

  return (
    <div className="popups-layer" aria-hidden="true">
      {popups.map((p) => {
        const relIndex = isSliding ? p.laneIndex - laneWindowStart : p.laneIndex;
        const clampedRel = Math.max(0, Math.min(denom, relIndex));
        const leftPct = 28 + (clampedRel / denom) * 46;
        const topPct =
          p.side === 'ENEMY'
            ? playableMidPct - 16
            : p.side === 'PLAYER'
            ? playableMidPct + 16
            : playableMidPct;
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
