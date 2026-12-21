import type { Hazard, HazardCategory, HazardStatus, Severity } from '../data/types';
import { strings } from '../strings';

/** Map and list filters (spec 13.2 and 13.3). Both screens share them, so a filter set on one shows on the other. */
export type HazardFilters = {
  category: HazardCategory | 'all';
  severity: Severity | 'all';
  status: HazardStatus | 'all';
  recency: 'all' | '7d' | '30d';
};

export const NO_FILTERS: HazardFilters = {
  category: 'all',
  severity: 'all',
  status: 'all',
  recency: 'all',
};

const KEY = 'infralert.hazard.filters';
const DAY_MS = 86_400_000;

type FilterChip = readonly [keyof HazardFilters, string, string];

export const TYPE_CHIPS: readonly FilterChip[] = [
  ['category', 'all', strings.list.filterCategory],
  ['category', 'pothole', strings.category.pothole],
  ['category', 'crack', strings.category.crack],
  ['category', 'debris', strings.category.debris],
  ['category', 'signal', strings.category.signal],
  ['category', 'animal', strings.category.animal],
  ['category', 'other', strings.category.other],
];

export const SEVERITY_CHIPS: readonly FilterChip[] = [
  ['severity', 'all', strings.list.filterSeverity],
  ['severity', 'high', strings.severity.high],
  ['severity', 'medium', strings.severity.medium],
  ['severity', 'low', strings.severity.low],
];

export const STATUS_CHIPS: readonly FilterChip[] = [
  ['status', 'all', strings.list.filterStatus],
  ['status', 'confirmed', strings.status.confirmed],
  ['status', 'possibly_fixed', strings.status.possibly_fixed],
  ['status', 'candidate', strings.status.candidate],
];

export const RECENCY_CHIPS: readonly FilterChip[] = [
  ['recency', 'all', strings.list.filterRecency],
  ['recency', '7d', strings.list.days(7)],
  ['recency', '30d', strings.list.days(30)],
];

export function filterHazards(items: Hazard[], filters: HazardFilters, now = Date.now()): Hazard[] {
  return items.filter((h) => {
    if (filters.category !== 'all' && h.category !== filters.category) return false;
    if (filters.severity !== 'all' && h.severity !== filters.severity) return false;
    if (filters.status !== 'all' && h.status !== filters.status) return false;
    const age = now - new Date(h.last_seen).getTime();
    if (filters.recency === '7d' && age > 7 * DAY_MS) return false;
    if (filters.recency === '30d' && age > 30 * DAY_MS) return false;
    return true;
  });
}

export function activeFilterCount(filters: HazardFilters): number {
  return Object.values(filters).filter((value) => value !== 'all').length;
}

export function getHazardFilters(): HazardFilters {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return NO_FILTERS;
    return { ...NO_FILTERS, ...(JSON.parse(raw) as Partial<HazardFilters>) };
  } catch {
    return NO_FILTERS;
  }
}

export function saveHazardFilters(filters: HazardFilters): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(filters));
  } catch {
    // filters reset on the next visit
  }
}
