/** Mulberry32 seeded PRNG. Returns values in [0, 1). */
export function createPrng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate a synthetic IMU window (drop-then-rebound around midpoint). */
export function generateImuSamples(
  seed: number,
  count = 64,
  shape: 'pothole' | 'bump' | 'spike' = 'pothole',
): number[] {
  const rand = createPrng(seed);
  const samples: number[] = [];
  const mid = Math.floor(count / 2);

  for (let i = 0; i < count; i++) {
    const noise = (rand() - 0.5) * 0.08;
    const dist = i - mid;
    let signal = 0;

    if (shape === 'pothole') {
      if (dist >= -4 && dist < 0) signal = -0.9 * (1 + dist / 4);
      else if (dist >= 0 && dist <= 5) signal = 0.7 * (1 - dist / 5);
    } else if (shape === 'bump') {
      if (dist >= -5 && dist < 0) signal = 0.8 * (1 + dist / 5);
      else if (dist >= 0 && dist <= 6) signal = -0.6 * (1 - dist / 6);
    } else {
      if (Math.abs(dist) <= 1) signal = dist < 0 ? -1.4 : 1.2;
    }

    samples.push(Number((signal + noise).toFixed(4)));
  }

  return samples;
}
