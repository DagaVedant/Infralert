// Shared helpers: renders the real app in a fake browser with the map library faked out.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, vi, expect } from 'vitest';

vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : fake(),
    apply: () => fake(),
    construct: () => fake(),
  });
  return Object.fromEntries(['default', 'Map', 'Marker', 'Popup', 'LngLatBounds', 'NavigationControl',
    'AttributionControl', 'GeolocateControl'].map((name) => [name, fake()]));
});
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test' } }, error: null }),
      signInAnonymously: async () => ({ data: { session: { access_token: 'test' } }, error: null }),
      signOut: async () => ({ error: null }),
    },
  }),
}));

let path = '';
function Probe() {
  path = useLocation().pathname;
  return null;
}
export const currentPath = () => path;

export function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

/** `live` points the app at a pretend backend; `production` behaves like the shipped build. */
export async function open(url: string, options: { live?: boolean; production?: boolean } = {}) {
  cleanup();
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', options.live ? 'https://project.supabase.co' : '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', options.live ? 'anon' : '');
  if (options.production) {
    vi.stubEnv('DEV', false);
    vi.stubEnv('PROD', true);
    vi.stubEnv('MODE', 'production');
  }
  const { App } = await import('../../../app/src/App');
  const { strings } = await import('../../../app/src/strings');
  const view = render(
    <MemoryRouter initialEntries={[url]}>
      <App />
      <Probe />
    </MemoryRouter>,
  );
  // screens load on demand
  await waitFor(() => expect(view.container.querySelector('.app-main')?.childElementCount).toBeGreaterThan(0), { timeout: 10_000 });
  return { ...view, strings };
}

export const pageText = () => document.body.textContent ?? '';
export const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** The button or link showing this text. List rows are buttons with a listitem role, so match on text. */
export const control = (text: RegExp) =>
  (screen.queryByRole('button', { name: text }) ??
    screen.queryByText(text)?.closest<HTMLElement>('button, a')) || null;

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Gets past a first-run screen, however the app remembers it. */
export async function finishOnboarding() {
  await open('/onboarding');
  const skip = screen.queryByRole('button', { name: 'Skip' });
  if (skip) fireEvent.click(skip);
  cleanup();
}

/** Category, then location. Leaves the report on step 3. */
export async function reportUpToStep3() {
  fireEvent.click(control(/^Pothole$/)!);
  click('Next');
  click('Use my location');
  await screen.findByRole('button', { name: 'Next' });
  click('Next');
}

/** A backend that answers every request, and records what was sent. */
export function fakeBackend() {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (!window.navigator.onLine) throw new TypeError('Failed to fetch');
    const url = String(input);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    sent.push({ url, method: init.method ?? 'GET', body });
    if (url.includes('/functions/v1/report')) {
      return new Response(JSON.stringify({
        reportId: 'TEST-1', hazardId: 1, nearby: [], uploadUrl: 'https://project.supabase.co/upload/photo',
      }));
    }
    return new Response(url.includes('/upload/') ? '{}' : '[]');
  }));
  return sent;
}

beforeEach(() => {
  window.localStorage.clear();
  setOnline(true);
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window.navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback) =>
        ok({ coords: { latitude: 37.3382, longitude: -121.8863, accuracy: 5 } } as GeolocationPosition),
      watchPosition: () => 0,
      clearWatch: () => {},
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
