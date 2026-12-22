import { describe, expect, it } from 'vitest';
import { connectionAllows } from '../../../../app/src/lib/prefetch';

describe('connectionAllows', () => {
  it('downloads on wifi and when the browser says nothing', () => {
    expect(connectionAllows(undefined)).toBe(true);
    expect(connectionAllows({ type: 'wifi', effectiveType: '4g' })).toBe(true);
  });

  it('waits on data saver, mobile data and slow networks', () => {
    expect(connectionAllows({ saveData: true })).toBe(false);
    expect(connectionAllows({ type: 'cellular', effectiveType: '4g' })).toBe(false);
    expect(connectionAllows({ effectiveType: '3g' })).toBe(false);
  });
});
