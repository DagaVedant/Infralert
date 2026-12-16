import type { RouteSummary } from './routeHazards';

/** A pothole-light route goes first only if it costs at most this much extra time. */
export const MAX_EXTRA_S = 5 * 60;
export const MAX_EXTRA_SHARE = 0.15;

export type RouteReason =
  | { kind: 'fastest' }
  | { kind: 'fastest_and_fewest' }
  | { kind: 'fewer_hazards'; fewerHazards: number; extraMinutes: number };

export type RankedRoutes = {
  /** up to 3 routes, the recommended one first */
  routes: RouteSummary[];
  reason: RouteReason;
};

/**
 * Orders routes for the driver to pick from (spec 30.4). The route with the
 * lowest hazard score goes first when it is no more than 5 minutes and no
 * more than 15% slower than the fastest. The driver still chooses.
 */
export function rankRoutes(summaries: RouteSummary[]): RankedRoutes {
  if (summaries.length === 0) return { routes: [], reason: { kind: 'fastest' } };
  const byTime = [...summaries].sort((a, b) => a.route.durationS - b.route.durationS);
  const fastest = byTime[0]!;
  const limitS = Math.min(MAX_EXTRA_S, fastest.route.durationS * MAX_EXTRA_SHARE);
  const allowed = byTime.filter((s) => s.route.durationS - fastest.route.durationS <= limitS);
  const lightest = [...allowed].sort(
    (a, b) => a.hazardScore - b.hazardScore || a.route.durationS - b.route.durationS,
  )[0]!;

  if (lightest === fastest || lightest.hazardScore >= fastest.hazardScore) {
    const fewest = summaries.every((s) => s.hazardScore >= fastest.hazardScore);
    return {
      routes: byTime.slice(0, 3),
      reason: { kind: fewest && summaries.length > 1 ? 'fastest_and_fewest' : 'fastest' },
    };
  }

  return {
    routes: [lightest, ...byTime.filter((s) => s !== lightest)].slice(0, 3),
    reason: {
      kind: 'fewer_hazards',
      fewerHazards: Math.max(0, fastest.hazards.length - lightest.hazards.length),
      extraMinutes: Math.max(0, Math.round((lightest.route.durationS - fastest.route.durationS) / 60)),
    },
  };
}
