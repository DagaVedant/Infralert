import { describe, expect, it } from 'vitest';
import { canReload } from '../../app/src/lib/appUpdate';

describe('canReload', () => {
  it('reloads a freshly opened app, or a hidden one with nothing to lose', () => {
    expect(canReload('/report', 2_000, false)).toBe(true);
    expect(canReload('/map', 60_000, true)).toBe(true);
    expect(canReload('/map', 60_000, false)).toBe(false);
    expect(canReload('/drive', 60_000, true)).toBe(false);
    expect(canReload('/report', 60_000, true)).toBe(false);
    // even a drive started right after opening is never reloaded
    expect(canReload('/drive', 2_000, false)).toBe(false);
  });
});
