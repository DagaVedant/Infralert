import { generateImuSamples } from '../lib/prng';
import { strings } from '../strings';
import { sampleHazards } from './sampleHazards';
import type {
  Hazard,
  ManualReport,
  Trip,
  Vehicle,
} from './types';

const PA = { lat: 37.4419, lon: -122.143 };

export const hazards: Hazard[] = [
  {
    id: 'h1',
    category: 'pothole',
    lat: PA.lat + 0.0011,
    lon: PA.lon - 0.0008,
    heading: 42,
    status: 'confirmed',
    score: 0.78,
    score_parts: { model: 0.82, crowd: 0.63, shape: 0.78, recency: 1.0 },
    severity: 'high',
    severity_score: 78,
    trips: 4,
    devices: 3,
    hits: 5,
    first_seen: '2025-11-28T16:20:00Z',
    last_seen: '2025-12-08T09:10:00Z',
    confirmed_at: '2025-12-01T11:00:00Z',
    status_note: null,
    ai_verified: true,
    title: strings.hazard.titleAt(strings.category.pothole, 'on', 'Ridge Rd'),
    distance_m: 120,
    merge_history: strings.hazard.mergedFrom(2),
    photo_label: `${strings.category.pothole.toLowerCase()} 0.82`,
    detection_box: { x: 88, y: 38, w: 128, h: 80 },
  },
  {
    id: 'h2',
    category: 'crack',
    lat: PA.lat - 0.0024,
    lon: PA.lon + 0.0016,
    heading: 180,
    status: 'possibly_fixed',
    score: 0.55,
    score_parts: { model: 0.48, crowd: 0.4, shape: 0.52, recency: 0.7 },
    severity: 'low',
    severity_score: 28,
    trips: 3,
    devices: 2,
    hits: 3,
    first_seen: '2025-11-10T08:00:00Z',
    last_seen: '2025-12-02T14:30:00Z',
    confirmed_at: '2025-11-18T10:00:00Z',
    status_note: strings.hazard.cleanPasses(5),
    ai_verified: true,
    title: strings.hazard.titleAt(strings.category.crack, 'on', 'Alma St'),
    distance_m: 340,
  },
  {
    id: 'h3',
    category: 'pothole',
    lat: PA.lat + 0.0032,
    lon: PA.lon + 0.0021,
    heading: 95,
    status: 'candidate',
    score: 0.41,
    score_parts: { model: 0.71, crowd: 0.2, shape: 0.65, recency: 1.0 },
    severity: 'medium',
    severity_score: 52,
    trips: 1,
    devices: 1,
    hits: 1,
    first_seen: '2025-12-07T18:40:00Z',
    last_seen: '2025-12-07T18:40:00Z',
    confirmed_at: null,
    status_note: null,
    ai_verified: true,
    title: strings.hazard.titleAt(strings.category.pothole, 'near', 'Embarcadero'),
    distance_m: 410,
    mine: true,
  },
  {
    id: 'h4',
    category: 'debris',
    lat: PA.lat - 0.0007,
    lon: PA.lon - 0.003,
    heading: null,
    status: 'confirmed',
    score: 0.0,
    score_parts: { model: 0, crowd: 0.5, shape: 0, recency: 0.9 },
    severity: 'medium',
    severity_score: 40,
    trips: 2,
    devices: 2,
    hits: 2,
    first_seen: '2025-12-06T07:15:00Z',
    last_seen: '2025-12-08T07:50:00Z',
    confirmed_at: '2025-12-07T12:00:00Z',
    status_note: strings.hazard.notVerified,
    ai_verified: false,
    title: strings.hazard.titleAt(strings.category.debris, 'on', 'El Camino'),
    distance_m: 280,
  },
  {
    id: 'h5',
    category: 'pothole',
    lat: PA.lat + 0.0045,
    lon: PA.lon - 0.0012,
    heading: 10,
    status: 'confirmed',
    score: 0.72,
    score_parts: { model: 0.68, crowd: 0.7, shape: 0.74, recency: 0.85 },
    severity: 'medium',
    severity_score: 58,
    trips: 5,
    devices: 4,
    hits: 6,
    first_seen: '2025-11-20T12:00:00Z',
    last_seen: '2025-12-07T16:00:00Z',
    confirmed_at: '2025-11-25T09:00:00Z',
    status_note: null,
    ai_verified: true,
    title: strings.hazard.titleAt(strings.category.pothole, 'on', 'University Ave'),
    distance_m: 520,
  },
  {
    id: 'h6',
    category: 'signal',
    lat: PA.lat - 0.0018,
    lon: PA.lon + 0.004,
    heading: null,
    status: 'confirmed',
    score: 0,
    score_parts: { model: 0, crowd: 0.6, shape: 0, recency: 1 },
    severity: 'high',
    severity_score: 70,
    trips: 3,
    devices: 3,
    hits: 3,
    first_seen: '2025-12-05T06:00:00Z',
    last_seen: '2025-12-08T08:20:00Z',
    confirmed_at: '2025-12-06T10:00:00Z',
    status_note: strings.hazard.notVerified,
    ai_verified: false,
    title: strings.hazard.titleAt(strings.category.signal, 'at', 'Middlefield'),
    distance_m: 610,
  },
  {
    id: 'h7',
    category: 'pothole',
    lat: PA.lat + 0.0004,
    lon: PA.lon + 0.0005,
    heading: 220,
    status: 'confirmed',
    score: 0.66,
    score_parts: { model: 0.55, crowd: 0.58, shape: 0.8, recency: 0.9 },
    severity: 'low',
    severity_score: 32,
    trips: 3,
    devices: 2,
    hits: 3,
    first_seen: '2025-11-30T15:00:00Z',
    last_seen: '2025-12-06T11:00:00Z',
    confirmed_at: '2025-12-02T08:00:00Z',
    status_note: null,
    ai_verified: true,
    title: strings.hazard.titleAt(strings.category.pothole, 'on', 'Forest Ave'),
    distance_m: 80,
  },
  {
    id: 'h8',
    category: 'animal',
    lat: PA.lat - 0.0035,
    lon: PA.lon - 0.0022,
    heading: null,
    status: 'confirmed',
    score: 0,
    score_parts: { model: 0, crowd: 0.45, shape: 0, recency: 1 },
    severity: 'low',
    severity_score: 20,
    trips: 2,
    devices: 2,
    hits: 2,
    first_seen: '2025-12-08T05:30:00Z',
    last_seen: '2025-12-08T06:10:00Z',
    confirmed_at: '2025-12-08T06:00:00Z',
    status_note: strings.hazard.notVerified,
    ai_verified: false,
    title: strings.hazard.titleAt(strings.category.animal, 'on', 'Page Mill'),
    distance_m: 740,
  },
  ...sampleHazards,
];

export const trips: Trip[] = [
  {
    id: 't1',
    started_at: '2025-12-08T17:10:00Z',
    vehicle: 'car',
    imu_active: true,
    camera_active: true,
    mount_shifts: 1,
    paused_s: 42,
    duration_s: 872,
    passes: 6,
    events: [
      {
        id: 'e1',
        shape: 'pothole',
        severity: 'high',
        severity_score: 76,
        recorded_at: '2025-12-08T17:18:00Z',
        lat: PA.lat + 0.001,
        lon: PA.lon - 0.0007,
        imu_samples: generateImuSamples(11, 64, 'pothole'),
        model_class: 'pothole',
        model_conf: 0.82,
        keep: true,
      },
      {
        id: 'e2',
        shape: 'bump',
        severity: 'medium',
        severity_score: 44,
        recorded_at: '2025-12-08T17:22:00Z',
        lat: PA.lat + 0.002,
        lon: PA.lon + 0.0003,
        imu_samples: generateImuSamples(22, 64, 'bump'),
        model_class: null,
        model_conf: null,
        keep: true,
      },
      {
        id: 'e3',
        shape: 'spike',
        severity: 'low',
        severity_score: 22,
        recorded_at: '2025-12-08T17:27:00Z',
        lat: PA.lat - 0.0005,
        lon: PA.lon + 0.001,
        imu_samples: generateImuSamples(33, 64, 'spike'),
        model_class: null,
        model_conf: null,
        keep: false,
      },
    ],
  },
  {
    id: 't2',
    started_at: '2025-12-07T08:05:00Z',
    vehicle: 'car',
    imu_active: true,
    camera_active: true,
    mount_shifts: 0,
    paused_s: 0,
    duration_s: 540,
    passes: 4,
    events: [
      {
        id: 'e4',
        shape: 'pothole',
        severity: 'medium',
        severity_score: 55,
        recorded_at: '2025-12-07T08:12:00Z',
        lat: PA.lat + 0.0002,
        lon: PA.lon + 0.0004,
        imu_samples: generateImuSamples(44, 64, 'pothole'),
        model_class: 'pothole',
        model_conf: 0.61,
        keep: true,
      },
      {
        id: 'e5',
        shape: 'pothole',
        severity: 'low',
        severity_score: 30,
        recorded_at: '2025-12-07T08:15:00Z',
        lat: PA.lat - 0.001,
        lon: PA.lon - 0.001,
        imu_samples: generateImuSamples(55, 64, 'pothole'),
        model_class: 'crack',
        model_conf: 0.44,
        keep: true,
      },
      {
        id: 'e6',
        shape: 'bump',
        severity: 'medium',
        severity_score: 48,
        recorded_at: '2025-12-07T08:19:00Z',
        lat: PA.lat + 0.0015,
        lon: PA.lon - 0.002,
        imu_samples: generateImuSamples(66, 64, 'bump'),
        model_class: null,
        model_conf: null,
        keep: true,
      },
    ],
  },
];

export const manualReports: ManualReport[] = [
  {
    id: 'r1',
    report_id: null,
    category: 'debris',
    state: 'draft',
    lat: PA.lat,
    lon: PA.lon,
    notes: 'Branch in the right lane',
    updated_at: '2025-12-08T19:00:00Z',
  },
  {
    id: 'r2',
    report_id: null,
    category: 'pothole',
    state: 'queued',
    lat: PA.lat + 0.001,
    lon: PA.lon - 0.001,
    notes: '',
    updated_at: '2025-12-08T18:30:00Z',
  },
  {
    id: 'r3',
    report_id: 'IL-7K3Q',
    category: 'crack',
    state: 'submitted',
    lat: PA.lat - 0.002,
    lon: PA.lon + 0.001,
    notes: 'Long surface crack',
    updated_at: '2025-12-07T12:00:00Z',
  },
  {
    id: 'r4',
    report_id: null,
    category: 'signal',
    state: 'failed',
    lat: PA.lat + 0.003,
    lon: PA.lon + 0.002,
    notes: 'Stuck red light',
    updated_at: '2025-12-06T09:00:00Z',
    error: strings.reports.errorTimedOut,
  },
];

export const liveTrace = generateImuSamples(99, 80, 'pothole');

export function getHazard(id: string): Hazard | undefined {
  return hazards.find((h) => h.id === id);
}

export function getTrip(id: string): Trip | undefined {
  return trips.find((t) => t.id === id);
}

export const sampleFixedDays: number[] = [3, 5, 6, 8, 11, 14, 21];

export const ORIGIN = PA;

// --- Task 2A: settings / onboarding / moderator ---

export type PermissionStatus = 'allowed' | 'not_asked' | 'off';

type SettingsSnapshot = {
  permissions: {
    camera: PermissionStatus;
    motion: PermissionStatus;
    location: PermissionStatus;
    wake_lock: PermissionStatus;
  };
  spoken_alerts: boolean;
  distance_unit: 'metric' | 'imperial';
  mount_height_cm: number;
  camera_fov_deg: number;
  replay_cap_mb: number;
  version: string;
  is_team_account: boolean;
};

export type DismissedHazard = {
  id: string;
  title: string;
  category: Hazard['category'];
  severity: Hazard['severity'];
  dismissed_at: string;
  reason: string;
};

export type ZoneUnderReview = {
  id: string;
  name: string;
  kind: string;
  reports: number;
  last_seen: string;
};

export type ActiveDevice = {
  id: string;
  label: string;
  uploads: number;
  last_upload: string;
};

export const settingsSnapshot: SettingsSnapshot = {
  permissions: {
    camera: 'allowed',
    motion: 'not_asked',
    location: 'allowed',
    wake_lock: 'off',
  },
  spoken_alerts: true,
  distance_unit: 'metric',
  mount_height_cm: 120,
  camera_fov_deg: 70,
  replay_cap_mb: 200,
  version: '0.1.0',
  is_team_account: true,
};

export const dismissedHazards: DismissedHazard[] = [
  {
    id: 'dh1',
    title: strings.hazard.titleAt(strings.category.pothole, 'on', 'Sand Hill'),
    category: 'pothole',
    severity: 'low',
    dismissed_at: '2025-12-07T15:20:00Z',
    reason: strings.moderator.sampleReasons.vote,
  },
  {
    id: 'dh2',
    title: strings.hazard.titleAt(strings.category.crack, 'near', 'California Ave'),
    category: 'crack',
    severity: 'medium',
    dismissed_at: '2025-12-06T11:05:00Z',
    reason: strings.moderator.sampleReasons.duplicate,
  },
  {
    id: 'dh3',
    title: strings.hazard.titleAt(strings.category.debris, 'on', 'Page Mill'),
    category: 'debris',
    severity: 'low',
    dismissed_at: '2025-12-05T09:40:00Z',
    reason: strings.moderator.sampleReasons.cleared,
  },
];

export const zonesUnderReview: ZoneUnderReview[] = [
  {
    id: 'z1',
    name: 'Speed bump, Lytton Ave',
    kind: 'speed_bump',
    reports: 6,
    last_seen: '2025-12-08T08:10:00Z',
  },
  {
    id: 'z2',
    name: 'Rail crossing, Alma',
    kind: 'rail_crossing',
    reports: 4,
    last_seen: '2025-12-07T17:30:00Z',
  },
];

export const activeDevices: ActiveDevice[] = [
  {
    id: 'dev_8f2a',
    label: 'Device 8f2a',
    uploads: 48,
    last_upload: '2025-12-08T18:12:00Z',
  },
  {
    id: 'dev_3c91',
    label: 'Device 3c91',
    uploads: 31,
    last_upload: '2025-12-08T16:40:00Z',
  },
  {
    id: 'dev_a07e',
    label: 'Device a07e',
    uploads: 22,
    last_upload: '2025-12-08T12:05:00Z',
  },
];

// --- Task 2C: Replay, Recorder, Bench, Crowd demo ---

type ReplayFrameBox = {
  t: number;
  label: string;
  box: { x: number; y: number; w: number; h: number };
};

type ReplayRun = {
  id: string;
  title: string;
  vehicle: Vehicle;
  duration_s: number;
  sample_hz: number;
  samples: number[];
  speeds: number[];
  frames: ReplayFrameBox[];
};

export type RecorderMarkType = 'pothole' | 'bump' | 'rock' | 'other';

export type RecorderMark = {
  id: string;
  t: number;
  label: RecorderMarkType;
};

export type BenchInjectKind = 'pothole' | 'bump' | 'spike';

export type DemoRoutePoint = { lat: number; lon: number };

function buildReplaySeries(seed: number, count: number, hz: number): {
  samples: number[];
  speeds: number[];
} {
  const base = generateImuSamples(seed, count, 'pothole');
  const bump = generateImuSamples(seed + 7, 48, 'bump');
  const spike = generateImuSamples(seed + 13, 32, 'spike');
  const samples = base.slice();
  const mid = Math.floor(count * 0.35);
  const mid2 = Math.floor(count * 0.62);
  for (let i = 0; i < bump.length && mid + i < count; i++) {
    samples[mid + i] = Number((samples[mid + i]! + bump[i]!).toFixed(4));
  }
  for (let i = 0; i < spike.length && mid2 + i < count; i++) {
    samples[mid2 + i] = Number((samples[mid2 + i]! + spike[i]!).toFixed(4));
  }
  const speeds = samples.map((_, i) => {
    const t = i / hz;
    return Number((28 + Math.sin(t * 0.7) * 6).toFixed(2));
  });
  return { samples, speeds };
}

const REPLAY_HZ = 60;
const REPLAY_COUNT = 360;
const replaySeries = buildReplaySeries(101, REPLAY_COUNT, REPLAY_HZ);

const replayRuns: ReplayRun[] = [
  {
    id: 'run001',
    title: 'Run 001, passenger car',
    vehicle: 'car',
    duration_s: REPLAY_COUNT / REPLAY_HZ,
    sample_hz: REPLAY_HZ,
    samples: replaySeries.samples,
    speeds: replaySeries.speeds,
    frames: [
      {
        t: 1.1,
        label: `${strings.category.pothole.toLowerCase()} 0.82`,
        box: { x: 188, y: 88, w: 58, h: 44 },
      },
      {
        t: 3.7,
        label: `${strings.category.crack.toLowerCase()} 0.55`,
        box: { x: 120, y: 96, w: 70, h: 36 },
      },
    ],
  },
  {
    id: 't1',
    title: 'Trip t1 replay',
    vehicle: 'car',
    duration_s: REPLAY_COUNT / REPLAY_HZ,
    sample_hz: REPLAY_HZ,
    samples: replaySeries.samples,
    speeds: replaySeries.speeds,
    frames: [
      {
        t: 1.1,
        label: `${strings.category.pothole.toLowerCase()} 0.82`,
        box: { x: 188, y: 88, w: 58, h: 44 },
      },
    ],
  },
];

export function getReplayRun(id: string): ReplayRun | undefined {
  return replayRuns.find((r) => r.id === id);
}

export const recorderSeedMarks: RecorderMark[] = [
  { id: 'm1', t: 12.4, label: 'pothole' },
  { id: 'm2', t: 28.1, label: 'bump' },
  { id: 'm3', t: 41.0, label: 'rock' },
];

export const recorderLive = {
  sample_hz: 58,
  gps_accuracy_m: 3.2,
  vehicle: 'bike' as Vehicle,
};

export const benchVenue = {
  lat: PA.lat,
  lon: PA.lon,
  label: 'Demo table',
};

export const demoRoute: DemoRoutePoint[] = [
  { lat: PA.lat - 0.0018, lon: PA.lon - 0.0032 },
  { lat: PA.lat - 0.0006, lon: PA.lon - 0.0024 },
  { lat: PA.lat + 0.0004, lon: PA.lon - 0.0012 },
  { lat: PA.lat + 0.0012, lon: PA.lon + 0.0002 },
  { lat: PA.lat + 0.0018, lon: PA.lon + 0.0016 },
  { lat: PA.lat + 0.001, lon: PA.lon + 0.0028 },
  { lat: PA.lat - 0.0002, lon: PA.lon + 0.0034 },
  { lat: PA.lat - 0.0014, lon: PA.lon + 0.0022 },
  { lat: PA.lat - 0.002, lon: PA.lon + 0.0006 },
  { lat: PA.lat - 0.0018, lon: PA.lon - 0.0014 },
  { lat: PA.lat - 0.0018, lon: PA.lon - 0.0032 },
];

export const demoDefaults = {
  seed: 42,
  vehicles: 3,
  speed_multiplier: 8,
};

// --- Task 2B: report flow / my reports / trip review ---

/** Default pin near h1 so the duplicate prompt can be demoed for pothole. */
export const REPORT_DEMO_PIN = {
  lat: PA.lat + 0.00112,
  lon: PA.lon - 0.0008,
};

export const SUCCESS_REPORT_ID = 'IL-7K3Q';

type DriveOutboxItem = {
  id: string;
  event_id: string;
  trip_id: string;
  shape: 'pothole' | 'bump' | 'spike';
  severity: 'low' | 'medium' | 'high';
  state: 'draft' | 'queued' | 'submitted' | 'failed';
  updated_at: string;
  error?: string;
};

/** Drive events that also appear in My reports. */
export const driveOutboxItems: DriveOutboxItem[] = [
  {
    id: 'do1',
    event_id: 'e1',
    trip_id: 't1',
    shape: 'pothole',
    severity: 'high',
    state: 'queued',
    updated_at: '2025-12-08T17:30:00Z',
  },
  {
    id: 'do2',
    event_id: 'e2',
    trip_id: 't1',
    shape: 'bump',
    severity: 'medium',
    state: 'submitted',
    updated_at: '2025-12-08T17:32:00Z',
  },
  {
    id: 'do3',
    event_id: 'e4',
    trip_id: 't2',
    shape: 'pothole',
    severity: 'medium',
    state: 'failed',
    updated_at: '2025-12-07T08:40:00Z',
    error: strings.reports.errorRejected,
  },
];

export const TRIP_CLIP_DURATION_S = 24;
