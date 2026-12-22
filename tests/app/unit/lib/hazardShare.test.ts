import { describe, expect, it } from 'vitest';
import { hazardShareUrl } from '../../../../app/src/lib/hazardShare';

describe('hazardShareUrl', () => {
  it('links to the hazard route with only the id', () => {
    expect(hazardShareUrl('42', 'https://roadwatch.app')).toBe('https://roadwatch.app/hazard/42');
    expect(hazardShareUrl('a b/c', 'https://roadwatch.app')).toBe('https://roadwatch.app/hazard/a%20b%2Fc');
  });
});
