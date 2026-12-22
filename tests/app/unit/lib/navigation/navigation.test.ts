import { describe, expect, it, vi } from 'vitest';
import type { Hazard } from '../../../../../app/src/data/types';
import { nextManeuver, OffRouteDetector, routeProgress, TurnPrompter } from '../../../../../app/src/lib/navigation/guidance';
import { HazardAlerter } from '../../../../../app/src/lib/navigation/hazardAlerts';
import { decodePolyline, encodePolyline } from '../../../../../app/src/lib/navigation/polyline';
import { rankRoutes } from '../../../../../app/src/lib/navigation/routeChoice';
import { hazardsOnRoute, summarizeRoute, type RouteSummary } from '../../../../../app/src/lib/navigation/routeHazards';
import { SpeechQueue } from '../../../../../app/src/lib/navigation/speech';
import { costingFor, cumulativeDistances, parseRoutes, type Route } from '../../../../../app/src/lib/navigation/valhalla';

// a straight road going north, one point every ~111 m
const points = Array.from({ length: 11 }, (_, i) => ({ lat: 40 + i * 0.001, lon: -75 }));

function route(id: string, durationS: number): Route {
  return {
    id,
    points,
    cumulativeM: cumulativeDistances(points),
    distanceM: 1112,
    durationS,
    maneuvers: [
      { type: 1, instruction: 'Drive north.', verbal: 'Drive north.', streetNames: [], beginIndex: 0, lengthM: 556, timeS: 40 },
      { type: 10, instruction: 'Turn right onto Elm Street.', verbal: 'Turn right onto Elm Street.', streetNames: ['Elm Street'], beginIndex: 5, lengthM: 556, timeS: 40 },
      { type: 4, instruction: 'You have arrived.', verbal: 'You have arrived.', streetNames: [], beginIndex: 10, lengthM: 0, timeS: 0 },
    ],
  };
}

function hazard(id: string, lat: number, lon = -75, extra: Partial<Hazard> = {}): Hazard {
  return {
    id, category: 'pothole', lat, lon, heading: null, status: 'confirmed', score: 0.8,
    score_parts: { model: 0, crowd: 0, shape: 0, recency: 0 }, severity: 'medium', severity_score: 1,
    trips: 3, devices: 3, hits: 3, first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-10T00:00:00Z',
    confirmed_at: null, status_note: null, ai_verified: true, title: 'Pothole', ...extra,
  };
}

describe('polyline', () => {
  it('round-trips a Valhalla shape', () => {
    const decoded = decodePolyline(encodePolyline(points));
    expect(decoded).toHaveLength(points.length);
    expect(decoded[10]!.lat).toBeCloseTo(40.01, 6);
  });
});

describe('valhalla response', () => {
  it('reads the main route and alternates', () => {
    const trip = (time: number) => ({
      legs: [{ shape: encodePolyline(points), maneuvers: [{ type: 1, instruction: 'Go', begin_shape_index: 0, length: 1.1, time }] }],
      summary: { time, length: 1.112 },
    });
    const routes = parseRoutes({ trip: trip(100), alternates: [{ trip: trip(120) }, { trip: trip(140) }, { trip: trip(160) }] });
    expect(routes.map((r) => r.durationS)).toEqual([100, 120, 140]);
    expect(routes[0]!.maneuvers[0]!.lengthM).toBeCloseTo(1100);
  });

  it('reads lengths in miles', () => {
    const [read] = parseRoutes({
      trip: { units: 'miles', legs: [{ shape: encodePolyline(points), maneuvers: [{ length: 0.5 }] }], summary: { time: 1, length: 2 } },
    });
    expect(read!.distanceM).toBeCloseTo(3218.7, 0);
    expect(read!.maneuvers[0]!.lengthM).toBeCloseTo(804.7, 0);
  });

  it('routes by vehicle', () => {
    expect(costingFor('motorcycle')).toBe('motorcycle');
    expect(costingFor('truck')).toBe('truck');
    expect(costingFor('suv')).toBe('auto');
  });
});

describe('hazards on a route', () => {
  it('keeps confirmed hazards near the line in our direction', () => {
    const r = route('a', 100);
    const found = hazardsOnRoute(r, [
      hazard('on', 40.003, -75.0001),
      hazard('far', 40.003, -74.99),
      hazard('pending', 40.004, -75, { status: 'candidate' }),
      hazard('opposite', 40.005, -75, { heading: 180 }),
      hazard('same', 40.006, -75, { heading: 5 }),
    ]);
    expect(found.map((h) => h.hazard.id)).toEqual(['on', 'same']);
    expect(found[0]!.alongM).toBeCloseTo(333, -1);
  });

  it('weights hazards by severity for the vehicle', () => {
    const r = route('a', 100);
    const hazards = [hazard('h', 40.003, -75, { severity: 'high' })];
    expect(summarizeRoute(r, hazards, 'sedan').hazardScore).toBe(3);
    expect(summarizeRoute(r, [hazard('m', 40.003)], 'truck').hazardScore).toBe(1);
  });

  it('weights potholes double for a bike and uses bicycle routing', () => {
    const r = route('a', 100);
    const pothole = [hazard('p', 40.003, -75, { severity: 'medium' })];
    const crack = [hazard('c', 40.003, -75, { severity: 'medium', category: 'crack' })];
    expect(summarizeRoute(r, pothole, 'bike').hazardScore).toBe(4);
    expect(summarizeRoute(r, crack, 'bike').hazardScore).toBe(2);
    expect(summarizeRoute(r, pothole, 'sedan').hazardScore).toBe(2);
    expect(costingFor('bike')).toBe('bicycle');
  });
});

function summary(id: string, durationS: number, hazardCount: number): RouteSummary {
  const hazards = Array.from({ length: hazardCount }, (_, i) => ({ hazard: hazard(`${id}${i}`, 40), alongM: i }));
  return { route: route(id, durationS), hazards, hazardScore: hazardCount * 2 };
}

describe('route choice', () => {
  it('puts a pothole-light route first when it is only a little slower', () => {
    const ranked = rankRoutes([summary('fast', 1200, 4), summary('light', 1320, 1), summary('slow', 1500, 0)]);
    expect(ranked.routes.map((s) => s.route.id)).toEqual(['light', 'fast', 'slow']);
    expect(ranked.reason).toEqual({ kind: 'fewer_hazards', fewerHazards: 3, extraMinutes: 2 });
  });

  it('keeps the fastest first when the lighter route is too slow', () => {
    // 15% of 1200 s is 180 s, so 1500 s is too slow
    const ranked = rankRoutes([summary('fast', 1200, 4), summary('slow', 1500, 0)]);
    expect(ranked.routes[0]!.route.id).toBe('fast');
    expect(ranked.reason.kind).toBe('fastest');
  });

  it('never allows more than 5 minutes extra on a long trip', () => {
    const ranked = rankRoutes([summary('fast', 6000, 4), summary('light', 6400, 0)]);
    expect(ranked.routes[0]!.route.id).toBe('fast');
  });

  it('says when the fastest route also has the fewest hazards', () => {
    expect(rankRoutes([summary('fast', 1200, 0), summary('b', 1250, 2)]).reason.kind).toBe('fastest_and_fewest');
  });
});

describe('guidance', () => {
  it('tracks progress and the next turn', () => {
    const r = route('a', 100);
    const progress = routeProgress(r, { lat: 40.002, lon: -75.0001 });
    expect(progress.offRouteM).toBeLessThan(10);
    expect(progress.alongM).toBeCloseTo(222, -1);
    const next = nextManeuver(r, progress.alongM)!;
    expect(next.maneuver.instruction).toBe('Turn right onto Elm Street.');
    expect(next.distanceM).toBeCloseTo(334, -1);
  });

  it('speaks each turn prompt once', () => {
    const prompter = new TurnPrompter();
    const next = { index: 1, maneuver: route('a', 1).maneuvers[1]!, distanceM: 750 };
    expect(prompter.check(next)?.stage).toBe(800);
    expect(prompter.check({ ...next, distanceM: 700 })).toBeNull();
    expect(prompter.check({ ...next, distanceM: 150 })?.stage).toBe(200);
    expect(prompter.check({ ...next, distanceM: 30 })?.stage).toBe(40);
    expect(prompter.check({ ...next, distanceM: 10 })).toBeNull();
  });

  it('detects a wrong turn only after a few fixes off the route', () => {
    const detector = new OffRouteDetector();
    expect(detector.update(80, 5)).toBe(false);
    expect(detector.update(80, 5)).toBe(false);
    expect(detector.update(80, 5)).toBe(true);
    detector.reset();
    expect(detector.update(80, 70)).toBe(false);
  });
});

describe('hazard alerts while navigating', () => {
  const me = { lat: 40, lon: -75 };
  it('follows the 100 m, 30 deg and 200 m re-arm rule', () => {
    const alerter = new HazardAlerter();
    const ahead = hazard('ahead', 40.0008);
    expect(alerter.check(me, 0, 40, [ahead], 'sedan').map((a) => a.hazard.id)).toEqual(['ahead']);
    expect(alerter.check(me, 0, 40, [ahead], 'sedan')).toEqual([]);
    expect(alerter.check({ lat: 39.997, lon: -75 }, 0, 40, [ahead], 'sedan')).toEqual([]);
    expect(alerter.check(me, 0, 40, [ahead], 'sedan')).toHaveLength(1);
  });

  it('stays quiet out of range, off to the side, too slow or below the vehicle level', () => {
    const alerter = new HazardAlerter();
    expect(alerter.check(me, 0, 40, [hazard('far', 40.002)], 'sedan')).toEqual([]);
    expect(alerter.check(me, 0, 40, [hazard('side', 40.0003, -74.9993)], 'sedan')).toEqual([]);
    expect(alerter.check(me, 0, 3, [hazard('slow', 40.0008)], 'sedan')).toEqual([]);
    expect(alerter.check(me, 0, 40, [hazard('medium', 40.0008)], 'truck')).toEqual([]);
    expect(alerter.check(me, 0, 40, [hazard('medium2', 40.0008)], 'motorcycle')).toHaveLength(1);
  });
});

describe('speech queue', () => {
  it('speaks turns before waiting hazard alerts and drops no hazard', () => {
    const spoken: string[] = [];
    let current: { onend: null | (() => void) } | null = null;
    const synth = { speak: vi.fn((u: { text: string; onend: null | (() => void) }) => { spoken.push(u.text); current = u; }), cancel: vi.fn() };
    const queue = new SpeechQueue(synth as never, (text) => ({ text, onend: null, onerror: null }) as never);
    queue.say('Pothole ahead, 90 meters', 'hazard');
    queue.say('Crack ahead, 80 meters', 'hazard');
    queue.say('In 200 meters, turn left', 'turn');
    expect(queue.pending()).toEqual(['In 200 meters, turn left', 'Crack ahead, 80 meters']);
    (current as unknown as { onend: () => void }).onend();
    (current as unknown as { onend: () => void }).onend();
    expect(spoken).toEqual(['Pothole ahead, 90 meters', 'In 200 meters, turn left', 'Crack ahead, 80 meters']);
  });
});
