import { useEffect, useState } from 'react';
import type { Hazard } from '../data/types';
import { backendConfigured } from './backend';
import { haversineM, type LatLon } from './geo';
import { fetchHazardsCached } from './hazardCache';

export type HazardsResult = {
  hazards: Hazard[] | null;
  error: boolean;
  /** When the list came from this phone's cache because the server could not be reached. */
  cachedAt: string | null;
};

/**
 * Hazards from the server for the map and the list. Falls back to the last
 * list saved on this phone when offline (spec 14.1).
 */
export function useLiveHazards(live: boolean): HazardsResult {
  const [result, setResult] = useState<HazardsResult>({ hazards: null, error: false, cachedAt: null });

  useEffect(() => {
    if (!backendConfigured || !live) return;
    let active = true;
    fetchHazardsCached().then(({ hazards, fromCache, savedAt }) => {
      if (active) setResult({ hazards, error: false, cachedAt: fromCache ? savedAt : null });
    }).catch(() => {
      if (active) setResult({ hazards: null, error: true, cachedAt: null });
    });
    return () => {
      active = false;
    };
  }, [live]);

  return result;
}

/** One rough fix of where the phone is, for sorting by distance. Null until known or when refused. */
export function useMyLocation(enabled: boolean): LatLon | null {
  const [here, setHere] = useState<LatLon | null>(null);

  useEffect(() => {
    if (!enabled || !navigator.geolocation) return;
    let active = true;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (active) setHere({ lat: coords.latitude, lon: coords.longitude });
      },
      () => {
        // no location: the list keeps the server order and says so
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
    return () => {
      active = false;
    };
  }, [enabled]);

  return here;
}

/** Fills distance_m from the phone's location. Hazards keep any distance they already had when it is unknown. */
export function withDistances(items: Hazard[], here: LatLon | null): Hazard[] {
  if (!here) return items;
  return items.map((h) => ({ ...h, distance_m: Math.round(haversineM(here, h)) }));
}

export function byDistance(a: Hazard, b: Hazard): number {
  return (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity);
}

export function minutesAgo(iso: string, now = Date.now()): number {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
}
