// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getIncident, saveIncident } from '../../app/src/lib/incidentReports';
import { IncidentReportScreen } from '../../app/src/screens/incidents/IncidentReportScreen';

function renderReport(id: string) {
  return render(
    <MemoryRouter initialEntries={[`/reports/incidents/${id}`]}>
      <Routes>
        <Route path="/reports/incidents/:id" element={<IncidentReportScreen />} />
        <Route path="/reports/incidents" element={<p>incident list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  saveIncident({
    id: 'r1',
    createdAt: '2026-12-10T14:20:00.000Z',
    tripId: 't1',
    lat: 40.0001,
    lon: -75.0001,
    accuracyM: 6,
    lane: null,
    speedKmh: 42,
    vehicleType: 'motorcycle',
    peakG: 2.4,
    troughG: -0.8,
    shape: 'pothole',
    photo: null,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('incident report screen', () => {
  it('shows every field and looks up road and weather only after consent', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('photon')) {
        return new Response(JSON.stringify({ features: [{ properties: { street: 'Main Street' } }] }));
      }
      return new Response(JSON.stringify({
        hourly: { time: ['2026-12-10T14:00'], temperature_2m: [4], precipitation: [0], weather_code: [0], wind_speed_10m: [5] },
      }));
    });
    vi.stubGlobal('fetch', fetchMock);
    renderReport('r1');

    expect(screen.getByText(/Tap Look up to send this report.s coordinates to Photon/)).toBeTruthy();
    expect(screen.getByText('Motorcycle')).toBeTruthy();
    expect(screen.getAllByText('42 km/h').length).toBeGreaterThan(0);
    expect(screen.getAllByText('unknown').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/not a filed claim/).length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Look up road and weather' }));
    await waitFor(() => expect(screen.getAllByText('Main Street').length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Clear sky/).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getIncident('r1')?.lookedUpAt).toBeTruthy();
  });

  it('does not send the location again once looked up', async () => {
    saveIncident({ ...getIncident('r1')!, roadName: 'Main Street', weather: null, hazardHistory: null, lookedUpAt: '2026-12-11T00:00:00Z' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderReport('r1');
    expect(screen.getAllByText('Main Street').length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prints and deletes', async () => {
    saveIncident({ ...getIncident('r1')!, lookedUpAt: '2026-12-11T00:00:00Z' });
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderReport('r1');
    fireEvent.click(screen.getByRole('button', { name: 'Print or save as PDF' }));
    expect(print).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByText('incident list')).toBeTruthy());
    expect(getIncident('r1')).toBeNull();
  });
});
