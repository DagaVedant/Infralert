import { describe, expect, it } from 'vitest';
import type { Hazard } from '../../../../app/src/data/types';
import {
  crewStats,
  filterPriority,
  type Place,
  medianOf,
  neighborhoodSummary,
  priorityCsv,
  priorityGeoJson,
  priorityScore,
  rankHazards,
  rankStreets,
} from '../../../../app/src/lib/priority';

function hazard(id: string, extra: Partial<Hazard>): Hazard {
  return {
    id, category: 'pothole', lat: 40, lon: -75, heading: null, status: 'confirmed', score: 0.8,
    score_parts: { model: 0, crowd: 0, shape: 0, recency: 0 }, severity: 'medium', severity_score: 1,
    trips: 3, devices: 3, hits: 3, first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-10T00:00:00Z',
    confirmed_at: null, status_note: null, ai_verified: true, title: 'Pothole', mine: true, ...extra,
  };
}

describe('priority list', () => {
  it('scores severity times log2(1 + trips)', () => {
    expect(priorityScore({ severity_score: 2, trips: 3 })).toBeCloseTo(4);
    expect(priorityScore({ severity_score: null, trips: 3 })).toBe(0);
  });

  it('ranks only confirmed hazards, oldest first on a tie', () => {
    const rows = rankHazards([
      hazard('small', { severity_score: 0.5, trips: 3 }),
      hazard('big', { severity_score: 1.6, trips: 7 }),
      hazard('tie-new', { severity_score: 1, trips: 3, first_seen: '2026-12-05T00:00:00Z' }),
      hazard('tie-old', { severity_score: 1, trips: 3, first_seen: '2026-11-05T00:00:00Z' }),
      hazard('pending', { status: 'candidate', severity_score: 9 }),
      hazard('fixed', { status: 'possibly_fixed', severity_score: 9 }),
    ]);
    expect(rows.map((r) => r.hazard.id)).toEqual(['big', 'tie-old', 'tie-new', 'small']);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });

  it('filters by severity and area', () => {
    const rows = rankHazards([
      hazard('near', { severity: 'high', lat: 40.01 }),
      hazard('far', { severity: 'high', lat: 41 }),
      hazard('low', { severity: 'low' }),
    ]);
    const center = { lat: 40, lon: -75 };
    expect(filterPriority(rows, { severity: 'high', area: null }).map((r) => r.hazard.id).sort()).toEqual(['far', 'near']);
    expect(filterPriority(rows, { severity: 'high', area: { center, radiusKm: 5 } }).map((r) => r.hazard.id)).toEqual(['near']);
  });

  it('ranks streets by summed hazard priority and skips unnamed spots', () => {
    const rows = rankHazards([
      hazard('a', { lat: 40.1, severity_score: 1, trips: 1 }),
      hazard('b', { lat: 40.2, severity_score: 1, trips: 1 }),
      hazard('c', { lat: 40.3, severity_score: 1.5, trips: 7 }),
      hazard('d', { lat: 40.4, severity_score: 9, trips: 9 }),
    ]);
    const roads = { '40.10000,-75.00000': 'Elm', '40.20000,-75.00000': 'Elm', '40.30000,-75.00000': 'Oak' };
    const streets = rankStreets(rows, roads);
    expect(streets.map((s) => [s.rank, s.road, s.hazards.length])).toEqual([[1, 'Oak', 1], [2, 'Elm', 2]]);
    expect(streets[0]!.score).toBeCloseTo(4.5);
  });

  it('takes the median days to fix and counts open and fixed hazards', () => {
    expect(medianOf([])).toBeNull();
    expect(medianOf([9, 1, 4])).toBe(4);
    expect(medianOf([1, 2, 3, 10])).toBe(2.5);
    expect(crewStats(3, [2, 10, 4])).toEqual({ open: 3, fixed: 3, medianDaysToFix: 4 });
    expect(crewStats(0, [])).toEqual({ open: 0, fixed: 0, medianDaysToFix: null });
  });

  it('exports CSV and GeoJSON with no identifying fields', () => {
    const rows = rankHazards([hazard('7', { severity_score: 1.234567 })]);
    const csv = priorityCsv(rows, { '40.00000,-75.00000': 'Main Street' });
    const lines = csv.split('\r\n');
    expect(lines[0]).toMatch(/^# Community-reported/);
    expect(lines[1]).toBe('rank,id,category,severity,severity_score,priority,trips,first_seen,road,lat,lon,map_url');
    expect(lines[2]).toContain('"Main Street"');
    expect(csv).not.toMatch(/mine|device/i);

    const geo = JSON.parse(priorityGeoJson(rows));
    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features[0].geometry.coordinates).toEqual([-75, 40]);
    expect(Object.keys(geo.features[0].properties)).not.toContain('mine');
    expect(geo.features[0].properties.road).toBeNull();
  });

  it('ranks a hazard near a school above one near a bike lane, and both above a plain one', () => {
    const places: Record<string, Place[]> = {
      near: [{ kind: 'school', line: [{ lat: 41.002, lon: -75 }] }], // about 220 m away
      lane: [{ kind: 'bike_lane', line: [{ lat: 42.0003, lon: -75.01 }, { lat: 42.0003, lon: -74.99 }] }], // about 33 m away
    };
    const rows = rankHazards(
      [
        hazard('plain', { lat: 40, lon: -75 }),
        hazard('lane', { lat: 42, lon: -75 }),
        hazard('near', { lat: 41, lon: -75 }),
      ],
      (h) => places[h.id] ?? [],
    );
    expect(rows.map((r) => r.hazard.id)).toEqual(['near', 'lane', 'plain']);
    expect(rows[0]!.reasons.map((r) => r.kind)).toEqual(['school']);
    expect(rows[0]!.reasons[0]!.distanceM).toBeGreaterThan(200);
    expect(rows[1]!.reasons.map((r) => r.kind)).toEqual(['bike_lane']);
    expect(rows[2]!.reasons).toEqual([]);
    expect(rows[2]!.priority).toBeCloseTo(priorityScore(rows[2]!.hazard));
  });
});

describe('neighborhood report summary', () => {
  it('counts only hazards inside the area and ranks the worst first', () => {
    const center = { lat: 40, lon: -75 };
    const rows = rankHazards([
      hazard('near-high', { lat: 40.001, severity: 'high', severity_score: 2, trips: 4 }),
      hazard('near-low', { lat: 40.002, severity: 'low', severity_score: 0.4, trips: 1 }),
      hazard('near-medium', { lat: 40.003, severity: 'medium', severity_score: 1, trips: 3 }),
      hazard('far-high', { lat: 40.2, severity: 'high', severity_score: 3, trips: 9 }),
      hazard('near-candidate', { lat: 40.001, status: 'candidate', severity: 'high', severity_score: 5 }),
    ]);
    const summary = neighborhoodSummary(rows, center, 1, 2);
    expect(summary.total).toBe(3);
    expect(summary.bySeverity).toEqual({ high: 1, medium: 1, low: 1 });
    expect(summary.worst.map((r) => r.hazard.id)).toEqual(['near-high', 'near-medium']);
    expect(neighborhoodSummary(rows, center, 50, 10).total).toBe(4);
  });
});
