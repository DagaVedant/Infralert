import type { Hazard, Severity } from '../data/types';
import { distanceToSegmentM, haversineM, type LatLon } from './geo';

/**
 * Priority list for road crews (spec 30.8): confirmed hazards ranked by
 * severity_score x log2(1 + trips) x safety boost, ties broken by oldest first.
 * A school or bike lane near a hazard is a reason to act first, so it raises the score.
 */
export type PlaceKind = 'school' | 'bike_lane';

/** A school point or a bike lane line from OpenStreetMap. */
export type Place = { kind: PlaceKind; line: LatLon[] };

export type PlaceReason = { kind: PlaceKind; distanceM: number };

export type PriorityRow = {
  rank: number;
  hazard: Hazard;
  priority: number;
  reasons: PlaceReason[];
};

export const SCHOOL_RADIUS_M = 300;
export const BIKE_LANE_RADIUS_M = 50;

export type PriorityFilters = {
  severity: Severity | 'all';
  /** only hazards within radiusKm of center; null means every area */
  area: { center: LatLon; radiusKm: number } | null;
};

export const PRIORITY_NOTICE =
  'Community-reported data. It may be incomplete and is not a filed service request.';

export function priorityScore(hazard: Pick<Hazard, 'severity_score' | 'trips'>): number {
  return (hazard.severity_score ?? 0) * Math.log2(1 + Math.max(0, hazard.trips));
}

export type CrewStats = { open: number; fixed: number; medianDaysToFix: number | null };

export function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Open count is confirmed hazards; fixedDays is first seen to fixed, in days, per fixed hazard. */
export function crewStats(openCount: number, fixedDays: number[]): CrewStats {
  return { open: openCount, fixed: fixedDays.length, medianDaysToFix: medianOf(fixedDays) };
}

function distanceToPlaceM(point: LatLon, line: LatLon[]): number {
  if (line.length === 1) return haversineM(point, line[0]!);
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    best = Math.min(best, distanceToSegmentM(point, line[i]!, line[i + 1]!).distanceM);
  }
  return best;
}

/** The nearest school and the nearest bike lane, when each is inside its radius. */
export function nearbyReasons(point: LatLon, places: Place[]): PlaceReason[] {
  const reasons: PlaceReason[] = [];
  for (const kind of ['school', 'bike_lane'] as const) {
    const radius = kind === 'school' ? SCHOOL_RADIUS_M : BIKE_LANE_RADIUS_M;
    let nearest = Infinity;
    for (const place of places) {
      if (place.kind === kind) nearest = Math.min(nearest, distanceToPlaceM(point, place.line));
    }
    if (nearest <= radius) reasons.push({ kind, distanceM: Math.round(nearest) });
  }
  return reasons;
}

export function safetyBoost(reasons: PlaceReason[]): number {
  return reasons.reduce((boost, reason) => boost + (reason.kind === 'school' ? 0.5 : 0.25), 1);
}

export function rankHazards(
  hazards: Hazard[],
  placesNear: (hazard: Hazard) => Place[] = () => [],
): PriorityRow[] {
  return hazards
    .filter((hazard) => hazard.status === 'confirmed')
    .map((hazard) => {
      const reasons = nearbyReasons(hazard, placesNear(hazard));
      return { hazard, reasons, priority: priorityScore(hazard) * safetyBoost(reasons) };
    })
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        new Date(a.hazard.first_seen).getTime() - new Date(b.hazard.first_seen).getTime(),
    )
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

export function filterPriority(rows: PriorityRow[], filters: PriorityFilters): PriorityRow[] {
  return rows.filter(({ hazard }) => {
    if (filters.severity !== 'all' && hazard.severity !== filters.severity) return false;
    if (filters.area && haversineM(filters.area.center, hazard) > filters.area.radiusKm * 1000) return false;
    return true;
  });
}

export type StreetRow = {
  rank: number;
  road: string;
  score: number;
  hazards: PriorityRow[];
};

/** Streets ranked by the summed priority of their confirmed hazards. Hazards without a road name are left out. */
export function rankStreets(rows: PriorityRow[], roads: Record<string, string | null>): StreetRow[] {
  const byRoad = new Map<string, StreetRow>();
  for (const row of rows) {
    const road = roads[roadKey(row.hazard)];
    if (!road) continue;
    const street = byRoad.get(road) ?? { rank: 0, road, score: 0, hazards: [] };
    street.score += row.priority;
    street.hazards.push(row);
    byRoad.set(road, street);
  }
  return [...byRoad.values()]
    .sort((a, b) => b.score - a.score || a.road.localeCompare(b.road))
    .map((street, i) => ({ ...street, rank: i + 1 }));
}

export type NeighborhoodSummary = {
  total: number;
  bySeverity: Record<Severity, number>;
  /** worst hazards in the area, most urgent first */
  worst: PriorityRow[];
};

/** Counts and worst hazards inside one circle, for the printed neighborhood report. */
export function neighborhoodSummary(
  rows: PriorityRow[],
  center: LatLon,
  radiusKm: number,
  worstCount: number,
): NeighborhoodSummary {
  const inArea = filterPriority(rows, { severity: 'all', area: { center, radiusKm } });
  const bySeverity: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  for (const { hazard } of inArea) {
    if (hazard.severity) bySeverity[hazard.severity] += 1;
  }
  return { total: inArea.length, bySeverity, worst: inArea.slice(0, worstCount) };
}

export function mapLink(hazard: Pick<Hazard, 'lat' | 'lon'>): string {
  const lat = hazard.lat.toFixed(5);
  const lon = hazard.lon.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=19/${lat}/${lon}`;
}

export function roadKey(hazard: Pick<Hazard, 'lat' | 'lon'>): string {
  return `${hazard.lat.toFixed(5)},${hazard.lon.toFixed(5)}`;
}

const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
};

/** Only these fields leave the page. Nothing identifies a device or a reporter. */
const FIELDS = [
  'rank', 'id', 'category', 'severity', 'severity_score', 'priority', 'trips',
  'first_seen', 'road', 'lat', 'lon', 'map_url',
] as const;

function record(row: PriorityRow, roads: Record<string, string | null>) {
  const { hazard } = row;
  return {
    rank: row.rank,
    id: hazard.id,
    category: hazard.category,
    severity: hazard.severity,
    severity_score: hazard.severity_score === null ? null : Number(hazard.severity_score.toFixed(3)),
    priority: Number(row.priority.toFixed(3)),
    trips: hazard.trips,
    first_seen: hazard.first_seen,
    road: roads[roadKey(hazard)] ?? null,
    lat: Number(hazard.lat.toFixed(5)),
    lon: Number(hazard.lon.toFixed(5)),
    map_url: mapLink(hazard),
  };
}

export function priorityCsv(rows: PriorityRow[], roads: Record<string, string | null> = {}): string {
  return [
    `# ${PRIORITY_NOTICE}`,
    FIELDS.join(','),
    ...rows.map((row) => {
      const r = record(row, roads);
      return FIELDS.map((field) => csvCell(r[field])).join(',');
    }),
  ].join('\r\n');
}

export function priorityGeoJson(rows: PriorityRow[], roads: Record<string, string | null> = {}): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    name: 'Infralert priority list',
    notice: PRIORITY_NOTICE,
    features: rows.map((row) => {
      const properties = record(row, roads);
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [properties.lon, properties.lat] },
        properties,
      };
    }),
  });
}

export function downloadText(text: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
