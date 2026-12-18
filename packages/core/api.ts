export type Vehicle = "car" | "bike" | "walk" | "bench";
export type EventKind = "paired" | "camera" | "imu";
export type HazardCategory =
  | "pothole"
  | "crack"
  | "debris"
  | "signal"
  | "animal"
  | "other";
export type EventShape = "pothole" | "bump" | "spike";
export type HazardStatus =
  | "candidate"
  | "confirmed"
  | "possibly_fixed"
  | "archived"
  | "expired"
  | "dismissed";

export interface IngestRequest {
  trip: {
    id: string;
    startedAt: string;
    vehicle: Vehicle;
    imuActive: boolean;
    cameraActive: boolean;
    mountShifts: number;
    pausedS: number;
  };
  events: IngestEvent[];
  passes: IngestPass[];
}

export interface SegmentCell {
  latIdx: number;
  lonIdx: number;
  distanceM: number;
  hazards: number;
  hardHits: number;
}

export interface SegmentRequest {
  tripId: string;
  cells: SegmentCell[];
}

export interface IngestEvent {
  clientId: string;
  kind: EventKind;
  category: "pothole" | "crack";
  recordedAt: string | number;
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
  shape?: EventShape;
  severityScore?: number;
  imuWindow?: number[];
  modelClass?: "pothole" | "crack" | null;
  modelConf?: number | null;
  hasPhoto: boolean;
}

export interface IngestPass {
  hazardId: number;
  passedAt: string;
  hit: boolean;
  imuActive: boolean;
  cameraActive: boolean;
}

export interface IngestResponse {
  accepted: number;
  duplicates: number;
  clustered: number;
  bumpsLogged: number;
  inFeatureZone: number;
  newCandidates: number;
  newlyConfirmed: number;
  merged: number;
  passes: number;
  photoUploads: { clientId: string; uploadUrl: string }[];
  results: { clientId: string; hazardId: number | null; outcome: string }[];
}

export interface HazardSummary {
  id: number;
  category: HazardCategory;
  status: "candidate" | "confirmed" | "possibly_fixed";
  severity: "low" | "medium" | "high" | null;
  lat: number;
  lon: number;
  heading: number | null;
  trips: number;
  devices: number;
  firstSeen: string;
  lastSeen: string;
  aiVerified: boolean;
  mine: boolean;
}

export interface HazardDetail extends HazardSummary {
  score: number;
  scoreParts: {
    model: number;
    crowd: number;
    shape: number;
    recency: number;
  };
  severityScore: number | null;
  photoUrl: string | null;
  confirmedAt: string | null;
  merges: { gone: number; mergedAt: string }[];
}

export type VoteType = "still_there" | "fixed" | "not_pothole";
