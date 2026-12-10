import type { HazardStatus, Severity } from '../data/types';
import { strings } from '../strings';

type HazardGlyphProps = {
  status: HazardStatus;
  severity: Severity;
  /** Fixed square box size in px. Diamond is one size, centered. Default 24 (rows). */
  size?: number;
  labeled?: boolean;
};

export function HazardGlyph({ status, severity, size = 24, labeled = false }: HazardGlyphProps) {
  const outlined = status === 'possibly_fixed';
  const dashed = status === 'candidate';
  const label = `${strings.severity[severity]}, ${
    status === 'candidate' ? strings.status.candidate : strings.status[status]
  }`;

  return (
    <span
      className="hazard-glyph"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <svg width="100%" height="100%" viewBox="0 0 18 18" aria-hidden="true">
        <polygon
          points="9,1.5 16.5,9 9,16.5 1.5,9"
          fill={outlined ? 'none' : 'var(--warn)'}
          fillOpacity={dashed ? 0.4 : 1}
          stroke={outlined || dashed ? 'var(--warn)' : 'var(--ink)'}
          strokeWidth={dashed ? 2 : 1.5}
          strokeDasharray={dashed ? '3 2' : undefined}
          strokeLinejoin="round"
        />
      </svg>
      {labeled ? (
        <title>
          {strings.severity[severity]} {strings.status[status === 'candidate' ? 'candidate' : status]}
        </title>
      ) : null}
    </span>
  );
}
