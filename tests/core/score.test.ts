import { describe, expect, it } from "vitest";
import { calculateScore } from "../../packages/core/score.js";

const day = 24 * 60 * 60 * 1000;

describe("calculateScore", () => {
  it.each([
    ["A", 0.82, 3, 0.78, 0, 0.781],
    ["B", 0.55, 2, 0.70, 0, 0.593],
    ["C", 0, 3, 0.20, 0, 0.308],
    ["D", 0.90, 2, 0.85, 0, 0.771],
    ["E", 0.82, 3, 0.78, 7 * day + 0.8 * (23 * day), 0.701]
  ])("%s matches the worked score", (_name, model, trips, shape, age, expected) => {
    const result = calculateScore({
      model: Number(model),
      weightedTrips: Number(trips),
      shape: Number(shape),
      newestHitAgeMs: Number(age),
      hasClassDetection: true,
      distinctDevices: 2,
      potholeShapeDevices: 2,
      category: "pothole"
    });
    expect(result.score).toBeCloseTo(Number(expected), 3);
  });

  it("applies every confirmation gate independently", () => {
    const input = {
      model: 0.9,
      weightedTrips: 3,
      shape: 1,
      newestHitAgeMs: 0,
      hasClassDetection: true,
      distinctDevices: 2,
      potholeShapeDevices: 2,
      category: "pothole" as const
    };
    expect(calculateScore({ ...input, hasClassDetection: false }).confirmed).toBe(false);
    expect(calculateScore({ ...input, distinctDevices: 1 }).confirmed).toBe(false);
    expect(calculateScore({ ...input, potholeShapeDevices: 1 }).confirmed).toBe(false);
    expect(calculateScore({ ...input, model: 0.2, weightedTrips: 1, shape: 0.2 }).confirmed).toBe(false);
  });
});
