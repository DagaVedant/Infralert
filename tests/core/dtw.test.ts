import { describe, expect, it } from "vitest";
import { dtwSimilarity, resampleByDistance } from "../../packages/core/dtw.js";

// A pothole as a function of distance (metres from the trigger): a drop, then a rebound.
const potholeAt = (x: number) =>
  -1.2 * Math.exp(-(((x + 0.35) / 0.3) ** 2)) + 1.0 * Math.exp(-(((x - 0.35) / 0.3) ** 2));
// A speed bump: a longer rise, then a drop.
const bumpAt = (x: number) =>
  0.9 * Math.exp(-(((x + 0.6) / 0.5) ** 2)) - 0.7 * Math.exp(-(((x - 0.6) / 0.5) ** 2));

// What the phone records: +-1 s at sampleHz while driving at a steady speed.
function recordWindow(profile: (x: number) => number, speedKmh: number, sampleHz = 60) {
  const n = 2 * sampleHz + 1;
  const metresPerSample = speedKmh / 3.6 / sampleHz;
  const dev = Array.from({ length: n }, (_, i) => profile((i - sampleHz) * metresPerSample));
  return { dev, speed: Array(n).fill(speedKmh) as number[] };
}

function onDistanceGrid(profile: (x: number) => number, speedKmh: number) {
  const { dev, speed } = recordWindow(profile, speedKmh);
  return resampleByDistance(dev, speed, 60)!;
}

describe("dtwSimilarity", () => {
  it("scores identical traces 1.0", () => {
    const trace = onDistanceGrid(potholeAt, 30);
    expect(dtwSimilarity(trace, trace)).toBeCloseTo(1, 10);
  });

  it("returns zero for a flat window", () => {
    expect(dtwSimilarity(Array(64).fill(0), Array(64).fill(1))).toBe(0);
  });

  it("keeps shape comparison independent of scale and offset", () => {
    const trace = onDistanceGrid(potholeAt, 30);
    const scaled = trace.map((sample) => sample * 3 + 12);
    expect(dtwSimilarity(trace, scaled)).toBeCloseTo(1, 8);
  });

  it("matches the same hole hit at 20 and at 50 km/h (>= 0.9)", () => {
    expect(dtwSimilarity(onDistanceGrid(potholeAt, 20), onDistanceGrid(potholeAt, 50)))
      .toBeGreaterThanOrEqual(0.9);
  });

  it("still matches a repeated hit with sensor noise (>= 0.7)", () => {
    const clean = onDistanceGrid(potholeAt, 30);
    const noisy = clean.map((value, i) => value + 0.08 * Math.sin(i * 2.3));
    expect(dtwSimilarity(clean, noisy)).toBeGreaterThanOrEqual(0.7);
  });

  it("does not match a pothole and a speed bump (< 0.5)", () => {
    expect(dtwSimilarity(onDistanceGrid(potholeAt, 30), onDistanceGrid(bumpAt, 30)))
      .toBeLessThan(0.5);
  });

  it("lines up 20 and 50 km/h better with the distance resampling than without", () => {
    const withTime = dtwSimilarity(recordWindow(potholeAt, 20).dev, recordWindow(potholeAt, 50).dev);
    const withDistance = dtwSimilarity(onDistanceGrid(potholeAt, 20), onDistanceGrid(potholeAt, 50));
    expect(withDistance).toBeGreaterThan(withTime);
  });
});

describe("resampleByDistance", () => {
  it("puts the trigger in the middle of a +-3 m grid", () => {
    const grid = onDistanceGrid((x) => x, 36); // dev equals distance, 10 m/s
    expect(grid).toHaveLength(64);
    expect(grid[0]).toBeCloseTo(-3, 6);
    expect(grid[63]).toBeCloseTo(3, 6);
  });

  it("holds the edge value when the window covers less than 3 m", () => {
    const grid = onDistanceGrid((x) => x, 7.2); // 2 m/s: only +-2 m recorded
    expect(grid[0]).toBeCloseTo(-2, 6);
    expect(grid[63]).toBeCloseTo(2, 6);
  });

  it("returns undefined when the vehicle did not move", () => {
    expect(resampleByDistance([0, 1, 0], [0, 0, 0], 60)).toBeUndefined();
  });
});
