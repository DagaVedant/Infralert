// @vitest-environment jsdom
// Bugs a person can see or hit on a screen. The demo build is used, so no server is needed.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentPath, finishOnboarding, open, pageText, wait } from '../../issues/app/support';
import { bug } from './bug';

beforeEach(finishOnboarding);
afterEach(() => vi.restoreAllMocks());

/** True when pressing the button changed anything on the page, or shared, or opened something. */
async function pressingDoesSomething(button: HTMLElement): Promise<boolean> {
  const calls = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'share', { configurable: true, value: calls });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: calls } });
  const opened = vi.spyOn(window, 'open').mockReturnValue(null);
  const before = document.body.innerHTML;
  fireEvent.click(button);
  await act(() => wait(50));
  return document.body.innerHTML !== before || calls.mock.calls.length > 0 || opened.mock.calls.length > 0;
}

describe('buttons that do nothing', () => {
  it('Map: Filter works, so the check below can tell a live button from a dead one', async () => {
    await open('/map');
    expect(await pressingDoesSomething(await screen.findByRole('button', { name: /filter/i }))).toBe(true);
  });

  it('U1: Map: Layers', async () => {
    await open('/map');
    expect(await pressingDoesSomething(await screen.findByRole('button', { name: /layers/i }))).toBe(true);
  });

  it('U3: Trip review: Share', async () => {
    const { strings } = await open('/trip/t1/review');
    expect(await pressingDoesSomething(await screen.findByRole('button', { name: strings.tripReview.share }))).toBe(true);
  });

  it('U2: Map: the search bar can be typed in', async () => {
    await open('/map');
    await screen.findByRole('button', { name: /layers/i });
    expect(screen.queryByRole('searchbox') ?? screen.queryByRole('textbox') ?? screen.queryByRole('combobox')).toBeTruthy();
  });
});

describe('Drive', () => {
  // the screen swallows every Space press for its hold-to-stop shortcut, whatever has focus
  it('U6: Space presses the focused Start drive button', async () => {
    await open('/drive');
    const start = await screen.findByRole('button', { name: 'Start drive' });
    start.focus();
    // fireEvent returns false when the page cancelled the key, which stops the browser from clicking
    expect(fireEvent.keyDown(start, { key: ' ', code: 'Space' })).toBe(true);
  });
});

describe('Trip review', () => {
  it('U27: a trip that does not exist is not swapped for the sample trip', async () => {
    const { strings } = await open('/trip/none/review');
    expect(await screen.findByText(strings.tripReview.missingTitle)).toBeTruthy();
  });
});

describe('error pages', () => {
  it('U29: Settings and Moderator show their error once', async () => {
    const settings = await open('/settings?state=error');
    expect(screen.getAllByText(settings.strings.settings.errorBody)).toHaveLength(1);
    const moderator = await open('/settings/moderator', { production: true });
    expect(screen.getAllByText(moderator.strings.common.backendUnavailableBody)).toHaveLength(1);
  });
});

describe('Hazard list', () => {
  it('U14: the filters stay closed until they are asked for', async () => {
    const { strings } = await open('/list');
    const button = await screen.findByRole('button', { name: strings.map.filter });
    expect(screen.queryByRole('button', { name: strings.category.crack })).toBeNull();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: strings.category.crack }));
    fireEvent.click(screen.getByRole('button', { name: strings.map.filterCount(1) }));
    expect(screen.queryByRole('button', { name: strings.category.crack })).toBeNull();
  });
});

describe('Map offline', () => {
  it('U10: does not say the map is unavailable while it is showing', async () => {
    const { strings } = await open('/map?state=offline');
    await screen.findByRole('button', { name: /layers/i });
    expect(pageText()).not.toContain(strings.map.mapOffline);
  });
});

describe('a build with no server', () => {
  it('U8: Report has a button that opens the demo', async () => {
    const { strings } = await open('/report', { production: true });
    fireEvent.click(await screen.findByRole('button', { name: strings.common.openDemo }));
    expect(currentPath()).toBe('/demo');
  });
});

describe('Settings dialogs', () => {
  async function openDeleteDialog() {
    const { strings } = await open('/settings');
    fireEvent.click(screen.getByText(strings.settings.deleteMyData));
    return { dialog: await screen.findByRole('dialog'), strings };
  }

  it('U20: Escape closes the delete dialog', async () => {
    const { dialog } = await openDeleteDialog();
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 300 });
  });

  it('U20: focus moves into the delete dialog', async () => {
    const { dialog } = await openDeleteDialog();
    await act(() => wait(50));
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('B18: Delete my data also clears saved routes and looked-up road names', async () => {
    const left = ['infralert.nav.savedRoutes', 'infralert.nav.route', 'infralert.roadnames', 'infralert.places'];
    const { strings } = await openDeleteDialog();
    for (const key of left) localStorage.setItem(key, '{"private":true}');
    localStorage.setItem('infralert.trip.outbox', '[{}]');
    fireEvent.click(screen.getByRole('button', { name: strings.settings.deleteConfirmAction }));
    await act(() => wait(300));
    // proves the deletion ran, so a pass or fail below is about these keys only
    if (localStorage.getItem('infralert.trip.outbox') !== null) throw new Error('setup: nothing was deleted');
    expect(left.filter((key) => localStorage.getItem(key) !== null)).toEqual([]);
  });
});

describe('Spanish', () => {
  // the exact English words that reach a Spanish reader
  for (const [url, english] of [
    ['/list', /last seen/],
    ['/hazard/h1', /severity,|\bstatus\b/i],
    ['/trip/t1/review', /\bBump\b|\bSpike\b/],
    ['/map', /\(yours\)|\bPothole\b/],
    ['/hazard/h1?state=ready', /Pothole on|Merged from|\bpothole\b/],
    ['/reports', /Upload rejected|Network timed out/],
  ] as const) {
    it(`U22: ${url} has no English left in it`, async () => {
      localStorage.setItem('infralert.settings', JSON.stringify({ language: 'es' }));
      const { strings } = await open(url);
      if (strings.common.retry === 'Retry') throw new Error('setup: the app is not in Spanish');
      await act(() => wait(100));
      const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ');
      expect(`${pageText()} ${labels}`).not.toMatch(english);
    });
  }
});

describe('desktop phone frame', () => {
  it('U19: keeps the rest of the address, so a link to the street list opens the street list', async () => {
    window.history.replaceState(null, '', '/priority?view=streets');
    const { PhoneFrame } = await import('../../../app/src/components/PhoneFrame');
    render(<PhoneFrame />);
    const src = document.querySelector('iframe')!.getAttribute('src');
    window.history.replaceState(null, '', '/');
    expect(src).toContain('view=streets');
  });

  it('U19: stays readable and fits in a short window', async () => {
    const { fitPhone } = await import('../../../app/src/components/PhoneFrame');
    expect(fitPhone(1000)).toEqual({ scale: 1, height: 844 });
    const { scale, height } = fitPhone(500);
    expect(scale).toBe(0.7);
    expect((height + 24) * scale).toBeLessThanOrEqual(500);
  });
});

describe('Priority list', () => {
  it('U35: the spoken name of a map link starts with the text on it', async () => {
    const { strings } = await open('/priority');
    await waitFor(() => expect(document.querySelector('.priority-map-link')).toBeTruthy());
    for (const link of document.querySelectorAll('.priority-map-link')) {
      expect(link.getAttribute('aria-label')).toContain(link.textContent!.trim());
    }
    // the street list shows the rank as well
    expect(strings.priority.mapLinkLabel(3)).toContain(`${strings.priority.mapLink} 3`);
  });
});

describe('headings', () => {
  for (const url of ['/map', '/list', '/hazard/h1', '/drive', '/navigate', '/priority', '/priority/report', '/report', '/reports',
    '/trip/t1/review', '/settings', '/settings/privacy', '/settings/how-it-works', '/settings/assistant', '/settings/licenses',
    '/settings/terms', '/settings/moderator', '/demo', '/onboarding', '/nowhere']) {
    it(`U32: ${url} has one main heading and skips no level`, async () => {
      await open(url);
      await act(() => wait(50));
      const levels = [...document.querySelectorAll('h1, h2, h3, h4')].map((h) => Number(h.tagName[1]));
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      expect(levels.filter((level, i) => level > (levels[i - 1] ?? level) + 1)).toEqual([]);
    });
  }
});

describe('page titles', () => {
  it('U33: each screen has its own page title', async () => {
    await open('/settings');
    const settings = document.title;
    await open('/list');
    // the title is set just after the screen shows
    await waitFor(() => expect(document.title).not.toBe(settings));
  });
});
