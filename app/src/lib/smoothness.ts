/**
 * Road smoothness score for one saved trip.
 *
 * score = clamp(100 - (HAZARD_WEIGHT * hazardsPerKm + HARD_HIT_WEIGHT * hardHitsPerKm), 0, 100)
 *
 * hazardsPerKm = hazardsPassed / distanceKm
 * hardHitsPerKm = hardHits / distanceKm
 * distanceKm = distanceM / 1000
 *
 * Missing, NaN, infinite, or negative counts are treated as 0.
 * Missing, NaN, infinite, or negative distance is unknown.
 * A distance of 0 has no per-km rate, so the score is null instead of NaN.
 * The same null score is used when distance is unknown.
 */

/** Points removed for each hazard passed, per kilometre. */
export const HAZARD_WEIGHT = 8;

/** Points removed for each hard hit, per kilometre. */
export const HARD_HIT_WEIGHT = 15;

export type SmoothnessScore = {
  /** Clamped score, or null when distance is unknown or 0. Never NaN. */
  score: number | null;
  /** Null when distance is unknown. 0 when the saved distance is 0. */
  distanceM: number | null;
  hazardsPassed: number;
  hardHits: number;
};

export function distanceBetweenM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type SmoothnessInput = {
  distanceM?: unknown;
  hazardsPassed?: unknown;
  hardHits?: unknown;
};

export type SmoothnessTrip = {
  passes?: unknown;
  events?: unknown;
  distance_m?: unknown;
  hard_hits?: unknown;
};

export function smoothnessFormulaText(language: 'en' | 'es' = 'en'): string {
  if (language === 'es') {
    return `La puntuación es 100 menos ${HAZARD_WEIGHT} por peligros por km menos ${HARD_HIT_WEIGHT} por golpes fuertes por km. Se mantiene entre 0 y 100.`;
  }
  return `Score is 100 minus ${HAZARD_WEIGHT} times hazards per km minus ${HARD_HIT_WEIGHT} times hard hits per km. It stays between 0 and 100.`;
}

function finiteCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return value;
}

function finiteDistance(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function clampScore(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  if (raw <= 0) return 0;
  if (raw >= 100) return 100;
  return raw;
}

export function smoothnessScore(input: SmoothnessInput = {}): SmoothnessScore {
  const distanceM = finiteDistance(input.distanceM);
  const hazardsPassed = finiteCount(input.hazardsPassed);
  const hardHits = finiteCount(input.hardHits);

  if (distanceM === null || distanceM === 0) {
    return { score: null, distanceM, hazardsPassed, hardHits };
  }

  const distanceKm = distanceM / 1000;
  const penalty =
    (HAZARD_WEIGHT * hazardsPassed + HARD_HIT_WEIGHT * hardHits) / distanceKm;
  return {
    score: clampScore(100 - penalty),
    distanceM,
    hazardsPassed,
    hardHits,
  };
}

function highSeverityCount(events: unknown): number {
  if (!Array.isArray(events)) return 0;
  let count = 0;
  for (const event of events) {
    if (
      typeof event === 'object' &&
      event !== null &&
      (event as { severity?: unknown }).severity === 'high'
    ) {
      count += 1;
    }
  }
  return count;
}

function explicitCount(value: unknown): number | undefined {
  if (value == null) return undefined;
  return finiteCount(value);
}

/** Read a saved trip without requiring fields older trips do not store. */
export function smoothnessFromTrip(trip: SmoothnessTrip | null | undefined): SmoothnessScore {
  if (trip == null) return smoothnessScore({});
  const storedHits = explicitCount(trip.hard_hits);
  return smoothnessScore({
    distanceM: trip.distance_m,
    hazardsPassed: Math.max(finiteCount(trip.passes), Array.isArray(trip.events) ? trip.events.length : 0),
    hardHits: storedHits === undefined ? highSeverityCount(trip.events) : storedHits,
  });
}
