import { beforeEach, describe, expect, it } from 'vitest';
import { finishOnboarding, open, pageText } from './support';

beforeEach(finishOnboarding);

describe('mock data visibility', () => {
  it('labels sample hazards as simulated when there is no server', async () => {
    await open('/list', { production: true });

    expect(pageText()).toContain('Simulated data');
    expect(pageText()).toContain('120 m');
  });

  it('does not report a fake live submission as successful', async () => {
    await open('/report', { production: true });

    expect(pageText()).toContain('No live data');
    expect(pageText()).not.toContain('Report submitted');
  });

  it('does not show a sample replay on the live route', async () => {
    const { strings } = await open('/replay/t1', { production: true });

    expect(pageText()).toContain(strings.replayScreen.emptyTitle);
    expect(pageText()).not.toContain('Trip t1 replay');
  });

  it('labels the crowd map simulation and disclaims real-car motion accuracy', async () => {
    const { strings } = await open('/demo');

    expect(pageText()).toContain(strings.crowdDemo.simulated);
    expect(pageText()).toContain(strings.crowdDemo.simulatedDisclaimer);
  });
});
