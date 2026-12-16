import { BENCH_PARAMS, ImuDetector, type ImuEvent } from '../../../packages/core/detector.ts';
import type { EventShape, Severity } from '../data/types';
import { createPrng } from './prng';
import { makeJolt, type JoltKind } from './sim/signatures';

/**
 * Bench mode (spec 17.4): the real detector with the speed gate off, a lower
 * threshold and a fixed venue location. Results stay in this page and are
 * never uploaded.
 */
export type BenchSource = 'phone' | 'pothole' | 'bump' | 'spike';

export type BenchResult = {
  id: string;
  source: BenchSource;
  shape: EventShape;
  severity: Severity;
  p2pG: number;
  durationS: number;
  at: string;
};

// a fast phone rate, so the shortest spec potholes (80 ms) are not cut down to spikes
const HZ = 100;
let sequence = 0;

export function benchDetector(venue: { lat: number; lon: number }, startMs = Date.now()) {
  const detector = new ImuDetector(BENCH_PARAMS, startMs);
  return {
    detector,
    push(t: number, a: [number, number, number], w: [number, number, number]): ImuEvent | null {
      return detector.push({ t, a, w, speedKmh: null, lat: venue.lat, lon: venue.lon, accuracyM: 0, heading: null });
    },
  };
}

export function benchResult(event: ImuEvent, source: BenchSource): BenchResult {
  sequence += 1;
  return {
    id: `bench-${sequence}`,
    source,
    shape: event.shape,
    severity: event.severity,
    p2pG: event.p2pG,
    durationS: event.durationS,
    at: event.wallTime,
  };
}

/**
 * Plays one synthetic jolt through a fresh bench detector: 2.5 s lying still
 * so gravity calibrates, then the jolt. Null when the detector did not fire.
 */
export function injectSynthetic(
  kind: 'pothole' | 'bump' | 'spike',
  venue: { lat: number; lon: number },
  seed = Date.now() + sequence,
): BenchResult | null {
  const jolt = makeJolt((kind === 'spike' ? 'rock' : kind) as JoltKind, createPrng(seed), { speedKmh: 30 });
  const bench = benchDetector(venue, Date.now());
  const onset = 3;
  let event: ImuEvent | null = null;
  for (let i = 0; i <= 5 * HZ && !event; i++) {
    const t = i / HZ;
    event = bench.push(t, [0, 0, 1 + jolt.at(t - onset)], [0, 0, 0]);
  }
  event ??= bench.detector.flush();
  return event ? benchResult(event, kind) : null;
}
