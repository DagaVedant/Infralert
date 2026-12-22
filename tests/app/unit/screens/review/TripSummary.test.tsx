// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Trip } from '../../../../../app/src/data/types';
import { getLocalTrip, saveLocalTrip } from '../../../../../app/src/lib/localDriveTrips';
import { TripReviewScreen } from '../../../../../app/src/screens/TripReviewScreen';
import { TripSummary } from '../../../../../app/src/screens/review/TripSummary';
import { tripSummaryStrings } from '../../../../../app/src/screens/review/TripSummary.strings';

vi.mock('../../../../../app/src/lib/tripClips', () => ({
  deleteTripClip: vi.fn(async () => undefined),
  getTripClip: vi.fn(async () => null),
  saveTripClip: vi.fn(),
}));

function baseTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-score',
    started_at: '2026-01-01T00:00:00.000Z',
    vehicle: 'car',
    imu_active: true,
    camera_active: false,
    mount_shifts: 0,
    paused_s: 0,
    duration_s: 600,
    passes: 2,
    distance_m: 5000,
    hard_hits: 1,
    events: [],
    ...overrides,
  };
}

function rowText(title: string): string {
  return screen.getByText(title).closest('.row')?.textContent ?? '';
}

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
});

describe('trip summary', () => {
  it('shows distance, hazards, hard hits, score, and formula from a saved trip', () => {
    const trip = baseTrip();
    saveLocalTrip(trip);
    expect(getLocalTrip(trip.id)).toMatchObject({ distance_m: 5000, hard_hits: 1, passes: 2 });

    render(
      <MemoryRouter initialEntries={[`/trip/${trip.id}/review`]}>
        <Routes>
          <Route path="/trip/:id/review" element={<TripReviewScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(rowText(tripSummaryStrings.distance)).toContain('5 km');
    expect(rowText(tripSummaryStrings.hazardsPassed)).toContain('2');
    expect(rowText(tripSummaryStrings.hardHits)).toContain('1');
    expect(rowText(tripSummaryStrings.score)).toContain('93.8');
    expect(screen.getByText(tripSummaryStrings.formula)).toBeTruthy();
    expect(document.body.textContent).not.toContain('NaN');
  });

  it('shows a needs-distance score when distance is missing or zero', () => {
    const { rerender } = render(<TripSummary trip={baseTrip({ distance_m: undefined, hard_hits: undefined, passes: 4, events: [
      {
        id: 'e-high',
        shape: 'pothole',
        severity: 'high',
        severity_score: 80,
        recorded_at: '2026-01-01T00:01:00.000Z',
        lat: 0,
        lon: 0,
        imu_samples: [],
        model_class: null,
        model_conf: null,
        keep: true,
      },
    ] })} />);

    expect(rowText(tripSummaryStrings.distance)).toContain(tripSummaryStrings.distanceMissing);
    expect(rowText(tripSummaryStrings.hazardsPassed)).toContain('4');
    expect(rowText(tripSummaryStrings.hardHits)).toContain('1');
    expect(rowText(tripSummaryStrings.score)).toContain(tripSummaryStrings.scoreNeedsDistance);
    expect(screen.getByText(tripSummaryStrings.formula)).toBeTruthy();

    rerender(<TripSummary trip={baseTrip({ distance_m: 0, passes: Number.NaN, hard_hits: Number.NaN })} />);

    expect(rowText(tripSummaryStrings.distance)).toContain(tripSummaryStrings.distanceZero);
    expect(rowText(tripSummaryStrings.hazardsPassed)).toContain('0');
    expect(rowText(tripSummaryStrings.hardHits)).toContain('0');
    expect(rowText(tripSummaryStrings.score)).toContain(tripSummaryStrings.scoreNeedsDistance);
    expect(document.body.textContent).not.toContain('NaN');
  });
});
