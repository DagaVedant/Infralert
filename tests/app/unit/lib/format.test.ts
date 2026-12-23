import { describe, expect, it } from 'vitest';
import { formatAccuracy, formatDistance, formatRadius, formatSpeed } from '../../../../app/src/lib/format';

describe('formatDistance', () => {
  it('rounds metres to the nearest 10', () => {
    expect(formatDistance(0)).toBe('under 10 m');
    expect(formatDistance(4)).toBe('under 10 m');
    expect(formatDistance(5)).toBe('10 m');
    expect(formatDistance(84)).toBe('80 m');
    expect(formatDistance(85)).toBe('90 m');
    expect(formatDistance(123)).toBe('120 m');
  });

  it('formats imperial feet rounded to 10', () => {
    expect(formatDistance(30.48, 'imperial')).toBe('100 ft');
    expect(formatDistance(4_093_000, 'imperial')).toBe('2543 mi');
    expect(formatDistance(4_200, 'metric')).toBe('4.2 km');
    expect(formatDistance(3, 'imperial')).toBe('10 ft');
    expect(formatDistance(1, 'imperial')).toBe('under 10 ft');
  });
});

describe('imperial units', () => {
  it('turns radii, speeds and GPS errors into miles and feet', () => {
    expect([formatRadius(5, 'imperial'), formatRadius(5, 'metric')]).toEqual(['3.1 mi', '5 km']);
    expect([formatSpeed(80, 'imperial'), formatSpeed(80, 'metric')]).toEqual(['50 mph', '80 km/h']);
    expect([formatAccuracy(5, 'imperial'), formatAccuracy(5, 'metric')]).toEqual(['16 ft', '5 m']);
  });
});
