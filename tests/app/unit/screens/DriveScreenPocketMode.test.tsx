// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { saveSettings } from '../../../../app/src/lib/settings';
import { DriveScreen } from '../../../../app/src/screens/DriveScreen';
import { requestMotionAccess, startDriveCamera } from '../../../../app/src/lib/vision/driveCamera';

// a real wake lock takes a moment, long enough for React to render the motion answer first
vi.mock('../../../../app/src/lib/wakeLock', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  keepScreenOn: () => new Promise((resolve) => setTimeout(() => resolve(() => undefined), 20)),
}));
vi.mock('../../../../app/src/lib/weather', () => ({ useRainWarning: () => false }));
vi.mock('../../../../app/src/lib/vision/driveCamera', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../app/src/lib/vision/driveCamera')>();
  return {
    ...actual,
    requestMotionAccess: vi.fn().mockResolvedValue(false),
    startDriveCamera: vi.fn(),
  };
});

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  saveSettings({ pocketMode: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  });
});

describe('DriveScreen pocket mode', () => {
  it('starts the drive without requesting camera access and states lane limits', async () => {
    render(
      <MemoryRouter>
        <DriveScreen />
      </MemoryRouter>,
    );

    expect(screen.getByText(/does not request the camera/)).toBeTruthy();
    expect(screen.getByText(/Alerts are road-level and the lane is unknown/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Start drive' }));

    await screen.findByRole('heading', { name: 'Hold still' });
    expect(startDriveCamera).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it('keeps driving when the phone allows motion sensors', async () => {
    vi.mocked(requestMotionAccess).mockResolvedValueOnce(true);
    render(
      <MemoryRouter>
        <DriveScreen />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start drive' }));

    await screen.findByRole('heading', { name: 'Hold still' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole('heading', { name: 'Hold still' })).toBeTruthy();
  });
});
