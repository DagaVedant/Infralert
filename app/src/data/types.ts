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

interface ScoreParts {
  model: number;
  crowd: number;
  shape: number;
  recency: number;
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
  distance_m?: number;
  mine?: boolean;
  merge_history?: string;
  photo_label?: string;
  photo_url?: string;
  detection_box?: { x: number; y: number; w: number; h: number };
}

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
  keep: boolean;
  /** Camera lighting when the event was detected. Older events omit this. */
  lighting?: 'good' | 'dim' | 'dark';
}

export interface Trip {
  id: string;
  started_at: string;
  vehicle: Vehicle;
  imu_active: boolean;
  camera_active: boolean;
  mount_shifts: number;
  paused_s: number;
  duration_s: number;
  events: TripEvent[];
  passes: number;
  /** Metres travelled. Older saved trips omit this. */
  distance_m?: number;
  /** Hard impacts. Older saved trips omit this and the review screen counts high-severity events. */
  hard_hits?: number;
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

export interface OutboxStats {
  pending: number;
  failed: number;
  last_sync: string | null;
  size_kb: number;
}
