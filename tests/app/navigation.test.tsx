// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePolyline } from '../../app/src/lib/navigation/polyline';

vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => (key === 'then' ? undefined : fake()),
    apply: () => fake(),
    construct: () => fake(),
  });
  return { default: fake(), LngLatBounds: fake() };
});

// two routes north from 40,-75: a fast one past two potholes, and a slightly slower clean one
const fastPoints = Array.from({ length: 21 }, (_, i) => ({ lat: 40 + i * 0.0005, lon: -75 }));
const cleanPoints = [
  { lat: 40, lon: -75 },
  ...Array.from({ length: 19 }, (_, i) => ({ lat: 40 + (i + 1) * 0.0005, lon: -74.998 })),
  { lat: 40.01, lon: -75 },
];

function trip(points: { lat: number; lon: number }[], time: number) {
  return {
    legs: [{
      shape: encodePolyline(points),
      maneuvers: [
        { type: 1, instruction: 'Drive north on Main Street.', verbal_pre_transition_instruction: 'Drive north on Main Street.', begin_shape_index: 0, length: 0.5, time: time / 2 },
        { type: 15, instruction: 'Turn left onto Oak Avenue.', verbal_pre_transition_instruction: 'Turn left onto Oak Avenue.', begin_shape_index: 12, length: 0.5, time: time / 2 },
        { type: 4, instruction: 'You have arrived at your destination.', begin_shape_index: points.length - 1, length: 0, time: 0 },
      ],
    }],
    summary: { time, length: 1.1 },
  };
}

let watcher: ((p: GeolocationPosition) => void) | null = null;
const spoken: string[] = [];

function fix(lat: number, lon: number, speed = 11, heading = 0) {
  act(() => watcher?.({ coords: { latitude: lat, longitude: lon, speed, heading, accuracy: 5 } } as GeolocationPosition));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('infralert.vehicle.type', 'sedan');
  spoken.length = 0;
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 40, longitude: -75 } } as GeolocationPosition),
      watchPosition: (ok: PositionCallback) => {
        watcher = ok;
        return 1;
      },
      clearWatch: () => {
        watcher = null;
      },
    },
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    onend: null | (() => void) = null;
    onerror: null | (() => void) = null;
    constructor(public text: string) {}
  });
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      speak: (u: { text: string; onend: () => void }) => {
        spoken.push(u.text);
        queueMicrotask(() => u.onend?.());
      },
      cancel: () => undefined,
    },
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('photon')) {
      return new Response(JSON.stringify({
        features: [{ geometry: { coordinates: [-75, 40.01] }, properties: { name: 'City Library', city: 'Springfield' } }],
      }));
    }
    const request = JSON.parse(decodeURIComponent(url.split('json=')[1]!));
    if (request.alternates === 0) return new Response(JSON.stringify({ trip: trip(cleanPoints, 180) }));
    return new Response(JSON.stringify({ trip: trip(fastPoints, 150), alternates: [{ trip: trip(cleanPoints, 170) }] }));
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function openNavigate() {
  // a demo preview, so the demo hazards are used without a server
  vi.doMock('../../app/src/data/mock', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../app/src/data/mock')>();
    const base = original.hazards[0]!;
    return {
      ...original,
      hazards: [
        { ...base, id: 'p1', lat: 40.002, lon: -75, heading: null, status: 'confirmed', severity: 'high' },
        { ...base, id: 'p2', lat: 40.004, lon: -75, heading: null, status: 'confirmed', severity: 'medium' },
      ],
    };
  });
  const { NavigateScreen } = await import('../../app/src/screens/navigate/NavigateScreen');
  render(
    <MemoryRouter initialEntries={['/navigate?state=ready']}>
      <NavigateScreen />
    </MemoryRouter>,
  );
}

describe('navigation', () => {
  it('ignores routes that arrive for a destination the driver left (#184)', async () => {
    let answerFirst!: () => void;
    const place = (name: string) => ({ geometry: { coordinates: [-75, 40.01] }, properties: { name } });
    let routeCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('photon')) {
        return new Response(JSON.stringify({ features: [place('City Library'), place('Town Hall')] }));
      }
      routeCalls += 1;
      if (routeCalls === 1) {
        await new Promise<void>((resolve) => { answerFirst = resolve; });
        return new Response(JSON.stringify({ trip: trip(cleanPoints, 180) }));
      }
      return new Response(JSON.stringify({ trip: trip(fastPoints, 150), alternates: [{ trip: trip(cleanPoints, 170) }] }));
    }));
    await openNavigate();
    fireEvent.change(screen.getByPlaceholderText(/search for a place/i), { target: { value: 'library' } });
    fireEvent.click((await screen.findByText('City Library')).closest('button')!);
    await waitFor(() => expect(routeCalls).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    fireEvent.click((await screen.findByText('Town Hall')).closest('button')!);
    await screen.findByText(/fewer potholes/);
    await act(async () => answerFirst());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('searches, ranks routes by hazards and explains why', async () => {
    await openNavigate();
    fireEvent.change(screen.getByPlaceholderText(/search for a place/i), { target: { value: 'library' } });
    fireEvent.click((await screen.findByText('City Library')).closest('button')!);
    expect(await screen.findByText('2 fewer potholes, 0 minutes longer')).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(screen.getByText('No confirmed hazards')).toBeTruthy();
    expect(screen.getByText('2 confirmed hazards')).toBeTruthy();
  });

  it('speaks turns, warns about hazards on the route, and recalculates after a wrong turn', async () => {
    await openNavigate();
    fireEvent.change(screen.getByPlaceholderText(/search for a place/i), { target: { value: 'library' } });
    fireEvent.click((await screen.findByText('City Library')).closest('button')!);
    await screen.findByText(/fewer potholes/);
    // pick the fast route that has the potholes
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Start guidance' }));
    await waitFor(() => expect(spoken[0]).toBe('Drive north on Main Street.'));

    fix(40.0012, -75);
    await waitFor(() => expect(spoken.some((s) => s.startsWith('Pothole ahead'))).toBe(true));
    expect(spoken.some((s) => /^In \d+ meters, turn left onto Oak Avenue\./.test(s))).toBe(true);
    expect(screen.getByText('Turn left onto Oak Avenue.')).toBeTruthy();

    for (let i = 0; i < 3; i += 1) fix(40.002, -74.99);
    await waitFor(() => expect(spoken).toContain('Recalculating'));
    const calls = (fetch as unknown as { mock: { calls: string[][] } }).mock.calls;
    expect(calls.some(([url]) => url!.includes('valhalla') && url!.includes('%22alternates%22%3A0'))).toBe(true);
  });
});
