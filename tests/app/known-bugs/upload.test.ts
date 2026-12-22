// @vitest-environment jsdom
// Bugs in what a drive sends to the server, and in the offline queues.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImuEvent } from '../../../packages/core/detector.ts';
import { summarizeHazard, type EvidenceEvent } from '../../../packages/core/hazard.ts';
import type { Trip, TripEvent } from '../../../app/src/data/types';
import { bug } from './bug';

const backend = vi.hoisted(() => ({ submitTrip: vi.fn(), submitReport: vi.fn(), submitRoadSegments: vi.fn() }));
vi.mock('../../../app/src/lib/backend', () => ({ backendConfigured: true, ...backend }));

const { keptEventId, pairEvents, tripEventFromImu } = await import('../../../app/src/lib/driveEvents');
const { buildIngestBody, flushTripOutbox, pendingTripUploads, uploadTrip } = await import('../../../app/src/lib/tripUpload');
const { RequestError } = await import('../../../app/src/lib/requestError');
const { clearReportStorage, enqueueReport, flushReportQueue, pendingReports, retryReport } = await import('../../../app/src/lib/reportQueue');

const now = new Date().toISOString();
const ID = '5b8f6a7e-2c3d-4e5f-9a1b-2c3d4e5f6a7b';
const CAMERA_ID = '3f1c7c4e-9a52-4f43-8f1d-1b9f0e6c2a11';

/** A jolt the detector measured at severity 1.0. */
const jolt = {
  shape: 'pothole', severityScore: 1, wallTime: now, lat: 40, lon: -75, accuracyM: 6, heading: 90, speedKmh: 36,
  peakG: 0.8, troughG: -0.6, p2pG: 1.4, durationS: 0.2, gyroPeakDps: 20,
  window: { dev: Float32Array.from({ length: 120 }, (_, i) => Math.sin(i / 10)) },
} as unknown as ImuEvent;

const tripWith = (events: TripEvent[], extra: Partial<Trip> = {}): Trip => ({
  id: 'trip-1', started_at: now, vehicle: 'car', vehicle_type: 'truck', imu_active: true, camera_active: true,
  mount_shifts: 0, paused_s: 0, duration_s: 60, events, passes: 0, ...extra,
});
const bodyFor = (id: string) => {
  const body = buildIngestBody(tripWith([tripEventFromImu(jolt, ID, 'sedan')], { id }), new Set([ID]));
  expect(body.events).toHaveLength(1);
  return body;
};
const report = (notes: string) => ({ category: 'pothole' as const, lat: 40, lon: -75, approxLocation: false, notes });

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  backend.submitTrip.mockResolvedValue({ accepted: 1 });
  backend.submitReport.mockResolvedValue({ reportId: 'r', hazardId: 1 });
});

describe('severity', () => {
  /** What the server works out from a jolt measured at 1.0 in this vehicle. */
  function serverSeverity(vehicle: 'sedan' | 'truck' | 'bike'): number | null {
    const sent = buildIngestBody(
      tripWith([tripEventFromImu(jolt, ID, vehicle)], { vehicle_type: vehicle }), new Set([ID]));
    const event = sent.events[0]!;
    const at = Date.parse(now);
    const stored: EvidenceEvent = {
      deviceId: 'phone', tripId: 'trip-1', kind: event.kind, shape: event.shape!, modelClass: null, modelConf: null,
      lowAccuracy: false, recordedAtMs: at, receivedAtMs: at, deviceCreatedAtMs: at - 1e9,
      severityScore: event.severityScore!, vehicleType: sent.trip.vehicleType!, imuWindow: event.imuWindow!, lane: null,
    };
    return summarizeHazard(
      { id: 1, category: 'pothole', status: 'candidate', statusChangedAtMs: at, events: [stored], passes: [] }, at,
    ).severityScore;
  }

  it('is unchanged for a sedan', () => expect(serverSeverity('sedan')).toBeCloseTo(1));

  // B2: the phone multiplies by the force factor, then the server does it again (1.3 x 1.3 = 1.69)
  it('B2: counts a truck\'s force factor once', () => expect(serverSeverity('truck')).toBeCloseTo(1.3));
  it('B2: counts a bike\'s force factor once', () => expect(serverSeverity('bike')).toBeCloseTo(0.8));
});

describe('offline trips', () => {
  // "Failed to fetch" with navigator.onLine still true: a weak signal, or the server is down
  it('B11: keeps a trip for later when the connection drops', async () => {
    backend.submitTrip.mockRejectedValue(new TypeError('Failed to fetch'));
    await uploadTrip(bodyFor('trip-1')).catch(() => undefined);
    expect(pendingTripUploads()).toBe(1);
  });

  it('keeps a trip that was queued while another was sending', async () => {
    localStorage.setItem('infralert.trip.outbox', JSON.stringify([bodyFor('one')]));
    backend.submitTrip.mockImplementationOnce(async () => {
      localStorage.setItem('infralert.trip.outbox', JSON.stringify([bodyFor('one'), bodyFor('two')]));
      return { accepted: 1 };
    });
    await flushTripOutbox();
    expect(pendingTripUploads()).toBe(1);
  });

  // the queue is cut by its old length, so a trip uploaded again (one entry replaced) is lost
  it('B12: keeps the newer copy of a trip that is uploaded again while the old copy is sending', async () => {
    localStorage.setItem('infralert.trip.outbox', JSON.stringify([bodyFor('one')]));
    backend.submitTrip.mockImplementationOnce(async () => {
      const newer = bodyFor('one');
      newer.trip.mountShifts = 9;
      localStorage.setItem('infralert.trip.outbox', JSON.stringify([newer]));
      return { accepted: 1 };
    });
    await flushTripOutbox();
    expect(pendingTripUploads()).toBe(1);
  });
});

describe('long trips', () => {
  it('sends 700 events in parts and keeps what the hourly limit refused', async () => {
    const body = bodyFor('long');
    body.events = Array.from({ length: 700 }, () => body.events[0]!);
    backend.submitTrip
      .mockResolvedValueOnce({ accepted: 300 })
      .mockRejectedValueOnce(new RequestError('rate limit exceeded', 429));
    expect(await uploadTrip(body)).toEqual({ status: 'queued' });
    expect(backend.submitTrip.mock.calls[0]![0].events).toHaveLength(300);
    expect(pendingTripUploads()).toBe(2);
    await flushTripOutbox();
    expect(pendingTripUploads()).toBe(0);
    expect(backend.submitTrip.mock.calls.at(-1)![0].events).toHaveLength(100);
  });
});

describe('offline reports', () => {
  it('B12: does not bring reports back when the data is deleted during a send', async () => {
    enqueueReport(report('private note'));
    backend.submitReport.mockImplementationOnce(async () => {
      clearReportStorage();
      throw new TypeError('Failed to fetch');
    });
    await flushReportQueue();
    expect(pendingReports()).toEqual([]);
  });

  it('B12: stops resending a report the server has refused', async () => {
    enqueueReport(report('refused'));
    backend.submitReport.mockRejectedValue(new RequestError('notes is invalid', 400));
    for (let i = 0; i < 5; i += 1) await flushReportQueue();
    expect(backend.submitReport).toHaveBeenCalledOnce();
    expect(pendingReports()[0]!.error).toBe('notes is invalid');
    backend.submitReport.mockResolvedValue({ reportId: 'r', hazardId: 1 });
    await retryReport(pendingReports()[0]!.clientId!);
    expect(pendingReports()).toEqual([]);
  });
});

describe('server trouble', () => {
  it('keeps a report through a busy or broken server', async () => {
    enqueueReport(report('kept'));
    for (const status of [429, 500, 401]) {
      backend.submitReport.mockRejectedValueOnce(new RequestError('later', status));
      await flushReportQueue();
      expect(pendingReports()).toMatchObject([{ notes: 'kept' }]);
      expect(pendingReports()[0]!.error).toBeUndefined();
    }
  });
});

describe('camera photos', () => {
  // the camera photo has to be saved under the id the pair keeps, or it is never uploaded or deleted
  it('B7: a pair stays linked to the photo when the jolt came first', () => {
    const first = tripEventFromImu(jolt, ID, 'sedan');
    const camera: TripEvent = {
      id: CAMERA_ID, kind: 'camera', category: 'pothole', shape: 'pothole', severity: 'medium', severity_score: 80,
      recorded_at: now, lat: 40, lon: -75, imu_samples: [], model_class: 'pothole', model_conf: 0.8, keep: true,
    };
    const events = pairEvents([first], camera);
    expect(events[0]!.kind).toBe('paired');
    expect(keptEventId([first], events, camera)).toBe(events[0]!.id);
    expect(keptEventId([], pairEvents([], camera), camera)).toBe(CAMERA_ID);
  });
});
