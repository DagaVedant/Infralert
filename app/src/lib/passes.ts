import type { Hazard, HazardPass, Trip, TripEvent } from '../data/types';
import { bearingDeg, distanceToSegmentM, headingDiffDeg, type LatLon } from './geo';

/** Spec 11.7: a pass is within 15 m of a known hazard, on its side of the road, at 8 km/h or more. */
export const PASS_RADIUS_M = 15;
export const PASS_HEADING_DEG = 45;
export const PASS_MIN_SPEED_KMH = 8;
/** An event this close in time to the pass is a hit on that hazard. */
export const PASS_HIT_WINDOW_MS = 4_000;
/** Fixes further apart than this say nothing about the road between them. */
const MAX_FIX_GAP_MS = 5_000;

/** Works out on the phone which known hazards the drive went over. The track never leaves it. */
export class PassTracker {
  private last: (LatLon & { at: number }) | null = null;
  private closest = new Map<string, { distanceM: number; pass: HazardPass }>();

  update(here: LatLon, at: number, headingDeg: number | null, speedKmh: number | null, hazards: Hazard[]): void {
    const from = this.last && at - this.last.at <= MAX_FIX_GAP_MS ? this.last : { ...here, at };
    this.last = { ...here, at };
    if (speedKmh === null || speedKmh < PASS_MIN_SPEED_KMH) return;
    const heading = headingDeg ?? (from.at === at ? null : bearingDeg(from, here));
    if (heading === null) return;
    for (const hazard of hazards) {
      // only the camera and motion sensors can tell these two are gone
      if (hazard.category !== 'pothole' && hazard.category !== 'crack') continue;
      if (hazard.status !== 'confirmed' && hazard.status !== 'possibly_fixed') continue;
      const hazardId = Number(hazard.id);
      if (!Number.isSafeInteger(hazardId) || hazardId < 1) continue;
      if (hazard.heading !== null && headingDiffDeg(hazard.heading, heading) > PASS_HEADING_DEG) continue;
      // between two fixes, so a fast car does not jump over the spot
      const { distanceM, t } = distanceToSegmentM(hazard, from, here);
      if (distanceM > PASS_RADIUS_M || distanceM >= (this.closest.get(hazard.id)?.distanceM ?? Infinity)) continue;
      const passedAt = new Date(from.at + t * (at - from.at)).toISOString();
      this.closest.set(hazard.id, { distanceM, pass: { hazard_id: hazardId, passed_at: passedAt } });
    }
  }

  /** One pass per hazard for the whole trip, at the closest moment. */
  passes(): HazardPass[] {
    return [...this.closest.values()].map(({ pass }) => pass);
  }

  reset(): void {
    this.last = null;
    this.closest.clear();
  }
}

export type IngestPassBody = {
  hazardId: number;
  passedAt: string;
  hit: boolean;
  imuActive: boolean;
  cameraActive: boolean;
};

/** The passes to send. A pass next to an event the driver discarded is unclear, so it is left out. */
export function ingestPasses(trip: Trip, isKept: (event: TripEvent) => boolean): IngestPassBody[] {
  if (!trip.imu_active) return [];
  return (trip.hazard_passes ?? []).flatMap((pass) => {
    const at = Date.parse(pass.passed_at);
    const near = trip.events.filter((e) => Math.abs(Date.parse(e.recorded_at) - at) <= PASS_HIT_WINDOW_MS);
    const hit = near.some(isKept);
    if (near.length > 0 && !hit) return [];
    return [{
      hazardId: pass.hazard_id,
      // rounded down to the minute, so it is never in the future (spec 11.7)
      passedAt: new Date(Math.floor(at / 60_000) * 60_000).toISOString(),
      hit,
      imuActive: true,
      cameraActive: trip.camera_active,
    }];
  });
}
