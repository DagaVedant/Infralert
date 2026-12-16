import type { PhotonPlace } from '../photon';
import type { Route } from './valhalla';

/** The chosen route is kept so guidance survives a lost connection or a reload. */
const KEY = 'infralert.nav.route';

export type CachedRoute = { destination: PhotonPlace; route: Route; savedAt: string };

export function saveRoute(destination: PhotonPlace, route: Route): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ destination, route, savedAt: new Date().toISOString() }));
  } catch {
    // guidance still works from memory
  }
}

export function loadRoute(): CachedRoute | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRoute;
    if (!parsed?.route?.points?.length || !parsed.destination) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearRoute(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
