import { PARAMS } from "./params.ts";

// Spec section 10. Two pothole-shaped jolts are compared by shape:
// 1. resample each trace onto the same distance grid (+-3 m around the trigger),
//    so a hole hit at 20 km/h and at 50 km/h line up;
// 2. z-normalize (a flat trace gets similarity 0);
// 3. banded DTW with squared-error cost;
// 4. similarity = exp(-cost / k).

function resampleByIndex(values: readonly number[], count: number): number[] {
  if (values.length === count) return [...values];
  if (values.length === 1) return Array(count).fill(values[0]) as number[];
  return Array.from({ length: count }, (_, i) => {
    const position = i * (values.length - 1) / (count - 1);
    const left = Math.floor(position);
    const fraction = position - left;
    return values[left] * (1 - fraction) + values[Math.min(left + 1, values.length - 1)] * fraction;
  });
}

/**
 * Time to distance (spec 10, step 1). `dev` and `speedKmh` are the raw +-1 s window,
 * sampled at `sampleHz`, with the trigger at `triggerIndex` (the middle by default).
 * Returns `points` values evenly spaced from -halfRangeM to +halfRangeM of travel
 * around the trigger. Outside the recorded window the edge value is held.
 * Returns undefined when the vehicle did not move (no distance to resample on).
 */
export function resampleByDistance(
  dev: readonly number[],
  speedKmh: readonly number[],
  sampleHz: number,
  options: { triggerIndex?: number; points?: number; halfRangeM?: number } = {}
): number[] | undefined {
  const points = options.points ?? PARAMS.dtwPoints;
  const halfRange = options.halfRangeM ?? PARAMS.dtwHalfRangeM;
  if (dev.length < 2 || dev.length !== speedKmh.length || !(sampleHz > 0)) return;
  const trigger = options.triggerIndex ?? Math.floor(dev.length / 2);

  // Distance travelled at each sample, measured from the trigger (negative before it).
  const distance: number[] = [0];
  for (let i = 1; i < dev.length; i++) {
    const metresPerSample = Math.max(0, (speedKmh[i - 1] + speedKmh[i]) / 2) / 3.6 / sampleHz;
    distance.push(distance[i - 1] + metresPerSample);
  }
  const offset = distance[trigger];
  for (let i = 0; i < distance.length; i++) distance[i] -= offset;
  if (distance[distance.length - 1] - distance[0] <= 0) return;

  // Linear interpolation of dev at each target distance (distance never decreases).
  const out: number[] = [];
  let j = 0;
  for (let k = 0; k < points; k++) {
    const target = -halfRange + (2 * halfRange * k) / (points - 1);
    if (target <= distance[0]) { out.push(dev[0]); continue; }
    if (target >= distance[distance.length - 1]) { out.push(dev[dev.length - 1]); continue; }
    while (distance[j + 1] < target) j++;
    const span = distance[j + 1] - distance[j];
    const fraction = span > 0 ? (target - distance[j]) / span : 0;
    out.push(dev[j] * (1 - fraction) + dev[j + 1] * fraction);
  }
  return out;
}

/**
 * An uploaded window (the raw seconds around the jolt) on the distance grid. The upload
 * carries one speed, which barely changes in that time, so it is held for the whole window.
 * Windows are stored as recorded and resampled here, so old and new ones compare alike.
 */
export function distanceWindow(window: readonly number[], speedKmh: number | null | undefined): number[] | undefined {
  if (!speedKmh) return;
  return resampleByDistance(window, window.map(() => speedKmh), (window.length - 1) / PARAMS.imuWindowSeconds);
}

function normalize(values: readonly number[]): number[] | undefined {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  if (standardDeviation < PARAMS.flatWindowStdDevG) return;
  return values.map((value) => (value - mean) / standardDeviation);
}

/**
 * Similarity of two traces in 0..1. Traces of any length are first brought to
 * `points` samples (they should already be on the distance grid; see
 * resampleByDistance). Flat traces (standard deviation under 0.02 g) give 0.
 */
export function dtwSimilarity(
  first: readonly number[],
  second: readonly number[],
  options: { points?: number; band?: number; scale?: number } = {}
): number {
  if (first.length === 0 || second.length === 0 ||
      [...first, ...second].some((value) => !Number.isFinite(value))) return 0;
  const points = options.points ?? PARAMS.dtwPoints;
  const band = options.band ?? PARAMS.dtwBand;
  const scale = options.scale ?? PARAMS.dtwScale;
  const a = normalize(resampleByIndex(first, points));
  const b = normalize(resampleByIndex(second, points));
  if (!a || !b) return 0;

  // costs[i][j] = cheapest total squared error aligning a[0..i) with b[0..j),
  // only inside the Sakoe-Chiba band |i - j| <= band.
  const costs = Array.from({ length: points + 1 }, () => Array(points + 1).fill(Infinity) as number[]);
  costs[0][0] = 0;
  for (let i = 1; i <= points; i++) {
    for (let j = Math.max(1, i - band); j <= Math.min(points, i + band); j++) {
      const best = Math.min(costs[i - 1][j - 1], costs[i - 1][j], costs[i][j - 1]);
      costs[i][j] = best + (a[i - 1] - b[j - 1]) ** 2;
    }
  }
  const cost = costs[points][points];
  return Number.isFinite(cost) ? Math.exp(-cost / scale) : 0;
}
