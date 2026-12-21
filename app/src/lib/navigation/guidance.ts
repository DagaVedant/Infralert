import { distanceToSegmentM, type LatLon } from '../geo';
import type { Maneuver, Route } from './valhalla';

export type RouteProgress = {
  /** how far the position is from the route line, metres */
  offRouteM: number;
  /** distance travelled along the route, metres */
  alongM: number;
  remainingM: number;
  remainingS: number;
};

/**
 * Where the driver is on the route. Searches forward from the last known
 * point so a route that doubles back does not jump ahead.
 */
export function routeProgress(route: Route, position: LatLon, lastAlongM = 0): RouteProgress {
  let best = { distanceM: Number.POSITIVE_INFINITY, alongM: 0 };
  const searchFrom = Math.max(0, lastAlongM - 50);
  for (let i = 1; i < route.points.length; i += 1) {
    if (route.cumulativeM[i]! < searchFrom) continue;
    const { distanceM, t } = distanceToSegmentM(position, route.points[i - 1]!, route.points[i]!);
    if (distanceM < best.distanceM) {
      const segmentM = route.cumulativeM[i]! - route.cumulativeM[i - 1]!;
      best = { distanceM, alongM: route.cumulativeM[i - 1]! + t * segmentM };
    }
  }
  const totalM = route.cumulativeM[route.cumulativeM.length - 1]!;
  const remainingM = Math.max(0, totalM - best.alongM);
  return {
    offRouteM: best.distanceM,
    alongM: best.alongM,
    remainingM,
    remainingS: totalM > 0 ? route.durationS * (remainingM / totalM) : 0,
  };
}

export type NextManeuver = { index: number; maneuver: Maneuver; distanceM: number };

/** The next maneuver ahead of this point on the route. */
export function nextManeuver(route: Route, alongM: number): NextManeuver | null {
  for (let i = 0; i < route.maneuvers.length; i += 1) {
    const maneuver = route.maneuvers[i]!;
    const startM = route.cumulativeM[Math.min(maneuver.beginIndex, route.cumulativeM.length - 1)]!;
    if (startM > alongM + 5) return { index: i, maneuver, distanceM: startM - alongM };
  }
  return null;
}

/** Spoken prompts at these distances before each turn. */
export const TURN_PROMPTS_M = [800, 200, 40] as const;

/**
 * Decides when to speak a turn: once at each prompt distance, never twice.
 * Returns the stage that should be spoken now, or null.
 */
export class TurnPrompter {
  private spoken = new Map<number, Set<number>>();

  check(next: NextManeuver | null): { stage: number; distanceM: number } | null {
    if (!next) return null;
    const done = this.spoken.get(next.index) ?? new Set<number>();
    // only the closest prompt that applies, so a turn first seen nearby is not spoken once per stage
    const stage = TURN_PROMPTS_M.findLast((s) => next.distanceM <= s);
    if (stage === undefined || done.has(stage)) return null;
    for (const s of TURN_PROMPTS_M) if (s >= stage) done.add(s);
    this.spoken.set(next.index, done);
    return { stage, distanceM: next.distanceM };
  }

  reset(): void {
    this.spoken.clear();
  }
}

/** A wrong turn: off the route by more than this for a few fixes in a row. */
export const OFF_ROUTE_M = 40;
export const OFF_ROUTE_FIXES = 3;

/** GPS that is off by a lot is allowed to stray further before it counts as leaving the route. */
const onRoute = (offRouteM: number, accuracyM: number | null) =>
  offRouteM <= Math.max(OFF_ROUTE_M, (accuracyM ?? 0) * 1.5);

export class OffRouteDetector {
  private count = 0;

  /** True once the driver has clearly left the route. */
  update(offRouteM: number, accuracyM: number | null): boolean {
    this.count = onRoute(offRouteM, accuracyM) ? 0 : this.count + 1;
    return this.count >= OFF_ROUTE_FIXES;
  }

  reset(): void {
    this.count = 0;
  }
}

/** The driver has arrived when this close to the end of the route. */
export const ARRIVED_M = 30;

/** Near the end and still on the road there. A point past the end also measures as 0 m remaining. */
export function hasArrived(progress: RouteProgress, accuracyM: number | null): boolean {
  return progress.remainingM <= ARRIVED_M && onRoute(progress.offRouteM, accuracyM);
}
