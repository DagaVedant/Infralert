// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DriveScreen } from '../../app/src/screens/DriveScreen';
import { strings } from '../../app/src/strings';

vi.mock('../../app/src/lib/vision/driveCamera', () => ({
  startDriveCamera: vi.fn(async () => ({
    stream: { getTracks: () => [] } as unknown as MediaStream,
    stop: vi.fn(),
  })),
  requestMotionAccess: vi.fn(async () => false),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (
        _success: PositionCallback,
        error?: PositionErrorCallback | null,
      ) => {
        error?.({
          code: 1,
          message: 'denied',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
      },
      watchPosition: vi.fn(() => 1),
      clearWatch: vi.fn(),
    },
  });
  Object.defineProperty(navigator, 'wakeLock', {
    configurable: true,
    value: undefined,
  });
});

it('unlocks the screen only after a 3 s passenger hold', async () => {
  vi.useFakeTimers();
  render(
    <MemoryRouter initialEntries={['/drive']}>
      <Routes>
        <Route path="/drive" element={<DriveScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: strings.drive.start }));
  for (let i = 0; i < 6; i++) await act(() => vi.advanceTimersByTimeAsync(1000));

  expect(screen.queryByRole('button', { name: strings.drive.closeDrive })).toBeNull();
  const hold = screen.getByRole('button', { name: strings.drive.passengerHold });
  fireEvent.pointerDown(hold);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  fireEvent.pointerUp(hold);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.queryByRole('button', { name: strings.drive.stopTrip })).toBeNull();

  fireEvent.pointerDown(hold);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByRole('button', { name: strings.drive.closeDrive })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: strings.drive.stopTrip }));
  expect(screen.getByRole('heading', { name: strings.drive.summaryTitle })).toBeTruthy();
  // nothing from the drive is left for a screen reader to find
  expect(screen.queryByText(strings.drive.calibrating)).toBeNull();
  expect(document.querySelector('[aria-live]')!.textContent).toBe(strings.drive.summaryTitle);
  vi.useRealTimers();
});
