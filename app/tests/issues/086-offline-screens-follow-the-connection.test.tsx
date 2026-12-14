// Issue #86
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { finishOnboarding, open, pageText, setOnline } from './support';

beforeEach(finishOnboarding);

describe('offline screens', () => {
  for (const [url, screenName] of [['/list', 'list'], ['/settings', 'settings']] as const) {
    it(`${url} says it is offline when the phone is offline`, async () => {
      setOnline(false);
      const { strings } = await open(url);
      expect(pageText()).toContain(strings[screenName].offlineTitle);
    });
  }

  it('react when the connection drops and comes back', async () => {
    const { strings } = await open('/settings');
    expect(pageText()).not.toContain(strings.settings.offlineTitle);
    act(() => setOnline(false));
    expect(pageText()).toContain(strings.settings.offlineTitle);
    act(() => setOnline(true));
    expect(pageText()).not.toContain(strings.settings.offlineTitle);
  });
});

describe('demo states', () => {
  it('cannot be switched on by the URL in the shipped build', async () => {
    const { strings } = await open('/settings?state=error', { production: true });
    expect(pageText()).not.toContain(strings.settings.errorTitle);
  });

  it('still work in development', async () => {
    const { strings } = await open('/settings?state=error');
    expect(pageText()).toContain(strings.settings.errorTitle);
  });
});
