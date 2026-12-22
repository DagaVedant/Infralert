// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ageConfirmedAt, applySynced, confirmAge, forgetAccountSync, localSnapshot } from '../../../../app/src/lib/accountSync';
import { getSettings, saveSettings } from '../../../../app/src/lib/settings';
import { getVehicleType, setVehicleType } from '../../../../app/src/lib/vehicleProfile';

beforeEach(() => localStorage.clear());

describe('settings that follow a signed-in account (issue #9)', () => {
  it('sends the vehicle type, settings and age confirmation', () => {
    setVehicleType('suv');
    saveSettings({ spokenAlerts: false });
    confirmAge(new Date('2026-12-19T12:00:00Z'));
    expect(localSnapshot()).toMatchObject({
      vehicleType: 'suv',
      settings: { spokenAlerts: false },
      ageConfirmedAt: '2026-12-19T12:00:00.000Z',
    });
  });

  it('puts an account’s settings on a new phone and ignores unknown values', () => {
    applySynced({
      vehicleType: 'truck',
      settings: { distanceUnit: 'imperial', mountHeightCm: 9999, unknown: true },
      ageConfirmedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(getVehicleType()).toBe('truck');
    expect(getSettings().distanceUnit).toBe('imperial');
    expect(getSettings().mountHeightCm).toBe(250);
    expect(ageConfirmedAt()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('keeps this phone’s vehicle when the account has none', () => {
    setVehicleType('bike');
    applySynced({ vehicleType: 'spaceship', settings: {}, ageConfirmedAt: null });
    expect(getVehicleType()).toBe('bike');
  });

  it('forgets the age confirmation after sign-out', () => {
    confirmAge();
    forgetAccountSync();
    expect(ageConfirmedAt()).toBeNull();
  });
});
