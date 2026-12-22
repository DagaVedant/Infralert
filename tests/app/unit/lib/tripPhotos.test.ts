// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateIngestRequest } from '../../../../packages/core/validate.ts';
import type { Trip, TripEvent } from '../../../../app/src/data/types';

const stored = new Map<string, { eventId: string; blob: Blob; meta: object }>();
vi.mock('../../../../app/src/lib/hazardPhotos', () => ({
  getPhoto: async (id: string) => stored.get(id) ?? null,
  uploadPhotos: vi.fn(async () => 0),
}));

const { buildIngestBody, withPhotos } = await import('../../../../app/src/lib/tripUpload');
const { saveSettings } = await import('../../../../app/src/lib/settings');

const now = new Date().toISOString();
const CAMERA = '3f1c7c4e-9a52-4f43-8f1d-1b9f0e6c2a11';
const IMU = '5b8f6a7e-2c3d-4e5f-9a1b-2c3d4e5f6a7b';

const camera: TripEvent = {
  id: CAMERA, category: 'pothole', kind: 'camera', shape: 'pothole', severity: 'medium', severity_score: 82,
  recorded_at: now, lat: 40, lon: -75, location_known: true, accuracy_m: 6, heading: 90, speed_kmh: 36,
  imu_samples: [], model_class: 'pothole', model_conf: 0.82, keep: true, lane: 'right',
};
const imu: TripEvent = {
  ...camera, id: IMU, kind: 'imu', model_class: null, model_conf: null, lane: undefined,
  peak_g: 0.8, trough_g: -0.6, p2p_g: 1.4, duration_s: 0.2, imu_window: Array.from({ length: 64 }, (_, i) => Math.sin(i)),
};
const trip: Trip = {
  id: 'trip-1', started_at: now, vehicle: 'car', vehicle_type: 'truck', imu_active: true, camera_active: true,
  mount_shifts: 0, paused_s: 0, duration_s: 60, events: [camera, imu], passes: 0,
};
const meta = { mimeType: 'image/jpeg', bytes: 20_000, widthPx: 640, heightPx: 480 };

beforeEach(() => {
  localStorage.clear();
  stored.clear();
  stored.set(CAMERA, { eventId: CAMERA, blob: new Blob(['x']), meta });
  stored.set(IMU, { eventId: IMU, blob: new Blob(['x']), meta });
});

describe('vehicle type and lane in uploads (issue #8)', () => {
  it('sends the vehicle type and a known lane, and the server accepts them', () => {
    const body = buildIngestBody(trip, new Set([CAMERA, IMU]));
    expect(body.trip.vehicleType).toBe('truck');
    expect(body.events[0].lane).toBe('right');
    expect(body.events[1].lane).toBeUndefined();
    expect(validateIngestRequest(body).error).toBeUndefined();
  });
});

describe('hazard photos in uploads (issue #6)', () => {
  it('sends no photo while photo sharing is off', async () => {
    const body = await withPhotos(buildIngestBody(trip, new Set([CAMERA, IMU])));
    expect(body.events.every((event) => !event.hasPhoto && event.photo === undefined)).toBe(true);
  });

  it('marks camera events with a stored photo once sharing is on, never motion-only ones', async () => {
    saveSettings({ sharePhotos: true });
    const body = await withPhotos(buildIngestBody(trip, new Set([CAMERA, IMU])));
    expect(body.events[0]).toMatchObject({ hasPhoto: true, photo: meta });
    expect(body.events[1].hasPhoto).toBe(false);
    expect(validateIngestRequest(body).error).toBeUndefined();
  });
});
