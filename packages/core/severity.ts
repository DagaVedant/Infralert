import { PARAMS, VEHICLE_PROFILES, type VehicleType } from "./params.ts";

export type Severity = "low" | "medium" | "high";
const ORDER: Record<Severity, number> = { low: 0, medium: 1, high: 2 };

/** Low / medium / high from a speed-normalized severity score (spec 8.3). */
export function severityClass(score: number | null): Severity | null {
  if (score === null || !Number.isFinite(score)) return null;
  if (score >= PARAMS.severityHigh) return "high";
  if (score >= PARAMS.severityMedium) return "medium";
  return "low";
}

/**
 * Common severity (spec 30.2): a measured score times the reporter's force factor.
 * Trips without a vehicle type count as a sedan (factor 1).
 */
export function commonSeverityScore(measured: number, vehicleType: VehicleType | null): number {
  return measured * (vehicleType ? VEHICLE_PROFILES[vehicleType].forceFactor : 1);
}

/** Should this vehicle be alerted about a hazard of this common severity? */
export function alertsVehicle(severity: Severity | null, vehicleType: VehicleType): boolean {
  if (severity === null) return true; // severity unknown: alert, the hazard is confirmed
  return ORDER[severity] >= ORDER[VEHICLE_PROFILES[vehicleType].alertsFrom];
}
