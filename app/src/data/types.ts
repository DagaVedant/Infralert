export type HazardCategory =
  | 'pothole'
  | 'crack'
  | 'debris'
  | 'signal'
  | 'animal'
  | 'other';

export type HazardStatus =
  | 'candidate'
  | 'confirmed'
  | 'possibly_fixed'
  | 'archived'
  | 'expired'
  | 'dismissed';

export type Severity = 'low' | 'medium' | 'high';

export type EventShape = 'pothole' | 'bump' | 'spike';

export type ReportState = 'draft' | 'queued' | 'submitted' | 'failed';

export type Vehicle = 'car' | 'bike' | 'walk' | 'bench';

/** Vehicle profile picked at onboarding (spec 30.2). */
export type VehicleType = 'sedan' | 'sports' | 'suv' | 'truck' | 'motorcycle' | 'bike';

interface ScoreParts {
  model: number;
  crowd: number;
  shape: number;
  recency: number;
}

/** One stored status change. Only changes after the status log was added are known. */
export interface StatusChange {
  from: HazardStatus | null;
  to: HazardStatus;
  note: string | null;
  changed_at: string;
}

export interface Hazard {
  id: string;
  category: HazardCategory;
  lat: number;
  lon: number;
  heading: number | null;
  status: HazardStatus;
  score: number;
  score_parts: ScoreParts;
  severity: Severity | null;
  severity_score: number | null;
  trips: number;
  devices: number;
  hits: number;
  first_seen: string;
  last_seen: string;
  confirmed_at: string | null;
  status_note: string | null;
  ai_verified: boolean;
  title: string;
  /** The lane at least 2 devices agree on (spec 30.1). Null when they do not. */
  lane?: 'left' | 'middle' | 'right' | null;
  distance_m?: number;
  mine?: boolean;
  merge_history?: string;
  status_history?: StatusChange[];
  photo_label?: string;
  photo_url?: string;
  detection_box?: { x: number; y: number; w: number; h: number };
}

export type PotholeSizeBand = 'small' | 'medium' | 'large' | 'unknown';

export interface TripEvent {
  id: string;
  category?: HazardCategory;
  shape: EventShape;
  severity: Severity;
  severity_score: number;
  recorded_at: string;
  lat: number;
  lon: number;
  location_known?: boolean;
  imu_samples: number[];
  model_class: string | null;
  model_conf: number | null;
  /** camera box in the source frame, 0..1, top left origin. Missing on older events. */
  detection_box?: { x: number; y: number; w: number; h: number };
  /** rough pothole width band from the box, camera settings at detection time. Missing on older events. */
  size_band?: PotholeSizeBand;
  keep: boolean;
  /** Camera lighting when the event was detected. Older events omit this. */
  lighting?: 'good' | 'dim' | 'dark';
  /** which sensors saw it (spec 9.4); missing on older saved trips */
  kind?: 'paired' | 'camera' | 'imu' | 'manual';
  accuracy_m?: number | null;
  heading?: number | null;
  speed_kmh?: number | null;
  peak_g?: number;
  trough_g?: number;
  p2p_g?: number;
  duration_s?: number;
  gyro_peak_dps?: number;
  /** vertical deviation trace around the hit, in g, kept for shape matching */
  imu_window?: number[];
  /** where the camera placed the hazard (spec 30.1); missing when unknown */
  lane?: 'left' | 'middle' | 'right' | 'unknown' | null;
}

/** One drive over a known hazard. Stays on the phone until the trip is sent, without a position. */
export interface HazardPass {
  hazard_id: number;
  passed_at: string;
}

export interface Trip {
  id: string;
  started_at: string;
  vehicle: Vehicle;
  vehicle_type?: VehicleType;
  imu_active: boolean;
  camera_active: boolean;
  mount_shifts: number;
  paused_s: number;
  duration_s: number;
  events: TripEvent[];
  passes: number;
  /** Known hazards driven over (spec 11.7). Older saved trips omit this. */
  hazard_passes?: HazardPass[];
  /** Metres travelled. Older saved trips omit this. */
  distance_m?: number;
  /** Hard impacts. Older saved trips omit this and the review screen counts high-severity events. */
  hard_hits?: number;
  /** Metres driven in each road cell, keyed "latIdx:lonIdx". Older saved trips omit this. */
  segment_m?: Record<string, number>;
}

export interface ManualReport {
  id: string;
  report_id: string | null;
  category: HazardCategory;
  state: ReportState;
  lat: number;
  lon: number;
  notes: string;
  updated_at: string;
  error?: string;
}
