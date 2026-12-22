import { describe, expect, it } from "vitest";
import { validateIngestRequest, validateSegmentRequest } from "../../packages/core/validate.js";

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

  it("accepts vehicleType on the trip and lane on an event", () => {
    const ok = structuredClone(request) as any;
    ok.trip.vehicleType = "truck";
    ok.events[0].lane = "left";
    expect(validateIngestRequest(ok, Date.parse("2025-01-01T00:01:00Z")).error).toBeUndefined();
    ok.trip.vehicleType = null;
    ok.events[0].lane = null;
    expect(validateIngestRequest(ok, Date.parse("2025-01-01T00:01:00Z")).error).toBeUndefined();
  });

  it("rejects an unknown vehicle type or lane", () => {
    const badType = structuredClone(request) as any;
    badType.trip.vehicleType = "bus";
    expect(validateIngestRequest(badType, Date.parse("2025-01-01T00:01:00Z")).error).toContain("trip.vehicleType");
    const badLane = structuredClone(request) as any;
    badLane.events[0].lane = "shoulder";
    expect(validateIngestRequest(badLane, Date.parse("2025-01-01T00:01:00Z")).error).toContain("events[0]: lane");
  });

  it("requires photo details when hasPhoto is true and checks size and type", () => {
    const now = Date.parse("2025-01-01T00:01:00Z");
    const withPhoto = structuredClone(request) as any;
    withPhoto.events[0].hasPhoto = true;
    expect(validateIngestRequest(withPhoto, now).error).toContain("photo must be an object");
    withPhoto.events[0].photo = { mimeType: "image/jpeg", bytes: 120000, widthPx: 640, heightPx: 480 };
    expect(validateIngestRequest(withPhoto, now).error).toBeUndefined();
    for (const [field, value] of [
      ["mimeType", "image/png"], ["bytes", 409601], ["widthPx", 641], ["heightPx", 0]
    ] as const) {
      const bad = structuredClone(withPhoto);
      bad.events[0].photo[field] = value;
      expect(validateIngestRequest(bad, now).error).toContain(`photo.${field}`);
    }
  });

  it("rejects photo details when hasPhoto is false", () => {
    const stray = structuredClone(request) as any;
    stray.events[0].photo = { mimeType: "image/jpeg", bytes: 1, widthPx: 1, heightPx: 1 };
    expect(validateIngestRequest(stray, Date.parse("2025-01-01T00:01:00Z")).error).toContain("photo must be absent");
  });
});

describe("validateSegmentRequest", () => {
  const cell = { latIdx: 4513, lonIdx: -7322, distanceM: 640, hazards: 3, hardHits: 1 };
  const body = (overrides: Record<string, unknown> = {}) => ({
    tripId: "trip-42_a",
    cells: [cell],
    ...overrides
  });

  it("accepts per-cell scores and returns only the five known fields", () => {
    const result = validateSegmentRequest(body({ cells: [{ ...cell }, { ...cell, latIdx: 4514 }] }));
    expect(result.error).toBeUndefined();
    expect(result.value?.cells).toHaveLength(2);
    expect(Object.keys(result.value!.cells[0]!).sort()).toEqual(["distanceM", "hardHits", "hazards", "latIdx", "lonIdx"]);
  });

  it("rejects position, time or motion fields", () => {
    expect(validateSegmentRequest(body({ points: [] })).error).toContain("points is not allowed");
    expect(validateSegmentRequest(body({ cells: [{ ...cell, imuWindow: [0] }] })).error)
      .toContain("imuWindow is not allowed");
  });

  it("rejects bad ids, empty lists, out of range values and duplicate cells", () => {
    expect(validateSegmentRequest(body({ tripId: "../x" })).error).toContain("tripId");
    expect(validateSegmentRequest(body({ cells: [] })).error).toContain("cells must contain");
    expect(validateSegmentRequest(body({ cells: [{ ...cell, distanceM: -1 }] })).error).toContain("distanceM");
    expect(validateSegmentRequest(body({ cells: [{ ...cell, lonIdx: 1.5 }] })).error).toContain("lonIdx");
    expect(validateSegmentRequest(body({ cells: [{ ...cell, hardHits: 4 }] })).error)
      .toContain("hardHits must not be more than hazards");
    expect(validateSegmentRequest(body({ cells: [cell, { ...cell }] })).error).toContain("listed twice");
  });
});
