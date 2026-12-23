// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hazards } from '../../app/src/data/mock';
import type { Hazard } from '../../app/src/data/types';

const backend = vi.hoisted(() => ({
  fetchHazards: vi.fn(),
  fetchHazard: vi.fn(),
  submitVote: vi.fn(),
  fetchRoadCells: vi.fn(async () => []),
}));

const markers = vi.hoisted(() => [] as HTMLElement[]);

vi.mock('maplibre-gl', () => {
  class FakeMap {
    on(event: string, done: () => void) {
      if (event === 'style.load') queueMicrotask(done);
      return this;
    }
    getContainer() {
      return document.createElement('div');
    }
    flyTo() {}
    jumpTo() {}
    setStyle() {}
    once() {}
    remove() {}
    off() {
      return this;
    }
    getSource() {
      return undefined;
    }
    addSource() {}
    setLayoutProperty() {}
    addLayer() {}
    getZoom() {
      return 13;
    }
    getBounds() {
      return { getSouth: () => 0, getNorth: () => 0, getWest: () => 0, getEast: () => 0 };
    }
  }
  class FakeMarker {
    constructor(private options: { element: HTMLElement }) {}
    setLngLat() {
      return this;
    }
    addTo() {
      markers.push(this.options.element);
      return this;
    }
    remove() {
      markers.splice(markers.indexOf(this.options.element), 1);
    }
  }
  return { default: { Map: FakeMap, Marker: FakeMarker }, Map: FakeMap, Marker: FakeMarker };
});

vi.mock('../../app/src/lib/backend', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/src/lib/backend')>()),
  backendConfigured: true,
  ...backend,
}));

// the server rows alone, the sample areas have their own test
vi.mock('../../app/src/data/areaSamples', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/src/data/areaSamples')>()),
  withAreaSamples: (items: Hazard[]) => items,
}));

const { ListScreen } = await import('../../app/src/screens/ListScreen');
const { HazardDetailScreen } = await import('../../app/src/screens/HazardDetailScreen');
const { MapScreen } = await import('../../app/src/screens/MapScreen');
const { saveHazardCache } = await import('../../app/src/lib/hazardCache');

// server rows have no distance; the phone works it out
const serverRows: Hazard[] = hazards.map(({ distance_m: _distance, ...h }) => h);
const far = serverRows[0]!;
const near = serverRows[3]!;

function stubLocation(lat: number, lon: number) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: lat, longitude: lon } } as GeolocationPosition),
    },
  });
}

const hazardLinks = () => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/hazard/"]')];

function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/map" element={<MapScreen />} />
        <Route path="/list" element={<ListScreen />} />
        <Route path="/hazard/:id" element={<HazardDetailScreen />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  backend.fetchHazards.mockReset();
  backend.fetchHazard.mockReset();
  backend.submitVote.mockReset();
});

afterEach(() => {
  cleanup();
  markers.length = 0;
});

describe('map with real hazards', () => {
  it('puts server hazards on the map, filled when confirmed, and filters them', async () => {
    backend.fetchHazards.mockResolvedValue(serverRows);
    show('/map');
    await waitFor(() => expect(markers).toHaveLength(serverRows.length));
    const confirmed = markers.find((m) => m.dataset.status === 'confirmed')!;
    const pending = markers.find((m) => m.dataset.status === 'candidate')!;
    expect(confirmed.innerHTML).toContain('data-fill="filled"');
    expect(pending.innerHTML).toContain('data-fill="hollow"');
    expect(pending.textContent).toContain('pending');

    fireEvent.click(screen.getByRole('button', { name: 'Filter hazards' }));
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    const high = serverRows.filter((h) => h.severity === 'high').length;
    await waitFor(() => expect(markers).toHaveLength(high));
    expect(screen.getByRole('button', { name: 'Filter hazards, 1 on' })).toBeTruthy();
  });

  it('keeps working offline from the cached list', async () => {
    saveHazardCache(serverRows);
    backend.fetchHazards.mockRejectedValue(new Error('offline'));
    show('/map');
    await waitFor(() => expect(markers).toHaveLength(serverRows.length));
    expect(screen.getAllByText(/Hazard list from just now/).length).toBeGreaterThan(0);
  });
});

describe('hazard list with real data', () => {
  it('sorts server hazards by distance from the phone and filters them', async () => {
    backend.fetchHazards.mockResolvedValue(serverRows);
    stubLocation(near.lat, near.lon);
    show('/list');
    await waitFor(() => expect(screen.getByText('Sorted by distance from you')).toBeTruthy());
    expect(hazardLinks()[0]!.getAttribute('href')).toBe(`/hazard/${near.id}`);

    fireEvent.click(screen.getByRole('button', { name: 'Filter hazards' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crack' }));
    expect(hazardLinks().length).toBeGreaterThan(0);
    expect(hazardLinks().every((row) => {
      const id = row.getAttribute('href')!.split('/').pop();
      return serverRows.find((h) => h.id === id)?.category === 'crack';
    })).toBe(true);
  });

  it('shows the cached list when the server cannot be reached', async () => {
    saveHazardCache(serverRows);
    backend.fetchHazards.mockRejectedValue(new Error('offline'));
    show('/list');
    expect(await screen.findByText('Cached list')).toBeTruthy();
    expect(screen.getByText(/Hazard list from just now/)).toBeTruthy();
    expect(hazardLinks()).toHaveLength(serverRows.length);
  });
});

describe('hazard detail with real data', () => {
  it('shows severity, trips and first seen, and records a vote', async () => {
    backend.fetchHazard.mockResolvedValue(far);
    backend.submitVote.mockResolvedValue({ id: Number(1), status: 'possibly_fixed', trips: far.trips + 1 });
    show(`/hazard/${far.id}`);
    expect(await screen.findByText('Severity')).toBeTruthy();
    expect(screen.getByText(`High, score ${far.severity_score}`)).toBeTruthy();
    expect(screen.getByText('First seen')).toBeTruthy();
    expect(screen.getByText(`${far.trips} trips from ${far.devices} devices`)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Fixed' }));
    expect(await screen.findByText('Vote recorded: Fixed. Status is now possibly fixed.')).toBeTruthy();
    expect(backend.submitVote).toHaveBeenCalledWith(Number(far.id), 'fixed');
    expect(screen.getByText(`${far.trips + 1} trips from ${far.devices} devices`)).toBeTruthy();
  });

  it('explains a second vote within 24 hours', async () => {
    backend.fetchHazard.mockResolvedValue(far);
    backend.submitVote.mockRejectedValue(new Error('one vote per hazard every 24 hours'));
    show(`/hazard/${far.id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Still there' }));
    expect(await screen.findByText('You already voted on this hazard in the last 24 hours.')).toBeTruthy();
  });
});

describe('map center', () => {
  it('stays with the crowd when one report is far away', async () => {
    const { crowdCenter } = await import('../../app/src/screens/MapScreen');
    const crowd = [0, 1, 2].map((i) => ({ lat: 37.44 + i / 1000, lon: -122.14 }));
    expect(crowdCenter([{ lat: 40, lon: -75 }, ...crowd])[0]).toBeCloseTo(-122.14);
  });
});
