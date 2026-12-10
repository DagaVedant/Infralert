import { createPrng } from '../../lib/prng';
import type { DemoRoutePoint } from '../../data/mock';
import type { HazardStatus, Severity } from '../../data/types';

export type SimHazard = {
  id: string;
  title: string;
  category: 'pothole' | 'crack' | 'debris';
  severity: Severity;
  status: HazardStatus;
  score: number;
  lat: number;
  lon: number;
  trips: number;
};

export type SimVehicle = {
  id: number;
  progress: number;
  speedKmh: number;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function pointOnRoute(
  route: DemoRoutePoint[],
  progress: number,
): DemoRoutePoint {
  if (route.length === 0) return { lat: 0, lon: 0 };
  if (route.length === 1) return route[0]!;
  const clamped = ((progress % 1) + 1) % 1;
  const scaled = clamped * (route.length - 1);
  const i = Math.floor(scaled);
  const frac = scaled - i;
  const a = route[i]!;
  const b = route[Math.min(i + 1, route.length - 1)]!;
  return {
    lat: lerp(a.lat, b.lat, frac),
    lon: lerp(a.lon, b.lon, frac),
  };
}

export function seedSimulation(
  seed: number,
  vehicleCount: number,
  route: DemoRoutePoint[],
): { vehicles: SimVehicle[]; hazards: SimHazard[] } {
  const rand = createPrng(seed);
  const vehicles: SimVehicle[] = Array.from({ length: vehicleCount }, (_, i) => ({
    id: i + 1,
    progress: (i / Math.max(1, vehicleCount)) % 1,
    speedKmh: 15 + rand() * 30,
  }));

  const hazards: SimHazard[] = [];
  const count = Math.max(2, Math.floor(route.length * 0.35));
  for (let i = 0; i < count; i++) {
    const p = pointOnRoute(route, (i + 0.5) / count + (rand() - 0.5) * 0.05);
    const roll = rand();
    const category: SimHazard['category'] =
      roll < 0.55 ? 'pothole' : roll < 0.8 ? 'crack' : 'debris';
    const sevRoll = rand();
    const severity: Severity = sevRoll < 0.35 ? 'low' : sevRoll < 0.75 ? 'medium' : 'high';
    hazards.push({
      id: `sim-h${i + 1}`,
      title:
        category === 'pothole'
          ? `Simulated pothole ${i + 1}`
          : category === 'crack'
            ? `Simulated crack ${i + 1}`
            : `Simulated debris ${i + 1}`,
      category,
      severity,
      status: 'candidate',
      score: 0.15 + rand() * 0.2,
      lat: p.lat,
      lon: p.lon,
      trips: 0,
    });
  }

  // One speed-bump style spot near mid-route
  const bump = pointOnRoute(route, 0.5);
  hazards.push({
    id: 'sim-bump',
    title: 'Simulated speed bump',
    category: 'debris',
    severity: 'medium',
    status: 'candidate',
    score: 0.2,
    lat: bump.lat,
    lon: bump.lon,
    trips: 0,
  });

  return { vehicles, hazards };
}

/** Advance hazard scores from simulated trip passes. Deterministic for a given seed + step. */
export function advanceHazards(
  hazards: SimHazard[],
  seed: number,
  step: number,
): SimHazard[] {
  const rand = createPrng(seed + step * 9973);
  return hazards.map((h, i) => {
    const hit = rand() > 0.35;
    if (!hit) return h;
    const trips = h.trips + 1;
    let score = Math.min(1, h.score + 0.08 + rand() * 0.06);
    let status: HazardStatus = h.status;

    if (h.category === 'debris' && h.id === 'sim-bump') {
      // bumps never confirm as potholes
      status = 'candidate';
      score = Math.min(0.45, score);
    } else if (score >= 0.7 && trips >= 3) {
      status = 'confirmed';
    } else if (status === 'confirmed' && step > 40 + i * 3 && rand() > 0.7) {
      // repair path: possibly fixed after clean passes
      status = 'possibly_fixed';
      score = Math.max(0.4, score - 0.05);
    } else if (trips < 3) {
      status = 'candidate';
    }

    return { ...h, trips, score: Number(score.toFixed(3)), status };
  });
}
