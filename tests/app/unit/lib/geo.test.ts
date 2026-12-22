import { describe, expect, it } from 'vitest';
import { bearingDeg, distanceToSegmentM, haversineM, headingDiffDeg } from '../../../../app/src/lib/geo';

describe('geo helpers', () => {
  it('measures distance and bearing', () => {
    const a = { lat: 40, lon: -75 };
    const north = { lat: 40.001, lon: -75 };
    expect(haversineM(a, north)).toBeCloseTo(111.2, 0);
    expect(bearingDeg(a, north)).toBeCloseTo(0, 3);
    expect(bearingDeg(a, { lat: 40, lon: -74.999 })).toBeCloseTo(90, 1);
  });

  it('wraps heading differences', () => {
    expect(headingDiffDeg(350, 10)).toBe(20);
    expect(headingDiffDeg(10, 350)).toBe(20);
    expect(headingDiffDeg(90, 270)).toBe(180);
  });

  it('measures distance to a segment', () => {
    const a = { lat: 40, lon: -75 };
    const b = { lat: 40, lon: -74.99 };
    const p = { lat: 40.0001, lon: -74.995 };
    const { distanceM, t } = distanceToSegmentM(p, a, b);
    expect(distanceM).toBeCloseTo(11.1, 0);
    expect(t).toBeCloseTo(0.5, 1);
  });
});
