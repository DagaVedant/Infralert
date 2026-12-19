import type { Severity, VehicleType } from '../data/types';

export type { VehicleType };

/**
 * Vehicle profile (spec 30.2). The numbers below are starting guesses and are
 * untuned: there are no real drive recordings to fit them to yet.
 */
export type VehicleProfile = {
  type: VehicleType;
  /** common severity = measured severity x forceFactor */
  forceFactor: number;
  /** lowest hazard severity this vehicle is warned about */
  alertsFrom: Severity;
  /** peak g over 1 g that creates an incident report */
  reportFromG: number;
  /** route weight multiplier for potholes, so bikes avoid them harder */
  potholeWeight: number;
};

export const VEHICLE_TYPES: readonly VehicleType[] = ['sedan', 'sports', 'suv', 'truck', 'motorcycle', 'bike'];

export const VEHICLE_PROFILES: Record<VehicleType, VehicleProfile> = {
  sedan: { type: 'sedan', forceFactor: 1.0, alertsFrom: 'medium', reportFromG: 2.0, potholeWeight: 1 },
  sports: { type: 'sports', forceFactor: 0.85, alertsFrom: 'low', reportFromG: 1.7, potholeWeight: 1 },
  suv: { type: 'suv', forceFactor: 1.15, alertsFrom: 'medium', reportFromG: 2.3, potholeWeight: 1 },
  truck: { type: 'truck', forceFactor: 1.3, alertsFrom: 'high', reportFromG: 2.6, potholeWeight: 1 },
  motorcycle: { type: 'motorcycle', forceFactor: 0.9, alertsFrom: 'low', reportFromG: 1.6, potholeWeight: 1 },
  bike: { type: 'bike', forceFactor: 0.8, alertsFrom: 'low', reportFromG: 1.4, potholeWeight: 2 },
};

export const DEFAULT_VEHICLE: VehicleType = 'sedan';

/** Same thresholds as the detector (spec 8.1): >= 0.8 medium, >= 1.5 high. */
export const SEVERITY_MEDIUM = 0.8;
export const SEVERITY_HIGH = 1.5;

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2 };

const STORAGE_KEY = 'infralert.vehicle.type';
/** Fired after the vehicle type changes, so a signed-in account can sync it (issue #9). */
export const VEHICLE_CHANGED = 'infralert:vehicle-changed';

export function isVehicleType(value: unknown): value is VehicleType {
  return typeof value === 'string' && (VEHICLE_TYPES as readonly string[]).includes(value);
}

export function getVehicleType(): VehicleType {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isVehicleType(stored) ? stored : DEFAULT_VEHICLE;
  } catch {
    return DEFAULT_VEHICLE;
  }
}

export function hasChosenVehicle(): boolean {
  try {
    return isVehicleType(localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

export function setVehicleType(type: VehicleType): void {
  try {
    localStorage.setItem(STORAGE_KEY, type);
  } catch {
    // ignore quota / private mode, the default profile is used instead
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(VEHICLE_CHANGED));
}

export function getVehicleProfile(type: VehicleType = getVehicleType()): VehicleProfile {
  return VEHICLE_PROFILES[type];
}

/** A severity score measured in this vehicle, converted to the shared scale. */
export function commonSeverityScore(measured: number, reporter: VehicleType): number {
  return measured * VEHICLE_PROFILES[reporter].forceFactor;
}

export function severityForScore(score: number): Severity {
  if (score >= SEVERITY_HIGH) return 'high';
  if (score >= SEVERITY_MEDIUM) return 'medium';
  return 'low';
}

/** Whether a hazard of this common severity should alert this driver. */
export function shouldAlert(hazardSeverity: Severity | null, viewer: VehicleType): boolean {
  if (hazardSeverity === null) return false;
  return SEVERITY_RANK[hazardSeverity] >= SEVERITY_RANK[VEHICLE_PROFILES[viewer].alertsFrom];
}

/** Whether a hit of this peak (g over 1 g) is hard enough for an incident report. */
export function shouldCreateIncidentReport(peakOver1g: number, vehicle: VehicleType): boolean {
  return Number.isFinite(peakOver1g) && peakOver1g >= VEHICLE_PROFILES[vehicle].reportFromG;
}

/** Severity weight used to rank routes (spec 30.4), scaled for the viewer. */
export function hazardWeight(hazardSeverity: Severity | null, viewer: VehicleType): number {
  const base = hazardSeverity === 'high' ? 3 : hazardSeverity === 'medium' ? 2 : 1;
  return shouldAlert(hazardSeverity, viewer) ? base : base * 0.5;
}
