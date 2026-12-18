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
export const MIN_DEVICES = 2;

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
    .filter((cell) => cell.distanceM > 0 || cell.hazards > 0)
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

export type RoadCellFeature = {
  type: 'Feature';
  properties: { fill: string; score: number | null };
  geometry: { type: 'Polygon'; coordinates: [number, number][][] };
};

/** GeoJSON squares for each cell, colored by score. Gray cells are included. */
export function roadCellFeatures(cells: RoadCell[]): { type: 'FeatureCollection'; features: RoadCellFeature[] } {
  return {
    type: 'FeatureCollection',
    features: cells.map((cell) => {
      const west = cell.lonIdx * CELL_DEG;
      const east = (cell.lonIdx + 1) * CELL_DEG;
      const south = cell.latIdx * CELL_DEG;
      const north = (cell.latIdx + 1) * CELL_DEG;
      const score = roadScore(cell);
      return {
        type: 'Feature',
        properties: { fill: roadColor(score), score },
        geometry: {
          type: 'Polygon',
          coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
        },
      };
    }),
  };
}
