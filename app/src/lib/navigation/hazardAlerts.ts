import type { Hazard, VehicleType } from '../../data/types';
import { bearingDeg, haversineM, headingDiffDeg, type LatLon } from '../geo';
import { shouldAlert } from '../vehicleProfile';

/** Section 14: 100 m range, +-30 deg cone, same side of the road, re-arm after 200 m, 5 km/h minimum. */
export const ALERT_RANGE_M = 100;
export const ALERT_CONE_DEG = 30;
export const SAME_SIDE_DEG = 45;
export const REARM_M = 200;
export const MIN_ALERT_SPEED_KMH = 5;

export type HazardAlert = { hazard: Hazard; distanceM: number };

export class HazardAlerter {
  private alerted = new Set<string>();

  check(
    position: LatLon,
    headingDeg: number | null,
    speedKmh: number | null,
    hazards: Hazard[],
    vehicle: VehicleType,
  ): HazardAlert[] {
    const alerts: HazardAlert[] = [];
    for (const hazard of hazards) {
      const distanceM = haversineM(position, hazard);
      if (this.alerted.has(hazard.id)) {
        if (distanceM > REARM_M) this.alerted.delete(hazard.id);
        continue;
      }
      if (hazard.status !== 'confirmed') continue;
      if (headingDeg === null || speedKmh === null || speedKmh < MIN_ALERT_SPEED_KMH) continue;
      if (distanceM > ALERT_RANGE_M || !shouldAlert(hazard.severity, vehicle)) continue;
      if (headingDiffDeg(bearingDeg(position, hazard), headingDeg) > ALERT_CONE_DEG) continue;
      if (hazard.heading !== null && headingDiffDeg(hazard.heading, headingDeg) > SAME_SIDE_DEG) continue;
      this.alerted.add(hazard.id);
      alerts.push({ hazard, distanceM });
    }
    return alerts.sort((a, b) => a.distanceM - b.distanceM);
  }

  reset(): void {
    this.alerted.clear();
  }
}
