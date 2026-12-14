// Issue #85. Either upload the photo, or take the photo step out.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { click, fakeBackend, finishOnboarding, open, pageText, reportUpToStep3 } from './support';

beforeEach(finishOnboarding);

describe('the photo on a report', () => {
  it('is uploaded to the signed URL, or the step has no photo at all', async () => {
    const sent = fakeBackend();
    await open('/report', { live: true });
    await reportUpToStep3();
    const input = document.querySelector('input[type="file"]');
    if (!input) {
      expect(pageText()).not.toMatch(/photo/i);
      expect(screen.queryAllByRole('button', { name: /camera|library/i })).toHaveLength(0);
      return;
    }
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'road.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [photo] } });
    click('Next');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Submit report' })).toHaveProperty('disabled', false));
    click('Submit report');
    await waitFor(() => expect(sent.map((r) => r.url)).toContain('https://project.supabase.co/upload/photo'), {
      timeout: 5_000,
    });
    expect(sent.find((r) => r.url.includes('/functions/v1/report'))?.body).toMatchObject({ hasPhoto: true });
  });

  it('has no camera button that attaches nothing in the demo build', async () => {
    await open('/report?state=ready');
    await reportUpToStep3();
    if (screen.queryAllByRole('button', { name: /camera|library/i }).length) {
      expect(document.querySelector('input[type="file"]')).not.toBeNull();
    }
  });
});
