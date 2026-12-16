import type { Hazard } from '../data/types';
import { fetchHazards } from './backend';

/**
 * Last hazard list from the server, kept on this phone so the map, the list
 * and drive-mode alerts still work offline.
 */
const KEY = 'infralert.hazards.cache';

export type CachedHazards = { hazards: Hazard[]; savedAt: string };

export function saveHazardCache(hazards: Hazard[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ hazards, savedAt: new Date().toISOString() }));
  } catch {
    // the phone is full: the next load fetches again
  }
}

export function loadHazardCache(): CachedHazards | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedHazards;
    return Array.isArray(parsed?.hazards) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearHazardCache(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** Fresh hazards when online; the cached list when the server cannot be reached. */
export async function fetchHazardsCached(): Promise<{ hazards: Hazard[]; fromCache: boolean; savedAt: string }> {
  try {
    const hazards = await fetchHazards();
    saveHazardCache(hazards);
    return { hazards, fromCache: false, savedAt: new Date().toISOString() };
  } catch (error) {
    const cached = loadHazardCache();
    if (cached) return { hazards: cached.hazards, fromCache: true, savedAt: cached.savedAt };
    throw error;
  }
}
