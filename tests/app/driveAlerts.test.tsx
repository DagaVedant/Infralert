// @vitest-environment jsdom
// Alerts on the Drive screen for confirmed hazards that are close together.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DriveScreen } from '../../app/src/screens/DriveScreen';
import { strings } from '../../app/src/strings';

const backend = vi.hoisted(() => ({ fetchHazards: vi.fn() }));
vi.mock('../../app/src/lib/backend', async (original) => ({
  ...(await original<typeof import('../../app/src/lib/backend')>()), backendConfigured: true, simulatedData: false, ...backend,
}));
vi.mock('../../app/src/lib/vision/driveCamera', () => ({
  startDriveCamera: vi.fn(async () => ({ stream: { getTracks: () => [] }, stop: vi.fn() })),
  requestMotionAccess: vi.fn(async () => false),
}));

const spoken: string[] = [];
let watcher: PositionCallback | null = null;
const hazard = (id: string, lat: number, extra: object = {}) => ({
  id, lat, lon: -75, category: 'pothole', status: 'confirmed', severity: 'high', heading: null, title: id, ...extra,
});

beforeEach(() => {
  localStorage.clear();
  spoken.length = 0;
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { watchPosition: (ok: PositionCallback) => { watcher = ok; return 1; }, clearWatch: vi.fn() },
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function driveNorth() {
  render(<MemoryRouter initialEntries={['/drive']}><DriveScreen /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: strings.drive.start }));
  await screen.findByRole('button', { name: strings.drive.holdToStop }, { timeout: 10_000 });
  await act(async () => {
    watcher?.({ coords: { latitude: 40, longitude: -75, speed: 11, heading: 0, accuracy: 5 } } as GeolocationPosition);
  });
}

it('saves a bike trip as a bike', async () => {
  localStorage.setItem('infralert.vehicle.type', 'bike');
  backend.fetchHazards.mockResolvedValue([]);
  await driveNorth();
  fireEvent.keyDown(window, { code: 'Space' });
  await screen.findByRole('heading', { name: strings.drive.summaryTitle }, { timeout: 10_000 });
  const key = Object.keys(localStorage).find((k) => k.startsWith('infralert.drive.trip.'))!;
  expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ vehicle: 'bike', vehicle_type: 'bike' });
}, 30_000);

describe('hazard alerts while driving', () => {
  it('names the lane when devices agree on one', { timeout: 20_000 }, async () => {
    backend.fetchHazards.mockResolvedValue([hazard('1', 40.0005, { lane: 'right' })]);
    await driveNorth();
    expect(spoken).toEqual(['Pothole in the right lane, 60 meters']);
    expect(screen.getByText(strings.incident.lanes.right)).toBeTruthy();
  });

  it('alerts for every hazard that comes into range at once', { timeout: 20_000 }, async () => {
    backend.fetchHazards.mockResolvedValue([hazard('1', 40.0008), hazard('2', 40.0004, { category: 'crack' })]);
    await driveNorth();
    expect(spoken).toEqual(['Crack ahead, 40 meters', 'Pothole ahead, 90 meters']);
    expect(document.querySelectorAll('.alert-pill')).toHaveLength(2);
  });
});
