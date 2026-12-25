import { FIXED_VISIBLE_WINDOW_LANES, clampLaneWindowStart, getMaxLaneWindowStart } from '../scene';

interface LaneWindowControlsProps {
  displaySlotCount: number;
  laneWindowStart: number;
  camLockActive: boolean;
  onChangeWindowStart: (nextStart: number) => void;
}

/**
 * Tactile flanking slide arrows (‹ / ›) and clickable 1–10 Lane Window Indicator
 * shown whenever more than 5 lanes/slots are active on the fixed 5-lane sliding battlefield.
 */
export function LaneWindowControls({
  displaySlotCount,
  laneWindowStart,
  camLockActive,
  onChangeWindowStart,
}: LaneWindowControlsProps) {
  const maxStart = getMaxLaneWindowStart(displaySlotCount);
  if (maxStart <= 0) return null;

  const start = clampLaneWindowStart(laneWindowStart, displaySlotCount);
  const end = Math.min(displaySlotCount - 1, start + FIXED_VISIBLE_WINDOW_LANES - 1);

  return (
    <>
      <button
        type="button"
        className="lane-slide-arrow lane-slide-left"
        disabled={start <= 0}
        onPointerUp={() => onChangeWindowStart(start - 1)}
        data-testid="lane-slide-left-btn"
        aria-label="Slide lanes left"
      >
        ‹
      </button>

      <button
        type="button"
        className="lane-slide-arrow lane-slide-right"
        disabled={start >= maxStart}
        onPointerUp={() => onChangeWindowStart(start + 1)}
        data-testid="lane-slide-right-btn"
        aria-label="Slide lanes right"
      >
        ›
      </button>

      <div
        className={`lane-window-bar ${camLockActive ? 'is-cam-locked' : ''}`}
        data-testid="lane-window-indicator"
        role="group"
        aria-label={`Visible lanes ${start + 1} to ${end + 1} of ${displaySlotCount}`}
      >
        <span className="lane-window-label">
          Lanes {start + 1}–{end + 1} / {displaySlotCount}
        </span>
        <div className="lane-window-pips">
          {Array.from({ length: displaySlotCount }).map((_, idx) => {
            const inView = idx >= start && idx <= end;
            return (
              <button
                key={idx}
                type="button"
                className={`lane-window-pip ${inView ? 'in-view' : ''} ${idx === start ? 'bracket-start' : ''} ${idx === end ? 'bracket-end' : ''}`}
                data-testid={`lane-window-pip-${idx + 1}`}
                onPointerUp={() => onChangeWindowStart(clampLaneWindowStart(idx - 2, displaySlotCount))}
                aria-label={`Focus lane ${idx + 1}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
