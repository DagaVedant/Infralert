// Issue #81: shape matching on a busy hazard compares a capped number of windows.
import { describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../packages/core/dtw.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../packages/core/dtw.ts")>();
  return { ...real, dtwSimilarity: (a: number[], b: number[]) => { calls.count++; return real.dtwSimilarity(a, b); } };
});

const { summarizeHazard } = await import("../../packages/core/hazard.ts");
const { PARAMS } = await import("../../packages/core/params.ts");

describe("shape matching on a busy hazard", () => {
  it("compares only the newest windows", () => {
    const now = Date.now();
    const window = Array.from({ length: 64 }, (_, i) => Math.sin(i / 3));
    const events = Array.from({ length: 200 }, (_, i) => ({
      deviceId: `d${i}`, tripId: `t${i}`, kind: "imu" as const, shape: "pothole" as const,
      modelClass: null, modelConf: null, lowAccuracy: false,
      recordedAtMs: now - i * 1000, receivedAtMs: now - i * 1000, deviceCreatedAtMs: now - 1e10,
      severityScore: 1, vehicleType: null, imuWindow: window, lane: null, speedKmh: 30, cameraActive: true
    }));
    summarizeHazard({ id: 1, category: "pothole", status: "candidate", statusChangedAtMs: 0, events, passes: [] }, now);
    const n = PARAMS.dtwMaxWindows;
    // 200 windows would be 19,900 comparisons.
    expect(calls.count).toBe(n * (n - 1) / 2);
  });
});
