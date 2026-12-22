import { describe, expect, it } from 'vitest';
import type { Trip, TripEvent } from '../../../../app/src/data/types';
import {
  addSegmentDistance,
  MIN_DEVICES,
  MIN_SEGMENT_M,
  roadScore,
  roadLineFeatures,
  tripSegmentCells,
} from '../../../../app/src/lib/roadSegments';

function event(overrides: Partial<TripEvent>): TripEvent {
  return {
    id: 'e',
    shape: 'pothole',
    severity: 'medium',
    severity_score: 50,
    recorded_at: '2026-12-01T10:00:00Z',
    lat: 40.0,
    lon: -75.0,
    imu_samples: [],
    model_class: null,
    model_conf: null,
    keep: true,
    ...overrides,
  };
}

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: 't1',
    started_at: '2026-12-01T10:00:00Z',
    vehicle: 'car',
    imu_active: true,
    camera_active: false,
    mount_shifts: 0,
    paused_s: 0,
    duration_s: 600,
    events: [],
    passes: 0,
    ...overrides,
  };
}

describe('roadScore', () => {
  it('scores a cell with enough phones and distance with the trip formula', () => {
    // 2 km with 4 hazards and 1 hard hit: 100 - (8 * 2 + 15 * 0.5) = 76.5
    expect(roadScore({ devices: 5, distanceM: 2000, hazards: 4, hardHits: 1 })).toBeCloseTo(76.5, 5);
  });

  it('is gray when too few phones have driven the cell', () => {
    expect(roadScore({ devices: MIN_DEVICES - 1, distanceM: 5000, hazards: 0, hardHits: 0 })).toBeNull();
  });

  it('is gray when the driven distance is below the minimum', () => {
    expect(roadScore({ devices: 5, distanceM: MIN_SEGMENT_M - 1, hazards: 0, hardHits: 0 })).toBeNull();
    expect(roadScore({ devices: 5, distanceM: MIN_SEGMENT_M, hazards: 0, hardHits: 0 })).toBe(100);
  });
});

describe('tripSegmentCells', () => {
  it('turns per-cell distance and kept events into the upload shape', () => {
    const key = addSegmentDistance;
    const segments: Record<string, number> = {};
    key(segments, 40.005, -75.005, 800);
    key(segments, 40.006, -75.004, 200);
    const cells = tripSegmentCells(
      trip({
        segment_m: segments,
        events: [
          event({ id: 'a', lat: 40.007, lon: -75.003, severity: 'high' }),
          event({ id: 'b', lat: 40.007, lon: -75.003, keep: false }),
          event({ id: 'c', lat: 40.008, lon: -75.002, location_known: false }),
        ],
      }),
    );
    expect(cells).toEqual([
      { latIdx: 4000, lonIdx: -7501, distanceM: 1000, hazards: 1, hardHits: 1 },
    ]);
  });

  it('keeps only the largest cells when a trip exceeds the server limit', () => {
    const segments: Record<string, number> = {};
    for (let i = 0; i < 600; i += 1) segments[`${i}:0`] = 600 - i;
    const cells = tripSegmentCells(trip({ segment_m: segments }));
    expect(cells).toHaveLength(500);
    expect(cells[0]?.distanceM).toBe(600);
  });
});

describe('roadLineFeatures', () => {
  it('colors each part of a road by its cell and grays the rest', () => {
    const cell = { latIdx: 4000, lonIdx: -7501, devices: 5, distanceM: 2000, hazards: 0, hardHits: 0 };
    const { features } = roadLineFeatures([cell], [[[-75.009, 40.005], [-74.991, 40.005]]]);
    expect(features.map((f) => f.properties.color)).toEqual(['#2f7a57', '#8a8f98']);
    expect(features[0]?.geometry.coordinates.at(-1)).toEqual(features[1]?.geometry.coordinates[0]);
  });
});
