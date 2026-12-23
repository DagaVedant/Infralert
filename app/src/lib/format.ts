import { strings } from '../strings';
import { formatRouteDistance } from './navigation/format';
import { getSettings, LANGUAGE_TAG } from './settings';

/** Round metres to nearest 10, then format by the distance unit setting, in km or miles when long. Never "0 m away". */
export function formatDistance(metres: number, unit: 'metric' | 'imperial' = getSettings().distanceUnit): string {
  if (unit === 'imperial') {
    const feet = metres * 3.28084;
    const rounded = Math.round(feet / 10) * 10;
    if (rounded >= 1000) return formatRouteDistance(metres, unit);
    return rounded < 10 ? strings.common.under('10 ft') : `${rounded} ft`;
  }
  const rounded = Math.round(metres / 10) * 10;
  if (rounded >= 1000) return formatRouteDistance(metres, unit);
  return rounded < 10 ? strings.common.under('10 m') : `${rounded} m`;
}

const KM_PER_MILE = 1.609344;
type Unit = 'metric' | 'imperial';

/** A chosen radius such as 5 km, in the distance unit setting. */
export function formatRadius(km: number, unit: Unit = getSettings().distanceUnit): string {
  return unit === 'imperial' ? `${(km / KM_PER_MILE).toFixed(1)} mi` : `${km} km`;
}

export function formatSpeed(kmh: number, unit: Unit = getSettings().distanceUnit): string {
  return unit === 'imperial' ? `${Math.round(kmh / KM_PER_MILE)} mph` : `${Math.round(kmh)} km/h`;
}

/** A GPS error, to the metre or foot. */
export function formatAccuracy(metres: number, unit: Unit = getSettings().distanceUnit): string {
  return unit === 'imperial' ? `${Math.round(metres * 3.28084)} ft` : `${Math.round(metres)} m`;
}

/** A day without a time. The browser reads it as midnight in Greenwich, which is the day before in America. */
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Dates and numbers follow the language chosen in the app, not the browser's. */
export const languageTag = (): string => LANGUAGE_TAG[getSettings().language];

/** Today's date here as YYYY-MM-DD. The ISO date in UTC can already be tomorrow. */
export function localDay(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function formatRelativeDate(iso: string, now = new Date()): string {
  const then = new Date(DAY_ONLY.test(iso) ? `${iso}T00:00` : iso);
  const diffMs = then.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat(languageTag(), { numeric: 'auto' });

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

  return new Intl.DateTimeFormat(languageTag(), {
    month: 'short',
    day: 'numeric',
  }).format(then);
}

export function formatNumber(value: number, digits = 2): string {
  return new Intl.NumberFormat(languageTag(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
