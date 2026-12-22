import { describe, expect, it } from 'vitest';
import type { Hazard, Trip, TripEvent } from '../../../../app/src/data/types';
import { ingestPasses, PassTracker } from '../../../../app/src/lib/passes';

const hazard = (id: string, extra: Partial<Hazard> = {}) =>
  ({ id, lat: 40.001, lon: -75, heading: 0, status: 'confirmed', category: 'pothole', ...extra }) as Hazard;
const start = Date.parse('2026-12-20T12:00:30.000Z');

function drive(hazards: Hazard[], speed = 40) {
  const tracker = new PassTracker();
  // north, one fix a second, about 33 m apart
  for (let i = 0; i < 8; i += 1) tracker.update({ lat: 40 + i * 0.0003, lon: -75 }, start + i * 1000, 0, speed, hazards);
  return tracker.passes();
}

const trip = (extra: Partial<Trip>) => ({ imu_active: true, camera_active: true, events: [], ...extra }) as unknown as Trip;

describe('passes', () => {
  it('notices a hazard between two GPS fixes, once', () => {
    const passes = drive([hazard('7')]);
    expect(passes).toHaveLength(1);
    expect(passes[0]!.hazard_id).toBe(7);
    expect(Date.parse(passes[0]!.passed_at) - start).toBeCloseTo(3333, -2);
  });

  it('ignores the other side of the road, slow driving and hazards that cannot be felt', () => {
    expect(drive([hazard('7', { heading: 180 })])).toEqual([]);
    expect(drive([hazard('7')], 5)).toEqual([]);
    expect(drive([hazard('7', { category: 'signal' }), hazard('8', { status: 'candidate' }), hazard('h9')])).toEqual([]);
    expect(drive([hazard('7', { lon: -74.9995 })])).toEqual([]);
  });

  it('sends a clean pass, a hit next to a kept event, and nothing next to a discarded one', () => {
    const passed = { hazard_id: 7, passed_at: '2026-12-20T12:00:33.000Z' };
    const event = { id: 'e', recorded_at: '2026-12-20T12:00:35.000Z' } as TripEvent;
    const clean = ingestPasses(trip({ hazard_passes: [passed] }), () => true);
    expect(clean).toEqual([
      { hazardId: 7, passedAt: '2026-12-20T12:00:00.000Z', hit: false, imuActive: true, cameraActive: true },
    ]);
    expect(ingestPasses(trip({ hazard_passes: [passed], events: [event] }), () => true)[0]!.hit).toBe(true);
    expect(ingestPasses(trip({ hazard_passes: [passed], events: [event] }), () => false)).toEqual([]);
    expect(ingestPasses(trip({ hazard_passes: [passed], imu_active: false }), () => true)).toEqual([]);
  });
});
