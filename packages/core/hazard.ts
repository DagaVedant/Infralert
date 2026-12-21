import { distanceWindow, dtwSimilarity } from "./dtw.ts";
import { agreedLane } from "./lane.ts";
import { PARAMS, type Lane, type VehicleType } from "./params.ts";
import { calculateScore, type ScoreResult } from "./score.ts";
import { commonSeverityScore, severityClass, type Severity } from "./severity.ts";
import type { HazardCategory, HazardStatus } from "./api.ts";

// Everything the server knows about one hazard, as returned by the SQL function
// hazard_evidence(). Events from blocked devices are already left out.
export interface EvidenceEvent {
  deviceId: string;
  tripId: string;
  kind: "paired" | "camera" | "imu" | "manual";
  shape: "pothole" | "bump" | "spike" | null;
  modelClass: "pothole" | "crack" | null;
  modelConf: number | null;
  lowAccuracy: boolean;
  recordedAtMs: number;
  receivedAtMs: number;
  deviceCreatedAtMs: number;
  severityScore: number | null;
  vehicleType: VehicleType | null;
  imuWindow: number[] | null;
  speedKmh: number | null;
  /** The camera was on for this event's trip. */
  cameraActive: boolean;
  lane: Lane | null;
}

export interface EvidencePass {
  deviceId: string;
  tripId: string;
  passedAtMs: number;
  hit: boolean;
  imuActive: boolean;
  cameraActive: boolean;
}

export interface HazardEvidence {
  id: number;
  category: HazardCategory;
  status: HazardStatus;
  statusChangedAtMs: number;
  events: EvidenceEvent[];
  passes: EvidencePass[];
}

export interface HazardSummary {
  trips: number;
  devices: number;
  weightedTrips: number;
  severityScore: number | null;
  severity: Severity | null;
  lane: Lane | null;
  laneDevices: number;
  aiVerified: boolean;
  score: ScoreResult;
  /** The status the hazard should have now (may equal the current one). */
  status: HazardStatus;
  statusNote: string | null;
  /** Reopening a possibly-fixed hazard clears its pass history (Bus `reopen`). */
  clearPasses: boolean;
}

/** A hit that counts as a confirming trip (spec 11.2). */
export function isQualifyingHit(event: EvidenceEvent, category: HazardCategory): boolean {
  if (event.kind === "manual") return true;
  if (category === "pothole") {
    return event.kind === "paired" || (event.kind === "imu" && event.shape === "pothole");
  }
  if (category === "crack") {
    return (event.kind === "camera" || event.kind === "paired") &&
      event.modelClass === "crack" && (event.modelConf ?? 0) >= PARAMS.modelConfidenceGate;
  }
  return false;
}

type TripRef = { deviceId: string | number; tripId: string };

/**
 * Issue #179: one detection must not pass the camera gate for good. The camera has to
 * agree on enough devices, and on a minimum share of the trips that had it on.
 */
export function cameraAgrees(detections: readonly TripRef[], cameraTrips: readonly TripRef[]): boolean {
  const key = (trip: TripRef) => `${trip.deviceId}\u0000${trip.tripId}`;
  const agreed = new Set(detections.map(key));
  const all = new Set([...cameraTrips, ...detections].map(key));
  return new Set(detections.map((d) => d.deviceId)).size >= PARAMS.cameraMinDevices &&
    agreed.size / all.size >= PARAMS.cameraMinShare;
}

/** Half weight in T: camera-only, manual, low GPS accuracy, or a device under 24 h old. */
function hitWeight(event: EvidenceEvent, nowMs: number): number {
  const young = nowMs - event.deviceCreatedAtMs < PARAMS.youngDeviceAgeMs;
  return event.kind === "camera" || event.kind === "manual" || event.lowAccuracy || young ? 0.5 : 1;
}

/** Passes from trips whose sensors could feel this hazard (IMU; for cracks also the camera), newest first. */
function eligiblePasses(passes: readonly EvidencePass[], category: HazardCategory): EvidencePass[] {
  return passes
    .filter((pass) => pass.imuActive && (category !== "crack" || pass.cameraActive))
    .sort((a, b) => b.passedAtMs - a.passedAtMs || Number(b.hit) - Number(a.hit));
}

/**
 * Spec 11.7: the last 5 eligible passes (one per trip) all had no hit, and came from
 * 5 different devices, so one phone driving past again and again cannot mark a
 * hazard fixed by itself (issue #72).
 */
export function hasCleanPasses(passes: readonly EvidencePass[], category: HazardCategory): boolean {
  const counted = eligiblePasses(passes, category).slice(0, PARAMS.cleanPassesToPossiblyFixed);
  return counted.length === PARAMS.cleanPassesToPossiblyFixed &&
    counted.every((pass) => !pass.hit) &&
    new Set(counted.map((pass) => pass.deviceId)).size === PARAMS.cleanPassesToPossiblyFixed;
}

/** The newest eligible pass felt the hazard: a later drive says it is still there. */
export function newestPassHit(passes: readonly EvidencePass[], category: HazardCategory): boolean {
  return eligiblePasses(passes, category)[0]?.hit ?? false;
}

/**
 * Decide a hazard's numbers and status from its evidence.
 * `allowDemotion`: after a device's data is deleted or a device is blocked, a confirmed
 * hazard that no longer passes the gates goes back to candidate (spec 16.5). New
 * uploads never demote, so a hazard does not flip-flop as its recency term ages.
 */
export function summarizeHazard(
  evidence: HazardEvidence,
  nowMs: number,
  options: { allowDemotion?: boolean } = {}
): HazardSummary {
  const category = evidence.category;
  const windowStart = nowMs - PARAMS.matchMaxAgeMs;
  const recent = evidence.events.filter((event) => event.recordedAtMs >= windowStart);
  const qualifying = recent.filter((event) => isQualifyingHit(event, category));

  // Distinct trips: one phone hitting the spot twice in one trip counts once.
  // `trips` and `devices` (spec 11.2) count confirming trips only. The crowd term's
  // T (spec 9.4, 11.5) also counts camera-only pothole trips, at half weight.
  const tripKey = (event: EvidenceEvent) => `${event.deviceId}\u0000${event.tripId}`;
  const confirmingTrips = new Set(qualifying.map(tripKey));
  const trips = confirmingTrips.size;
  const devices = new Set(qualifying.map((event) => event.deviceId)).size;
  const crowdHits = recent.filter((event) => isQualifyingHit(event, category) ||
    (category === "pothole" && event.kind === "camera" && event.modelClass === "pothole"));
  const tripWeights = new Map<string, number>();
  for (const event of crowdHits) {
    const weight = hitWeight(event, nowMs);
    tripWeights.set(tripKey(event), Math.max(weight, tripWeights.get(tripKey(event)) ?? 0));
  }
  const weightedTrips = [...tripWeights.values()].reduce((sum, weight) => sum + weight, 0);

  const potholeShaped = recent.filter((event) =>
    (event.kind === "paired" || event.kind === "imu") && event.shape === "pothole");
  const potholeShapeDevices = new Set(potholeShaped.map((event) => event.deviceId)).size;

  // Model term: highest recent detection confidence of this hazard's class. A pothole
  // also needs the camera to agree often enough; a crack's shape term already measures that.
  const detections = recent.filter((event) =>
    event.modelClass === category && (event.modelConf ?? 0) >= PARAMS.modelConfidenceGate);
  const cameraTrips = [
    // a voice mark is a person speaking up, not a trip where the camera stayed silent
    ...recent.filter((event) => event.cameraActive && event.kind !== "manual"),
    ...evidence.passes.filter((pass) => pass.cameraActive && pass.passedAtMs >= windowStart)
  ];
  const hasClassDetection = category === "pothole"
    ? cameraAgrees(detections, cameraTrips)
    : detections.length > 0;
  const model = hasClassDetection ? Math.max(...detections.map((event) => event.modelConf!)) : 0;

  let shape = 0;
  if (category === "pothole") {
    // 0.6 x mean pairwise DTW similarity + 0.4 x share of IMU hits that are pothole-shaped.
    const windows = potholeShaped
      .filter((event) => !!event.imuWindow && !!event.speedKmh)
      .sort((a, b) => b.recordedAtMs - a.recordedAtMs)
      .slice(0, PARAMS.dtwMaxWindows)
      .flatMap((event) => {
        const onDistance = distanceWindow(event.imuWindow!, event.speedKmh);
        return onDistance ? [onDistance] : [];
      });
    let pairSum = 0;
    let pairs = 0;
    for (let i = 0; i < windows.length; i++) {
      for (let j = i + 1; j < windows.length; j++) {
        pairSum += dtwSimilarity(windows[i], windows[j]);
        pairs++;
      }
    }
    const imuHits = evidence.events.filter((event) => event.kind === "paired" || event.kind === "imu");
    const share = imuHits.length ? imuHits.filter((event) => event.shape === "pothole").length / imuHits.length : 0;
    shape = 0.6 * (pairs ? pairSum / pairs : 0) + 0.4 * share;
  } else if (category === "crack") {
    // Share of camera-on passes where the model also saw a crack on that trip.
    const cameraPasses = evidence.passes.filter((pass) => pass.cameraActive);
    const sawCrack = cameraPasses.filter((pass) => evidence.events.some((event) =>
      event.deviceId === pass.deviceId && event.tripId === pass.tripId &&
      event.modelClass === "crack" && (event.modelConf ?? 0) >= PARAMS.modelConfidenceGate));
    shape = cameraPasses.length ? sawCrack.length / cameraPasses.length : 0;
  }

  const newestHitMs = Math.max(...evidence.events.map((event) => event.recordedAtMs));
  const score = calculateScore({
    model,
    weightedTrips,
    shape,
    newestHitAgeMs: Number.isFinite(newestHitMs) ? Math.max(0, nowMs - newestHitMs) : Infinity,
    hasClassDetection,
    distinctDevices: devices,
    potholeShapeDevices,
    category: category === "crack" ? "crack" : "pothole"
  });

  // Severity: mean common (vehicle-adjusted) score over pothole-shaped hits.
  // Null while the hazard only has spikes: shown as "severity unknown".
  const severities = evidence.events
    .filter((event) => event.shape === "pothole" && event.severityScore !== null)
    .map((event) => commonSeverityScore(event.severityScore!, event.vehicleType));
  const severityScore = severities.length
    ? Math.min(100, severities.reduce((sum, value) => sum + value, 0) / severities.length)
    : null;

  const lane = agreedLane(evidence.events.map((event) => ({ deviceId: event.deviceId, lane: event.lane })));

  // Status machine (spec 11.6). Only pothole and crack hazards are decided here;
  // the community categories follow the manual-report rule in SQL.
  let status = evidence.status;
  let statusNote: string | null = null;
  let clearPasses = false;
  if (category === "pothole" || category === "crack") {
    const newQualifyingHit = qualifying.some((event) => event.receivedAtMs > evidence.statusChangedAtMs);
    if (status === "candidate" && score.confirmed) {
      status = "confirmed";
    } else if (status === "possibly_fixed" && (newQualifyingHit || newestPassHit(evidence.passes, category))) {
      status = "confirmed";
      clearPasses = true;
    } else if (status === "confirmed" && hasCleanPasses(evidence.passes, category)) {
      status = "possibly_fixed";
      statusNote = "clean_passes";
    } else if (status === "confirmed" && options.allowDemotion && !score.confirmed) {
      status = "candidate";
      statusNote = "evidence_removed";
    }
  }

  return {
    trips,
    devices,
    weightedTrips,
    severityScore,
    severity: severityClass(severityScore),
    lane: lane.lane,
    laneDevices: lane.devices,
    aiVerified: hasClassDetection,
    score,
    status,
    statusNote,
    clearPasses
  };
}
