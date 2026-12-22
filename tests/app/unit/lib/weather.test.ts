import { describe, expect, it } from 'vitest';
import { isRainy } from '../../../../app/src/lib/weather';

describe('rain warning', () => {
  it('warns only when this hour has measurable precipitation', () => {
    expect(isRainy({ summary: 'Rain', temperatureC: 8, precipitationMm: 0.4, windKmh: 10 })).toBe(true);
    expect(isRainy({ summary: 'Overcast', temperatureC: 8, precipitationMm: 0, windKmh: 10 })).toBe(false);
    expect(isRainy({ summary: 'Overcast', temperatureC: 8, precipitationMm: null, windKmh: 10 })).toBe(false);
    expect(isRainy(null)).toBe(false);
  });
});
