import type { ImuEvent } from '../../../packages/core/detector.ts';
import type { TripEvent } from '../data/types';
import { commonSeverityScore, severityForScore, type VehicleType } from './vehicleProfile';

/** A camera detection and a jolt this close in time are the same hazard (spec 9.4). */
export const PAIR_WINDOW_S = 4;

/** Turns a detector event into a trip event, with severity on the shared scale (spec 30.2). */
export function tripEventFromImu(event: ImuEvent, id: string, vehicle: VehicleType): TripEvent {
  const score = commonSeverityScore(event.severityScore, vehicle);
  return {
    id,
    category: 'pothole',
    kind: 'imu',
    shape: event.shape,
    severity: severityForScore(score),
    severity_score: score,
    recorded_at: event.wallTime,
    lat: event.lat,
    lon: event.lon,
    location_known: Number.isFinite(event.accuracyM),
    accuracy_m: Number.isFinite(event.accuracyM) ? event.accuracyM : null,
    heading: event.heading,
    speed_kmh: event.speedKmh,
    imu_samples: Array.from(event.window.dev).filter((_, i, all) => i % Math.max(1, Math.ceil(all.length / 64)) === 0),
    imu_window: Array.from(event.window.dev),
    peak_g: event.peakG,
    trough_g: event.troughG,
    p2p_g: event.p2pG,
    duration_s: event.durationS,
    gyro_peak_dps: event.gyroPeakDps,
    model_class: null,
    model_conf: null,
    // bumps never attach to hazards (spec 11.1), so they start as discard
    keep: event.shape !== 'bump',
  };
}

/** A pothole the driver called out. It has no sensor readings and is never paired. */
export function voiceMarkEvent(
  id: string,
  at: { lat: number; lon: number; accuracyM: number | null; heading: number | null; speedKmh: number | null },
): TripEvent {
  return {
    id,
    category: 'pothole',
    kind: 'manual',
    shape: 'pothole',
    severity: 'medium',
    severity_score: 50,
    recorded_at: new Date().toISOString(),
    lat: at.lat,
    lon: at.lon,
    location_known: true,
    accuracy_m: at.accuracyM,
    heading: at.heading,
    speed_kmh: at.speedKmh,
    imu_samples: [],
    model_class: null,
    model_conf: null,
    keep: true,
  };
}

/**
 * Pairs a new jolt with a camera event from the last few seconds, or a new
 * camera detection with a recent jolt. Returns the merged event list.
 */
export function pairEvents(events: TripEvent[], incoming: TripEvent): TripEvent[] {
  if (incoming.kind === 'manual') return [...events, incoming];
  const incomingIsImu = incoming.peak_g !== undefined;
  const at = new Date(incoming.recorded_at).getTime();
  const index = events.findIndex((e) => {
    const otherIsImu = e.peak_g !== undefined;
    const otherIsCamera = e.model_class !== null;
    if (e.kind === 'paired' || e.kind === 'manual') return false;
    if (incomingIsImu ? !otherIsCamera || otherIsImu : !otherIsImu || otherIsCamera) return false;
    if (incomingIsImu && incoming.shape !== 'pothole') return false;
    if (!incomingIsImu && e.shape !== 'pothole') return false;
    return Math.abs(new Date(e.recorded_at).getTime() - at) <= PAIR_WINDOW_S * 1000;
  });
  if (index < 0) return [...events, incoming];
  const other = events[index]!;
  const imu = incomingIsImu ? incoming : other;
  const camera = incomingIsImu ? other : incoming;
  const paired: TripEvent = {
    ...imu,
    id: other.id,
    kind: 'paired',
    category: camera.category ?? imu.category,
    model_class: camera.model_class,
    model_conf: camera.model_conf,
    detection_box: camera.detection_box,
    size_band: camera.size_band,
    keep: true,
  };
  return events.map((e, i) => (i === index ? paired : e));
}

/** The id `incoming` ended up under after pairEvents, so its photo is saved where the upload looks. */
export function keptEventId(before: TripEvent[], after: TripEvent[], incoming: TripEvent): string {
  return after.find((event, i) => event !== before[i])?.id ?? incoming.id;
}
