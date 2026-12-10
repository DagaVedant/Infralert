import type { HazardStatus, Severity } from '../data/types';
import { strings } from '../strings';

type HazardGlyphProps = {
  status: HazardStatus;
  severity: Severity;
  size?: number;
  labeled?: boolean;
};

function sizeForSeverity(severity: Severity, base: number): number {
  if (severity === 'low') return Math.round(base * 0.7);
  if (severity === 'high') return base;
  return Math.round(base * 0.85);
}

export function HazardGlyph({ status, severity, size = 36, labeled = false }: HazardGlyphProps) {
  const px = sizeForSeverity(severity, size);
  const points =
    status === 'possibly_fixed'
      ? '9,3 15,9 9,15 3,9'
      : status === 'candidate'
        ? '9,2 16,9 9,16 2,9'
        : '9,1 17,9 9,17 1,9';

  const filled = status === 'confirmed';
  const dashed = status === 'candidate';
  const label = `${strings.severity[severity]}, ${
    status === 'candidate' ? strings.status.candidate : strings.status[status]
  }`;

  return (
    <svg
      className="hazard-glyph"
      width={px}
      height={px}
      viewBox="0 0 18 18"
      role="img"
      aria-label={label}
    >
      <polygon
        points={points}
        fill={filled ? 'var(--warn)' : 'var(--surface)'}
        stroke="var(--ink)"
        strokeWidth={1.5}
        strokeDasharray={dashed ? '3 2' : undefined}
      />
      {labeled ? (
        <title>
          {strings.severity[severity]} {strings.status[status === 'candidate' ? 'candidate' : status]}
        </title>
      ) : null}
    </svg>
  );
}
