import { useId, useState } from 'react';
import './AlertPill.css';

type AlertPillProps = {
  title: string;
  distance: string;
  lane: string;
  distanceLabel: string;
  laneLabel: string;
  expandLabel: string;
  collapseLabel: string;
};

export function AlertPill({
  title,
  distance,
  lane,
  distanceLabel,
  laneLabel,
  expandLabel,
  collapseLabel,
}: AlertPillProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  return (
    <div className="alert-pill" role="status" aria-label={title}>
      <button
        className="alert-pill__toggle"
        type="button"
        aria-label={expanded ? collapseLabel : expandLabel}
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded((isExpanded) => !isExpanded)}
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
