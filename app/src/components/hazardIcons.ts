import type { HazardCategory, HazardStatus, Severity } from '../data/types';

// One pictogram per hazard category, drawn on a 24x24 grid as round 2px strokes.
// Static markup only (no user data), so it is safe to inject as innerHTML.
const categoryPaths: Record<HazardCategory, string> = {
  // road in perspective with a dark hole in the lane
  pothole:
    '<path d="M1.5 20L8 6M22.5 20L16 6"/><ellipse cx="12" cy="14.5" rx="4.6" ry="2.6" fill="currentColor" stroke="none"/>',
  // road in perspective with a zigzag crack down the lane
  crack: '<path d="M1.5 20L8 6M22.5 20L16 6"/><path d="M12 7l-2.2 3.4 4.2 2.6-4 2.8 2 3.2"/>',
  // road in perspective with rocks in the lane
  debris:
    '<path d="M1.5 20L8 6M22.5 20L16 6"/><path d="M6.5 18.5l2.6-4.6 3 1.6 2.2-2.6 3.4 5.6z" fill="currentColor"/>',
  // traffic light
  signal:
    '<rect x="8" y="2.5" width="8" height="17" rx="2"/><path d="M12 19.5V22"/><circle cx="12" cy="7" r="1.4"/><circle cx="12" cy="11" r="1.4"/><circle cx="12" cy="15" r="1.4"/>',
  // paw print
  animal:
    '<path d="M8 17.5c0-2.5 1.8-4.5 4-4.5s4 2 4 4.5c0 1.5-1.2 2.5-2.5 2.5-.6 0-1-.3-1.5-.3s-.9.3-1.5.3C9.2 20 8 19 8 17.5z" fill="currentColor"/><circle cx="5.5" cy="11" r="1.7" fill="currentColor"/><circle cx="9.5" cy="6.5" r="1.7" fill="currentColor"/><circle cx="14.5" cy="6.5" r="1.7" fill="currentColor"/><circle cx="18.5" cy="11" r="1.7" fill="currentColor"/>',
  // generic warning triangle
  other: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5"/><path d="M12 17.3v.2"/>',
};

const ICON_ATTRS =
  'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

// Ukraine road sign 1.12 (dip or pothole), public domain, "UA road sign 1.12.svg" on Wikimedia Commons.
const POTHOLE_SIGN =
  '<image class="pothole-sign" href="/images/signs/pothole.svg" x="1" y="2.5" width="26" height="23"/>';

/** Bare pictogram, for pickers and lists that do not show severity. */
export function categoryIconSvg(category: HazardCategory): string {
  if (category === 'pothole') {
    return `<svg viewBox="0 0 28 28" width="100%" height="100%" aria-hidden="true">${POTHOLE_SIGN}</svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" ${ICON_ATTRS}>${categoryPaths[category]}</svg>`;
}

const SEVERITY_TONE: Record<Severity, { ring: string; fill: string; ink: string }> = {
  high: { ring: 'var(--red)', fill: 'var(--red-soft)', ink: 'var(--red)' },
  medium: { ring: 'var(--amber)', fill: 'var(--amber-soft)', ink: 'var(--amber)' },
  low: { ring: 'var(--muted)', fill: 'var(--surface)', ink: 'var(--ink)' },
};

/**
 * Category pictogram in a round badge. Severity sets the color, status the fill (spec 13.2):
 * confirmed = filled, pending = hollow with a dashed ring, possibly fixed = hollow and faded,
 * dismissed / archived / expired = gray.
 */
export function hazardBadgeSvg(category: HazardCategory, status: HazardStatus, severity: Severity | null): string {
  const gone = status === 'dismissed' || status === 'archived' || status === 'expired';
  const base = gone
    ? { ring: 'var(--muted)', fill: 'var(--bg)', ink: 'var(--muted)' }
    : severity === null
      ? { ring: 'var(--line)', fill: 'var(--surface)', ink: 'var(--muted)' }
      : SEVERITY_TONE[severity];
  const filled = status === 'confirmed' && severity !== null;
  const tone = filled
    ? { ring: base.ring, fill: base.ring, ink: 'var(--on-accent)' }
    : gone ? base : { ring: base.ring, fill: 'var(--surface)', ink: base.ink };
  if (category === 'pothole') {
    // Severity is written beside the sign. Status shows as a dashed ring, fading or gray.
    const look = gone ? ' style="filter:grayscale(1)"' : status === 'possibly_fixed' ? ' opacity="0.5"' : '';
    const ring =
      status === 'candidate'
        ? '<circle cx="14" cy="15" r="13.5" fill="none" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3.2 2.4"/>'
        : '';
    return (
      `<svg viewBox="0 0 28 28" width="100%" height="100%" overflow="visible" aria-hidden="true"${look} data-fill="${status === 'confirmed' ? 'filled' : 'hollow'}">` +
      `${ring}${POTHOLE_SIGN}</svg>`
    );
  }
  const dashed = status === 'candidate' ? ' stroke-dasharray="3.2 2.4"' : '';
  const fade = status === 'possibly_fixed' ? ' opacity="0.5"' : '';
  return (
    `<svg viewBox="0 0 28 28" width="100%" height="100%" aria-hidden="true"${fade} data-fill="${filled ? 'filled' : 'hollow'}">` +
    `<circle cx="14" cy="14" r="13" fill="${tone.fill}" stroke="${tone.ring}" stroke-width="${filled ? 1.5 : 2}"${dashed}/>` +
    `<g transform="translate(4.6 4.6) scale(0.783)" color="${tone.ink}" ${ICON_ATTRS} stroke-width="2.2">` +
    categoryPaths[category] +
    '</g></svg>'
  );
}
