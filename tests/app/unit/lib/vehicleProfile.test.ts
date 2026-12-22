// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  commonSeverityScore,
  getVehicleType,
  hasChosenVehicle,
  setVehicleType,
  severityForScore,
  shouldAlert,
  shouldCreateIncidentReport,
} from '../../../../app/src/lib/vehicleProfile';

beforeEach(() => localStorage.clear());

describe('vehicle profile', () => {
  it('defaults to a sedan until the user picks one', () => {
    expect(hasChosenVehicle()).toBe(false);
    expect(getVehicleType()).toBe('sedan');
    setVehicleType('motorcycle');
    expect(hasChosenVehicle()).toBe(true);
    expect(getVehicleType()).toBe('motorcycle');
  });

  it('ignores a stored value that is not a vehicle type', () => {
    localStorage.setItem('infralert.vehicle.type', 'tank');
    expect(getVehicleType()).toBe('sedan');
  });

  it('converts a measured score with the reporter force factor', () => {
    expect(commonSeverityScore(1, 'truck')).toBeCloseTo(1.3);
    expect(commonSeverityScore(1, 'sports')).toBeCloseTo(0.85);
    expect(severityForScore(commonSeverityScore(1.2, 'truck'))).toBe('high');
    expect(severityForScore(commonSeverityScore(1.2, 'sedan'))).toBe('medium');
  });

  it('alerts a motorcycle and stays silent for a truck on a medium hazard', () => {
    expect(shouldAlert('medium', 'motorcycle')).toBe(true);
    expect(shouldAlert('medium', 'truck')).toBe(false);
    expect(shouldAlert('high', 'truck')).toBe(true);
    expect(shouldAlert('low', 'sedan')).toBe(false);
    // debris, signals and animals have no severity, but they are confirmed
    expect(shouldAlert(null, 'truck')).toBe(true);
  });

  it('uses each vehicle report threshold', () => {
    expect(shouldCreateIncidentReport(1.65, 'motorcycle')).toBe(true);
    expect(shouldCreateIncidentReport(1.65, 'sedan')).toBe(false);
    expect(shouldCreateIncidentReport(2.6, 'truck')).toBe(true);
    expect(shouldCreateIncidentReport(Number.NaN, 'truck')).toBe(false);
  });
});
