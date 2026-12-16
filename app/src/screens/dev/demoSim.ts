import type { HazardStatus, Severity } from '../../data/types';
import { hazardSeverity, type CrowdSim } from '../../lib/sim/crowdSim';

/** A hazard as the crowd demo map and list show it. */
export type SimHazard = {
  id: string;
  title: string;
  category: 'pothole' | 'crack';
  severity: Severity;
  status: HazardStatus;
  score: number;
  lat: number;
  lon: number;
  trips: number;
};

export function toSimHazards(sim: CrowdSim): SimHazard[] {
  return sim.hazards.map((h) => ({
    id: `sim-h${h.id}`,
    title: `Simulated ${h.category} #${h.id}`,
    category: h.category,
    severity: hazardSeverity(h),
    status: h.status,
    score: Number(h.score.toFixed(3)),
    lat: h.lat,
    lon: h.lon,
    trips: h.trips,
  }));
}
