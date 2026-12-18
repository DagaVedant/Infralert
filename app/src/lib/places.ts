import { useEffect, useState } from 'react';
import type { LatLon } from './geo';
import type { Place, PlaceKind } from './priority';

/**
 * Schools and bike lanes near hazards, from OpenStreetMap through the Overpass API.
 * The request covers the map area around hazard places, never the user's location.
 * Areas are cached on this device for a week. Batches run one at a time with a pause
 * between them, and a failed request stops the lookup without blocking the list.
 */
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const KEY = 'infralert.places';
const TILE_DEG = 0.01;
const MARGIN_DEG = 0.01; // larger than the school radius, so nearby places are all inside
const MAX_SPAN_DEG = 0.2;
const MAX_TILES_PER_REQUEST = 20;
const MAX_REQUESTS = 5;
const GAP_MS = 1500;
const TIMEOUT_MS = 30_000;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TILES_CACHED = 300;

type Box = { south: number; west: number; north: number; east: number };
type TileEntry = { at: number; places: Place[] };
type Cache = Record<string, TileEntry>;

/** Keys are "row,col" for 0.01 degree tiles. */
export function tileKey(point: LatLon): string {
  return `${Math.floor(point.lat / TILE_DEG)},${Math.floor(point.lon / TILE_DEG)}`;
}

function tileBox(key: string): Box {
  const [row, col] = key.split(',').map(Number) as [number, number];
  return {
    south: row * TILE_DEG - MARGIN_DEG,
    west: col * TILE_DEG - MARGIN_DEG,
    north: (row + 1) * TILE_DEG + MARGIN_DEG,
    east: (col + 1) * TILE_DEG + MARGIN_DEG,
  };
}

function union(a: Box | null, b: Box): Box {
  if (!a) return b;
  return {
    south: Math.min(a.south, b.south),
    west: Math.min(a.west, b.west),
    north: Math.max(a.north, b.north),
    east: Math.max(a.east, b.east),
  };
}

/** Groups missing tiles into requests of nearby tiles, so one request covers many hazards. */
export function planBatches(keys: string[], cache: Cache, now: number): string[][] {
  const missing = keys.filter((key) => !isFresh(cache[key], now));
  const batches: string[][] = [];
  let batch: string[] = [];
  let box: Box | null = null;
  for (const key of missing) {
    const grown = union(box, tileBox(key));
    if (
      batch.length > 0 &&
      (batch.length >= MAX_TILES_PER_REQUEST ||
        grown.north - grown.south > MAX_SPAN_DEG ||
        grown.east - grown.west > MAX_SPAN_DEG)
    ) {
      batches.push(batch);
      batch = [];
      box = null;
    }
    batch.push(key);
    box = union(box, tileBox(key));
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

export function overpassQuery(box: Box): string {
  const bbox = [box.south, box.west, box.north, box.east].map((value) => value.toFixed(5)).join(',');
  return (
    '[out:json][timeout:25];(' +
    `node["amenity"~"^(school|kindergarten)$"](${bbox});` +
    `way["amenity"~"^(school|kindergarten)$"](${bbox});` +
    `way["highway"="cycleway"](${bbox});` +
    `way[~"^cycleway(:both|:left|:right)?$"~"^(lane|track|shared_lane)$"](${bbox});` +
    ');out geom;'
  );
}

const isPoint = (value: unknown): value is LatLon => {
  if (typeof value !== 'object' || value === null) return false;
  const { lat, lon } = value as { lat?: unknown; lon?: unknown };
  return typeof lat === 'number' && Number.isFinite(lat) && typeof lon === 'number' && Number.isFinite(lon);
};

/** Turns an Overpass JSON body into places. Anything unexpected is skipped. */
export function parseOverpass(body: unknown): Place[] {
  if (typeof body !== 'object' || body === null) return [];
  const elements = (body as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return [];
  const places: Place[] = [];
  for (const element of elements) {
    if (typeof element !== 'object' || element === null) continue;
    const el = element as { type?: unknown; tags?: unknown; geometry?: unknown };
    const tags = (typeof el.tags === 'object' && el.tags !== null ? el.tags : {}) as Record<string, unknown>;
    const kind: PlaceKind =
      tags.amenity === 'school' || tags.amenity === 'kindergarten' ? 'school' : 'bike_lane';
    const line = el.type === 'node' && isPoint(element)
      ? [element]
      : Array.isArray(el.geometry) ? el.geometry.filter(isPoint) : [];
    if (line.length > 0) places.push({ kind, line });
  }
  return places;
}

const inBox = (point: LatLon, box: Box) =>
  point.lat >= box.south && point.lat <= box.north && point.lon >= box.west && point.lon <= box.east;

function isFresh(entry: TileEntry | undefined, now: number): boolean {
  return entry !== undefined && now - entry.at < TTL_MS;
}

function readCache(): Cache {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? (parsed as Cache) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Cache): void {
  const newest = Object.entries(cache)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_TILES_CACHED);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // areas are looked up again next time
  }
}

async function fetchBatch(keys: string[], parent: AbortSignal): Promise<Place[]> {
  const box = keys.map(tileBox).reduce<Box | null>((acc, next) => union(acc, next), null)!;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), TIMEOUT_MS);
  parent.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(OVERPASS_URL, {
      method: 'POST',
      body: new URLSearchParams({ data: overpassQuery(box) }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Place lookup failed (${response.status})`);
    return parseOverpass(await response.json());
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Places near each tile that is still fresh in the cache, keyed by tile. */
function placesByTile(cache: Cache, now: number): Record<string, Place[]> {
  const result: Record<string, Place[]> = {};
  for (const [key, entry] of Object.entries(cache)) {
    if (isFresh(entry, now)) result[key] = entry.places;
  }
  return result;
}

/** Fetches missing tiles in the background and returns the places known so far. */
export function useNearbyPlaces(keys: string[]): Record<string, Place[]> {
  const [places, setPlaces] = useState(() => placesByTile(readCache(), Date.now()));
  const wanted = keys.join('|');

  useEffect(() => {
    const batches = planBatches(wanted ? wanted.split('|') : [], readCache(), Date.now()).slice(0, MAX_REQUESTS);
    if (batches.length === 0) return;
    const controller = new AbortController();
    let cancelled = false;
    void (async () => {
      for (const batch of batches) {
        if (cancelled) return;
        let found: Place[];
        try {
          found = await fetchBatch(batch, controller.signal);
        } catch {
          return; // stop here, the list keeps working without these reasons
        }
        if (cancelled) return;
        const fetchedAt = Date.now();
        const cache = readCache();
        for (const key of batch) {
          const box = tileBox(key);
          cache[key] = { at: fetchedAt, places: found.filter((place) => place.line.some((p) => inBox(p, box))) };
        }
        writeCache(cache);
        setPlaces(placesByTile(cache, fetchedAt));
        await new Promise((resolve) => globalThis.setTimeout(resolve, GAP_MS));
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [wanted]);

  return places;
}
