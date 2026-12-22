import { describe, expect, it } from 'vitest';
import type { Hazard } from '../../../../../app/src/data/types';
import { newHazardIds } from '../../../../../app/src/lib/navigation/savedRoutes';
import { cumulativeDistances, type Route } from '../../../../../app/src/lib/navigation/valhalla';

// a straight road going north, one point every ~111 m
const points = Array.from({ length: 11 }, (_, i) => ({ lat: 40 + i * 0.001, lon: -75 }));
const route: Route = { id: 'r1', points, cumulativeM: cumulativeDistances(points), distanceM: 1112, durationS: 300, maneuvers: [] };

function hazard(id: string, lat: number, lon = -75): Hazard {
  return {
    id, category: 'pothole', lat, lon, heading: null, status: 'confirmed', score: 0.8,
    score_parts: { model: 0, crowd: 0, shape: 0, recency: 0 }, severity: 'medium', severity_score: 1,
    trips: 3, devices: 3, hits: 3, first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-10T00:00:00Z',
    confirmed_at: null, status_note: null, ai_verified: true, title: 'Pothole',
  };
}

describe('saved route new hazards', () => {
  it('lists only hazards on the route that were not seen last time', () => {
    const hazards = [hazard('old', 40.002), hazard('new', 40.006), hazard('off-route', 40.004, -75.01)];
    expect(newHazardIds(route, hazards, ['old'])).toEqual(['new']);
    expect(newHazardIds(route, hazards, ['old', 'new'])).toEqual([]);
    expect(newHazardIds(route, hazards, [])).toEqual(['old', 'new']);
  });
});
