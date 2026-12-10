import { describe, expect, it } from "vitest";
import { dtwSimilarity } from "./dtw.js";

describe("dtwSimilarity", () => {
  it("scores identical non-flat traces as identical", () => {
    const trace = Array.from({ length: 64 }, (_, i) => Math.sin(i / 7));
    expect(dtwSimilarity(trace, trace)).toBeCloseTo(1, 10);
  });

  it("returns zero for a flat window", () => {
    expect(dtwSimilarity(Array(64).fill(0), Array(64).fill(1))).toBe(0);
  });

  it("keeps shape comparison independent of scale and offset", () => {
    const trace = Array.from({ length: 64 }, (_, i) => Math.sin(i / 7));
    const scaled = trace.map((sample) => sample * 3 + 12);
    expect(dtwSimilarity(trace, scaled)).toBeCloseTo(1, 8);
  });
});
