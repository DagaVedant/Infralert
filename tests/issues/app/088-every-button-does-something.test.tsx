// Issue #88. Each button either does something or is gone.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hazards } from '../../../app/src/data/mock';
import { control, currentPath, finishOnboarding, open } from './support';

beforeEach(finishOnboarding);

async function expectSomethingHappens(button: HTMLElement) {
  const opened = vi.spyOn(window, 'open').mockImplementation(() => null);
  const shared = vi.fn(async () => {});
  Object.defineProperty(window.navigator, 'share', { configurable: true, value: shared });
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: shared } });
  const before = document.body.innerHTML;
  const from = currentPath();
  const followsLink = button.getAttribute('href')?.match(/^(https?|mailto|app-settings):/);
  fireEvent.click(button);
  await waitFor(() => expect(
    Boolean(followsLink) || shared.mock.calls.length > 0 || opened.mock.calls.length > 0 ||
    currentPath() !== from || document.body.innerHTML !== before,
  ).toBe(true));
}

describe('buttons that used to do nothing', () => {
  it('share on a hazard page', async () => {
    await open(`/hazard/${hazards[0].id}`);
    const button = control(/share/i);
    if (button) await expectSomethingHappens(button);
  });

  for (const name of [/privacy policy/i, /licenses/i, /open system settings/i]) {
    it(`${name.source} in Settings`, async () => {
      await open('/settings');
      const button = control(name);
      if (button) await expectSomethingHappens(button);
    });
  }
});
