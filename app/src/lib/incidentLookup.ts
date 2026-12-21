import type { Hazard } from '../data/types';
import { backendConfigured, fetchHazards } from './backend';
import { haversineM } from './geo';
import { getIncident, saveIncident, type IncidentHazardHistory, type IncidentReport } from './incidentReports';
import { reverseRoadName } from './photon';
import { weatherAt } from './weather';

/** Hazards this close count as the same spot as the incident. */
const SAME_SPOT_M = 25;

export function nearestHazardHistory(
  report: Pick<IncidentReport, 'lat' | 'lon'>,
  hazards: Hazard[],
): IncidentHazardHistory | null {
  if (report.lat === null || report.lon === null) return null;
  const here = { lat: report.lat, lon: report.lon };
  let best: { hazard: Hazard; distance: number } | null = null;
  for (const hazard of hazards) {
    if (hazard.status !== 'confirmed' && hazard.status !== 'possibly_fixed') continue;
    const distance = haversineM(here, hazard);
    if (distance <= SAME_SPOT_M && (!best || distance < best.distance)) best = { hazard, distance };
  }
  return best
    ? { hazardId: best.hazard.id, firstSeen: best.hazard.first_seen, trips: best.hazard.trips }
    : null;
}

export type IncidentLookupConsent = {
  sendLocationToLookupServices: true;
};

/** Looks up incident details only after the user agrees to send its coordinates. */
export async function lookUpIncidentDetails(
  id: string,
  consent: IncidentLookupConsent | null,
  signal?: AbortSignal,
): Promise<IncidentReport | null> {
  const report = getIncident(id);
  if (!report) return null;
  if (!consent?.sendLocationToLookupServices || report.lookedUpAt || report.lat === null || report.lon === null) {
    return report;
  }

  const [road, weather, hazards] = await Promise.allSettled([
    reverseRoadName(report.lat, report.lon, signal),
    weatherAt(report.lat, report.lon, report.createdAt, signal),
    backendConfigured ? fetchHazards() : Promise.resolve([] as Hazard[]),
  ]);
  if (signal?.aborted) return report;

  const allFailed = road.status === 'rejected' && weather.status === 'rejected';
  const updated: IncidentReport = {
    ...report,
    roadName: road.status === 'fulfilled' ? road.value : null,
    weather: weather.status === 'fulfilled' ? weather.value : null,
    hazardHistory: hazards.status === 'fulfilled' ? nearestHazardHistory(report, hazards.value) : null,
    // a failed lookup can be tried again the next time the report is opened
    lookedUpAt: allFailed ? null : new Date().toISOString(),
  };
  saveIncident(updated);
  if (allFailed) throw new Error('Road name and weather could not be looked up.');
  return updated;
}
