// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hazards } from '../../app/src/data/mock';

const backend = vi.hoisted(() => ({
  fetchHazards: vi.fn(),
  submitReport: vi.fn(),
  fetchMyReports: vi.fn(),
}));

vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : fake(),
    apply: () => fake(),
    construct: () => fake(),
  });
  return { default: { Map: fake(), Marker: fake() }, Map: fake(), Marker: fake() };
});

vi.mock('../../app/src/lib/backend', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/src/lib/backend')>()),
  backendConfigured: true,
  ...backend,
}));

const { ReportScreen } = await import('../../app/src/screens/ReportScreen');
const { ReportsScreen } = await import('../../app/src/screens/ReportsScreen');
const { pendingReports, sentReports } = await import('../../app/src/lib/reportQueue');

const pothole = hazards.find((h) => h.category === 'pothole' && h.status === 'confirmed')!;

function stubLocation(lat: number, lon: number) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback) =>
        ok({ coords: { latitude: lat, longitude: lon, accuracy: 5 } } as GeolocationPosition),
    },
  });
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
}

function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/report" element={<ReportScreen />} />
        <Route path="/reports" element={<ReportsScreen />} />
      </Routes>
    </MemoryRouter>,
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function pickPotholeAtMyLocation() {
  show('/report');
  fireEvent.click(screen.getByText('Pothole').closest('button')!);
  click('Next');
  click('Use my location');
}

async function finishReport() {
  // the location step waits for the nearby hazards
  await waitFor(() => expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(false));
  click('Next');
  click('Next');
  click('Submit report');
}

beforeEach(() => {
  localStorage.clear();
  setOnline(true);
  backend.fetchHazards.mockReset().mockResolvedValue(hazards);
  backend.submitReport.mockReset();
  backend.fetchMyReports.mockReset().mockResolvedValue([]);
  stubLocation(pothole.lat, pothole.lon);
});

afterEach(cleanup);

describe('manual report flow', () => {
  it('shows a nearby duplicate right after the location and sends it as the same hazard', async () => {
    backend.submitReport.mockResolvedValue({ reportId: 'R-100', hazardId: Number(1) });
    await pickPotholeAtMyLocation();
    expect(await screen.findByText('A similar hazard is nearby')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Same hazard' }));
    await finishReport();
    await waitFor(() => expect(backend.submitReport).toHaveBeenCalled());
    expect(backend.submitReport.mock.calls[0]![0]).toMatchObject({ category: 'pothole', sameAsHazardId: Number(pothole.id) });
    expect(sentReports()[0]).toMatchObject({ reportId: 'R-100', category: 'pothole' });
  });

  it('waits for the nearby check before leaving the location step', async () => {
    let answer: (items: typeof hazards) => void = () => undefined;
    backend.fetchHazards.mockReturnValue(new Promise((done) => { answer = done; }));
    await pickPotholeAtMyLocation();
    const next = () => screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    expect(next().disabled).toBe(true);
    answer([]);
    await waitFor(() => expect(next().disabled).toBe(false));
  });

  it('queues the report offline and lists it in My reports', async () => {
    await pickPotholeAtMyLocation();
    fireEvent.click(await screen.findByRole('tab', { name: 'New or worse' }));
    setOnline(false);
    await finishReport();
    expect(await screen.findByText('Queued, will send when you are online')).toBeTruthy();
    expect(backend.submitReport).not.toHaveBeenCalled();
    expect(pendingReports()).toHaveLength(1);
    expect(pendingReports()[0]!.clientId).toMatch(/^[0-9a-f-]{36}$/);

    cleanup();
    show('/reports');
    expect(await screen.findByText('Pothole')).toBeTruthy();
  });

  it('queues the report when the connection drops while sending', async () => {
    backend.submitReport.mockRejectedValue(new TypeError('Failed to fetch'));
    stubLocation(0, 0);
    await pickPotholeAtMyLocation();
    await finishReport();
    expect(await screen.findByText('Queued, will send when you are online')).toBeTruthy();
    const sentId = backend.submitReport.mock.calls[0]![0].clientId;
    expect(pendingReports()[0]!.clientId).toBe(sentId);
  });

  it('keeps sent reports in My reports when the server list cannot load', async () => {
    backend.submitReport.mockResolvedValue({ reportId: 'R-200', hazardId: Number(2) });
    backend.fetchMyReports.mockRejectedValue(new Error('offline'));
    stubLocation(0, 0);
    await pickPotholeAtMyLocation();
    await finishReport();
    await screen.findByText('R-200', { exact: false });
    cleanup();
    show('/reports');
    expect(await screen.findByText('Pothole')).toBeTruthy();
  });
});
