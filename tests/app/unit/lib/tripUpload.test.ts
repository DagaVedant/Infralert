// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateIngestRequest } from '../../../../packages/core/validate.ts';
import type { Trip, TripEvent } from '../../../../app/src/data/types';
import { pairEvents } from '../../../../app/src/lib/driveEvents';
import { buildIngestBody, fitWindow, pendingTripUploads, toIngestEvent, uploadTrip } from '../../../../app/src/lib/tripUpload';

const now = new Date().toISOString();

function imuEvent(id: string, extra: Partial<TripEvent> = {}): TripEvent {
  return {
    id, category: 'pothole', kind: 'imu', shape: 'pothole', severity: 'medium', severity_score: 1.1,
    recorded_at: now, lat: 40, lon: -75, location_known: true, accuracy_m: 6, heading: 90, speed_kmh: 36,
    imu_samples: [0.1, -0.5, 0.6], imu_window: Array.from({ length: 120 }, (_, i) => Math.sin(i / 10)),
    peak_g: 0.8, trough_g: -0.6, p2p_g: 1.4, duration_s: 0.2, gyro_peak_dps: 20,
    model_class: null, model_conf: null, keep: true, ...extra,
  };
}

function cameraEvent(id: string, extra: Partial<TripEvent> = {}): TripEvent {
  return {
    id, category: 'pothole', kind: 'camera', shape: 'pothole', severity: 'medium', severity_score: 82,
    recorded_at: now, lat: 40, lon: -75, location_known: true, accuracy_m: 6, heading: 90, speed_kmh: 36,
    imu_samples: [], model_class: 'pothole', model_conf: 0.82, keep: true, ...extra,
  };
}

const trip = (events: TripEvent[]): Trip => ({
  id: 'trip-1', started_at: now, vehicle: 'car', vehicle_type: 'sedan', imu_active: true, camera_active: true,
  mount_shifts: 0, paused_s: 0, duration_s: 60, events, passes: 0,
});

beforeEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
});

describe('drive events', () => {
  it('pairs a pothole jolt with a camera detection seen within 4 s', () => {
    const camera = cameraEvent('3f1c7c4e-9a52-4f43-8f1d-1b9f0e6c2a11');
    const jolt = imuEvent('5b8f6a7e-2c3d-4e5f-9a1b-2c3d4e5f6a7b', {
      recorded_at: new Date(Date.parse(now) + 2000).toISOString(),
    });
    const events = pairEvents([camera], jolt);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'paired', model_conf: 0.82, peak_g: 0.8, id: camera.id });
  });

  it('keeps a bump on its own', () => {
    const camera = cameraEvent('3f1c7c4e-9a52-4f43-8f1d-1b9f0e6c2a11');
    const bump = imuEvent('5b8f6a7e-2c3d-4e5f-9a1b-2c3d4e5f6a7b', { shape: 'bump' });
    expect(pairEvents([camera], bump)).toHaveLength(2);
  });
});

describe('trip upload', () => {
  it('builds a request the server accepts, with only the kept events', () => {
    const paired = pairEvents(
      [cameraEvent('3f1c7c4e-9a52-4f43-8f1d-1b9f0e6c2a11')],
      imuEvent('5b8f6a7e-2c3d-4e5f-9a1b-2c3d4e5f6a7b'),
    )[0]!;
    const events = [
      paired,
      imuEvent('7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f'),
      cameraEvent('9e0f1a2b-4c5d-4e6f-a7b8-c9d0e1f2a3b4', { model_class: 'crack', category: 'crack' }),
      imuEvent('1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'),
    ];
    const body = buildIngestBody(trip(events), new Set(events.slice(0, 3).map((e) => e.id)));
    expect(body.events.map((e) => e.kind)).toEqual(['paired', 'imu', 'camera']);
    const result = validateIngestRequest(body);
    expect(result.error).toBeUndefined();
  });

  it('never puts a video clip in the upload', () => {
    const id = '7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f';
    const event = { ...imuEvent(id), clip: new Blob(['video']) } as TripEvent;
    const body = buildIngestBody(trip([event]), new Set([id]));
    expect(Object.keys(body.events[0]!)).not.toContain('clip');
    expect(JSON.stringify(body)).not.toContain('video');
  });

  it('uploads a pocket-mode motion hit without a camera or photo', () => {
    const id = '7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f';
    const body = buildIngestBody(
      { ...trip([imuEvent(id)]), camera_active: false },
      new Set([id]),
    );

    expect(body.trip.cameraActive).toBe(false);
    expect(body.events[0]).toMatchObject({ kind: 'imu', hasPhoto: false });
    expect(body.events[0]).not.toHaveProperty('photo');
    expect(validateIngestRequest(body).error).toBeUndefined();
  });

  it('skips events without a place or a server id', () => {
    expect(toIngestEvent(imuEvent('event-1'))).toBeNull();
    expect(toIngestEvent(imuEvent('7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f', { location_known: false }))).toBeNull();
  });

  it('fits the trace into 64 to 256 values', () => {
    expect(fitWindow([1, 2, 3])).toHaveLength(64);
    expect(fitWindow(new Array(400).fill(0.1))).toHaveLength(256);
    expect(fitWindow(new Array(100).fill(0.1))).toHaveLength(100);
  });

  it('keeps the upload for later when there is no server or connection', async () => {
    const body = buildIngestBody(trip([imuEvent('7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f')]), new Set(['7c9d0e1f-3a4b-4c5d-8e6f-7a8b9c0d1e2f']));
    expect(await uploadTrip(body)).toEqual({ status: 'queued' });
    expect(await uploadTrip(body)).toEqual({ status: 'queued' });
    expect(pendingTripUploads()).toBe(1);
  });
});
