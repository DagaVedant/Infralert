import { describe, expect, it } from 'vitest';
import { GUIDED_STEPS, nextGuidedStep } from '../../../../app/src/lib/guidedDemo';

describe('guided demo order', () => {
  it('plays crowd reports, drive alert, route choice, then incident report', () => {
    expect(GUIDED_STEPS).toEqual(['crowd', 'alert', 'route', 'incident']);
    const played: string[] = [];
    let step = nextGuidedStep(null);
    while (step !== null) {
      played.push(step);
      step = nextGuidedStep(step);
    }
    expect(played).toEqual(['crowd', 'alert', 'route', 'incident']);
  });
});
