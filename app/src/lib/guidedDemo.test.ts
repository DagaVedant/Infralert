import { describe, expect, it } from 'vitest';
import { GUIDED_STEPS, nextGuidedStep } from './guidedDemo';

describe('guided demo order', () => {
  it('plays crowd reports, permissions, drive alert, route choice, then incident report', () => {
    expect(GUIDED_STEPS).toEqual(['crowd', 'permissions', 'alert', 'route', 'incident']);
    const played: string[] = [];
    let step = nextGuidedStep(null);
    while (step !== null) {
      played.push(step);
      step = nextGuidedStep(step);
    }
    expect(played).toEqual(['crowd', 'permissions', 'alert', 'route', 'incident']);
  });
});
