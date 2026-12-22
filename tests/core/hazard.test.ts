import { describe, expect, it } from "vitest";
import { hasCleanPasses, summarizeHazard, type EvidenceEvent, type EvidencePass, type HazardEvidence } from "../../packages/core/hazard.ts";

const now = Date.UTC(2026, 11, 13, 12);
const day = 24 * 60 * 60 * 1000;
// A pothole window on the distance grid: drop then rebound.
const window = Array.from({ length: 64 }, (_, i) => {
  const x = -3 + (6 * i) / 63;
  return -1.2 * Math.exp(-(((x + 0.35) / 0.3) ** 2)) + Math.exp(-(((x - 0.35) / 0.3) ** 2));
});

function hit(device: string, overrides: Partial<EvidenceEvent> = {}): EvidenceEvent {
  return {
    deviceId: device, tripId: `${device}-trip`, kind: "paired", shape: "pothole",
    modelClass: "pothole", modelConf: 0.82, lowAccuracy: false,
    recordedAtMs: now - day, receivedAtMs: now - day, deviceCreatedAtMs: now - 30 * day,
    severityScore: 1.0, vehicleType: null, imuWindow: window, lane: null,
    // 3 m/s for 2 s is exactly the 6 m grid the window is drawn on
    speedKmh: 10.8, cameraActive: true, ...overrides
  };
}

function pass(device: string, minutesAgo: number, wasHit: boolean, overrides: Partial<EvidencePass> = {}): EvidencePass {
  return {
    deviceId: device, tripId: `${device}-pass-${minutesAgo}`, passedAtMs: now - minutesAgo * 60_000,
    hit: wasHit, imuActive: true, cameraActive: true, ...overrides
  };
}

function hazard(events: EvidenceEvent[], overrides: Partial<HazardEvidence> = {}): HazardEvidence {
  return { id: 1, category: "pothole", status: "candidate", statusChangedAtMs: now - 10 * day, events, passes: [], ...overrides };
}

describe("summarizeHazard: confirmation", () => {
  it("confirms a clear pothole felt and seen on 3 trips from 3 devices", () => {
    const summary = summarizeHazard(hazard([hit("a"), hit("b"), hit("c")]), now);
    expect(summary.trips).toBe(3);
    expect(summary.devices).toBe(3);
    expect(summary.score.confirmed).toBe(true);
    expect(summary.status).toBe("confirmed");
  });

  it("never confirms a rock: spikes only, no camera detection", () => {
    const rocks = ["a", "b", "c"].map((d) => hit(d, { kind: "imu", shape: "spike", modelClass: null, modelConf: null }));
    const summary = summarizeHazard(hazard(rocks), now);
    expect(summary.trips).toBe(0);
    expect(summary.status).toBe("candidate");
    expect(summary.severity).toBeNull();
  });

  it("needs pothole-shaped hits from 2 devices, even when the camera is sure", () => {
    const camera = ["a", "b"].map((d) => hit(d, { kind: "camera", shape: null, imuWindow: null, modelConf: 0.95 }));
    const summary = summarizeHazard(hazard([...camera, hit("c")]), now);
    expect(summary.score.gates.potholeShapeDevices).toBe(false);
    expect(summary.status).toBe("candidate");
  });

  it("counts one phone hitting the same spot twice in one trip once", () => {
    const summary = summarizeHazard(hazard([hit("a"), hit("a", { recordedAtMs: now - day + 5000 })]), now);
    expect(summary.trips).toBe(1);
    expect(summary.weightedTrips).toBe(1);
  });

  it("gives half weight to low accuracy, camera-only and young devices", () => {
    const summary = summarizeHazard(hazard([
      hit("a", { lowAccuracy: true }),
      hit("b", { kind: "camera", shape: null, imuWindow: null }),
      hit("c", { deviceCreatedAtMs: now - 2 * 60 * 60 * 1000 })
    ]), now);
    expect(summary.weightedTrips).toBe(1.5);
  });

  it("ignores hits and camera detections older than 30 days", () => {
    const old = [hit("a"), hit("b"), hit("c")].map((e) => ({ ...e, recordedAtMs: now - 40 * day }));
    const summary = summarizeHazard(hazard(old), now);
    expect(summary.trips).toBe(0);
    expect(summary.score.parts.model).toBe(0);
    expect(summary.status).toBe("candidate");
  });
});

describe("summarizeHazard: possibly fixed and reopening", () => {
  const confirmed = (passes: EvidencePass[]) => hazard([hit("a"), hit("b"), hit("c")], { status: "confirmed", passes });

  it("marks a confirmed hazard possibly fixed after 5 clean passes", () => {
    const passes = [1, 2, 3, 4, 5].map((m) => pass(`p${m}`, m, false));
    const summary = summarizeHazard(confirmed(passes), now);
    expect(summary.status).toBe("possibly_fixed");
    expect(summary.statusNote).toBe("clean_passes");
  });

  it("stays confirmed with only 4 clean passes, or a hit among the last 5", () => {
    expect(summarizeHazard(confirmed([1, 2, 3, 4].map((m) => pass(`p${m}`, m, false))), now).status).toBe("confirmed");
    const mixed = [1, 2, 3, 4, 5].map((m) => pass(`p${m}`, m, m === 3));
    expect(summarizeHazard(confirmed(mixed), now).status).toBe("confirmed");
  });

  it("does not count passes with the motion sensor off", () => {
    const passes = [1, 2, 3, 4, 5].map((m) => pass(`p${m}`, m, false, { imuActive: m !== 2 }));
    expect(hasCleanPasses(passes, "pothole")).toBe(false);
  });

  it("needs the 5 clean passes to come from 5 different devices", () => {
    const sameDevice = [1, 2, 3, 4, 5].map((m) => pass("p1", m, false));
    expect(hasCleanPasses(sameDevice, "pothole")).toBe(false);
    expect(summarizeHazard(confirmed(sameDevice), now).status).toBe("confirmed");
  });

  it("reopens a possibly fixed hazard when a later pass feels it", () => {
    const passes = [...[2, 3, 4, 5, 6].map((m) => pass(`p${m}`, m, false)), pass("q", 1, true)];
    const summary = summarizeHazard(confirmed(passes), now);
    expect(summary.status).toBe("confirmed");
    const reopened = summarizeHazard({ ...confirmed(passes), status: "possibly_fixed" }, now);
    expect(reopened.status).toBe("confirmed");
    expect(reopened.clearPasses).toBe(true);
  });

  it("only uses the newest 5 passes", () => {
    const passes = [1, 2, 3, 4, 5].map((m) => pass(`p${m}`, m, false));
    passes.push(pass("old", 600, true));
    expect(hasCleanPasses(passes, "pothole")).toBe(true);
  });

  it("reopens a possibly fixed hazard on a new qualifying hit and clears its passes", () => {
    const changed = now - 2 * day;
    const evidence = hazard([hit("a"), hit("b"), hit("c"), hit("d", { recordedAtMs: now - 60_000, receivedAtMs: now - 60_000 })],
      { status: "possibly_fixed", statusChangedAtMs: changed });
    const summary = summarizeHazard(evidence, now);
    expect(summary.status).toBe("confirmed");
    expect(summary.clearPasses).toBe(true);
  });

  it("does not reopen on a spike, or on hits that arrived before it was marked", () => {
    const changed = now - 12 * 60 * 60 * 1000;
    const spike = hit("d", { kind: "imu", shape: "spike", modelClass: null, modelConf: null, receivedAtMs: now });
    const summary = summarizeHazard(hazard([hit("a"), hit("b"), hit("c"), spike],
      { status: "possibly_fixed", statusChangedAtMs: changed }), now);
    expect(summary.status).toBe("possibly_fixed");
  });
});

describe("summarizeHazard: demotion after deleted evidence", () => {
  const evidence = hazard([hit("a")], { status: "confirmed" });
  it("keeps a confirmed hazard on ordinary uploads", () => {
    expect(summarizeHazard(evidence, now).status).toBe("confirmed");
  });
  it("drops it back to candidate when evidence was deleted", () => {
    const summary = summarizeHazard(evidence, now, { allowDemotion: true });
    expect(summary.status).toBe("candidate");
    expect(summary.statusNote).toBe("evidence_removed");
  });
});

describe("summarizeHazard: severity and lane", () => {
  it("converts each hit with the reporter's force factor before averaging", () => {
    const summary = summarizeHazard(hazard([
      hit("a", { severityScore: 1.0, vehicleType: "truck" }),
      hit("b", { severityScore: 1.0, vehicleType: "sedan" })
    ]), now);
    expect(summary.severityScore).toBeCloseTo(1.15, 6);
    expect(summary.severity).toBe("medium");
  });

  it("returns the lane only when 2 devices agree and are a majority", () => {
    const agreed = summarizeHazard(hazard([hit("a", { lane: "right" }), hit("b", { lane: "right" }), hit("c", { lane: "left" })]), now);
    expect(agreed.lane).toBe("right");
    const split = summarizeHazard(hazard([hit("a", { lane: "right" }), hit("b", { lane: "right" }), hit("c", { lane: "left" }), hit("d", { lane: "left" })]), now);
    expect(split.lane).toBeNull();
  });
});

describe("summarizeHazard: cracks", () => {
  it("uses the share of camera-on passes that also saw the crack as its shape term", () => {
    const crack = (d: string) => hit(d, { kind: "camera", shape: null, imuWindow: null, modelClass: "crack", modelConf: 0.7, tripId: `${d}-trip` });
    const passes = [
      pass("a", 5, true, { tripId: "a-trip" }), pass("b", 4, true, { tripId: "b-trip" }),
      pass("x", 3, false), pass("y", 2, false)
    ];
    const summary = summarizeHazard(hazard([crack("a"), crack("b")], { category: "crack", passes }), now);
    expect(summary.score.parts.shape).toBeCloseTo(0.5, 6);
    expect(summary.trips).toBe(2);
  });
});

describe("summarizeHazard: speed and camera share", () => {
  // the same hole, 2 s of samples around it, at the given speed
  const jolt = (speedKmh: number) => Array.from({ length: 128 }, (_, i) => {
    const x = (speedKmh / 3.6) * (2 * i / 127 - 1);
    return -1.2 * Math.exp(-(((x + 0.35) / 0.3) ** 2)) + Math.exp(-(((x - 0.35) / 0.3) ** 2));
  });

  it("matches one hole driven at 25 and 50 km/h (#178)", () => {
    const events = [25, 50].map((speedKmh, i) => hit(`d${i}`, { speedKmh, imuWindow: jolt(speedKmh) }));
    // 0.6 x similarity + 0.4 x pothole share, which is 1 here
    expect(summarizeHazard(hazard(events), now).score.parts.shape).toBeGreaterThan(0.85);
  });

  // a sunken manhole: every trip feels it, the camera is fooled only on some
  const manhole = (trips: number, fooled: number) => hazard(Array.from({ length: trips }, (_, i) =>
    hit(`m${i}`, i < fooled ? {} : { kind: "imu", modelClass: null, modelConf: null })));

  it("needs the camera to agree on several trips and a share of them (#179)", () => {
    expect(summarizeHazard(manhole(5, 1), now).status).toBe("candidate");
    expect(summarizeHazard(manhole(20, 3), now).status).toBe("candidate");
    expect(summarizeHazard(manhole(20, 4), now).status).toBe("confirmed");
    expect(summarizeHazard(manhole(5, 3), now).status).toBe("confirmed");
  });

  it("does not count trips with the camera off against the share", () => {
    const evidence = manhole(3, 3);
    for (let i = 0; i < 30; i++) {
      evidence.events.push(hit(`off${i}`, { kind: "imu", modelClass: null, modelConf: null, cameraActive: false }));
    }
    expect(summarizeHazard(evidence, now).status).toBe("confirmed");
  });
});
