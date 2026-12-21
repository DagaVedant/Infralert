import type { VehicleType } from '../../data/types';
import type { LatLon } from '../geo';
import { haversineM } from '../geo';
import { getSettings, LANGUAGE_TAG } from '../settings';
import { decodePolyline } from './polyline';

/**
 * Valhalla public server (valhalla1.openstreetmap.de): free open routing on
 * OpenStreetMap data, no API key. Only the start and destination are sent.
 */
const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
const TIMEOUT_MS = 15_000;

export type Maneuver = {
  /** Valhalla maneuver type number, used to pick an arrow icon */
  type: number;
  instruction: string;
  /** what to say before reaching it, for example "Turn left onto Main Street." */
  verbal: string;
  streetNames: string[];
  beginIndex: number;
  lengthM: number;
  timeS: number;
};

export type Route = {
  id: string;
  points: LatLon[];
  /** distance from the start to each point, metres */
  cumulativeM: number[];
  distanceM: number;
  durationS: number;
  maneuvers: Maneuver[];
};

type ValhallaManeuver = {
  type?: number;
  instruction?: string;
  verbal_pre_transition_instruction?: string;
  street_names?: string[];
  begin_shape_index?: number;
  length?: number;
  time?: number;
};

type ValhallaTrip = {
  legs?: { shape?: string; maneuvers?: ValhallaManeuver[] }[];
  summary?: { time?: number; length?: number };
  units?: string;
};

type ValhallaResponse = {
  trip?: ValhallaTrip;
  alternates?: { trip?: ValhallaTrip }[];
  error?: string;
};

export function costingFor(vehicle: VehicleType): 'auto' | 'bicycle' | 'motorcycle' | 'truck' {
  if (vehicle === 'bike') return 'bicycle';
  if (vehicle === 'motorcycle') return 'motorcycle';
  if (vehicle === 'truck') return 'truck';
  return 'auto';
}

export function cumulativeDistances(points: LatLon[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i += 1) out.push(out[i - 1]! + haversineM(points[i - 1]!, points[i]!));
  return out;
}

export function routeFromTrip(trip: ValhallaTrip, id: string): Route | null {
  const points: LatLon[] = [];
  const maneuvers: Maneuver[] = [];
  // the lengths come in the unit the spoken instructions use
  const unitM = trip.units === 'miles' ? 1609.344 : 1000;
  for (const leg of trip.legs ?? []) {
    if (!leg.shape) continue;
    const offset = points.length === 0 ? 0 : points.length - 1;
    const legPoints = decodePolyline(leg.shape);
    points.push(...(points.length === 0 ? legPoints : legPoints.slice(1)));
    for (const m of leg.maneuvers ?? []) {
      maneuvers.push({
        type: m.type ?? 0,
        instruction: m.instruction ?? '',
        verbal: m.verbal_pre_transition_instruction ?? m.instruction ?? '',
        streetNames: m.street_names ?? [],
        beginIndex: (m.begin_shape_index ?? 0) + offset,
        lengthM: (m.length ?? 0) * unitM,
        timeS: m.time ?? 0,
      });
    }
  }
  if (points.length < 2) return null;
  const cumulativeM = cumulativeDistances(points);
  return {
    id,
    points,
    cumulativeM,
    distanceM: trip.summary?.length !== undefined ? trip.summary.length * unitM : cumulativeM[cumulativeM.length - 1]!,
    durationS: trip.summary?.time ?? 0,
    maneuvers,
  };
}

export function parseRoutes(body: ValhallaResponse): Route[] {
  const trips = [body.trip, ...(body.alternates ?? []).map((a) => a.trip)].filter(
    (trip): trip is ValhallaTrip => Boolean(trip),
  );
  return trips
    .map((trip, i) => routeFromTrip(trip, `route-${i}`))
    .filter((route): route is Route => route !== null)
    .slice(0, 3);
}

export async function fetchRoutes(
  from: LatLon,
  to: LatLon,
  vehicle: VehicleType,
  options: { alternates?: number; heading?: number | null; signal?: AbortSignal } = {},
): Promise<Route[]> {
  const start: Record<string, number> = { lat: from.lat, lon: from.lon };
  if (options.heading !== undefined && options.heading !== null) start.heading = Math.round(options.heading);
  const units = getSettings().distanceUnit === 'imperial' ? 'miles' : 'kilometers';
  const request = {
    locations: [start, { lat: to.lat, lon: to.lon }],
    costing: costingFor(vehicle),
    alternates: options.alternates ?? 2,
    units,
    directions_options: { units, language: LANGUAGE_TAG[getSettings().language] },
  };
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), TIMEOUT_MS);
  options.signal?.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(`${VALHALLA_URL}?json=${encodeURIComponent(JSON.stringify(request))}`, {
      signal: controller.signal,
    });
    const body = (await response.json()) as ValhallaResponse;
    if (!response.ok) throw new Error(body.error ?? `Routing failed (${response.status})`);
    const routes = parseRoutes(body);
    if (routes.length === 0) throw new Error('No route was found');
    return routes;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
