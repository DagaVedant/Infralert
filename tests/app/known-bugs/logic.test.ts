// @vitest-environment jsdom
// Bugs in alerts, navigation, dates and search that need no screen to show.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertsVehicle } from '../../../packages/core/severity.ts';
import { search, tokens } from '../../../app/src/lib/assistant';
import { formatRelativeDate, localDay } from '../../../app/src/lib/format';
import { formatRouteDistance } from '../../../app/src/lib/navigation/format';
import { TurnPrompter } from '../../../app/src/lib/navigation/guidance';
import { saveSettings } from '../../../app/src/lib/settings';
import { shouldAlert } from '../../../app/src/lib/vehicleProfile';
import { bug } from './bug';

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('hazard alerts', () => {
  // debris, signals and animals never have a severity, so the phone never warns about them
  it('B5: warns about a confirmed hazard of unknown severity, as the shared rule says', () => {
    expect(alertsVehicle(null, 'sedan')).toBe(true);
    expect(shouldAlert(null, 'sedan')).toBe(true);
  });
});

describe('turn prompts', () => {
  const next = {
    index: 1, distanceM: 30,
    maneuver: { type: 10, instruction: 'Turn right.', verbal: 'Turn right.', streetNames: [], beginIndex: 1, lengthM: 1, timeS: 1 },
  };

  it('B8: a turn first seen 30 m away is spoken once, not three times', () => {
    const prompter = new TurnPrompter();
    const prompts = [30, 28, 26, 24].map((distanceM) => prompter.check({ ...next, distanceM })).filter(Boolean);
    expect(prompts).toHaveLength(1);
  });
});

describe('units', () => {
  it('B10: route distances use miles or feet when Imperial is chosen', () => {
    saveSettings({ distanceUnit: 'imperial' });
    expect(formatRouteDistance(5000)).toMatch(/mi|ft/);
  });
});

describe('dates', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it('B19: a plain date shows as that day west of Greenwich', () => {
    process.env.TZ = 'America/New_York';
    expect(new Date('2026-07-01T00:00:00Z').getHours()).toBe(20); // the time zone took effect
    expect(formatRelativeDate('2026-10-05', new Date('2026-12-20T12:00:00Z'))).toMatch(/\b5\b/);
  });

  it('uses the day here, not the day in Greenwich', () => {
    process.env.TZ = 'America/New_York';
    expect(localDay(new Date('2026-12-21T02:00:00Z'))).toBe('2026-12-20');
  });

  it('B19: relative dates follow the app language, not the browser language', () => {
    saveSettings({ language: 'es' });
    expect(formatRelativeDate('2026-12-17T12:00:00Z', new Date('2026-12-20T12:00:00Z'))).toMatch(/hace/);
  });
});

describe('Ask the app in Spanish', () => {
  it('splits English into words', () => expect(tokens('confirmed potholes')).toEqual(['confirmed', 'potholes']));
  it('B17: keeps accented words whole', () => {
    expect(tokens('señal dañada vibración')).toEqual(['señal', 'dañada', 'vibración']);
  });
  it('B17: ignores Spanish filler words', () => {
    expect(tokens('dónde están los baches')).not.toContain('los');
  });
  it('finds accented words typed without accents', () => {
    const doc = { text: 'Señal dañada en la calle', sourceLabel: '', simulated: false, fromCache: false };
    expect(search('senal danada', [doc])).toHaveLength(1);
  });
});
