import { describe, expect, it } from 'vitest';
import { injectSynthetic } from '../../../../app/src/lib/bench';
import { createPrng } from '../../../../app/src/lib/prng';
import { makeJolt } from '../../../../app/src/lib/sim/signatures';

const venue = { lat: 37.44, lon: -122.14 };

describe('bench mode on the real detector', () => {
  for (const kind of ['pothole', 'bump', 'spike'] as const) {
    it(`a synthetic ${kind} is detected as ${kind} every time`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const result = injectSynthetic(kind, venue, seed);
        expect(result?.shape, `seed ${seed}`).toBe(kind);
      }
    });
  }

  it('reports the venue and never needs speed', () => {
    const result = injectSynthetic('pothole', venue, 7)!;
    expect(result.source).toBe('pothole');
    expect(result.p2pG).toBeGreaterThan(0.4);
  });
});

describe('jolt signatures (spec 15.1)', () => {
  it('scales pothole size with speed and severity', () => {
    const slow = makeJolt('pothole', createPrng(3), { severity: 'high', speedKmh: 30 });
    const fast = makeJolt('pothole', createPrng(3), { severity: 'high', speedKmh: 120 });
    expect(fast.p2pG / slow.p2pG).toBeCloseTo(2, 5);
    expect(slow.p2pG).toBeGreaterThan(1.9 * 0.85 - 1e-9);
    expect(slow.p2pG).toBeLessThan(1.9 * 1.15 + 1e-9);
  });

  it('keeps durations in the spec ranges', () => {
    for (let seed = 1; seed < 20; seed++) {
      const rand = createPrng(seed);
      expect(makeJolt('rock', rand).durationS).toBeLessThanOrEqual(0.06);
      const bump = makeJolt('bump', rand).durationS;
      expect(bump).toBeGreaterThanOrEqual(0.35);
      expect(bump).toBeLessThanOrEqual(0.6);
    }
  });
});
