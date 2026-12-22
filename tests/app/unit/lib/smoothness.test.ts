import { describe, expect, it } from 'vitest';
import {
  HARD_HIT_WEIGHT,
  HAZARD_WEIGHT,
  smoothnessFormulaText,
  smoothnessFromTrip,
  smoothnessScore,
} from '../../../../app/src/lib/smoothness';

describe('road smoothness score', () => {
  it('subtracts weighted hazards and hard hits per km, then clamps', () => {
    const score = smoothnessScore({ distanceM: 5000, hazardsPassed: 2, hardHits: 1 });

    expect(score.score).toBeCloseTo(100 - HAZARD_WEIGHT * (2 / 5) - HARD_HIT_WEIGHT * (1 / 5));
    expect(score.score).toBeGreaterThanOrEqual(0);
    expect(score.score).toBeLessThanOrEqual(100);
    expect(smoothnessScore({ distanceM: 1000, hazardsPassed: 40, hardHits: 10 }).score).toBe(0);
    expect(smoothnessScore({ distanceM: 10_000, hazardsPassed: 0, hardHits: 0 }).score).toBe(100);
  });

  it('returns no score for zero distance without NaN', () => {
    const score = smoothnessScore({ distanceM: 0, hazardsPassed: 3, hardHits: 1 });

    expect(score).toEqual({ score: null, distanceM: 0, hazardsPassed: 3, hardHits: 1 });
    expect(Object.values(score).some((value) => typeof value === 'number' && Number.isNaN(value))).toBe(
      false,
    );
  });

  it('treats missing and invalid data as unknown distance and zero counts', () => {
    expect(smoothnessScore({})).toEqual({
      score: null,
      distanceM: null,
      hazardsPassed: 0,
      hardHits: 0,
    });
    expect(
      smoothnessScore({
        distanceM: Number.NaN,
        hazardsPassed: Number.POSITIVE_INFINITY,
        hardHits: -2,
      }),
    ).toEqual({
      score: null,
      distanceM: null,
      hazardsPassed: 0,
      hardHits: 0,
    });
    expect(smoothnessScore({ distanceM: -5, hazardsPassed: 1, hardHits: 1 }).score).toBeNull();
  });

  it('reads optional trip fields and still accepts older saved trips', () => {
    expect(
      smoothnessFromTrip({
        passes: 6,
        events: [{ severity: 'high' }, { severity: 'low' }, null],
      }),
    ).toEqual({
      score: null,
      distanceM: null,
      hazardsPassed: 6,
      hardHits: 1,
    });

    expect(
      smoothnessFromTrip({
        passes: 2,
        distance_m: 5000,
        hard_hits: 1,
        events: [{ severity: 'high' }, { severity: 'high' }],
      }).score,
    ).toBeCloseTo(93.8);

    expect(smoothnessFromTrip(null)).toEqual({
      score: null,
      distanceM: null,
      hazardsPassed: 0,
      hardHits: 0,
    });
  });

  it('documents the formula in one sentence', () => {
    const formula = smoothnessFormulaText();

    expect(formula).toContain(String(HAZARD_WEIGHT));
    expect(formula).toContain(String(HARD_HIT_WEIGHT));
    expect(formula).toContain('100');
    expect(formula).not.toMatch(/[:;]/);
    expect(formula).not.toMatch(/[^\x00-\x7F]/);
  });
});

describe('distanceBetweenM', () => {
  it('measures about 111 km per degree of latitude', async () => {
    const { distanceBetweenM } = await import('../../../../app/src/lib/smoothness');
    const d = distanceBetweenM({ lat: 40, lon: -75 }, { lat: 41, lon: -75 });
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_500);
  });
});
