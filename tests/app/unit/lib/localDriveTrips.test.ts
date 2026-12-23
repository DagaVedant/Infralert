// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearActiveDrive, getLocalTrip, interruptedDrive, LocalTripError, markActiveDrive, saveLocalTrip } from '../../../../app/src/lib/localDriveTrips';
import type { Trip } from '../../../../app/src/data/types';

const trip: Trip = {
  id: 'trip-1',
  started_at: '2026-01-01T00:00:00.000Z',
  vehicle: 'car',
  imu_active: true,
  camera_active: true,
  mount_shifts: 0,
  paused_s: 0,
  duration_s: 2,
  passes: 0,
  events: [],
};

beforeEach(() => localStorage.clear());

describe('local drive trips', () => {
  it('saves and restores trip metadata without sending it to the backend', () => {
    saveLocalTrip(trip);

    expect(getLocalTrip(trip.id)).toEqual(trip);
    expect(getLocalTrip('missing')).toBeNull();
    expect(Object.keys(localStorage)).toEqual(['infralert.drive.trip.trip-1']);
  });

  it('offers a drive that was cut off, until it ends or grows old', () => {
    saveLocalTrip(trip);
    markActiveDrive(trip.id, 1_000);
    expect(interruptedDrive(2_000)).toEqual(trip);
    expect(interruptedDrive(1_000 + 15 * 60_000)).toBeNull();
    clearActiveDrive();
    expect(interruptedDrive(2_000)).toBeNull();
  });

  it('rejects malformed stored trip data instead of treating it as an empty trip', () => {
    localStorage.setItem('infralert.drive.trip.trip-1', '{');

    expect(() => getLocalTrip('trip-1')).toThrow(LocalTripError);
  });
});
