// Issue #84. Either keep the promise (store it, send it later) or stop making it.
// jsdom has no IndexedDB, so store pending reports in localStorage.
import { fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  click, control, fakeBackend, finishOnboarding, open, pageText, reportUpToStep3, setOnline, wait,
} from './support';

beforeEach(finishOnboarding);

describe('a report made while offline', () => {
  it('is sent once back online, if the app said it was queued', async () => {
    const sent = fakeBackend();
    setOnline(false);
    const { strings } = await open('/report?state=offline', { live: true });
    await reportUpToStep3();
    click('Next');
    click('Submit report');
    await wait(600);
    const promised = [strings.report.queuedTitle, strings.report.queuedBody, strings.report.draftSaved]
      .some((message) => pageText().includes(message));
    if (!promised) return;

    setOnline(true);
    await open('/map', { live: true }); // the app is closed and opened again
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(sent.find((r) => r.url.includes('/functions/v1/report') && r.method === 'POST')?.body)
      .toMatchObject({ category: 'pothole' }), { timeout: 5_000 });
  });

  it('only says "Draft saved" if a draft is really stored', async () => {
    fakeBackend();
    const { strings } = await open('/report', { live: true });
    fireEvent.click(control(/^Pothole$/)!);
    await wait(600);
    if (!pageText().includes(strings.report.draftSaved)) return;
    expect(Object.values({ ...window.localStorage }).join()).toContain('pothole');
  });
});
