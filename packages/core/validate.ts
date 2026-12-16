import { PARAMS } from "./params.ts";
import type {
  EventKind,
  EventShape,
  HazardCategory,
  IngestEvent,
  IngestPass,
  IngestRequest,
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

function validUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const eventKeys = [
  "clientId", "kind", "category", "recordedAt", "lat", "lon", "accuracyM",
  "projected", "heading", "speedKmh", "peakG", "troughG", "p2pG", "durationS",
  "gyroPeakDps", "shape", "severityScore", "imuWindow", "modelClass", "modelConf",
  "hasPhoto"
] as const;
const passKeys = ["hazardId", "passedAt", "hit", "imuActive", "cameraActive"] as const;

function validateEvent(value: unknown, index: number, now: number): ValidationResult<IngestEvent> {
  const label = `events[${index}]: `;
  if (!isRecord(value)) return { error: `${label}must be an object` };
  const unknownError = rejectUnknown(value, eventKeys, label);
  if (unknownError) return { error: unknownError };
  const stringEnums: Record<string, readonly string[]> = {
    kind: ["paired", "camera", "imu"],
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
    ["id", "startedAt", "vehicle", "imuActive", "cameraActive", "mountShifts", "pausedS"],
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
  if (typeof trip.imuActive !== "boolean" || typeof trip.cameraActive !== "boolean") {
    return { error: "trip.imuActive and trip.cameraActive must be booleans" };
  }
  for (const field of ["mountShifts", "pausedS"] as const) {
    if (!Number.isSafeInteger(trip[field]) || (trip[field] as number) < 0) {
      return { error: `trip.${field} must be a non-negative integer` };
    }
  }
  if (!Array.isArray(input.events) || input.events.length < PARAMS.eventBatchMin ||
      input.events.length > PARAMS.eventBatchMax) {
    return { error: `events must contain ${PARAMS.eventBatchMin} to ${PARAMS.eventBatchMax} items` };
  }
  if (!Array.isArray(input.passes) || input.passes.length > PARAMS.passBatchMax) {
    return { error: `passes must contain 0 to ${PARAMS.passBatchMax} items` };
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
