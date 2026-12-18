import { useEffect, useId, useRef, useState } from 'react';
import './AlertPill.css';

/** A pill that opened for a new alert collapses by itself after this long. */
export const AUTO_COLLAPSE_MS = 4_000;

type AlertPillProps = {
  title: string;
  distance: string;
  lane: string;
  distanceLabel: string;
  laneLabel: string;
  expandLabel: string;
  collapseLabel: string;
  /** Changes when a new alert arrives. The pill opens by itself and collapses after a few seconds. */
  autoExpandSignal?: number;
};

export function AlertPill({
  title,
  distance,
  lane,
  distanceLabel,
  laneLabel,
  expandLabel,
  collapseLabel,
  autoExpandSignal,
}: AlertPillProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const collapseTimer = useRef<number | null>(null);

  const stopAutoCollapse = () => {
    if (collapseTimer.current !== null) {
      window.clearTimeout(collapseTimer.current);
      collapseTimer.current = null;
    }
  };

  useEffect(() => {
    if (autoExpandSignal === undefined) return;
    setExpanded(true);
    stopAutoCollapse();
    collapseTimer.current = window.setTimeout(() => setExpanded(false), AUTO_COLLAPSE_MS);
    return stopAutoCollapse;
  }, [autoExpandSignal]);

  return (
    <div className="alert-pill" role="status" aria-label={title}>
      <button
        className="alert-pill__toggle"
        type="button"
        aria-label={expanded ? collapseLabel : expandLabel}
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => {
          stopAutoCollapse();
          setExpanded((isExpanded) => !isExpanded);
        }}
      >
        <span className="alert-pill__title">{title}</span>
        <span className="alert-pill__indicator" aria-hidden="true">
          {expanded ? '−' : '+'}
        </span>
      </button>
      <div
        className={`alert-pill__details${expanded ? ' alert-pill__details--expanded' : ''}`}
        id={detailsId}
        aria-hidden={!expanded}
      >
        <dl className="alert-pill__details-content">
          <div className="alert-pill__detail">
            <dt>{distanceLabel}</dt>
            <dd>{distance}</dd>
          </div>
          <div className="alert-pill__detail">
            <dt>{laneLabel}</dt>
            <dd>{lane}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}