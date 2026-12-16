import { describe, expect, it } from "vitest";
import { validateIngestRequest } from "./validate.js";

const validEvent = {
  clientId: "123e4567-e89b-42d3-a456-426614174000",
  kind: "paired",
  category: "pothole",
  recordedAt: "2025-01-01T00:00:00.000Z",
  lat: 40,
  lon: -74,
  accuracyM: 5,
  projected: false,
  heading: null,
  speedKmh: 30,
  peakG: 1,
  troughG: -1,
  p2pG: 2,
  durationS: 0.1,
  shape: "pothole",
  imuWindow: Array.from({ length: 64 }, (_, i) => Math.sin(i)),
  modelClass: "pothole",
  modelConf: 0.8,
  hasPhoto: false
};
const request = {
  trip: {
    id: "trip-1",
    startedAt: "2025-01-01T00:00:00.000Z",
    vehicle: "car",
    imuActive: true,
    cameraActive: true,
    mountShifts: 0,
    pausedS: 0
  },
  events: [validEvent],
  passes: []
};

describe("validateIngestRequest", () => {
  it("accepts a valid event batch", () => {
    expect(validateIngestRequest(request, Date.parse("2025-01-01T00:01:00Z")).error).toBeUndefined();
  });

  it("rejects an out-of-range value with its field path", () => {
    const invalid = structuredClone(request);
    invalid.events[0].speedKmh = 201;
    expect(validateIngestRequest(invalid, Date.parse("2025-01-01T00:01:00Z")).error)
      .toContain("events[0]: speedKmh");
  });

  it("rejects unknown fields before returning a request", () => {
    const invalid = structuredClone(request) as typeof request & { unexpected: boolean };
    invalid.unexpected = true;
    expect(validateIngestRequest(invalid).error).toBe("unexpected is not allowed");
  });

  it("accepts a motion only event without model fields", () => {
    const imu = structuredClone(request);
    imu.events[0].kind = "imu";
    delete (imu.events[0] as Partial<typeof validEvent>).modelClass;
    delete (imu.events[0] as Partial<typeof validEvent>).modelConf;
    expect(validateIngestRequest(imu, Date.parse("2025-01-01T00:01:00Z")).error).toBeUndefined();

    const missing = structuredClone(request);
    delete (missing.events[0] as Partial<typeof validEvent>).modelClass;
    expect(validateIngestRequest(missing, Date.parse("2025-01-01T00:01:00Z")).error)
      .toContain("modelClass and modelConf are required for paired events");
  });

  it("enforces the camera versus IMU field contract and rejects pass coordinates", () => {
    const camera = structuredClone(request);
    camera.events[0].kind = "camera";
    for (const field of ["peakG", "troughG", "p2pG", "durationS", "shape", "imuWindow"] as const) {
      delete camera.events[0][field];
    }
    expect(validateIngestRequest(camera, Date.parse("2025-01-01T00:01:00Z")).error).toBeUndefined();

    const invalid = structuredClone(request);
    invalid.passes = [{
      hazardId: 1,
      passedAt: "2025-01-01T00:00:00Z",
      hit: false,
      imuActive: true,
      cameraActive: true,
      lat: 40
    }] as typeof invalid.passes;
    expect(validateIngestRequest(invalid, Date.parse("2025-01-01T00:01:00Z")).error)
      .toContain("passes[0]: lat is not allowed");
  });
});
