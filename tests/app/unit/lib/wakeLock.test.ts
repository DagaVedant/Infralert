// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { keepScreenOn } from '../../../../app/src/lib/wakeLock';

function show(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}
afterEach(() => Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined }));

it('takes the lock again after switching apps, until it is let go', async () => {
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release }));
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  const letGo = await keepScreenOn();
  show('hidden');
  expect(request).toHaveBeenCalledTimes(1);
  show('visible');
  await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenCalledTimes(2);
  letGo();
  expect(release).toHaveBeenCalledTimes(2);
  show('visible');
  expect(request).toHaveBeenCalledTimes(2);
});

it('says when the phone cannot do it', async () => {
  await expect(keepScreenOn()).rejects.toThrow();
});
