// @vitest-environment jsdom
// Bugs that need a pretend GPS, map or voice: Drive, Navigate and the map's error handling.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePolyline } from '../../../app/src/lib/navigation/polyline';
import { saveSettings } from '../../../app/src/lib/settings';
import { strings } from '../../../app/src/strings';
import { bug } from './bug';

const mapEvents = vi.hoisted(() => new Map<string, (event?: unknown) => void>());
vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => {
      if (key === 'then') return undefined;
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === 'on') return (name: string, run: () => void) => { mapEvents.set(name, run); return fake(); };
      return fake();
    },
    apply: () => fake(),
    construct: () => fake(),
  });
  return { default: fake(), Map: fake(), Marker: fake(), LngLatBounds: fake() };
});
vi.mock('../../../app/src/lib/vision/driveCamera', () => ({
  startDriveCamera: vi.fn(async () => ({ stream: { getTracks: () => [] }, stop: vi.fn() })),
  requestMotionAccess: vi.fn(async () => false),
}));

const { DriveScreen } = await import('../../../app/src/screens/DriveScreen');
const { MapScreen } = await import('../../../app/src/screens/MapScreen');
const { NavigateScreen } = await import('../../../app/src/screens/navigate/NavigateScreen');

// a straight road 1.1 km north from 40,-75 with one turn half way
const points = Array.from({ length: 21 }, (_, i) => ({ lat: 40 + i * 0.0005, lon: -75 }));
const maneuver = (type: number, instruction: string, at: number) => ({
  type, instruction, verbal_pre_transition_instruction: instruction, begin_shape_index: at, length: 0.5, time: 60,
});
const routeReply = {
  trip: {
    legs: [{
      shape: encodePolyline(points),
      maneuvers: [maneuver(1, 'Drive north.', 0), maneuver(15, 'Turn left.', 10), maneuver(4, 'You have arrived.', 20)],
    }],
    summary: { time: 120, length: 1.1 },
  },
};

const spoken: string[] = [];
let watcher: PositionCallback | null = null;
let firstFixFails = false;
const watchPosition = vi.fn((ok: PositionCallback, fail?: PositionErrorCallback) => {
  watcher = ok;
  if (firstFixFails) fail?.({ code: 3, message: 'timeout' } as GeolocationPositionError);
  return 1;
});

function fix(latitude: number, longitude = -75) {
  act(() => watcher?.({ coords: { latitude, longitude, speed: 11, heading: 0, accuracy: 5 } } as GeolocationPosition));
}
const show = (url: string, page: ReactNode) => render(<MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('infralert.vehicle.type', 'sedan');
  spoken.length = 0;
  watcher = null;
  firstFixFails = false;
  watchPosition.mockClear();
  mapEvents.clear();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback, fail?: PositionErrorCallback) => {
        if (firstFixFails) fail?.({ code: 3, message: 'timeout' } as GeolocationPositionError);
        else ok({ coords: { latitude: 40, longitude: -75, accuracy: 5 } } as GeolocationPosition);
      },
      watchPosition,
      clearWatch: vi.fn(),
    },
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    onend: null | (() => void) = null;
    constructor(public text: string) {}
  });
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      speak: (u: { text: string; onend?: () => void }) => { spoken.push(u.text); queueMicrotask(() => u.onend?.()); },
      cancel: () => undefined,
    },
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('photon')
    ? { features: [{ geometry: { coordinates: [-75, 40.01] }, properties: { name: 'City Library' } }] }
    : routeReply))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function startGuidance() {
  show('/navigate?state=ready', <NavigateScreen />);
  fireEvent.change(screen.getByPlaceholderText(/search for a place/i), { target: { value: 'library' } });
  fireEvent.click((await screen.findByText('City Library')).closest('button')!);
  fireEvent.click(await screen.findByRole('button', { name: strings.navigate.start }));
  await waitFor(() => { if (!watcher) throw new Error('setup: guidance did not start'); });
}

describe('Drive', () => {
  async function startDrive() {
    show('/drive', <DriveScreen />);
    fireEvent.click(screen.getByRole('button', { name: strings.drive.start }));
    await act(() => new Promise((done) => setTimeout(done, 100)));
  }

  it('follows the GPS when the first fix works', async () => {
    await startDrive();
    expect(watchPosition).toHaveBeenCalledOnce();
  });

  // one slow first fix (over 10 s, common indoors or in a garage) and the whole drive has no location
  it('B4: keeps trying the GPS when the first fix times out', async () => {
    firstFixFails = true;
    await startDrive();
    expect(watchPosition).toHaveBeenCalledOnce();
    expect(screen.queryByText(strings.drive.sensorNoticeBody(strings.drive.sensorMotionAndLocation))).toBeTruthy();
    fix(40);
    expect(screen.queryByText(strings.drive.sensorNoticeBody(strings.drive.sensorMotion))).toBeTruthy();
  });
});

describe('Navigate', () => {
  it('says you have arrived at the end of the route', async () => {
    await startGuidance();
    fix(40.00995);
    await waitFor(() => expect(spoken).toContain(strings.navigate.arrivedSpoken));
  });

  it('B9: does not say you have arrived when you are 5 km past the end', async () => {
    await startGuidance();
    fix(40.055);
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(spoken).not.toContain(strings.navigate.arrivedSpoken);
  });

  it('B10: stays silent when Spoken alerts is off', async () => {
    saveSettings({ spokenAlerts: false });
    await startGuidance();
    fix(40.004);
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(spoken).toEqual([]);
  });

  it('B10: speaks feet or miles when Imperial is chosen', async () => {
    saveSettings({ distanceUnit: 'imperial' });
    await startGuidance();
    fix(40.004);
    await waitFor(() => { if (!spoken.some((s) => /turn left/i.test(s))) throw new Error('setup: no turn spoken'); });
    expect(spoken.join(' ')).not.toMatch(/meters/);
  });
});

describe('Navigate reroute', () => {
  it('B25: a reroute that arrives after guidance ended does not save the route again', async () => {
    await startGuidance();
    let answer: (response: Response) => void = () => undefined;
    vi.mocked(fetch).mockReturnValue(new Promise((done) => { answer = done; }));
    for (let i = 0; i < 3; i += 1) fix(40.002, -74.99);
    await waitFor(() => expect(spoken).toContain(strings.navigate.recalculating));
    cleanup();
    localStorage.removeItem('infralert.nav.route');
    answer(new Response(JSON.stringify(routeReply)));
    await new Promise((done) => setTimeout(done, 100));
    expect(localStorage.getItem('infralert.nav.route')).toBeNull();
  });
});

describe('Map', () => {
  it('U2: searching for a place that does not exist says so', async () => {
    show('/map', <MapScreen />);
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ features: [] })));
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'Nowhere Street' } });
    fireEvent.submit(box);
    expect(await screen.findByText(strings.navigate.noResults)).toBeTruthy();
    expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toContain('Nowhere%20Street');
  });

  it('U4: one map tile that fails to load does not take the search bar and buttons away', async () => {
    show('/map', <MapScreen />);
    act(() => mapEvents.get('style.load')?.());
    if (!screen.queryByRole('button', { name: strings.map.myLocation })) throw new Error('setup: no map buttons');
    act(() => mapEvents.get('error')!({ error: new Error('404'), sourceId: 'openmaptiles', tile: {} }));
    expect(screen.queryByRole('button', { name: strings.map.myLocation })).toBeTruthy();
  });
});
