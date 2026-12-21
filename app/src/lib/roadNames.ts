import { useEffect, useState } from 'react';
import { reverseRoadName } from './photon';

/** Road names for hazard spots, looked up one at a time and kept on this device. */
const KEY = 'infralert.roadnames';
const GAP_MS = 1100;
/** Looked up in one visit, to stay polite to a free service. The next visit names 30 more. */
export const MAX_LOOKUPS = 30;

function readCache(): Record<string, string | null> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, string | null>) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, string | null>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // names are looked up again next time
  }
}

/** Keys are "lat,lon" with 5 decimals. Missing keys are still being looked up, and null is unknown. */
export function useRoadNames(keys: string[]): Record<string, string | null> {
  const [names, setNames] = useState<Record<string, string | null>>(readCache);
  const wanted = keys.join('|');

  useEffect(() => {
    const cached = readCache();
    const missing = wanted ? wanted.split('|').filter((key) => !(key in cached)) : [];
    if (missing.length === 0) return;
    const todo = missing.slice(0, MAX_LOOKUPS);
    // the rest are unknown for now, not cached and not left waiting for a lookup that never comes
    const later = Object.fromEntries(missing.slice(MAX_LOOKUPS).map((key) => [key, null]));
    setNames((current) => ({ ...later, ...current }));
    const controller = new AbortController();
    let cancelled = false;
    void (async () => {
      for (const key of todo) {
        if (cancelled) return;
        const [lat, lon] = key.split(',').map(Number);
        let name: string | null = null;
        try {
          name = await reverseRoadName(lat!, lon!, controller.signal);
        } catch {
          if (cancelled) return;
          // shown as unknown, not cached, so the next visit tries again
          setNames((current) => ({ ...current, [key]: null }));
          continue;
        }
        const cache = { ...readCache(), [key]: name };
        writeCache(cache);
        if (!cancelled) setNames((current) => ({ ...current, ...cache }));
        await new Promise((resolve) => window.setTimeout(resolve, GAP_MS));
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [wanted]);

  return names;
}
