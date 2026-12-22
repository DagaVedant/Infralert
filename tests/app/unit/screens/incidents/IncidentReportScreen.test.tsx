// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { saveIncident, type IncidentReport } from '../../../../../app/src/lib/incidentReports';
import { strings } from '../../../../../app/src/strings';
import { IncidentReportScreen } from '../../../../../app/src/screens/incidents/IncidentReportScreen';

function report(): IncidentReport {
  return {
    id: 'r1',
    createdAt: '2026-12-10T14:20:00.000Z',
    tripId: 't1',
    lat: 40.0001,
    lon: -75.0001,
    accuracyM: 6,
    lane: null,
    speedKmh: 42,
    vehicleType: 'sedan',
    peakG: 2.4,
    troughG: -0.8,
    shape: 'pothole',
    photo: null,
  };
}

describe('incident report screen', () => {
  beforeEach(() => {
    localStorage.clear();
    saveIncident(report());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps location lookup opt-in and prints a concise claim-ready summary', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({}),
    } as Response);
    const { container } = render(
      <MemoryRouter initialEntries={['/reports/incidents/r1']}>
        <Routes>
          <Route path="/reports/incidents/:id" element={<IncidentReportScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(fetch).not.toHaveBeenCalled();
    const printSheet = container.querySelector('.incident-print-sheet');
    expect(printSheet?.textContent).toContain(strings.incident.fieldSpeed);
    expect(printSheet?.textContent).toContain(strings.incident.fieldPeak);
    expect(printSheet?.textContent).toContain(strings.incident.fieldDate);
    expect(printSheet?.textContent).toContain(strings.incident.fieldLocation);

    fireEvent.click(screen.getByRole('button', { name: strings.incident.lookupButton }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    const urls = fetch.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.startsWith('https://photon.komoot.io/reverse'))).toBe(true);
    expect(urls.some((url) => url.startsWith('https://api.open-meteo.com/v1/forecast'))).toBe(true);

    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: strings.incident.print }));
    expect(print).toHaveBeenCalledOnce();
  });
});
