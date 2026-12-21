import { LANES, PARAMS, VEHICLE_TYPES } from "./params.ts";
import type {
  EventKind,
  EventShape,
  HazardCategory,
  IngestEvent,
  IngestPass,
  IngestRequest,
  PhotoMeta,
  SegmentRequest,
  Vehicle,
  VoteType
} from "./api.ts";

export interface ValidationResult<T> {
  value?: T;
  error?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function rejectUnknown(
  value: Record<string, unknown>,
  allowed: readonly string[],
  prefix: string
): string | undefined {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  return unknown ? `${prefix}${unknown} is not allowed` : undefined;
}

function finiteNumber(
  value: unknown,
  min: number,
  max: number,
  label: string,
  nullable = false
): string | undefined {
  if (nullable && value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    return `${label} must be a number between ${min} and ${max}${nullable ? " or null" : ""}`;
  }
}

function validDate(value: unknown): value is string | number {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

/** A YYYY-MM-DD day that exists, so 2026-02-30 is refused before it reaches the database. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const eventKeys = [
  "clientId", "kind", "category", "recordedAt", "lat", "lon", "accuracyM",
  "projected", "heading", "speedKmh", "peakG", "troughG", "p2pG", "durationS",
  "gyroPeakDps", "shape", "severityScore", "imuWindow", "modelClass", "modelConf",
  "hasPhoto", "photo", "lane"
] as const;
const passKeys = ["hazardId", "passedAt", "hit", "imuActive", "cameraActive"] as const;

/**
 * Photo description sent with an event or report (spec 16.2, 20.1): JPEG or WebP,
 * at most 400 KB and 640 px on its longer side. The storage bucket enforces the
 * same size and type on the upload itself.
 */
export function validatePhotoMeta(value: unknown, label: string): ValidationResult<PhotoMeta> {
  if (!isRecord(value)) return { error: `${label}photo must be an object` };
  const unknownError = rejectUnknown(value, ["mimeType", "bytes", "widthPx", "heightPx"], `${label}photo.`);
  if (unknownError) return { error: unknownError };
  if (!(PARAMS.photo.mimeTypes as readonly string[]).includes(value.mimeType as string)) {
    return { error: `${label}photo.mimeType must be ${PARAMS.photo.mimeTypes.join(" or ")}` };
  }
  if (!Number.isSafeInteger(value.bytes) || (value.bytes as number) < 1 ||
      (value.bytes as number) > PARAMS.photo.maxBytes) {
    return { error: `${label}photo.bytes must be an integer between 1 and ${PARAMS.photo.maxBytes}` };
  }
  for (const field of ["widthPx", "heightPx"] as const) {
    if (!Number.isSafeInteger(value[field]) || (value[field] as number) < 1 ||
        (value[field] as number) > PARAMS.photo.maxPx) {
      return { error: `${label}photo.${field} must be an integer between 1 and ${PARAMS.photo.maxPx}` };
    }
  }
  return { value: value as unknown as PhotoMeta };
}

function validateEvent(value: unknown, index: number, now: number): ValidationResult<IngestEvent> {
  const label = `events[${index}]: `;
  if (!isRecord(value)) return { error: `${label}must be an object` };
  const unknownError = rejectUnknown(value, eventKeys, label);
  if (unknownError) return { error: unknownError };
  const stringEnums: Record<string, readonly string[]> = {
    kind: ["paired", "camera", "imu", "manual"],
    category: ["pothole", "crack"],
    shape: ["pothole", "bump", "spike"],
    modelClass: ["pothole", "crack"]
  };
  for (const [field, values] of Object.entries(stringEnums)) {
    if (field === "shape" && value.shape === undefined) continue;
    if (field === "modelClass" && (value.modelClass === null || value.modelClass === undefined)) continue;
    if (typeof value[field] !== "string" || !values.includes(value[field] as string)) {
      return { error: `${label}${field} must be ${values.join(" or ")}${field === "modelClass" ? " or null" : ""}` };
    }
  }
  if (!validUuid(value.clientId)) return { error: `${label}clientId must be a UUID` };
  if (!validDate(value.recordedAt)) return { error: `${label}recordedAt must be an ISO date or epoch milliseconds` };
  const recordedMs = typeof value.recordedAt === "number" ? value.recordedAt : Date.parse(value.recordedAt);
  if (recordedMs > now + PARAMS.eventFutureToleranceMs) {
    return { error: `${label}recordedAt must not be more than 5 minutes in the future` };
  }
  if (recordedMs < now - PARAMS.eventMaxAgeMs) {
    return { error: `${label}recordedAt must not be older than 90 days` };
  }
  for (const [field, min, max] of [
    ["lat", -90, 90], ["lon", -180, 180], ["accuracyM", 0, 10000],
    ["heading", 0, 360], ["speedKmh", 0, 200], ["peakG", -16, 16],
    ["troughG", -16, 16], ["p2pG", 0, 32], ["durationS", 0, 10],
    ["gyroPeakDps", 0, 4000], ["severityScore", 0, 100], ["modelConf", 0, 1]
  ] as const) {
    const optional = ["peakG", "troughG", "p2pG", "durationS", "gyroPeakDps",
      "severityScore", "modelConf"].includes(field);
    if (optional && value[field] === undefined) continue;
    const error = finiteNumber(value[field], min, max, field, field === "accuracyM" ||
      field === "heading" || field === "speedKmh" || field === "gyroPeakDps" ||
      field === "modelConf");
    if (error) return { error: `${label}${error}` };
  }
  if (typeof value.projected !== "boolean" || typeof value.hasPhoto !== "boolean") {
    return { error: `${label}projected and hasPhoto must be booleans` };
  }
  if (value.hasPhoto) {
    const photo = validatePhotoMeta(value.photo, label);
    if (photo.error) return { error: photo.error };
  } else if (value.photo !== undefined) {
    return { error: `${label}photo must be absent when hasPhoto is false` };
  }
  if (value.lane !== undefined && value.lane !== null &&
      !(LANES as readonly string[]).includes(value.lane as string)) {
    return { error: `${label}lane must be ${LANES.join(", ")} or null` };
  }

  const hasImu = value.kind === "paired" || value.kind === "imu";
  const hasModel = value.kind === "paired" || value.kind === "camera";
  const imuFields = ["peakG", "troughG", "p2pG", "durationS", "gyroPeakDps", "shape", "severityScore", "imuWindow"];
  if (hasImu) {
    for (const field of ["peakG", "troughG", "p2pG", "durationS", "shape", "imuWindow"]) {
      if (value[field] === undefined) return { error: `${label}${field} is required for ${value.kind} events` };
    }
    if (!Array.isArray(value.imuWindow) || value.imuWindow.length < 64 || value.imuWindow.length > 256) {
      return { error: `${label}imuWindow must contain 64 to 256 values` };
    }
    for (const sample of value.imuWindow) {
      const error = finiteNumber(sample, -16, 16, "imuWindow value");
      if (error) return { error: `${label}${error}` };
    }
  } else if (imuFields.some((field) => value[field] !== undefined)) {
    return { error: `${label}IMU fields must be absent for camera events` };
  }
  if (hasModel) {
    if (!Object.hasOwn(value, "modelClass") || !Object.hasOwn(value, "modelConf")) {
      return { error: `${label}modelClass and modelConf are required for ${value.kind} events` };
    }
  } else if (Object.hasOwn(value, "modelClass") || Object.hasOwn(value, "modelConf")) {
    return { error: `${label}model fields must be absent for IMU events` };
  }
  return { value: value as unknown as IngestEvent };
}

function validatePass(value: unknown, index: number, now: number): ValidationResult<IngestPass> {
  const label = `passes[${index}]: `;
  if (!isRecord(value)) return { error: `${label}must be an object` };
  const unknownError = rejectUnknown(value, passKeys, label);
  if (unknownError) return { error: unknownError };
  if (!Number.isSafeInteger(value.hazardId) || (value.hazardId as number) < 1) {
    return { error: `${label}hazardId must be a positive integer` };
  }
  if (!validDate(value.passedAt) || typeof value.passedAt !== "string") {
    return { error: `${label}passedAt must be an ISO date` };
  }
  const passedMs = Date.parse(value.passedAt);
  if (passedMs > now + PARAMS.eventFutureToleranceMs) {
    return { error: `${label}passedAt must not be more than 5 minutes in the future` };
  }
  if (passedMs < now - PARAMS.eventMaxAgeMs) {
    return { error: `${label}passedAt must not be older than 90 days` };
  }
  if (![value.hit, value.imuActive, value.cameraActive].every((item) => typeof item === "boolean")) {
    return { error: `${label}hit, imuActive and cameraActive must be booleans` };
  }
  return { value: value as unknown as IngestPass };
}

export function validateIngestRequest(input: unknown, now = Date.now()): ValidationResult<IngestRequest> {
  if (!isRecord(input)) return { error: "body must be an object" };
  const rootError = rejectUnknown(input, ["trip", "events", "passes"], "");
  if (rootError) return { error: rootError };
  if (!isRecord(input.trip)) return { error: "trip must be an object" };
  const trip = input.trip;
  const tripError = rejectUnknown(
    trip,
    ["id", "startedAt", "vehicle", "vehicleType", "imuActive", "cameraActive", "mountShifts", "pausedS"],
    "trip."
  );
  if (tripError) return { error: tripError };
  if (typeof trip.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(trip.id)) {
    return { error: "trip.id must match ^[A-Za-z0-9_-]{1,64}$" };
  }
  if (!validDate(trip.startedAt) || typeof trip.startedAt !== "string") {
    return { error: "trip.startedAt must be an ISO date" };
  }
  if (!["car", "bike", "walk", "bench"].includes(trip.vehicle as string)) {
    return { error: "trip.vehicle must be car, bike, walk or bench" };
  }
  if (trip.vehicleType !== undefined && trip.vehicleType !== null &&
      !(VEHICLE_TYPES as readonly string[]).includes(trip.vehicleType as string)) {
    return { error: `trip.vehicleType must be ${VEHICLE_TYPES.join(", ")} or null` };
  }
  if (typeof trip.imuActive !== "boolean" || typeof trip.cameraActive !== "boolean") {
    return { error: "trip.imuActive and trip.cameraActive must be booleans" };
  }
  for (const field of ["mountShifts", "pausedS"] as const) {
    if (!Number.isSafeInteger(trip[field]) || (trip[field] as number) < 0) {
      return { error: `trip.${field} must be a non-negative integer` };
    }
  }
  if (!Array.isArray(input.events) || input.events.length > PARAMS.eventBatchMax) {
    return { error: `events must contain 0 to ${PARAMS.eventBatchMax} items` };
  }
  if (!Array.isArray(input.passes) || input.passes.length > PARAMS.passBatchMax) {
    return { error: `passes must contain 0 to ${PARAMS.passBatchMax} items` };
  }
  // a drive with no hits still says which hazards it passed (spec 11.7)
  if (input.events.length === 0 && input.passes.length === 0) {
    return { error: "events or passes must contain at least 1 item" };
  }
  const events: IngestEvent[] = [];
  for (let i = 0; i < input.events.length; i++) {
    const result = validateEvent(input.events[i], i, now);
    if (result.error) return { error: result.error };
    events.push(result.value!);
  }
  const passes: IngestPass[] = [];
  for (let i = 0; i < input.passes.length; i++) {
    const result = validatePass(input.passes[i], i, now);
    if (result.error) return { error: result.error };
    passes.push(result.value!);
  }
  return {
    value: {
      trip: trip as unknown as IngestRequest["trip"],
      events,
      passes
    }
  };
}

export function validateVote(input: unknown): ValidationResult<{ hazardId: number; vote: VoteType; reason?: string }> {
  if (!isRecord(input)) return { error: "body must be an object" };
  const unknownError = rejectUnknown(input, ["hazardId", "vote", "reason"], "");
  if (unknownError) return { error: unknownError };
  if (!Number.isSafeInteger(input.hazardId) || (input.hazardId as number) < 1) {
    return { error: "hazardId must be a positive integer" };
  }
  if (!["still_there", "fixed", "not_pothole"].includes(input.vote as string)) {
    return { error: "vote must be still_there, fixed or not_pothole" };
  }
  if (input.reason !== undefined && (typeof input.reason !== "string" || input.reason.length > 500)) {
    return { error: "reason must be plain text up to 500 characters" };
  }
  return { value: input as { hazardId: number; vote: VoteType; reason?: string } };
}

const SEGMENT_CELLS_MAX = 500;
const SEGMENT_DISTANCE_MAX_M = 1_000_000;
const SEGMENT_COUNT_MAX = 1000;

/** Per-cell road scores from one trip. Only these five fields may be sent: no positions, times or motion samples. */
export function validateSegmentRequest(input: unknown): ValidationResult<SegmentRequest> {
  if (!isRecord(input)) return { error: "body must be an object" };
  const unknownError = rejectUnknown(input, ["tripId", "cells"], "");
  if (unknownError) return { error: unknownError };
  if (typeof input.tripId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(input.tripId)) {
    return { error: "tripId must match ^[A-Za-z0-9_-]{1,64}$" };
  }
  if (!Array.isArray(input.cells) || input.cells.length < 1 || input.cells.length > SEGMENT_CELLS_MAX) {
    return { error: `cells must contain 1 to ${SEGMENT_CELLS_MAX} items` };
  }
  const seen = new Set<string>();
  const cells: SegmentRequest["cells"] = [];
  for (let i = 0; i < input.cells.length; i++) {
    const cell = input.cells[i];
    const label = `cells[${i}]: `;
    if (!isRecord(cell)) return { error: `${label}must be an object` };
    const cellError = rejectUnknown(cell, ["latIdx", "lonIdx", "distanceM", "hazards", "hardHits"], label);
    if (cellError) return { error: cellError };
    const ranges: [string, number, number][] = [
      ["latIdx", -9000, 9000], ["lonIdx", -18000, 18000],
      ["distanceM", 1, SEGMENT_DISTANCE_MAX_M], ["hazards", 0, SEGMENT_COUNT_MAX], ["hardHits", 0, SEGMENT_COUNT_MAX]
    ];
    for (const [field, min, max] of ranges) {
      const v = cell[field];
      if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) {
        return { error: `${label}${field} must be an integer from ${min} to ${max}` };
      }
    }
    if ((cell.hardHits as number) > (cell.hazards as number)) {
      return { error: `${label}hardHits must not be more than hazards` };
    }
    const key = `${cell.latIdx}:${cell.lonIdx}`;
    if (seen.has(key)) return { error: `${label}cell is listed twice` };
    seen.add(key);
    cells.push({
      latIdx: cell.latIdx as number,
      lonIdx: cell.lonIdx as number,
      distanceM: cell.distanceM as number,
      hazards: cell.hazards as number,
      hardHits: cell.hardHits as number
    });
  }
  return { value: { tripId: input.tripId, cells } };
}

export function isHazardCategory(value: unknown): value is HazardCategory {
  return ["pothole", "crack", "debris", "signal", "animal", "other"].includes(value as string);
}

export function isEventKind(value: unknown): value is EventKind {
  return ["paired", "camera", "imu"].includes(value as string);
}

export function isEventShape(value: unknown): value is EventShape {
  return ["pothole", "bump", "spike"].includes(value as string);
}

export function isVehicle(value: unknown): value is Vehicle {
  return ["car", "bike", "walk", "bench"].includes(value as string);
}
