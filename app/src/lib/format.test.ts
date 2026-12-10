import { describe, expect, it } from 'vitest';
import { formatDistance } from './format';

describe('formatDistance', () => {
  it('rounds metres to the nearest 10', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(4)).toBe('0 m');
    expect(formatDistance(5)).toBe('10 m');
    expect(formatDistance(84)).toBe('80 m');
    expect(formatDistance(85)).toBe('90 m');
    expect(formatDistance(123)).toBe('120 m');
  });

  it('formats imperial feet rounded to 10', () => {
    expect(formatDistance(30.48, 'imperial')).toBe('100 ft');
    expect(formatDistance(3, 'imperial')).toBe('10 ft');
  });
});
