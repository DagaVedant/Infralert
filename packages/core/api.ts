import type { Lane, VehicleType } from "./params.ts";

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
    /** Spec 30.2: the driver's vehicle profile, used to convert severity. */
    vehicleType?: VehicleType | null;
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
  /** Required when hasPhoto is true. */
  photo?: PhotoMeta;
  /** Spec 30.1: where the camera placed the hazard. */
  lane?: Lane | null;
}

export interface PhotoMeta {
  mimeType: "image/jpeg" | "image/webp";
  bytes: number;
  widthPx: number;
  heightPx: number;
}

export interface IngestPass {
  hazardId: number;
  passedAt: string;
  hit: boolean;
  imuActive: boolean;
  cameraActive: boolean;
}

export type VoteType = "still_there" | "fixed" | "not_pothole";
