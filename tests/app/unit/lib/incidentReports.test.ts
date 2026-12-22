// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hazard } from '../../../../app/src/data/types';
import { lookUpIncidentDetails, nearestHazardHistory } from '../../../../app/src/lib/incidentLookup';
import {
  clearIncidents,
  deleteIncident,
  getIncident,
  incidentValue,
  listIncidents,
  saveIncident,
  type IncidentReport,
} from '../../../../app/src/lib/incidentReports';
import { roadNameFrom } from '../../../../app/src/lib/photon';
import { pickHour, weatherUrl } from '../../../../app/src/lib/weather';

function report(overrides: Partial<IncidentReport> = {}): IncidentReport {
  return {
    id: 'r1',
    createdAt: '2026-12-10T14:20:00.000Z',
    tripId: 't1',
    lat: 40.0001,
    lon: -75.0001,
    accuracyM: 6,
    lane: null,
    speedKmh: 42,
    vehicleType: 'sedan',
    peakG: 2.4,
    troughG: -0.8,
    shape: 'pothole',
    photo: null,
    ...overrides,
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('incident reports on the phone', () => {
  it('saves, lists newest first and deletes', () => {
    saveIncident(report());
    saveIncident(report({ id: 'r2', createdAt: '2026-12-11T09:00:00.000Z' }));
    expect(listIncidents().map((r) => r.id)).toEqual(['r2', 'r1']);
    deleteIncident('r2');
    expect(getIncident('r2')).toBeNull();
    clearIncidents();
    expect(listIncidents()).toEqual([]);
  });

  it('says unknown for missing fields', () => {
    expect(incidentValue(null, String)).toBe('unknown');
    expect(incidentValue(undefined, String)).toBe('unknown');
    expect(incidentValue('right', (lane) => `${lane} lane`)).toBe('right lane');
  });

  it('keeps the report without its photo when storage is full', () => {
    const original = Storage.prototype.setItem;
    let calls = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      calls += 1;
      if (calls === 1) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    });
    saveIncident(report({ photo: 'data:image/jpeg;base64,AAAA' }));
    expect(getIncident('r1')?.photo).toBeNull();
  });
});

describe('incident lookups', () => {
  it('does not send coordinates to lookup services without explicit consent', async () => {
    saveIncident(report());
    const fetch = vi.spyOn(globalThis, 'fetch');

    await expect(lookUpIncidentDetails('r1', null)).resolves.toMatchObject({ id: 'r1' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('finds a confirmed hazard at the same spot', () => {
    const hazard = {
      id: '7', lat: 40.0002, lon: -75.0001, status: 'confirmed', first_seen: '2026-11-01T00:00:00Z', trips: 4,
    } as Hazard;
    const far = { ...hazard, id: '8', lat: 40.01 } as Hazard;
    const pending = { ...hazard, id: '9', status: 'candidate' } as Hazard;
    expect(nearestHazardHistory(report(), [far, pending, hazard])).toEqual({
      hazardId: '7', firstSeen: '2026-11-01T00:00:00Z', trips: 4,
    });
    expect(nearestHazardHistory(report({ lat: null, lon: null }), [hazard])).toBeNull();
  });

  it('reads the road name from Photon', () => {
    expect(roadNameFrom({ street: 'Main Street', city: 'Springfield' })).toBe('Main Street, Springfield');
    expect(roadNameFrom({ name: 'Elm Avenue', type: 'street' })).toBe('Elm Avenue');
    expect(roadNameFrom(undefined)).toBeNull();
  });

  it('picks the weather for the hour of the hit', () => {
    const when = new Date('2026-12-10T14:20:00Z');
    const body = {
      hourly: {
        time: ['2026-12-10T13:00', '2026-12-10T14:00'],
        temperature_2m: [3, 4.4],
        precipitation: [0, 1.2],
        weather_code: [3, 61],
        wind_speed_10m: [10, 12],
      },
    };
    expect(pickHour(body, when)).toEqual({ summary: 'Light rain', temperatureC: 4.4, precipitationMm: 1.2, windKmh: 12 });
    expect(weatherUrl(40, -75, when, new Date('2026-12-16T00:00:00Z'))).toContain('api.open-meteo.com/v1/forecast');
    expect(weatherUrl(40, -75, when, new Date('2027-06-01T00:00:00Z'))).toContain('archive-api.open-meteo.com');
  });
});
