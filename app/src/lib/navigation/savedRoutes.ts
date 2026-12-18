import type { Hazard } from '../../data/types';
import type { PhotonPlace } from '../photon';
import { uuid } from '../uuid';
import { hazardsOnRoute } from './routeHazards';
import type { Route } from './valhalla';

/** Commute routes kept on this phone. Hazards seen on each route are remembered to show what is new. */
const KEY = 'infralert.nav.savedRoutes';
/** Unreadable saved data is copied here before anything new is written, so it is never silently dropped. */
const BACKUP_KEY = 'infralert.nav.savedRoutes.unreadable';

export type SavedRoute = {
  id: string;
  destination: PhotonPlace;
  route: Route;
  savedAt: string;
  /** ids of the hazards on this route the last time the user looked at it */
  seenHazardIds: string[];
};

export class SavedRouteError extends Error {
  constructor(cause?: unknown) {
    super('Could not save this route on this device.');
    this.name = 'SavedRouteError';
    this.cause = cause;
  }
}

/** Hazards on the saved route geometry that were not seen the last time. */
export function newHazardIds(route: Route, hazards: Hazard[], seenHazardIds: string[]): string[] {
  const seen = new Set(seenHazardIds);
  return hazardsOnRoute(route, hazards)
    .map(({ hazard }) => hazard.id)
    .filter((id) => !seen.has(id));
}

function isSavedRoute(value: unknown): value is SavedRoute {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<SavedRoute>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.destination?.name === 'string' &&
    Array.isArray(entry.route?.points) &&
    entry.route.points.length > 0 &&
    Array.isArray(entry.seenHazardIds)
  );
}

/** Never throws. Unreadable data is backed up and treated as empty. */
export function loadSavedRoutes(): SavedRoute[] {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every(isSavedRoute)) return parsed;
  } catch {
    // handled below
  }
  try {
    localStorage.setItem(BACKUP_KEY, raw);
  } catch {
    // storage is full; the next save still leaves the original bytes in place until it succeeds
  }
  return [];
}

function writeSavedRoutes(list: SavedRoute[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch (error) {
    // a failed write leaves the previous value untouched
    throw new SavedRouteError(error);
  }
}

export function addSavedRoute(destination: PhotonPlace, route: Route, hazards: Hazard[]): SavedRoute {
  const entry: SavedRoute = {
    id: uuid(),
    destination,
    route,
    savedAt: new Date().toISOString(),
    seenHazardIds: hazardsOnRoute(route, hazards).map(({ hazard }) => hazard.id),
  };
  writeSavedRoutes([...loadSavedRoutes(), entry]);
  return entry;
}

export function removeSavedRoute(id: string): void {
  writeSavedRoutes(loadSavedRoutes().filter((entry) => entry.id !== id));
}

/** Marks the route's current hazards as seen. Storage failure keeps the old marks, which is safe. */
export function markSavedRouteSeen(id: string, hazards: Hazard[]): void {
  const list = loadSavedRoutes();
  const entry = list.find((item) => item.id === id);
  if (!entry) return;
  entry.seenHazardIds = hazardsOnRoute(entry.route, hazards).map(({ hazard }) => hazard.id);
  try {
    writeSavedRoutes(list);
  } catch {
    // the next visit will count these hazards as new again
  }
}

export function samePlace(a: PhotonPlace, b: PhotonPlace): boolean {
  return a.name === b.name && a.lat === b.lat && a.lon === b.lon;
}
