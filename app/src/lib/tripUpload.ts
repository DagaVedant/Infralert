import type { PhotoMeta } from '../../../packages/core/api.ts';
import type { Trip, TripEvent, VehicleType } from '../data/types';
import { PARAMS } from '../../../packages/core/params.ts';
import { backendConfigured, submitRoadSegments, submitTrip, type IngestResult } from './backend';
import { getPhoto, uploadPhotos } from './hazardPhotos';
import { ingestPasses, type IngestPassBody } from './passes';
import { isConnectionError } from './reportQueue';
import { isRefused, RequestError } from './requestError';
import { tripSegmentCells } from './roadSegments';
import { getSettings } from './settings';
import { VEHICLE_PROFILES } from './vehicleProfile';

/**
 * Builds the ingest request for a trip's kept events and sends it, or keeps
 * it in an outbox until the phone is back online. Only event snippets leave
 * the phone: never the track or the video. A photo is sent only when the person
 * turned on photo sharing, and only after it was blurred on the phone (issue #6).
 */
const OUTBOX_KEY = 'infralert.trip.outbox';
export const TRIP_OUTBOX_CHANGED = 'infralert:trip-outbox';

const WINDOW_MIN = 64;
const WINDOW_MAX = 256;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Kind = 'paired' | 'camera' | 'imu' | 'manual';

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
  photo?: PhotoMeta;
  lane?: TripEvent['lane'];
};

export type IngestBody = {
  trip: {
    id: string;
    startedAt: string;
    vehicle: Trip['vehicle'];
    /** spec 30.2: the server converts severity with this vehicle's force factor (issue #8) */
    vehicleType?: VehicleType | null;
    imuActive: boolean;
    cameraActive: boolean;
    mountShifts: number;
    pausedS: number;
  };
  events: IngestEventBody[];
  passes: IngestPassBody[];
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

/**
 * One event in the shape the server checks (packages/core/validate.ts). Null when it cannot be sent.
 * The phone keeps severity on the shared scale, and the server converts the measured one itself
 * (spec 30.2), so the vehicle's force factor is taken back out here.
 */
export function toIngestEvent(event: TripEvent, vehicle: VehicleType = 'sedan'): IngestEventBody | null {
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
  if (event.lane) body.lane = event.lane;
  if (kind === 'paired' || kind === 'imu') {
    if (event.peak_g === undefined || event.trough_g === undefined) return null;
    body.peakG = round(clamp(event.peak_g, -16, 16));
    body.troughG = round(clamp(event.trough_g, -16, 16));
    body.p2pG = round(clamp(event.p2p_g ?? event.peak_g - event.trough_g, 0, 32));
    body.durationS = round(clamp(event.duration_s ?? 0, 0, 10));
    body.gyroPeakDps = event.gyro_peak_dps == null ? null : round(clamp(event.gyro_peak_dps, 0, 4000), 2);
    body.shape = event.shape;
    body.severityScore = round(clamp(event.severity_score / VEHICLE_PROFILES[vehicle].forceFactor, 0, 100));
    body.imuWindow = fitWindow(event.imu_window ?? event.imu_samples);
  }
  if (kind === 'paired' || kind === 'camera') {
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
      vehicleType: trip.vehicle_type ?? null,
      imuActive: trip.imu_active,
      cameraActive: trip.camera_active,
      mountShifts: trip.mount_shifts,
      pausedS: trip.paused_s,
    },
    events: trip.events
      .filter((event) => keptIds.has(event.id))
      .map((event) => toIngestEvent(event, trip.vehicle_type))
      .filter((event): event is IngestEventBody => event !== null),
    passes: ingestPasses(trip, (event) => keptIds.has(event.id)),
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

/** Marks the events that have a blurred photo waiting, when photo sharing is on. */
export async function withPhotos(body: IngestBody): Promise<IngestBody> {
  if (!getSettings().sharePhotos) return body;
  const events = await Promise.all(body.events.map(async (event) => {
    if (event.kind === 'imu') return event;
    const photo = await getPhoto(event.clientId);
    return photo ? { ...event, hasPhoto: true, photo: photo.meta } : event;
  }));
  return { ...body, events };
}

/** Sends the trip, then the photos the server asked for. */
async function sendTrip(body: IngestBody): Promise<IngestResult> {
  const result = await submitTrip(body);
  if (result.photoUploads?.length) await uploadPhotos(result.photoUploads);
  return result;
}

/** Splits a long trip into requests the server accepts. The passes go with the first one. */
export function splitBody(body: IngestBody): IngestBody[] {
  const parts: IngestBody[] = [];
  for (let i = 0; i === 0 || i < body.events.length; i += PARAMS.eventBatchMax) {
    parts.push({ ...body, events: body.events.slice(i, i + PARAMS.eventBatchMax), passes: i === 0 ? body.passes : [] });
  }
  return parts;
}

/** Keeps these requests for later, in place of anything older from the same trip. */
function queueTrip(parts: IngestBody[]): UploadOutcome {
  writeOutbox([...readOutbox().filter((b) => b.trip.id !== parts[0]!.trip.id), ...parts]);
  return { status: 'queued' };
}

export type UploadOutcome = { status: 'sent'; accepted: number } | { status: 'queued' };

/** Sends now when possible; otherwise keeps the body and sends it when back online. */
export async function uploadTrip(tripBody: IngestBody): Promise<UploadOutcome> {
  if (tripBody.events.length === 0 && tripBody.passes.length === 0) return { status: 'sent', accepted: 0 };
  const parts = splitBody(await withPhotos(tripBody));
  if (!backendConfigured || !navigator.onLine) return queueTrip(parts);
  let accepted = 0;
  for (let i = 0; i < parts.length; i += 1) {
    try {
      accepted += (await sendTrip(parts[i]!)).accepted;
    } catch (error) {
      // a long trip can use up the hourly limit, and the rest goes later
      const busy = error instanceof RequestError && error.status === 429;
      if (isConnectionError(error) || busy) return queueTrip(parts.slice(i));
      throw error;
    }
  }
  return { status: 'sent', accepted };
}

let flushing = false;

export async function flushTripOutbox(): Promise<void> {
  if (flushing || !backendConfigured || !navigator.onLine) return;
  const queue = readOutbox();
  if (queue.length === 0) return;
  flushing = true;
  try {
    for (const body of queue) {
      try {
        await sendTrip(body);
      } catch (error) {
        // a refused trip stays saved on the phone, where its review shows why it cannot be sent
        if (!isRefused(error)) continue;
      }
      // read again, because a trip can be added, replaced or deleted while this one is sending
      const sent = JSON.stringify(body);
      writeOutbox(readOutbox().filter((item) => JSON.stringify(item) !== sent));
    }
  } finally {
    flushing = false;
  }
}

let listening = false;

export function startTripOutboxListener(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('online', () => void flushTripOutbox());
  void flushTripOutbox();
}
