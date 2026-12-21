import type { Trip, TripEvent } from '../data/types';
import { smoothnessScore } from './smoothness';

/**
 * Road smoothness by coarse map cell. A cell is about 0.01 degrees on each side,
 * roughly 1.1 km north to south. The phone keeps per-cell distance while driving
 * and sends one row per cell per trip: distance, hazard count and hard-hit count.
 * Positions, times, route order and motion samples never leave the phone here.
 */
export const CELL_DEG = 0.01;

/** A cell needs readings from this many phones before it is scored. */
export const MIN_DEVICES = 5;

/** A cell needs this much driven distance before it is scored. Below it the cell is gray. */
export const MIN_SEGMENT_M = 500;

/** The server accepts at most this many cells in one upload. */
export const MAX_CELLS_PER_UPLOAD = 500;

export type SegmentCell = {
  latIdx: number;
  lonIdx: number;
  distanceM: number;
  hazards: number;
  hardHits: number;
};

/** A cell total from the server, summed over devices. */
export type RoadCell = SegmentCell & { devices: number };

export function cellIndex(lat: number, lon: number): { latIdx: number; lonIdx: number } {
  return { latIdx: Math.floor(lat / CELL_DEG), lonIdx: Math.floor(lon / CELL_DEG) };
}

export function cellKey(latIdx: number, lonIdx: number): string {
  return `${latIdx}:${lonIdx}`;
}

/** Adds driven metres to the cell under a point. Called once per GPS step while driving. */
export function addSegmentDistance(segments: Record<string, number>, lat: number, lon: number, metres: number): void {
  if (!Number.isFinite(metres) || metres <= 0) return;
  const { latIdx, lonIdx } = cellIndex(lat, lon);
  const key = cellKey(latIdx, lonIdx);
  segments[key] = (segments[key] ?? 0) + metres;
}

/**
 * Per-cell body for the segments endpoint, built from one saved trip.
 * Distance comes from trip.segment_m. Hazards are the kept events in each cell;
 * hard hits are the high-severity ones among them. Largest cells are kept when a trip
 * covers more cells than the server accepts.
 */
export function tripSegmentCells(
  trip: Trip,
  isKept: (event: TripEvent) => boolean = (event) => event.keep,
): SegmentCell[] {
  const cells = new Map<string, SegmentCell>();
  const cellAt = (latIdx: number, lonIdx: number): SegmentCell => {
    const key = cellKey(latIdx, lonIdx);
    let cell = cells.get(key);
    if (!cell) {
      cell = { latIdx, lonIdx, distanceM: 0, hazards: 0, hardHits: 0 };
      cells.set(key, cell);
    }
    return cell;
  };
  for (const [key, metres] of Object.entries(trip.segment_m ?? {})) {
    const [latIdx, lonIdx] = key.split(':').map(Number) as [number, number];
    if (!Number.isInteger(latIdx) || !Number.isInteger(lonIdx) || !Number.isFinite(metres)) continue;
    cellAt(latIdx, lonIdx).distanceM += Math.max(0, Math.round(metres));
  }
  for (const event of trip.events) {
    if (!isKept(event) || event.location_known === false) continue;
    const { latIdx, lonIdx } = cellIndex(event.lat, event.lon);
    const cell = cellAt(latIdx, lonIdx);
    cell.hazards += 1;
    if (event.severity === 'high') cell.hardHits += 1;
  }
  return [...cells.values()]
    .filter((cell) => cell.distanceM > 0)
    .sort((a, b) => b.distanceM - a.distanceM)
    .slice(0, MAX_CELLS_PER_UPLOAD);
}

/**
 * Score for a cell from 0 to 100, or null when it is gray: too few phones or too
 * little driven distance. Uses the same formula as a trip score.
 */
export function roadScore(cell: Pick<RoadCell, 'devices' | 'distanceM' | 'hazards' | 'hardHits'>): number | null {
  if (cell.devices < MIN_DEVICES || cell.distanceM < MIN_SEGMENT_M) return null;
  return smoothnessScore({
    distanceM: cell.distanceM,
    hazardsPassed: cell.hazards,
    hardHits: cell.hardHits,
  }).score;
}

/** Map color for a score. Gray for null. Colors come from the app palette tokens. */
export function roadColor(score: number | null): string {
  if (score === null) return '#8a8f98';
  if (score >= 70) return '#2f7a57';
  if (score >= 40) return '#9a6200';
  return '#b4373f';
}

export type RoadLineFeature = {
  type: 'Feature';
  properties: { color: string };
  geometry: { type: 'LineString'; coordinates: [number, number][] };
};

/**
 * Road lines from the map tiles, cut at cell size and colored by their cell's score.
 * Road without enough data is gray. Done on the phone, so nothing about the view leaves it.
 */
export function roadLineFeatures(
  cells: RoadCell[],
  lines: [number, number][][],
): { type: 'FeatureCollection'; features: RoadLineFeature[] } {
  const colors = new Map(cells.map((cell) => [cellKey(cell.latIdx, cell.lonIdx), roadColor(roadScore(cell))]));
  const features: RoadLineFeature[] = [];
  for (const line of lines) {
    let current: RoadLineFeature | undefined;
    for (let i = 1; i < line.length; i++) {
      const [lon1, lat1] = line[i - 1]!;
      const [lon2, lat2] = line[i]!;
      // long straight pieces are cut so each part lands in the cell it crosses
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lon2 - lon1), Math.abs(lat2 - lat1)) / (CELL_DEG / 5)));
      for (let k = 0; k < steps; k++) {
        const at = (t: number): [number, number] => [lon1 + (lon2 - lon1) * t, lat1 + (lat2 - lat1) * t];
        const middle = at((k + 0.5) / steps);
        const { latIdx, lonIdx } = cellIndex(middle[1], middle[0]);
        const color = colors.get(cellKey(latIdx, lonIdx)) ?? roadColor(null);
        const end = at((k + 1) / steps);
        if (current?.properties.color === color) current.geometry.coordinates.push(end);
        else {
          current = {
            type: 'Feature',
            properties: { color },
            geometry: { type: 'LineString', coordinates: [at(k / steps), end] },
          };
          features.push(current);
        }
      }
    }
  }
  return { type: 'FeatureCollection', features };
}
