// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { formatDistance } from '../../../../app/src/lib/format';
import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../../../../app/src/lib/settings';

beforeEach(() => localStorage.clear());

describe('settings', () => {
  it('starts from the defaults and keeps changes', () => {
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    saveSettings({ spokenAlerts: false, distanceUnit: 'imperial', pocketMode: true });
    expect(getSettings()).toMatchObject({ spokenAlerts: false, distanceUnit: 'imperial', pocketMode: true });
  });

  it('ignores malformed pocket mode values when loading settings', () => {
    localStorage.setItem('infralert.settings', JSON.stringify({ pocketMode: 'yes' }));
    expect(getSettings().pocketMode).toBe(false);
  });

  it('clamps numbers and ignores bad values', () => {
    saveSettings({ mountHeightCm: 999, cameraFovDeg: 10, replayCapMb: 123 });
    expect(getSettings()).toMatchObject({ mountHeightCm: 250, cameraFovDeg: 40, replayCapMb: 200 });
    localStorage.setItem('infralert.settings', '{not json');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('formats distances in the chosen unit', () => {
    expect(formatDistance(100)).toBe('100 m');
    saveSettings({ distanceUnit: 'imperial' });
    expect(formatDistance(100)).toBe('330 ft');
  });
});
