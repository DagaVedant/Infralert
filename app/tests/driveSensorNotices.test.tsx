// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DriveScreen } from '../src/screens/DriveScreen';
import { strings } from '../src/strings';

vi.mock('../src/lib/vision/driveCamera', () => ({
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

it('shows optional-sensor and wake-lock notices instead of a camera error banner', async () => {
  render(
    <MemoryRouter initialEntries={['/drive']}>
      <Routes>
        <Route path="/drive" element={<DriveScreen />} />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole('button', { name: strings.drive.start }));

  await waitFor(() => {
    expect(
      screen.getByText(strings.drive.sensorNoticeBody(strings.drive.sensorMotionAndLocation)),
    ).toBeTruthy();
  });
  expect(screen.getByText(strings.drive.sensorNoticeTitle)).toBeTruthy();
  expect(screen.getByText(strings.drive.wakeLockNoticeTitle)).toBeTruthy();
  expect(screen.queryByText(strings.drive.errorTitle)).toBeNull();
});
