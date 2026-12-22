import { describe, expect, it } from 'vitest';
import { TripDistance } from '../../../../app/src/lib/tripDistance';

const total = (steps: [number, number | null, number | null][]) => {
  const distance = new TripDistance();
  return steps.reduce((sum, [north, accuracy, speed]) =>
    sum + distance.step({ lat: 40 + north / 111_195, lon: -75 }, accuracy, speed), 0);
};

describe('trip distance', () => {
  it('counts nothing while parked, with or without a speed', () => {
    const wobble = Array.from({ length: 200 }, (_, i) => (i % 2 ? 7 : -1));
    expect(total(wobble.map((m) => [m, 8, null]))).toBe(0);
    expect(total(wobble.map((m) => [m * 3, 5, 0.5]))).toBe(0);
  });

  it('counts a slow and a fast drive', () => {
    // the last few metres of a slow drive may still be waiting to be counted
    const slow = total(Array.from({ length: 101 }, (_, i) => [i * 2, 5, 7.2]));
    expect(slow).toBeGreaterThan(185);
    expect(slow).toBeLessThan(201);
    expect(total(Array.from({ length: 101 }, (_, i) => [i * 30, 5, 108]))).toBeCloseTo(3000, 0);
  });

  it('skips a jump after lost signal and goes on from there', () => {
    expect(total([[0, 5, 50], [2000, 5, 50], [2100, 5, 50]])).toBeCloseTo(100, 0);
  });
});
