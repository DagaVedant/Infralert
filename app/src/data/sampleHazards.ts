import { createPrng } from '../lib/prng';
import { strings } from '../strings';
import type { Hazard, HazardCategory, HazardStatus, Severity } from './types';

const CENTER = { lat: 37.4419, lon: -122.143 };
const SPREAD = 0.012;

const STREETS = [
  'Bryant St', 'Castro St', 'Cowper St', 'Emerson St', 'Waverley St',
  'Ramona St', 'Homer Ave', 'Addison Ave', 'Powell St', 'Chatsian Way',
  'University Ave', 'Forest Ave', 'Middlefield Rd', 'Page Mill Rd',
  'Sand Hill Rd', 'California Ave', 'El Camino Real', 'Rengsdorff Ave',
] as const;

const SEVERITY_RANGE: Record<Severity, [number, number]> = {
  low: [15, 39],
  medium: [40, 69],
  high: [70, 95],
};

const START_MS = Date.parse('2026-10-01T00:00:00Z');
const END_MS = Date.parse('2026-12-15T23:59:00Z');

const rand = createPrng(103);

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)]!;
}

function int(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export const sampleHazards: Hazard[] = Array.from({ length: 40 }, (_, i) => {
  const category: HazardCategory =
    i % 10 < 6 ? 'pothole' : i % 10 < 9 ? 'crack' : 'debris';
  const status: HazardStatus =
    (['confirmed', 'candidate', 'possibly_fixed'] as const)[i % 3]!;
  const severity: Severity = (['low', 'medium', 'high'] as const)[i % 3]!;
  const [lo, hi] = SEVERITY_RANGE[severity];

  const firstMs = START_MS + Math.floor(rand() * (END_MS - START_MS));
  const lastMs = Math.min(END_MS, firstMs + Math.floor(rand() * (END_MS - START_MS)));

  // a confirmed hazard has reached the score that confirms one, so all its parts are high
  const part = (min: number, max: number) => {
    const from = status === 'confirmed' ? 0.72 : min;
    return Number((from + rand() * (max - from)).toFixed(2));
  };
  const score_parts = {
    model: part(0.2, 1),
    crowd: part(0.1, 0.9),
    shape: part(0.2, 0.9),
    recency: part(0.4, 1),
  };
  const score = Number(
    (score_parts.model * 0.4 + score_parts.crowd * 0.25 + score_parts.shape * 0.25 + score_parts.recency * 0.1).toFixed(2),
  );

  return {
    id: `s${i + 1}`,
    category,
    lat: Number((CENTER.lat + (rand() * 2 - 1) * SPREAD).toFixed(5)),
    lon: Number((CENTER.lon + (rand() * 2 - 1) * SPREAD).toFixed(5)),
    heading: rand() < 0.7 ? int(0, 359) : null,
    status,
    score,
    score_parts,
    severity,
    severity_score: int(lo, hi),
    trips: int(1, 6),
    devices: int(1, 4),
    hits: int(1, 6),
    first_seen: iso(firstMs),
    last_seen: iso(lastMs),
    confirmed_at: status === 'candidate' ? null : iso(firstMs + Math.floor(rand() * (lastMs - firstMs + 1))),
    status_note: status === 'candidate' ? null : status === 'possibly_fixed' ? strings.hazard.notRedetected : null,
    ai_verified: rand() < 0.7,
    title: strings.hazard.titleAt(strings.category[category], 'on', pick(STREETS)),
    distance_m: int(150, 2000),
  };
});