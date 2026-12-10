import type { HazardCategory, HazardStatus, Severity } from '../data/types';
import { strings } from '../strings';
import { categoryIconSvg, hazardBadgeSvg } from './hazardIcons';

type HazardGlyphProps = {
  category: HazardCategory;
  status: HazardStatus;
  severity: Severity | null;
  /** Square box size in px. Default 28. */
  size?: number;
};

/** Hazard type pictogram in a badge colored by severity; ring style shows status. */
export function HazardGlyph({ category, status, severity, size = 28 }: HazardGlyphProps) {
  const label = `${strings.category[category]}, ${severity ? strings.severity[severity] : 'Not rated'}, ${strings.status[status]}`;
  return (
    <span
      className="hazard-glyph"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: hazardBadgeSvg(category, status, severity) }}
    />
  );
}

/** Bare hazard type pictogram (no severity), e.g. in the report category picker. */
export function CategoryIcon({ category, size = 22 }: { category: HazardCategory; size?: number }) {
  return (
    <span
      className="hazard-glyph"
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: categoryIconSvg(category) }}
    />
  );
}
