import { describe, expect, it } from 'vitest';
import { haversineM } from '../../../../app/src/lib/geo';
import { planRoute } from '../../../../app/src/lib/routePlan';

const pt = (lat: number, lon: number) => ({ lat, lon });

describe('crew route plan', () => {
  it('returns an empty route for no stops', () => {
    expect(planRoute([])).toEqual({ order: [], lengthM: 0 });
  });

  it('visits every stop once and starts at the start point', () => {
    const stops = [pt(40.1, -75), pt(40.0, -75.1), pt(40.2, -75.2), pt(40.05, -75.05)];
    const plan = planRoute(stops, pt(40, -75));
    expect([...plan.order].sort()).toEqual([0, 1, 2, 3]);
    expect(plan.order[0]).toBe(1);
  });

  it('finds the straight-line order for points on a line', () => {
    const stops = [pt(40.3, -75), pt(40.1, -75), pt(40.4, -75), pt(40.0, -75)];
    const plan = planRoute(stops, pt(39.9, -75));
    expect(plan.order).toEqual([3, 1, 0, 2]);
    expect(plan.lengthM).toBeCloseTo(haversineM(pt(39.9, -75), pt(40.4, -75)), -1);
  });

  it('reports the length of its own order and has no improving swap left', () => {
    const stops = [pt(40.0, -75), pt(40.5, -75.5), pt(40.1, -75.1), pt(40.45, -75.45), pt(40.2, -75.2), pt(40.3, -75.6)];
    const start = pt(39.95, -75.02);
    const plan = planRoute(stops, start);
    const seq = [start, ...plan.order.map((k) => stops[k]!)];
    let sum = 0;
    for (let k = 1; k < seq.length; k++) sum += haversineM(seq[k - 1]!, seq[k]!);
    expect(plan.lengthM).toBeCloseTo(sum, 3);
    for (let i = 1; i < seq.length - 1; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        const before = haversineM(seq[i - 1]!, seq[i]!) + (j < seq.length - 1 ? haversineM(seq[j]!, seq[j + 1]!) : 0);
        const after = haversineM(seq[i - 1]!, seq[j]!) + (j < seq.length - 1 ? haversineM(seq[i]!, seq[j + 1]!) : 0);
        expect(after).toBeGreaterThanOrEqual(before - 1e-6);
      }
    }
  });
});
