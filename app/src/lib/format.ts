import { getSettings } from './settings';

/** Round metres to nearest 10, then format in m or ft by the distance unit setting. */
export function formatDistance(metres: number, unit: 'metric' | 'imperial' = getSettings().distanceUnit): string {
  if (unit === 'imperial') {
    const feet = metres * 3.28084;
    const rounded = Math.round(feet / 10) * 10;
    return `${rounded} ft`;
  }
  const rounded = Math.round(metres / 10) * 10;
  return `${rounded} m`;
}

export function formatRelativeDate(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const diffMs = then.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (absMs < hour) {
    return rtf.format(Math.round(diffMs / minute), 'minute');
  }
  if (absMs < day) {
    return rtf.format(Math.round(diffMs / hour), 'hour');
  }
  if (absMs < 30 * day) {
    return rtf.format(Math.round(diffMs / day), 'day');
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(then);
}

export function formatNumber(value: number, digits = 2): string {
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
