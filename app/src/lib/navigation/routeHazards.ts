import type { Hazard, VehicleType } from '../../data/types';
import { bearingDeg, distanceToSegmentM, headingDiffDeg } from '../geo';
import { hazardWeight, VEHICLE_PROFILES } from '../vehicleProfile';
import type { Route } from './valhalla';

/** A hazard this close to the route line counts as on the route. */
export const ON_ROUTE_M = 20;
/** Opposite-direction hazards (spec 10) are left out when the heading is known. */
const HEADING_TOLERANCE_DEG = 45;

export type RouteHazard = {
  hazard: Hazard;
  /** distance from the route start to the hazard, metres */
  alongM: number;
};

export type RouteSummary = {
  route: Route;
  hazards: RouteHazard[];
  /** severity-weighted hazard total for the driver's vehicle */
  hazardScore: number;
};

export function hazardsOnRoute(route: Route, hazards: Hazard[]): RouteHazard[] {
  const found: RouteHazard[] = [];
  for (const hazard of hazards) {
    if (hazard.status !== 'confirmed') continue;
    let best: { distanceM: number; alongM: number; segment: number } | null = null;
    for (let i = 1; i < route.points.length; i += 1) {
      const a = route.points[i - 1]!;
      const b = route.points[i]!;
      const { distanceM, t } = distanceToSegmentM(hazard, a, b);
      if (distanceM <= ON_ROUTE_M && (!best || distanceM < best.distanceM)) {
        const segmentM = route.cumulativeM[i]! - route.cumulativeM[i - 1]!;
        best = { distanceM, alongM: route.cumulativeM[i - 1]! + t * segmentM, segment: i };
      }
    }
    if (!best) continue;
    if (hazard.heading !== null) {
      const travel = bearingDeg(route.points[best.segment - 1]!, route.points[best.segment]!);
      if (headingDiffDeg(travel, hazard.heading) > HEADING_TOLERANCE_DEG) continue;
    }
    found.push({ hazard, alongM: best.alongM });
  }
  return found.sort((a, b) => a.alongM - b.alongM);
}

export function summarizeRoute(route: Route, hazards: Hazard[], vehicle: VehicleType): RouteSummary {
  const onRoute = hazardsOnRoute(route, hazards);
  const potholeWeight = VEHICLE_PROFILES[vehicle].potholeWeight;
  const hazardScore = onRoute.reduce(
    (sum, { hazard }) =>
      sum + hazardWeight(hazard.severity, vehicle) * (hazard.category === 'pothole' ? potholeWeight : 1),
    0,
  );
  return { route, hazards: onRoute, hazardScore };
}
