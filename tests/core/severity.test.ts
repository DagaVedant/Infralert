import { describe, expect, it } from "vitest";
import { alertsVehicle, commonSeverityScore, severityClass } from "../../packages/core/severity.js";

describe("severity", () => {
  it("classifies by the 0.8 and 1.5 thresholds", () => {
    expect(severityClass(0.79)).toBe("low");
    expect(severityClass(0.8)).toBe("medium");
    expect(severityClass(1.5)).toBe("high");
    expect(severityClass(null)).toBeNull();
  });

  it("scales a measured score by the vehicle's force factor", () => {
    expect(commonSeverityScore(1, "truck")).toBeCloseTo(1.3, 6);
    expect(commonSeverityScore(1, "sports")).toBeCloseTo(0.85, 6);
    expect(commonSeverityScore(1, null)).toBe(1);
  });

  it("alerts a motorcycle but not a truck for a severity between their levels", () => {
    expect(alertsVehicle("medium", "motorcycle")).toBe(true);
    expect(alertsVehicle("medium", "truck")).toBe(false);
  });
});
