import { describe, expect, it } from 'vitest';
import { installHint } from '../../../app/src/lib/installHint';

describe('installHint', () => {
  it('offers install steps to phones that have not installed the app', () => {
    expect(installHint('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', false)).toBe('ios');
    expect(installHint('Mozilla/5.0 (Linux; Android 15)', false)).toBe('android');
    expect(installHint('Mozilla/5.0 (Windows NT 10.0)', false)).toBeNull();
    expect(installHint('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', true)).toBeNull();
  });
});
