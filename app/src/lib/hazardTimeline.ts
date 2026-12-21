import { languageTag } from './format';
import type { Hazard } from '../data/types';

export type TimelineKind = 'first_seen' | 'confirmed' | 'fixed' | 'reopened';

export interface TimelineEntry {
  kind: TimelineKind;
  at: string;
}

const isKnownTime = (iso: string | null | undefined): iso is string =>
  typeof iso === 'string' && !Number.isNaN(Date.parse(iso));

/**
 * Dated steps for one hazard, oldest first. A step is left out when its time is not stored,
 * so nothing is shown with an invented date.
 */
export function buildHazardTimeline(
  hazard: Pick<Hazard, 'first_seen' | 'confirmed_at' | 'status_history'>,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  if (isKnownTime(hazard.first_seen)) entries.push({ kind: 'first_seen', at: hazard.first_seen });
  if (isKnownTime(hazard.confirmed_at)) entries.push({ kind: 'confirmed', at: hazard.confirmed_at });
  for (const change of hazard.status_history ?? []) {
    if (!isKnownTime(change.changed_at)) continue;
    if (change.to === 'possibly_fixed' || (change.to === 'archived' && change.note === 'fixed_vote')) {
      entries.push({ kind: 'fixed', at: change.changed_at });
    } else if (change.to === 'confirmed' && change.from === 'possibly_fixed') {
      entries.push({ kind: 'reopened', at: change.changed_at });
    }
  }
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Date-only values come from the server as YYYY-MM-DD, so show them in UTC to keep the day. */
export function formatTimelineDate(iso: string): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Intl.DateTimeFormat(languageTag(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(dateOnly ? { timeZone: 'UTC' } : {}),
  }).format(new Date(iso));
}
