import type { Trip, TripEvent } from '../data/types';
import { backendConfigured, submitRoadSegments, submitTrip } from './backend';
import { tripSegmentCells } from './roadSegments';

/**
 * Builds the ingest request for a trip's kept events and sends it, or keeps
 * it in an outbox until the phone is back online. Only event snippets leave
 * the phone: never the track, the video or the photo bytes.
 */
const OUTBOX_KEY = 'infralert.trip.outbox';
export const TRIP_OUTBOX_CHANGED = 'infralert:trip-outbox';

const WINDOW_MIN = 64;
const WINDOW_MAX = 256;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Kind = 'paired' | 'camera' | 'imu';

export type IngestEventBody = {
  clientId: string;
  kind: Kind;
  category: 'pothole' | 'crack';
  recordedAt: string;
  lat: number;
  lon: number;
  accuracyM: number | null;
  projected: boolean;
  heading: number | null;
  speedKmh: number | null;
  peakG?: number;
  troughG?: number;
  p2pG?: number;
  durationS?: number;
  gyroPeakDps?: number | null;
  shape?: TripEvent['shape'];
  severityScore?: number;
  imuWindow?: number[];
  modelClass?: 'pothole' | 'crack' | null;
  modelConf?: number | null;
  hasPhoto: boolean;
};

export type IngestBody = {
  trip: {
    id: string;
    startedAt: string;
    vehicle: Trip['vehicle'];
    imuActive: boolean;
    cameraActive: boolean;
    mountShifts: number;
    pausedS: number;
  };
  events: IngestEventBody[];
  passes: never[];
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round = (v: number, digits = 4) => Number(v.toFixed(digits));

/** Resamples a trace to fit the 64 to 256 values the server accepts. */
export function fitWindow(samples: number[]): number[] {
  if (samples.length >= WINDOW_MIN && samples.length <= WINDOW_MAX) return samples.map((v) => round(clamp(v, -16, 16)));
  const target = samples.length < WINDOW_MIN ? WINDOW_MIN : WINDOW_MAX;
  if (samples.length === 0) return new Array<number>(target).fill(0);
  return Array.from({ length: target }, (_, i) => {
    const x = (i * (samples.length - 1)) / (target - 1);
    const lo = Math.floor(x);
    const hi = Math.min(samples.length - 1, lo + 1);
    const v = samples[lo]! + (samples[hi]! - samples[lo]!) * (x - lo);
    return round(clamp(v, -16, 16));
  });
}

function kindOf(event: TripEvent): Kind {
  if (event.kind) return event.kind;
  const camera = event.model_class !== null;
  const imu = event.peak_g !== undefined;
  return camera && imu ? 'paired' : camera ? 'camera' : 'imu';
}

const modelClass = (value: string | null): 'pothole' | 'crack' | null =>
  value === 'pothole' || value === 'crack' ? value : null;

/** One event in the shape the server checks (packages/core/validate.ts). Null when it cannot be sent. */
export function toIngestEvent(event: TripEvent): IngestEventBody | null {
  if (!UUID.test(event.id) || event.location_known === false) return null;
  const kind = kindOf(event);
  const category = modelClass(event.model_class) ?? (event.category === 'crack' ? 'crack' : 'pothole');
  const body: IngestEventBody = {
    clientId: event.id,
    kind,
    category,
    recordedAt: event.recorded_at,
    lat: event.lat,
    lon: event.lon,
    accuracyM: event.accuracy_m == null ? null : clamp(event.accuracy_m, 0, 10000),
    projected: false,
    heading: event.heading == null ? null : ((event.heading % 360) + 360) % 360,
    speedKmh: event.speed_kmh == null ? null : clamp(event.speed_kmh, 0, 200),
    hasPhoto: false,
  };
  if (kind !== 'camera') {
    if (event.peak_g === undefined || event.trough_g === undefined) return null;
    body.peakG = round(clamp(event.peak_g, -16, 16));
    body.troughG = round(clamp(event.trough_g, -16, 16));
    body.p2pG = round(clamp(event.p2p_g ?? event.peak_g - event.trough_g, 0, 32));
    body.durationS = round(clamp(event.duration_s ?? 0, 0, 10));
    body.gyroPeakDps = event.gyro_peak_dps == null ? null : round(clamp(event.gyro_peak_dps, 0, 4000), 2);
    body.shape = event.shape;
    body.severityScore = round(clamp(event.severity_score, 0, 100));
    body.imuWindow = fitWindow(event.imu_window ?? event.imu_samples);
  }
  if (kind !== 'imu') {
    body.modelClass = modelClass(event.model_class);
    body.modelConf = event.model_conf == null ? null : clamp(event.model_conf, 0, 1);
  }
  return body;
}

export function buildIngestBody(trip: Trip, keptIds: Set<string>): IngestBody {
  return {
    trip: {
      id: trip.id,
      startedAt: trip.started_at,
      vehicle: trip.vehicle,
      imuActive: trip.imu_active,
      cameraActive: trip.camera_active,
      mountShifts: trip.mount_shifts,
      pausedS: trip.paused_s,
    },
    events: trip.events
      .filter((event) => keptIds.has(event.id))
      .map(toIngestEvent)
      .filter((event): event is IngestEventBody => event !== null),
    passes: [],
  };
}

function readOutbox(): IngestBody[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as IngestBody[]) : [];
  } catch {
    return [];
  }
}

function writeOutbox(items: IngestBody[]): void {
  if (items.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  else localStorage.removeItem(OUTBOX_KEY);
  window.dispatchEvent(new Event(TRIP_OUTBOX_CHANGED));
}

export function pendingTripUploads(): number {
  return readOutbox().length;
}

export function clearTripOutbox(): void {
  writeOutbox([]);
}

/**
 * Sends one trip per-cell road scores (distance, hazard count, hard-hit count per map cell).
 * Nothing is queued: the review screen asks again when offline. Returns the number of cells sent.
 */
export async function uploadRoadSegments(
  trip: Trip,
  isKept?: (event: TripEvent) => boolean,
): Promise<number> {
  const cells = tripSegmentCells(trip, isKept);
  if (cells.length === 0) return 0;
  if (!backendConfigured || !navigator.onLine) throw new Error('Road smoothness needs a connection');
  const result = await submitRoadSegments({ tripId: trip.id, cells });
  return result.accepted;
}

export type UploadOutcome = { status: 'sent'; accepted: number } | { status: 'queued' };

/** Sends now when possible; otherwise keeps the body and sends it when back online. */
export async function uploadTrip(body: IngestBody): Promise<UploadOutcome> {
  if (body.events.length === 0) return { status: 'sent', accepted: 0 };
  if (!backendConfigured || !navigator.onLine) {
    writeOutbox([...readOutbox().filter((b) => b.trip.id !== body.trip.id), body]);
    return { status: 'queued' };
  }
  try {
    const result = await submitTrip(body);
    return { status: 'sent', accepted: result.accepted };
  } catch (error) {
    if (!navigator.onLine || (error instanceof Error && error.message === 'Request timed out')) {
      writeOutbox([...readOutbox().filter((b) => b.trip.id !== body.trip.id), body]);
      return { status: 'queued' };
    }
    throw error;
  }
}

let flushing = false;

export async function flushTripOutbox(): Promise<void> {
  if (flushing || !backendConfigured || !navigator.onLine) return;
  const queue = readOutbox();
  if (queue.length === 0) return;
  flushing = true;
  const remaining: IngestBody[] = [];
  for (const body of queue) {
    try {
      await submitTrip(body);
    } catch {
      remaining.push(body);
    }
  }
  remaining.push(...readOutbox().slice(queue.length));
  flushing = false;
  writeOutbox(remaining);
}

let listening = false;

export function startTripOutboxListener(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('online', () => void flushTripOutbox());
  void flushTripOutbox();
}
