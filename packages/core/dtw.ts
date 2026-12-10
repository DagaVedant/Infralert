import { PARAMS } from "./params.js";

function resample(values: readonly number[], count: number): number[] {
  if (values.length === count) return [...values];
  if (values.length === 1) return Array(count).fill(values[0]) as number[];
  return Array.from({ length: count }, (_, i) => {
    const position = i * (values.length - 1) / (count - 1);
    const left = Math.floor(position);
    const fraction = position - left;
    return values[left] * (1 - fraction) + values[Math.min(left + 1, values.length - 1)] * fraction;
  });
}

function normalize(values: readonly number[]): number[] | undefined {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  if (standardDeviation < PARAMS.flatWindowStdDevG) return;
  return values.map((value) => (value - mean) / standardDeviation);
}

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
  const a = normalize(resample(first, points));
  const b = normalize(resample(second, points));
  if (!a || !b) return 0;

  const costs = Array.from({ length: points + 1 }, () => Array(points + 1).fill(Infinity) as number[]);
  const lengths = Array.from({ length: points + 1 }, () => Array(points + 1).fill(0) as number[]);
  costs[0][0] = 0;
  for (let i = 1; i <= points; i++) {
    for (let j = Math.max(1, i - band); j <= Math.min(points, i + band); j++) {
      const candidates = [
        { cost: costs[i - 1][j - 1], length: lengths[i - 1][j - 1] },
        { cost: costs[i - 1][j], length: lengths[i - 1][j] },
        { cost: costs[i][j - 1], length: lengths[i][j - 1] }
      ];
      let best = candidates[0];
      for (const candidate of candidates) if (candidate.cost < best.cost) best = candidate;
      costs[i][j] = best.cost + (a[i - 1] - b[j - 1]) ** 2;
      lengths[i][j] = best.length + 1;
    }
  }
  const distance = Math.sqrt(costs[points][points] / lengths[points][points]);
  return Number.isFinite(distance) ? Math.exp(-distance / scale) : 0;
}
