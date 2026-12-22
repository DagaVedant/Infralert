// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { saveLocalTrip } from '../../app/src/lib/localDriveTrips';
import { TripReviewScreen } from '../../app/src/screens/TripReviewScreen';
import { strings } from '../../app/src/strings';

const submitTrip = vi.hoisted(() => vi.fn(async (_body: { events: unknown[]; passes: unknown[] }) => ({ accepted: 0 })));
vi.mock('../../app/src/lib/backend', async (original) => ({
  ...(await original<typeof import('../../app/src/lib/backend')>()), backendConfigured: true, simulatedData: false, submitTrip,
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('a drive with no events can still send the hazards it passed', async () => {
  saveLocalTrip({
    id: 'clean', started_at: new Date().toISOString(), vehicle: 'car', imu_active: true, camera_active: true,
    mount_shifts: 0, paused_s: 0, duration_s: 60, events: [], passes: 1,
    hazard_passes: [{ hazard_id: 7, passed_at: new Date().toISOString() }],
  });
  render(
    <MemoryRouter initialEntries={['/trip/clean/review']}>
      <Routes><Route path="/trip/:id/review" element={<TripReviewScreen />} /></Routes>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(strings.tripReview.uploadPasses(1)) }));
  expect(await screen.findByText(strings.tripReview.passesUploaded)).toBeTruthy();
  expect(submitTrip.mock.calls[0]![0]).toMatchObject({ events: [], passes: [{ hazardId: 7, hit: false }] });
});
