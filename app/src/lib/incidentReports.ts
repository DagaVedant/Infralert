import type { EventShape, VehicleType } from '../data/types';
import { strings } from '../strings';

/**
 * Incident reports (spec 30.3). Made automatically after a hard hit and kept
 * only on this phone. They are a personal record, not proof and not a claim.
 */
export type IncidentLane = 'left' | 'middle' | 'right';

export type IncidentWeather = {
  summary: string;
  temperatureC: number | null;
  precipitationMm: number | null;
  windKmh: number | null;
};

export type IncidentHazardHistory = {
  hazardId: string;
  firstSeen: string;
  trips: number;
};

export type IncidentReport = {
  id: string;
  createdAt: string;
  tripId: string | null;
  lat: number | null;
  lon: number | null;
  accuracyM: number | null;
  lane: IncidentLane | null;
  speedKmh: number | null;
  vehicleType: VehicleType;
  peakG: number;
  troughG: number;
  shape: EventShape | null;
  /** small JPEG data URL taken from the drive camera */
  photo: string | null;
  /** filled in only after the user approves an external lookup */
  roadName?: string | null;
  weather?: IncidentWeather | null;
  hazardHistory?: IncidentHazardHistory | null;
  lookedUpAt?: string | null;
};

const KEY_PREFIX = 'infralert.incident.';

export const INCIDENTS_CHANGED = 'infralert:incidents-changed';

function notify(): void {
  try {
    window.dispatchEvent(new Event(INCIDENTS_CHANGED));
  } catch {
    // no window in tests or workers
  }
}

function isIncident(value: unknown): value is IncidentReport {
  if (typeof value !== 'object' || value === null) return false;
  const report = value as Partial<IncidentReport>;
  return (
    typeof report.id === 'string' &&
    typeof report.createdAt === 'string' &&
    typeof report.peakG === 'number' &&
    typeof report.vehicleType === 'string'
  );
}

export function newIncidentId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `incident-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function saveIncident(report: IncidentReport): void {
  const serialized = JSON.stringify(report);
  try {
    localStorage.setItem(`${KEY_PREFIX}${report.id}`, serialized);
  } catch {
    // the phone is out of space: keep the report without its photo
    localStorage.setItem(`${KEY_PREFIX}${report.id}`, JSON.stringify({ ...report, photo: null }));
  }
  notify();
}

export function getIncident(id: string): IncidentReport | null {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${id}`);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isIncident(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function listIncidents(): IncidentReport[] {
  const reports: IncidentReport[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key?.startsWith(KEY_PREFIX)) continue;
      const report = getIncident(key.slice(KEY_PREFIX.length));
      if (report) reports.push(report);
    }
  } catch {
    return [];
  }
  return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteIncident(id: string): void {
  try {
    localStorage.removeItem(`${KEY_PREFIX}${id}`);
  } finally {
    notify();
  }
}

export function clearIncidents(): void {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key?.startsWith(KEY_PREFIX)) keys.push(key);
  }
  for (const key of keys) localStorage.removeItem(key);
  notify();
}

/** Text for a field, with "unknown" for anything the phone could not tell. */
export function incidentValue<T>(value: T | null | undefined, format: (value: T) => string): string {
  return value === null || value === undefined ? strings.incident.unknown : format(value);
}
